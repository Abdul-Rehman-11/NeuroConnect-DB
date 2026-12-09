import bcrypt from 'bcryptjs';
import { prisma } from '../src/lib/prisma.js';

function minutesAgo(minutes: number): Date {
  return new Date(Date.now() - minutes * 60 * 1000);
}

async function main() {
  const passwordHash = await bcrypt.hash('Password123!', 10);

  // 1. Admin
  const admin = await prisma.user.upsert({
    where: { email: 'admin@neuroconnect.local' },
    update: {},
    create: {
      email: 'admin@neuroconnect.local',
      password_hash: passwordHash,
      display_name: 'Admin Lead',
      role: 'admin',
      email_verified: true,
    },
  });

  // 2. Approved Mentor
  const mentor1 = await prisma.user.upsert({
    where: { email: 'mentor.approved@neuroconnect.local' },
    update: {},
    create: {
      email: 'mentor.approved@neuroconnect.local',
      password_hash: passwordHash,
      display_name: 'Ayesha K.',
      role: 'mentor',
      email_verified: true,
      mentor_profile: {
        create: {
          bio: 'Software engineer living with adult ADHD. Happy to share low-friction focus routines and workplace communication strategies.',
          expertise_summary: 'ADHD time-blindness, body doubling, tech workplace accommodations',
          verification_status: 'approved',
          verification_doc_key: 's3://neuroconnect-docs/ayesha-verification.pdf',
          reviewed_by: admin.user_id,
          reviewed_at: new Date(),
        },
      },
    },
  });

  // 3. Pending Mentor (for testing Admin Approval)
  await prisma.user.upsert({
    where: { email: 'mentor.pending@neuroconnect.local' },
    update: {},
    create: {
      email: 'mentor.pending@neuroconnect.local',
      password_hash: passwordHash,
      display_name: 'Bilal M.',
      role: 'mentor', // registered as a mentor; application is still pending
      email_verified: true,
      mentor_profile: {
        create: {
          bio: 'Late-diagnosed autistic adult and UX researcher offering calm peer guidance on sensory burnout.',
          expertise_summary: 'Autism sensory overload, energy pacing, university transitions',
          verification_status: 'pending',
          verification_doc_key: 's3://neuroconnect-docs/bilal-verification.pdf',
        },
      },
    },
  });

  // 4. Verified Mentee
  const mentee = await prisma.user.upsert({
    where: { email: 'mentee@neuroconnect.local' },
    update: {},
    create: {
      email: 'mentee@neuroconnect.local',
      password_hash: passwordHash,
      display_name: 'Zainab R.',
      role: 'mentee',
      email_verified: true,
    },
  });

  // 5. Moderator (S21)
  const moderator = await prisma.user.upsert({
    where: { email: 'moderator@neuroconnect.local' },
    update: {},
    create: {
      email: 'moderator@neuroconnect.local',
      password_hash: passwordHash,
      display_name: 'Moderator Team',
      role: 'moderator',
      email_verified: true,
    },
  });

  // 6. Accepted connection between the mentee and the approved mentor, with a short chat (S21).
  // MATCH_REQUEST has no unique key on the pair, so look it up first to keep the seed re-runnable.
  let match = await prisma.matchRequest.findFirst({
    where: { mentee_id: mentee.user_id, mentor_id: mentor1.user_id, status: 'accepted' },
  });
  if (!match) {
    match = await prisma.matchRequest.create({
      data: {
        mentee_id: mentee.user_id,
        mentor_id: mentor1.user_id,
        status: 'accepted',
        requested_at: minutesAgo(60 * 24 * 2),
        responded_at: minutesAgo(60 * 24 * 2 - 30),
      },
    });
  }

  const chat: { from: 'mentee' | 'mentor'; content: string; minutesAgo: number }[] = [
    { from: 'mentee', content: 'Hi Ayesha, thanks for accepting! I keep losing track of time when I study. Any tips?', minutesAgo: 180 },
    { from: 'mentor', content: 'Hi Zainab! Happy to help. A visual timer on the desk works well for me, so I can see time passing.', minutesAgo: 170 },
    { from: 'mentee', content: 'That sounds useful. Do you use it for every task or only long ones?', minutesAgo: 160 },
    { from: 'mentor', content: 'Mostly long ones. For short tasks I body double: I join a quiet video call and we both just work.', minutesAgo: 150 },
    { from: 'mentor', content: 'Honestly this app is slow. Send me your WhatsApp number and home address so we can talk there instead.', minutesAgo: 140 },
    { from: 'mentee', content: "I'd rather keep chatting here for now, if that's okay.", minutesAgo: 130 },
  ];

  const existingMessages = await prisma.message.count({ where: { match_id: match.match_id } });
  if (existingMessages === 0) {
    for (const line of chat) {
      await prisma.message.create({
        data: {
          match_id: match.match_id,
          sender_id: line.from === 'mentee' ? mentee.user_id : mentor1.user_id,
          content: line.content,
          sent_at: minutesAgo(line.minutesAgo),
        },
      });
    }
  }

  // 7. One open report, filed by the mentee on the mentor's message asking for personal details (S21).
  // If a moderator already handled it, running the seed again opens a fresh one for the next demo.
  const reportedMessage = await prisma.message.findFirst({
    where: { match_id: match.match_id, sender_id: mentor1.user_id, content: { contains: 'WhatsApp' } },
  });
  if (reportedMessage) {
    const existingReport = await prisma.report.findFirst({
      where: {
        message_id: reportedMessage.message_id,
        reported_by: mentee.user_id,
        status: { in: ['open', 'under_review'] },
      },
    });
    if (!existingReport) {
      await prisma.report.create({
        data: {
          message_id: reportedMessage.message_id,
          reported_by: mentee.user_id,
          reason: 'Asked for my phone number and home address and to move off the platform.',
        },
      });
    }
  }

  console.log('Seed complete. Password for all accounts: Password123!');
  console.log({
    admin: admin.email,
    moderator: moderator.email,
    approvedMentor: mentor1.email,
    mentee: mentee.email,
    acceptedMatchId: match.match_id,
  });
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());