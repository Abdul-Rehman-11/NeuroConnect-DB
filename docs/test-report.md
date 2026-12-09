# NeuroConnect: Sprint 2 regression test report (S10b)

Date: 2026-12-06. Tested commit: `2e8997861c9a720f0bcff59c81f31f0fc8ad6d78` (the merged `main` after the Sprint 2 code, the S11 deployment and the S22 README).

## Result

**No test failed and none was flaky.** In each of the three full runs, 69 of the 70 browser tests passed (two of them runs in a row). The 70th, TC-015, is skipped by default because it takes about 10 minutes; it passed in its own run, so **all 70 browser tests and all 32 server tests pass**.

| Run | Setup | Result | Time |
|---|---|---|---|
| Browser tests, run 1 | development servers, fresh database | 69 passed, 1 skipped, 0 failed, 0 flaky (of 70) | 49 s |
| Browser tests, run 2 (immediately after) | same database | 69 passed, 1 skipped, 0 failed, 0 flaky (of 70) | 49 s |
| Browser tests, production style | built app served from one address, real mail sending to a local mail catcher | 69 passed, 1 skipped, 0 failed, 0 flaky (of 70) | 53 s |
| Expired-code test (TC-015) | development servers, fresh database, `RUN_EXPIRY=1` | 1 passed, 0 skipped, 0 failed, 0 flaky (of 1) | 632 s |
| Server tests (Vitest) | local database | 32 passed, 0 failed (of 32) | - |

TC-015 (expired code) was run on its own with `RUN_EXPIRY=1`: PASS.

## How the tests were run

- Computer: Windows 11 with WSL2 (Ubuntu), Node 22.23.5, PostgreSQL 16, Playwright 1.65.2 with Chromium (desktop size), one test at a time.
- Every run started from a **fresh scratch database**: `prisma migrate reset` followed by `npm run db:seed`. The scratch database was deleted afterwards, and the normal development database was not touched.
- The server ran with `AUTH_RATE_LIMIT_MAX=1000` (the normal limit of 20 sign-ups per 15 minutes would block the suite) and its log written to a file, because the tests read each 6-digit code from that log.
- The production-style run used the built server and client from one address, with the emails sent through the real mail code to a small local mail catcher, behind a proxy that marks requests as HTTPS.

To repeat:

```
cd server
npx prisma migrate reset        # wipes the database it points at
npm run db:seed
AUTH_RATE_LIMIT_MAX=1000 npm run dev 2>&1 | tee /tmp/server.log
# in another terminal
cd client && npm run dev
# in a third terminal
cd qa-tests && npm ci && npx playwright install chromium   # once
npx playwright test
```

## What was not tested this way

- **The live site (Render).** A production server never prints the codes (it emails them), so the tests that read codes from a log cannot run there. The live site was checked by hand instead: the health address shows the database connected; registering with a real email sends a real code; the login survives a refresh; forgot password sends a real email; and a direct link such as `/search` loads after a refresh. A command-line check of the live site with the public demo account also confirmed login, a persistent session, search, connections and logout.
- **Phones and other browsers.** The suite uses one desktop Chromium. Phone width and keyboard use were checked by hand for each feature before its pull request.
- **Screen readers** were not tested.

## Server tests (Vitest)

| File | Tests | Result |
|---|---|---|
| communicationPrefs.test.ts | 8 | PASS |
| connectionCancel.test.ts | 9 | PASS |
| connectionEnd.test.ts | 5 | PASS |
| matchConcurrency.test.ts | 1 | PASS |
| moderation.routes.test.ts | 1 | PASS |
| profile.test.ts | 7 | PASS |
| report.routes.test.ts | 1 | PASS |

## Browser tests, one row per test

PASS = passed, SKIP = skipped, FAIL = failed, FLAKY = passed only after a retry, "-" = not part of that run.

| Test | File | Run 1 | Run 2 | Production style | Notes |
|---|---|---|---|---|---|
| a mentor at 3 of 3 refuses a new request | connections-end.spec.ts | PASS | PASS | PASS |  |
| the mentor ends one connection from the Requests page | connections-end.spec.ts | PASS | PASS | PASS |  |
| the freed slot lets the waiting mentee connect and the mentor accept again | connections-end.spec.ts | PASS | PASS | PASS |  |
| a mentee ends their own connection from My connections | connections-end.spec.ts | PASS | PASS | PASS |  |
| ending a connection that has already ended returns 409 | connections-end.spec.ts | PASS | PASS | PASS |  |
| a stranger gets 404 for someone else's connection | connections-end.spec.ts | PASS | PASS | PASS |  |
| TC-011: Verify email with the correct code | otp.spec.ts | PASS | PASS | PASS |  |
| TC-013: Wrong code more than 5 times locks the code | otp.spec.ts | PASS | PASS | PASS |  |
| TC-015: Expired code | otp.spec.ts | SKIP | SKIP | SKIP | skipped in the normal runs; run on its own with RUN_EXPIRY=1: PASS |
| TC-016: Reuse a code that already worked | otp.spec.ts | PASS | PASS | PASS |  |
| TC-026: Complete the password reset | otp.spec.ts | PASS | PASS | PASS |  |
| TC-027: Old sessions end after reset | otp.spec.ts | PASS | PASS | PASS |  |
| a valid 03 number registers and is saved in international form | register-mobile.spec.ts | PASS | PASS | PASS |  |
| a +92 number registers and is saved as typed | register-mobile.spec.ts | PASS | PASS | PASS |  |
| registering without a number still works | register-mobile.spec.ts | PASS | PASS | PASS |  |
| invalid numbers are refused in the browser and nothing is sent | register-mobile.spec.ts | PASS | PASS | PASS |  |
| a number that is already registered shows the server message | register-mobile.spec.ts | PASS | PASS | PASS |  |
| the same number written in the other format is also a duplicate | register-mobile.spec.ts | PASS | PASS | PASS |  |
| TC-001: Register with valid details and 18+ confirmed | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-002: Register without ticking 18+ | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-003: Register with an email that already exists | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-004: Register with empty or invalid fields | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-005: Password shorter than 8 characters | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-006: Password longer than 72 characters | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-007: Display name too short or too long | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-008: Register as a mentor | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-009: Register as a mentee (default) | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-012: Enter a wrong code | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-014: Resend code twice quickly | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-017: Unknown email on the OTP screen | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-018: Login with correct details (verified user) | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-019: Login with wrong password | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-020: Login before email is verified | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-022: Logout | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-024: Unverified login sends a new code | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-025: Request a reset link or code | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-028: Reset with a wrong or expired code | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-029: Forgot password with an unknown email | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-030: New password too short | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-031: Logged-out user opens a protected page | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-033: Open / when logged out | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-038: Open a page that does not exist | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-039: API "who am I" while logged out | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-032: Open / when logged in (mentee goes to Find a mentor) | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-034: Mentee opens mentor pages | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-037: Mentee opens admin pages | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-035: Mentor opens mentee pages | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-041: Search for mentors | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-042: Only approved mentors appear | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-043: Send a mentor request | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-044: Send the same request twice | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-046: See request status | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-069: Suggested list shows only valid mentors | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-070: Mentors you already requested are hidden | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-072: Order and labels | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-047: Mentor submits an application | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-048: Application without a supporting document | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-049: Mentor with a pending application tries again | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-050: Rejected mentor re-applies | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-052: See incoming requests | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-053: Accept a request | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-054: Decline a request | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-055: Accept a 4th mentee | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-056: Unapproved mentor uses the inbox | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-057: Double-click accept quickly | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-058: Respond to an already answered request | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-065: Audit log records decisions | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-066: Unknown API address | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-067: Very large input | test_script.spec.ts | PASS | PASS | PASS |  |
| TC-068: Refresh in the middle of a flow | test_script.spec.ts | PASS | PASS | PASS |  |
