# Database files (CS 341)

| File | What it is |
|---|---|
| `schema.sql` | Complete DDL: types, tables, keys, CHECK constraints, indexes, triggers, stored procedures and views |
| `sample_data.sql` | Test data (10 users, mentors, matches, messages, reports, resources). Inserted through the real procedures and triggers |
| `test_rules.sql` | Demo script: each statement tries to break a business rule and the database refuses it |
| `../docs/sql-queries.md` | Every screen with its SQL queries and CRUD operations |

## Load it with psql
```
createdb neuroconnect
psql -d neuroconnect -f database/schema.sql
psql -d neuroconnect -f database/sample_data.sql
psql -d neuroconnect -f database/test_rules.sql
```

## Or through the app (no psql needed)
```
cd server
npx prisma migrate reset --force --skip-seed   # wipes the database and applies all migrations
npm run db:sample                              # loads sample_data.sql
npm run dev
```

All sample accounts use the password `Password123!`:

| Role | Email |
|---|---|
| Admin | admin@neuroconnect.pk |
| Moderator | moderator@neuroconnect.pk |
| Mentor (approved) | ayesha@example.com, bilal@example.com |
| Mentor (pending / rejected) | fatima@example.com / usman@example.com |
| Mentee | zainab@example.com, omar@example.com, hira@example.com, danish@example.com |

## Where each business rule is enforced
| Rule | Database object |
|---|---|
| BR1 unique email | `USER_email_key`, `chk_user_email_format` |
| BR4 one mentor profile per user | `MENTOR_PROFILE_user_id_key` |
| BR5 mentor approval by someone else | `sp_review_mentor` |
| BR7 request only approved mentors, not yourself | `trg_match_request_check`, `chk_match_not_self`, `sp_create_match_request` |
| BR8 response / end times | `trg_match_status_timestamps`, `chk_match_responded_time`, `chk_match_ended_time` |
| Capacity: max 3 active mentees | `fn_active_mentee_count`, `sp_create_match_request`, `sp_respond_to_match` |
| BR9 messages only in accepted matches | `trg_message_allowed` |
| BR11 report workflow | `sp_review_report`, partial unique index on open reports |
| BR12 messages hidden, never deleted | `sp_hide_message` |
| BR13 resource approved by a different person | `sp_review_resource`, `trg_resource_publish`, `chk_resource_published` |
| BR14 every resource has time / energy / sensory / category | NOT NULL, enums, `chk_resource_time_band` |
| BR15 save once, published only | composite PK, `trg_saved_resource_check` |
| BR17 append-only audit log | `trg_audit_append_only` + inserts inside every procedure |
| Suspension ends connections | `trg_user_status_cascade` |
