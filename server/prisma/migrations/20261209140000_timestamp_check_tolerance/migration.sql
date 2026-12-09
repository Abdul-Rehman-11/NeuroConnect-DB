-- requested_at is set by the database clock, responded_at / ended_at are sometimes set by the
-- API server's clock. The two can differ by a few milliseconds, so allow a one-minute tolerance
-- instead of rejecting valid rows.
ALTER TABLE "MATCH_REQUEST" DROP CONSTRAINT chk_match_responded_time;
ALTER TABLE "MATCH_REQUEST" DROP CONSTRAINT chk_match_ended_time;
ALTER TABLE "MATCH_REQUEST"
  ADD CONSTRAINT chk_match_responded_time CHECK (responded_at IS NULL OR responded_at >= requested_at - interval '1 minute'),
  ADD CONSTRAINT chk_match_ended_time     CHECK (ended_at IS NULL OR ended_at >= requested_at - interval '1 minute');
ALTER TABLE "REPORT" DROP CONSTRAINT chk_report_resolved_time;
ALTER TABLE "REPORT"
  ADD CONSTRAINT chk_report_resolved_time CHECK (resolved_at IS NULL OR resolved_at >= created_at - interval '1 minute');
