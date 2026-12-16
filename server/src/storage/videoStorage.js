import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';

export const videoUploadDir = path.resolve(process.env.VIDEO_DIR || 'private_videos');

export function ensureVideoStorage() {
  fs.mkdirSync(videoUploadDir, { recursive: true });
}

export function videoDirectory(storageName) {
  return path.join(videoUploadDir, storageName);
}

function runFfmpeg(args) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    let stderr = '';
    ffmpeg.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    ffmpeg.once('error', reject);
    ffmpeg.once('close', (code) => {
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split('\n').slice(-8).join('\n') || `FFmpeg exited with code ${code}`));
    });
  });
}

export async function transcodeVideo(storageName) {
  ensureVideoStorage();
  const source = videoDirectory(storageName);
  if (!fs.existsSync(source)) {
    throw new Error('Source video file is missing');
  }
  const outputDir = path.join(videoUploadDir, `${storageName}.hls`);
  fs.rmSync(outputDir, { recursive: true, force: true });
  fs.mkdirSync(outputDir, { recursive: true });

  const variants = [
    { name: '360p', height: 360, bandwidth: 800000, resolution: '640x360' },
    { name: '720p', height: 720, bandwidth: 2500000, resolution: '1280x720' },
    { name: '1080p', height: 1080, bandwidth: 5000000, resolution: '1920x1080' },
  ];

  for (const variant of variants) {
    await runFfmpeg([
      '-y', '-i', source,
      '-vf', `scale=-2:${variant.height}`,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '23',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
      '-hls_time', '4',
      '-hls_playlist_type', 'vod',
      '-hls_segment_filename', path.join(outputDir, `${variant.name}_%03d.ts`),
      path.join(outputDir, `${variant.name}.m3u8`),
    ]);
  }

  fs.writeFileSync(
    path.join(outputDir, 'master.m3u8'),
    `#EXTM3U\n${variants.map((variant) =>
      `#EXT-X-STREAM-INF:BANDWIDTH=${variant.bandwidth},RESOLUTION=${variant.resolution}\n${variant.name}.m3u8`
    ).join('\n')}\n`,
  );
  return outputDir;
}

export function deleteVideoFiles(storageName) {
  fs.rmSync(videoDirectory(storageName), { force: true });
  fs.rmSync(path.join(videoUploadDir, `${storageName}.hls`), { recursive: true, force: true });
}
