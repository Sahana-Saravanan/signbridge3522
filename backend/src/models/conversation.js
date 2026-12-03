import mongoose from 'mongoose';

const segmentSchema = new mongoose.Schema({
  speaker: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  speakerName: { type: String, trim: true },
  source: { type: String, enum: ['speech', 'asl', 'chat'], required: true },
  text: { type: String, required: true, maxlength: 5000 },
  captionId: { type: String, trim: true, maxlength: 128 },
  timestamp: { type: Date, default: Date.now },
  startSeconds: { type: Number, min: 0 },
  endSeconds: { type: Number, min: 0 },
}, { _id: true });

const conversationSchema = new mongoose.Schema({
  callId: { type: String, required: true, unique: true, index: true },
  participants: [{ type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true }],
  startedAt: { type: Date, default: Date.now },
  endedAt: { type: Date },
  durationSeconds: { type: Number, default: 0, min: 0 },
  segments: [segmentSchema],
  status: { type: String, enum: ['active', 'completed'], default: 'active' },
}, { timestamps: true });

export default mongoose.model('Conversation', conversationSchema);
