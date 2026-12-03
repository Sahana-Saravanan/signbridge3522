import express from 'express';
import cors from 'cors';
import mongoose from 'mongoose';
import authRoutes from './routes/auth.routes.js';
import aiRoutes from './routes/ai.routes.js';
import conversationRoutes from './routes/conversation.routes.js';
import adminRoutes from './routes/admin.routes.js';
import { requireAuth } from './middleware/auth.middleware.js';

const app = express();
app.use(cors({ origin: process.env.CLIENT_ORIGIN || 'http://localhost:5173' }));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => res.json({
  status: 'ok',
  service: 'signbridge-backend',
  database: mongoose.connection.readyState === 1 ? 'connected' : 'disconnected',
}));
app.get('/api/webrtc/config', requireAuth, (_req, res) => {
  const stunUrl = process.env.STUN_URL || 'stun:stun.l.google.com:19302';
  const turnUrls = (process.env.TURN_URL || '').split(',').map(value => value.trim()).filter(Boolean);
  const iceServers = [{ urls: stunUrl.split(',').map(value => value.trim()).filter(Boolean) }];
  if (turnUrls.length && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL) {
    iceServers.push({
      urls: turnUrls,
      username: process.env.TURN_USERNAME,
      credential: process.env.TURN_CREDENTIAL,
    });
  }
  res.json({
    stunConfigured: Boolean(stunUrl),
    turnConfigured: turnUrls.length > 0,
    stunUrl,
    turnUrls,
    iceServers,
    credentialMode: process.env.TURN_URL && process.env.TURN_USERNAME && process.env.TURN_CREDENTIAL ? 'configured' : 'missing',
    turnUsernameConfigured: Boolean(process.env.TURN_USERNAME),
    turnCredentialConfigured: Boolean(process.env.TURN_CREDENTIAL),
  });
});
app.use('/api/auth', authRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/conversations', conversationRoutes);
app.use('/api/admin', adminRoutes);
app.use((err, _req, res, _next) => {
  if (err?.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ message: 'Uploaded file exceeds the 25 MB limit' });
  if (err?.name === 'ValidationError' || err?.name === 'CastError') {
    return res.status(400).json({ message: 'Request data is invalid' });
  }
  if (err?.code === 11000) return res.status(409).json({ message: 'A record with these values already exists' });
  console.error(err);
  return res.status(500).json({ message: 'Internal server error' });
});
export default app;
