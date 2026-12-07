import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decryptDriveSecret, encryptDriveSecret } from '../src/storage/driveStorage.js';

test('encrypts and decrypts Drive credentials with the configured key', () => {
  const previousKey = process.env.GOOGLE_DRIVE_TOKEN_KEY;
  process.env.GOOGLE_DRIVE_TOKEN_KEY = '2'.repeat(64);
  try {
    const secret = 'refresh-token-value';
    const encrypted = encryptDriveSecret(secret);
    assert.notEqual(encrypted, secret);
    assert.equal(decryptDriveSecret(encrypted), secret);
    const [iv, tag, data] = encrypted.split(':');
    const corruptedIv = `${iv[0] === '0' ? '1' : '0'}${iv.slice(1)}`;
    assert.throws(() => decryptDriveSecret(`${corruptedIv}:${tag}:${data}`));
  } finally {
    if (previousKey === undefined) delete process.env.GOOGLE_DRIVE_TOKEN_KEY;
    else process.env.GOOGLE_DRIVE_TOKEN_KEY = previousKey;
  }
});
