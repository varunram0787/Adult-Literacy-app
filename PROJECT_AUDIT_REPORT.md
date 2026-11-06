# Adult Literacy App — Evidence-Based Project Audit

**Audit scope:** Current repository state, README requirements, historical reports, source, schema, tests, and limited local runtime checks.
**Project verdict:** **Partially functional application**
**Overall completion:** **52% (26.5 / 51 checklist points)**
**Deployment verdict:** **Not ready for deployment**

## 1. Executive summary

The repository is more than a login-page mockup. It contains a React PWA, a FastAPI backend, offline client storage and synchronization, learner and batch workflows, attendance and official assessments, a five-lesson starter curriculum, record-derived analytics, CSV exports, and an optional server-side OpenAI integration.

The core implementation has meaningful automated test coverage. During this audit, the existing backend and frontend suites, frontend production build, lint, dependency checks, and API health endpoint were verified. The backend reports healthy, and a live browser check confirmed the login screen, the limited public guest-practice route, and redirection from a protected admin route when unauthenticated.

That evidence does **not** establish a complete operational application. No valid user credentials were available or used to exercise authenticated workflows. Frontend tests largely exercise client logic with mocks rather than a real browser connected to the running backend. Actual offline/device recovery, multi-device synchronization, live AI provider calls, database restore, and deployment were not tested. Admin and volunteer accounts have no registration or provisioning UI/API, the app has no learner login, and the curriculum cannot be managed in the application.

**Do not use this repository with real learner data or deploy it publicly yet.** The most consequential remaining issues are the missing production migration and recovery process, absent login throttling, a volunteer batch flow that can queue permanently rejected changes, and client-controlled attribution and assessment-level fields.

## 2. Scope and method

- Read the complete `README.md`, `report.txt`, and relevant `docs/` reports and specifications. Historical claims were treated as context, not proof.
- Inspected frontend routes, pages, state/storage, PWA configuration, synchronization, backend routes, authorization, AI service, database models, migrations, seed behavior, and test files.
- Inspected the local SQLite schema using a read-only connection; no learner records were read.
- Ran or reviewed safe automated checks using the existing environment. No dependencies were installed or upgraded, no source/configuration files were changed, and no production deployment or live AI request was attempted.
- Opened the already-running local frontend and inspected the unauthenticated login, guest practice, and protected-route behavior. Queried the local API health endpoint and route list.
- The worktree contained extensive pre-existing modifications and untracked files before this report was created. Those changes were not reverted or altered. This audit adds only this report.

## 3. Project overview and technology

### Purpose and users

The README describes an offline-first literacy-program tracker for field volunteers working in rural or remote communities. Its intended operational users are **administrators and volunteers**. Learners can participate in volunteer-led and handover practice, but there is no learner account role or learner sign-in flow.

### Stack

| Area | Implementation |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| PWA/offline | `vite-plugin-pwa`/Workbox, Dexie and browser IndexedDB |
| UI/data libraries | React Router, i18next, Recharts, Zod, UUID |
| Backend | FastAPI, Pydantic, SQLAlchemy, Uvicorn |
| Authentication | bcrypt password hashes; PyJWT HS256 bearer tokens |
| Database | SQLite by default; `DATABASE_URL` can select another SQLAlchemy database |
| AI integration | Optional server-side OpenAI Chat Completions client; defaults to `gpt-4o-mini` |
| Tests | pytest, Vitest; TypeScript check and Vite production build |

### Architecture and data flow

The browser stores learner/program records in a shared Dexie database and queues mutations in an outbox. The frontend calls `/api/sync/push` and `/api/sync/pull`; the backend validates records, applies role/village checks, writes SQLAlchemy models, and returns cursor-based changes. Analytics can be calculated from local records for offline display, while the admin export buttons call backend CSV endpoints. AI requests go to the backend and require recorded consent; no provider call is made directly from the browser.

The PWA precaches build assets. The inspected Workbox configuration does not define an API runtime cache. This is a safer account-data posture than a shared API cache, but it does not prove offline workflows or service-worker behavior work on supported devices.

## 4. Completion scoring

The README and requested phase scope were decomposed into **51 distinct surface-level requirements**. A requirement was not counted twice merely because it appears in more than one historical phase: frontend screens, server behavior, persistence, full-stack integration, validation/testing, and documentation are separate criteria.

Scoring follows the requested formula:

- **COMPLETED** = 1 point
- **PARTIALLY COMPLETED** = 0.5 points
- **IMPLEMENTED BUT UNVERIFIED** = 0.5 points
- **NOT IMPLEMENTED** = 0 points
- **BROKEN** = 0 points

| Category | Completed | Partial / unverified | Missing | Broken | Points | Completion |
|---|---:|---:|---:|---:|---:|---:|
| Frontend | 1 | 10 | 0 | 0 | 6 / 11 | 55% |
| Backend | 5 | 5 | 0 | 0 | 7.5 / 10 | 75% |
| Database | 1 | 3 | 3 | 0 | 2.5 / 7 | 36% |
| API and end-to-end integration | 0 | 7 | 1 | 1 | 3.5 / 9 | 39% |
| Testing and validation | 4 | 1 | 3 | 0 | 4.5 / 8 | 56% |
| Documentation | 0 | 5 | 1 | 0 | 2.5 / 6 | 42% |
| **Total** | **11** | **31** | **8** | **1** | **26.5 / 51** | **52%** |

**Counts:** 11 completed, 31 partially completed or implemented-but-unverified, 8 not implemented, 1 broken. The broken item is the volunteer batch/village synchronization path described below.

**Verification percentage: 45% (23 / 51 requirements).** This is the share of checklist items with at least one representative automated assertion or direct local runtime/schema check. It is not test coverage and does not mean each item is fully verified. In particular, **the end-to-end integration category has no complete authenticated frontend-to-running-backend workflow verification**. Mocked tests, code inspection, and a healthy endpoint do not substitute for field, device, or deployment validation.

### Checklist and evidence

| ID | Requirement assessed | Status | Evidence and limitation |
|---|---|---|---|
| F1 | Login UI and protected route behavior | PARTIALLY COMPLETED | Login screen renders; direct unauthenticated `/admin` navigation returned to `/login`. No valid-user browser login was performed. See `client/src/App.tsx`, `client/src/pages/LoginScreen.tsx`. |
| F2 | Public learner practice | COMPLETED | Browser verified `/guest` exposes local-only letter, word, and number audio-practice cards, and explicitly says it does not save or sync learner records. See `client/src/pages/GuestPracticePage.tsx`. |
| F3 | Learner registration and editing UI | PARTIALLY COMPLETED | Form, local persistence, and outbox code exist; authenticated end-to-end registration was not run. See `client/src/pages/LearnersPage.tsx`. |
| F4 | Batch management UI | PARTIALLY COMPLETED | Local create/edit/delete flows exist; volunteer village assignment is not constrained by the form. See `client/src/pages/BatchesPage.tsx`. |
| F5 | Attendance UI | PARTIALLY COMPLETED | Attendance page and local event/outbox flow exist; no real user/device workflow was exercised. See `client/src/pages/AttendancePage.tsx`. |
| F6 | Official assessment UI | PARTIALLY COMPLETED | Assessment form exists; full authenticated submission and official level behavior were not browser-verified. See `client/src/pages/AssessmentsPage.tsx`. |
| F7 | Lesson and quiz UI | PARTIALLY COMPLETED | Five localized starter lessons and lesson-progress tests exist; no browser/device lesson session was completed in this audit. See `client/src/pages/LessonsPage.tsx`, `client/src/data/`. |
| F8 | Progress, dropout-risk, and outreach UI | PARTIALLY COMPLETED | Local risk logic and outreach pages exist; unit tests cover risk rules, but actual outreach workflow was not exercised. See `client/src/services/dropoutRisk.ts`, `client/src/pages/OutreachPage.tsx`. |
| F9 | Admin dashboard and charts | PARTIALLY COMPLETED | Dashboard and local analytics calculation exist; no authenticated dashboard was inspected live. See `client/src/pages/AdminDashboardPage.tsx`, `client/src/services/analytics.ts`. |
| F10 | CSV export controls | PARTIALLY COMPLETED | UI calls backend learner/attendance exports; backend tests cover exports, but the live browser download path was not exercised. |
| F11 | Multilingual, mobile, accessibility, and error UX | PARTIALLY COMPLETED | English, Kannada, and Hindi resources exist; some UI strings are hardcoded. No device-size, assistive-technology, or field usability test was performed. |
| B1 | Password hashing and expiring JWT authentication | COMPLETED | bcrypt cost 12; required JWT secret; HS256 with seven-day expiry; authentication tests pass. See `server/auth.py`, `server/main.py`. |
| B2 | Admin/volunteer authorization and village isolation | COMPLETED | Admin dependency protects admin analytics/exports; sync and AI code enforce assigned-village scope; backend tests cover denied access and isolation. See `server/analytics.py`, `server/sync.py`, `server/ai_routes.py`. |
| B3 | API validation and request limits | PARTIALLY COMPLETED | Pydantic validates entity fields and scores, but push item count/request body are not capped at the schema level; some strings and identifiers have no explicit maximum. See `server/sync.py`. |
| B4 | Cursor sync, idempotency, acknowledgements, retry behavior | PARTIALLY COMPLETED | Per-operation transactions, idempotency fingerprints, acknowledgements, bounded client batches, retry/backoff, and failure retention are implemented and tested. Real multi-device and restart behavior remains unverified. |
| B5 | Learner/batch conflict merging | PARTIALLY COMPLETED | Field timestamp merge logic and unit tests exist; no concurrent real-device conflict test was performed. See `client/src/services/mergeLogic.ts`, `server/sync.py`. |
| B6 | Stored-record analytics and risk calculations | COMPLETED | Server and client analytics use persisted attendance/assessment records; no-data attendance is unavailable rather than fabricated. Tests cover latest marks and enrollment-date behavior. See `server/analytics.py`. |
| B7 | CSV export safety | COMPLETED | Exports cover learners and attendance; spreadsheet formula prefixes are neutralized and tested. |
| B8 | Published lesson validation and server-side scoring | COMPLETED | The server grades the published lesson answer set and stores attempts separately from official assessment results; tests cover grading, invalid answers, and village scoping. |
| B9 | Consent-gated AI service | PARTIALLY COMPLETED | Server-side provider client, timeout, response validation, rate limiting, minimization, and mocked failure tests exist. Feature defaults off; no live provider call was made. |
| B10 | Health, CORS, no-store responses, production startup controls | PARTIALLY COMPLETED | `/api/health` returned healthy; production CORS/schema guards exist. No production proxy, TLS, hosting, or operational monitoring was verified. |
| D1 | Persistent entities and offline schema | COMPLETED | SQLAlchemy models and Dexie stores exist for users, learners, batches, attendance, assessments, attempts, consent, outreach, cache, outbox, and metadata. |
| D2 | Referential integrity and relationships | NOT IMPLEMENTED | Models declare no foreign-key constraints or ORM relationships; read-only inspection of the local database found zero foreign keys across its tables. |
| D3 | Indexes and database constraints | PARTIALLY COMPLETED | Several primary/unique/index declarations exist, including attendance batch/date; there is no comprehensive integrity/index strategy. |
| D4 | Server database persistence | PARTIALLY COMPLETED | ORM writes and isolated temporary-database tests exist; production database behavior and concurrency were not validated. |
| D5 | IndexedDB/outbox durable transaction | PARTIALLY COMPLETED | `writeWithOutbox` uses a Dexie transaction; most client sync tests mock the DB and do not prove browser IndexedDB restart recovery. |
| D6 | Safe, versioned schema migrations | NOT IMPLEMENTED | Only two additive SQL files exist (`server/migrations/0001_lesson_attempts.sql`, `0002_ai_consent_events.sql`); no migration runner, schema versioning, or rollback process exists. |
| D7 | Backup, restore, retention, recovery objectives | NOT IMPLEMENTED | No automated backup/retention or tested restore procedure was found. |
| I1 | Browser login to backend auth flow | PARTIALLY COMPLETED | Login API and frontend auth exist, and backend login tests pass; no authenticated browser session was exercised. |
| I2 | Frontend sync against running backend | PARTIALLY COMPLETED | Client/server contracts and separate tests exist; browser tests use mocks and no authenticated real frontend-to-backend sync was performed. |
| I3 | Volunteer batch creation respects village scope without losing usability | BROKEN | `BatchesPage` accepts arbitrary village values, while server scope validation rejects out-of-village operations as permanent errors. The local outbox can therefore retain an operation the volunteer cannot successfully sync. |
| I4 | Learner and attendance full-stack workflows | PARTIALLY COMPLETED | Frontend pages, API sync entities, validation, and server persistence exist; complete browser-to-database-to-pull workflows were not verified. |
| I5 | Official assessment and lesson-attempt full-stack workflows | PARTIALLY COMPLETED | Server validation and lesson grading are tested; the full frontend submission/retrieval workflow was not run. |
| I6 | Analytics and exports from dashboard through API | PARTIALLY COMPLETED | Admin routes and UI exist; backend tests pass, but authenticated browser interaction and export download were not checked. |
| I7 | AI requests through a live provider | IMPLEMENTED BUT UNVERIFIED | Provider code is present and unit tests mock responses/failures. No live OpenAI call or production key/configuration was used. |
| I8 | AI translation of lessons and offline translation cache | NOT IMPLEMENTED | Static lesson content is translated into English, Kannada, and Hindi; no AI translation endpoint or translation review/cache workflow exists. |
| I9 | Production frontend/backend deployment integration | PARTIALLY COMPLETED | Environment-based database, origins, and API configuration are present; no deployment artifacts, reverse proxy, TLS, production hosting, or rollback were exercised. |
| T1 | Backend automated suite | COMPLETED | `python -m pytest test_backend.py -q` from `server`: **40 passed**, 80 warnings, using the test suite’s isolated temporary SQLite database. |
| T2 | Frontend automated suite | COMPLETED | `npm test` from `client`: **30 passed**, 8 test files. |
| T3 | Type-check and production frontend build | COMPLETED | `npm run build` from `client` passed; bundle-size warning remains. |
| T4 | Lint/static analysis | PARTIALLY COMPLETED | `npm run lint` exited 0 with React effect/dependency warnings. |
| T5 | Local API health and route availability | COMPLETED | `GET http://127.0.0.1:8000/api/health` returned healthy; OpenAPI listed auth, sync, admin analytics/export, and AI routes. |
| T6 | Authenticated browser end-to-end test suite | NOT IMPLEMENTED | No browser E2E suite was found; protected flows were not exercised with an authenticated account. |
| T7 | Real offline, restart, low-bandwidth, and multi-device validation | NOT IMPLEMENTED | Unit/mocked tests are not a substitute for browser/device/network testing; none was performed. |
| T8 | Live AI, production database restore, and deployment verification | NOT IMPLEMENTED | These were deliberately not attempted; no real provider call, restore, or deployment was performed. |
| DOC1 | README overview and feature documentation | PARTIALLY COMPLETED | Overview is useful and states important limits, but it does not fully specify missing admin provisioning, account model, or end-to-end validation. |
| DOC2 | Setup and environment documentation | PARTIALLY COMPLETED | README explains local startup and required secret/origins; no `.env.example` was found and several deployment variables/processes need an operator-ready guide. |
| DOC3 | API and architecture documentation | PARTIALLY COMPLETED | `docs/api.md` and `docs/architecture.md` exist; documentation must be continuously checked against actual source and production deployment is not documented end to end. |
| DOC4 | Production-readiness documentation | PARTIALLY COMPLETED | `docs/production-readiness.md` correctly retains “Not ready for deployment,” but is a historical audit, not a deployment/migration/restore runbook. |
| DOC5 | Migration, backup, monitoring, and recovery runbooks | NOT IMPLEMENTED | No complete tested operator procedures were found. |
| DOC6 | Historical phase status consistency | PARTIALLY COMPLETED | Historical reports have differing test counts and phase scopes; previous “complete” labels are not evidence of full production or field verification. |

## 5. README requirements and feature reality

| README promise | Current implementation | Assessment |
|---|---|---|
| Offline-first volunteer authentication | Online login, local credential verification/session handling, protected routes | Partial: no self-registration, no admin provisioning UI, seven-day JWT, no login throttling; browser login not tested. |
| Learner and batch management | Local forms and outbox-backed sync entities | Partial: no live workflow verification; volunteer batch village field can produce permanently rejected sync data. |
| Attendance and official assessment | Local event/assessment records, sync validation, database persistence | Partial: actor labels and official level fields are client-controlled; no authenticated end-to-end test. |
| Learning content and progress | Five static starter lessons in three languages, separate lesson attempts, server scoring | Partial: not a comprehensive or educator-reviewed curriculum; no content authoring/admin workflow; no learner account. |
| Dropout-risk flags and outreach | Rule-based local risk calculation, outreach page and saved records | Partial: code and unit tests exist; field effectiveness and real offline persistence were not validated. |
| Admin analytics and CSV | Record-derived metrics and learner/attendance exports | Partial: historical trends/filters are limited or absent; no authenticated browser export test. |
| AI assistance | Optional server-side OpenAI analysis, feedback, and volunteer assistant | Implemented but unverified: disabled unless configured; mocked tests only; consent is a recorded volunteer attestation, not independently verified learner consent. |
| Multilingual support | Static English/Kannada/Hindi UI and lesson resources | Partial: translation resources exist but some UI text is hardcoded; no AI translation feature. |
| PWA/offline operation | Workbox asset precache, IndexedDB and outbox logic | Partial: offline designs and unit tests exist; install, offline launch, refresh recovery, sync interruption, and Android device behavior remain unverified. |

## 6. Verification of the six phases

| Phase | Current status | Evidence-based assessment |
|---|---|---|
| 1 — Backend security | **Partially complete** | bcrypt, required 32-character JWT secret, seven-day HS256 tokens, role checks, village restrictions, validation, CORS constraints, and no-store API responses are present. No login throttling, token revocation, complete audit-identity binding, or production security verification. |
| 2 — Offline sync reliability | **Partially complete** | Outbox, cursor pull/push, per-operation acknowledgement, idempotency fingerprints, retry/backoff, append-only records, and field-level merging have tests. Actual browser/device restarts, poor-network operation, and multi-device concurrency remain unverified. |
| 3 — Real analytics/reporting | **Largely implemented; not fully complete** | Server and client analytics derive from stored events; CSV exports and formula neutralization are tested. Historical trends and robust filtering are missing/limited; no live authenticated admin dashboard session was tested. |
| 4 — Structured literacy learning | **Starter implementation; incomplete** | Five localized lessons, objectives/examples/quizzes, server grading, append-only attempts, and separate official assessments exist. Content is limited and not externally reviewed; no admin content management, learner account, or real-world learning validation. |
| 5 — AI integration | **Provider code implemented; integration unverified** | OpenAI client is server-side, opt-in, structured-output validated, timed, rate-limited per process, consent-gated, and tested with mocks. No live provider request. No AI lesson translation; assessment responses are not persisted as answer-level data, so feedback cannot diagnose a particular wrong answer. |
| 6 — Production readiness | **Not complete; not ready** | Health, CORS, secret, and startup controls exist, but migrations, foreign keys, backups/restores, login throttling, deployment configuration, monitoring, full E2E, real-device tests, and recovery procedures remain unresolved. |

## 7. Frontend assessment

- **Routing:** Login is the default unauthenticated page; protected routes redirect an unauthenticated browser to login. `/guest` is a deliberate exception and exposes only static, local-only audio practice. It does not create an account or unlock server data.
- **Roles:** Admin and volunteer distinctions exist; no learner role/account, public sign-up, or in-app admin account/volunteer provisioning was found. Users must be provisioned outside the normal UI (the seed script is for guarded development data).
- **Forms:** Learner, batch, attendance, assessment, and outreach UI is present. Zod and server-side Pydantic validation are used in relevant paths. No authenticated browser form submission was performed.
- **State and persistence:** Dexie/IndexedDB is the offline record store; mutations are queued with data writes in Dexie transactions. No browser-level test verified actual persistence through process termination/restart.
- **Synchronization UX:** Status and manual sync exist; client logic retains failed operations and avoids automatic retry of permanent errors. A volunteer can still generate an unrecoverable permanent batch operation by entering an out-of-scope village; the UI does not prevent that input.
- **Lessons:** The app has five starter lessons (one per level), localized content and short checks. This is a bounded starter curriculum, not a full adult-literacy program.
- **Analytics:** Admin screen has charts and local data calculation; exports call backend endpoints. No authenticated dashboard was inspected due lack of credentials.
- **UX/accessibility:** There are large-touch controls and translated resources. Hardcoded strings remain, and responsive, keyboard, screen-reader, literacy/usability, low-bandwidth, and affordable-device validation were not performed.
- **Bundle:** Production build succeeds but reports a main JavaScript chunk of approximately **876 kB**, above Vite’s 500 kB warning threshold. No code splitting/performance profiling was done in this audit.

## 8. Backend, API, and security assessment

### Authentication and authorization

- `server/auth.py` requires `JWT_SECRET_KEY` and rejects values shorter than 32 characters. Password hashes use bcrypt with 12 rounds. JWTs use HS256 and expire after seven days.
- There is no `/register` or account-provisioning route in the live route list; `/api/auth/login` and `/api/auth/me` are the auth routes. Self-service sign-up without credentials is not implemented. Guest practice is not authenticated access to program records.
- Admin dependencies protect `/api/admin/analytics` and the CSV endpoints. Sync and AI endpoints enforce authenticated user and village scope; backend tests include missing/invalid/expired token, admin-role, and village restrictions.
- No login throttling/lockout was found. There is no refresh or server-side revocation endpoint; a stateless token remains usable until expiry if stolen.

### Input, integrity, and attribution

- Pydantic validates supported record types, enumerated values, score ranges, dates, and several string fields. SQLAlchemy ORM queries are used for persisted queries; no user-controlled raw SQL construction was identified.
- The sync request has no explicit maximum item count or overall body-size limit in its request schema. Some fields, including record IDs, free-form actor values, and some notes, lack comprehensive bounds. This increases resource-abuse risk if exposed without upstream limits.
- Attendance `markedBy`, official-assessment `assessedBy`, and outreach `loggedBy` are accepted from the client payload and persisted. They are not replaced with the authenticated user identity. An authenticated client can therefore submit misleading attribution. Lesson-attempt `submittedBy` is overwritten server-side, and AI consent `consentedBy` is also server-derived; those are safer patterns to apply consistently.
- Assessment validation checks that `totalScore` equals the sum of five skill scores, but accepts client-supplied `computedLevel` (and optional milestone label) within type/range validation. The server does not independently derive the official level from the score before storing it. This creates a data-integrity risk for official progress reporting.
- Learner names, optional phone numbers, notes, and assessment records are stored in IndexedDB. Password verifiers are locally derived, but the full learner database is not encrypted at rest by the browser app. Shared-device access and browser-profile protection must be part of deployment policy.

### API, errors, CORS, and logs

The live API route list includes:

- `POST /api/auth/login`, `GET /api/auth/me`
- `POST /api/sync/push`, `GET /api/sync/pull`
- `GET /api/admin/analytics`, `GET /api/admin/export/learners.csv`, `GET /api/admin/export/attendance.csv`
- AI analysis, feedback, and volunteer assistant routes under `/api/ai`
- `GET /api/health`

CORS is origin-allowlisted; production mode requires explicit HTTPS origins and rejects wildcard origins. API responses are marked `Cache-Control: no-store`. Health checks execute a database `SELECT 1` and return a generic database failure response. Sync logs include operation identifiers on server errors; no evidence of logging passwords, bearer tokens, or prompt payloads was found in the inspected paths.

No file upload functionality was found. React renders the inspected content without identified unsafe HTML insertion. No SQL injection or confirmed XSS issue was identified from the reviewed implementation; this is a code inspection finding, not a penetration test.

### AI privacy and safety

- Provider key is read from backend `OPENAI_API_KEY`; no frontend key was found. AI is disabled unless explicitly enabled/configured.
- The service uses a timeout and structured model validation. Routes check the learner belongs to the volunteer’s authorized village, require a recorded consent event, and constrain recommendations to existing curriculum IDs.
- Provider prompts are minimized and omit names, contact details, village, notes, and raw response text. The local response cache is per user and learner and is not synchronized.
- Rate limiting is process-local; multiple worker processes or restarts do not share counters. This is not a robust production-wide quota.
- Consent is represented by a volunteer-recorded event; the software cannot verify that the learner personally understood or granted consent.
- No live provider call was made, so credentials, provider availability, real latency/rate-limit behavior, output quality, and real-world privacy settings remain unverified.

## 9. Database assessment

### Current schema

SQLAlchemy models cover `users`, `learners`, `batches`, `attendance_events`, `assessments`, `lesson_attempts`, `ai_consent_events`, `outreach_logs`, `processed_sync_operations`, and `sync_cursor_tracker`. The frontend also has IndexedDB stores for local records, the outbox, metadata, and an AI response cache.

The local database was inspected read-only. It contains indexes, but **zero foreign keys** across its tables. The ORM models also declare no foreign-key constraints/relationships. Application-level checks verify some learner/batch consistency, but database constraints do not enforce it.

### Schema change and production data reliability

- Default storage is `sqlite:///./literacy.db`; `pool_pre_ping` and SQLite timeout are configured. `DATABASE_URL` permits selecting another SQLAlchemy database, but no production database target was configured or tested.
- Development startup can call `Base.metadata.create_all`; production defaults this off. `create_all()` is not a migration system and does not upgrade existing tables.
- Two standalone additive SQL scripts exist for lesson attempts and AI consent. No migration runner, applied-version tracking, rollback, or safe operator procedure was found.
- No automated backup, retention policy, restore verification, or recovery point/time objective was found.
- `seed.py` refuses destructive replacement by default and refuses seeding in production; replacing a populated non-production database requires `ALLOW_DESTRUCTIVE_SEED=true`. It still contains delete-and-reseed behavior and must never be enabled against real data.
- The 40 backend tests use an isolated temporary database. The audit did not modify, reset, seed, or read learner rows from the pre-existing development database.

## 10. Testing and dependency results

| Check | Result |
|---|---|
| Backend: `python -m pytest test_backend.py -q` (from `server`) | **40 passed**, 80 warnings; temporary test database |
| Frontend: `npm test` (from `client`) | **30 passed**, 8 test files |
| Frontend typecheck + production build: `npm run build` | **Passed**; large chunk warning (~876 kB main JS) |
| Frontend lint: `npm run lint` | **Exit 0**; React effect/dependency warnings remain |
| Python dependency consistency: `pip check` | **No broken requirements found** |
| Python dependency audit: `pip-audit -r server/requirements.txt` | **No known vulnerabilities found** |
| Full frontend dependency audit: `npm audit --json` | **12 advisories: 9 moderate, 3 low; no high/critical reported**; advisories are in transitive development/build/PWA tooling |
| Production dependency audit: `npm audit --omit=dev --json` | **0 production dependency vulnerabilities reported** |
| API runtime health | **Healthy** at `127.0.0.1:8000` during the check |
| Browser runtime | Login UI rendered; guest route limited as stated; unauthenticated `/admin` redirected to login |

The suggested npm remediation path includes a breaking `vite-plugin-pwa` downgrade to 1.1.0; dependencies were not changed. Review each advisory and compatibility implications before acting. The dependency audit is not a substitute for an application security assessment.

### Not tested

- Valid credential login in a browser, admin/volunteer workflows, or actual export download.
- Real network-disconnection and restoration, browser restart, offline install/launch, multi-device concurrency, or low-bandwidth/mobile behavior.
- Live OpenAI request or actual provider account/rate-limit behavior.
- Production database migration, backup restore, load, or deployment/rollback.
- Real participant usability, curriculum quality, learner consent, or village pilot.

## 11. Prioritized issues

### Critical before real learner data / production

1. **No production migration and recovery system.** Existing databases cannot be safely evolved through a managed, versioned procedure, and backup restoration is unproven.
   **Evidence:** `server/database.py`, `server/main.py`, two one-off SQL scripts; no backup/restore procedure.
   **Why it matters:** A schema change or host/database failure can strand or lose learner records.
   **Recommendation:** Adopt a migration runner, schema versioning, reviewed forward migrations and backups/restores in disposable environments before rollout.
   **Dependencies:** Choose production database and define migration ownership. **Complexity: High.**

2. **No tested real-device/offline recovery workflow.** Unit tests do not establish PWA install, IndexedDB durability, device restart recovery, or multi-device conflict behavior.
   **Evidence:** `client/src/tests/*` use unit tests/mocks; no E2E/device suite or field test evidence.
   **Why it matters:** Offline data loss is a core product risk.
   **Recommendation:** Add browser E2E and controlled Android/iOS device matrix with airplane-mode, restart, reconnection, duplicate, and conflict scenarios before collecting real data.
   **Dependencies:** Stable test accounts and disposable test database. **Complexity: High.**

### High priority

3. **No login throttling or shared quota enforcement.** Password guessing and repeated expensive endpoints are not bounded at a shared backend/proxy layer.
   **Evidence:** `server/main.py` login handler has no limiter; AI limits are process-local in `server/ai_service.py`.
   **Recommendation:** Add shared, production-appropriate login and API limits; test correct status/retry behavior and ensure limits work across workers. **Complexity: Medium.**

4. **Volunteer batch form can queue permanently rejected data.** The form accepts arbitrary village text; backend correctly rejects out-of-scope pushes, and the client marks authorization failures permanent.
   **Evidence:** `client/src/pages/BatchesPage.tsx`, `_validate_push_scope` in `server/sync.py`, permanent-error handling in `client/src/services/syncManager.ts`.
   **Recommendation:** Restrict volunteer village choice to assigned village in the UI and validate before enqueue; preserve admin’s intended multi-village behavior. **Complexity: Small.**

5. **Official record attribution is client-controlled.** Attendance, assessment, and outreach actor fields are persisted from payload.
   **Evidence:** `AttendancePayload`, `AssessmentPayload`, `OutreachPayload` and `_apply_push_item` in `server/sync.py`.
   **Recommendation:** Derive actor identity from authenticated user on the server; preserve any display label separately if needed. **Complexity: Small.**

6. **Official assessment level is not recomputed server-side.** Sum is checked, but `computedLevel` and milestone label are accepted from client.
   **Evidence:** `AssessmentPayload.validate_total_score` in `server/sync.py`; persisted directly in `_apply_push_item`.
   **Recommendation:** Make existing assessment rules authoritative on the server and test boundary scores, without altering historical records. **Complexity: Medium.**

7. **No account provisioning workflow.** There is no registration/admin volunteer-management endpoint in the route list; demo seeding is not a production provisioning process.
   **Evidence:** `server/main.py`, OpenAPI route inventory, `server/seed.py`.
   **Recommendation:** Define an authorized, auditable admin account lifecycle and documented bootstrap process. No learner login should be assumed without a product requirement. **Complexity: Medium.**

### Medium priority

8. **Sync request/resource bounds are incomplete.** Push request item lists and some string fields have no explicit upper bounds.
   **Recommendation:** Bound request body, batch item count, identifiers and field sizes at app and trusted ingress layers; reject with clear errors. **Complexity: Medium.**

9. **Database referential integrity is application-only.** No foreign keys/relationships exist in the schema.
   **Recommendation:** Design staged constraints and data validation as part of a reviewed migration; never add constraints blindly to existing data. **Complexity: High.**

10. **AI rate limit/consent lifecycle needs operational hardening.** Limits are in-memory and consent is a volunteer attestation.
    **Recommendation:** Use a shared quota mechanism and a documented consent process, including withdrawal behavior and retention rules. **Complexity: Medium.**

11. **Starter curriculum and management are limited.** Five lessons exist; there is no in-app content authoring/publishing workflow or educator review evidence.
    **Recommendation:** Have local literacy educators review content and define versioning/publishing before expanding the curriculum. **Complexity: Medium.**

12. **Performance and localization polish remain.** Main bundle exceeds 500 kB warning; some strings are hardcoded.
    **Recommendation:** Measure on target low-cost devices, split only where beneficial, and complete a localization/accessibility review. **Complexity: Medium.**

### Optional improvements

- Add historical analytics trends and user-selected filters if required by program operators.
- Add admin tools for curriculum publication and learner assignment after access/approval workflows are defined.
- Add AI translation only after translation review, consent, offline caching, and supported-language requirements are clear.
- Add richer monitoring dashboards only after basic health/error/sync-failure visibility and privacy-safe logging are in place.

## 12. Corrected implementation roadmap

The following order is based on current evidence, not the historic phase labels. No changes were made as part of this audit.

### Phase A — Critical fixes

| Priority / complexity | Task and acceptance criteria | Relevant files / dependency |
|---|---|---|
| Critical / High | Add versioned migrations for current schema and document forward-only/rollback policy. Verify upgrades on a copy of each supported existing schema; prove learner rows are preserved. | `server/models.py`, `server/database.py`, `server/main.py`, `server/migrations/`; choose production DB first. |
| Critical / High | Establish automated encrypted backups, retention, and restore drills. Acceptance: restore a backup to an isolated database and reconcile documented recovery objectives. | Deployment/operations configuration and docs; requires selected host/database. |
| High / Medium | Enforce assigned village in volunteer batch UI before local enqueue, while keeping admin scope correct. Acceptance: volunteer cannot create/edit a batch outside assignment; no permanent rejected outbox entry. | `client/src/pages/BatchesPage.tsx`, `server/sync.py`, sync tests. |
| High / Small | Derive attendance, assessment, and outreach attribution from the authenticated user; server-test payload spoofing is ignored/rejected. | `server/sync.py`, `server/test_backend.py`. |
| High / Medium | Recompute official assessment level/milestone using server-owned rules. Acceptance: forged level/milestone values never affect persisted official results. | `server/sync.py`, assessment rules/page, tests. |
| High / Medium | Add shared login/API throttling and request-size limits. Acceptance: limits apply across workers; safe errors and recovery verified. | `server/main.py`, `server/auth.py`, `server/sync.py`, deployment ingress. |

### Phase B — Missing core features

| Priority / complexity | Task and acceptance criteria | Relevant files / dependency |
|---|---|---|
| High / Medium | Define and implement admin-managed volunteer account provisioning. Acceptance: authorized admin can create/disable accounts with auditability; no public unrestricted signup. | `server/main.py`, `server/models.py`, admin UI/routes, docs. |
| High / Medium | Complete village-aware batch and learner workflows. Acceptance: validation prevents mismatched village/batch assignments before any mutation is queued. | `client/src/pages/LearnersPage.tsx`, `BatchesPage.tsx`, `server/sync.py`. |
| Medium / Medium | Expand literacy content only after educator review and define lesson/content versioning. Acceptance: published lessons have objectives, accessible activities, answer keys, language review, and offline behavior. | `client/src/data/`, `server/curriculum.py`, lesson UI/API. |
| Medium / Medium | Define analytics filters/history from operator needs. Acceptance: every displayed value has a documented calculation and reproducible test. | `server/analytics.py`, `client/src/services/analytics.ts`, dashboard. |

### Phase C — Integration

| Priority / complexity | Task and acceptance criteria | Relevant files / dependency |
|---|---|---|
| High / High | Add authenticated frontend-to-backend browser E2E flows for login, learner, attendance, assessment, lesson attempt, and admin export. Acceptance: run against disposable DB; verify records after push and pull. | Frontend pages/services, FastAPI test app, browser test setup. |
| High / High | Run automated offline lifecycle tests in real browsers: install/cache, offline edits, refresh/restart, reconnection, permanent failures, retries, duplicate delivery, account switching. | PWA config, `client/src/services/syncManager.ts`, `client/src/db/db.ts`. |
| High / Medium | Run two-device conflict and village-isolation tests using separate accounts and devices. Acceptance: no cross-village records and deterministic merges. | `server/sync.py`, `client/src/services/mergeLogic.ts`, integration tests. |
| Medium / Medium | Improve validation/error presentation so rejected records are actionable and never silently remain stuck. | Sync status UI, outbox error UI, sync API response. |

### Phase D — AI and external integrations

| Priority / complexity | Task and acceptance criteria | Relevant files / dependency |
|---|---|---|
| High / Medium | Validate the actual OpenAI provider path in a controlled environment with synthetic data only. Acceptance: timeout, rate limit, invalid output, unavailable provider, cost/usage cap, and response quality are recorded; no real learner data is sent. | `server/ai_service.py`, `server/ai_routes.py`, test environment and privacy review. |
| High / Medium | Formalize consent, retention, revocation, provider configuration, and privacy notices. Acceptance: an authorized reviewer approves the workflow before real learner requests. | Consent UI, `server/ai_routes.py`, docs/policies. |
| Medium / Large | Add AI translation only if selected languages and review capacity are approved. Acceptance: source text retained, translation marked unverified until reviewed, offline cache scoped safely. | Curriculum/i18n, AI service, IndexedDB; depends on language decision. |

### Phase E — Testing and reliability

| Priority / complexity | Task and acceptance criteria | Relevant files / dependency |
|---|---|---|
| Critical / High | Add repeatable migration, backup-restore, API validation, authorization, and data-integrity tests using disposable databases. | Backend tests and migration tooling. |
| High / High | Validate low-bandwidth, Android-sized viewports, browser restarts, and a representative multi-device field workflow. Acceptance: documented actual results and reproducible bug list. | PWA/frontend/backend, target test devices. |
| Medium / Medium | Add performance budgets and test the main bundle/API/database behavior at expected program scale. Acceptance: measured target-device baseline and no unbounded sync/query behavior. | Vite build, analytics queries, sync routes. |
| Medium / Medium | Resolve or explicitly accept each npm advisory after compatibility review. Acceptance: saved audit output and justified dependency decision; no blind breaking downgrade. | `client/package.json`, lockfile, CI. |

### Phase F — Final optimization and documentation

| Priority / complexity | Task and acceptance criteria | Relevant files / dependency |
|---|---|---|
| High / Medium | Add deployment, HTTPS, environment, startup/shutdown, migration, rollback, monitoring, and recovery runbooks. Acceptance: a new operator can deploy to staging and restore/rollback using only the docs. | `README.md`, `docs/`, deployment configuration. |
| Medium / Medium | Add privacy-safe operational monitoring for API errors and sync failures. Acceptance: alerts expose operational state without logging passwords, tokens, or unnecessary learner data. | Backend logging/monitoring and sync UX. |
| Medium / Medium | Complete accessibility, keyboard, readability, and localization review. Acceptance: documented checks on supported device/browser matrix. | `client/src/pages/`, locale JSON, shared components. |
| Low / Medium | Reduce bundle warnings based on profiling, not speculative splitting. Acceptance: production bundle and low-end device measurements improve without regressing offline precache. | `client/vite.config.ts`, routes/components. |

## 13. Final project verdict

### Classification: **Partially functional application**

The project has real UI, persistence models, synchronization logic, an authenticated API, record-derived analytics, a small offline lesson set, and tested AI service code. That is beyond a static prototype. It is not a fully validated MVP or pilot-ready system because the primary authenticated workflows were not exercised end to end, offline recovery is not proven on real browsers/devices, volunteer account provisioning is absent, important data-integrity issues remain, and production migrations/backups/deployment are incomplete.

It is **not ready for deployment** with real learner information. It may be used for further local development and controlled synthetic-data testing, provided the existing development database is protected and no public deployment is made.

### Answers to the primary status questions

1. **What is completed?** A tested foundation for login/API authorization, offline data/outbox and synchronization logic, event-based attendance/assessment storage, record-derived analytics and exports, five starter lessons with server-graded attempts, consent-gated AI service code, and a limited guest audio-practice route.
2. **What can it actually do now?** The running frontend shows login; unauthenticated users can access only static local audio practice. With a provisioned account and running backend, source/tests indicate admins and volunteers can use protected learner, batch, attendance, assessment, lesson, outreach, analytics, sync, and AI paths. This audit did not validate those authenticated browser workflows against the live backend.
3. **What is incomplete?** Account provisioning, learner accounts, full curriculum/content management, some analytics/reporting needs, AI live-provider validation/translation, migration/backup/recovery, rate limiting, real-device offline testing, full end-to-end testing, and production deployment/runbooks.
4. **What should be done next?** In order: (1) establish migrations and tested backups/restores, (2) fix server-authoritative record attribution and level calculation, (3) prevent invalid volunteer village writes, (4) add shared throttling and request limits, (5) validate full workflows and offline recovery with browser/device E2E against a disposable database.
5. **Immediate next step:** Start with a production-safe data-reliability design: choose the intended production database, create a versioned migration plan that preserves existing records, and prove a backup restore in an isolated disposable environment. Do not start a pilot until this, access controls, and real-device sync tests pass.

## 14. Files and evidence references

Primary files inspected:

- `README.md`, `report.txt`
- `docs/architecture.md`, `docs/api.md`, `docs/production-readiness.md`
- `client/src/App.tsx`, `client/src/pages/`, `client/src/components/`, `client/src/db/db.ts`
- `client/src/services/auth.ts`, `syncManager.ts`, `mergeLogic.ts`, `analytics.ts`, `lessonProgress.ts`, `aiCache.ts`
- `client/src/data/`, `client/vite.config.ts`, `client/package.json`, `client/src/tests/`
- `server/main.py`, `auth.py`, `sync.py`, `analytics.py`, `ai_routes.py`, `ai_service.py`, `curriculum.py`
- `server/models.py`, `database.py`, `seed.py`, `migrations/`, `test_backend.py`, `requirements.txt`

**Audit output:** `PROJECT_AUDIT_REPORT.md`
**No project source, configuration, dependency, or database files were changed for this audit.**

## Follow-up — database migrations and SQLite recovery (2026-11-03)

The original audit above reflects the repository state at audit time. A
subsequent implementation added an explicit versioned migration runner,
startup migration-ledger validation, SQLite online backup, and staged,
validated restore with an opt-in replacement flag and a pre-restore safety
backup. Existing records are preserved by the migrations; no migration or
restore was run against `server/literacy.db`.

Verification after this implementation:

- `python -m pytest test_database_operations.py -q` from `server`: **7 passed**
  using temporary databases.
- `python -m pytest test_backend.py test_database_operations.py -q` from
  `server`: **46 passed** using the isolated backend test database and
  temporary database-operation fixtures.
- Backup/restore support currently targets file-backed SQLite. Scheduled,
  off-host encrypted backup retention and a production restore drill remain
  operational responsibilities and were not performed.
