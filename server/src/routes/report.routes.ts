import { Router } from 'express';
import { Prisma } from '@prisma/client';
import { z } from 'zod';
import { prisma } from '../lib/prisma.js';
import { logAudit } from '../lib/audit.js';
import { invalidateUserSessions } from '../lib/sessions.js';
import {
  requireAuth,
  requireVerifiedEmail,
  requireRoles,
} from '../middleware/auth.js';

const router = Router();

const reportSchema = z.object({
  reason: z.string().trim().min(5).max(500),
});

// POST /api/messages/:messageId/report
router.post(
  '/messages/:messageId/report',
  requireAuth,
  requireVerifiedEmail,
  async (req, res) => {
    const messageId = Number(req.params.messageId);

    if (!Number.isInteger(messageId) || messageId <= 0) {
      return res.status(400).json({ error: 'Invalid message ID' });
    }

    const parsed = reportSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({ error: parsed.error.flatten() });
    }

    const reporterId = req.session.userId!;

    const message = await prisma.message.findUnique({
      where: { message_id: messageId },
      include: {
        match: {
          select: {
            mentee_id: true,
            mentor_id: true,
          },
        },
      },
    });

    // Do not reveal whether a message exists to non-participants.
    if (
      !message ||
      message.is_hidden ||
      (message.match.mentee_id !== reporterId &&
        message.match.mentor_id !== reporterId)
    ) {
      return res.status(404).json({ error: 'Message not found' });
    }

    if (message.sender_id === reporterId) {
      return res.status(400).json({
        error: 'You cannot report your own message',
      });
    }

    const existingReport = await prisma.report.findFirst({
      where: {
        message_id: messageId,
        reported_by: reporterId,
        status: { in: ['open', 'under_review'] },
      },
    });

    if (existingReport) {
      return res.status(409).json({
        error: 'You already reported this message',
      });
    }

    try {
      const report = await prisma.report.create({
        data: {
          message_id: messageId,
          reported_by: reporterId,
          reason: parsed.data.reason,
        },
      });

      return res.status(201).json({
        message: 'Report submitted successfully',
        report,
      });
    } catch (error) {
      // Handles simultaneous duplicate submissions as well.
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        return res.status(409).json({
          error: 'You already reported this message',
        });
      }

      console.error('Failed to submit message report:', error);

      return res.status(500).json({
        error: 'Failed to submit report',
      });
    }
  }
);

// GET /api/moderation/reports
// List reports with optional status filtering and pagination.
router.get(
  '/moderation/reports',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('admin', 'moderator'),
  async (req, res) => {
    const querySchema = z.object({
      status: z.enum([
        'open',
        'under_review',
        'resolved',
        'dismissed',
      ]).optional(),
      page: z.coerce.number().int().min(1).default(1),
      limit: z.coerce.number().int().min(1).max(100).default(20),
    });

    const parsed = querySchema.safeParse(req.query);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.flatten(),
      });
    }

    const { status, page, limit } = parsed.data;

    const where = status ? { status } : {};

    try {
      const [reports, total] = await Promise.all([
        prisma.report.findMany({
          where,
          include: {
            reporter: {
              select: {
                user_id: true,
                display_name: true,
                email: true,
              },
            },
            assigned_moderator: {
              select: {
                user_id: true,
                display_name: true,
              },
            },
            message: {
              select: {
                message_id: true,
                content: true,
                sent_at: true,
                is_hidden: true,
                sender: {
                  select: {
                    user_id: true,
                    display_name: true,
                  },
                },
              },
            },
          },
          orderBy: {
            created_at: 'desc',
          },
          skip: (page - 1) * limit,
          take: limit,
        }),
        prisma.report.count({ where }),
      ]);

      return res.status(200).json({
        reports,
        page,
        limit,
        total,
        totalPages: Math.ceil(total / limit),
      });
    } catch (error) {
      console.error('Failed to fetch moderation reports:', error);

      return res.status(500).json({
        error: 'Failed to fetch reports',
      });
    }
  }
);

// GET /api/moderation/reports/:reportId
// Get details of a single report.
router.get(
  '/moderation/reports/:reportId',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('admin', 'moderator'),
  async (req, res) => {
    const reportId = z.coerce.number().int().positive().safeParse(
      req.params.reportId
    );

    if (!reportId.success) {
      return res.status(400).json({ error: 'Invalid report ID' });
    }

    try {
      const report = await prisma.report.findUnique({
        where: {
          report_id: reportId.data,
        },
        include: {
          reporter: {
            select: {
              user_id: true,
              display_name: true,
              email: true,
            },
          },
          assigned_moderator: {
            select: {
              user_id: true,
              display_name: true,
            },
          },
          message: {
            select: {
              message_id: true,
              match_id: true,
              content: true,
              sent_at: true,
              is_hidden: true,
              sender: {
                select: {
                  user_id: true,
                  display_name: true,
                  email: true,
                  account_status: true,
                },
              },
            },
          },
        },
      });

      if (!report) {
        return res.status(404).json({ error: 'Report not found' });
      }

      // How many other reports the same message has (helps the moderator judge it).
      const other_reports_count = await prisma.report.count({
        where: {
          message_id: report.message_id,
          report_id: { not: report.report_id },
        },
      });

      return res.status(200).json({
        report: { ...report, match_id: report.message.match_id, other_reports_count },
      });
    } catch (error) {
      console.error('Failed to fetch report details:', error);

      return res.status(500).json({
        error: 'Failed to fetch report details',
      });
    }
  }
);

// PATCH /api/moderation/reports/:reportId  body { action: 'resolve' | 'dismiss' }
// Resolve or dismiss a report.
router.patch(
  '/moderation/reports/:reportId',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('admin', 'moderator'),
  async (req, res) => {
    const reportId = z.coerce.number().int().positive().safeParse(
      req.params.reportId
    );

    if (!reportId.success) {
      return res.status(400).json({ error: 'Invalid report ID' });
    }

    const actionSchema = z.object({
      action: z.enum(['resolve', 'dismiss']),
    });

    const parsed = actionSchema.safeParse(req.body);

    if (!parsed.success) {
      return res.status(400).json({
        error: parsed.error.flatten(),
      });
    }

    const moderatorId = req.session.userId!;
    const decision = parsed.data.action === 'resolve' ? 'resolved' : 'dismissed';

    try {
      const result = await prisma.$transaction(async (tx) => {
        const updated = await tx.report.updateMany({
          where: {
            report_id: reportId.data,
            status: {
              in: ['open', 'under_review'],
            },
          },
          data: {
            status: decision,
            assigned_moderator_id: moderatorId,
            resolved_at: new Date(),
          },
        });

        if (updated.count === 0) {
          return null;
        }

        await logAudit(
          {
            actorId: moderatorId,
            action: `report_${decision}`,
            targetTable: 'REPORT',
            targetId: reportId.data,
          },
          tx
        );

        return tx.report.findUnique({
          where: {
            report_id: reportId.data,
          },
        });
      });

      if (!result) {
        const existingReport = await prisma.report.findUnique({
          where: { report_id: reportId.data },
          select: { report_id: true },
        });

        if (!existingReport) {
          return res.status(404).json({ error: 'Report not found' });
        }

        return res.status(409).json({
          error: 'This report has already been reviewed',
        });
      }

      return res.status(200).json({
        message: `Report ${decision} successfully`,
        report: result,
      });
    } catch (error) {
      console.error('Failed to review report:', error);

      return res.status(500).json({
        error: 'Failed to review report',
      });
    }
  }
);

// POST /api/moderation/messages/:messageId/hide
// Hide a message that has been reported.
router.post(
  '/moderation/messages/:messageId/hide',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('admin', 'moderator'),
  async (req, res) => {
    const messageId = z.coerce.number().int().positive().safeParse(
      req.params.messageId
    );

    if (!messageId.success) {
      return res.status(400).json({ error: 'Invalid message ID' });
    }

    const moderatorId = req.session.userId!;

    try {
      const result = await prisma.$transaction(async (tx) => {
        const message = await tx.message.findUnique({
          where: { message_id: messageId.data },
          select: {
            message_id: true,
            is_hidden: true,
          },
        });

        if (!message) {
          return { type: 'not_found' as const };
        }

        if (message.is_hidden) {
          return { type: 'already_hidden' as const };
        }

        const report = await tx.report.findFirst({
          where: { message_id: messageId.data },
          select: { report_id: true },
        });

        if (!report) {
          return { type: 'not_reported' as const };
        }

        await tx.message.update({
          where: { message_id: messageId.data },
          data: { is_hidden: true },
        });

        await logAudit(
          {
            actorId: moderatorId,
            action: 'message_hidden',
            targetTable: 'MESSAGE',
            targetId: messageId.data,
          },
          tx
        );

        return { type: 'hidden' as const };
      });

      if (result.type === 'not_found') {
        return res.status(404).json({ error: 'Message not found' });
      }

      if (result.type === 'already_hidden') {
        return res.status(409).json({ error: 'Message is already hidden' });
      }

      if (result.type === 'not_reported') {
        return res.status(400).json({
          error: 'Only reported messages can be hidden',
        });
      }

      return res.status(200).json({
        message: 'Message hidden successfully',
      });
    } catch (error) {
      console.error('Failed to hide message:', error);

      return res.status(500).json({
        error: 'Failed to hide message',
      });
    }
  }
);

// POST /api/moderation/users/:userId/suspend
// Suspend a user, log them out everywhere and record the action in the audit log.
router.post(
  '/moderation/users/:userId/suspend',
  requireAuth,
  requireVerifiedEmail,
  requireRoles('admin', 'moderator'),
  async (req, res) => {
    const userId = z.coerce.number().int().positive().safeParse(
      req.params.userId
    );

    if (!userId.success) {
      return res.status(400).json({ error: 'Invalid user ID' });
    }

    const moderatorId = req.session.userId!;

    if (userId.data === moderatorId) {
      return res.status(403).json({
        error: 'You cannot suspend your own account',
      });
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const targetUser = await tx.user.findUnique({
          where: { user_id: userId.data },
          select: {
            user_id: true,
            role: true,
            account_status: true,
          },
        });

        if (!targetUser) {
          return { type: 'not_found' as const };
        }

        if (targetUser.role === 'admin' || targetUser.role === 'moderator') {
          return { type: 'protected_account' as const };
        }

        if (targetUser.account_status === 'suspended') {
          return { type: 'already_suspended' as const };
        }

        await tx.user.update({
          where: { user_id: userId.data },
          data: { account_status: 'suspended' },
        });

        await logAudit(
          {
            actorId: moderatorId,
            action: 'user_suspended',
            targetTable: 'USER',
            targetId: userId.data,
          },
          tx
        );

        return { type: 'suspended' as const };
      });

      if (result.type === 'not_found') {
        return res.status(404).json({ error: 'User not found' });
      }

      if (result.type === 'protected_account') {
        return res.status(403).json({
          error: 'Moderator and admin accounts cannot be suspended through this action',
        });
      }

      if (result.type === 'already_suspended') {
        return res.status(409).json({
          error: 'User is already suspended',
        });
      }

      // End every session of the suspended user. requireAuth would block them on the
      // next request anyway, so a failure here is logged but does not undo the suspension.
      try {
        await invalidateUserSessions(userId.data);
      } catch (sessionError) {
        console.error('Failed to end sessions of suspended user:', sessionError);
      }

      return res.status(200).json({
        message: 'User suspended successfully',
      });
    } catch (error) {
      console.error('Failed to suspend user:', error);

      return res.status(500).json({
        error: 'Failed to suspend user',
      });
    }
  }
);

export default router;