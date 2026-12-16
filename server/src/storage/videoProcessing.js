import { Queue } from 'bullmq';
import IORedis from 'ioredis';
import Video from '../models/Video.js';
import { createRedisConnectionOptions } from '../config/redisConnection.js';
import { transcodeVideo } from './videoStorage.js';

export const VIDEO_QUEUE_NAME = 'video-processing';

const queueOptions = {
  attempts: 3,
  backoff: { type: 'exponential', delay: 5000 },
  removeOnComplete: { age: 24 * 60 * 60, count: 1000 },
  removeOnFail: { age: 7 * 24 * 60 * 60, count: 1000 },
};
const localScheduledVideoIds = new Set();
let videoQueue;
let queueRedisConnection;
let localProcessingQueue = Promise.resolve();

function getVideoQueue() {
  if (!videoQueue) {
    queueRedisConnection = new IORedis(createRedisConnectionOptions());
    videoQueue = new Queue(VIDEO_QUEUE_NAME, {
      connection: queueRedisConnection,
      defaultJobOptions: queueOptions,
    });
  }
  return videoQueue;
}

async function enqueueVideo(video, { force = false } = {}) {
  const queue = getVideoQueue();
  const jobId = String(video._id);
  const existingJob = await queue.getJob(jobId);
  if (existingJob) {
    const state = await existingJob.getState();
    if (['active', 'waiting', 'delayed', 'waiting-children', 'prioritized'].includes(state)) {
      if (force) throw new Error('Video is already queued for processing');
      return existingJob;
    }
    await existingJob.remove();
  }

  return queue.add(
    'transcode-video',
    { videoId: jobId },
    { jobId },
  );
}

export async function processVideoJob(jobOrVideo) {
  const job = jobOrVideo?.data ? jobOrVideo : null;
  const video = job
    ? await Video.findById(job.data.videoId)
    : jobOrVideo;
  if (!video || video.status === 'ready') return;

  try {
    await Video.updateOne(
      { _id: video._id },
      {
        $set: {
          status: 'processing',
          processingProgress: 0,
          processingStage: 'Starting video processing',
          errorMessage: null,
        },
      },
    );
    let lastReportedProgress = 0;
    let lastReportedStage = 'Starting video processing';
    await transcodeVideo(video.storageName, async (progress, stage) => {
      const targetProgress = Math.max(
        lastReportedProgress,
        Math.min(99, Math.round(progress)),
      );
      if (targetProgress === lastReportedProgress && stage === lastReportedStage) return;
      const progressAdvanced = targetProgress > lastReportedProgress;
      for (let nextProgress = lastReportedProgress + 1; nextProgress <= targetProgress; nextProgress += 1) {
        await Promise.all([
          job?.updateProgress(nextProgress),
          Video.updateOne(
            { _id: video._id },
            { $set: { processingProgress: nextProgress, processingStage: stage } },
          ),
        ]);
        lastReportedProgress = nextProgress;
      }
      if (!progressAdvanced && stage !== lastReportedStage) {
        await Promise.all([
          job?.updateProgress(lastReportedProgress),
          Video.updateOne(
            { _id: video._id },
            { $set: { processingProgress: lastReportedProgress, processingStage: stage } },
          ),
        ]);
      }
      lastReportedStage = stage;
    });
    await Video.updateOne(
      { _id: video._id },
      {
        $set: {
          status: 'ready',
          processingProgress: 100,
          processingStage: 'Ready',
          errorMessage: null,
        },
      },
    );
  } catch (error) {
    const attempts = Number(job?.opts.attempts) || 1;
    const isFinalAttempt = !job || job.attemptsMade + 1 >= attempts;
    await Video.updateOne(
      { _id: video._id },
      {
        $set: {
          status: isFinalAttempt ? 'failed' : 'processing',
          processingStage: isFinalAttempt
            ? 'Processing failed'
            : `Retrying processing (${job.attemptsMade + 2}/${attempts})`,
          errorMessage: error.message?.slice(0, 1000) || 'Video processing failed',
        },
      },
    );
    if (job) throw error;
    console.error('[video processing] Transcoding failed', {
      videoId: video._id,
      error,
    });
  }
}

function scheduleInProcess(video, { force = false } = {}) {
  const videoId = String(video._id);
  if (localScheduledVideoIds.has(videoId)) {
    if (force) throw new Error('Video is already queued for processing');
    return;
  }
  localScheduledVideoIds.add(videoId);

  localProcessingQueue = localProcessingQueue
    .then(() => processVideoJob(video))
    .catch((error) => {
      console.error('[video processing] Unexpected queue failure', {
        videoId,
        error,
      });
    })
    .finally(() => localScheduledVideoIds.delete(videoId));
}

export async function scheduleVideoProcessing(video, options = {}) {
  if (process.env.REDIS_URL) return enqueueVideo(video, options);
  scheduleInProcess(video, options);
  return null;
}

export async function recoverPendingVideoProcessing() {
  const videos = await Video.find({ status: 'processing' }).select('_id storageName status');
  if (process.env.REDIS_URL) {
    const queue = getVideoQueue();
    await queue.waitUntilReady();
    for (const video of videos) await enqueueVideo(video);
    return;
  }
  for (const video of videos) scheduleInProcess(video);
}

export async function closeVideoQueue() {
  if (videoQueue) await videoQueue.close();
  if (queueRedisConnection && queueRedisConnection.status !== 'end') {
    await queueRedisConnection.quit();
  }
}
