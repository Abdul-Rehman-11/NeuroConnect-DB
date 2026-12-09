import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { logAudit } from '../lib/audit.js';
import { invalidateUserSessions } from '../lib/sessions.js';
import { authLimiter } from '../lib/rateLimit.js';
import { requireAuth, requireVerifiedEmail } from '../middleware/auth.js';
import { passwordSchema } from './auth.routes.js';

const router = Router();

router.use(requireAuth, requireVerifiedEmail);

const profileUpdateSchema = z
  .object({
    display_name: z.string().trim().min(2).max(50).optional(),
    bio: z.string().trim().optional(),
    expertise_summary: z.string().trim().optional(),
  })
  .refine(
    (data) =>
      data.display_name !== undefined ||
      data.bio !== undefined ||
      data.expertise_summary !== undefined,
    { message: 'At least one field must be provided' }
  );

const changePasswordSchema = z.object({
  current_password: z.string().min(1, 'Current password is required'),
  new_password: passwordSchema,
});

// GET /api/profile
router.get('/', async (req, res) => {
  const profile = await prisma.user.findUnique({
    where: { user_id: req.session.userId! },
    select: {
      user_id: true,
      display_name: true,
      email: true,
      role: true,
      mobile_number: true,
      mentor_profile: {
        select: {
          bio: true,
          expertise_summary: true,
        },
      },
    },
  });

  if (!profile) return res.status(404).json({ error: 'Profile not found' });

  const { mentor_profile, ...user } = profile;

  res.json({
    profile: {
      ...user,
      ...(profile.role === 'mentor'
        ? {
            bio: mentor_profile?.bio ?? null,
            expertise_summary: mentor_profile?.expertise_summary ?? null,
          }
        : {}),
    },
  });
});

// PATCH /api/profile
router.patch('/', async (req, res) => {
  const parsed = profileUpdateSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const userId = req.session.userId!;
  const { display_name, bio, expertise_summary } = parsed.data;
  const hasMentorFields = bio !== undefined || expertise_summary !== undefined;

  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    select: { role: true },
  });

  if (!user) return res.status(404).json({ error: 'Profile not found' });

  if (hasMentorFields && user.role !== 'mentor') {
    return res.status(403).json({ error: 'Only mentors can update bio and expertise' });
  }

  if (hasMentorFields) {
    const mentorProfile = await prisma.mentorProfile.findUnique({
      where: { user_id: userId },
      select: { mentor_profile_id: true },
    });

    if (!mentorProfile) {
      return res.status(404).json({ error: 'Mentor profile not found' });
    }
  }

  const profile = await prisma.$transaction(async (tx) => {
    if (display_name !== undefined) {
      await tx.user.update({
        where: { user_id: userId },
        data: { display_name },
      });
    }

    if (hasMentorFields) {
      await tx.mentorProfile.update({
        where: { user_id: userId },
        data: {
          ...(bio !== undefined ? { bio } : {}),
          ...(expertise_summary !== undefined ? { expertise_summary } : {}),
        },
      });
    }

    return tx.user.findUnique({
      where: { user_id: userId },
      select: {
        user_id: true,
        display_name: true,
        email: true,
        role: true,
        mobile_number: true,
        mentor_profile: {
          select: { bio: true, expertise_summary: true },
        },
      },
    });
  });

  if (!profile) return res.status(404).json({ error: 'Profile not found' });

  const { mentor_profile, ...userData } = profile;

  res.json({
    message: 'Profile updated',
    profile: {
      ...userData,
      ...(profile.role === 'mentor'
        ? {
            bio: mentor_profile?.bio ?? null,
            expertise_summary: mentor_profile?.expertise_summary ?? null,
          }
        : {}),
    },
  });
});

// POST /api/profile/change-password
router.post('/change-password', authLimiter, async (req, res) => {
  const parsed = changePasswordSchema.safeParse(req.body);
  if (!parsed.success) {
    return res.status(400).json({ error: parsed.error.flatten() });
  }

  const userId = req.session.userId!;
  const { current_password, new_password } = parsed.data;

  const user = await prisma.user.findUnique({
    where: { user_id: userId },
    select: { password_hash: true },
  });

  if (!user) return res.status(404).json({ error: 'User not found' });

  const currentPasswordMatches = await bcrypt.compare(
    current_password,
    user.password_hash
  );

  if (!currentPasswordMatches) {
    return res.status(400).json({ error: 'Current password is incorrect' });
  }

  const samePassword = await bcrypt.compare(new_password, user.password_hash);

  if (samePassword) {
    return res.status(400).json({ error: 'New password must be different from current password' });
  }

  const password_hash = await bcrypt.hash(new_password, 12);

  await prisma.$transaction(async (tx) => {
    await tx.user.update({
      where: { user_id: userId },
      data: { password_hash },
    });

    await logAudit(
      {
        actorId: userId,
        action: 'password_changed',
        targetTable: 'USER',
        targetId: userId,
      },
      tx
    );
  });

  await invalidateUserSessions(userId);

  await new Promise<void>((resolve, reject) => {
    req.session.save((err) => (err ? reject(err) : resolve()));
  });

  res.json({ message: 'Password changed successfully' });
});

export default router;
