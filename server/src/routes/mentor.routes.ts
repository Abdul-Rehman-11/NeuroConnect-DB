import { Router } from 'express';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { sql, sqlOne, sendDbError } from '../lib/db.js';
import { requireAuth, requireRoles, requireVerifiedEmail } from '../middleware/auth.js';

const router = Router();

// Matching rule (docs/matching-rules.md): a mentor can have at most 3 concurrently accepted mentees.
// The limit is enforced in the database (fn_active_mentee_count, sp_create_match_request, sp_respond_to_match).

const applySchema = z.object({
  bio: z.string().trim().min(20, 'Bio must be at least 20 characters').max(2000),
  expertise_summary: z.string().trim().min(10, 'Expertise summary must be at least 10 characters').max(1000),
  // Optional supporting document (SRS FR3.1). Until the upload endpoint exists
  // this is only a storage key; the server checks it belongs to the applicant.
  verification_doc_key: z
    .string()
    .max(255)
    .regex(/^[A-Za-z0-9._\-\/]+$/, 'Invalid document key')
    .optional(),
});

const connectSchema = z.object({
  mentor_user_id: z.number().int().positive(),
});

const respondSchema = z.object({
  decision: z.enum(['accepted', 'declined']),
});

const idParam = z.coerce.number().int().positive();

const searchSchema = z.object({
  q: z.string().trim().max(100).optional(),
  expertise: z.string().trim().max(100).optional(),
  available: z.literal('true').optional(),
  sort: z.enum(['availability', 'name', 'newest']).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// POST /api/mentors/apply  (only users who registered as Mentor)
router.post('/apply', requireAuth, requireVerifiedEmail, requireRoles('mentor'), async (req, res) => {
  const parsed = applySchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const userId = req.session.userId!;
  const { bio, expertise_summary, verification_doc_key } = parsed.data;

  // Never trust a client-supplied storage key: it must live under the applicant's own folder.
  if (verification_doc_key && !verification_doc_key.startsWith(`verification/${userId}/`)) {
    return res.status(400).json({ error: 'Invalid document key' });
  }

  const existing = await prisma.mentorProfile.findUnique({ where: { user_id: userId } });

  if (existing && existing.verification_status !== 'rejected') {
    return res.status(409).json({
      error:
        existing.verification_status === 'approved'
          ? 'Your mentor profile is already approved'
          : 'Your application is already awaiting review',
    });
  }

  // First application, or a re-application after a rejection.
  const profile = existing
    ? await prisma.mentorProfile.update({
        where: { user_id: userId },
        data: {
          bio,
          expertise_summary,
          verification_doc_key: verification_doc_key ?? null,
          verification_status: 'pending',
          reviewed_by: null,
          reviewed_at: null,
          review_reason: null,
        },
      })
    : await prisma.mentorProfile.create({
        data: {
          user_id: userId,
          bio,
          expertise_summary,
          verification_doc_key: verification_doc_key ?? null,
          verification_status: 'pending',
        },
      });

  res.status(existing ? 200 : 201).json({
    message: 'Mentor application submitted and awaiting admin review.',
    profile: {
      mentor_profile_id: profile.mentor_profile_id,
      bio: profile.bio,
      expertise_summary: profile.expertise_summary,
      verification_status: profile.verification_status,
    },
  });
});

// GET /api/mentors?q=adhd&expertise=focus&available=true&sort=name&page=1&limit=20
// (mentees search approved mentors). Reads the v_mentor_directory view.
router.get('/', requireAuth, requireVerifiedEmail, requireRoles('mentee'), async (req, res) => {
  const parsed = searchSchema.safeParse(req.query);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  const { q, expertise, available, sort, page, limit } = parsed.data;

  // Build the WHERE clause with numbered parameters (never string-concatenate user input).
  const where: string[] = [];
  const params: unknown[] = [];
  if (expertise) {
    params.push(`%${expertise}%`);
    where.push(`expertise_summary ILIKE $${params.length}`);
  }
  if (q) {
    params.push(`%${q}%`);
    where.push(`(bio ILIKE $${params.length} OR expertise_summary ILIKE $${params.length} OR display_name ILIKE $${params.length})`);
  }
  if (available) where.push('NOT is_full');
  const whereSql = where.length ? `WHERE ${where.join(' AND ')}` : '';

  const orderSql =
    sort === 'availability'
      ? 'active_mentees ASC, mentor_profile_id ASC'
      : sort === 'name'
        ? 'display_name ASC, mentor_profile_id ASC'
        : sort === 'newest'
          ? 'created_at DESC, mentor_profile_id DESC'
          : 'mentor_profile_id ASC';

  const countRow = await sqlOne<{ total: number }>(
    `SELECT count(*)::int AS total FROM v_mentor_directory ${whereSql}`,
    params
  );
  const rows = await sql(
    `SELECT mentor_profile_id, user_id, display_name, communication_prefs, bio, expertise_summary, active_mentees, is_full
       FROM v_mentor_directory ${whereSql}
      ORDER BY ${orderSql}
      LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
    [...params, limit, (page - 1) * limit]
  );

  // Same response shape the client already uses.
  const mentors = rows.map((r) => ({
    mentor_profile_id: r.mentor_profile_id,
    user_id: r.user_id,
    bio: r.bio,
    expertise_summary: r.expertise_summary,
    active_mentees: r.active_mentees,
    is_full: r.is_full,
    user: { user_id: r.user_id, display_name: r.display_name, communication_prefs: r.communication_prefs },
  }));
  res.json({ mentors, page, limit, total: countRow?.total ?? 0 });
});

// POST /api/mentors/connect  (mentees only) -> stored procedure sp_create_match_request
router.post('/connect', requireAuth, requireVerifiedEmail, requireRoles('mentee'), async (req, res) => {
  const parsed = connectSchema.safeParse(req.body);
  if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

  try {
    // The procedure locks the mentor's profile row, checks approval, capacity (3) and
    // duplicates, then inserts the request, all inside one transaction.
    const match = await sqlOne('SELECT * FROM sp_create_match_request($1, $2)', [
      req.session.userId!,
      parsed.data.mentor_user_id,
    ]);
    res.status(201).json({ message: 'Mentorship request sent', match });
  } catch (err) {
    if (sendDbError(res, err)) return;
    throw err;
  }
});

// GET /api/mentors/suggested  (mentees: approved, under-capacity mentors, least-loaded first)
router.get('/suggested', requireAuth, requireVerifiedEmail, requireRoles('mentee'), async (req, res) => {
  const rows = await sql(
    `SELECT d.mentor_profile_id, d.user_id, d.bio, d.expertise_summary, d.display_name,
            d.communication_prefs, d.active_mentees
       FROM v_mentor_directory d
      WHERE NOT d.is_full
        AND d.user_id NOT IN (SELECT mentor_id FROM "MATCH_REQUEST"
                               WHERE mentee_id = $1 AND status IN ('pending', 'accepted'))
      ORDER BY d.active_mentees ASC, d.mentor_profile_id ASC`,
    [req.session.userId!]
  );

  const suggested = rows.map((r) => ({
    mentor_profile_id: r.mentor_profile_id,
    user_id: r.user_id,
    bio: r.bio,
    expertise_summary: r.expertise_summary,
    user: { display_name: r.display_name, communication_prefs: r.communication_prefs },
    active_mentee_count: r.active_mentees,
    reason: r.active_mentees === 0 ? 'available' : 'low current mentee load',
  }));
  res.json({ suggested });
});

// GET /api/mentors/connections
router.get('/connections', requireAuth, requireVerifiedEmail, async (req, res) => {
  const userId = req.session.userId!;

  const [sent, received] = await Promise.all([
    prisma.matchRequest.findMany({
      where: { mentee_id: userId },
      include: { mentor: { select: { user_id: true, display_name: true } } },
      orderBy: { requested_at: 'desc' },
    }),
    prisma.matchRequest.findMany({
      where: { mentor_id: userId },
      include: { mentee: { select: { user_id: true, display_name: true } } },
      orderBy: { requested_at: 'desc' },
    }),
  ]);

  res.json({ sent, received });
});

// PATCH /api/mentors/connections/:matchId/respond  (the requested mentor only)
// -> stored procedure sp_respond_to_match (row lock, still-pending check, capacity check).
router.patch(
  '/connections/:matchId/respond',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('mentor'),
  async (req, res) => {
    const matchId = idParam.safeParse(req.params.matchId);
    if (!matchId.success) return res.status(400).json({ error: 'Invalid match ID' });

    const parsed = respondSchema.safeParse(req.body);
    if (!parsed.success) return res.status(400).json({ error: parsed.error.flatten() });

    try {
      const match = await sqlOne('SELECT * FROM sp_respond_to_match($1, $2, $3::"MatchStatus")', [
        matchId.data,
        req.session.userId!,
        parsed.data.decision,
      ]);
      res.json({ message: `Match request ${parsed.data.decision}`, match });
    } catch (err) {
      if (sendDbError(res, err)) return;
      throw err;
    }
  }
);
// PATCH /api/mentors/connections/:matchId/end
// -> stored procedure sp_end_match (also writes the audit entry in the same transaction).
router.patch('/connections/:matchId/end', requireAuth, requireVerifiedEmail, async (req, res) => {
  const matchId = idParam.safeParse(req.params.matchId);
  if (!matchId.success) return res.status(400).json({ error: 'Invalid match ID' });

  try {
    const match = await sqlOne('SELECT * FROM sp_end_match($1, $2)', [matchId.data, req.session.userId!]);
    return res.json({ message: 'Connection ended', match });
  } catch (err) {
    if (sendDbError(res, err)) return;
    throw err;
  }
});

// DELETE /api/mentors/connections/:matchId  (a mentee takes back their own pending request)
router.delete(
  '/connections/:matchId',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('mentee'),
  async (req, res) => {
    const matchId = idParam.safeParse(req.params.matchId);
    if (!matchId.success) return res.status(400).json({ error: 'Invalid match ID' });

    // Atomic: only deletes if the request is mine and STILL pending, so a cancel that races
    // with the mentor's accept cannot remove an accepted connection.
    const result = await prisma.matchRequest.deleteMany({
      where: { match_id: matchId.data, mentee_id: req.session.userId!, status: 'pending' },
    });
    if (result.count === 0) {
      return res.status(409).json({ error: 'This request is no longer pending' });
    }

    res.json({ message: 'Request cancelled' });
  }
);

export default router;
