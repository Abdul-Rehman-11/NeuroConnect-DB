# NeuroConnect

NeuroConnect is a mobile-first web platform that connects neurodivergent adults (18+) with vetted mentors for peer support.

**Team:** The Outliers  
**Stack:** React, Express, PostgreSQL

## Database course (CS 341) version

This repository is the CS 341 Database Systems copy of NeuroConnect. On top of the software engineering project it adds:

- **Triggers, stored procedures, functions and views** in PostgreSQL (`server/prisma/migrations/20261209120000_*` and `20261209130000_*`), used directly by the API.
- **Resource library**: browse and filter resources, save them to a toolkit, write resources and have them reviewed.
- **Admin dashboard**, a public home page and a safety page.
- `database/`: full DDL script, sample data, a script that tests every rule, and `docs/sql-queries.md` (every screen with its SQL and CRUD).

Quick start with sample data: see [`database/README.md`](database/README.md).

## Project Scope

NeuroConnect supports account management, mentor discovery, connections, and communication between mentees and mentors.

| Feature | Description |
|---|---|
| Login and registration | Register with 18+ confirmation, verify email using a 6-digit OTP, and log in |
| Password recovery | Request a password reset and set a new password |
| Mentor approval | Admins review mentor applications and approve or reject them with a reason |
| Mentor search | Search approved mentors by name, bio, or expertise and view suggested mentors |
| Connections | Mentees send connection requests; mentors accept or decline them |
| Messaging | Mentees and mentors communicate through chat after connecting |
| Message reporting | Users can report messages for moderator review |
| Report handling | Moderators review and handle submitted reports |
| Connection management | Users can end an existing connection |
| Profile and password management | Users can manage their profile and change their password |
| Communication preferences | Users can manage their communication preferences |
| Audit log | Admins can view recorded administrative actions |

## Tech Stack

| Part | Technology |
|---|---|
| Client | Vite, React 19, TypeScript, react-router-dom, Tailwind CSS 4 |
| Server | Node.js, Express 5, TypeScript, Prisma ORM, zod, bcryptjs, express-session, rate limiting, nodemailer, multer |
| Database | PostgreSQL |
| Tests | Vitest, Supertest, Playwright |

## Project Structure

```text
NeuroConnect/
  client/            React application
    src/pages/       Application pages
    src/components/  Reusable UI components
  server/
    prisma/          Schema, migrations, seed script
    src/routes/      API route files
    src/middleware/  Authentication and role checks
    docs/            OpenAPI and project documentation
    tests/           Automated server tests
  .env.example       Environment variable template
  CHANGES.md         Project change notes
```

## Getting Started

### 1. Requirements

- Node.js 20 or newer, with npm
- PostgreSQL running locally
- Git

### 2. Clone the Repository

```bash
git clone https://github.com/Abdul-Rehman-11/NeuroConnect-DB
cd NeuroConnect
```

### 3. Configure the Server

Copy the example environment file to `server/.env`.

**Windows PowerShell:**

```powershell
copy .env.example server\.env
```

**macOS / Linux:**

```bash
cp .env.example server/.env
```

Set the following values in `server/.env`:

| Variable | Meaning |
|---|---|
| `DATABASE_URL` | PostgreSQL connection string, e.g. `postgresql://user:password@localhost:5432/neuroconnect` |
| `SESSION_SECRET` | A long random secret string |
| `CLIENT_URL` | `http://localhost:5173` |
| `PORT` | `4000` |

The `SMTP_*` values can remain empty during local development. See the Email and OTP section below.

### 4. Install Server Dependencies and Set Up the Database

```bash
cd server
npm install
npx prisma migrate dev
npx prisma generate
npm run db:seed
```

The migration command creates the database tables. The seed command adds the development test data.

### 5. Start the Server

From the `server` directory:

```bash
npm run dev
```

The server runs at:

```text
http://localhost:4000
```

To check the server, open:

```text
http://localhost:4000/api/health
```

A successful response shows that the server and database are connected.

### 6. Install and Start the Client

Open a second terminal:

```bash
cd client
npm install
npm run dev
```

The client runs at:

```text
http://localhost:5173
```

Keep both the client and server terminals running while using the application.

The client forwards `/api` requests to the server on port 4000.

## Test Accounts

Run the seed command to create the development accounts. The password for all seeded accounts is `Password123!`.

| Role | Email | Purpose |
|---|---|---|
| Admin | `admin@neuroconnect.local` | Mentor application review and audit log |
| Approved mentor | `mentor.approved@neuroconnect.local` | Mentor inbox and accepted connections |
| Pending mentor | `mentor.pending@neuroconnect.local` | Mentor application status and review |
| Mentee | `mentee@neuroconnect.local` | Mentor search, connections, and messaging |
| Moderator | `moderator@neuroconnect.local` | Report review and handling |

**Moderator login**

- Email: `moderator@neuroconnect.local`
- Password: `Password123!`

The moderator account is available through the Sprint 2 seed data.

## Seeded Demo Data

The database seed includes:

- An accepted chat connection between the seeded mentee and mentor Ayesha K.
- Six messages in that conversation.
- One open report on the WhatsApp message.

These records can be used to demonstrate the messaging and moderation workflows.

## Email and OTP Codes

Registration and password recovery use a 6-digit code sent by email.

During local development, working email credentials are not required. If `SMTP_HOST` is empty or email delivery fails, the server prints the OTP in its terminal.

Example:

```text
[DEV OTP] To: you@example.com | Purpose: verify_email | Code: 123456
```

Enter the displayed code on the verification or password-reset page.

Codes expire after 10 minutes. A new code can be requested once per minute, and five incorrect attempts invalidate the code.

For email testing, configure the `SMTP_*` variables using a service such as [Ethereal](https://ethereal.email) or [Mailpit](https://mailpit.axllent.org).

## Sprint 2 Walkthrough

### 1. Send a Message as a Mentee

1. Start the client and server.
2. Log in using `mentee@neuroconnect.local`.
3. Open **My connections**.
4. Select the accepted connection with Ayesha K.
5. Select **Message** to open the chat.
6. Enter a message and send it.
7. Confirm that the message appears in the conversation.

### 2. Report a Message

1. Log in as the seeded mentee.
2. Open the chat with Ayesha K.
3. Locate the WhatsApp message.
4. Use the report action provided for that message.
5. Complete the report form and submit it.
6. Confirm that the report is submitted successfully.

### 3. Handle a Report as a Moderator

1. Log out of the mentee account.
2. Log in using the moderator account:
   - Email: `moderator@neuroconnect.local`
   - Password: `Password123!`
3. Open the report-management area.
4. Locate the open report on the WhatsApp message.
5. Open its details and review the reported message.
6. Use the available moderation action to handle the report.
7. Confirm that the report status is updated.

### 4. End a Connection

1. Log in as a user with an existing accepted connection.
2. Open **My connections** or the relevant connection page.
3. Locate the connection you want to end.
4. Select the end-connection action.
5. Confirm the action if the application asks for confirmation.
6. Verify that the connection is no longer shown as active.

### 5. Change Your Password

1. Log in to your account.
2. Open **Profile** or **Settings**.
3. Select the change-password option.
4. Enter the required password information.
5. Submit the form.
6. Confirm that the password-change operation succeeds.

## Running Automated Tests

### Server Tests

From the server directory:

```bash
cd server
npm test
```

Run the database migrations before running tests.

### Playwright Tests

Playwright is used for browser-based end-to-end testing.

Run the Playwright test suite with:

```bash
npx playwright test
```

Run this command from the directory containing the Playwright configuration.

## API Documentation

The server documentation is located in `server/docs/`.

- `openapi.yaml`: API endpoint documentation.
- `matching-rules.md`: Mentor suggestion and matching rules.
- `traceability.md`: Requirement-to-screen, endpoint, and test mapping.

## Deployment

For deployment instructions, refer to [docs/deployment.md](docs/deployment.md).

## User Roles

The application uses four roles:

- `mentee`
- `mentor`
- `admin`
- `moderator`

API error responses use the following general structure:

```json
{
  "error": "message"
}
```

## Troubleshooting

| Problem | Possible Solution |
|---|---|
| Browser shows HTTP 502 for `/api/...` | Make sure the server is running on port 4000 |
| Prisma reports missing generated client types | Run `npx prisma generate` from `server` |
| Login says the email is not verified | Enter the OTP printed in the server terminal |
| Port 4000 or 5173 is already in use | Stop the process using the port or configure another port |
| Login keeps asking for credentials | Open the application at `http://localhost:5173` |
| Database migration reports drift | Check the migration state before resetting. `npx prisma migrate reset` deletes local database data |

## Contributing

- Do not push directly to `main`.
- Create a feature branch before making changes.
- Pull the latest `main` before starting work.
- Commit your changes and push your branch.
- Open a Pull Request for review and merging.
- Avoid editing files assigned to another team member without coordination.
- Use the shared API helper for client-side API requests.

## Team

**The Outliers**

- Abdulrehman Lodhi
- Soha Ali
- Sawera
- Areej Fatima
- Muhammad Sufyan Sohail
- Fahad Faisal
