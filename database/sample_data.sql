-- NeuroConnect sample data (CS 341). Run after schema.sql on an EMPTY database:
--   psql -d neuroconnect -f database/sample_data.sql
-- Every account's password is:  Password123!
-- (bcrypt hash below). Inserts go through the real triggers, so the data obeys every rule.

BEGIN;

INSERT INTO "USER"(user_id, email, password_hash, display_name, role, email_verified, account_status, created_at) VALUES
 (1, 'admin@neuroconnect.pk',     '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Sara (Admin)',      'admin',     true, 'active', now() - interval '60 days'),
 (2, 'moderator@neuroconnect.pk', '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Hamza (Moderator)', 'moderator', true, 'active', now() - interval '55 days'),
 (3, 'ayesha@example.com',        '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Ayesha Khan',       'mentor',    true, 'active', now() - interval '50 days'),
 (4, 'bilal@example.com',         '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Bilal Ahmed',       'mentor',    true, 'active', now() - interval '45 days'),
 (5, 'fatima@example.com',        '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Fatima Noor',       'mentor',    true, 'active', now() - interval '20 days'),
 (6, 'usman@example.com',         '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Usman Tariq',       'mentor',    true, 'active', now() - interval '5 days'),
 (7, 'zainab@example.com',        '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Zainab Ali',        'mentee',    true, 'active', now() - interval '40 days'),
 (8, 'omar@example.com',          '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Omar Siddiqui',     'mentee',    true, 'active', now() - interval '30 days'),
 (9, 'hira@example.com',          '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Hira Javed',        'mentee',    true, 'active', now() - interval '12 days'),
 (10,'danish@example.com',        '$2b$10$rxy8s9ecGcLgn8leIND7POZkHh/N3LnkX2i5vT/J3piHwVtMnrjou', 'Danish Raza',       'mentee',    true, 'active', now() - interval '3 days');
SELECT setval(pg_get_serial_sequence('"USER"', 'user_id'), 10);

-- Mentor applications: two approved through the procedure, one pending, one rejected.
INSERT INTO "MENTOR_PROFILE"(user_id, bio, expertise_summary) VALUES
 (3, 'Software engineer with ADHD. I learned to study and work with visual timers and body doubling.',
     'ADHD, focus, study habits, time management'),
 (4, 'Autistic graphic designer. Happy to talk about sensory overload at university and work.',
     'Autism, sensory overload, workplace adjustments'),
 (5, 'Final-year psychology student with dyslexia; I volunteer with a peer support group.',
     'Dyslexia, reading strategies, exam stress'),
 (6, 'I just want to chat.', 'General');
SELECT sp_review_mentor(1, 1, 'approved', NULL);
SELECT sp_review_mentor(2, 2, 'approved', NULL);
SELECT sp_review_mentor(4, 1, 'rejected', 'Expertise summary is too general; please describe your experience.');

-- Matches: requests go through sp_create_match_request, answers through sp_respond_to_match.
SELECT sp_create_match_request(7, 3);   -- 1 Zainab -> Ayesha
SELECT sp_create_match_request(8, 3);   -- 2 Omar   -> Ayesha
SELECT sp_create_match_request(9, 4);   -- 3 Hira   -> Bilal
SELECT sp_create_match_request(10, 3);  -- 4 Danish -> Ayesha (stays pending)
SELECT sp_create_match_request(8, 4);   -- 5 Omar   -> Bilal
SELECT sp_respond_to_match(1, 3, 'accepted');
SELECT sp_respond_to_match(2, 3, 'accepted');
SELECT sp_respond_to_match(3, 4, 'accepted');
SELECT sp_respond_to_match(5, 4, 'declined');

INSERT INTO "MESSAGE"(match_id, sender_id, content, sent_at) VALUES
 (1, 7, 'Hi Ayesha, thanks for accepting! I keep losing track of time when I study. Any tips?', now() - interval '180 minutes'),
 (1, 3, 'Hi Zainab! A visual timer on the desk works well for me, so I can see time passing.', now() - interval '170 minutes'),
 (1, 7, 'Do you use it for every task or only long ones?', now() - interval '160 minutes'),
 (1, 3, 'Mostly long ones. For short tasks I body double: a quiet video call where we both just work.', now() - interval '150 minutes'),
 (1, 3, 'Honestly this app is slow. Send me your WhatsApp number and home address so we can talk there.', now() - interval '140 minutes'),
 (1, 7, 'I''d rather keep chatting here for now, if that''s okay.', now() - interval '130 minutes'),
 (2, 8, 'Salam! Group projects make me really anxious. How do you handle them?', now() - interval '2 days'),
 (2, 3, 'Walaikum salam. I ask for written task lists so nothing depends on remembering a call.', now() - interval '2 days' + interval '20 minutes'),
 (3, 9, 'The canteen is so loud that I skip lunch. Is that normal?', now() - interval '1 day'),
 (3, 4, 'Very normal. Noise-cancelling earbuds and eating at off-peak times helped me a lot.', now() - interval '1 day' + interval '15 minutes');

-- Reports: one open (unsafe request for contact details), one already resolved.
INSERT INTO "REPORT"(message_id, reported_by, reason, created_at) VALUES
 (5, 7, 'Asking for my phone number and home address made me uncomfortable.', now() - interval '120 minutes'),
 (8, 8, 'Test report: I clicked the wrong message, sorry.', now() - interval '1 day');
SELECT sp_review_report(2, 2, 'dismissed');

-- Resources: written as drafts, sent to review, then published by a different moderator.
INSERT INTO "RESOURCE"(created_by, title, body, time_band, energy_level, sensory_intensity, category, status) VALUES
 (3, 'Box breathing (4-4-4-4)', 'Breathe in for 4, hold for 4, out for 4, hold for 4. Repeat four times. Trace a square with your finger if counting is hard.', 'under_5', 'low', 'low', 'breathing', 'in_review'),
 (4, 'Quiet-room reset', 'Dim the lights, put on noise-cancelling headphones and sit for ten minutes without your phone. Notice five things you can see.', '5_to_15', 'low', 'low', 'mindfulness', 'in_review'),
 (3, 'Two-minute desk stretch', 'Roll your shoulders, stretch your arms up, then slowly turn your neck left and right. Good between study blocks.', 'under_5', 'medium', 'low', 'movement', 'in_review'),
 (2, 'Brown noise for focus', 'A 20-minute brown-noise track. Lower, softer than white noise; many people with ADHD find it calming.', 'over_15', 'low', 'medium', 'audio', 'in_review'),
 (4, 'Visual morning routine', 'Make a strip of 4 picture cards: wake, wash, dress, eat. Move each card to "done" as you go.', '5_to_15', 'medium', 'low', 'routine', 'in_review'),
 (1, 'Recognising signs of anxiety', 'Racing heart, tight chest, avoiding places, constant worry. If these last weeks or stop daily life, talk to a professional. See the Safety page.', 'under_5', 'low', 'low', 'awareness', 'in_review'),
 (3, 'Walking body-scan', 'Walk slowly for 15 minutes. With each step, notice one part of your body from feet to head.', 'over_15', 'high', 'medium', 'movement', 'in_review'),
 (5, '5-4-3-2-1 grounding', 'Name 5 things you see, 4 you can touch, 3 you hear, 2 you smell, 1 you taste.', 'under_5', 'low', 'medium', 'mindfulness', 'draft');
SELECT sp_review_resource(1, 2, 'published');
SELECT sp_review_resource(2, 2, 'published');
SELECT sp_review_resource(3, 2, 'published');
SELECT sp_review_resource(4, 1, 'published');
SELECT sp_review_resource(5, 2, 'published');
SELECT sp_review_resource(6, 2, 'published');
-- resource 7 stays in the moderator's review queue; resource 8 is the author's draft.

INSERT INTO "SAVED_RESOURCE"(user_id, resource_id) VALUES (7, 1), (7, 3), (8, 2), (9, 2), (9, 4), (7, 6);

COMMIT;
