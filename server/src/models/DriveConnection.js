import mongoose from 'mongoose';

export default mongoose.model('DriveConnection', new mongoose.Schema({
  key: { type: String, unique: true, default: 'primary' },
  email: { type: String, required: true },
  encryptedRefreshToken: { type: String, required: true },
  folderId: String,
}, { timestamps: true }));
