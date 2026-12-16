import Video from '../models/Video.js';
import { transcodeVideo } from './videoStorage.js';

let processingQueue = Promise.resolve();
const scheduledVideoIds = new Set();

async function processVideo(video) {
  try {
    await Video.updateOne(
      { _id: video._id },
      { $set: { processingProgress: 0, processingStage: 'Starting video processing' } },
    );
    let lastReportedProgress = -1;
    let lastReportedStage = '';
    await transcodeVideo(video.storageName, async (progress, stage) => {
      if (progress === lastReportedProgress && stage === lastReportedStage) return;
      lastReportedProgress = progress;
      lastReportedStage = stage;
      await Video.updateOne(
        { _id: video._id },
        { $set: { processingProgress: progress, processingStage: stage } },
      );
    });
    await Video.updateOne(
      { _id: video._id },
      { $set: { status: 'ready', processingProgress: 100, processingStage: 'Ready', errorMessage: null } },
    );
  } catch (error) {
    console.error('[video processing] Transcoding failed', {
      videoId: video._id,
      error,
    });
    try {
      await Video.updateOne(
        { _id: video._id },
        {
          $set: {
            status: 'failed',
            processingStage: 'Processing failed',
            errorMessage: error.message?.slice(0, 1000) || 'Video processing failed',
          },
        },
      );
    } catch (updateError) {
      console.error('[video processing] Failed to save processing status', {
        videoId: video._id,
        error: updateError,
      });
    }
  }
}

export function scheduleVideoProcessing(video, options = {}) {
  const videoId = String(video._id);
  if (scheduledVideoIds.has(videoId) && !options.force) return;
  scheduledVideoIds.add(videoId);

  processingQueue = processingQueue
    .then(() => processVideo(video))
    .catch((error) => {
      console.error('[video processing] Unexpected queue failure', {
        videoId,
        error,
      });
    })
    .finally(() => scheduledVideoIds.delete(videoId));
}

export async function recoverPendingVideoProcessing() {
  const videos = await Video.find({ status: 'processing' }).select('_id storageName');
  for (const video of videos) scheduleVideoProcessing(video);
}
