import { test, expect, request as pwRequest } from '@playwright/test';
import { API, BASE_URL, PASSWORD, logSize, toInternational, uniqueEmail, uniqueMobile, waitForOtp } from './helpers';

// ---------------------------------------------------------------
// S1: mobile number on the registration form.
// Needs the backend started with: AUTH_RATE_LIMIT_MAX=1000 npm run dev 2>&1 | tee /tmp/server.log
// ---------------------------------------------------------------

test.use({ baseURL: BASE_URL });
test.describe.configure({ mode: 'serial' });

const INVALID_MESSAGE = 'Enter a valid number (03XXXXXXXXX or +923XXXXXXXXX).';

// Labels end with a hidden "*", so match the start of the label.
const field = (page: any, label: string) => page.getByLabel(new RegExp('^' + label));

async function fillRegister(page: any, o: { email: string; mobile?: string }) {
  await field(page, 'Display name').fill('QA Mobile User');
  if (o.mobile !== undefined) await field(page, 'Mobile number').fill(o.mobile);
  await field(page, 'Email').fill(o.email);
  await field(page, 'Password').fill(PASSWORD);
  await field(page, 'Confirm password').fill(PASSWORD);
  await page.getByLabel(/I confirm that I am 18/i).check();
}
const submit = (page: any) => page.getByRole('button', { name: /create account/i }).click();

// Register another account through the API so its number is already taken.
async function takeNumber(mobile: string) {
  const api = await pwRequest.newContext();
  const res = await api.post(`${API}/auth/register`, {
    data: { email: uniqueEmail(), password: PASSWORD, display_name: 'QA Number Owner', role: 'mentee', age_confirmed: true, mobile_number: mobile },
  });
  expect(res.status(), 'the first registration with this number must return 201').toBe(201);
  await api.dispose();
}

// Register through the form, read the code from the server log, verify, and return the saved user.
async function registerThroughForm(page: any, mobile: string) {
  const email = uniqueEmail();
  const offset = logSize();
  await fillRegister(page, { email, mobile });
  await submit(page);
  await expect(page).toHaveURL(/verify-otp/);

  const code = await waitForOtp(email, offset);
  const api = await pwRequest.newContext();
  const verify = await api.post(`${API}/auth/verify-otp`, { data: { email, code } });
  expect(verify.status(), 'verify with the real code must return 200').toBe(200);
  const user = (await verify.json()).user;
  await api.dispose();
  return user;
}

test.describe('Register with a mobile number', () => {
  test.beforeEach(async ({ page }) => { await page.goto('/register'); });

  test('a valid 03 number registers and is saved in international form', async ({ page }) => {
    const mobile = uniqueMobile();
    const user = await registerThroughForm(page, mobile);
    expect(user.mobile_number).toBe(toInternational(mobile));
  });

  test('a +92 number registers and is saved as typed', async ({ page }) => {
    const mobile = toInternational(uniqueMobile());
    const user = await registerThroughForm(page, mobile);
    expect(user.mobile_number).toBe(mobile);
  });

  test('registering without a number still works', async ({ page }) => {
    await fillRegister(page, { email: uniqueEmail() });
    await submit(page);
    await expect(page).toHaveURL(/verify-otp/);
  });

  test('invalid numbers are refused in the browser and nothing is sent', async ({ page }) => {
    let registerRequests = 0;
    page.on('request', (r: any) => { if (r.url().includes('/auth/register')) registerRequests++; });

    await fillRegister(page, { email: uniqueEmail(), mobile: '12345' });
    for (const bad of ['12345', '0300123456', '03001234567890', '+921234567890', 'abc']) {
      await field(page, 'Mobile number').fill(bad);
      await submit(page);
      await expect(page.getByText(INVALID_MESSAGE), `"${bad}" must be refused`).toBeVisible();
      await expect(page).toHaveURL(/register/);
    }
    expect(registerRequests, 'no registration request may be sent for an invalid number').toBe(0);
  });

  test('a number that is already registered shows the server message', async ({ page }) => {
    const mobile = uniqueMobile();
    await takeNumber(mobile);

    await fillRegister(page, { email: uniqueEmail(), mobile });
    await submit(page);
    await expect(page.getByText('Mobile number is already registered').first()).toBeVisible();
    await expect(page).toHaveURL(/register/);
  });

  test('the same number written in the other format is also a duplicate', async ({ page }) => {
    const mobile = uniqueMobile();
    await takeNumber(toInternational(mobile));

    await fillRegister(page, { email: uniqueEmail(), mobile });
    await submit(page);
    await expect(page.getByText('Mobile number is already registered').first()).toBeVisible();
    await expect(page).toHaveURL(/register/);
  });
});
