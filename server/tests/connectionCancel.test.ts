import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { invalidateUserSessions } from '../src/lib/sessions.js';

const app = createApp();
const password = 'TestPassword123!';
const stamp = Date.now();

const emails = {
  mentor: `cancel-mentor-${stamp}@test.local`,
  otherMentor: `cancel-mentor2-${stamp}@test.local`,
  mentee: `cancel-mentee-${stamp}@test.local`,
  otherMentee: `cancel-mentee2-${stamp}@test.local`,
};

const ids = {} as Record<keyof typeof emails, number>;
let pendingMatchId: number; // mentee -> mentor, pending
let acceptedMatchId: number; // mentee -> otherMentor, accepted
let othersMatchId: number; // otherMentee -> mentor, pending

const agents = new Map<string, ReturnType<typeof request.agent>>();

async function createUser(email: string, role: 'mentor' | 'mentee') {
  return prisma.user.create({
    data: {
      email,
      password_hash: await bcrypt.hash(password, 10),
      display_name: role === 'mentor' ? 'Cancel Test Mentor' : 'Cancel Test Mentee',
      role,
      email_verified: true,
      ...(role === 'mentor'
        ? {
            mentor_profile: {
              create: { bio: 'Test mentor bio', expertise_summary: 'Testing', verification_status: 'approved' },
            },
          }
        : {}),
    },
  });
}

async function login(email: string) {
  if (agents.has(email)) return agents.get(email)!;
  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({ email, password }).expect(200);
  agents.set(email, agent);
  return agent;
}

const statusOf = async (matchId: number) =>
  (await prisma.matchRequest.findUnique({ where: { match_id: matchId } }))?.status ?? null;

describe('cancel a pending request API (S17)', () => {
  beforeAll(async () => {
    ids.mentor = (await createUser(emails.mentor, 'mentor')).user_id;
    ids.otherMentor = (await createUser(emails.otherMentor, 'mentor')).user_id;
    ids.mentee = (await createUser(emails.mentee, 'mentee')).user_id;
    ids.otherMentee = (await createUser(emails.otherMentee, 'mentee')).user_id;

    pendingMatchId = (
      await prisma.matchRequest.create({ data: { mentee_id: ids.mentee, mentor_id: ids.mentor, status: 'pending' } })
    ).match_id;
    acceptedMatchId = (
      await prisma.matchRequest.create({
        data: { mentee_id: ids.mentee, mentor_id: ids.otherMentor, status: 'accepted', responded_at: new Date() },
      })
    ).match_id;
    othersMatchId = (
      await prisma.matchRequest.create({ data: { mentee_id: ids.otherMentee, mentor_id: ids.mentor, status: 'pending' } })
    ).match_id;
  });

  afterAll(async () => {
    const userIds = Object.values(ids).filter(Boolean);
    for (const userId of userIds) await invalidateUserSessions(userId);

    await prisma.matchRequest.deleteMany({
      where: { OR: [{ mentee_id: { in: userIds } }, { mentor_id: { in: userIds } }] },
    });
    await prisma.mentorProfile.deleteMany({ where: { user_id: { in: [ids.mentor, ids.otherMentor].filter(Boolean) } } });
    await prisma.user.deleteMany({ where: { user_id: { in: userIds } } });
  });

  it('refuses a mentor, even for a request sent to them', async () => {
    const agent = await login(emails.mentor);
    await agent.delete(`/api/mentors/connections/${pendingMatchId}`).expect(403);
    expect(await statusOf(pendingMatchId)).toBe('pending');
  });

  it('refuses a request when not logged in', async () => {
    await request(app).delete(`/api/mentors/connections/${pendingMatchId}`).expect(401);
  });

  it('rejects an invalid match id', async () => {
    const agent = await login(emails.mentee);
    await agent.delete('/api/mentors/connections/abc').expect(400);
  });

  it('returns 409 for an accepted connection and keeps it', async () => {
    const agent = await login(emails.mentee);
    const response = await agent.delete(`/api/mentors/connections/${acceptedMatchId}`).expect(409);
    expect(response.body.error).toBe('This request is no longer pending');
    expect(await statusOf(acceptedMatchId)).toBe('accepted');
  });

  it("returns 409 for someone else's request and keeps it", async () => {
    const agent = await login(emails.mentee);
    await agent.delete(`/api/mentors/connections/${othersMatchId}`).expect(409);
    expect(await statusOf(othersMatchId)).toBe('pending');
  });

  it('lets a mentee cancel their own pending request', async () => {
    const agent = await login(emails.mentee);
    const response = await agent.delete(`/api/mentors/connections/${pendingMatchId}`).expect(200);
    expect(response.body.message).toBe('Request cancelled');
    expect(await statusOf(pendingMatchId)).toBeNull();
  });

  it("removes the cancelled request from the mentor's list", async () => {
    const mentor = await login(emails.mentor);
    const response = await mentor.get('/api/mentors/connections').expect(200);
    const received: { match_id: number }[] = response.body.received;
    expect(received.map((r) => r.match_id)).not.toContain(pendingMatchId);
    expect(received.map((r) => r.match_id)).toContain(othersMatchId);
  });

  it('returns 409 when the same request is cancelled again', async () => {
    const agent = await login(emails.mentee);
    await agent.delete(`/api/mentors/connections/${pendingMatchId}`).expect(409);
  });

  it('lets the mentee send a new request to the same mentor afterwards', async () => {
    const agent = await login(emails.mentee);
    await agent.post('/api/mentors/connect').send({ mentor_user_id: ids.mentor }).expect(201);
  });
});
