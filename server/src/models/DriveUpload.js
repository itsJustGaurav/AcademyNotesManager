import mongoose from 'mongoose';

export default mongoose.model('DriveUpload', new mongoose.Schema({
  userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  title: { type: String, required: true },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  coursePartId: { type: mongoose.Schema.Types.ObjectId, default: null },
  originalName: { type: String, required: true },
  mimeType: { type: String, required: true },
  totalBytes: { type: Number, required: true },
  uploadedBytes: { type: Number, default: 0 },
  encryptedUploadUrl: { type: String, required: true },
  expiresAt: { type: Date, required: true, expires: 0 },
}, { timestamps: true }));
