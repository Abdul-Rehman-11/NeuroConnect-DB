import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { requireAuth, requireRoles, requireVerifiedEmail } from '../middleware/auth.js';
import { sqlOne, sendDbError } from '../lib/db.js';

const router = Router();

router.use(requireAuth, requireVerifiedEmail, requireRoles('admin', 'moderator'));

const listQuerySchema = z.object({
  status: z.enum(['pending', 'approved', 'rejected']).optional(),
});

// FR3.2: decisions carry a reason. A rejection must explain itself.
const reviewSchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    reason: z.string().trim().min(3, 'Please give a short reason').max(500).optional(),
  })
  .refine((v) => v.decision === 'approved' || !!v.reason, {
    message: 'A reason is required when rejecting an application',
    path: ['reason'],
  });

const idParam = z.coerce.number().int().positive();

// GET /api/admin/mentors?status=pending
router.get('/mentors', async (req, res) => {
  const parsed = listQuerySchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const applications = await prisma.mentorProfile.findMany({
    where: parsed.data.status ? { verification_status: parsed.data.status } : undefined,
    include: {
      user: {
        select: { user_id: true, display_name: true, email: true, created_at: true },
      },
      reviewer: {
        select: { user_id: true, display_name: true },
      },
    },
    orderBy: { mentor_profile_id: 'asc' },
  });

  res.json({ applications });
});

// PATCH /api/admin/mentors/:profileId/review
router.patch('/mentors/:profileId/review', async (req, res) => {
  const profileId = idParam.safeParse(req.params.profileId);
  if (!profileId.success) return res.status(400).json({ error: 'Invalid profile ID' });

  const parsed = reviewSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  // Stored procedure sp_review_mentor: locks the row, refuses self-review and double review,
  // updates the profile and writes the audit entry in one transaction.
  try {
    const profile = await sqlOne(
      'SELECT * FROM sp_review_mentor($1, $2, $3::"VerificationStatus", $4)',
      [profileId.data, req.session.userId!, parsed.data.decision, parsed.data.reason ?? null]
    );
    res.json({ message: `Mentor application ${parsed.data.decision}`, profile });
  } catch (err) {
    if (sendDbError(res, err)) return;
    throw err;
  }
});

// GET /api/admin/stats  -> one row from the v_platform_stats view
router.get('/stats', async (_req, res) => {
  const stats = await sqlOne('SELECT * FROM v_platform_stats');
  // count(*) comes back as a string (bigint); turn every value into a number.
  res.json({ stats: Object.fromEntries(Object.entries(stats ?? {}).map(([k, v]) => [k, Number(v)])) });
});

// GET /api/admin/audit-logs  (admins only)
router.get('/audit-logs', requireRoles('admin'), async (_req, res) => {
  const logs = await prisma.auditLog.findMany({
    include: {
      actor: { select: { user_id: true, display_name: true, role: true } },
    },
    orderBy: { occurred_at: 'desc' },
    take: 100,
  });

  res.json({ logs });
});

export default router;
