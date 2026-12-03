import { Router } from 'express';
import { login, register } from '../controllers/auth.controller.js';
import User from '../models/User.js';
import bcrypt from 'bcryptjs';
import crypto from 'crypto';
import mongoose from 'mongoose';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();
router.post('/register', register);
router.post('/login', login);
router.get('/me', requireAuth, async (req, res, next) => {
  try {
    const user = await User.findById(req.user.sub);
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ id: user._id, name: user.name, email: user.email, userType: user.userType, role: user.role });
  } catch (error) { next(error); }
});
router.patch('/me', requireAuth, async (req, res, next) => {
  try {
    const allowed = {};
    const body = req.body || {};
    if (typeof body.name === 'string') allowed.name = body.name.trim();
    if (['deaf', 'hearing'].includes(body.userType)) allowed.userType = body.userType;
    const user = await User.findByIdAndUpdate(req.user.sub, allowed, { new: true, runValidators: true });
    if (!user) return res.status(404).json({ message: 'User not found' });
    res.json({ id: user._id, name: user.name, email: user.email, userType: user.userType, role: user.role });
  } catch (error) { next(error); }
});
router.post('/change-password', requireAuth, async (req, res, next) => {
  try {
    const { currentPassword, newPassword } = req.body || {};
    if (!currentPassword || typeof newPassword !== 'string' || newPassword.length < 8) {
      return res.status(400).json({ message: 'Current password and a new password of at least 8 characters are required' });
    }
    const user = await User.findById(req.user.sub).select('+passwordHash');
    if (!user || !(await bcrypt.compare(currentPassword, user.passwordHash))) return res.status(401).json({ message: 'Current password is incorrect' });
    user.passwordHash = await bcrypt.hash(newPassword, 12);
    await user.save();
    res.json({ message: 'Password changed successfully' });
  } catch (error) { next(error); }
});
router.post('/forgot-password', async (req, res, next) => {
  try {
    const email = typeof req.body?.email === 'string' ? req.body.email.toLowerCase().trim() : '';
    if (!email || mongoose.connection.readyState !== 1) {
      return res.json({ message: 'If that email is registered, password reset instructions have been sent.' });
    }
    const user = email ? await User.findOne({ email }).select('+resetPasswordTokenHash +resetPasswordExpires') : null;
    if (user) {
      const resetToken = crypto.randomBytes(32).toString('hex');
      user.resetPasswordTokenHash = crypto.createHash('sha256').update(resetToken).digest('hex');
      user.resetPasswordExpires = new Date(Date.now() + 30 * 60 * 1000);
      await user.save();
      const resetUrl = `${process.env.CLIENT_ORIGIN || 'http://localhost:5173'}/?reset=${resetToken}`;
      if (process.env.SMTP_HOST && process.env.SMTP_USER && process.env.SMTP_PASS) {
        const nodemailer = await import('nodemailer');
        const transporter = nodemailer.default.createTransport({
          host: process.env.SMTP_HOST,
          port: Number(process.env.SMTP_PORT || 587),
          secure: String(process.env.SMTP_SECURE || 'false') === 'true',
          auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASS },
        });
        await transporter.sendMail({
          from: process.env.SMTP_FROM || process.env.SMTP_USER,
          to: user.email,
          subject: 'Reset your SignBridge password',
          text: `Reset your password within 30 minutes: ${resetUrl}`,
        });
      } else if (process.env.NODE_ENV !== 'production') {
        res.locals.resetDevelopmentToken = resetToken;
      }
    }
    const response = { message: 'If that email is registered, password reset instructions have been sent.' };
    if (res.locals.resetDevelopmentToken) response.resetToken = res.locals.resetDevelopmentToken;
    res.json(response);
  } catch (error) { next(error); }
});
router.post('/reset-password', async (req, res, next) => {
  try {
    const body = req.body || {};
    const token = typeof body.token === 'string' ? body.token : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!token || password.length < 8) return res.status(400).json({ message: 'A valid reset token and new password of at least 8 characters are required' });
    if (!/^[a-f0-9]{64}$/i.test(token) || mongoose.connection.readyState !== 1) {
      return res.status(400).json({ message: 'Reset link is invalid or has expired' });
    }
    const tokenHash = crypto.createHash('sha256').update(token).digest('hex');
    const user = await User.findOne({
      resetPasswordTokenHash: tokenHash,
      resetPasswordExpires: { $gt: new Date() },
    }).select('+passwordHash +resetPasswordTokenHash +resetPasswordExpires');
    if (!user) return res.status(400).json({ message: 'Reset link is invalid or has expired' });
    user.passwordHash = await bcrypt.hash(password, 12);
    user.resetPasswordTokenHash = undefined;
    user.resetPasswordExpires = undefined;
    await user.save();
    res.json({ message: 'Password reset successful' });
  } catch (error) { next(error); }
});
export default router;
