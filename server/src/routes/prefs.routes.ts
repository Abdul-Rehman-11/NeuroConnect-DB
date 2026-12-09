import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireVerifiedEmail } from '../middleware/auth.js';

const router = Router();

// Communication preferences are for every logged-in role (mentors' show on search cards).
router.use(requireAuth, requireVerifiedEmail);

// The only values we store (the page shows friendlier wording for them).
const communicationSchema = z.object({
  contact: z.enum(['text_only', 'text_or_voice', 'any']),
  reply_time: z.enum(['same_day', 'one_to_two_days', 'within_week']),
  note: z.string().trim().max(200).optional(),
});

// GET /api/me/communication  -> { communication: { contact, reply_time, note? } | null }
router.get('/communication', async (req, res) => {
  const user = await prisma.user.findUnique({
    where: { user_id: req.session.userId! },
    select: { communication_prefs: true },
  });
  if (!user) return res.status(404).json({ error: 'User not found' });

  res.json({ communication: user.communication_prefs });
});

// PUT /api/me/communication  (replaces the saved preferences)
router.put('/communication', async (req, res) => {
  const parsed = communicationSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { contact, reply_time, note } = parsed.data;
  // An empty note is simply not stored.
  const communication = { contact, reply_time, ...(note ? { note } : {}) };

  await prisma.user.update({
    where: { user_id: req.session.userId! },
    data: { communication_prefs: communication },
  });

  res.json({ communication });
});

export default router;
