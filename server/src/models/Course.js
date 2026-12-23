import mongoose from 'mongoose';
export default mongoose.model('Course', new mongoose.Schema({
  courseName: { type: String, required: true, unique: true },
  description: String,
  parts: [{
    name: { type: String, required: true, trim: true, maxlength: 100 }
  }],
  durationDays: { type: Number, min: 1, default: null },
  hideContentAfterDuration: { type: Boolean, default: false },
  notesDurationDays: { type: Number, min: 1, default: undefined },
  hideNotesAfterDuration: { type: Boolean, default: undefined },
  videosDurationDays: { type: Number, min: 1, default: undefined },
  hideVideosAfterDuration: { type: Boolean, default: undefined },
  isActive: { type: Boolean, default: true }
}, { timestamps: true }));
