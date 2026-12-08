# Progress Log

Append-only log of meaningful work on the Adult Literacy App. New entries go at
the top or bottom consistently; do not delete earlier entries. See `AGENTS.md`
for the working agreement and reporting format.

---

## 2026-12-01 — Set up agent instructions and progress reporting

**Status:** Completed

**Summary:** Created `AGENTS.md` with the durable working agreement for future
agents, including project overview, stack, repository map, commands,
architecture invariants, security/data rules, testing expectations, known
limitations, and the mandatory progress-reporting rule. Created this
`PROGRESS.md` log and recorded the setup as the first entry. No application
source, configuration, or database files were changed.

**Files changed:**
- `AGENTS.md` (new)
- `PROGRESS.md` (new)

**Checks run:** Not run — documentation-only change.

**Results:** N/A

**Next steps:** Use `PROGRESS.md` for every subsequent meaningful task. For
large tasks, add a detailed report under `docs/progress/` and link it here.

## 2026-12-05 — Add learner sign-in and schedule home

**Status:** Completed

**Summary:** Added a learner role with a separate protected home screen, online credential login with the existing offline credential cache, a development-only one-tap demo learner login, and offline caching of the learner's own home response. The screen shows the learner's class, current literacy level, learning topic labels, and up to five future recurring class sessions in English or Kannada. Added optional weekday/start/end fields to batch management so volunteers/admins can configure recurring sessions; existing free-text schedules remain supported. Added a versioned additive migration and backfilled the three seeded schedule examples. Admin and volunteer routes and their existing login destinations remain in place.

**Files changed:** `AGENTS.md`, `README.md`, `PROGRESS.md`, `client/src/App.tsx`, `client/src/context/AuthContext.tsx`, `client/src/i18n/locales/en.json`, `client/src/i18n/locales/kn.json`, `client/src/pages/BatchesPage.tsx`, `client/src/pages/LearnerDashboardPage.tsx`, `client/src/pages/LoginScreen.tsx`, `client/src/services/auth.ts`, `client/src/services/syncLifecycle.ts`, `client/src/types/index.ts`, `docs/api.md`, `docs/architecture.md`, `docs/production-readiness.md`, `server/auth.py`, `server/main.py`, `server/migrations/0003_learner_accounts_and_batch_schedules.sql`, `server/models.py`, `server/seed.py`, `server/sync.py`.

**Checks run:** Not run — implementation was requested, but test/build verification was not requested. The migration was not applied to the existing local database.

**Results:** Source and documentation changes are in place. Existing local database/cache artifacts were left untouched. Apply the new migration before starting the backend with this code.

**Next steps:** Run `python migrate.py` from `server/` before starting the API. Provision linked learner accounts for real learners; the one-tap learner login is development-only. Add assignment delivery/completion separately if needed.

## 2026-12-05 — Diagnose learner home 404

**Status:** In progress

**Summary:** Traced the browser request to `/api/learner/home`. The route exists in the current `server/main.py` and the Vite proxy targets `127.0.0.1:8000`. No backend listener was visible on port 8000 during this diagnosis, so the screenshot cannot be reproduced against the current running backend; a stale or different backend process is the likely cause of the route-level 404.

**Files changed:** `PROGRESS.md` only. No application code changed for this diagnosis.

**Checks run:** Inspected the route and proxy configuration; checked for a listener on port 8000. HTTP probing was unavailable in this execution environment.

**Results:** The endpoint is present in source. Restart the backend from this workspace's `server/` folder and confirm it appears in `/docs` before retrying the learner screen.

**Next steps:** Restart backend after applying migrations, then reload the Vite frontend. If `/api/learner/home` remains 404 and is absent from `/docs`, the backend is loading another project copy/version.

## 2026-12-05 — Fix demo learner selection for home screen

**Status:** Completed

**Summary:** The local database contains an active learner profile without a valid batch. The demo login had selected that first profile, so `/api/learner/home` returned 404. Updated development demo selection to require an active linked batch and a learner-role account.

**Files changed:** `server/main.py`, `PROGRESS.md`.

**Checks run:** Read-only SQLite inspection confirmed the demo profile had an empty batch ID and that the database contains active batches. Automated tests were not run.

**Results:** Demo login will now select a learner who belongs to an active batch. Existing local database records were not modified.

**Next steps:** Restart the backend, log out of the currently active demo learner, then click **Demo Learner** again. The existing browser session is still linked to the old profile until a new demo login is made.

## 2026-12-05 — Add learner assignments tab

**Status:** Completed

**Summary:** Added a learner-only Assignments tab with localized labels for assignment status, assigned date, deadline, and remaining question percentage. In-progress items show completed/total questions and a proportional progress bar; overdue status is derived from the deadline. Assignment summaries are returned by the learner home endpoint and cached with the rest of the learner home data for offline viewing. Added a development-only sample in-progress assignment for Demo Learner. No admin or volunteer screen or workflow was changed.

**Files changed:** `AGENTS.md`, `README.md`, `PROGRESS.md`, `client/src/i18n/locales/en.json`, `client/src/i18n/locales/kn.json`, `client/src/pages/LearnerDashboardPage.tsx`, `docs/api.md`, `docs/architecture.md`, `docs/production-readiness.md`, `server/main.py`, `server/migrations/0004_learner_assignments.sql`, `server/models.py`.

**Checks run:** Not run — implementation requested; tests/build not requested. Migration not applied.

**Results:** Source and documentation changes are in place. Existing database records were not modified. Backend startup requires applying migration `0004` first.

**Next steps:** Run `python migrate.py` from `server/` and restart the API. The learner view can display stored assignments, but volunteer assignment creation and learner quiz submission remain future work.

## 2026-12-06 — Add quiz assignment, learner submission, and score export

**Status:** Completed

**Summary:** Added a volunteer/admin Assignments page to compose multiple-choice questions, select a batch and deadline, review, and confirm publishing. The backend assigns one quiz record to each active learner in that batch, checks village scope for volunteers, hides the answer key from learner responses, validates learner ownership and submissions, and computes scores server-side. Learners can open questions from their Assignments tab, save drafts and completed submissions locally, and retry queued submissions when the learner home loads online. Admins and volunteers can download a CSV with learner statuses and scores within their authorized scope. Existing admin and volunteer pages and workflows were not otherwise changed. Assignment publishing is online-only.

**Files changed:** `AGENTS.md`, `README.md`, `PROGRESS.md`, `client/src/App.tsx`, `client/src/components/Layout.tsx`, `client/src/i18n/locales/en.json`, `client/src/i18n/locales/kn.json`, `client/src/pages/AssignmentsPage.tsx`, `client/src/pages/LearnerDashboardPage.tsx`, `docs/api.md`, `docs/architecture.md`, `docs/production-readiness.md`, `server/assignments.py`, `server/main.py`, `server/migrations/0005_assignment_delivery_and_scores.sql`, `server/models.py`.

**Checks run:** Not run — the user requested implementation, not test/build verification; migration `0005` was not applied to the existing local database.

**Results:** Implementation and documentation are in place. Existing local database and Python cache artifacts were not deliberately modified. The updated API requires running `python migrate.py` before startup.

**Next steps:** Apply migration `0005` using the project's backup/data-safety process, restart the API and frontend, then verify publishing, learner submission, and role-scoped CSV export against a disposable database. Validate offline retry across browser restarts and devices before relying on it operationally.

## 2026-12-08 — Prepare Vercel multi-service routing

**Status:** Completed

**Summary:** Added root Vercel Services configuration for the existing Vite client and FastAPI server. `/api/*` routes to FastAPI and all other paths route to Vite. Production API docs and OpenAPI paths use `/api/docs` and `/api/openapi.json`. The browser already calls the API through relative same-origin paths, so no service binding or API-base code change was needed. Documented that SQLite on Vercel Functions is not persistent storage and that a persistent database plus PostgreSQL driver and migrations are deployment prerequisites. No deployment was created.

**Files changed:** `vercel.json`, `server/main.py`, `docs/production-readiness.md`, `PROGRESS.md`.

**Checks run:** Parsed `vercel.json` with PowerShell's JSON parser; `git diff --check`. No Vercel CLI deployment or app build was run.

**Results:** Service names and routing are explicitly configured. The project is not production-ready and the API cannot safely use the local SQLite file as durable storage on Vercel.

**Next steps:** Confirm service names and public paths, choose a persistent PostgreSQL provider, add its SQLAlchemy driver and environment variables, then verify deployment on a synthetic-data preview before considering production.
