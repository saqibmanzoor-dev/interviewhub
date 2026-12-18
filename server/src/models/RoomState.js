import mongoose from 'mongoose';

const roomStateSchema = new mongoose.Schema({
  meetingCode: { type: String, required: true, unique: true, index: true },
  activeCode: { type: String, default: '' },
  activeLanguage: { type: String, default: 'javascript' },
  participants: [{
    sessionId: { type: String, required: true },
    peerId: { type: String, default: '' },
    name: { type: String, default: 'Participant' },
    role: { type: String, default: 'candidate' },
    avatar: { type: String, default: '' },
    mic: { type: Boolean, default: true },
    video: { type: Boolean, default: true },
    lastSeen: { type: Date, default: Date.now }
  }],
  messages: [{
    id: { type: String, required: true },
    senderName: { type: String, default: 'Participant' },
    senderRole: { type: String, default: 'candidate' },
    message: { type: String, required: true },
    createdAt: { type: Date, default: Date.now }
  }],
  signals: [{
    signalId: { type: String, required: true },
    fromSessionId: { type: String, required: true },
    toSessionId: { type: String, required: true },
    type: { type: String, required: true },
    payload: { type: mongoose.Schema.Types.Mixed },
    createdAt: { type: Date, default: Date.now }
  }]
}, {
  timestamps: true
});

export default mongoose.model('RoomState', roomStateSchema);
