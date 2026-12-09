import { Router } from 'express';
import { z } from 'zod';
import { sql, sqlOne, sendDbError } from '../lib/db.js';
import { requireAuth, requireRoles, requireVerifiedEmail } from '../middleware/auth.js';

/**
 * Resource library (UC4, UC5, UC14, UC16). Written in plain SQL on purpose:
 * every statement here is one of the queries documented in docs/sql-queries.md.
 */
const router = Router();
router.use(requireAuth, requireVerifiedEmail);

const TIME_BANDS = ['under_5', '5_to_15', 'over_15'] as const;
const LEVELS = ['low', 'medium', 'high'] as const;
const CATEGORIES = ['breathing', 'mindfulness', 'movement', 'audio', 'routine', 'awareness'] as const;

const idParam = z.coerce.number().int().positive();

const filterSchema = z.object({
  time: z.enum(TIME_BANDS).optional(),
  energy: z.enum(LEVELS).optional(),
  sensory: z.enum(LEVELS).optional(),
  category: z.enum(CATEGORIES).optional(),
  q: z.string().trim().max(100).optional(),
});

const resourceSchema = z.object({
  title: z.string().trim().min(3, 'Title must be at least 3 characters').max(120),
  body: z.string().trim().min(20, 'Write at least 20 characters of instructions').max(4000),
  time_band: z.enum(TIME_BANDS),
  energy_level: z.enum(LEVELS),
  sensory_intensity: z.enum(LEVELS),
  category: z.enum(CATEGORIES),
  submit: z.boolean().optional(), // true = send for review now, false/missing = keep as draft
});

const reviewSchema = z.object({ decision: z.enum(['published', 'archived']) });

const authors = requireRoles('mentor', 'moderator', 'admin');
const reviewers = requireRoles('moderator', 'admin');

// GET /api/resources?time=under_5&energy=low&sensory=low&category=breathing&q=box
// Published resources only, filtered through the stored function fn_find_resources.
router.get('/', async (req, res) => {
  const f = filterSchema.safeParse(req.query);
  if (!f.success) return res.status(400).json({ error: f.error.flatten() });
  const { time, energy, sensory, category, q } = f.data;

  const resources = await sql(
    `SELECT * FROM fn_find_resources($1, $2, $3::"Level", $4::"Level", $5::"ResourceCategory", $6)`,
    [req.session.userId!, time ?? null, energy ?? null, sensory ?? null, category ?? null, q || null]
  );
  res.json({ resources: resources.map((r) => ({ ...r, save_count: Number(r.save_count) })) });
});

// GET /api/resources/saved  (my toolkit)
router.get('/saved', async (req, res) => {
  const resources = await sql(
    `SELECT r.resource_id, r.title, r.body, r.time_band, r.energy_level, r.sensory_intensity,
            r.category, s.saved_at, true AS is_saved
       FROM "SAVED_RESOURCE" s
       JOIN "RESOURCE" r ON r.resource_id = s.resource_id
      WHERE s.user_id = $1 AND r.status = 'published'
      ORDER BY s.saved_at DESC`,
    [req.session.userId!]
  );
  res.json({ resources });
});

// POST /api/resources/:id/save   (trigger trg_saved_resource_check allows published resources only)
router.post('/:id/save', async (req, res) => {
  const id = idParam.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid resource ID' });
  try {
    await sql(
      `INSERT INTO "SAVED_RESOURCE"(user_id, resource_id) VALUES ($1, $2)
       ON CONFLICT (user_id, resource_id) DO NOTHING`,
      [req.session.userId!, id.data]
    );
    res.status(201).json({ message: 'Saved to your toolkit' });
  } catch (err) {
    if (sendDbError(res, err)) return;
    if ((err as any)?.code === '23503') return res.status(404).json({ error: 'Resource not found' });
    throw err;
  }
});

// DELETE /api/resources/:id/save
router.delete('/:id/save', async (req, res) => {
  const id = idParam.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid resource ID' });
  await sql(`DELETE FROM "SAVED_RESOURCE" WHERE user_id = $1 AND resource_id = $2`, [req.session.userId!, id.data]);
  res.json({ message: 'Removed from your toolkit' });
});

// GET /api/resources/mine  (resources I wrote, any status)
router.get('/mine', authors, async (req, res) => {
  const resources = await sql(
    `SELECT r.*, rv.display_name AS reviewer_name
       FROM "RESOURCE" r
       LEFT JOIN "USER" rv ON rv.user_id = r.reviewed_by
      WHERE r.created_by = $1
      ORDER BY r.resource_id DESC`,
    [req.session.userId!]
  );
  res.json({ resources });
});

// POST /api/resources  (create as draft, or straight into review with submit: true)
router.post('/', authors, async (req, res) => {
  const p = resourceSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });
  const d = p.data;
  try {
    const resource = await sqlOne(
      `INSERT INTO "RESOURCE"(created_by, title, body, time_band, energy_level, sensory_intensity, category, status)
       VALUES ($1, $2, $3, $4, $5::"Level", $6::"Level", $7::"ResourceCategory", $8::"ResourceStatus")
       RETURNING *`,
      [req.session.userId!, d.title, d.body, d.time_band, d.energy_level, d.sensory_intensity, d.category,
        d.submit ? 'in_review' : 'draft']
    );
    res.status(201).json({ message: d.submit ? 'Sent for review' : 'Draft saved', resource });
  } catch (err) {
    if (sendDbError(res, err)) return;
    throw err;
  }
});

// PATCH /api/resources/:id  (author edits a draft; submit: true sends it for review)
router.patch('/:id', authors, async (req, res) => {
  const id = idParam.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid resource ID' });
  const p = resourceSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });
  const d = p.data;

  const resource = await sqlOne(
    `UPDATE "RESOURCE"
        SET title = $3, body = $4, time_band = $5, energy_level = $6::"Level",
            sensory_intensity = $7::"Level", category = $8::"ResourceCategory", status = $9::"ResourceStatus"
      WHERE resource_id = $1 AND created_by = $2 AND status = 'draft'
      RETURNING *`,
    [id.data, req.session.userId!, d.title, d.body, d.time_band, d.energy_level, d.sensory_intensity, d.category,
      d.submit ? 'in_review' : 'draft']
  );
  if (!resource) return res.status(409).json({ error: 'Only your own drafts can be edited' });
  res.json({ message: d.submit ? 'Sent for review' : 'Draft updated', resource });
});

// DELETE /api/resources/:id  (author deletes a draft that nobody has seen)
router.delete('/:id', authors, async (req, res) => {
  const id = idParam.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid resource ID' });
  const deleted = await sql(
    `DELETE FROM "RESOURCE" WHERE resource_id = $1 AND created_by = $2 AND status = 'draft' RETURNING resource_id`,
    [id.data, req.session.userId!]
  );
  if (!deleted.length) return res.status(409).json({ error: 'Only your own drafts can be deleted' });
  res.json({ message: 'Draft deleted' });
});

// GET /api/resources/review-queue  (moderators: the v_resource_review_queue view)
router.get('/review-queue', reviewers, async (_req, res) => {
  const resources = await sql(`SELECT * FROM v_resource_review_queue ORDER BY resource_id`);
  res.json({ resources });
});

// GET /api/resources/published-all  (moderators: everything published, to archive if needed)
router.get('/published-all', reviewers, async (_req, res) => {
  const resources = await sql(
    `SELECT r.resource_id, r.title, r.category, r.published_at, u.display_name AS author_name,
            (SELECT count(*)::int FROM "SAVED_RESOURCE" s WHERE s.resource_id = r.resource_id) AS save_count
       FROM "RESOURCE" r JOIN "USER" u ON u.user_id = r.created_by
      WHERE r.status = 'published'
      ORDER BY r.published_at DESC`
  );
  res.json({ resources });
});

// PATCH /api/resources/:id/review  -> stored procedure sp_review_resource
router.patch('/:id/review', reviewers, async (req, res) => {
  const id = idParam.safeParse(req.params.id);
  if (!id.success) return res.status(400).json({ error: 'Invalid resource ID' });
  const p = reviewSchema.safeParse(req.body);
  if (!p.success) return res.status(400).json({ error: p.error.flatten() });
  try {
    const resource = await sqlOne(`SELECT * FROM sp_review_resource($1, $2, $3::"ResourceStatus")`, [
      id.data,
      req.session.userId!,
      p.data.decision,
    ]);
    res.json({ message: `Resource ${p.data.decision}`, resource });
  } catch (err) {
    if (sendDbError(res, err)) return;
    throw err;
  }
});

export default router;
