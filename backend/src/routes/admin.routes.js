import { Router } from 'express';
import User from '../models/User.js';
import Conversation from '../models/Conversation.js';
import { requireAuth, requireAdmin } from '../middleware/auth.middleware.js';

const router = Router();
router.use(requireAuth, requireAdmin);

router.get('/stats', async (_req, res, next) => {
  try {
    const [totalUsers, deafUsers, hearingUsers, totalCalls, activeCalls] = await Promise.all([
      User.countDocuments(),
      User.countDocuments({ userType: 'deaf' }),
      User.countDocuments({ userType: 'hearing' }),
      Conversation.countDocuments(),
      Conversation.countDocuments({ status: 'active' }),
    ]);
    res.json({ totalUsers, deafUsers, hearingUsers, totalCalls, activeCalls });
  } catch (error) { next(error); }
});

router.get('/users', async (_req, res, next) => {
  try {
    const users = await User.find().select('name email userType role active createdAt').sort({ createdAt: -1 }).limit(200);
    res.json(users);
  } catch (error) { next(error); }
});

router.patch('/users/:id/status', async (req, res, next) => {
  try {
    const active = req.body?.active;
    if (typeof active !== 'boolean') return res.status(400).json({ message: 'active must be boolean' });
    const user = await User.findByIdAndUpdate(req.params.id, { active }, { new: true, runValidators: true });
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ id: user._id, name: user.name, active: user.active });
  } catch (error) { next(error); }
});

export default router;
