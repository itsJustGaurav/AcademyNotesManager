import 'dotenv/config';
import mongoose from 'mongoose';
import app from './app.js';
import { configureMongoDns } from './config/mongoDns.js';
import Session from './models/Session.js';
import Note from './models/Note.js';
import Video from './models/Video.js';
import { migrateLegacyPdfs } from './storage/pdfStorage.js';
import { ensureVideoStorage } from './storage/videoStorage.js';
import {
  closeVideoQueue,
  recoverPendingVideoProcessing,
} from './storage/videoProcessing.js';

async function startServer() {
  const port = Number(process.env.PORT) || 5000;
  const mongoUri = process.env.MONGO_URI;
  if (!mongoUri) throw new Error('MONGO_URI is required');

  configureMongoDns();
  ensureVideoStorage();
  await mongoose.connect(mongoUri);
  const videoIndexes = await Video.collection.indexes();
  const legacyDriveFileIndex = videoIndexes.find((index) => index.name === 'driveFileId_1');
  if (legacyDriveFileIndex) {
    await Video.collection.dropIndex('driveFileId_1');
    console.log('Dropped legacy video index: driveFileId_1');
  }
  const collectionName = Session.collection.collectionName;
  const collectionExists = await mongoose.connection.db
    .listCollections({ name: collectionName }, { nameOnly: true })
    .hasNext();
  if (!collectionExists) await Session.createCollection();

  const indexes = await Session.collection.indexes();
  for (const index of indexes) {
    const keys = Object.keys(index.key);
    if (
      index.name !== '_id_' &&
      index.key.userId === 1 &&
      (keys.length === 1 ||
        (keys.length === 2 && index.key.deviceId === 1))
    ) {
      await Session.collection.dropIndex(index.name);
    }
  }
  const duplicateGroups = await Session.collection
    .aggregate([
      { $sort: { updatedAt: -1, createdAt: -1, _id: -1 } },
      { $group: { _id: '$userId', sessionIds: { $push: '$_id' } } },
      { $match: { $expr: { $gt: [{ $size: '$sessionIds' }, 1] } } },
      {
        $project: {
          _id: 0,
          duplicateIds: {
            $slice: [
              '$sessionIds',
              1,
              { $subtract: [{ $size: '$sessionIds' }, 1] },
            ],
          },
        },
      },
    ])
    .toArray();
  const duplicateIds = duplicateGroups.flatMap((group) => group.duplicateIds);
  if (duplicateIds.length) {
    await Session.collection.deleteMany({ _id: { $in: duplicateIds } });
  }
  await Session.collection.createIndex(
    { userId: 1 },
    { unique: true, name: 'userId_1' },
  );
  await Session.init();
  await migrateLegacyPdfs(Note);
  await recoverPendingVideoProcessing();
  console.log('MongoDB connected');
  mongoose.connection.on('error', (error) => {
    console.error('MongoDB connection error:', error);
  });

  const server = app.listen(port, '0.0.0.0', () => {
    console.log(`API listening on 0.0.0.0:${port}`);
  });
  server.on('error', async (error) => {
    console.error('HTTP server failed:', error);
    try {
      await closeVideoQueue();
      await mongoose.disconnect();
    } catch (disconnectError) {
      console.error('API dependency shutdown failed after HTTP server error:', disconnectError);
    }
    process.exitCode = 1;
  });
  let shuttingDown = false;
  const shutdown = (signal) => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`Received ${signal}; shutting down API`);
    server.close(async (error) => {
      if (error) {
        console.error('HTTP server shutdown failed:', error);
        process.exitCode = 1;
      }
      try {
        await closeVideoQueue();
        await mongoose.disconnect();
      } catch (shutdownError) {
        console.error('API dependency shutdown failed:', shutdownError);
        process.exitCode = 1;
      }
    });
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

startServer().catch((error) => {
  console.error('Application startup failed:', error);
  process.exitCode = 1;
});
