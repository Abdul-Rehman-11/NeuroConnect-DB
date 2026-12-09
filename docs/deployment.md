# Deploying NeuroConnect

This puts the whole app online for free, so it can be tried from any phone, with real emails for the
6-digit codes.

**One service runs everything.** In production the Express server also serves the built website
(`client/dist`), so the site and the API share one address. That means no CORS settings and no
cross-site cookie problems (phones are strict about those).

| Part | Where | Cost |
|---|---|---|
| Website and API | [Render](https://render.com) free web service | free |
| Database | [Neon](https://neon.com) free PostgreSQL | free |
| Emails | [Brevo](https://www.brevo.com) SMTP relay (300 emails a day) | free |

## The live site

The deployed app is at **https://neuroconnect-qb06.onrender.com**.

- The `-qb06` ending was added by Render because the plain name `neuroconnect` was already taken. Render
  picks the suffix, so on a new service always copy the address shown at the top of the service page. The
  address in the examples below is only an example and is not ours.
- The first visit after the site has been idle takes about half a minute (measured: 34 seconds for the first
  request). Open it a minute before a demo.
- The database was filled once with the demo accounts (step 4). Registration, the 6-digit codes and
  "forgot password" send real emails through Brevo.

## Know the limits of the free plans

- **The site sleeps** after 15 minutes without visitors. The first visit afterwards takes about a minute
  to wake it. Open the site a minute before a demo.
- **Uploaded files are lost** when the service restarts or redeploys (free services have no permanent disk).
  Mentor verification documents uploaded on the live site do not last.
- **The database may pause** after 5 idle minutes and wake on the next request (a moment of delay).
- **Render's free tier blocks the usual mail ports** (25, 465 and 587). Gmail's SMTP only uses those, so it
  will not work there. Brevo also accepts port **2525**, which is not blocked.
- **Never commit secrets.** Database addresses, the session secret and the Brevo key go only into Render's
  settings (and your own terminal for the seed step). `.env` files are ignored by Git.

## 1. Database (Neon)

1. Sign up at neon.com and create a project (any name, the region closest to you).
2. Open **Connect** and copy the connection string. Use the **direct** one (not "pooled"): migrations
   need it. It looks like `postgresql://USER:PASSWORD@HOST/neondb?sslmode=require`.
3. Keep it private. You will paste it into Render (step 3) and, once, into your terminal (step 4).

## 2. Email (Brevo)

1. Sign up at brevo.com (free plan).
2. Add and **verify a sender email address** (Brevo sends you a link). This is the address emails come from.
3. Go to **SMTP & API**, open the **SMTP** tab and create an **SMTP key**. Copy the key and the
   **SMTP login** shown on that page. The key is not your account password.
4. You will use: host `smtp-relay.brevo.com`, port `2525`, the login, the key, and your verified sender.

Notes from setting it up:

- In Brevo the **Settings** menu is at the **bottom left**. **SMTP & API → SMTP** tab shows the server, a
  port (587, the default) and the **SMTP login** (it ends in `@smtp-brevo.com`; it is not your own email).
  Use port **2525** in Render anyway: Brevo accepts it, and Render's free tier blocks 587.
- Generate a **standard** SMTP key (not a short one, not a key from the API keys tab) and copy it at once;
  it is shown only once. If it is lost, generate a new one and replace `SMTP_PASS` in Render.
- The sender address is shown as "From" on every code email and replies go to it, so use a project address
  rather than a personal one. `EMAIL_FROM` may be either `NeuroConnect <address@example.com>` or just the
  address; the address part must exactly match a verified sender in Brevo.
- Emails sent "from" a free webmail address can land in spam. Check there when testing.
- Render applies the new settings only after it restarts: save with the option that deploys, or use
  **Manual Deploy**.

## 3. The website and API (Render)

1. Sign up at render.com with your GitHub account and allow access to the NeuroConnect repository.
2. **New → Web Service**, pick the repository and the `main` branch, instance type **Free**. The repository
   belongs to the SE-OutlierLabs GitHub organization, so when GitHub asks to install the Render app, choose that
   organization and select only the NeuroConnect repository (an owner can approve it).
   Render may ask for a **payment card** to verify the account even for the Free instance. A debit card
   (a virtual Visa debit card worked for us, with a small balance on it) was accepted and the Free instance
   is not charged. Keep the instance type on **Free**, and check the **Billing** page afterwards.
3. Fill in:

| Setting | Value |
|---|---|
| Root directory | leave empty |
| Build command | `cd client && npm ci --include=dev && npm run build && cd ../server && npm ci --include=dev && npx prisma generate && npm run build` |
| Start command | `cd server && npx prisma migrate deploy && node dist/index.js` |
| Health check path | `/api/health` |

`--include=dev` matters: `NODE_ENV=production` normally skips the build tools (TypeScript, Prisma), and
the build needs them. The start command also applies any new database migrations on every start.

4. Add these **environment variables** (Render's *Environment* tab):

| Name | Value |
|---|---|
| `NODE_VERSION` | `22` |
| `NODE_ENV` | `production` |
| `DATABASE_URL` | the Neon connection string from step 1 |
| `SESSION_SECRET` | a long random text, for example the output of `openssl rand -hex 32` |
| `CLIENT_URL` | the exact address shown at the top of your Render service page, with no trailing slash (ours is `https://neuroconnect-qb06.onrender.com`). Set it after the first deploy |
| `SMTP_HOST` | `smtp-relay.brevo.com` |
| `SMTP_PORT` | `2525` |
| `SMTP_USER` | the SMTP login from step 2 |
| `SMTP_PASS` | the SMTP key from step 2 |
| `EMAIL_FROM` | the verified sender address from step 2 |

`PORT` is set by Render itself. Leave `COOKIE_SAMESITE` and `TRUST_PROXY` out: the defaults are right when
one service serves everything behind Render's proxy.

5. Click **Create Web Service** and wait for the build. When the log says the API is running, open
   `https://YOUR-SERVICE.onrender.com/api/health`: it should show `{"status":"ok","database":"connected"}`.

## 4. Fill the database with the demo accounts (once)

The deployed database starts empty (the migrations create the tables). Add the demo data once from your
own computer, in the `server` folder, pointing at Neon for this one command.

Linux, macOS or WSL:

```bash
cd server
DATABASE_URL='PASTE-THE-NEON-STRING' npm run db:seed
```

Windows PowerShell:

```powershell
cd server
$env:DATABASE_URL = 'PASTE-THE-NEON-STRING'
npm run db:seed
Remove-Item Env:DATABASE_URL
```

This creates the admin, moderator, mentors and mentee, plus a demo chat and report. **All demo accounts share
one published password** (see `server/prisma/seed.ts`), so anyone can log in to them on the live site. That is
fine for coursework; do not put real personal data in them. Running the seed twice is safe.

## 5. Check it works (from your phone)

- [ ] Register with a real email address: the 6-digit code arrives, and you can log in.
- [ ] Forgot password sends a real email, and the reset works.
- [ ] `/api/health` shows `"database":"connected"`.
- [ ] Log in, refresh the page: you are still logged in.
- [ ] Open a deep link such as `/search` and refresh: the page loads (not an error).

## Updating the live site

Merging into `main` redeploys automatically. Changing an environment variable restarts the service. New
database migrations are applied by the start command.

## Other hosts

- **Railway** was tried and not used. Its builder needs a `package.json` in the project root (this project
  keeps the client and server in sub-folders), and its Free, Trial and Hobby plans
  [block outbound SMTP](https://docs.railway.com/networking/outbound-networking), so emails would have to go
  through Brevo's web API instead of SMTP. Its free credit is also small ($1 a month after a $5, 30-day trial),
  and services stop when it runs out.
- **Gmail's own SMTP** cannot be used on Render's free tier, because it only uses the blocked ports 465 and 587.

## Troubleshooting

| What you see | Likely cause |
|---|---|
| The first page takes a minute | The free service was asleep. Wait, or open the site before a demo |
| The address keeps loading or never answers | You may be using the example address, which is not yours. Copy the exact address from the top of your Render service page (it can end in a suffix such as `-qb06`) |
| Registering says the code could not be sent | The Brevo settings are wrong, the sender is not verified, or the mail port is blocked. Check the Render logs for `[mailer] Failed to send OTP email` |
| Build fails with `tsc: not found` or `prisma: not found` | The build command is missing `--include=dev` |
| Login works but you are logged out on refresh | `NODE_ENV` is not `production`, or `CLIENT_URL` is wrong, or the site is opened over plain `http://` |
| `/api/health` says the database is disconnected | The `DATABASE_URL` is wrong or missing `?sslmode=require` |
| Too many requests when signing up repeatedly | The limit is 20 sign-up or code requests per 15 minutes (`AUTH_RATE_LIMIT_MAX`) |

## Running the browser tests

The browser tests read each code from the **server's log**, and a production server never prints codes
(it emails them). So the OTP-dependent tests cannot run against the live site. Run the full suite against a
local copy of the final `main` instead (the helpers in `qa-tests/tests/helpers.ts` explain how), with
`AUTH_RATE_LIMIT_MAX=1000` set on that local server. To try the live site, test only what does not need a code,
by hand.
