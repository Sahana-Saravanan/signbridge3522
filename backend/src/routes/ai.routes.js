import { Router } from 'express';
import multer from 'multer';
import { requireAuth } from '../middleware/auth.middleware.js';

const router = Router();
router.use(requireAuth);
const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: 25 * 1024 * 1024 },
});

router.get('/sign/status', async (_req, res) => {
  const aiUrl = process.env.AI_BASE_URL || 'http://127.0.0.1:8000';
  try {
    const response = await fetch(`${aiUrl}/sign/status`);
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ message: 'ASL recognition service unavailable', detail: error.message });
  }
});

router.post('/speech/transcribe', upload.single('file'), async (req, res) => {
  if (!req.file) return res.status(400).json({ message: 'Audio file is required' });
  const aiUrl = process.env.AI_BASE_URL || 'http://127.0.0.1:8000';
  const form = new FormData();
  form.append('file', new Blob([req.file.buffer], { type: req.file.mimetype }), req.file.originalname);
  const params = new URLSearchParams();
  if (req.body.language) params.set('language', req.body.language);
  try {
    const response = await fetch(`${aiUrl}/speech/transcribe${params.toString() ? `?${params}` : ''}`, {
      method: 'POST',
      headers: { 'X-Service-Key': process.env.AI_SERVICE_API_KEY || '' },
      body: form,
    });
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ message: 'AI transcription service unavailable', detail: error.message });
  }
});

router.post('/sign/recognize', async (req, res) => {
  const aiUrl = process.env.AI_BASE_URL || 'http://127.0.0.1:8000';
  try {
    const response = await fetch(`${aiUrl}/sign/recognize`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Key': process.env.AI_SERVICE_API_KEY || '',
      },
      body: JSON.stringify(req.body),
    });
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ message: 'ASL recognition service unavailable', detail: error.message });
  }
});

router.post('/evaluation/report', async (req, res) => {
  const aiUrl = process.env.AI_BASE_URL || 'http://127.0.0.1:8000';
  try {
    const response = await fetch(`${aiUrl}/evaluation/report`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Service-Key': process.env.AI_SERVICE_API_KEY || '',
      },
      body: JSON.stringify(req.body),
    });
    const data = await response.json();
    return res.status(response.status).json(data);
  } catch (error) {
    return res.status(502).json({ message: 'AI evaluation service unavailable', detail: error.message });
  }
});

export default router;
