
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import request from 'supertest';
import session from 'express-session';
import bcrypt from 'bcryptjs';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';

const app = createApp({ store: new session.MemoryStore() });

const suffix = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
const password = 'TestPassword123!';

let moderatorId: number;
let reporterId: number;
let senderId: number;
let matchId: number;
let firstMessageId: number;
let secondMessageId: number;
let firstReportId: number;
let secondReportId: number;

const moderatorAgent = request.agent(app);

async function createTestUser(
  email: string,
  name: string,
  role: 'mentee' | 'mentor' | 'moderator' = 'mentee'
) {
  return prisma.user.create({
    data: {
      email,
      display_name: name,
      password_hash: await bcrypt.hash(password, 10),
      role,
      email_verified: true,
      account_status: 'active',
    },
  });
}

describe('S2: Moderation API', () => {
  beforeAll(async () => {
    const moderator = await createTestUser(
      `s2-moderator-${suffix}@example.com`,
      'S2 Test Moderator',
      'moderator'
    );
    moderatorId = moderator.user_id;

    const reporter = await createTestUser(
      `s2-reporter-${suffix}@example.com`,
      'S2 Test Reporter'
    );
    reporterId = reporter.user_id;

    const sender = await createTestUser(
      `s2-sender-${suffix}@example.com`,
      'S2 Test Sender',
      'mentor'
    );
    senderId = sender.user_id;
    // Matches can only be made with approved mentors (database trigger trg_match_request_check).
    await prisma.mentorProfile.create({
      data: { user_id: senderId, bio: 'Test mentor bio', expertise_summary: 'Testing', verification_status: 'approved' },
    });

    const match = await prisma.matchRequest.create({
      data: {
        mentee_id: reporterId,
        mentor_id: senderId,
        status: 'accepted',
      },
    });
    matchId = match.match_id;

    const firstMessage = await prisma.message.create({
      data: {
        match_id: matchId,
        sender_id: senderId,
        content: 'First message for moderation testing',
      },
    });
    firstMessageId = firstMessage.message_id;

    const secondMessage = await prisma.message.create({
      data: {
        match_id: matchId,
        sender_id: senderId,
        content: 'Second message for moderation testing',
      },
    });
    secondMessageId = secondMessage.message_id;

    const firstReport = await prisma.report.create({
      data: {
        message_id: firstMessageId,
        reported_by: reporterId,
        reason: 'First test report reason',
      },
    });
    firstReportId = firstReport.report_id;

    const secondReport = await prisma.report.create({
      data: {
        message_id: secondMessageId,
        reported_by: reporterId,
        reason: 'Second test report reason',
      },
    });
    secondReportId = secondReport.report_id;

    const login = await moderatorAgent.post('/api/auth/login').send({
      email: moderator.email,
      password,
    });

    expect(login.status).toBe(200);
  });

  afterAll(async () => {
    if (moderatorId) {
      // AUDIT_LOG is append-only; the trigger allows clean-up only in a maintenance transaction.
    await prisma.$transaction([
      prisma.$executeRawUnsafe("SET LOCAL app.audit_maintenance = 'on'"),
      prisma.auditLog.deleteMany({
        where: { actor_id: moderatorId },
      }),
    ]);
    }

    const reportIds = [firstReportId, secondReportId].filter(Boolean);

    if (reportIds.length) {
      await prisma.report.deleteMany({
        where: { report_id: { in: reportIds } },
      });
    }

    const messageIds = [firstMessageId, secondMessageId].filter(Boolean);

    if (messageIds.length) {
      await prisma.message.deleteMany({
        where: { message_id: { in: messageIds } },
      });
    }

    if (matchId) {
      await prisma.matchRequest.deleteMany({
        where: { match_id: matchId },
      });
    }

    const userIds = [moderatorId, reporterId, senderId].filter(Boolean);

    if (userIds.length) {
      await prisma.user.deleteMany({
        where: { user_id: { in: userIds } },
      });
    }

    await prisma.$disconnect();
  });

  it('supports the report queue, details, review, hiding, suspension and audit logs', async () => {
    // 1. List reports.
    const queue = await moderatorAgent
      .get('/api/moderation/reports')
      .expect(200);

    expect(queue.body.reports.length).toBeGreaterThanOrEqual(2);
    expect(queue.body.total).toBeGreaterThanOrEqual(2);

    // 2. Filter reports by status and test pagination.
    const filteredQueue = await moderatorAgent
      .get('/api/moderation/reports?status=open&page=1&limit=1')
      .expect(200);

    expect(filteredQueue.body.reports).toHaveLength(1);
    expect(filteredQueue.body.reports[0].status).toBe('open');
    expect(filteredQueue.body.page).toBe(1);
    expect(filteredQueue.body.limit).toBe(1);

    // 3. Get an individual report's details.
    const details = await moderatorAgent
      .get(`/api/moderation/reports/${firstReportId}`)
      .expect(200);

    expect(details.body.report.report_id).toBe(firstReportId);
    expect(details.body.report.message.content).toBe(
      'First message for moderation testing'
    );
    expect(details.body.report.reporter.user_id).toBe(reporterId);
    expect(details.body.report.match_id).toBe(matchId);
    expect(details.body.report.other_reports_count).toBe(0);

    // 3b. An unknown action is rejected.
    await moderatorAgent
      .patch(`/api/moderation/reports/${firstReportId}`)
      .send({ action: 'banana' })
      .expect(400);

    // 4. Resolve the first report.
    const resolved = await moderatorAgent
      .patch(`/api/moderation/reports/${firstReportId}`)
      .send({ action: 'resolve' })
      .expect(200);

    expect(resolved.body.report.status).toBe('resolved');
    expect(resolved.body.report.assigned_moderator_id).toBe(moderatorId);
    expect(resolved.body.report.resolved_at).toBeTruthy();

    // 5. Dismiss the second report.
    const dismissed = await moderatorAgent
      .patch(`/api/moderation/reports/${secondReportId}`)
      .send({ action: 'dismiss' })
      .expect(200);

    expect(dismissed.body.report.status).toBe('dismissed');

    // 6. Prevent a finalized report from being reviewed again.
    await moderatorAgent
      .patch(`/api/moderation/reports/${firstReportId}`)
      .send({ action: 'dismiss' })
      .expect(409);

    // 7. Hide a reported message.
    await moderatorAgent
      .post(`/api/moderation/messages/${secondMessageId}/hide`)
      .expect(200);

    const hiddenMessage = await prisma.message.findUnique({
      where: { message_id: secondMessageId },
    });

    expect(hiddenMessage?.is_hidden).toBe(true);

    // 8. Prevent hiding the same message twice.
    await moderatorAgent
      .post(`/api/moderation/messages/${secondMessageId}/hide`)
      .expect(409);

    // 9. Suspend the reported message sender.
    await moderatorAgent
      .post(`/api/moderation/users/${senderId}/suspend`)
      .expect(200);

    const suspendedUser = await prisma.user.findUnique({
      where: { user_id: senderId },
    });

    expect(suspendedUser?.account_status).toBe('suspended');

    // 10. Prevent moderators from suspending themselves.
    await moderatorAgent
      .post(`/api/moderation/users/${moderatorId}/suspend`)
      .expect(403);

    // 11. Verify audit entries were created.
    const auditEntries = await prisma.auditLog.findMany({
      where: { actor_id: moderatorId },
    });

    const actions = auditEntries.map((entry) => entry.action);

    expect(actions).toContain('report_resolved');
    expect(actions).toContain('report_dismissed');
    expect(actions).toContain('message_hidden');
    expect(actions).toContain('user_suspended');
  });
});
