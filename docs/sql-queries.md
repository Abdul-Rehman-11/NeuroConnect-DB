# NeuroConnect: screens, SQL queries and CRUD (CS 341)

The API talks to PostgreSQL in two ways:

- **Plain SQL** through `pg` (`server/src/lib/db.ts`). Used for the stored procedures, views and the resource library. These statements appear in the code exactly as shown below.
- **Prisma ORM** for simple single-table reads and writes (sign-up, profile, chat). For those screens the SQL below is what Prisma sends to the database, written out by hand.

Parameters are always passed as `$1, $2, ...` and never concatenated into the SQL text, which prevents SQL injection.

Database objects referred to below are defined in `database/schema.sql` (migrations `20261209120000_*` and `20261209130000_*`).

| Kind | Objects |
|---|---|
| Triggers | `trg_message_allowed`, `trg_match_request_check`, `trg_match_status_timestamps`, `trg_resource_publish`, `trg_audit_append_only`, `trg_saved_resource_check`, `trg_user_status_cascade` |
| Stored procedures | `sp_create_match_request`, `sp_respond_to_match`, `sp_end_match`, `sp_review_mentor`, `sp_review_report`, `sp_hide_message`, `sp_review_resource` |
| Functions | `fn_find_resources`, `fn_active_mentee_count` |
| Views | `v_mentor_directory`, `v_platform_stats`, `v_moderation_queue`, `v_approved_mentors`, `v_published_resources`, `v_resource_review_queue` |

Navigation: every screen has the top navigation bar (links depend on the role) and a footer link to the **Safety** page. After login, mentees land on *Find a mentor*, mentors on *Requests*, and moderators/admins on the *Dashboard*.

---

## 1. Home (Landing) — `/`
**Who:** visitors. **Purpose:** explain the service; links to Register, Log in and Safety.
**SQL:** none (static page). **CRUD:** none.

## 2. Safety and crisis help — `/safety`
**Who:** everyone, reachable from every screen (BR18). **SQL:** none. **CRUD:** none.

## 3. Register — `/register` → Verify email — `/verify-otp`
**Purpose:** create an account (mentee or mentor), then confirm the email with a 6-digit code.
```sql
-- Is the email free?
SELECT * FROM "USER" WHERE email = $1;
-- Create the account (password is a bcrypt hash)                      -- CREATE
INSERT INTO "USER"(email, password_hash, display_name, role) VALUES ($1, $2, $3, $4) RETURNING *;
-- Store a hashed one-time code                                         -- CREATE
INSERT INTO "OTP_TOKEN"(user_id, code_hash, purpose, expires_at) VALUES ($1, $2, 'verify_email', $3);
-- Code correct: mark the email verified                               -- UPDATE
UPDATE "USER" SET email_verified = true WHERE user_id = $1;
UPDATE "OTP_TOKEN" SET used = true WHERE otp_id = $1;
```
**CRUD:** Create, Read, Update. **Next:** Log in.

## 4. Log in — `/login`, Forgot / Reset password
```sql
SELECT user_id, password_hash, role, email_verified, account_status FROM "USER" WHERE email = $1;  -- READ
-- Reset password                                                                             -- UPDATE
UPDATE "USER" SET password_hash = $2 WHERE user_id = $1;
```
Suspended or deactivated accounts are refused (BR2). **Next:** the role's start page.

## 5. Find a mentor — `/search` (mentee)
**Purpose:** search approved mentors, see suggestions, send a request (UC6).
```sql
-- Search (view v_mentor_directory: approved + active mentors with current load)              -- READ
SELECT mentor_profile_id, user_id, display_name, communication_prefs, bio, expertise_summary,
       active_mentees, is_full
  FROM v_mentor_directory
 WHERE (bio ILIKE $1 OR expertise_summary ILIKE $1 OR display_name ILIKE $1)  -- only if q given
   AND NOT is_full                                                             -- only if "available"
 ORDER BY display_name ASC, mentor_profile_id ASC
 LIMIT $2 OFFSET $3;
SELECT count(*)::int AS total FROM v_mentor_directory WHERE ...;

-- Suggestions: under capacity, not already requested, least busy first                       -- READ
SELECT d.* FROM v_mentor_directory d
 WHERE NOT d.is_full
   AND d.user_id NOT IN (SELECT mentor_id FROM "MATCH_REQUEST"
                          WHERE mentee_id = $1 AND status IN ('pending', 'accepted'))
 ORDER BY d.active_mentees, d.mentor_profile_id;

-- Connect button                                                                              -- CREATE
SELECT * FROM sp_create_match_request($1 /*mentee*/, $2 /*mentor*/);
```
`sp_create_match_request` locks the mentor's profile row (`FOR UPDATE`), checks the mentor is approved, the 3-mentee capacity and duplicates, then inserts. The trigger `trg_match_request_check` blocks self-requests and unapproved mentors even if the procedure is bypassed.
**CRUD:** Read, Create. **Next:** My connections.

## 6. My connections — `/connections` (mentee)
```sql
SELECT m.*, u.user_id, u.display_name FROM "MATCH_REQUEST" m
  JOIN "USER" u ON u.user_id = m.mentor_id
 WHERE m.mentee_id = $1 ORDER BY m.requested_at DESC;                                         -- READ
-- Cancel a request that is still pending                                                      -- DELETE
DELETE FROM "MATCH_REQUEST" WHERE match_id = $1 AND mentee_id = $2 AND status = 'pending';
-- End an accepted connection (also writes the audit log)                                      -- UPDATE
SELECT * FROM sp_end_match($1 /*match*/, $2 /*user*/);
```
**Next:** Chat (for accepted connections).

## 7. Requests — `/inbox` (mentor)
```sql
SELECT m.*, u.display_name FROM "MATCH_REQUEST" m JOIN "USER" u ON u.user_id = m.mentee_id
 WHERE m.mentor_id = $1 ORDER BY m.requested_at DESC;                                         -- READ
SELECT * FROM sp_respond_to_match($1 /*match*/, $2 /*mentor*/, 'accepted');                    -- UPDATE
SELECT * FROM sp_end_match($1, $2);                                                            -- UPDATE
```
`sp_respond_to_match` refuses unapproved mentors, answered requests and a 4th active mentee. Trigger `trg_match_status_timestamps` fills in `responded_at` automatically.

## 8. Chat — `/chat/:matchId` (mentee and mentor)
```sql
SELECT * FROM "MATCH_REQUEST" WHERE match_id = $1;                                             -- READ
SELECT * FROM "MESSAGE" WHERE match_id = $1 AND is_hidden = false ORDER BY sent_at;             -- READ
INSERT INTO "MESSAGE"(match_id, sender_id, content) VALUES ($1, $2, $3) RETURNING *;           -- CREATE
-- Report a message                                                                            -- CREATE
INSERT INTO "REPORT"(message_id, reported_by, reason) VALUES ($1, $2, $3) RETURNING *;
```
Messages hidden by a moderator are left out of the chat. Trigger `trg_message_allowed` rejects messages outside an accepted match or from non-participants (BR9). A partial unique index stops the same user reporting the same message twice while a report is open.

## 9. Resources — `/resources` (all signed-in users)
**Library tab** (UC4): filters by time, energy, sensory load, type and text.
```sql
SELECT * FROM fn_find_resources($1 /*user*/, $2 /*time*/, $3::"Level", $4::"Level",
                                $5::"ResourceCategory", $6 /*search text*/);                   -- READ
INSERT INTO "SAVED_RESOURCE"(user_id, resource_id) VALUES ($1, $2)
  ON CONFLICT (user_id, resource_id) DO NOTHING;                                               -- CREATE
DELETE FROM "SAVED_RESOURCE" WHERE user_id = $1 AND resource_id = $2;                          -- DELETE
```
**My toolkit tab** (UC5):
```sql
SELECT r.resource_id, r.title, r.body, r.time_band, r.energy_level, r.sensory_intensity,
       r.category, s.saved_at
  FROM "SAVED_RESOURCE" s JOIN "RESOURCE" r ON r.resource_id = s.resource_id
 WHERE s.user_id = $1 AND r.status = 'published'
 ORDER BY s.saved_at DESC;                                                                      -- READ
```
Trigger `trg_saved_resource_check` allows only published resources to be saved; the composite primary key stops duplicates (BR15).

## 10. My resources — `/resources/mine` (mentor, moderator, admin)
**Purpose:** write a resource, save it as a draft or send it for review (UC14).
```sql
SELECT r.*, rv.display_name AS reviewer_name FROM "RESOURCE" r
  LEFT JOIN "USER" rv ON rv.user_id = r.reviewed_by
 WHERE r.created_by = $1 ORDER BY r.resource_id DESC;                                          -- READ
INSERT INTO "RESOURCE"(created_by, title, body, time_band, energy_level, sensory_intensity, category, status)
VALUES ($1, $2, $3, $4, $5, $6, $7, 'draft' /* or 'in_review' */) RETURNING *;                -- CREATE
UPDATE "RESOURCE" SET title = $3, body = $4, ..., status = $9
 WHERE resource_id = $1 AND created_by = $2 AND status = 'draft' RETURNING *;                  -- UPDATE
DELETE FROM "RESOURCE" WHERE resource_id = $1 AND created_by = $2 AND status = 'draft';        -- DELETE
```
`chk_resource_time_band` limits the time band to the three allowed values.

## 11. Dashboard — `/dashboard` (moderator, admin)
```sql
SELECT * FROM v_platform_stats;                                                                -- READ
```
Cards link to the three queues below.

## 12. Mentor applications — `/admin/mentors` (moderator, admin)
```sql
SELECT mp.*, u.display_name, u.email, rv.display_name AS reviewer
  FROM "MENTOR_PROFILE" mp JOIN "USER" u ON u.user_id = mp.user_id
  LEFT JOIN "USER" rv ON rv.user_id = mp.reviewed_by
 WHERE mp.verification_status = $1 ORDER BY mp.mentor_profile_id;                              -- READ
SELECT * FROM sp_review_mentor($1 /*profile*/, $2 /*reviewer*/, 'approved', NULL);             -- UPDATE
```
The procedure refuses self-review and double review, requires a reason to reject, and writes `AUDIT_LOG` (BR5, BR17).
The mentor's own **Apply / My application** screens (`/mentor/apply`, `/mentor/status`) use:
```sql
INSERT INTO "MENTOR_PROFILE"(user_id, bio, expertise_summary, verification_doc_key) VALUES (...);  -- CREATE
SELECT * FROM "MENTOR_PROFILE" WHERE user_id = $1;                                                 -- READ
```

## 13. Reports — `/moderation/reports` and `/moderation/reports/:id`
```sql
SELECT r.*, m.content, m.is_hidden, s.display_name AS sender, f.display_name AS reporter
  FROM "REPORT" r JOIN "MESSAGE" m ON m.message_id = r.message_id
  JOIN "USER" s ON s.user_id = m.sender_id JOIN "USER" f ON f.user_id = r.reported_by
 WHERE r.status = $1 ORDER BY r.created_at DESC LIMIT $2 OFFSET $3;                            -- READ
SELECT * FROM sp_review_report($1 /*report*/, $2 /*moderator*/, 'resolved');                   -- UPDATE
SELECT sp_hide_message($1 /*message*/, $2 /*moderator*/);                                      -- UPDATE
UPDATE "USER" SET account_status = 'suspended' WHERE user_id = $1;                             -- UPDATE
INSERT INTO "AUDIT_LOG"(actor_id, action, target_table, target_id) VALUES ($1, 'user_suspended', 'USER', $2);
```
Messages are never deleted, only hidden (BR12). Suspending a user fires `trg_user_status_cascade`, which ends their active connections and declines their pending requests.

## 14. Resource review — `/moderation/resources`
```sql
SELECT * FROM v_resource_review_queue ORDER BY resource_id;                                    -- READ
SELECT * FROM sp_review_resource($1 /*resource*/, $2 /*moderator*/, 'published');              -- UPDATE
```
Authors cannot publish their own resources (BR13); `trg_resource_publish` stamps `published_at`.

## 15. Audit log — `/admin/audit-log` (admin)
```sql
SELECT a.*, u.display_name, u.role FROM "AUDIT_LOG" a JOIN "USER" u ON u.user_id = a.actor_id
 ORDER BY a.occurred_at DESC LIMIT 100;                                                         -- READ
```
`trg_audit_append_only` rejects any UPDATE or DELETE on this table.

## 16. Profile and Communication settings — `/profile`, `/settings/communication`
```sql
SELECT user_id, email, display_name, mobile_number, role FROM "USER" WHERE user_id = $1;        -- READ
UPDATE "USER" SET display_name = $2, mobile_number = $3 WHERE user_id = $1;                     -- UPDATE
UPDATE "USER" SET communication_prefs = $2 WHERE user_id = $1;                                  -- UPDATE
UPDATE "USER" SET password_hash = $2 WHERE user_id = $1;                                        -- UPDATE
```

---

## CRUD summary

| Table | Create | Read | Update | Delete |
|---|---|---|---|---|
| USER | Register | Login, profile, every join | Verify, profile, password, suspend | — (deactivate instead) |
| MENTOR_PROFILE | Apply | Search, applications | `sp_review_mentor` | Cascade with user |
| MATCH_REQUEST | `sp_create_match_request` | Connections, inbox | `sp_respond_to_match`, `sp_end_match` | Cancel pending request |
| MESSAGE | Chat | Chat, reports | `sp_hide_message` | Never (evidence kept) |
| REPORT | Report a message | Report queue | `sp_review_report` | — |
| RESOURCE | My resources | Library, queues | Edit draft, `sp_review_resource` | Delete own draft |
| SAVED_RESOURCE | Save | My toolkit | — | Unsave |
| AUDIT_LOG | Procedures | Audit log | Blocked by trigger | Blocked by trigger |
