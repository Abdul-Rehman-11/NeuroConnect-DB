DROP INDEX IF EXISTS "REPORT_message_id_reported_by_key";

CREATE UNIQUE INDEX "REPORT_message_id_reported_by_active_key"
ON "REPORT"("message_id", "reported_by")
WHERE "status" IN ('open', 'under_review');
