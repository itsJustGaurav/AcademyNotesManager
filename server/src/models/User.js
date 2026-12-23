import mongoose from 'mongoose';
const userSchema = new mongoose.Schema({
  name: { type: String, required: true },
  email: { type: String, unique: true, required: true, lowercase: true },
  googleId: { type: String, unique: true, sparse: true },
  role: { type: String, enum: ['student','admin'], default: 'student' },
  selectedCourse: { type: mongoose.Schema.Types.ObjectId, ref: 'Course' },
  courseAccessStartedAt: { type: Date },
  selectedCoursePart: { type: mongoose.Schema.Types.ObjectId, default: null },
  selectedCourseParts: [{ type: mongoose.Schema.Types.ObjectId, default: undefined }],
  status: { type: String, enum: ['pending','approved','rejected','blocked'], default: 'pending' },
  deviceId: { type: String },
  createdAt: { type: Date, default: Date.now }
});
export default mongoose.model('User', userSchema);
