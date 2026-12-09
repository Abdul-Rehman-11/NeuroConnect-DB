# SRS Traceability Matrix

Maps each implemented requirement to its screen, API endpoint(s), and how it's verified.
No formal SRS requirement IDs were issued, so requirements are named by the user story
they implement. Updated for Sprint 2 — Sprint 1 rows are kept below with endpoints
renumbered where routes moved (e.g. cancel/end connection joined the same group).

## Sprint 1 (carried over)

| # | Requirement | Screen | Endpoint(s) | Test case |
|---|---|---|---|---|
| 1 | A user can register with name, email, password, role, and 18+ confirmation | `Register.tsx` | `POST /api/auth/register` | Playwright: TC-001 to TC-009 |
| 2 | A user verifies their email with a one-time code before they can log in | `VerifyOtp.tsx` | `POST /api/auth/verify-otp`, `POST /api/auth/resend-otp` | Playwright: TC-012, TC-014, TC-017 |
| 3 | A user logs in, and an unverified account is blocked with a clear reason | `Login.tsx` | `POST /api/auth/login` | Playwright: TC-018, TC-019, TC-020, TC-024 |
| 4 | A user can reset a forgotten password via emailed OTP; reset invalidates other sessions | `ForgotPassword.tsx`, `ResetPassword.tsx` | `POST /api/auth/forgot-password`, `POST /api/auth/reset-password` | Playwright: TC-025, TC-028, TC-029, TC-030 |
| 5 | A logged-in user can view their session and log out | *(all protected pages via `ProtectedRoute.tsx`)* | `GET /api/auth/me`, `POST /api/auth/logout` | Playwright: TC-022, TC-031, TC-033, TC-038, TC-039 |
| 6 | A mentee can search/browse approved mentors | `Search.tsx` | `GET /api/mentors` | Playwright: TC-041, TC-042 |
| 7 | A mentee sees ranked mentor suggestions, least-loaded first, excluding mentors they're already matched with | `Search.tsx` | `GET /api/mentors/suggested` | Automated: `matchConcurrency.test.ts` (underlying data). Playwright: TC-069, TC-070, TC-072 |
| 8 | A mentee can send a connection request to a mentor who isn't at capacity (max 3 active mentees) | `Search.tsx` | `POST /api/mentors/connect` | Playwright: TC-043, TC-044 |
| 9 | A mentee can view the status of requests they've sent | `Connections.tsx` | `GET /api/mentors/connections` (`sent`) | Playwright: TC-046 |
| 10 | A mentor can view requests they've received and accept or decline them; a second response fails safely, not with a crash | `MentorInbox.tsx` | `GET /api/mentors/connections` (`received`), `PATCH /api/mentors/connections/:matchId/respond` | Automated: `matchConcurrency.test.ts`. Playwright: TC-052 to TC-058 |
| 11 | A prospective mentor applies with a bio, expertise summary, and (optionally) a verification document | `MentorApply.tsx` | `POST /api/mentors/apply`, `POST /api/mentors/verification-doc` | Playwright: TC-047 to TC-050 |
| 12 | A mentor's verification document key can't be spoofed to point at another user's folder | *(enforced server-side, no dedicated screen)* | `POST /api/mentors/apply` (key must start with `verification/<userId>/`) | Manual: apply with a key under a different user's folder, confirm `400 Invalid document key` |
| 13 | An admin reviews pending mentor applications and approves/rejects with a reason | `AdminMentors.tsx` | `GET /api/admin/mentors`, `PATCH /api/admin/mentors/:profileId/review` | Playwright: Admin pages section |
| 14 | Every admin decision is recorded in an audit log | `AuditLog.tsx` | `GET /api/admin/audit-logs` | Manual: after an admin review action, confirm a matching entry appears in the audit log |

## Sprint 2 (new)

| # | Requirement | Screen | Endpoint(s) | Test case |
|---|---|---|---|---|
| 15 | A user can register with a mobile number (optional, unique, normalized to +92 format) | `Register.tsx` | `POST /api/auth/register` (`mobile_number` field) | Playwright: `qa-tests/tests/register-mobile.spec.ts` ||
| 16 | A mentee can narrow mentor search by availability, expertise keyword, and sort order | `Search.tsx` | `GET /api/mentors?available=&expertise=&sort=` | **No automated test yet.** Manual: filter by `available=true` with a full mentor, confirm they're excluded; `sort=banana` returns `400` |
| 17 | Either party in an accepted connection can message the other, paginated, only while the connection is active or ended | `Chat.tsx` | `POST /matches/:matchId/messages`, `GET /matches/:matchId/messages` | **No automated test yet** — no Vitest file and no Playwright spec cover messaging. This is a real gap worth raising with Areej (S3) and Sufyan (S5) |
| 18 | A user can report a message from a chat they're actually part of; duplicates and self-reports are blocked | `Chat.tsx` (report form) | `POST /api/messages/:messageId/report` | Automated: `report.routes.test.ts` ("S15: Message reporting") |
| 19 | A moderator/admin can see a queue of reports, view one in detail, and resolve, dismiss, hide the message, or suspend the sender | `ModReports.tsx`, `ModReportDetail.tsx` | `GET /api/moderation/reports`, `GET /api/moderation/reports/:id`, `PATCH /api/moderation/reports/:id`, `POST /api/moderation/messages/:id/hide`, `POST /api/moderation/users/:id/suspend` | Automated: `moderation.routes.test.ts` ("S2: Moderation API"). Manual: log in as `moderator@neuroconnect.local`, open the seeded report, hide the message, suspend the sender, resolve and dismiss |
| 20 | Either party can end an accepted connection; this frees the mentor's capacity slot immediately | `Connections.tsx`, `MentorInbox.tsx` | `PATCH /api/mentors/connections/:matchId/end` | Automated: `connectionEnd.test.ts` ("S9: end connection API") |
| 21 | A mentee can cancel their own pending connection request | `Connections.tsx` | `DELETE /api/mentors/connections/:matchId` | Automated: `connectionCancel.test.ts` ("S17: cancel a pending request API") |
| 22 | A user can view and edit their own profile (mentors can also edit bio/expertise), and change their password (logs out other sessions) | `Profile.tsx` | `GET /api/profile`, `PATCH /api/profile`, `POST /api/profile/change-password` | Automated: `profile.test.ts` ("S16: profile and change-password API") |
| 23 | A user sets communication preferences (contact method, reply time, note); mentors' preferences show on their search card | `CommPrefs.tsx` | `GET /api/me/communication`, `PUT /api/me/communication` | Automated: `communicationPrefs.test.ts` ("S18: communication preferences") |

## Coverage notes
- Automated test coverage is good for most Sprint 2 server logic (moderation, comm prefs, profile, cancel, end connection, message reporting all have Vitest tests) and for the whole of Sprint 1's user-facing flows (52 Playwright tests in `qa-tests/tests/test_script.spec.ts`, plus `qa-tests/tests/otp.spec.ts` for OTP-specific cases).
- Three real gaps, worth flagging to the team rather than hiding: **mobile number validation**, **search filters**, and **messaging itself** have no automated test at all yet — Sawera's S10 (Playwright tests for new features) covers this on paper but hasn't landed for these three.
- Demo data for the Sprint 2 features comes from the S21 seed (`npm run db:seed`): the `moderator@neuroconnect.local` account, an accepted match between `mentee@neuroconnect.local` and `mentor.approved@neuroconnect.local` with 6 messages, and one open report filed by the mentee.
