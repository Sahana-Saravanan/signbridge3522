import { Router } from 'express';
import mongoose from 'mongoose';
import Conversation from '../models/Conversation.js';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();
router.use(requireAuth);
const escapeRegex = value => value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

router.get('/stats', async (req, res, next) => {
  try {
    const conversations = await Conversation.find({ participants: req.user.sub }).select('durationSeconds status participants segments');
    const totalDuration = conversations.reduce((sum, item) => sum + (item.durationSeconds || 0), 0);
    const connectionIds = new Set(conversations.flatMap(item => item.participants.map(id => id.toString())).filter(id => id !== req.user.sub));
    res.json({
      totalCalls: conversations.length,
      completedCalls: conversations.filter(item => item.status === 'completed').length,
      activeCalls: conversations.filter(item => item.status === 'active').length,
      totalDurationSeconds: totalDuration,
      connections: connectionIds.size,
    });
  } catch (error) { next(error); }
});

router.post('/', async (req, res, next) => {
  try {
    const body = req.body || {};
    const { callId, participantIds = [], startedAt } = body;
    if (typeof callId !== 'string' || !callId.trim() || callId.length > 128 || !Array.isArray(participantIds)) {
      return res.status(400).json({ message: 'A valid callId and participantIds array are required' });
    }
    if (participantIds.some(id => typeof id !== 'string' || !mongoose.isValidObjectId(id))) {
      return res.status(400).json({ message: 'participantIds must contain valid user IDs' });
    }
    const participants = [...new Set([req.user.sub, ...participantIds])];
    if (participants.length > 2) return res.status(400).json({ message: 'A call can have at most two participants' });
    const parsedStartedAt = startedAt === undefined ? new Date() : new Date(startedAt);
    if (Number.isNaN(parsedStartedAt.getTime())) return res.status(400).json({ message: 'startedAt must be a valid date' });
    const conversation = await Conversation.findOneAndUpdate(
      { callId: callId.trim() },
      {
        $setOnInsert: { callId: callId.trim(), startedAt: parsedStartedAt },
        $addToSet: { participants: { $each: participants } },
      },
      { upsert: true, new: true, runValidators: true }
    );
    res.status(201).json(conversation);
  } catch (error) { next(error); }
});

router.post('/:callId/segments', async (req, res, next) => {
  try {
    const body = req.body || {};
    const { source, startSeconds, endSeconds, captionId, speakerName, timestamp } = body;
    const text = typeof body.text === 'string' ? body.text.trim() : '';
    if (!['speech', 'asl', 'chat'].includes(source) || !text) return res.status(400).json({ message: 'Valid source and text are required' });
    if (text.length > 5000) return res.status(400).json({ message: 'Caption text must be 1-5000 characters' });
    if (captionId !== undefined && (typeof captionId !== 'string' || !captionId.trim() || captionId.length > 128)) {
      return res.status(400).json({ message: 'captionId must be a non-empty string of at most 128 characters' });
    }
    if ([startSeconds, endSeconds].some(value => value !== undefined && (!Number.isFinite(value) || value < 0))
      || (startSeconds !== undefined && endSeconds !== undefined && endSeconds < startSeconds)) {
      return res.status(400).json({ message: 'Caption segment times must be non-negative and ordered' });
    }
    const segmentTimestamp = timestamp === undefined ? new Date() : new Date(timestamp);
    if (Number.isNaN(segmentTimestamp.getTime())) return res.status(400).json({ message: 'timestamp must be a valid date' });
    const conversation = await Conversation.findOneAndUpdate(
      {
        callId: req.params.callId,
        participants: req.user.sub,
        ...(captionId ? { 'segments.captionId': { $ne: captionId } } : {}),
      },
      {
        $push: {
          segments: {
            speaker: req.user.sub,
            speakerName: typeof speakerName === 'string' ? speakerName.trim().slice(0, 100) : undefined,
            source,
            text,
            captionId,
            startSeconds,
            endSeconds,
            timestamp: segmentTimestamp,
          },
        },
      },
      { new: true, runValidators: true }
    );
    if (!conversation) {
      const existing = await Conversation.findOne({ callId: req.params.callId, participants: req.user.sub });
      if (existing && captionId && existing.segments.some(segment => segment.captionId === captionId)) {
        return res.status(200).json(existing);
      }
      return res.status(404).json({ message: 'Conversation not found' });
    }
    res.status(201).json(conversation);
  } catch (error) { next(error); }
});

router.post('/:callId/end', async (req, res, next) => {
  try {
    const conversation = await Conversation.findOne({ callId: req.params.callId, participants: req.user.sub });
    if (!conversation) return res.status(404).json({ message: 'Conversation not found' });
    const endedAt = new Date();
    conversation.endedAt = endedAt;
    conversation.durationSeconds = Math.max(0, Math.round((endedAt - conversation.startedAt) / 1000));
    conversation.status = 'completed';
    await conversation.save();
    res.json(conversation);
  } catch (error) { next(error); }
});

router.get('/history', async (req, res, next) => {
  try {
    const page = Number(req.query.page || 1);
    const requestedLimit = Number(req.query.limit || 20);
    if (!Number.isInteger(page) || page < 1 || !Number.isInteger(requestedLimit) || requestedLimit < 1) {
      return res.status(400).json({ message: 'page and limit must be positive integers' });
    }
    const limit = Math.min(100, requestedLimit);
    const skip = (page - 1) * limit;
    const filter = { participants: req.user.sub };
    if (req.query.search) {
      const search = String(req.query.search).trim();
      if (search.length > 100) return res.status(400).json({ message: 'Search query must be at most 100 characters' });
      filter.$or = [
        { callId: { $regex: escapeRegex(search), $options: 'i' } },
        { 'segments.text': { $regex: escapeRegex(search), $options: 'i' } },
      ];
    }
    if (req.query.status) {
      if (!['active', 'completed'].includes(req.query.status)) return res.status(400).json({ message: 'status must be active or completed' });
      filter.status = req.query.status;
    }
    const [conversations, total] = await Promise.all([
      Conversation.find(filter).sort({ startedAt: -1 }).skip(skip).limit(limit),
      Conversation.countDocuments(filter),
    ]);
    res.json({ conversations, page, limit, total, pages: Math.ceil(total / limit) });
  } catch (error) { next(error); }
});

router.get('/:callId', async (req, res, next) => {
  try {
    const conversation = await Conversation.findOne({ callId: req.params.callId, participants: req.user.sub });
    if (!conversation) return res.status(404).json({ message: 'Conversation not found' });
    res.json(conversation);
  } catch (error) { next(error); }
});

router.delete('/:callId', async (req, res, next) => {
  try {
    const result = await Conversation.deleteOne({ callId: req.params.callId, participants: req.user.sub });
    if (!result.deletedCount) return res.status(404).json({ message: 'Conversation not found' });
    res.status(204).end();
  } catch (error) { next(error); }
});

export default router;
