-- Database-layer logic for CS 341: triggers, stored procedures/functions, views.

-- ========== TRIGGERS ==========

-- BR9: messages only inside an accepted match, sent by its mentee or mentor.
CREATE OR REPLACE FUNCTION fn_check_message_allowed() RETURNS trigger AS $$
DECLARE m RECORD;
BEGIN
  SELECT status, mentee_id, mentor_id INTO m FROM "MATCH_REQUEST" WHERE match_id = NEW.match_id;
  IF m.status IS DISTINCT FROM 'accepted' THEN
    RAISE EXCEPTION 'Messages can only be sent in an accepted match (match %)', NEW.match_id;
  END IF;
  IF NEW.sender_id NOT IN (m.mentee_id, m.mentor_id) THEN
    RAISE EXCEPTION 'User % is not a participant of match %', NEW.sender_id, NEW.match_id;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_message_allowed BEFORE INSERT ON "MESSAGE"
FOR EACH ROW EXECUTE FUNCTION fn_check_message_allowed();

-- BR7: a match request goes only to an approved mentor, never to oneself.
CREATE OR REPLACE FUNCTION fn_check_match_request() RETURNS trigger AS $$
BEGIN
  IF NEW.mentee_id = NEW.mentor_id THEN
    RAISE EXCEPTION 'A user cannot request themselves as mentor';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "MENTOR_PROFILE"
                 WHERE user_id = NEW.mentor_id AND verification_status = 'approved') THEN
    RAISE EXCEPTION 'Mentor % does not have an approved profile', NEW.mentor_id;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_match_request_check BEFORE INSERT ON "MATCH_REQUEST"
FOR EACH ROW EXECUTE FUNCTION fn_check_match_request();

-- BR8: stamp responded_at / ended_at automatically on status change.
CREATE OR REPLACE FUNCTION fn_match_status_timestamps() RETURNS trigger AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('accepted', 'declined') AND NEW.responded_at IS NULL THEN
      NEW.responded_at := now();
    ELSIF NEW.status = 'ended' AND NEW.ended_at IS NULL THEN
      NEW.ended_at := now();
    END IF;
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_match_status_timestamps BEFORE UPDATE ON "MATCH_REQUEST"
FOR EACH ROW EXECUTE FUNCTION fn_match_status_timestamps();

-- BR13: a resource must be published by a moderator other than its author.
CREATE OR REPLACE FUNCTION fn_check_resource_publish() RETURNS trigger AS $$
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    IF NEW.reviewed_by IS NULL OR NEW.reviewed_by = NEW.created_by THEN
      RAISE EXCEPTION 'A resource must be approved by a reviewer other than its author';
    END IF;
    NEW.published_at := COALESCE(NEW.published_at, now());
  END IF;
  RETURN NEW;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_resource_publish BEFORE UPDATE ON "RESOURCE"
FOR EACH ROW EXECUTE FUNCTION fn_check_resource_publish();

-- BR12 / BR17: messages are never deleted; the audit log is append-only.
CREATE OR REPLACE FUNCTION fn_block_mutation() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed (append-only / evidence kept)', TG_OP, TG_TABLE_NAME;
END; $$ LANGUAGE plpgsql;

CREATE TRIGGER trg_audit_append_only BEFORE UPDATE OR DELETE ON "AUDIT_LOG"
FOR EACH ROW EXECUTE FUNCTION fn_block_mutation();

-- ========== STORED FUNCTIONS (procedures) ==========

-- Mentor accepts or declines a pending request atomically.
CREATE OR REPLACE FUNCTION sp_respond_to_match(p_match_id INT, p_mentor_id INT, p_accept BOOLEAN)
RETURNS VOID AS $$
DECLARE v_status "MatchStatus";
BEGIN
  SELECT status INTO v_status FROM "MATCH_REQUEST"
   WHERE match_id = p_match_id AND mentor_id = p_mentor_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Match % not found for mentor %', p_match_id, p_mentor_id; END IF;
  IF v_status <> 'pending' THEN RAISE EXCEPTION 'Match % is not pending', p_match_id; END IF;
  UPDATE "MATCH_REQUEST"
     SET status = CASE WHEN p_accept THEN 'accepted'::"MatchStatus" ELSE 'declined'::"MatchStatus" END
   WHERE match_id = p_match_id;
END; $$ LANGUAGE plpgsql;

-- Moderator resolves/dismisses a report; optionally hides the message; writes the audit entry.
CREATE OR REPLACE FUNCTION sp_resolve_report(p_report_id INT, p_moderator_id INT,
                                             p_dismiss BOOLEAN, p_hide_message BOOLEAN)
RETURNS VOID AS $$
DECLARE v_msg INT;
BEGIN
  UPDATE "REPORT"
     SET status = CASE WHEN p_dismiss THEN 'dismissed'::"ReportStatus" ELSE 'resolved'::"ReportStatus" END,
         assigned_moderator_id = p_moderator_id, resolved_at = now()
   WHERE report_id = p_report_id AND status IN ('open', 'under_review')
   RETURNING message_id INTO v_msg;
  IF NOT FOUND THEN RAISE EXCEPTION 'Report % is not open', p_report_id; END IF;
  IF p_hide_message AND NOT p_dismiss THEN
    UPDATE "MESSAGE" SET is_hidden = true WHERE message_id = v_msg;
    INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
    VALUES (p_moderator_id, 'message_hidden', 'MESSAGE', v_msg);
  END IF;
  INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id)
  VALUES (p_moderator_id, CASE WHEN p_dismiss THEN 'report_dismissed' ELSE 'report_resolved' END,
          'REPORT', p_report_id);
END; $$ LANGUAGE plpgsql;

-- Resources a user can filter for the day (time/energy/sensory/category).
CREATE OR REPLACE FUNCTION fn_find_resources(p_energy "Level", p_sensory "Level", p_category "ResourceCategory")
RETURNS SETOF "RESOURCE" AS $$
  SELECT * FROM "RESOURCE"
   WHERE status = 'published'
     AND (p_energy IS NULL OR energy_level = p_energy)
     AND (p_sensory IS NULL OR sensory_intensity = p_sensory)
     AND (p_category IS NULL OR category = p_category);
$$ LANGUAGE sql STABLE;

-- ========== VIEWS ==========

CREATE OR REPLACE VIEW v_moderation_queue AS
SELECT r.report_id, r.status, r.reason, r.created_at, r.assigned_moderator_id,
       m.message_id, m.content, m.is_hidden,
       s.display_name AS sender_name, f.display_name AS reporter_name
FROM "REPORT" r
JOIN "MESSAGE" m ON m.message_id = r.message_id
JOIN "USER" s ON s.user_id = m.sender_id
JOIN "USER" f ON f.user_id = r.reported_by
WHERE r.status IN ('open', 'under_review');

CREATE OR REPLACE VIEW v_approved_mentors AS
SELECT u.user_id, u.display_name, mp.bio, mp.expertise_summary, mp.reviewed_at
FROM "MENTOR_PROFILE" mp JOIN "USER" u ON u.user_id = mp.user_id
WHERE mp.verification_status = 'approved' AND u.account_status = 'active';

CREATE OR REPLACE VIEW v_published_resources AS
SELECT resource_id, title, body, time_band, energy_level, sensory_intensity, category, published_at
FROM "RESOURCE" WHERE status = 'published';
