import mongoose from 'mongoose';

export default mongoose.model('Video', new mongoose.Schema({
  title: { type: String, required: true, trim: true, maxlength: 180 },
  courseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Course', required: true },
  coursePartId: { type: mongoose.Schema.Types.ObjectId, default: null },
  storageName: { type: String, required: true },
  originalName: String,
  uploadedBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User' },
  status: { type: String, enum: ['processing', 'ready', 'failed'], default: 'processing' },
  processingProgress: { type: Number, min: 0, max: 100, default: 0 },
  processingStage: { type: String, default: '' },
  errorMessage: String,
  durationSeconds: Number,
  isPublished: { type: Boolean, default: true }
}, { timestamps: true }));
