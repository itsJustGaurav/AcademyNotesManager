import 'dotenv/config';
import mongoose from 'mongoose';
import { Worker } from 'bullmq';
import IORedis from 'ioredis';
import { configureMongoDns } from '../config/mongoDns.js';
import { createRedisConnectionOptions } from '../config/redisConnection.js';
import Video from '../models/Video.js';
import { ensureVideoStorage } from '../storage/videoStorage.js';
import { processVideoJob, VIDEO_QUEUE_NAME } from '../storage/videoProcessing.js';

async function startWorker() {
  if (!process.env.MONGO_URI) throw new Error('MONGO_URI is required');
  configureMongoDns();
  ensureVideoStorage();
  await mongoose.connect(process.env.MONGO_URI);

  const concurrency = process.env.VIDEO_WORKER_CONCURRENCY
    ? Number(process.env.VIDEO_WORKER_CONCURRENCY)
    : 1;
  if (!Number.isInteger(concurrency) || concurrency < 1) {
    throw new Error('VIDEO_WORKER_CONCURRENCY must be a positive integer');
  }
  const redisConnection = new IORedis(createRedisConnectionOptions());
  const worker = new Worker(
    VIDEO_QUEUE_NAME,
    processVideoJob,
    {
      connection: redisConnection,
      concurrency,
    },
  );

  worker.on('completed', (job) => {
    console.info(`[video worker] Completed job ${job.id}`);
  });
  worker.on('failed', (job, error) => {
    console.error(`[video worker] Job ${job?.id || '(unknown)'} failed`, error);
    if (!job || job.attemptsMade < (Number(job.opts.attempts) || 1)) return;
    void Video.updateOne(
      { _id: job.data.videoId, status: 'processing' },
      {
        $set: {
          status: 'failed',
          processingStage: 'Processing failed',
          errorMessage: error.message?.slice(0, 1000) || 'Video processing failed',
        },
      },
    ).catch((updateError) => {
      console.error('[video worker] Could not save final job status', updateError);
    });
  });
  worker.on('error', (error) => {
    console.error('[video worker] Worker error', error);
  });

  console.info(`[video worker] Listening on ${VIDEO_QUEUE_NAME} (concurrency ${concurrency})`);
  let closing = false;
  const shutdown = async (signal) => {
    if (closing) return;
    closing = true;
    console.info(`[video worker] Received ${signal}; shutting down`);
    try {
      await worker.close();
    } catch (error) {
      console.error('[video worker] Worker shutdown failed', error);
      process.exitCode = 1;
    }
    try {
      if (redisConnection.status !== 'end') await redisConnection.quit();
    } catch (error) {
      console.error('[video worker] Redis disconnect failed', error);
      process.exitCode = 1;
    }
    try {
      await mongoose.disconnect();
    } catch (error) {
      console.error('[video worker] MongoDB disconnect failed', error);
      process.exitCode = 1;
    }
  };
  process.once('SIGINT', () => { void shutdown('SIGINT'); });
  process.once('SIGTERM', () => { void shutdown('SIGTERM'); });
}

startWorker().catch(async (error) => {
  console.error('[video worker] Startup failed', error);
  try {
    await mongoose.disconnect();
  } catch (disconnectError) {
    console.error('[video worker] MongoDB disconnect failed', disconnectError);
  }
  process.exitCode = 1;
});
