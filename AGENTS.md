# AGENTS.md — Working Agreement for the Adult Literacy App

This file is the durable instruction set for AI/code agents working in this
repository. Read it before making changes. Also read the relevant project docs:

- `README.md` — current feature status, setup, and deployment caveats
- `docs/architecture.md` — offline-first design and data flow
- `docs/api.md` — API contracts
- `docs/production-readiness.md` — known production blockers
- `PROJECT_AUDIT_REPORT.md` — detailed audit, risks, and roadmap
- `PROGRESS.md` — append-only log of work completed

Last updated: 2026-12-01

---

## 1. Project summary

An **offline-first Progressive Web App** for field volunteers running adult
literacy classes in rural villages with intermittent or no internet.

**Personas:**

| Persona | Role |
| --- | --- |
| Field volunteer | Registers learners, manages batches, marks attendance, records assessments, teaches lessons, logs outreach. Works mostly offline. |
| Admin supervisor | Views analytics, exports CSV, monitors learners/batches. Uses online server metrics with a local fallback. |
| Adult learner | Signs in to a separate learner home; a linked account is required. Uses limited guest audio practice if no account is available. |

**Current status:** Partially functional and **not ready for production
deployment**. Do not use real learner data in a public deployment. See
`docs/production-readiness.md`.

---

## 2. Technology stack

| Area | Implementation |
| --- | --- |
| Frontend | React 19, TypeScript, Vite, Tailwind CSS |
| Routing | React Router |
| Local storage | Dexie.js over IndexedDB |
| PWA | `vite-plugin-pwa` / Workbox |
| i18n | `react-i18next`; English, Kannada, Hindi |
| Charts | Recharts |
| Validation | Zod on client, Pydantic on server |
| Backend | FastAPI, SQLAlchemy, Uvicorn |
| Database | SQLite by default via `DATABASE_URL` |
| Auth | bcrypt password hashes, PyJWT HS256 bearer tokens |
| AI | Optional server-side OpenAI Chat Completions; disabled by default |
| Tests | Vitest for client, pytest for server |

---

## 3. Repository map

| Path | Purpose |
| --- | --- |
| `client/` | React PWA source |
| `client/src/pages/` | Feature screens |
| `client/src/services/` | Auth, sync, analytics, AI cache, lesson grading |
| `client/src/db/db.ts` | Dexie schema and outbox helpers |
| `client/src/data/curriculum.ts` | Five localized starter lessons |
| `client/src/tests/` | Vitest tests |
| `server/` | FastAPI backend |
| `server/main.py` | App setup, auth routes, health |
| `server/sync.py` | Push/pull sync, validation, merge, authorization |
| `server/analytics.py` | Admin analytics and CSV exports |
| `server/ai_routes.py` | AI endpoints and prompts |
| `server/ai_service.py` | OpenAI client, schemas, rate limit, validation |
| `server/models.py` | SQLAlchemy models |
| `server/migrations/` | Versioned SQL migrations |
| `server/migrate.py` | Migration runner and ledger validation |
| `server/db_admin.py` | SQLite backup/restore |
| `docs/` | Architecture, API, production-readiness docs |
| `PROGRESS.md` | Append-only work log |

---

## 4. Common commands

Run commands from the stated directory.

### Backend

```powershell
cd server
python migrate.py
python seed.py          # only for a new/disposable development database
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
pytest test_backend.py -v
pytest test_database_operations.py -v
```

### Frontend

```bash
cd client
npm install
npm run dev
npm test
npm run build
npm run lint
```

### Environment

Required/important variables (never commit values):

- `JWT_SECRET_KEY` — required, at least 32 characters
- `FRONTEND_ORIGINS` — exact allowed browser origins
- `DATABASE_URL` — defaults to `sqlite:///./literacy.db`
- `APP_ENV` — `development` or `production`
- `DB_BACKUP_DIR` — optional SQLite backup location
- `ALLOW_DESTRUCTIVE_SEED` — disposable databases only
- `AI_ENABLED` — defaults to `false`
- `OPENAI_API_KEY` — server only
- `OPENAI_MODEL` — defaults to `gpt-4o-mini`
- `AI_REQUESTS_PER_HOUR` — default `20`

---

## 5. Architecture invariants

Preserve these unless the task explicitly requires a reviewed design change.

1. **Client-generated UUID v4 primary keys.**
2. **Common synced fields:** `id`, `createdAt`, `updatedAt`, `deviceId`,
   `deleted`, `syncStatus`.
3. **Append-only records:** attendance events, assessments, lesson attempts,
   AI consent events, and outreach logs.
4. **Field-level merge:** learners and batches use `fieldTimestamps`; the newest
   timestamp per field wins.
5. **Outbox transaction:** a local entity write and its outbox item must be
   written in the same Dexie transaction.
6. **Cursor sync:** push operations are idempotent; pull uses `server_cursor`.
7. **Village scoping:** volunteers must only read/write data for their assigned
   village.
8. **AI consent:** every learner included in an AI request must have a
   synchronized `aiConsent` grant. AI output must never modify official records.
9. **Offline-first:** new features must remain usable without network where
   practical, and must not silently lose queued work.

---

## 6. Rules for agents

### Safety and security

- Never commit secrets, API keys, passwords, or tokens.
- Redact credentials in reports and logs; show variable names only.
- Never put `OPENAI_API_KEY` or other server secrets in client code.
- Do not enable AI or send real learner data to a provider without explicit
  approval and a privacy review.
- Do not weaken CORS, JWT, village-scope, or AI-consent checks.

### Data and database

- Do not run `python seed.py` against a database containing real learner data.
- `ALLOW_DESTRUCTIVE_SEED=true` is only for disposable development databases.
- Use versioned migrations for schema changes. Do not edit an already-applied
  migration; add the next numbered migration.
- Run migrations before starting the API after a schema change.
- Keep backup/restore commands SQLite-only unless support is deliberately added.
- Do not add foreign keys or destructive schema changes without a reviewed,
  tested migration and a data-preservation plan.

### Code changes

- Read the relevant code and docs before editing.
- Keep changes scoped; do not rewrite unrelated code or formatting.
- Follow existing naming, structure, and UI patterns.
- Preserve offline-first behavior and the outbox/append-only model.
- Prefer server-authoritative values for official records. Known gaps include
  client-supplied `markedBy`, `assessedBy`, `loggedBy`, `computedLevel`, and
  `milestoneUnlocked`; do not make these worse, and fix them when in scope.
- Prevent volunteers from entering out-of-village batch data; the server treats
  those pushes as permanent failures.
- Do not claim production readiness. The repository is explicitly not ready.

### Testing and verification

- Run the most relevant tests for the change.
- Report exactly what was run and what was not run.
- Do not present mocked/unit tests as proof of real-device or E2E behavior.
- For documentation-only changes, state that tests were not run.
- If a check fails, include the failure and do not hide it.

### Documentation

- Update `README.md`, `docs/`, or this file when behavior or setup changes.
- Keep `PROGRESS.md` current using the rule below.
- Do not copy secrets or real learner data into docs.

---

## 7. Mandatory progress reporting

After each meaningful task or change, update `PROGRESS.md`.

Rules:

1. **Append** a new section; do not rewrite or delete earlier entries.
2. Include:
   - date
   - task name
   - status (`Completed`, `In progress`, `Blocked`)
   - summary of what was done
   - files changed
   - checks/tests run
   - results
   - next steps or blockers
3. If no files were changed, say so explicitly.
4. If a check was not run, write `Not run` and why.
5. Redact secrets and credentials.
6. For large tasks, create `docs/progress/YYYY-MM-DD-<slug>.md` and link to it
   from `PROGRESS.md`.

Suggested entry format:

```markdown
## YYYY-MM-DD — <task name>

**Status:** Completed | In progress | Blocked
**Summary:** What was done.
**Files changed:** `path/to/file`
**Checks run:** `command`
**Results:** Passed / failed / not run
**Next steps:** ...
```

---

## 8. Known limitations and risks

Do not assume these are solved:

- No production deployment, monitoring, scheduled off-host backups, or restore
  drills.
- No real-browser E2E, real-device offline, restart, or multi-device tests.
- No login throttling or token revocation.
- No admin account-provisioning UI/API.
- No learner account-provisioning UI/API; learner users must be linked by a trusted operator.
- Volunteer/admin quiz publishing requires an online connection; learner questions and drafts are cached locally, and completed offline submissions queue in IndexedDB until connectivity returns.
- Assignment offline submission has not been validated across browser restarts or multiple devices.
- PostgreSQL driver support is present, but hosted PostgreSQL migrations and Vercel function behavior have not been verified.
- Local SQLite databases and Python bytecode must stay out of commits and deployment bundles; database untracking from Git does not purge prior history.
- No foreign-key constraints.
- Client-controlled official attribution and assessment level/milestone fields.
- Volunteer batch form can queue permanently rejected out-of-village changes.
- AI is unverified against the live provider; consent is volunteer-recorded.
- Curriculum and AI text are not educator/translator reviewed.
- Main frontend bundle exceeds the Vite 500 kB warning threshold.
- IndexedDB is not encrypted at rest.
- Some UI strings are hardcoded English; `html lang` remains `en`.

---

## 9. Definition of done

A change is complete only when:

- The implementation is scoped and consistent with existing patterns.
- Relevant tests/build/lint have been run, or the reason they were not run is
  recorded.
- No secrets or real learner data were added.
- `PROGRESS.md` has a new entry.
- Relevant documentation is updated.
- No production-readiness claim is made without evidence.
