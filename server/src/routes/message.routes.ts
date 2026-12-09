
import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireVerifiedEmail } from '../middleware/auth.js';

const router = Router();

const sendSchema = z.object({
  content: z.string().trim().min(1).max(2000),
});

// POST /api/matches/:matchId/messages
router.post(
  '/matches/:matchId/messages',
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const matchId = Number(req.params.matchId);

    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: 'Invalid match ID' });
    }

    const parsed = sendSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const senderId = req.session.userId!;

    const match = await prisma.matchRequest.findUnique({
      where: { match_id: matchId },
    });

    if (!match || (match.mentee_id !== senderId && match.mentor_id !== senderId)) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (match.status !== 'accepted') {
      return res.status(403).json({
        error: 'You can only message within an accepted match',
      });
    }

    const message = await prisma.message.create({
      data: {
        match_id: matchId,
        sender_id: senderId,
        content: parsed.data.content,
      },
    });

    return res.status(201).json({ message });
  }
);

// GET /api/matches/:matchId/messages
router.get(
  '/matches/:matchId/messages',
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const matchId = Number(req.params.matchId);

    if (!Number.isInteger(matchId) || matchId <= 0) {
      return res.status(400).json({ error: 'Invalid match ID' });
    }

    const userId = req.session.userId!;

    const match = await prisma.matchRequest.findUnique({
      where: { match_id: matchId },
    });

    if (!match || (match.mentee_id !== userId && match.mentor_id !== userId)) {
      return res.status(404).json({ error: 'Match not found' });
    }

    if (match.status !== 'accepted' && match.status !== 'ended') {
      return res.status(403).json({
        error: 'You can only read messages in accepted or ended matches',
      });
    }

    const limitValue = req.query.limit ?? '30';
    const beforeValue = req.query.before;

    const limit = Number(limitValue);

    if (!Number.isInteger(limit) || limit < 1 || limit > 100) {
      return res.status(400).json({
        error: 'Limit must be an integer between 1 and 100',
      });
    }

    let before: number | undefined;

    if (beforeValue !== undefined) {
      before = Number(beforeValue);

      if (!Number.isInteger(before) || before <= 0) {
        return res.status(400).json({ error: 'Invalid before message ID' });
      }
    }

    const messages = await prisma.message.findMany({
      where: {
        match_id: matchId,
        is_hidden: false,
        ...(before !== undefined
          ? { message_id: { lt: before } }
          : {}),
      },
      include: {
        sender: {
          select: {
            user_id: true,
            display_name: true,
          },
        },
      },
      orderBy: { message_id: 'desc' },
      take: limit + 1,
    });

    const hasMore = messages.length > limit;
    const page = messages.slice(0, limit).reverse();

    const next_before = hasMore ? page[0].message_id : null;

    return res.json({
      messages: page,
      next_before,
    });
  }
);

export default router;
