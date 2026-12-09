
import 'dotenv/config';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { invalidateUserSessions } from '../src/lib/sessions.js';

const app = createApp();
const password = 'TestPassword123!';

const emails = {
  mentor: `end-mentor-${Date.now()}@test.local`,
  mentee: `end-mentee-${Date.now()}@test.local`,
  stranger: `end-stranger-${Date.now()}@test.local`,
  capacityMentor: `capacity-mentor-${Date.now()}@test.local`,
  capacityMentees: Array.from(
    { length: 4 },
    (_, i) => `capacity-mentee-${i}-${Date.now()}@test.local`
  ),
};

let mentorId: number;
let menteeId: number;
let strangerId: number;
let matchId: number;
let capacityMentorId: number;
let capacityMenteeIds: number[] = [];
let capacityMatchIds: number[] = [];
let mentorMatchId: number;

const agents = new Map<string, ReturnType<typeof request.agent>>();

async function createUser(
  email: string,
  role: 'mentor' | 'mentee'
) {
  const passwordHash = await bcrypt.hash(password, 10);

  return prisma.user.create({
    data: {
      email,
      password_hash: passwordHash,
      display_name: role === 'mentor' ? 'Test Mentor' : 'Test Mentee',
      role,
      email_verified: true,
      ...(role === 'mentor'
        ? {
            mentor_profile: {
              create: {
                bio: 'Test mentor bio',
                expertise_summary: 'Testing',
                verification_status: 'approved',
              },
            },
          }
        : {}),
    },
  });
}

async function login(email: string) {
  if (agents.has(email)) return agents.get(email)!;

  const agent = request.agent(app);
  await agent.post('/api/auth/login').send({
    email,
    password,
  }).expect(200);

  agents.set(email, agent);
  return agent;
}

describe('end connection API (S9)', () => {
  beforeAll(async () => {
    const mentor = await createUser(emails.mentor, 'mentor');
    mentorId = mentor.user_id;

    const mentee = await createUser(emails.mentee, 'mentee');
    menteeId = mentee.user_id;

    const stranger = await createUser(emails.stranger, 'mentee');
    strangerId = stranger.user_id;

    const initialMatch = await prisma.matchRequest.create({
      data: {
        mentee_id: menteeId,
        mentor_id: mentorId,
        status: 'accepted',
        responded_at: new Date(),
      },
    });
    matchId = initialMatch.match_id;

    const capacityMentor = await createUser(
      emails.capacityMentor,
      'mentor'
    );
    capacityMentorId = capacityMentor.user_id;

    for (const email of emails.capacityMentees) {
      const user = await createUser(email, 'mentee');
      capacityMenteeIds.push(user.user_id);
    }

    for (let i = 0; i < 4; i++) {
      const match = await prisma.matchRequest.create({
        data: {
          mentee_id: capacityMenteeIds[i],
          mentor_id: capacityMentorId,
          status: i < 3 ? 'accepted' : 'pending',
          ...(i < 3 ? { responded_at: new Date() } : {}),
        },
      });
      capacityMatchIds.push(match.match_id);
    }
  });

  afterAll(async () => {
    const userIds = [
      mentorId,
      menteeId,
      strangerId,
      capacityMentorId,
      ...capacityMenteeIds,
    ].filter(Boolean);

    for (const userId of userIds) {
  await invalidateUserSessions(userId);
}
    // AUDIT_LOG is append-only; the trigger allows clean-up only in a maintenance transaction.
    await prisma.$transaction([
      prisma.$executeRawUnsafe("SET LOCAL app.audit_maintenance = 'on'"),
      prisma.auditLog.deleteMany({
      where: { actor_id: { in: userIds } },
    }),
    ]);

    await prisma.matchRequest.deleteMany({
      where: {
        match_id: {
          in: [matchId, mentorMatchId, ...capacityMatchIds].filter(Boolean),
        },
      },
    });

    await prisma.mentorProfile.deleteMany({
      where: {
        user_id: { in: [mentorId, capacityMentorId].filter(Boolean) },
      },
    });

    await prisma.user.deleteMany({
      where: { user_id: { in: userIds } },
    });
  });

  it('allows a mentee to end an accepted connection and records an audit log', async () => {
    const agent = await login(emails.mentee);

    const response = await agent
      .patch(`/api/mentors/connections/${matchId}/end`)
      .expect(200);

    expect(response.body.message).toBe('Connection ended');
    expect(response.body.match.status).toBe('ended');
    expect(response.body.match.ended_by).toBe(menteeId);
    expect(response.body.match.ended_at).toBeTruthy();

    const audit = await prisma.auditLog.findFirst({
      where: {
        actor_id: menteeId,
        action: 'connection_ended',
        target_id: matchId,
      },
    });

    expect(audit).toBeTruthy();
  });

  it('returns 409 when an already ended connection is ended again', async () => {
    const agent = await login(emails.mentee);

    const response = await agent
      .patch(`/api/mentors/connections/${matchId}/end`)
      .expect(409);

    expect(response.body.error).toBeTruthy();
  });

  it('returns 404 when a stranger tries to end someone else connection', async () => {
    const agent = await login(emails.stranger);

    await agent
      .patch(`/api/mentors/connections/${matchId}/end`)
      .expect(404);
  });

  it('allows the mentor to end an accepted connection', async () => {
    const mentorMatch = await prisma.matchRequest.create({
      data: {
        mentee_id: menteeId,
        mentor_id: mentorId,
        status: 'accepted',
        responded_at: new Date(),
      },
    });
    mentorMatchId = mentorMatch.match_id;

    const agent = await login(emails.mentor);

    const response = await agent
      .patch(`/api/mentors/connections/${mentorMatchId}/end`)
      .expect(200);

    expect(response.body.match.status).toBe('ended');
    expect(response.body.match.ended_by).toBe(mentorId);
  });

  it('frees a mentor slot after ending a connection', async () => {
    const agent = await login(emails.capacityMentor);

    await agent
      .patch(`/api/mentors/connections/${capacityMatchIds[0]}/end`)
      .expect(200);

    await agent
      .patch(`/api/mentors/connections/${capacityMatchIds[3]}/respond`)
      .send({ decision: 'accepted' })
      .expect(200);

    const activeCount = await prisma.matchRequest.count({
      where: {
        mentor_id: capacityMentorId,
        status: 'accepted',
      },
    });

    expect(activeCount).toBe(3);
  });
});
