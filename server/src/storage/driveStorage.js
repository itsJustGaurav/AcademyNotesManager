import crypto from 'node:crypto';
import { OAuth2Client } from 'google-auth-library';
import DriveConnection from '../models/DriveConnection.js';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const DRIVE_UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';
let cachedDriveToken = null;
let tokenRefreshInFlight = null;

export function getDriveConfig() {
  const { GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REDIRECT_URI } = process.env;
  if (!GOOGLE_DRIVE_CLIENT_ID || !GOOGLE_DRIVE_CLIENT_SECRET || !GOOGLE_DRIVE_REDIRECT_URI) {
    throw new Error('Google Drive OAuth environment variables are not configured');
  }
  const redirectUri = new URL(GOOGLE_DRIVE_REDIRECT_URI);
  if (!['http:', 'https:'].includes(redirectUri.protocol)) {
    throw new Error('GOOGLE_DRIVE_REDIRECT_URI must be an HTTP or HTTPS URL');
  }
  return { clientId: GOOGLE_DRIVE_CLIENT_ID, clientSecret: GOOGLE_DRIVE_CLIENT_SECRET, redirectUri: redirectUri.toString() };
}

export function createDriveOAuthClient() {
  const config = getDriveConfig();
  return new OAuth2Client(config.clientId, config.clientSecret, config.redirectUri);
}

function encryptionKey() {
  const value = process.env.GOOGLE_DRIVE_TOKEN_KEY || '';
  const key = /^[a-f\d]{64}$/i.test(value) ? Buffer.from(value, 'hex') : Buffer.from(value, 'base64');
  if (key.length !== 32) throw new Error('GOOGLE_DRIVE_TOKEN_KEY must be a 32-byte key encoded as 64 hex characters');
  return key;
}

export function encryptDriveSecret(secret) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(secret, 'utf8'), cipher.final()]);
  return `${iv.toString('hex')}:${cipher.getAuthTag().toString('hex')}:${encrypted.toString('hex')}`;
}

export function decryptDriveSecret(value) {
  const [ivHex, tagHex, dataHex] = value.split(':');
  if (!ivHex || !tagHex || !dataHex) throw new Error('Stored Google Drive credential is invalid');
  const decipher = crypto.createDecipheriv('aes-256-gcm', encryptionKey(), Buffer.from(ivHex, 'hex'));
  decipher.setAuthTag(Buffer.from(tagHex, 'hex'));
  return Buffer.concat([
    decipher.update(Buffer.from(dataHex, 'hex')),
    decipher.final(),
  ]).toString('utf8');
}

export async function getDriveConnection() {
  return DriveConnection.findOne({ key: 'primary' });
}

export async function getDriveAccessToken(connection) {
  if (!connection) throw new Error('Google Drive is not connected');
  const refreshToken = connection.encryptedRefreshToken;
  if (cachedDriveToken?.refreshToken === refreshToken &&
      cachedDriveToken.expiresAt > Date.now() + 60_000) {
    return cachedDriveToken.token;
  }
  if (tokenRefreshInFlight?.refreshToken === refreshToken) {
    return tokenRefreshInFlight.promise;
  }
  const client = createDriveOAuthClient();
  client.setCredentials({ refresh_token: decryptDriveSecret(refreshToken) });
  const refresh = (async () => {
    const { token } = await client.getAccessToken();
    if (!token) throw new Error('Google Drive access token could not be refreshed');
    cachedDriveToken = {
      refreshToken,
      token,
      expiresAt: client.credentials.expiry_date || Date.now() + 50 * 60 * 1000,
    };
    return token;
  })();
  tokenRefreshInFlight = { refreshToken, promise: refresh };
  try {
    return await refresh;
  } finally {
    if (tokenRefreshInFlight?.promise === refresh) tokenRefreshInFlight = null;
  }
}

export async function driveApiRequest(connection, url, options = {}) {
  const token = await getDriveAccessToken(connection);
  const response = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${token}`,
      ...options.headers,
    },
  });
  return response;
}

export async function ensureDriveFolder(connection) {
  if (connection.folderId) return connection.folderId;
  const response = await driveApiRequest(connection, `${DRIVE_API}/files?fields=id`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      name: 'Academy Videos',
      mimeType: 'application/vnd.google-apps.folder',
    }),
  });
  if (!response.ok) throw new Error(`Google Drive folder creation failed (${response.status})`);
  const folder = await response.json();
  connection.folderId = folder.id;
  await connection.save();
  return folder.id;
}

export async function createDriveResumableUpload(connection, { filename, mimeType, size }) {
  const folderId = await ensureDriveFolder(connection);
  const url = new URL(`${DRIVE_UPLOAD_API}/files`);
  url.searchParams.set('uploadType', 'resumable');
  url.searchParams.set('fields', 'id,name,mimeType,size');
  const response = await driveApiRequest(connection, url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=UTF-8',
      'X-Upload-Content-Type': mimeType,
      'X-Upload-Content-Length': String(size),
    },
    body: JSON.stringify({ name: filename, mimeType, parents: [folderId] }),
  });
  if (!response.ok) throw new Error(`Google Drive could not start the video upload (${response.status})`);
  const uploadUrl = response.headers.get('location');
  if (!uploadUrl) throw new Error('Google Drive did not return an upload session');
  const parsedUrl = new URL(uploadUrl);
  if (parsedUrl.protocol !== 'https:' ||
      !['www.googleapis.com', 'upload.googleapis.com'].includes(parsedUrl.hostname) ||
      !parsedUrl.pathname.includes('/upload/drive/v3/files')) {
    throw new Error('Google Drive returned an unexpected upload session URL');
  }
  return uploadUrl;
}

export async function queryDriveUpload(connection, uploadUrl, totalBytes) {
  const response = await driveApiRequest(connection, uploadUrl, {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      'Content-Range': `bytes */${totalBytes}`,
    },
    body: Buffer.alloc(0),
  });
  if (response.status === 308) {
    const range = response.headers.get('range');
    const lastByte = range?.match(/bytes=0-(\d+)/)?.[1];
    return { complete: false, uploadedBytes: lastByte ? Number(lastByte) + 1 : 0 };
  }
  if (response.ok) return { complete: true, file: await response.json() };
  throw new Error(`Google Drive upload status check failed (${response.status})`);
}

export async function sendDriveUploadChunk(connection, uploadUrl, chunk, start, totalBytes) {
  const end = start + chunk.length - 1;
  const response = await driveApiRequest(connection, uploadUrl, {
    method: 'PUT',
    redirect: 'manual',
    headers: {
      'Content-Length': String(chunk.length),
      'Content-Type': 'application/octet-stream',
      'Content-Range': `bytes ${start}-${end}/${totalBytes}`,
    },
    body: chunk,
  });
  if (response.status === 308) {
    const range = response.headers.get('range');
    const lastByte = range?.match(/bytes=0-(\d+)/)?.[1];
    return { complete: false, uploadedBytes: lastByte ? Number(lastByte) + 1 : 0 };
  }
  if (response.ok) return { complete: true, file: await response.json() };
  throw new Error(`Google Drive rejected the video chunk (${response.status})`);
}

export async function deleteDriveFile(connection, fileId) {
  const response = await driveApiRequest(connection, `${DRIVE_API}/files/${encodeURIComponent(fileId)}`, {
    method: 'DELETE',
  });
  if (!response.ok && response.status !== 404) {
    throw new Error(`Google Drive could not delete the video (${response.status})`);
  }
}

export async function getDriveUserEmail(accessToken) {
  const response = await fetch('https://www.googleapis.com/oauth2/v2/userinfo', {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  if (!response.ok) throw new Error('Could not verify the connected Google account');
  const profile = await response.json();
  if (!profile.email) throw new Error('Google did not return an account email');
  return profile.email;
}

export const MAX_DRIVE_VIDEO_BYTES = 5 * 1024 * 1024 * 1024 * 1024;
export const DRIVE_CHUNK_BYTES = 8 * 1024 * 1024;
