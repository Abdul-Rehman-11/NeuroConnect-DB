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
  mentor: `prefs-mentor-${stamp}@test.local`,
  plainMentor: `prefs-plain-${stamp}@test.local`,
  mentee: `prefs-mentee-${stamp}@test.local`,
};

const ids = {} as Record<keyof typeof emails, number>;
const agents = new Map<string, ReturnType<typeof request.agent>>();

async function createUser(email: string, role: 'mentor' | 'mentee', display_name: string) {
  return prisma.user.create({
    data: {
      email,
      password_hash: await bcrypt.hash(password, 10),
      display_name,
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

const valid = { contact: 'text_only', reply_time: 'same_day', note: 'I need a little time to think.' };

describe('communication preferences API (S18)', () => {
  beforeAll(async () => {
    ids.mentor = (await createUser(emails.mentor, 'mentor', `Prefs ${stamp} With`)).user_id;
    ids.plainMentor = (await createUser(emails.plainMentor, 'mentor', `Prefs ${stamp} Without`)).user_id;
    ids.mentee = (await createUser(emails.mentee, 'mentee', `Prefs ${stamp} Mentee`)).user_id;
  });

  afterAll(async () => {
    const userIds = Object.values(ids).filter(Boolean);
    for (const userId of userIds) await invalidateUserSessions(userId);

    await prisma.mentorProfile.deleteMany({ where: { user_id: { in: [ids.mentor, ids.plainMentor].filter(Boolean) } } });
    await prisma.user.deleteMany({ where: { user_id: { in: userIds } } });
  });

  it('refuses requests when not logged in', async () => {
    await request(app).get('/api/me/communication').expect(401);
    await request(app).put('/api/me/communication').send(valid).expect(401);
  });

  it('returns null while nothing is saved', async () => {
    const agent = await login(emails.mentor);
    const response = await agent.get('/api/me/communication').expect(200);
    expect(response.body.communication).toBeNull();
  });

  it('rejects a note of 201 characters and keeps nothing', async () => {
    const agent = await login(emails.mentor);
    await agent.put('/api/me/communication').send({ ...valid, note: 'x'.repeat(201) }).expect(400);

    const response = await agent.get('/api/me/communication').expect(200);
    expect(response.body.communication).toBeNull();
  });

  it('rejects an unknown contact or reply time, and a missing one', async () => {
    const agent = await login(emails.mentor);
    await agent.put('/api/me/communication').send({ ...valid, contact: 'carrier_pigeon' }).expect(400);
    await agent.put('/api/me/communication').send({ ...valid, reply_time: 'tomorrow' }).expect(400);
    await agent.put('/api/me/communication').send({ contact: 'any' }).expect(400);
  });

  it('saves valid preferences and returns them', async () => {
    const agent = await login(emails.mentor);
    const saved = await agent.put('/api/me/communication').send(valid).expect(200);
    expect(saved.body.communication).toEqual(valid);

    const response = await agent.get('/api/me/communication').expect(200);
    expect(response.body.communication).toEqual(valid);
  });

  it('does not store an empty note and allows a 200 character note', async () => {
    const agent = await login(emails.mentee);

    const noNote = await agent.put('/api/me/communication').send({ contact: 'any', reply_time: 'within_week', note: '   ' }).expect(200);
    expect(noNote.body.communication).toEqual({ contact: 'any', reply_time: 'within_week' });

    const longest = await agent
      .put('/api/me/communication')
      .send({ contact: 'text_or_voice', reply_time: 'one_to_two_days', note: 'y'.repeat(200) })
      .expect(200);
    expect(longest.body.communication.note).toHaveLength(200);
  });

  it("shows a mentor's preferences on search cards, and mentors without any still appear", async () => {
    const mentee = await login(emails.mentee);
    const response = await mentee.get('/api/mentors').query({ q: `Prefs ${stamp}` }).expect(200);

    const byId = new Map<number, { user: { communication_prefs: unknown } }>(
      response.body.mentors.map((m: { user_id: number; user: { communication_prefs: unknown } }) => [m.user_id, m])
    );
    expect(byId.get(ids.mentor)?.user.communication_prefs).toEqual(valid);
    expect(byId.has(ids.plainMentor)).toBe(true);
    expect(byId.get(ids.plainMentor)?.user.communication_prefs).toBeNull();
  });

  it('also includes the preferences in the suggested mentors', async () => {
    const mentee = await login(emails.mentee);
    const response = await mentee.get('/api/mentors/suggested').expect(200);

    const mine = response.body.suggested.find((m: { user_id: number }) => m.user_id === ids.mentor);
    expect(mine?.user.communication_prefs).toEqual(valid);
  });
});
