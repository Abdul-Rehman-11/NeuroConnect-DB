-- Demonstrates every trigger / procedure rule. Each statement below is EXPECTED to fail
-- (except where marked). Run on the sample data:  psql -d neuroconnect -f database/test_rules.sql
\set ON_ERROR_STOP off
\echo '1. Message in a pending match (trg_message_allowed)'
INSERT INTO "MESSAGE"(match_id, sender_id, content) VALUES (4, 10, 'hello?');
\echo '2. Message from someone outside the match'
INSERT INTO "MESSAGE"(match_id, sender_id, content) VALUES (1, 9, 'can I join?');
\echo '3. Request to a mentor whose profile is not approved (sp_create_match_request + trg_match_request_check)'
SELECT sp_create_match_request(9, 5);
\echo '4. Request to yourself (trg_match_request_check + CHECK chk_match_not_self)'
INSERT INTO "MATCH_REQUEST"(mentee_id, mentor_id) VALUES (3, 3);
\echo '5. Duplicate request (sp_create_match_request)'
SELECT sp_create_match_request(7, 3);
\echo '6. Answering an already answered request (sp_respond_to_match)'
SELECT sp_respond_to_match(1, 3, 'declined');
\echo '7. Mentor reviewing own application (sp_review_mentor)'
SELECT sp_review_mentor(3, 5, 'approved', NULL);
\echo '8. Author publishing own resource (sp_review_resource)'
SELECT sp_review_resource(7, 3, 'published');
\echo '9. Editing or deleting the audit log (trg_audit_append_only)'
UPDATE "AUDIT_LOG" SET action = 'nothing' WHERE audit_id = 1;
DELETE FROM "AUDIT_LOG" WHERE audit_id = 1;
\echo '10. Saving a resource that is not published (trg_saved_resource_check)'
INSERT INTO "SAVED_RESOURCE"(user_id, resource_id) VALUES (7, 8);
\echo '11. Saving the same resource twice (composite primary key)'
INSERT INTO "SAVED_RESOURCE"(user_id, resource_id) VALUES (7, 1);
\echo '12. Resource with an invalid time band (CHECK chk_resource_time_band)'
INSERT INTO "RESOURCE"(created_by, title, body, time_band, energy_level, sensory_intensity, category) VALUES (3, 'x', 'y', '2 hours', 'low', 'low', 'audio');
\echo '13. Hiding a message nobody reported (sp_hide_message)'
SELECT sp_hide_message(1, 2);

\echo '--- These should SUCCEED ---'
BEGIN;
\echo '14. Moderator resolves the open report and hides the message'
SELECT report_id, status FROM sp_review_report(1, 2, 'resolved');
SELECT sp_hide_message(5, 2);
\echo '15. Suspending a mentor ends their matches (trg_user_status_cascade)'
UPDATE "USER" SET account_status = 'suspended' WHERE user_id = 4;
SELECT match_id, status, ended_at IS NOT NULL AS ended FROM "MATCH_REQUEST" WHERE mentor_id = 4 ORDER BY match_id;
ROLLBACK;
