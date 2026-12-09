
import 'dotenv/config';
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import bcrypt from 'bcryptjs';
import request from 'supertest';
import { createApp } from '../src/app.js';
import { prisma } from '../src/lib/prisma.js';
import { invalidateUserSessions } from '../src/lib/sessions.js';

const app = createApp();

describe('profile and change-password API (S16)', () => {
  let mentorId: number;
  let menteeId: number;
  let passwordUserId: number;

  const originalPassword = 'TestPassword123!';
  const newPassword = 'NewPassword456!';

  const mentorEmail = `profile-mentor-${Date.now()}@test.local`;
  const menteeEmail = `profile-mentee-${Date.now()}@test.local`;
  const passwordEmail = `profile-password-${Date.now()}@test.local`;

  beforeAll(async () => {
    const passwordHash = await bcrypt.hash(originalPassword, 10);

    const mentor = await prisma.user.create({
      data: {
        email: mentorEmail,
        password_hash: passwordHash,
        display_name: 'Profile Test Mentor',
        role: 'mentor',
        email_verified: true,
        mentor_profile: {
          create: {
            bio: 'Original mentor bio',
            expertise_summary: 'Original expertise',
            verification_status: 'approved',
            verification_doc_key: 'profile-test-key',
          },
        },
      },
    });
    mentorId = mentor.user_id;

    const mentee = await prisma.user.create({
      data: {
        email: menteeEmail,
        password_hash: passwordHash,
        display_name: 'Profile Test Mentee',
        role: 'mentee',
        email_verified: true,
      },
    });
    menteeId = mentee.user_id;

    const passwordUser = await prisma.user.create({
      data: {
        email: passwordEmail,
        password_hash: passwordHash,
        display_name: 'Password Test User',
        role: 'mentee',
        email_verified: true,
      },
    });
    passwordUserId = passwordUser.user_id;
  });

  afterAll(async () => {
    const userIds = [mentorId, menteeId, passwordUserId].filter(Boolean);

    await invalidateUserSessions(mentorId);
    await invalidateUserSessions(menteeId);
    await invalidateUserSessions(passwordUserId);

    // AUDIT_LOG is append-only; the trigger allows clean-up only in a maintenance transaction.
    await prisma.$transaction([
      prisma.$executeRawUnsafe("SET LOCAL app.audit_maintenance = 'on'"),
      prisma.auditLog.deleteMany({
      where: { actor_id: { in: userIds } },
    }),
    ]);

    await prisma.mentorProfile.deleteMany({
      where: { user_id: mentorId },
    });

    await prisma.user.deleteMany({
      where: { user_id: { in: userIds } },
    });
  });

  it('returns the mentor profile', async () => {
    const agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ email: mentorEmail, password: originalPassword })
      .expect(200);

    const response = await agent.get('/api/profile').expect(200);

    expect(response.body.profile).toMatchObject({
      email: mentorEmail,
      role: 'mentor',
      bio: 'Original mentor bio',
      expertise_summary: 'Original expertise',
    });
  });

  it('allows mentors to update their bio and expertise', async () => {
    const agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ email: mentorEmail, password: originalPassword })
      .expect(200);

    const response = await agent
      .patch('/api/profile')
      .send({
        bio: 'Updated mentor bio',
        expertise_summary: 'Updated testing expertise',
      })
      .expect(200);

    expect(response.body.profile.bio).toBe('Updated mentor bio');
    expect(response.body.profile.expertise_summary).toBe(
      'Updated testing expertise'
    );
  });

  it('does not allow mentees to update mentor-only fields', async () => {
    const agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ email: menteeEmail, password: originalPassword })
      .expect(200);

    const response = await agent
      .patch('/api/profile')
      .send({ bio: 'Not allowed' })
      .expect(403);

    expect(response.body.error).toBe(
      'Only mentors can update bio and expertise'
    );
  });

  it('rejects an incorrect current password', async () => {
    const agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ email: passwordEmail, password: originalPassword })
      .expect(200);

    const response = await agent
      .post('/api/profile/change-password')
      .send({
        current_password: 'WrongPassword123!',
        new_password: newPassword,
      })
      .expect(400);

    expect(response.body.error).toBe('Current password is incorrect');
  });

  it('rejects a new password that is the same as the current password', async () => {
    const agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ email: passwordEmail, password: originalPassword })
      .expect(200);

    const response = await agent
      .post('/api/profile/change-password')
      .send({
        current_password: originalPassword,
        new_password: originalPassword,
      })
      .expect(400);

    expect(response.body.error).toBe(
      'New password must be different from current password'
    );
  });

  it('rejects a weak new password', async () => {
    const agent = request.agent(app);

    await agent
      .post('/api/auth/login')
      .send({ email: passwordEmail, password: originalPassword })
      .expect(200);

    const response = await agent
      .post('/api/profile/change-password')
      .send({
        current_password: originalPassword,
        new_password: 'weak',
      })
      .expect(400);

    expect(response.body.error).toBeDefined();
  });

  it(
    'changes the password, invalidates other sessions, and keeps the current session active',
    async () => {
      const browserA = request.agent(app);
      const browserB = request.agent(app);

      await browserA
        .post('/api/auth/login')
        .send({ email: passwordEmail, password: originalPassword })
        .expect(200);

      await browserB
        .post('/api/auth/login')
        .send({ email: passwordEmail, password: originalPassword })
        .expect(200);

      const response = await browserA
        .post('/api/profile/change-password')
        .send({
          current_password: originalPassword,
          new_password: newPassword,
        })
        .expect(200);

      expect(response.body.message).toBe('Password changed successfully');

      // The session that changed the password should remain active.
      await browserA.get('/api/profile').expect(200);

      // The other browser's session should no longer work.
      await browserB.get('/api/profile').expect(401);

      // The old password should no longer authenticate.
      await request(app)
        .post('/api/auth/login')
        .send({ email: passwordEmail, password: originalPassword })
        .expect(401);

      // The new password should authenticate successfully.
      await request(app)
        .post('/api/auth/login')
        .send({ email: passwordEmail, password: newPassword })
        .expect(200);
    },
    20000
  );
});
