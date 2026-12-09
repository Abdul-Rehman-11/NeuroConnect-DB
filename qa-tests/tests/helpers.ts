import { expect, request as pwRequest, type APIRequestContext, type BrowserContext } from '@playwright/test';
import * as fs from 'fs';

// ---------------------------------------------------------------
// Shared helpers for the Sprint 2 specs (register-mobile and connections-end).
// Needs the backend (port 4000) and frontend (port 5173) running. The backend must be started with
//   AUTH_RATE_LIMIT_MAX=1000 npm run dev 2>&1 | tee /tmp/server.log
// because the specs read each OTP code from that log (SERVER_LOG overrides the path) and create
// many accounts, which the default sign-up limit (20 per 15 minutes) would block.
// ---------------------------------------------------------------

export const API = process.env.API_URL || 'http://localhost:4000/api';
export const BASE_URL = process.env.BASE_URL || 'http://localhost:5173';
const LOG = process.env.SERVER_LOG || '/tmp/server.log';
export const PASSWORD = 'Password123!';
const ADMIN_EMAIL = 'admin@neuroconnect.local'; // seeded by npm run db:seed

export const uniqueEmail = () => `qa-s10-${Date.now()}-${Math.floor(Math.random() * 100000)}@test.local`;

// A valid Pakistani mobile number (03 + 9 digits) that is different on every call.
export const uniqueMobile = () => `03${String(Math.floor(Math.random() * 1e9)).padStart(9, '0')}`;

// The same number written in the other format: 03XXXXXXXXX <-> +923XXXXXXXXX.
export const toInternational = (mobile: string) => `+92${mobile.slice(1)}`;

export function logSize(): number {
  if (!fs.existsSync(LOG)) {
    throw new Error(`${LOG} not found. Start the backend with: AUTH_RATE_LIMIT_MAX=1000 npm run dev 2>&1 | tee ${LOG}`);
  }
  return fs.statSync(LOG).size;
}

// Wait until a NEW "[DEV OTP]" line for this email appears in the server log, and return its code.
export async function waitForOtp(email: string, fromOffset: number): Promise<string> {
  const re = new RegExp(`\\[DEV OTP\\] To: ${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\| Purpose: (\\S+) \\| Code: (\\d+)`, 'g');
  for (let i = 0; i < 40; i++) {
    const text = fs.readFileSync(LOG, 'utf8').slice(fromOffset);
    let last: string | null = null;
    let m: RegExpExecArray | null;
    while ((m = re.exec(text)) !== null) last = m[2];
    if (last) return last;
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`No [DEV OTP] line for ${email} appeared in ${LOG} within 10 seconds`);
}

// A person created through the API. `api` stays logged in as them, so it can make their requests.
export type QaUser = { email: string; name: string; userId: number; api: APIRequestContext };

// Register and verify a new account. Verifying also logs the returned `api` in.
export async function createUser(opts: { name?: string; role?: 'mentee' | 'mentor' } = {}): Promise<QaUser> {
  const api = await pwRequest.newContext();
  const email = uniqueEmail();
  const name = opts.name ?? 'QA Test User';
  const offset = logSize();

  const register = await api.post(`${API}/auth/register`, {
    data: { email, password: PASSWORD, display_name: name, role: opts.role ?? 'mentee', age_confirmed: true },
  });
  expect(register.status(), 'register must return 201').toBe(201);

  const code = await waitForOtp(email, offset);
  const verify = await api.post(`${API}/auth/verify-otp`, { data: { email, code } });
  expect(verify.status(), 'verify with the real code must return 200').toBe(200);

  return { email, name, userId: (await verify.json()).user.user_id, api };
}

// A mentor who applied and was approved by the seeded admin, so they can receive and answer requests.
export async function createApprovedMentor(name: string): Promise<QaUser> {
  const mentor = await createUser({ name, role: 'mentor' });
  const apply = await mentor.api.post(`${API}/mentors/apply`, {
    data: { bio: 'A mentor created by the browser tests to try ending connections.', expertise_summary: 'Browser test mentoring' },
  });
  expect(apply.status(), 'mentor application must return 201').toBe(201);

  const admin = await pwRequest.newContext();
  const login = await admin.post(`${API}/auth/login`, { data: { email: ADMIN_EMAIL, password: PASSWORD } });
  expect(login.status(), 'admin login must work (run npm run db:seed first)').toBe(200);

  const pending = await (await admin.get(`${API}/admin/mentors?status=pending`)).json();
  const application = pending.applications.find((a: any) => a.user.email === mentor.email);
  expect(application, 'the new application must be in the pending list').toBeTruthy();

  const review = await admin.patch(`${API}/admin/mentors/${application.mentor_profile_id}/review`, { data: { decision: 'approved' } });
  expect(review.status(), 'approving must return 200').toBe(200);
  await admin.dispose();
  return mentor;
}

// Let the browser act as this person, by giving it their session cookie.
export async function signIn(context: BrowserContext, user: QaUser) {
  await context.addCookies((await user.api.storageState()).cookies);
}

export const disposeAll = (users: QaUser[]) => Promise.all(users.map((u) => u.api.dispose()));
