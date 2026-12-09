import { test, expect } from '@playwright/test';
import { API, BASE_URL, createApprovedMentor, createUser, disposeAll, signIn, type QaUser } from './helpers';

// ---------------------------------------------------------------
// S9: ending a connection frees the mentor's slot.
// Creates its own mentor (approved through the seeded admin) and four mentees, so the seeded
// accounts that other specs rely on are left alone.
// Needs the backend started with: AUTH_RATE_LIMIT_MAX=1000 npm run dev 2>&1 | tee /tmp/server.log
// ---------------------------------------------------------------

test.use({ baseURL: BASE_URL });
test.describe.configure({ mode: 'serial' });

const stamp = String(Date.now()).slice(-6);
const FULL = 'This mentor is at full capacity';

let mentor: QaUser;
let mentees: QaUser[]; // A, B and C fill the mentor up; D is the mentee waiting for a free slot
let matchIds: number[]; // the connections of A, B and C, in that order

const post = async (user: QaUser, path: string, data: object) => user.api.post(`${API}${path}`, { data });
const patch = async (user: QaUser, path: string, data: object = {}) => user.api.patch(`${API}${path}`, { data });

// How many mentees the mentor currently has accepted.
async function acceptedCount() {
  const { received } = await (await mentor.api.get(`${API}/mentors/connections`)).json();
  return received.filter((r: any) => r.status === 'accepted').length;
}

// The card on the page for one person (cards show their name as a heading).
const cardFor = (page: any, name: string) => page.locator('.glass').filter({ has: page.getByRole('heading', { name }) });

test.beforeAll(async () => {
  mentor = await createApprovedMentor(`QA End Mentor ${stamp}`);
  mentees = [];
  for (const letter of ['A', 'B', 'C', 'D']) mentees.push(await createUser({ name: `QA End Mentee ${letter} ${stamp}` }));

  // A, B and C each ask the mentor and the mentor accepts: 3 of 3.
  matchIds = [];
  for (const mentee of mentees.slice(0, 3)) {
    const connect = await post(mentee, '/mentors/connect', { mentor_user_id: mentor.userId });
    expect(connect.status(), 'the request must be accepted by the server').toBe(201);
    const matchId = (await connect.json()).match.match_id;
    const accept = await patch(mentor, `/mentors/connections/${matchId}/respond`, { decision: 'accepted' });
    expect(accept.status(), 'the mentor must be able to accept').toBe(200);
    matchIds.push(matchId);
  }
});

test.afterAll(async () => {
  await disposeAll([mentor, ...(mentees ?? [])].filter(Boolean));
});

test.describe('End a connection', () => {
  test('a mentor at 3 of 3 refuses a new request', async () => {
    expect(await acceptedCount()).toBe(3);
    const response = await post(mentees[3], '/mentors/connect', { mentor_user_id: mentor.userId });
    expect(response.status()).toBe(409);
    expect((await response.json()).error).toBe(FULL);
  });

  test('the mentor ends one connection from the Requests page', async ({ page, context }) => {
    await signIn(context, mentor);
    await page.goto('/inbox');

    const card = cardFor(page, mentees[0].name);
    await card.getByRole('button', { name: 'End connection' }).click();
    await expect(page.getByText('Are you sure you want to end this connection?')).toBeVisible();
    await card.getByRole('button', { name: 'Confirm' }).click();

    await expect(card.getByText(/^ended$/i)).toBeVisible();
    await expect(card.getByRole('button', { name: 'End connection' })).toHaveCount(0);
    expect(await acceptedCount()).toBe(2);
  });

  test('the freed slot lets the waiting mentee connect and the mentor accept again', async ({ page, context }) => {
    const connect = await post(mentees[3], '/mentors/connect', { mentor_user_id: mentor.userId });
    expect(connect.status(), 'a slot is free, so the request must now be accepted').toBe(201);

    await signIn(context, mentor);
    await page.goto('/inbox');
    const card = cardFor(page, mentees[3].name);
    await card.getByRole('button', { name: 'Accept' }).click();

    await expect(card.getByText(/^accepted$/i)).toBeVisible();
    expect(await acceptedCount()).toBe(3);
  });

  test('a mentee ends their own connection from My connections', async ({ page, context }) => {
    await signIn(context, mentees[1]);
    await page.goto('/connections');

    const card = cardFor(page, mentor.name);
    await card.getByRole('button', { name: 'End connection' }).click();
    await expect(page.getByText('Are you sure you want to end this connection?')).toBeVisible();
    await card.getByRole('button', { name: 'Confirm' }).click();

    await expect(card.getByText(/^ended$/i)).toBeVisible();
    expect(await acceptedCount()).toBe(2);
  });

  test('ending a connection that has already ended returns 409', async () => {
    const response = await patch(mentees[1], `/mentors/connections/${matchIds[1]}/end`);
    expect(response.status()).toBe(409);
  });

  test('a stranger gets 404 for someone else\'s connection', async () => {
    // Mentee D is not part of mentee C's connection.
    const response = await patch(mentees[3], `/mentors/connections/${matchIds[2]}/end`);
    expect(response.status()).toBe(404);
  });
});
