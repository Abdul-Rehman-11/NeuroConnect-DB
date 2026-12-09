import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import session from 'express-session';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp({ store: new session.MemoryStore() });

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const password = 'TestPassword123!';

let menteeId: number;
let mentorId: number;
let outsiderId: number;
let matchId: number;
let reportedMessageId: number;
let ownMessageId: number;

const agents = {
  mentee: request.agent(app),
  outsider: request.agent(app),
};

async function createTestUser(email: string, name: string) {
  return prisma.user.create({
    data: {
      email,
      display_name: name,
      password_hash: await bcrypt.hash(password, 10),
      role: 'mentee',
      email_verified: true,
      account_status: 'active',
    },
  });
}

describe('S15: Message reporting', () => {
  beforeAll(async () => {
    const mentee = await createTestUser(
      `s15-mentee-${suffix}@example.com`,
      'S15 Test Mentee'
    );
    menteeId = mentee.user_id;

    const mentor = await createTestUser(
      `s15-mentor-${suffix}@example.com`,
      'S15 Test Mentor'
    );
    mentorId = mentor.user_id;
    // Matches can only be made with approved mentors (database trigger trg_match_request_check).
    await prisma.mentorProfile.create({
      data: { user_id: mentorId, bio: 'Test mentor bio', expertise_summary: 'Testing', verification_status: 'approved' },
    });

    const outsider = await createTestUser(
      `s15-outsider-${suffix}@example.com`,
      'S15 Test Outsider'
    );
    outsiderId = outsider.user_id;

    const match = await prisma.matchRequest.create({
      data: {
        mentee_id: menteeId,
        mentor_id: mentorId,
        status: 'accepted',
      },
    });
    matchId = match.match_id;

    const reportedMessage = await prisma.message.create({
      data: {
        match_id: matchId,
        sender_id: mentorId,
        content: 'Test message to report',
      },
    });
    reportedMessageId = reportedMessage.message_id;

    const ownMessage = await prisma.message.create({
      data: {
        match_id: matchId,
        sender_id: menteeId,
        content: 'Test message written by the mentee',
      },
    });
    ownMessageId = ownMessage.message_id;

    const menteeLogin = await agents.mentee
      .post('/api/auth/login')
      .send({
        email: mentee.email,
        password,
      });

    expect(menteeLogin.status).toBe(200);

    const outsiderLogin = await agents.outsider
      .post('/api/auth/login')
      .send({
        email: outsider.email,
        password,
      });

    expect(outsiderLogin.status).toBe(200);
  });

  afterAll(async () => {
    if (reportedMessageId || ownMessageId) {
      const messageIds = [reportedMessageId, ownMessageId].filter(Boolean);

      await prisma.report.deleteMany({
        where: { message_id: { in: messageIds } },
      });

      await prisma.message.deleteMany({
        where: { message_id: { in: messageIds } },
      });
    }

    if (matchId) {
      await prisma.matchRequest.deleteMany({
        where: { match_id: matchId },
      });
    }

    const userIds = [menteeId, mentorId, outsiderId].filter(Boolean);

    if (userIds.length) {
      await prisma.user.deleteMany({
        where: { user_id: { in: userIds } },
      });
    }

    await prisma.$disconnect();
  });

  it('allows participants, blocks duplicate reports, outsiders and own messages', async () => {
    // 1. A chat participant can report another participant's message.
    const firstReport = await agents.mentee
      .post(`/api/messages/${reportedMessageId}/report`)
      .send({ reason: 'This message is inappropriate.' });

    expect(firstReport.status).toBe(201);

    // 2. The same user cannot report the same message again.
    const duplicateReport = await agents.mentee
      .post(`/api/messages/${reportedMessageId}/report`)
      .send({ reason: 'I am reporting this message again.' });

    expect(duplicateReport.status).toBe(409);

    // 3. A user outside the chat cannot report its messages.
    const outsiderReport = await agents.outsider
      .post(`/api/messages/${reportedMessageId}/report`)
      .send({ reason: 'I am not part of this chat.' });

    expect(outsiderReport.status).toBe(404);

    // 4. A user cannot report their own message.
    const ownMessageReport = await agents.mentee
      .post(`/api/messages/${ownMessageId}/report`)
      .send({ reason: 'Testing my own message.' });

    expect(ownMessageReport.status).toBe(400);
  });
});