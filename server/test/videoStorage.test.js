import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { assembleVideoChunks } from '../src/storage/videoStorage.js';

test('assembles chunks as a streamed file in order', async () => {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'academy-video-chunks-'));
  const chunkDir = path.join(tempDir, 'chunks');
  const destination = path.join(tempDir, 'video.mp4');

  try {
    await fs.mkdir(chunkDir);
    await fs.writeFile(path.join(chunkDir, '000000'), 'first-');
    await fs.writeFile(path.join(chunkDir, '000001'), 'second');
    await assembleVideoChunks(chunkDir, destination, 2);
    assert.equal(await fs.readFile(destination, 'utf8'), 'first-second');
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true });
  }
});
