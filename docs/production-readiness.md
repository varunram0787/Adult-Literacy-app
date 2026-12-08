# Production Readiness Audit

## Initial assessment

**Status: Not ready for deployment.** The current repository is an offline-first
prototype with passing unit/API tests, but it has unresolved privacy, data
integrity, migration, and operational risks. Phase completion labels in prior
reports do not match the implementation currently present in this worktree.

The learner sign-in and schedule screen is an initial feature. It adds a
development-only demo login and offline caching of the learner's own home
response. Production account provisioning, learner assignment delivery and
learner quiz submission, and real-device offline validation remain
unimplemented. The learner Assignments tab currently reads stored assignment
summaries; only the development demo path creates a sample assignment.

## Phase 5 follow-up

The findings below are a historical Phase 6 baseline and predate the Phase 3–5
work. Phase 5 has since added consent-gated OpenAI assistance, server-side
authorization and minimized prompts, a local response cache, and offline consent
synchronization. AI remains disabled by default and has not been tested against
the live provider. This follow-up does not represent a new full production
audit: the **Not ready for deployment** assessment remains in force until the
database migration, account partitioning, service-worker cache isolation,
backups, and remaining operational findings are independently resolved.

## Evidence-based findings before remediation

### Critical

1. **Sync cursor is committed ahead of its entity change.** In
   `server/sync.py`, `get_next_cursor()` commits the cursor before the pushed
   entity and deduplication record are committed. A concurrent pull can observe
   the cursor before the entity is visible; that client may then advance past
   the missing record permanently.
2. **The demo seed script deletes application tables.** `server/seed.py`
   unconditionally deletes learner, attendance, assessment, outreach, batch,
   user, and cursor rows. The README instructs operators to run it during
   setup. Running it against an existing or production database destroys data.
3. **Authenticated API GETs are covered by a shared service-worker cache.**
   `client/vite.config.ts` applies `NetworkFirst` caching to every `/api` path
   and accepts HTTP 200 responses. The cache key is not partitioned by user.
   On a shared browser, a later offline request may be served data fetched under
   another authenticated account.

### High

1. **Client-side data is not account-partitioned.** Local records and cursors
   are shared between users. Logout clears the active session but not cached
   learner data; the server's village filter cannot remove data already stored
   on the device.
2. **No migration framework or controlled migration procedure exists.** The
   API runs `Base.metadata.create_all()` on import. This creates missing tables
   but does not manage schema changes or provide rollback. There are no foreign
   key constraints between learners, batches, and events.
3. **Production backup and restore procedures are absent.** The default
   database is a local SQLite file; there is no automated backup, restore
   validation, or documented recovery-point objective.
4. **Authentication has no login throttling/lockout.** Passwords use bcrypt
   and JWT expiration is configured, but repeated password guesses are not
   rate-limited.
5. **CSV exports include untrusted learner-entered strings.** CSV quoting is
   used, but spreadsheet formula cells are not neutralized.

### Medium

1. **Analytics and insights are not data-grounded in all cases.** Empty
   attendance uses fixed percentages, at-risk counts are estimated from a
   fixed ratio, and volunteer activity/risk factors include hardcoded values.
2. **The learning curriculum and learning-progress subsystem are absent.**
   There are no lesson/module/progress models, API routes, or corresponding
   client screens. The existing micro-assessment is not a lesson system.
3. **AI functionality is a stub, not an integrated provider.** The
   `/api/assessments/ai` endpoint returns fixed output. No provider keys or
   provider configuration are used.
4. **Frontend test doubles do not exercise real IndexedDB transactions or
   service-worker behavior.** Offline device/restart and multi-user cases need
   browser-level tests.
5. **Production deployment configuration is absent.** No container, reverse
   proxy, TLS, process manager, deployment workflow, or production health
   monitoring configuration is present.

### Low

1. The frontend production bundle is approximately 1 MB minified and triggers
   the bundler's 500 kB chunk warning.
2. The frontend lint command passes with React effect/dependency warnings.
3. Documentation contains stale test counts and descriptive claims that exceed
   the current code, and `README.md` has trailing whitespace.

## Baseline checks (before remediation)

- Backend: 21 tests passed using the isolated temporary SQLite database
  configured in `server/test_backend.py`.
- Frontend: 19 tests passed across 5 test files.
- Production frontend build: passed; emitted the large-chunk warning above.
- Python dependency consistency: `pip check` passed.
- npm audit: 12 advisories (9 moderate, 3 low; 0 high, 0 critical). The audit
  includes build/PWA tooling; no dependency upgrades were made during audit.
- Existing development database: not reset, seeded, or modified by these
  checks.

## Initial remediation plan

1. Make pushed record, deduplication entry, and cursor update one transaction;
   add a deterministic regression test for the pull/push cursor boundary.
2. Stop caching authenticated API responses in the service worker.
3. Make demo seeding opt-in for destructive replacement and document the
   explicit development-only procedure.
4. Add account-switch protections that preserve pending outbox data.
5. Harden exports and update operational documentation with migration/backup
   limitations and required deployment controls.
6. Re-run backend/frontend tests, build, and dependency checks; do not claim
   production readiness if unaddressed blockers remain.

## Current database and feature scope

The persisted schema currently contains users, batches, learners, attendance
events, assessments, outreach logs, a sync cursor, and processed sync operation
IDs. No schema migration was applied during the audit. Learning modules,
lessons, lesson progress, and provider-backed AI are not represented in this
schema.

## Remediation completed

The following changes were made after recording the initial assessment:

1. **Sync cursor transaction:** `get_next_cursor()` no longer commits. Cursor
   advancement now participates in the same SQLAlchemy transaction as the
   entity write and processed-operation record; a rollback regression test
   verifies that the cursor does not advance independently.
2. **Protected response caching:** Workbox no longer caches `/api` responses.
   The frontend removes the legacy `api-cache`, and API responses include
   `Cache-Control: no-store`.
3. **Account switching:** The client records the last authenticated user,
   clears synced local records and sync cursors when switching accounts, and
   refuses to switch while outbox changes remain. Logout is blocked during
   active synchronization or while pending changes exist. This cannot identify
   the previous user on legacy installations already logged out before this
   marker existed; local IndexedDB is also not encrypted at rest.
4. **Safe demo seeding:** `seed.py` refuses to replace a populated database by
   default and refuses all seeding when `APP_ENV=production`. Replacement is
   opt-in only for disposable non-production databases.
5. **CSV export safety:** String values beginning with spreadsheet formula
   operators are prefixed to prevent formula execution when opening exports.
6. **Backend hardening:** JWT secrets now require at least 32 characters;
   login inputs have length limits; production CORS requires explicit HTTPS
   origins; API methods/headers are restricted; and API responses are marked
   `no-store`.
7. **Database startup and health:** Connection pre-ping and a SQLite lock
   timeout were added. Automatic `create_all()` is disabled by default for
   production. `/api/health` now verifies database connectivity and returns
   `503` on failure.
8. **Operational docs:** Added pinned backend requirements and updated the
   README with accurate feature limitations, environment configuration,
   deployment guidance, and manual SQLite backup/restore constraints.

No learner database migration or production data modification was performed.

## Final verification

- Backend: **28 passed** using the isolated temporary SQLite database.
- Frontend: **19 passed** across 5 test files.
- Frontend lint: completed successfully with existing React hook/effect
  warnings.
- Production build: **passed**. The minified JavaScript bundle is about
  1,004 kB and still triggers the configured 500 kB chunk warning.
- Python dependency consistency: `pip check` passed.
- npm audit: **12 advisories** in the dependency tree (9 moderate, 3 low; no
  high or critical findings). `npm audit fix --force` would require a
  potentially breaking PWA plugin downgrade, so no automatic upgrades were
  applied. `npm audit --omit=dev` found **0 production dependency
  vulnerabilities**; the reported issues are in build/PWA tooling and
  transitive development dependencies, so exposure is primarily during
  development/build rather than app runtime.
- Python package audit: pip-audit returned **14 advisory records** (7
  distinct advisories, duplicated in its output) for the environment's
  `pip 23.2.1` installer; the application requirements did not report a
  vulnerable application library in this scan. The findings affect package
  installation/extraction and depend on attacker-controlled package sources
  or crafted archives, rather than requests handled by the running API. This
  is a build/install supply-chain risk, not an app endpoint vulnerability.
  Update pip to a fixed release (the advisories list fixes through 26.2) before
  production dependency installation and re-audit the deployment environment.
- Automated tests did not exercise a real browser's service worker, IndexedDB
  persistence across restart, multi-device synchronization, mobile layouts,
  low-bandwidth conditions, or backup restoration. Those behaviors remain
  unverified.
- The development `server/literacy.db` was not used by tests or modified.

## Remaining blockers and final status

**Final status: Not ready for deployment.** The implemented fixes reduce
several immediate risks but do not make the application production-ready.

Critical remaining prerequisites include:

- Add reviewed, repeatable database migrations, foreign keys, indexes, and a
  safe upgrade/rollback procedure before operating on real data.
- Establish and test automated backups, retention, recovery objectives, and
  restoration into a disposable database.
- Add effective login/API rate limiting at a trusted proxy or a shared
  backend mechanism; no application-level throttling exists.
- Validate the complete account-switch protection on supported browsers and
  address the legacy no-user-marker case before shared-device deployment.
- Keep operational reports limited to stored records. Historical trend
  metrics and provider-backed AI insights are not implemented.
- Implement browser-level PWA, offline sync, concurrency, multi-device, and
  mobile/low-bandwidth tests.
- Resolve or explicitly accept the audited npm advisories and refresh/audit
  Python build tooling in the target environment.
- Split the large frontend bundle and configure production hosting, HTTPS,
  process management, telemetry, and alerting.

A controlled pilot must wait for these controls; this assessment does not
authorize production deployment.

## Phase 3 follow-up: real analytics

The analytics/reporting implementation was subsequently updated to use stored
attendance and assessment records. Attendance rates use the latest
non-deleted mark per learner, batch and date; empty denominators are reported
as unavailable rather than estimated. At-risk counts follow the app's
attendance rules and exclude sessions before learner enrollment. Batch,
village, volunteer and assessment summaries are derived from saved records.
Static insight output is no longer served by the API. Historical trend
reporting remains unavailable.

Follow-up verification: **29 backend tests passed**, **22 frontend tests
passed**, and the TypeScript-checked production frontend build passed. Lint
completed with existing React hook/effect warnings. The build still reports a
large JavaScript chunk (about 1,012 kB), and no browser-level offline, mobile,
multi-device, or backup-restore validation was performed. These results do
not resolve the production blockers above; deployment remains **not ready**.

## Phase 4 follow-up: structured starter curriculum

The client now contains five offline lessons covering the existing literacy
levels, localized in English, Kannada, and Hindi. Each has a learning goal,
guided examples, and a three-question knowledge check. Lesson attempts are
stored separately from official milestone assessments, remain append-only, and
do not change a learner's official level. The sync API validates published
lesson IDs and complete answers, computes scores server-side, and applies the
existing village authorization rules to both pushes and pulls.

The browser's IndexedDB schema was extended with a versioned lesson-attempt
store; server development/test schema creation includes the new table. The
repository still has no production migration framework. A reviewed migration
and deployment order (backend before the updated PWA) are required before
using this feature against an existing production database. The content is a
starter set and has not been reviewed by local literacy educators. Browser,
device, and real-world usability testing remain outstanding.

Verification: **31 backend tests passed**, **25 frontend tests passed**, and
the TypeScript-checked production build passed. Lint succeeded with the
repository's existing React hook/effect warnings and no new lesson-page
warnings. The lesson page is split into a 24.46 kB chunk; the existing main
bundle remains about 1,019 kB and still exceeds Vite's 500 kB warning
threshold. These checks do not change the overall deployment status.

## Database reliability follow-up (2026-11-03)

The migration and SQLite recovery blockers above are historical findings from
before this follow-up. The backend now has an explicit, checksummed migration
ledger and migration command (`server/migrate.py`), and the API refuses to
start against a missing or mismatched migration ledger. The migration baseline
creates missing core tables without deleting existing rows; lesson-attempt and
AI-consent changes are applied as subsequent migrations. `server/db_admin.py`
provides a consistent SQLite online backup and a staged, integrity-checked
restore. Replacing an existing database requires an explicit flag and creates a
pre-restore safety backup.

Verification on disposable databases: **7 database migration/backup/restore
tests passed**; the complete backend and database-operation test command
reported **47 passed**. The migration, backup, repeat-run, replacement guard,
and restore CLI workflow also passed against a throwaway SQLite database.
`server/literacy.db` was not migrated, backed up, restored, or otherwise changed
for this implementation.

These commands do not schedule backups, copy them off-host, encrypt backup
storage, or verify a production recovery point. The backup/restore tool
supports file-backed SQLite only. Production backup retention, access control,
off-host storage, and recovery drills remain deployment responsibilities; the
overall production-readiness status is still **not ready for deployment**.
# Assignment workflow status

Assignment creation, learner quiz delivery, server-side scoring, and scoped CSV
exports are implemented. Publishing requires connectivity. Learners can cache
questions, save answer drafts locally, and queue completed submissions for a
later retry. The queued submission path has not been validated through browser
restarts, multiple devices, or real-device connectivity changes. Treat quiz
results as development functionality until those checks and the broader
production readiness items in this report are addressed.

# Vercel deployment configuration

The repository root `vercel.json` defines a Vercel Services project with
`client` (Vite) exposed at `/` and `server` (FastAPI, `main:app`) exposed under
`/api/*`. In production, API docs and OpenAPI are available at `/api/docs` and
`/api/openapi.json` so they follow the API route. The API currently uses
same-origin relative browser requests, so no service-to-service binding is
needed. Do not deploy `server/literacy.db` as a
database: Vercel Functions have a read-only filesystem except for temporary
scratch storage. Configure a persistent PostgreSQL database through
`DATABASE_URL`, add/use a PostgreSQL SQLAlchemy driver, apply the versioned
migrations to that database before API traffic, and use synthetic data only
until the production security and recovery gaps are addressed. Vercel Services
are currently documented as beta; confirm availability for the chosen team.

## Demo deployment hardening (2026-12-08)

The backend accepts managed PostgreSQL URLs through Psycopg 3. A Neon database
has been migrated and seeded with synthetic records, but the deployed API login
has not yet been verified. A Windows-to-Linux line-ending checksum mismatch in
the migration ledger was observed; a portability fix is prepared locally but
has not yet been deployed. The tracked local SQLite
database and Python bytecode are being removed from the current Git deployment
tree and ignored for future changes; this does not erase older copies from Git
history. Demo seeding now requires environment-provided passwords and creates a
linked learner demo account. The browser no longer ships quick-fill demo
passwords. Seed only a brand-new disposable hosted database with synthetic
records. Do not use real learner information.
