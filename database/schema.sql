-- =====================================================================
-- NeuroConnect: complete PostgreSQL DDL script (CS 341 Database Systems)
-- Creates every type, table, constraint, index, trigger, stored procedure
-- and view. Generated from the Prisma migrations in server/prisma/migrations.
--
--   createdb neuroconnect
--   psql -d neuroconnect -f database/schema.sql
--   psql -d neuroconnect -f database/sample_data.sql
--
-- (The app itself applies the same objects with: npx prisma migrate deploy)
-- =====================================================================

-- Functions are created before the tables they read, so skip body checks while loading.
SET check_function_bodies = false;

--
--
-- PostgreSQL database dump
--

--
-- Name: AccountStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."AccountStatus" AS ENUM (
    'active',
    'suspended',
    'deactivated'
);

--
-- Name: Level; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."Level" AS ENUM (
    'low',
    'medium',
    'high'
);

--
-- Name: MatchStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."MatchStatus" AS ENUM (
    'pending',
    'accepted',
    'declined',
    'ended'
);

--
-- Name: OtpPurpose; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."OtpPurpose" AS ENUM (
    'verify_email',
    'reset_password'
);

--
-- Name: ReportStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ReportStatus" AS ENUM (
    'open',
    'under_review',
    'resolved',
    'dismissed'
);

--
-- Name: ResourceCategory; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ResourceCategory" AS ENUM (
    'breathing',
    'mindfulness',
    'movement',
    'audio',
    'routine',
    'awareness'
);

--
-- Name: ResourceStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."ResourceStatus" AS ENUM (
    'draft',
    'in_review',
    'published',
    'archived'
);

--
-- Name: Role; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."Role" AS ENUM (
    'mentee',
    'mentor',
    'moderator',
    'admin'
);

--
-- Name: VerificationStatus; Type: TYPE; Schema: public; Owner: -
--

CREATE TYPE public."VerificationStatus" AS ENUM (
    'pending',
    'approved',
    'rejected'
);

--
-- Name: fn_active_mentee_count(integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_active_mentee_count(p_mentor integer) RETURNS integer
    LANGUAGE sql STABLE
    AS $$
  SELECT count(*)::int FROM "MATCH_REQUEST" WHERE mentor_id = p_mentor AND status = 'accepted';
$$;

--
-- Name: fn_audit_append_only(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_audit_append_only() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF TG_OP = 'DELETE' AND current_setting('app.audit_maintenance', true) = 'on' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'AUDIT_LOG is append-only: % is not allowed', TG_OP USING ERRCODE = 'NC403';
END; $$;

--
-- Name: fn_block_mutation(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_block_mutation() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  RAISE EXCEPTION '% on % is not allowed (append-only / evidence kept)', TG_OP, TG_TABLE_NAME;
END; $$;

--
-- Name: fn_check_match_request(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_match_request() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.mentee_id = NEW.mentor_id THEN
    RAISE EXCEPTION 'A user cannot request themselves as mentor' USING ERRCODE = 'NC400';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "MENTOR_PROFILE"
                 WHERE user_id = NEW.mentor_id AND verification_status = 'approved') THEN
    RAISE EXCEPTION 'Mentor % does not have an approved profile', NEW.mentor_id USING ERRCODE = 'NC404';
  END IF;
  RETURN NEW;
END; $$;

--
-- Name: fn_check_message_allowed(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_message_allowed() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: fn_check_resource_publish(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_resource_publish() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.status = 'published' AND OLD.status IS DISTINCT FROM 'published' THEN
    IF NEW.reviewed_by IS NULL OR NEW.reviewed_by = NEW.created_by THEN
      RAISE EXCEPTION 'A resource must be approved by a reviewer other than its author' USING ERRCODE = 'NC403';
    END IF;
    NEW.published_at := COALESCE(NEW.published_at, now());
  END IF;
  RETURN NEW;
END; $$;

--
-- Name: fn_check_saved_resource(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_check_saved_resource() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM "RESOURCE" WHERE resource_id = NEW.resource_id AND status = 'published') THEN
    RAISE EXCEPTION 'Only published resources can be saved' USING ERRCODE = 'NC400';
  END IF;
  RETURN NEW;
END; $$;

--
-- Name: fn_find_resources(integer, text, public."Level", public."Level", public."ResourceCategory", text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_find_resources(p_user integer, p_time text, p_energy public."Level", p_sensory public."Level", p_category public."ResourceCategory", p_q text) RETURNS TABLE(resource_id integer, title text, body text, time_band text, energy_level public."Level", sensory_intensity public."Level", category public."ResourceCategory", published_at timestamp without time zone, author_name text, save_count bigint, is_saved boolean)
    LANGUAGE sql STABLE
    AS $$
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
$$;

--
-- Name: fn_match_status_timestamps(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_match_status_timestamps() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
  IF NEW.status IS DISTINCT FROM OLD.status THEN
    IF NEW.status IN ('accepted', 'declined') AND NEW.responded_at IS NULL THEN
      NEW.responded_at := now();
    ELSIF NEW.status = 'ended' AND NEW.ended_at IS NULL THEN
      NEW.ended_at := now();
    END IF;
  END IF;
  RETURN NEW;
END; $$;

--
-- Name: fn_user_status_cascade(); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.fn_user_status_cascade() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: MATCH_REQUEST; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MATCH_REQUEST" (
    match_id integer NOT NULL,
    mentee_id integer NOT NULL,
    mentor_id integer NOT NULL,
    status public."MatchStatus" DEFAULT 'pending'::public."MatchStatus" NOT NULL,
    requested_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    responded_at timestamp(3) without time zone,
    ended_at timestamp(3) without time zone,
    ended_by integer,
    CONSTRAINT chk_match_ended_time CHECK (((ended_at IS NULL) OR (ended_at >= (requested_at - '00:01:00'::interval)))),
    CONSTRAINT chk_match_not_self CHECK ((mentee_id <> mentor_id)),
    CONSTRAINT chk_match_responded_time CHECK (((responded_at IS NULL) OR (responded_at >= (requested_at - '00:01:00'::interval))))
);

--
-- Name: sp_create_match_request(integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_create_match_request(p_mentee integer, p_mentor integer) RETURNS public."MATCH_REQUEST"
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: sp_end_match(integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_end_match(p_match integer, p_user integer) RETURNS public."MATCH_REQUEST"
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: sp_hide_message(integer, integer); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_hide_message(p_message integer, p_moderator integer) RETURNS void
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: sp_respond_to_match(integer, integer, public."MatchStatus"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_respond_to_match(p_match integer, p_mentor integer, p_decision public."MatchStatus") RETURNS public."MATCH_REQUEST"
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: MENTOR_PROFILE; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MENTOR_PROFILE" (
    mentor_profile_id integer NOT NULL,
    user_id integer NOT NULL,
    bio text NOT NULL,
    expertise_summary text NOT NULL,
    verification_status public."VerificationStatus" DEFAULT 'pending'::public."VerificationStatus" NOT NULL,
    verification_doc_key text,
    reviewed_by integer,
    reviewed_at timestamp(3) without time zone,
    review_reason text
);

--
-- Name: sp_review_mentor(integer, integer, public."VerificationStatus", text); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_review_mentor(p_profile integer, p_reviewer integer, p_decision public."VerificationStatus", p_reason text) RETURNS public."MENTOR_PROFILE"
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: REPORT; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."REPORT" (
    report_id integer NOT NULL,
    message_id integer NOT NULL,
    reported_by integer NOT NULL,
    assigned_moderator_id integer,
    reason text NOT NULL,
    status public."ReportStatus" DEFAULT 'open'::public."ReportStatus" NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    resolved_at timestamp(3) without time zone,
    CONSTRAINT chk_report_reason_len CHECK ((length(btrim(reason)) >= 5)),
    CONSTRAINT chk_report_resolved_time CHECK (((resolved_at IS NULL) OR (resolved_at >= (created_at - '00:01:00'::interval))))
);

--
-- Name: sp_review_report(integer, integer, public."ReportStatus"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_review_report(p_report integer, p_moderator integer, p_decision public."ReportStatus") RETURNS public."REPORT"
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: RESOURCE; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."RESOURCE" (
    resource_id integer NOT NULL,
    created_by integer NOT NULL,
    reviewed_by integer,
    title text NOT NULL,
    body text NOT NULL,
    time_band text NOT NULL,
    energy_level public."Level" NOT NULL,
    sensory_intensity public."Level" NOT NULL,
    category public."ResourceCategory" NOT NULL,
    status public."ResourceStatus" DEFAULT 'draft'::public."ResourceStatus" NOT NULL,
    published_at timestamp(3) without time zone,
    CONSTRAINT chk_resource_published CHECK (((status <> 'published'::public."ResourceStatus") OR ((published_at IS NOT NULL) AND (reviewed_by IS NOT NULL)))),
    CONSTRAINT chk_resource_time_band CHECK ((time_band = ANY (ARRAY['under_5'::text, '5_to_15'::text, 'over_15'::text])))
);

--
-- Name: sp_review_resource(integer, integer, public."ResourceStatus"); Type: FUNCTION; Schema: public; Owner: -
--

CREATE FUNCTION public.sp_review_resource(p_resource integer, p_moderator integer, p_decision public."ResourceStatus") RETURNS public."RESOURCE"
    LANGUAGE plpgsql
    AS $$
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
END; $$;

--
-- Name: AUDIT_LOG; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."AUDIT_LOG" (
    audit_id integer NOT NULL,
    actor_id integer NOT NULL,
    action text NOT NULL,
    target_table text NOT NULL,
    target_id integer NOT NULL,
    occurred_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: AUDIT_LOG_audit_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."AUDIT_LOG_audit_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: AUDIT_LOG_audit_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."AUDIT_LOG_audit_id_seq" OWNED BY public."AUDIT_LOG".audit_id;

--
-- Name: MATCH_REQUEST_match_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MATCH_REQUEST_match_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MATCH_REQUEST_match_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MATCH_REQUEST_match_id_seq" OWNED BY public."MATCH_REQUEST".match_id;

--
-- Name: MENTOR_PROFILE_mentor_profile_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MENTOR_PROFILE_mentor_profile_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MENTOR_PROFILE_mentor_profile_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MENTOR_PROFILE_mentor_profile_id_seq" OWNED BY public."MENTOR_PROFILE".mentor_profile_id;

--
-- Name: MESSAGE; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."MESSAGE" (
    message_id integer NOT NULL,
    match_id integer NOT NULL,
    sender_id integer NOT NULL,
    content text NOT NULL,
    sent_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    is_hidden boolean DEFAULT false NOT NULL,
    CONSTRAINT chk_message_not_blank CHECK ((length(btrim(content)) > 0))
);

--
-- Name: MESSAGE_message_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."MESSAGE_message_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: MESSAGE_message_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."MESSAGE_message_id_seq" OWNED BY public."MESSAGE".message_id;

--
-- Name: OTP_TOKEN; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."OTP_TOKEN" (
    otp_id integer NOT NULL,
    user_id integer NOT NULL,
    code_hash text NOT NULL,
    purpose public."OtpPurpose" NOT NULL,
    expires_at timestamp(3) without time zone NOT NULL,
    used boolean DEFAULT false NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    attempts integer DEFAULT 0 NOT NULL
);

--
-- Name: OTP_TOKEN_otp_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."OTP_TOKEN_otp_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: OTP_TOKEN_otp_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."OTP_TOKEN_otp_id_seq" OWNED BY public."OTP_TOKEN".otp_id;

--
-- Name: REPORT_report_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."REPORT_report_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: REPORT_report_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."REPORT_report_id_seq" OWNED BY public."REPORT".report_id;

--
-- Name: RESOURCE_resource_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."RESOURCE_resource_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: RESOURCE_resource_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."RESOURCE_resource_id_seq" OWNED BY public."RESOURCE".resource_id;

--
-- Name: SAVED_RESOURCE; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."SAVED_RESOURCE" (
    user_id integer NOT NULL,
    resource_id integer NOT NULL,
    saved_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL
);

--
-- Name: USER; Type: TABLE; Schema: public; Owner: -
--

CREATE TABLE public."USER" (
    user_id integer NOT NULL,
    email text NOT NULL,
    password_hash text NOT NULL,
    display_name text NOT NULL,
    role public."Role" DEFAULT 'mentee'::public."Role" NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    account_status public."AccountStatus" DEFAULT 'active'::public."AccountStatus" NOT NULL,
    created_at timestamp(3) without time zone DEFAULT CURRENT_TIMESTAMP NOT NULL,
    mobile_number text,
    communication_prefs jsonb,
    CONSTRAINT chk_user_email_format CHECK ((email ~~ '%_@_%._%'::text))
);

--
-- Name: USER_user_id_seq; Type: SEQUENCE; Schema: public; Owner: -
--

CREATE SEQUENCE public."USER_user_id_seq"
    AS integer
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1;

--
-- Name: USER_user_id_seq; Type: SEQUENCE OWNED BY; Schema: public; Owner: -
--

ALTER SEQUENCE public."USER_user_id_seq" OWNED BY public."USER".user_id;

--
-- Name: v_approved_mentors; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_approved_mentors AS
 SELECT u.user_id,
    u.display_name,
    mp.bio,
    mp.expertise_summary,
    mp.reviewed_at
   FROM (public."MENTOR_PROFILE" mp
     JOIN public."USER" u ON ((u.user_id = mp.user_id)))
  WHERE ((mp.verification_status = 'approved'::public."VerificationStatus") AND (u.account_status = 'active'::public."AccountStatus"));

--
-- Name: v_mentor_directory; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_mentor_directory AS
 SELECT mp.mentor_profile_id,
    mp.user_id,
    u.display_name,
    u.created_at,
    u.communication_prefs,
    mp.bio,
    mp.expertise_summary,
    public.fn_active_mentee_count(mp.user_id) AS active_mentees,
    (public.fn_active_mentee_count(mp.user_id) >= 3) AS is_full
   FROM (public."MENTOR_PROFILE" mp
     JOIN public."USER" u ON ((u.user_id = mp.user_id)))
  WHERE ((mp.verification_status = 'approved'::public."VerificationStatus") AND (u.account_status = 'active'::public."AccountStatus"));

--
-- Name: v_moderation_queue; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_moderation_queue AS
 SELECT r.report_id,
    r.status,
    r.reason,
    r.created_at,
    r.assigned_moderator_id,
    m.message_id,
    m.content,
    m.is_hidden,
    s.display_name AS sender_name,
    f.display_name AS reporter_name
   FROM (((public."REPORT" r
     JOIN public."MESSAGE" m ON ((m.message_id = r.message_id)))
     JOIN public."USER" s ON ((s.user_id = m.sender_id)))
     JOIN public."USER" f ON ((f.user_id = r.reported_by)))
  WHERE (r.status = ANY (ARRAY['open'::public."ReportStatus", 'under_review'::public."ReportStatus"]));

--
-- Name: v_platform_stats; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_platform_stats AS
 SELECT ( SELECT count(*) AS count
           FROM public."USER"
          WHERE ("USER".role = 'mentee'::public."Role")) AS mentees,
    ( SELECT count(*) AS count
           FROM public.v_mentor_directory) AS approved_mentors,
    ( SELECT count(*) AS count
           FROM public."MENTOR_PROFILE"
          WHERE ("MENTOR_PROFILE".verification_status = 'pending'::public."VerificationStatus")) AS pending_applications,
    ( SELECT count(*) AS count
           FROM public."MATCH_REQUEST"
          WHERE ("MATCH_REQUEST".status = 'accepted'::public."MatchStatus")) AS active_matches,
    ( SELECT count(*) AS count
           FROM public."MATCH_REQUEST"
          WHERE ("MATCH_REQUEST".status = 'pending'::public."MatchStatus")) AS pending_requests,
    ( SELECT count(*) AS count
           FROM public."MESSAGE") AS messages,
    ( SELECT count(*) AS count
           FROM public."REPORT"
          WHERE ("REPORT".status = ANY (ARRAY['open'::public."ReportStatus", 'under_review'::public."ReportStatus"]))) AS open_reports,
    ( SELECT count(*) AS count
           FROM public."RESOURCE"
          WHERE ("RESOURCE".status = 'published'::public."ResourceStatus")) AS published_resources,
    ( SELECT count(*) AS count
           FROM public."RESOURCE"
          WHERE ("RESOURCE".status = 'in_review'::public."ResourceStatus")) AS resources_in_review,
    ( SELECT count(*) AS count
           FROM public."SAVED_RESOURCE") AS saves;

--
-- Name: v_published_resources; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_published_resources AS
 SELECT resource_id,
    title,
    body,
    time_band,
    energy_level,
    sensory_intensity,
    category,
    published_at
   FROM public."RESOURCE"
  WHERE (status = 'published'::public."ResourceStatus");

--
-- Name: v_resource_review_queue; Type: VIEW; Schema: public; Owner: -
--

CREATE VIEW public.v_resource_review_queue AS
 SELECT r.resource_id,
    r.title,
    r.body,
    r.time_band,
    r.energy_level,
    r.sensory_intensity,
    r.category,
    r.status,
    r.created_by,
    u.display_name AS author_name,
    u.role AS author_role
   FROM (public."RESOURCE" r
     JOIN public."USER" u ON ((u.user_id = r.created_by)))
  WHERE (r.status = 'in_review'::public."ResourceStatus");

--
-- Name: AUDIT_LOG audit_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AUDIT_LOG" ALTER COLUMN audit_id SET DEFAULT nextval('public."AUDIT_LOG_audit_id_seq"'::regclass);

--
-- Name: MATCH_REQUEST match_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MATCH_REQUEST" ALTER COLUMN match_id SET DEFAULT nextval('public."MATCH_REQUEST_match_id_seq"'::regclass);

--
-- Name: MENTOR_PROFILE mentor_profile_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MENTOR_PROFILE" ALTER COLUMN mentor_profile_id SET DEFAULT nextval('public."MENTOR_PROFILE_mentor_profile_id_seq"'::regclass);

--
-- Name: MESSAGE message_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MESSAGE" ALTER COLUMN message_id SET DEFAULT nextval('public."MESSAGE_message_id_seq"'::regclass);

--
-- Name: OTP_TOKEN otp_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OTP_TOKEN" ALTER COLUMN otp_id SET DEFAULT nextval('public."OTP_TOKEN_otp_id_seq"'::regclass);

--
-- Name: REPORT report_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."REPORT" ALTER COLUMN report_id SET DEFAULT nextval('public."REPORT_report_id_seq"'::regclass);

--
-- Name: RESOURCE resource_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RESOURCE" ALTER COLUMN resource_id SET DEFAULT nextval('public."RESOURCE_resource_id_seq"'::regclass);

--
-- Name: USER user_id; Type: DEFAULT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."USER" ALTER COLUMN user_id SET DEFAULT nextval('public."USER_user_id_seq"'::regclass);

--
-- Name: AUDIT_LOG AUDIT_LOG_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AUDIT_LOG"
    ADD CONSTRAINT "AUDIT_LOG_pkey" PRIMARY KEY (audit_id);

--
-- Name: MATCH_REQUEST MATCH_REQUEST_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MATCH_REQUEST"
    ADD CONSTRAINT "MATCH_REQUEST_pkey" PRIMARY KEY (match_id);

--
-- Name: MENTOR_PROFILE MENTOR_PROFILE_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MENTOR_PROFILE"
    ADD CONSTRAINT "MENTOR_PROFILE_pkey" PRIMARY KEY (mentor_profile_id);

--
-- Name: MESSAGE MESSAGE_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MESSAGE"
    ADD CONSTRAINT "MESSAGE_pkey" PRIMARY KEY (message_id);

--
-- Name: OTP_TOKEN OTP_TOKEN_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OTP_TOKEN"
    ADD CONSTRAINT "OTP_TOKEN_pkey" PRIMARY KEY (otp_id);

--
-- Name: REPORT REPORT_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."REPORT"
    ADD CONSTRAINT "REPORT_pkey" PRIMARY KEY (report_id);

--
-- Name: RESOURCE RESOURCE_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RESOURCE"
    ADD CONSTRAINT "RESOURCE_pkey" PRIMARY KEY (resource_id);

--
-- Name: SAVED_RESOURCE SAVED_RESOURCE_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SAVED_RESOURCE"
    ADD CONSTRAINT "SAVED_RESOURCE_pkey" PRIMARY KEY (user_id, resource_id);

--
-- Name: USER USER_pkey; Type: CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."USER"
    ADD CONSTRAINT "USER_pkey" PRIMARY KEY (user_id);

--
-- Name: MENTOR_PROFILE_user_id_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "MENTOR_PROFILE_user_id_key" ON public."MENTOR_PROFILE" USING btree (user_id);

--
-- Name: REPORT_message_id_reported_by_active_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "REPORT_message_id_reported_by_active_key" ON public."REPORT" USING btree (message_id, reported_by) WHERE (status = ANY (ARRAY['open'::public."ReportStatus", 'under_review'::public."ReportStatus"]));

--
-- Name: USER_email_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "USER_email_key" ON public."USER" USING btree (email);

--
-- Name: USER_mobile_number_key; Type: INDEX; Schema: public; Owner: -
--

CREATE UNIQUE INDEX "USER_mobile_number_key" ON public."USER" USING btree (mobile_number);

--
-- Name: idx_match_mentor_status; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_match_mentor_status ON public."MATCH_REQUEST" USING btree (mentor_id, status);

--
-- Name: idx_message_match_sent; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_message_match_sent ON public."MESSAGE" USING btree (match_id, sent_at);

--
-- Name: idx_resource_filters; Type: INDEX; Schema: public; Owner: -
--

CREATE INDEX idx_resource_filters ON public."RESOURCE" USING btree (status, category, energy_level, sensory_intensity);

--
-- Name: AUDIT_LOG trg_audit_append_only; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_audit_append_only BEFORE DELETE OR UPDATE ON public."AUDIT_LOG" FOR EACH ROW EXECUTE FUNCTION public.fn_audit_append_only();

--
-- Name: MATCH_REQUEST trg_match_request_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_match_request_check BEFORE INSERT ON public."MATCH_REQUEST" FOR EACH ROW EXECUTE FUNCTION public.fn_check_match_request();

--
-- Name: MATCH_REQUEST trg_match_status_timestamps; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_match_status_timestamps BEFORE UPDATE ON public."MATCH_REQUEST" FOR EACH ROW EXECUTE FUNCTION public.fn_match_status_timestamps();

--
-- Name: MESSAGE trg_message_allowed; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_message_allowed BEFORE INSERT ON public."MESSAGE" FOR EACH ROW EXECUTE FUNCTION public.fn_check_message_allowed();

--
-- Name: RESOURCE trg_resource_publish; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_resource_publish BEFORE UPDATE ON public."RESOURCE" FOR EACH ROW EXECUTE FUNCTION public.fn_check_resource_publish();

--
-- Name: SAVED_RESOURCE trg_saved_resource_check; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_saved_resource_check BEFORE INSERT ON public."SAVED_RESOURCE" FOR EACH ROW EXECUTE FUNCTION public.fn_check_saved_resource();

--
-- Name: USER trg_user_status_cascade; Type: TRIGGER; Schema: public; Owner: -
--

CREATE TRIGGER trg_user_status_cascade AFTER UPDATE OF account_status ON public."USER" FOR EACH ROW EXECUTE FUNCTION public.fn_user_status_cascade();

--
-- Name: AUDIT_LOG AUDIT_LOG_actor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."AUDIT_LOG"
    ADD CONSTRAINT "AUDIT_LOG_actor_id_fkey" FOREIGN KEY (actor_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: MATCH_REQUEST MATCH_REQUEST_ended_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MATCH_REQUEST"
    ADD CONSTRAINT "MATCH_REQUEST_ended_by_fkey" FOREIGN KEY (ended_by) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: MATCH_REQUEST MATCH_REQUEST_mentee_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MATCH_REQUEST"
    ADD CONSTRAINT "MATCH_REQUEST_mentee_id_fkey" FOREIGN KEY (mentee_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: MATCH_REQUEST MATCH_REQUEST_mentor_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MATCH_REQUEST"
    ADD CONSTRAINT "MATCH_REQUEST_mentor_id_fkey" FOREIGN KEY (mentor_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: MENTOR_PROFILE MENTOR_PROFILE_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MENTOR_PROFILE"
    ADD CONSTRAINT "MENTOR_PROFILE_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: MENTOR_PROFILE MENTOR_PROFILE_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MENTOR_PROFILE"
    ADD CONSTRAINT "MENTOR_PROFILE_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: MESSAGE MESSAGE_match_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MESSAGE"
    ADD CONSTRAINT "MESSAGE_match_id_fkey" FOREIGN KEY (match_id) REFERENCES public."MATCH_REQUEST"(match_id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: MESSAGE MESSAGE_sender_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."MESSAGE"
    ADD CONSTRAINT "MESSAGE_sender_id_fkey" FOREIGN KEY (sender_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: OTP_TOKEN OTP_TOKEN_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."OTP_TOKEN"
    ADD CONSTRAINT "OTP_TOKEN_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: REPORT REPORT_assigned_moderator_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."REPORT"
    ADD CONSTRAINT "REPORT_assigned_moderator_id_fkey" FOREIGN KEY (assigned_moderator_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: REPORT REPORT_message_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."REPORT"
    ADD CONSTRAINT "REPORT_message_id_fkey" FOREIGN KEY (message_id) REFERENCES public."MESSAGE"(message_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: REPORT REPORT_reported_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."REPORT"
    ADD CONSTRAINT "REPORT_reported_by_fkey" FOREIGN KEY (reported_by) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: RESOURCE RESOURCE_created_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RESOURCE"
    ADD CONSTRAINT "RESOURCE_created_by_fkey" FOREIGN KEY (created_by) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE RESTRICT;

--
-- Name: RESOURCE RESOURCE_reviewed_by_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."RESOURCE"
    ADD CONSTRAINT "RESOURCE_reviewed_by_fkey" FOREIGN KEY (reviewed_by) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE SET NULL;

--
-- Name: SAVED_RESOURCE SAVED_RESOURCE_resource_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SAVED_RESOURCE"
    ADD CONSTRAINT "SAVED_RESOURCE_resource_id_fkey" FOREIGN KEY (resource_id) REFERENCES public."RESOURCE"(resource_id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- Name: SAVED_RESOURCE SAVED_RESOURCE_user_id_fkey; Type: FK CONSTRAINT; Schema: public; Owner: -
--

ALTER TABLE ONLY public."SAVED_RESOURCE"
    ADD CONSTRAINT "SAVED_RESOURCE_user_id_fkey" FOREIGN KEY (user_id) REFERENCES public."USER"(user_id) ON UPDATE CASCADE ON DELETE CASCADE;

--
-- PostgreSQL database dump complete
--

