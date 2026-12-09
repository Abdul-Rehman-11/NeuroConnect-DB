-- CS 341: CHECK constraints, stored procedures used by the API, and more views.
-- Error codes raised by the procedures (the API maps them to HTTP statuses):
--   NC400 bad request, NC403 forbidden, NC404 not found, NC409 conflict.

-- Timestamps are stored as UTC (Prisma writes UTC), so every session of this database
-- uses UTC; now() inside triggers and procedures then matches the app's values.
DO $$ BEGIN
  EXECUTE format('ALTER DATABASE %I SET timezone TO %L', current_database(), 'UTC');
EXCEPTION WHEN insufficient_privilege THEN
  RAISE NOTICE 'Could not set the database time zone; the API sets UTC per connection instead.';
END $$;

-- =====================================================================
-- 1. CHECK CONSTRAINTS (domain rules the database itself enforces)
-- =====================================================================
ALTER TABLE "MATCH_REQUEST"
  ADD CONSTRAINT chk_match_not_self       CHECK (mentee_id <> mentor_id),
  ADD CONSTRAINT chk_match_responded_time CHECK (responded_at IS NULL OR responded_at >= requested_at),
  ADD CONSTRAINT chk_match_ended_time     CHECK (ended_at IS NULL OR ended_at >= requested_at);

ALTER TABLE "MESSAGE"
  ADD CONSTRAINT chk_message_not_blank CHECK (length(btrim(content)) > 0);

ALTER TABLE "REPORT"
  ADD CONSTRAINT chk_report_reason_len    CHECK (length(btrim(reason)) >= 5),
  ADD CONSTRAINT chk_report_resolved_time CHECK (resolved_at IS NULL OR resolved_at >= created_at);

ALTER TABLE "RESOURCE"
  ADD CONSTRAINT chk_resource_time_band CHECK (time_band IN ('under_5', '5_to_15', 'over_15')),
  ADD CONSTRAINT chk_resource_published CHECK (status <> 'published' OR (published_at IS NOT NULL AND reviewed_by IS NOT NULL));

ALTER TABLE "USER"
  ADD CONSTRAINT chk_user_email_format CHECK (email LIKE '%_@_%._%');

CREATE INDEX IF NOT EXISTS idx_match_mentor_status ON "MATCH_REQUEST"(mentor_id, status);
CREATE INDEX IF NOT EXISTS idx_message_match_sent  ON "MESSAGE"(match_id, sent_at);
CREATE INDEX IF NOT EXISTS idx_resource_filters    ON "RESOURCE"(status, category, energy_level, sensory_intensity);

-- =====================================================================
-- 2. TRIGGERS (replace / extend the first migration)
-- =====================================================================

-- AUDIT_LOG is append-only. Rows can never be edited. Deletes are refused too,
-- unless a maintenance session explicitly sets app.audit_maintenance = 'on'
-- (used only by the automated test clean-up).
CREATE OR REPLACE FUNCTION fn_audit_append_only() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_maintenance', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AUDIT_LOG is append-only: % is not allowed', TG_OP USING ERRCODE = 'NC403';
END; $$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_audit_append_only ON "AUDIT_LOG";
CREATE TRIGGER trg_audit_append_only BEFORE UPDATE OR DELETE ON "AUDIT_LOG"
FOR EACH ROW EXECUTE FUNCTION fn_audit_append_only();

-- Same rules as the first migration, now with error codes the API can map to HTTP statuses.
CREATE OR REPLACE FUNCTION fn_check_message_allowed() RETURNS trigger AS $$
DECLARE m RECORD;
BEGIN
  SELECT status, mentee_id, mentor_id INTO m FROM "MATCH_REQUEST" WHERE match_id = NEW.match_id;
  IF m.status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'Messages can only be sent in an accepted match (match %)', NEW.match_id USING ERRCODE = 'NC409';
  END IF;
  IF NEW.sender_id NOT IN (m.mentee_id, m.mentor_id) THEN
    RAISE EXCEPTION 'User % is not a participant of match %', NEW.sender_id, NEW.match_id USING ERRCODE = 'NC403';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_check_match_request() RETURNS trigger AS $$
BEGIN
  IF NEW.mentee_id = NEW.mentor_id THEN
    RAISE EXCEPTION 'A user cannot request themselves as mentor' USING ERRCODE = 'NC400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "MENTOR_PROFILE"
                 WHERE user_id = NEW.mentor_id AND verification_status = 'approved') THEN
    RAISE EXCEPTION 'Mentor % does not have an approved profile', NEW.mentor_id USING ERRCODE = 'NC404';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE OR REPLACE FUNCTION fn_check_resource_publish() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    IF NEW.reviewed_by IS NULL OR NEW.reviewed_by = NEW.created_by THEN
      RAISE EXCEPTION 'A resource must be approved by a reviewer other than its author' USING ERRCODE = 'NC403';
    END IF;
    NEW.published_at := COALESCE(NEW.published_at, now());
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

-- Saving a resource: only published resources can go into a toolkit (BR15).
CREATE OR REPLACE FUNCTION fn_check_saved_resource() RETURNS trigger AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "RESOURCE" WHERE resource_id = NEW.resource_id AND status = 'published') THEN
    RAISE EXCEPTION 'Only published resources can be saved' USING ERRCODE = 'NC400';
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_saved_resource_check BEFORE INSERT ON "SAVED_RESOURCE"
FOR EACH ROW EXECUTE FUNCTION fn_check_saved_resource();

-- Suspending or deactivating a user ends their active matches automatically.
CREATE OR REPLACE FUNCTION fn_user_status_cascade() RETURNS trigger AS $$
BEGIN
  IF NEW.account_status <> 'active' AND OLD.account_status = 'active' THEN
    UPDATE "MATCH_REQUEST"
       SET status = 'ended', ended_at = now(), ended_by = NEW.user_id
     WHERE status = 'accepted' AND (mentee_id = NEW.user_id OR mentor_id = NEW.user_id);
    UPDATE "MATCH_REQUEST"
       SET status = 'declined', responded_at = now()
     WHERE status = 'pending' AND (mentee_id = NEW.user_id OR mentor_id = NEW.user_id);
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_user_status_cascade AFTER UPDATE OF account_status ON "USER"
FOR EACH ROW EXECUTE FUNCTION fn_user_status_cascade();

-- =====================================================================
-- 3. STORED PROCEDURES (called by the API)
-- =====================================================================
DROP FUNCTION IF EXISTS sp_respond_to_match(INT, INT, BOOLEAN);
DROP FUNCTION IF EXISTS sp_resolve_report(INT, INT, BOOLEAN, BOOLEAN);
DROP FUNCTION IF EXISTS fn_find_resources("Level", "Level", "ResourceCategory");

-- Mentee sends a request. Locks the mentor's profile row so two requests at the
-- same moment are handled one after the other (capacity and duplicates stay correct).
CREATE OR REPLACE FUNCTION sp_create_match_request(p_mentee INT, p_mentor INT)
RETURNS "MATCH_REQUEST" AS $$
DECLARE v_row "MATCH_REQUEST"; v_dup "MatchStatus";
BEGIN
  PERFORM 1 FROM "MENTOR_PROFILE" mp JOIN "USER" u ON u.user_id = mp.user_id
   WHERE mp.user_id = p_mentor AND mp.verification_status = 'approved' AND u.account_status = 'active'
   FOR UPDATE OF mp;
  IF NOT FOUND THEN RAISE EXCEPTION 'Approved mentor not found' USING ERRCODE = 'NC404'; END IF;

  IF fn_active_mentee_count(p_mentor) >= 3 THEN
    RAISE EXCEPTION 'This mentor is at full capacity' USING ERRCODE = 'NC409';
  END IF;

  SELECT status INTO v_dup FROM "MATCH_REQUEST"
   WHERE mentee_id = p_mentee AND mentor_id = p_mentor AND status IN ('pending', 'accepted') LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'You already have a % match with this mentor', v_dup USING ERRCODE = 'NC409';
  END IF;

  INSERT INTO "MATCH_REQUEST"(mentee_id, mentor_id, status) VALUES (p_mentee, p_mentor, 'pending')
  RETURNING * INTO v_row;
  RETURN v_row;
END; $$ LANGUAGE plpgsql;

-- Number of accepted mentees a mentor has right now (capacity rule: max 3).
CREATE OR REPLACE FUNCTION fn_active_mentee_count(p_mentor INT) RETURNS INT AS $$
  SELECT count(*)::int FROM "MATCH_REQUEST" WHERE mentor_id = p_mentor AND status = 'accepted';
$$ LANGUAGE sql STABLE;

-- Mentor accepts or declines a pending request.
CREATE OR REPLACE FUNCTION sp_respond_to_match(p_match INT, p_mentor INT, p_decision "MatchStatus")
RETURNS "MATCH_REQUEST" AS $$
DECLARE v_row "MATCH_REQUEST";
BEGIN
  IF p_decision NOT IN ('accepted', 'declined') THEN
    RAISE EXCEPTION 'Decision must be accepted or declined' USING ERRCODE = 'NC400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "MENTOR_PROFILE" WHERE user_id = p_mentor AND verification_status = 'approved') THEN
    RAISE EXCEPTION 'Your mentor profile has not been approved' USING ERRCODE = 'NC403';
  END IF;

  SELECT * INTO v_row FROM "MATCH_REQUEST" WHERE match_id = p_match AND mentor_id = p_mentor FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match request not found' USING ERRCODE = 'NC404'; END IF;
  IF v_row.status <> 'pending' THEN
    RAISE EXCEPTION 'This request has already been answered' USING ERRCODE = 'NC409';
  END IF;
  IF p_decision = 'accepted' AND fn_active_mentee_count(p_mentor) >= 3 THEN
    RAISE EXCEPTION 'You already have 3 active mentees. End a connection first.' USING ERRCODE = 'NC409';
  END IF;

  UPDATE "MATCH_REQUEST" SET status = p_decision      -- trg_match_status_timestamps stamps responded_at
   WHERE match_id = p_match RETURNING * INTO v_row;
  RETURN v_row;
END; $$ LANGUAGE plpgsql;

-- Either participant ends an accepted match; written to the audit log.
CREATE OR REPLACE FUNCTION sp_end_match(p_match INT, p_user INT)
RETURNS "MATCH_REQUEST" AS $$
DECLARE v_row "MATCH_REQUEST";
BEGIN
  SELECT * INTO v_row FROM "MATCH_REQUEST"
   WHERE match_id = p_match AND p_user IN (mentee_id, mentor_id) FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Connection not found' USING ERRCODE = 'NC404'; END IF;
  IF v_row.status <> 'accepted' THEN
    RAISE EXCEPTION 'This connection is not active or has already ended' USING ERRCODE = 'NC409';
  END IF;

  UPDATE "MATCH_REQUEST" SET status = 'ended', ended_at = now(), ended_by = p_user
   WHERE match_id = p_match RETURNING * INTO v_row;
  INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
  VALUES (p_user, 'connection_ended', 'MATCH_REQUEST', p_match);
  RETURN v_row;
END; $$ LANGUAGE plpgsql;

-- Admin/moderator approves or rejects a mentor application (BR5).
CREATE OR REPLACE FUNCTION sp_review_mentor(p_profile INT, p_reviewer INT,
                                            p_decision "VerificationStatus", p_reason TEXT)
RETURNS "MENTOR_PROFILE" AS $$
DECLARE v_row "MENTOR_PROFILE";
BEGIN
  SELECT * INTO v_row FROM "MENTOR_PROFILE" WHERE mentor_profile_id = p_profile FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Mentor profile not found' USING ERRCODE = 'NC404'; END IF;
  IF v_row.user_id = p_reviewer THEN
    RAISE EXCEPTION 'You cannot review your own application' USING ERRCODE = 'NC403';
  END IF;
  IF v_row.verification_status <> 'pending' THEN
    RAISE EXCEPTION 'This application has already been %', v_row.verification_status USING ERRCODE = 'NC409';
  END IF;
  IF p_decision = 'rejected' AND coalesce(btrim(p_reason), '') = '' THEN
    RAISE EXCEPTION 'A reason is required when rejecting an application' USING ERRCODE = 'NC400';
  END IF;

  UPDATE "MENTOR_PROFILE"
     SET verification_status = p_decision, reviewed_by = p_reviewer, reviewed_at = now(), review_reason = p_reason
   WHERE mentor_profile_id = p_profile RETURNING * INTO v_row;
  INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
  VALUES (p_reviewer, 'mentor_application_' || p_decision, 'MENTOR_PROFILE', p_profile);
  RETURN v_row;
END; $$ LANGUAGE plpgsql;

-- Moderator resolves or dismisses an open report (BR11).
CREATE OR REPLACE FUNCTION sp_review_report(p_report INT, p_moderator INT, p_decision "ReportStatus")
RETURNS "REPORT" AS $$
DECLARE v_row "REPORT";
BEGIN
  IF p_decision NOT IN ('resolved', 'dismissed') THEN
    RAISE EXCEPTION 'Decision must be resolved or dismissed' USING ERRCODE = 'NC400';
  END IF;
  SELECT * INTO v_row FROM "REPORT" WHERE report_id = p_report FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report not found' USING ERRCODE = 'NC404'; END IF;
  IF v_row.status NOT IN ('open', 'under_review') THEN
    RAISE EXCEPTION 'This report has already been reviewed' USING ERRCODE = 'NC409';
  END IF;

  UPDATE "REPORT" SET status = p_decision, assigned_moderator_id = p_moderator, resolved_at = now()
   WHERE report_id = p_report RETURNING * INTO v_row;
  INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
  VALUES (p_moderator, 'report_' || p_decision, 'REPORT', p_report);
  RETURN v_row;
END; $$ LANGUAGE plpgsql;

-- Moderator hides a reported message. Messages are never deleted (BR12).
CREATE OR REPLACE FUNCTION sp_hide_message(p_message INT, p_moderator INT)
RETURNS VOID AS $$
DECLARE v_hidden BOOLEAN;
BEGIN
  SELECT is_hidden INTO v_hidden FROM "MESSAGE" WHERE message_id = p_message FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Message not found' USING ERRCODE = 'NC404'; END IF;
  IF v_hidden THEN RAISE EXCEPTION 'Message is already hidden' USING ERRCODE = 'NC409'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "REPORT" WHERE message_id = p_message) THEN
    RAISE EXCEPTION 'Only reported messages can be hidden' USING ERRCODE = 'NC400';
  END IF;

  UPDATE "MESSAGE" SET is_hidden = true WHERE message_id = p_message;
  INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
  VALUES (p_moderator, 'message_hidden', 'MESSAGE', p_message);
END; $$ LANGUAGE plpgsql;

-- Moderator publishes or archives a resource submitted for review (BR13).
CREATE OR REPLACE FUNCTION sp_review_resource(p_resource INT, p_moderator INT, p_decision "ResourceStatus")
RETURNS "RESOURCE" AS $$
DECLARE v_row "RESOURCE";
BEGIN
  IF p_decision NOT IN ('published', 'archived') THEN
    RAISE EXCEPTION 'Decision must be published or archived' USING ERRCODE = 'NC400';
  END IF;
  SELECT * INTO v_row FROM "RESOURCE" WHERE resource_id = p_resource FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Resource not found' USING ERRCODE = 'NC404'; END IF;
  IF v_row.created_by = p_moderator THEN
    RAISE EXCEPTION 'You cannot review a resource you wrote' USING ERRCODE = 'NC403';
  END IF;
  IF p_decision = 'published' AND v_row.status <> 'in_review' THEN
    RAISE EXCEPTION 'Only resources in review can be published' USING ERRCODE = 'NC409';
  END IF;
  IF v_row.status = 'archived' THEN
    RAISE EXCEPTION 'Resource is already archived' USING ERRCODE = 'NC409';
  END IF;

  UPDATE "RESOURCE" SET status = p_decision, reviewed_by = p_moderator   -- trigger stamps published_at
   WHERE resource_id = p_resource RETURNING * INTO v_row;
  INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
  VALUES (p_moderator, 'resource_' || p_decision, 'RESOURCE', p_resource);
  RETURN v_row;
END; $$ LANGUAGE plpgsql;

-- Resource library search for one user: published only, optional filters, and whether it is saved.
CREATE OR REPLACE FUNCTION fn_find_resources(p_user INT, p_time TEXT, p_energy "Level",
                                             p_sensory "Level", p_category "ResourceCategory", p_q TEXT)
RETURNS TABLE (resource_id INT, title TEXT, body TEXT, time_band TEXT, energy_level "Level",
               sensory_intensity "Level", category "ResourceCategory", published_at TIMESTAMP(3),
               author_name TEXT, save_count BIGINT, is_saved BOOLEAN) AS $$
  SELECT r.resource_id, r.title, r.body, r.time_band, r.energy_level, r.sensory_intensity, r.category,
         r.published_at, u.display_name,
         (SELECT count(*) FROM "SAVED_RESOURCE" s WHERE s.resource_id = r.resource_id),
         EXISTS (SELECT 1 FROM "SAVED_RESOURCE" s WHERE s.resource_id = r.resource_id AND s.user_id = p_user)
    FROM "RESOURCE" r JOIN "USER" u ON u.user_id = r.created_by
   WHERE r.status = 'published'
     AND (p_time IS NULL OR r.time_band = p_time)
     AND (p_energy IS NULL OR r.energy_level = p_energy)
     AND (p_sensory IS NULL OR r.sensory_intensity = p_sensory)
     AND (p_category IS NULL OR r.category = p_category)
     AND (p_q IS NULL OR r.title ILIKE '%' || p_q || '%' OR r.body ILIKE '%' || p_q || '%')
   ORDER BY r.published_at DESC;
$$ LANGUAGE sql STABLE;

-- =====================================================================
-- 4. VIEWS
-- =====================================================================

-- Approved, active mentors with their current load (used by the mentor search screen).
CREATE OR REPLACE VIEW v_mentor_directory AS
SELECT mp.mentor_profile_id, mp.user_id, u.display_name, u.created_at, u.communication_prefs,
       mp.bio, mp.expertise_summary,
       fn_active_mentee_count(mp.user_id) AS active_mentees,
       fn_active_mentee_count(mp.user_id) >= 3 AS is_full
FROM "MENTOR_PROFILE" mp JOIN "USER" u ON u.user_id = mp.user_id
WHERE mp.verification_status = 'approved' AND u.account_status = 'active';

-- One row of headline numbers for the admin dashboard.
CREATE OR REPLACE VIEW v_platform_stats AS
SELECT
  (SELECT count(*) FROM "USER" WHERE role = 'mentee')                                 AS mentees,
  (SELECT count(*) FROM v_mentor_directory)                                          AS approved_mentors,
  (SELECT count(*) FROM "MENTOR_PROFILE" WHERE verification_status = 'pending')      AS pending_applications,
  (SELECT count(*) FROM "MATCH_REQUEST" WHERE status = 'accepted')                   AS active_matches,
  (SELECT count(*) FROM "MATCH_REQUEST" WHERE status = 'pending')                    AS pending_requests,
  (SELECT count(*) FROM "MESSAGE")                                                   AS messages,
  (SELECT count(*) FROM "REPORT" WHERE status IN ('open', 'under_review'))           AS open_reports,
  (SELECT count(*) FROM "RESOURCE" WHERE status = 'published')                       AS published_resources,
  (SELECT count(*) FROM "RESOURCE" WHERE status = 'in_review')                       AS resources_in_review,
  (SELECT count(*) FROM "SAVED_RESOURCE")                                            AS saves;

-- Resources waiting for a moderator.
CREATE OR REPLACE VIEW v_resource_review_queue AS
SELECT r.resource_id, r.title, r.body, r.time_band, r.energy_level, r.sensory_intensity, r.category,
       r.status, r.created_by, u.display_name AS author_name, u.role AS author_role
FROM "RESOURCE" r JOIN "USER" u ON u.user_id = r.created_by
WHERE r.status = 'in_review';
