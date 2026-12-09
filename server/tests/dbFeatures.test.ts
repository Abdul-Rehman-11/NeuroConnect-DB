import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { invalidateUserSessions } from '../src/lib/sessions.js';
import { sql } from '../src/lib/db.js';

// CS 341 features: stored procedures, views and the resource library, tested through the API.
const app = createApp();
const password = 'TestPassword123!';
const stamp = Date.now();

const emails = {
  mentor: `db-mentor-${stamp}@test.local`,
  pendingMentor: `db-pending-${stamp}@test.local`,
  mentee: `db-mentee-${stamp}@test.local`,
  mentee2: `db-mentee2-${stamp}@test.local`,
  moderator: `db-mod-${stamp}@test.local`,
  moderator2: `db-mod2-${stamp}@test.local`,
};
type Who = keyof typeof emails;
const ids = {} as Record<Who, number>;
const agents = new Map<string, ReturnType<typeof request.agent>>();
let pendingProfileId: number;

async function createUser(who: Who, role: 'mentee' | 'mentor' | 'moderator', mentor?: 'approved' | 'pending') {
  const user = await prisma.user.create({
    data: {
      email: emails[who],
      password_hash: await bcrypt.hash(password, 10),
      display_name: `DB Test ${who} ${stamp}`,
      role,
      email_verified: true,
      ...(mentor
        ? { mentor_profile: { create: { bio: 'Test mentor bio for the database tests', expertise_summary: `dbtest-${stamp} focus`, verification_status: mentor } } }
        : {}),
    },
    include: { mentor_profile: true },
  });
  ids[who] = user.user_id;
  return user;
}

async function as(who: Who) {
  if (agents.has(who)) return agents.get(who)!;
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email: emails[who], password }).expect(200);
  agents.set(who, agent);
  return agent;
}

describe('CS 341 database features', () => {
  beforeAll(async () => {
    await createUser('mentor', 'mentor', 'approved');
    pendingProfileId = (await createUser('pendingMentor', 'mentor', 'pending')).mentor_profile!.mentor_profile_id;
    await createUser('mentee', 'mentee');
    await createUser('mentee2', 'mentee');
    await createUser('moderator', 'moderator');
    await createUser('moderator2', 'moderator');
  });

  afterAll(async () => {
    const userIds = Object.values(ids).filter(Boolean);
    for (const id of userIds) await invalidateUserSessions(id);
    await prisma.$transaction([
      prisma.$executeRawUnsafe("SET LOCAL app.audit_maintenance = 'on'"),
      prisma.auditLog.deleteMany({ where: { actor_id: { in: userIds } } }),
    ]);
    await sql(`DELETE FROM "SAVED_RESOURCE" WHERE user_id = ANY($1)`, [userIds]);
    await sql(`DELETE FROM "RESOURCE" WHERE created_by = ANY($1)`, [userIds]);
    await prisma.matchRequest.deleteMany({ where: { OR: [{ mentee_id: { in: userIds } }, { mentor_id: { in: userIds } }] } });
    await prisma.user.deleteMany({ where: { user_id: { in: userIds } } });
  });

  describe('mentor search (view v_mentor_directory)', () => {
    it('finds the approved mentor and hides the pending one', async () => {
      const res = await (await as('mentee')).get(`/api/mentors?q=dbtest-${stamp}`).expect(200);
      const found = res.body.mentors.map((m: any) => m.user_id);
      expect(found).toContain(ids.mentor);
      expect(found).not.toContain(ids.pendingMentor);
      expect(res.body.total).toBe(1);
      expect(res.body.mentors[0].user.display_name).toContain('DB Test mentor');
    });

    it('suggests the mentor while there is no request yet', async () => {
      const res = await (await as('mentee')).get('/api/mentors/suggested').expect(200);
      expect(res.body.suggested.map((m: any) => m.user_id)).toContain(ids.mentor);
    });
  });

  describe('connections (sp_create_match_request, sp_respond_to_match, sp_end_match)', () => {
    let matchId: number;

    it('creates a request', async () => {
      const res = await (await as('mentee')).post('/api/mentors/connect').send({ mentor_user_id: ids.mentor }).expect(201);
      matchId = res.body.match.match_id;
      expect(res.body.match.status).toBe('pending');
    });

    it('refuses a duplicate request with 409', async () => {
      const res = await (await as('mentee')).post('/api/mentors/connect').send({ mentor_user_id: ids.mentor }).expect(409);
      expect(res.body.error).toMatch(/already have a pending match/);
    });

    it('refuses a request to a mentor who is not approved with 404', async () => {
      await (await as('mentee')).post('/api/mentors/connect').send({ mentor_user_id: ids.pendingMentor }).expect(404);
    });

    it('lets the mentor accept, and stamps responded_at', async () => {
      const res = await (await as('mentor')).patch(`/api/mentors/connections/${matchId}/respond`).send({ decision: 'accepted' }).expect(200);
      expect(res.body.match.status).toBe('accepted');
      expect(res.body.match.responded_at).toBeTruthy();
    });

    it('refuses a second answer with 409', async () => {
      await (await as('mentor')).patch(`/api/mentors/connections/${matchId}/respond`).send({ decision: 'declined' }).expect(409);
    });

    it('lets the mentee end it and writes the audit log', async () => {
      const res = await (await as('mentee')).patch(`/api/mentors/connections/${matchId}/end`).expect(200);
      expect(res.body.match.status).toBe('ended');
      expect(res.body.match.ended_by).toBe(ids.mentee);
      const log = await sql(`SELECT action FROM "AUDIT_LOG" WHERE target_table = 'MATCH_REQUEST' AND target_id = $1`, [matchId]);
      expect(log.map((l) => l.action)).toContain('connection_ended');
    });
  });

  describe('mentor applications (sp_review_mentor)', () => {
    it('requires a reason to reject', async () => {
      await (await as('moderator')).patch(`/api/admin/mentors/${pendingProfileId}/review`).send({ decision: 'rejected' }).expect(400);
    });

    it('approves once, then refuses a second review', async () => {
      const mod = await as('moderator');
      const res = await mod.patch(`/api/admin/mentors/${pendingProfileId}/review`).send({ decision: 'approved' }).expect(200);
      expect(res.body.profile.verification_status).toBe('approved');
      expect(res.body.profile.reviewed_by).toBe(ids.moderator);
      await mod.patch(`/api/admin/mentors/${pendingProfileId}/review`).send({ decision: 'approved' }).expect(409);
    });
  });

  describe('resource library', () => {
    let resourceId: number;
    let draftId: number;
    const body = {
      title: `DB test breathing ${stamp}`,
      body: 'Breathe in slowly for four counts and out for six counts.',
      time_band: 'under_5',
      energy_level: 'low',
      sensory_intensity: 'low',
      category: 'breathing',
    };

    it('refuses mentees as authors', async () => {
      await (await as('mentee')).post('/api/resources').send(body).expect(403);
    });

    it('rejects an invalid time band', async () => {
      await (await as('mentor')).post('/api/resources').send({ ...body, time_band: '2 hours' }).expect(400);
    });

    it('lets a mentor save a draft, edit it and send it for review', async () => {
      const mentor = await as('mentor');
      const draft = await mentor.post('/api/resources').send(body).expect(201);
      draftId = draft.body.resource.resource_id;
      expect(draft.body.resource.status).toBe('draft');

      const sent = await mentor.post('/api/resources').send({ ...body, title: `${body.title} B`, submit: true }).expect(201);
      resourceId = sent.body.resource.resource_id;
      expect(sent.body.resource.status).toBe('in_review');

      const edited = await mentor.patch(`/api/resources/${draftId}`).send({ ...body, title: `${body.title} edited` }).expect(200);
      expect(edited.body.resource.title).toContain('edited');

      const mine = await mentor.get('/api/resources/mine').expect(200);
      expect(mine.body.resources.map((r: any) => r.resource_id)).toEqual(expect.arrayContaining([draftId, resourceId]));
    });

    it('does not show unpublished resources in the library', async () => {
      const res = await (await as('mentee')).get(`/api/resources?q=${stamp}`).expect(200);
      expect(res.body.resources).toHaveLength(0);
    });

    it('refuses to save a resource that is not published', async () => {
      await (await as('mentee')).post(`/api/resources/${resourceId}/save`).expect(400);
    });

    it('shows the resource in the review queue (view) and lets a moderator publish it', async () => {
      const mod = await as('moderator');
      const queue = await mod.get('/api/resources/review-queue').expect(200);
      expect(queue.body.resources.map((r: any) => r.resource_id)).toContain(resourceId);

      const res = await mod.patch(`/api/resources/${resourceId}/review`).send({ decision: 'published' }).expect(200);
      expect(res.body.resource.status).toBe('published');
      expect(res.body.resource.published_at).toBeTruthy();
    });

    it('filters the library (fn_find_resources)', async () => {
      const mentee = await as('mentee');
      const hit = await mentee.get(`/api/resources?q=${stamp}&energy=low&category=breathing&time=under_5`).expect(200);
      expect(hit.body.resources.map((r: any) => r.resource_id)).toEqual([resourceId]);
      const miss = await mentee.get(`/api/resources?q=${stamp}&energy=high`).expect(200);
      expect(miss.body.resources).toHaveLength(0);
      await mentee.get('/api/resources?energy=extreme').expect(400);
    });

    it('saves once, shows it in the toolkit, and unsaves', async () => {
      const mentee = await as('mentee');
      await mentee.post(`/api/resources/${resourceId}/save`).expect(201);
      await mentee.post(`/api/resources/${resourceId}/save`).expect(201); // ON CONFLICT DO NOTHING
      const list = await mentee.get(`/api/resources?q=${stamp}`).expect(200);
      expect(list.body.resources[0].is_saved).toBe(true);
      expect(list.body.resources[0].save_count).toBe(1);
      const kit = await mentee.get('/api/resources/saved').expect(200);
      expect(kit.body.resources.map((r: any) => r.resource_id)).toContain(resourceId);
      await mentee.delete(`/api/resources/${resourceId}/save`).expect(200);
      const after = await mentee.get('/api/resources/saved').expect(200);
      expect(after.body.resources.map((r: any) => r.resource_id)).not.toContain(resourceId);
    });

    it('stops authors reviewing their own resource', async () => {
      const mod = await as('moderator');
      const own = await mod.post('/api/resources').send({ ...body, title: `${body.title} by mod`, submit: true }).expect(201);
      await mod.patch(`/api/resources/${own.body.resource.resource_id}/review`).send({ decision: 'published' }).expect(403);
      await (await as('moderator2')).patch(`/api/resources/${own.body.resource.resource_id}/review`).send({ decision: 'published' }).expect(200);
    });

    it('lets moderators archive a published resource', async () => {
      await (await as('moderator2')).patch(`/api/resources/${resourceId}/review`).send({ decision: 'archived' }).expect(200);
      const res = await (await as('mentee')).get(`/api/resources?q=${stamp}`).expect(200);
      expect(res.body.resources.map((r: any) => r.resource_id)).not.toContain(resourceId);
    });

    it('deletes only drafts', async () => {
      const mentor = await as('mentor');
      await mentor.delete(`/api/resources/${resourceId}`).expect(409);
      await mentor.delete(`/api/resources/${draftId}`).expect(200);
    });
  });

  describe('dashboard (view v_platform_stats)', () => {
    it('returns numbers for moderators', async () => {
      const res = await (await as('moderator')).get('/api/admin/stats').expect(200);
      expect(typeof res.body.stats.mentees).toBe('number');
      expect(res.body.stats.approved_mentors).toBeGreaterThanOrEqual(2);
    });

    it('is closed to mentees', async () => {
      await (await as('mentee2')).get('/api/admin/stats').expect(403);
    });
  });
});
