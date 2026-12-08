# Adult Literacy Program Registration and Progress Tracker
### Offline-First Progressive Web App (PWA) for Field Volunteers

An **offline-first Progressive Web App (PWA)** built for field volunteers conducting adult literacy classes in rural and remote villages with little or no internet connectivity.

> **Current status:** This repository implements learner registration, attendance,
> micro-assessments, outreach records, offline storage/synchronization, admin
> reporting, five offline-first lessons, and consent-gated OpenAI assistance.
> Learners now have a separate sign-in and a simple bilingual home screen with
> their assigned class schedule, upcoming recurring sessions, and assigned
> multiple-choice quizzes. Volunteers/admins can publish a batch quiz and export
> server-scored results; learners can answer from cached quiz content and queue
> completed submissions while offline. Learner account provisioning remains an
> operator task. Offline submission recovery has not been validated across
> devices or browser restarts.
> AI support is disabled unless explicitly configured and never runs offline.
> The starter curriculum contains five localized lessons (one per literacy
> level); it is not an externally reviewed or comprehensive curriculum. Admin metrics use
> stored attendance and assessment records; historical trend metrics are not
> available. The AI insight stubs are not exposed by the API. Production
> deployment is not supported yet; see [the production-readiness report](./docs/production-readiness.md).

---

## 🌟 Key Features

1. **Offline-First Authentication**:
   - Volunteer logs in online once.
   - Hashed credentials (**PBKDF2 via Web Crypto**, 100,000 iterations with cryptographic salt) are cached in IndexedDB with a 7-day safety window.
   - Plaintext passwords and long-lived tokens are **never** stored in `localStorage`.
2. **Learner Registration & Management**:
   - Register adult learners with Name, Age, Gender, Village, Phone (optional), Primary Language (Kannada, Hindi, English), Baseline Literacy Level (0 to 4), and Assigned Batch.
   - Client-side validation powered by **Zod**.
3. **One-Tap Attendance**:
   - Pick batch and date, see student roster with **large 52px Present/Absent toggle buttons**, "Mark All Present" / "Mark All Absent", and single Save.
   - **Append-only event sourcing**: Each attendance mark is recorded as an event `(learnerId, batchId, date, status, markedBy, timestamp)`. Analytics use the latest event per learner, batch and date.
4. **Structured Lessons, Micro-Assessments & Milestones**:
   - Five offline-first lessons span the existing literacy levels, with objectives, guided examples and short knowledge checks in English, Kannada and Hindi.
   - Lesson attempts are stored separately from official milestone assessments, are append-only, and do not change a learner's official level.
   - Evaluates 5 core pillars: Letter Recognition, Word Reading, Sentence Reading, Basic Writing, Numeracy (0-10 score each).
   - Real-time score computation (0-50) and recommended literacy level.
   - Advancing a level automatically triggers a celebratory **Milestone Badge**.
5. **On-Device Rules-Based Attendance Risk Flags**:
   - Pure function running entirely on-device from local records.
   - Automatically flags learners as **"At Risk"** if:
     - Absent **3+ consecutive sessions**, OR
     - Attendance **below 50% across the last 14 days** (min 2 sessions), OR
     - **No session attended in the last 7 days** (despite sessions being held).
   - Surfaces an **"Outreach Needed"** list with direct Call (`tel:`) and WhatsApp (`wa.me`) quick actions, plus an offline modal to log outreach outcomes.
6. **Always-Visible Sync Status UI**:
   - Shows live connectivity badge: `Offline` / `Pending N changes` / `All changes synced` / `Syncing...`.
   - Displays last sync time.
   - Includes mandatory manual **"Sync now"** button (essential for iOS Safari and browsers without Background Sync).
7. **Learner Audio-Assisted Practice**:
   - Simple, high-contrast, large-touch visual cards designed for the volunteer to hand the phone to the adult learner.
   - Pronunciation powered by the browser's **Web Speech API** (`speechSynthesis`).
   - Graceful fallback notice if language voice is not pre-installed on the device.
8. **Admin Supervision & Reporting**:
   - Enrolled learners, recorded attendance rates, attendance-based risk counts, assessments and active batches.
   - Interactive charts: **Level Progression Funnel** (Level 0 through 4), attendance by village and batch.
   - Volunteer session and assessment counts use stored records.
   - Attendance rates resolve to the latest mark per learner, batch and date. Missing attendance is shown as unavailable, not estimated.
   - Direct one-click **CSV Exports** for Learners and Attendance.
   - Offline dashboard calculations use locally stored records and are clearly marked as local data.
   - Volunteer AI support uses saved learning records for progress analysis,
     assessment guidance, and constrained teaching suggestions. Each request
     requires recorded learner consent and an online connection.
   - Provider requests exclude learner names, contact details, village, notes,
     and raw answer text. Generated feedback never changes official records.
     Previously generated learner results are cached per volunteer on-device.
9. **Multilingual from Day One (i18n)**:
   - Complete `react-i18next` translations for **English**, **Kannada (ಕನ್ನಡ)**, and **Hindi (हिन्दी)**.
10. **Learner Sign-In & Home Screen**:
   - Learner accounts open a separate, large-text English/Kannada screen with the learner's class, literacy level, learning topics, and next five scheduled classes.
   - The learner's home details are saved in IndexedDB for offline viewing after the first successful online load; an authenticated learner can sign in offline after first logging in online on that device.
   - A one-tap Demo Learner button is available in local development only.
   - A learner-only Assignments tab displays assigned date, deadline, status, and remaining question progress with a bar. Demo Learner has a sample in-progress assignment.

---

## 🏗️ Architecture & Data Model

- **Client Primary Keys**: Every record uses a client-generated **UUID v4** as its primary key.
- **Common Schema Fields**: `id`, `createdAt`, `updatedAt`, `deviceId`, `deleted` (soft-delete), `syncStatus` (`pending` | `synced`).
- **Dexie.js IndexedDB Tables**:
  - `learners`: Demographic info, current level, batch assignment, field timestamps.
  - `batches`: Class batch schedule, village, volunteer assignment.
  - `attendanceEvents`: Append-only attendance events.
  - `assessments`: Append-only milestone evaluation history.
  - `lessonAttempts`: Append-only lesson quiz attempts with server-verified scores.
  - `aiConsentEvents`: Append-only learner permission grants and revocations.
  - `aiResponseCache`: Per-user AI analysis and assessment-feedback cache; never synchronized.
  - `outreachLogs`: Append-only volunteer outreach logs.
  - `outbox`: FIFO queue of local mutations awaiting server push.
  - `meta`: Offline session credentials, sync cursors, device ID.
- **Conflict Resolution**:
  - **Attendance, Assessments & Lesson Attempts**: Append-only event records; duplicate delivery is idempotent.
  - **Learners & Batches**: Field-level merge (`fieldTimestamps: Record<string, string>`). The newest timestamp per field wins; untouched fields are preserved.

---

## 🚀 Quick Setup & Run Instructions

### Prerequisites
- Node.js compatible with the versions pinned in `client/package.json`
- Python 3.12 (the backend environment used for the current test run)

### 1. Backend Setup (FastAPI + SQLite)
Open a terminal in the root folder:

```bash
# Configure a private JWT signing key of at least 32 characters.
# PowerShell:
$env:JWT_SECRET_KEY = "<at least 32 random characters>"
$env:FRONTEND_ORIGINS = "http://localhost:5173,http://127.0.0.1:5173"
# Schema changes are applied explicitly, never at API startup.
$env:APP_ENV = "development"
# Bash (Linux/macOS):
export JWT_SECRET_KEY="<at least 32 random characters>"
export FRONTEND_ORIGINS="http://localhost:5173,http://127.0.0.1:5173"

# 1. Create and activate Python virtual environment
python -m venv venv
# On Windows:
.\venv\Scripts\activate
# On Linux/macOS:
# source venv/bin/activate

# 2. Install the pinned backend dependencies
pip install -r server/requirements.txt

# 3. Apply versioned schema migrations.
cd server
python migrate.py

# 4. Seed demo data only in a new/disposable development database.
# First set DEMO_ADMIN_PASSWORD, DEMO_VOLUNTEER_PASSWORD, and
# DEMO_LEARNER_PASSWORD in your shell. Each must be 12–72 UTF-8 bytes.
python seed.py

# 5. Start the FastAPI server
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
The seed command refuses to overwrite a populated database. To intentionally
replace data in a disposable development database only, set
`ALLOW_DESTRUCTIVE_SEED=true` before running it. Never set this for a database
containing real learner records.
The server will start on `http://127.0.0.1:8000` (API docs at `http://127.0.0.1:8000/docs`).
`JWT_SECRET_KEY` is required; the API refuses to start without it. Set
`FRONTEND_ORIGINS` to a comma-separated list of the exact frontend origins for
your deployment. The local development origins above are the default. Apply
schema changes explicitly before starting the API:

```powershell
cd server
python migrate.py
```

The migration ledger records version, filename, checksum, and application time.
The first migration safely creates missing core tables without deleting or
rewriting existing rows; subsequent migrations add lesson attempts and AI
consent. Existing unversioned databases are adopted by running the same command.
The API refuses to start if its migration ledger is missing, incomplete, or
does not match the checked-in migration files. Do not edit an applied migration;
add a new, incrementally numbered migration instead.

AI is off by default. To enable it in a development environment, configure
`AI_ENABLED=true`, `OPENAI_API_KEY` (server only), and optionally `OPENAI_MODEL`
and `AI_REQUESTS_PER_HOUR`. Do not put the API key in client variables or source
control. Each learner must have a synchronized consent grant before a request
can include their minimized assessment or learning records. OpenAI processes
the permitted minimized data; confirm applicable consent, privacy terms, and
organizational approval before enabling this in a real program.

### 2. Frontend Setup (React PWA)
Open a second terminal:

```bash
cd client

# 1. Install dependencies
npm install

# 2. Start the Vite development server
npm run dev
```
Open your browser at `http://localhost:5173/`.

---

## 👥 User Accounts

There is no public sign-up flow. Volunteer and admin accounts must be provisioned by an administrator. Learner users must be linked to a learner profile by a trusted operator; an account-provisioning screen is not available yet.
The login screen also offers guest access to the static learner audio practice
only. Guest access does not expose learner records, admin tools, lessons tied to
learner progress, or server synchronization, and does not save practice results.

`server/seed.py` creates synthetic demo accounts only in a new/disposable
database. Passwords come from `DEMO_ADMIN_PASSWORD`,
`DEMO_VOLUNTEER_PASSWORD`, and `DEMO_LEARNER_PASSWORD`; no default passwords
are committed. The seeded usernames are:

| Role | Username / email | Access |
| --- | --- | --- | --- |
| Admin Supervisor | `admin@literacy.org` | Admin dashboard and program data |
| Field Volunteer | `volunteer1@literacy.org` | Volunteer workflows for Shivapura |
| Adult Learner | `learner1@literacy.org` | Learner home and quizzes for the first synthetic learner |

Use unique demo passwords for a presentation deployment, and use synthetic
data only. The one-click Demo Learner button is available only in local
development; the deployed learner signs in with the seeded username and
password chosen at seed time. Guest audio practice remains available.

---

## 🧪 Testing

### Frontend Unit & Integration Tests (Vitest)
Tests drop-out rules, field-level conflict merge, localized lesson scoring, and
offline-to-online sync:
```bash
cd client
npm test
```
Run the installed frontend tests with `npm test`; test counts change as tests are added.

### Backend Tests (Pytest)
Tests health, JWT login, push/pull delta sync, analytics, village-scoped lesson
attempt storage and server-side scoring, and that the former static AI insight
endpoint is no longer exposed:
```bash
cd server
pytest test_backend.py -v
```
Run the backend tests with `python -m pytest test_backend.py -v`. Tests configure
a temporary SQLite database; they do not use `server/literacy.db`.
Run frontend checks from `client` with `npm test` and `npm run build`.

---

## ✈️ How to Verify the Offline Behavior (Step-by-Step)

Follow these steps in Google Chrome or any Chromium browser:

1. **Initial Online Login & Cache**:
   - Open `http://localhost:5173/`.
   - Sign in using an account provisioned by an administrator.
   - The app loads your batches and pulls learners from the server.
   - The Web Crypto API securely derives and caches a PBKDF2 credential hash in IndexedDB with a 7-day expiry.
2. **Go Completely Offline (Airplane Mode / DevTools)**:
   - Open Chrome DevTools (`F12`) -> **Network** tab -> change throttling from "No throttling" to **"Offline"** (or turn off Wi-Fi).
   - Notice the sync indicator immediately switches to an amber badge: **"Offline Mode"**.
3. **Register a Learner While Offline**:
   - Click **"Learners"** -> **"Register Learner"**.
   - Enter: Name `Kavya Gowda`, Age `32`, Village `Shivapura`, Language `Kannada`, Baseline `Level 1`.
   - Click **"Save Learner"**.
   - The learner appears in the roster immediately with a `pending` sync status.
   - The top bar displays: **"1 pending change"**.
4. **Mark Attendance While Offline**:
   - Click **"Attendance"** -> select `Shivapura Morning Batch`.
   - Toggle several learners between Present and Absent using the large 52px buttons.
   - Click **"Save Attendance"**.
   - Notice the green confirmation banner appears and the pending count increases to **"2 pending changes"**.
5. **Verify Drop-out Prevention Runs Completely Offline**:
   - Click **"Outreach & Risk"**.
   - Notice learners such as `Gangamma Naik` (4 consecutive absences), `Ramesh Yadav` (<50% attendance), and `Parvati Bai` (no attendance in last 7 days) are flagged under **"Outreach Needed"**.
   - Click **"Log Outreach"** on `Gangamma Naik`, record a Home Visit note, and save.
6. **Reconnect & Confirm Data Syncs to Server**:
   - In Chrome DevTools **Network** tab, switch back from "Offline" to **"No throttling"** (re-enable internet).
   - Click the **"Sync now"** button (or let auto-sync trigger).
   - The sync manager pushes the queued outbox mutations to `POST /api/sync/push`.
   - The badge turns green: **"All changes synced"**.
   - Check the backend database or open `http://127.0.0.1:8000/docs#/admin/get_analytics_api_admin_analytics_get` to verify the new learner and attendance events are saved on the server!

---

## 📦 PWA Production Build & Lighthouse Audit

To build the production PWA app shell:
```bash
cd client
npm run build
npm run preview
```
The Service Worker (`dist/sw.js`) precaches the complete app shell (HTML, CSS, JS, SVG assets, and fonts), enabling instant loading in airplane mode.

## Production deployment and operations

The application is **not ready for production deployment**. Versioned database
migrations and SQLite backup/restore commands are available, but scheduled
off-host backups, operational restore drills, login rate limiting, and
production monitoring are not configured. The backend has only been verified
with SQLite and a single-process development setup; do not run multiple API
replicas against a local SQLite file.

### Environment configuration

| Variable | Required / default | Purpose |
| --- | --- | --- |
| `JWT_SECRET_KEY` | Required; minimum 32 characters | Signs API tokens. Use a unique secret manager value; never commit it. |
| `FRONTEND_ORIGINS` | Localhost origins by default | Comma-separated exact browser origins allowed by CORS. |
| `DATABASE_URL` | `sqlite:///./literacy.db` | SQLAlchemy URL. PostgreSQL URLs use Psycopg 3; Neon migrations and synthetic seeding were manually exercised, while API login still needs deployment verification. |
| `APP_ENV` | `development` | Set to `production` for a deployment environment. |
| `DB_BACKUP_DIR` | `<database directory>/backups` | Optional SQLite backup location. Prefer a restricted, encrypted, off-host location. |
| `ALLOW_DESTRUCTIVE_SEED` | Unset | Only set to `true` for a disposable database when intentionally replacing demo data. |
| `AI_ENABLED` | `false` | Explicit opt-in for provider-backed AI routes. |
| `OPENAI_API_KEY` | Required only when AI is enabled | Server-only OpenAI API credential; never expose to the frontend. |
| `OPENAI_MODEL` | `gpt-4o-mini` | OpenAI Chat Completions model used by the backend. |
| `AI_REQUESTS_PER_HOUR` | `20` | Per-user in-process request limit; shared across replicas only when a shared limiter is added. |

### Vercel demo deployment (synthetic data only)

The root `vercel.json` routes the Vite frontend at `/` and FastAPI under
`/api/*`. The API runs as a Vercel Function, so use persistent hosted
PostgreSQL instead of the local SQLite file. Vercel Services may need to be
enabled for your team. Do not use real learner records.

1. Create an empty PostgreSQL database and use its pooled connection URL. The
   backend accepts `postgresql://` and `postgres://` URLs and configures
   Psycopg 3 automatically.
2. In Vercel, configure `APP_ENV=production`, `DATABASE_URL`, a private
   `JWT_SECRET_KEY` (at least 32 characters), and `FRONTEND_ORIGINS` set to the
   exact HTTPS production site origin. Keep `AI_ENABLED=false`.
3. From a trusted local terminal, set the same database URL and a local
   `JWT_SECRET_KEY` of at least 32 characters (it may be distinct from
   the deployed key), set `APP_ENV=development`, and set unique `DEMO_ADMIN_PASSWORD`,
   `DEMO_VOLUNTEER_PASSWORD`, and `DEMO_LEARNER_PASSWORD` values. Run
   `python migrate.py`, then `python seed.py` against the **empty demo database**.
   Never set `ALLOW_DESTRUCTIVE_SEED` for this workflow.
4. Push the commit and deploy the `main` branch. Check `/api/health`, sign in
   with the seeded accounts, then create a quiz as a volunteer and submit it
   from the learner account.

This is only a synthetic-data project demo route. Hosted Postgres and Vercel
function behavior have not yet been validated; the app is not cleared for real
learner records or production program use.

The migration runner translates the SQLite-compatible `DATETIME` type in the
baseline migration to PostgreSQL `TIMESTAMP` at execution time. The checked-in
migration file and its checksum remain unchanged for existing SQLite databases.

### Deployment architecture recommendation

For a future controlled pilot, use one backend instance behind an HTTPS reverse
proxy, a static HTTPS host/CDN for the Vite build, and a persistent database
with encrypted backups. Keep the API private to the configured frontend origin.
Before using a managed database or multiple API instances, add and test a
supported database driver and native backup tooling, foreign keys, rate
limiting, backup scheduling, and restore procedures. The versioned migration
runner supports the SQLAlchemy database URL, but SQLite is the only database
engine tested by this project.

Build the client with `cd client; npm ci; npm run build`, then publish
`client/dist` only on an HTTPS origin. Set `FRONTEND_ORIGINS` to that exact
origin and `APP_ENV=production`. Run `python migrate.py` from `server` before
starting the API. Deploy the API
with a process manager and bind it behind the reverse proxy; do not expose
Uvicorn directly to the public internet. The liveness/readiness endpoint is
`GET /api/health`; it returns `503` when the database cannot be reached.

### Database migrations

Run migrations from the `server` directory before starting the API or after
deploying a version that includes new migrations:

```powershell
python migrate.py
```

The command is repeatable and records applied versions with line-ending-
normalized checksums. It also accepts legacy raw-byte checksums for unchanged
migrations applied from Windows or Unix. Each migration runs in its own
transaction. A failed migration is rolled back and reported; already completed
earlier migrations remain recorded. Existing
unversioned databases are upgraded without deleting records. Test upgrades
against a separate copy before using real learner data. Keep applied migration
files immutable; create the next numbered file for future schema changes.

### SQLite backup and restore

The database administration command uses SQLite's online backup API, so a
backup is a consistent snapshot even while the API is connected. It validates
the resulting database before publishing it under a timestamped, collision-safe
filename. Set `DB_BACKUP_DIR` to a restricted location outside the repository,
preferably encrypted and off-host; backups contain sensitive learner data and
must have access controls and retention appropriate to the program. The default
is `server/backups/`, which is ignored by Git but is not a production backup
location.

Create a backup from the `server` directory:

```powershell
python db_admin.py backup
```

For recovery, first stop the API and make sure no process has the database open.
Review the chosen backup path. Existing databases are never replaced unless
`--replace` is supplied. The command validates SQLite integrity, stages the
backup in the database directory, applies any pending migrations to the staged
copy, verifies migration state and record counts, and preserves a separate
pre-restore safety backup before swapping the database file:

```powershell
python db_admin.py restore --from "C:\secure-backups\literacy-20261103T000000Z-ab12cd34.sqlite3"
```

When restoring over an existing database, explicitly authorize replacement:

```powershell
python db_admin.py restore --from "C:\secure-backups\literacy-20261103T000000Z-ab12cd34.sqlite3" --replace
```

After restoration, run `python migrate.py` (normally already current), start the
API, confirm `GET /api/health`, and perform application-level record checks.
If post-swap verification fails, the command attempts to restore the
pre-restore safety backup and reports that backup path. Preserve the backup
until the restored service and data have been verified. This CLI supports
file-backed SQLite only; use the managed database vendor's backup and recovery
tools for any other engine.

Never use the destructive seed script as a rollback or recovery procedure.
Application rollback still requires redeploying the previous application
version; database schema rollback is not automatic.
