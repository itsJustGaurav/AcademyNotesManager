import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const videoUploadDir = path.resolve(process.env.VIDEO_DIR || 'private_videos');

export function ensureVideoStorage() {
  fs.mkdirSync(videoUploadDir, { recursive: true });
}

export function videoDirectory(storageName) {
  return path.join(videoUploadDir, storageName);
}

export function parseFfmpegProgressTime(key, value) {
  if (key === 'out_time_us' || key === 'out_time_ms') {
    const raw = Number(value);
    return Number.isFinite(raw) && raw >= 0 ? raw / 1_000_000 : null;
  }
  if (key === 'out_time') {
    const match = String(value).match(/^(\d+):(\d{2}):(\d{2}(?:\.\d+)?)$/);
    if (!match) return null;
    return Number(match[1]) * 3600 + Number(match[2]) * 60 + Number(match[3]);
  }
  return null;
}

export async function assembleVideoChunks(chunkDir, destination, chunkCount) {
  async function* chunks() {
    for (let index = 0; index < chunkCount; index += 1) {
      const chunkPath = path.join(chunkDir, String(index).padStart(6, '0'));
      for await (const chunk of fs.createReadStream(chunkPath, {
        highWaterMark: 1024 * 1024,
      })) {
        yield chunk;
      }
    }
  }

  await pipeline(
    Readable.from(chunks()),
    fs.createWriteStream(destination, {
      flags: 'wx',
      highWaterMark: 1024 * 1024,
    }),
  );
}

function runFfmpeg(args, onProgress) {
  return new Promise((resolve, reject) => {
    const ffmpeg = spawn(process.env.FFMPEG_PATH || 'ffmpeg', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stderr = '';
    let stdout = '';
    let progressQueue = Promise.resolve();
    let progressError = null;
    ffmpeg.stderr.on('data', (chunk) => {
      stderr = `${stderr}${chunk.toString()}`.slice(-16_384);
    });
    if (onProgress) {
      ffmpeg.stdout.on('data', (chunk) => {
        stdout += chunk.toString();
        const lines = stdout.split('\n');
        stdout = lines.pop();
        for (const line of lines) {
          const match = line.trim().match(/^(out_time_ms|out_time_us)=(\d+)$/);
          if (!match) continue;
          const elapsedSeconds = parseFfmpegProgressTime(match[1], match[2]);
          if (elapsedSeconds === null) continue;
          progressQueue = progressQueue
            .then(() => progressError ? undefined : onProgress(elapsedSeconds))
            .catch((error) => {
              progressError = error;
              ffmpeg.kill();
            });
        }
      });
    }
    ffmpeg.once('error', reject);
    ffmpeg.once('close', (code) => {
      progressQueue.then(() => {
        if (progressError) reject(progressError);
        else if (code === 0) resolve();
        else reject(new Error(stderr.trim().split('\n').slice(-8).join('\n') || `FFmpeg exited with code ${code}`));
      });
    });
  });
}

function runFfprobe(args) {
  return new Promise((resolve, reject) => {
    const ffprobe = spawn(process.env.FFPROBE_PATH || 'ffprobe', args, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    ffprobe.stdout.on('data', (chunk) => { stdout += chunk.toString(); });
    ffprobe.stderr.on('data', (chunk) => { stderr += chunk.toString(); });
    ffprobe.once('error', reject);
    ffprobe.once('close', (code) => {
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || `FFprobe exited with code ${code}`));
    });
  });
}

export async function transcodeVideo(storageName, onProgress) {
  ensureVideoStorage();
  const source = videoDirectory(storageName);
  if (!fs.existsSync(source)) {
    throw new Error('Source video file is missing');
  }
  let durationSeconds = 0;
  try {
    const probe = await runFfprobe([
      '-v', 'error',
      '-show_entries', 'format=duration',
      '-of', 'default=noprint_wrappers=1:nokey=1',
      source,
    ]);
    durationSeconds = Number.parseFloat(probe.trim()) || 0;
  } catch (error) {
    console.warn('[video processing] Could not determine video duration', {
      storageName,
      error: error.message,
    });
  }
  const outputDir = path.join(videoUploadDir, `${storageName}.hls`);
  await fs.promises.rm(outputDir, { recursive: true, force: true });
  await fs.promises.mkdir(outputDir, { recursive: true });

  const variants = [
    { name: '360p', height: 360, bandwidth: 800000, resolution: '640x360' },
    { name: '720p', height: 720, bandwidth: 2500000, resolution: '1280x720' },
    { name: '1080p', height: 1080, bandwidth: 5000000, resolution: '1920x1080' },
  ];

  for (const variant of variants) {
    const variantIndex = variants.indexOf(variant);
    await onProgress?.(
      Math.round((variantIndex / variants.length) * 100),
      `Processing ${variant.name} stream`,
    );
    await runFfmpeg([
      '-y', '-nostats', '-filter_threads', '1', '-i', source,
      '-vf', `scale=-2:${variant.height}`,
      '-c:v', 'libx264', '-threads', '2', '-preset', 'veryfast', '-crf', '23',
      '-c:a', 'aac', '-b:a', '128k', '-ac', '2',
      '-hls_time', '4',
      '-hls_playlist_type', 'vod',
      '-progress', 'pipe:1',
      '-hls_segment_filename', path.join(outputDir, `${variant.name}_%03d.ts`),
      path.join(outputDir, `${variant.name}.m3u8`),
    ], durationSeconds > 0
      ? (elapsedSeconds) => {
          const variantProgress = Math.min(1, elapsedSeconds / durationSeconds);
          const overallProgress = Math.min(99, Math.round(
            ((variantIndex + variantProgress) / variants.length) * 100,
          ));
          onProgress?.(overallProgress, `Processing ${variant.name} stream`);
        }
      : undefined);
  }

  await fs.promises.writeFile(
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
