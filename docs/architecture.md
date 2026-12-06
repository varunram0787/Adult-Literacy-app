# Adult Literacy Program Tracker - Architecture & Design

## 1. Overview
The "Adult Literacy Program Registration and Progress Tracker" is an **Offline-First Progressive Web App (PWA)** designed for field volunteers conducting adult literacy classes in rural and remote villages where internet connectivity is intermittent or absent.

## 2. Core Personas
1. **Field Volunteer**:
   - Primary user of the PWA in rural areas.
   - Registers adult learners, manages batches, marks daily attendance, teaches lessons, records assessments, and tracks learners at risk of dropping out.
   - Operates 95%+ of the time completely offline.
   - Requires one-tap quick actions, high contrast, 48px+ touch targets, and resilient local storage.
2. **Admin**:
   - Accesses centralized analytics, monitors batch progression, village-level literacy rates, dropout alerts, and volunteer activity.
   - Uses online server metrics when connected and computes transparent summaries from locally stored records when offline.
3. **Adult Learner**:
   - Signs in to a separate, large-text learner home in English or Kannada.
   - Sees their own literacy level, assigned batch, learning topics, and upcoming recurring class dates and times.
   - Learner home data is cached in IndexedDB for offline viewing. Learners do not use the volunteer/admin sync endpoints.
   - The learner home includes an Assignments tab showing stored dates, deadlines, state, and progress; development demo login includes a sample in-progress assignment. Volunteer assignment creation and learner answer submission are not implemented yet.

---

## 3. Offline-First Sync Architecture

### Client-Side Database (Dexie.js / IndexedDB)
- `learners`: Demographic info, baseline literacy level, current level, village, batchId, timestamps.
- `batches`: Class batch details, schedule, village, volunteer assignment.
- `attendanceEvents`: **Append-only** attendance events. Each attendance mark generates a new event record `(learnerId, batchId, date, status, markedBy, timestamp)`. Latest event per `(learnerId, date)` defines the active status.
- `assessments`: **Append-only** evaluations spanning 5 core literacy pillars (Letter Recognition, Word Reading, Sentence Reading, Basic Writing, Numeracy).
- `lessonAttempts`: **Append-only** answers and progress for the published lesson knowledge checks; pass scores are verified by the server.
- `learnerAssignments`: Per-learner assignment dates, deadline, status, and question progress returned by the learner home endpoint.
- `aiConsentEvents`: **Append-only** grants/revocations for consent-gated AI assistance, synchronized with the same outbox and cursor.
- `aiResponseCache`: Per-volunteer on-device cache for AI analysis and assessment feedback; never synchronized.
- `outreachLogs`: **Append-only** logs of volunteer home visits, calls, and WhatsApp check-ins for learners flagged at risk of dropping out.
- `outbox`: FIFO queue of local mutations awaiting server push.
- `meta`: Key-value store for sync cursors, device ID, offline session hash, cached volunteer credentials.

### Primary Keys & Identity
- All client entities use client-generated **UUID v4** as primary keys.
- Common schema fields on all synced entities:
  - `id`: string (UUID)
  - `createdAt`: ISO 8601 UTC
  - `updatedAt`: ISO 8601 UTC
  - `deviceId`: persistent client device UUID
  - `deleted`: boolean (soft-delete flag)
  - `syncStatus`: `'pending'` | `'synced'`

### Conflict Resolution Strategy
1. **Attendance, Assessments, Lesson Attempts & AI Consent**:
   - **Append-only event sourcing**. Repeated submissions do not overwrite attendance, assessment, lesson-attempt, or consent history; duplicate delivery is idempotent.
2. **Learners & Batches**:
   - **Field-level merge**. Every record maintains a `fieldTimestamps: Record<string, string>` map. When merging client and server versions, each individual field is resolved independently by comparing field update timestamps (newest timestamp wins).

### Outbox Pattern & Sync Triggers
- Every entity mutation and its outbox operation are written in one IndexedDB
  transaction. A local entity therefore cannot be saved without its pending
  synchronization operation.
- Sync triggers:
  1. `online` event fired by browser.
  2. App startup when a valid session is restored and after online login.
  3. Immediately following any save operation if `navigator.onLine` is true.
  4. Manual "Sync Now" button (critical for iOS Safari and browsers without Background Sync API).
  5. Service Worker Background Sync (`sync` event) where supported.
- Push endpoint: `POST /api/sync/push` (processes outbox in idempotent batches).
- Pull endpoint: `GET /api/sync/pull?since=<cursor>` (returns server change set since last cursor).
- Lesson attempts use the same outbox and cursor sync path as other append-only learning records and are restricted to the volunteer's assigned village.
- A single-flight client sync cycle pushes eligible operations, requires a
  successful response for every operation, pulls server changes, and only then
  advances the last-successful-sync time. Failed items remain in the outbox.
- Transient network and server failures use bounded exponential backoff.
  Validation and authorization failures remain visible and are not retried
  automatically; a manual sync can explicitly retry them after correction.
- The server validates each entity payload and returns an acknowledgement per
  operation. Operation IDs and payload fingerprints are persisted to make
  duplicate delivery safe across restarts.

---

## 4. Offline Authentication Mechanism
1. **Initial Online Login**:
   - Volunteer logs in once while connected.
   - Server verifies bcrypt password, returns JWT token and user profile.
   - Client Web Crypto API performs PBKDF2 key derivation (SHA-256, 100,000 iterations) with a cryptographic salt.
   - Hashed credential and session expiry timestamp (default 7 days) are saved securely in IndexedDB `meta`. Plaintext passwords and long-lived tokens are never written to `localStorage`.
2. **Offline Authentication**:
   - If volunteer opens app without network, login form validates entered password against the IndexedDB PBKDF2 hash using Web Crypto.
   - Validates session expiry (≤ 7 days).
   - If valid, sets authenticated volunteer session state in React context.

---

## 5. Attendance Risk Assessment

### Tier 1: On-Device Rules-Based Engine (Pure Offline Function)
Runs directly against local IndexedDB attendance events without network.
A learner is flagged as **At Risk** if:
1. Absent for 3 or more consecutive recorded sessions.
2. Attendance rate is below 50% across the last 14 days (with at least 2 sessions held).
3. No attendance recorded in the last 7 calendar days when sessions occurred.

The admin analytics endpoint applies these transparent attendance rules to
server records. It reports no estimated probability. Sessions before learner
enrollment are excluded, and each learner's latest attendance mark for a
batch/date is used. Previous fixed-output AI insight stubs are not mounted.

## 6. Admin Analytics

- Enrollment, batch, assessment, and volunteer activity counts are computed
  from active persisted records.
- Attendance rates use the latest non-deleted mark per learner, batch, and
  date. A missing denominator returns no rate instead of a fabricated value.
- Village and batch attendance breakdowns include the number of records used
  for the calculation.
- Local dashboard summaries use the same event-resolution and risk rules from
  the on-device database and are clearly marked as potentially incomplete
  until synchronization.
- Session counts are distinct batch/date pairs per volunteer; assessment
  counts are persisted assessment records per assessor.

## 7. Offline Learning Curriculum

- The app ships with five authored starter lessons, one for each existing
  literacy level, with English, Kannada, and Hindi content.
- Each lesson includes a learning objective, guided examples, and a three-item
  knowledge check. Two correct answers are required to mark a lesson complete.
- Lesson attempts are separate from official micro-assessments. The server
  validates the lesson ID and answer set, recomputes the score, and stores the
  attempt as an append-only record.
- Lessons are available offline from the installed application. Attempts are
  written locally with an outbox operation and remain pending until sync.
- A lesson pass never advances the learner's official level. Existing
  assessment procedures remain responsible for level decisions.
- This is starter content, not a curriculum reviewed or certified by a
  literacy authority; adapt and validate it with local educators before
  high-stakes use.

## 8. Consent-Gated AI Assistance

- The backend uses the OpenAI Chat Completions API through `server/ai_service.py`.
  AI is disabled by default; `OPENAI_API_KEY` is read only by the backend.
- A volunteer must confirm explicit learner permission in the interface.
  Grants and revocations are append-only sync events; the server checks the
  latest synchronized event before retrieving records for an external request.
- Provider payloads omit names, contact details, village, database IDs, notes,
  and raw assessment answers. Group requests accept only bounded learner IDs
  and predefined topics, not free-text prompts.
- Analyses and lesson recommendations use saved assessment results,
  server-verified lesson attempts, and published lessons at or below the
  learner's current level. Feedback is advisory and does not change official
  scores or levels.
- Previously generated analysis and assessment feedback can be viewed from a
  per-user IndexedDB cache while offline. New generation requires connectivity;
  no offline model is implemented.
- Generated text has not been reviewed by local educators or professional
  translators. Assessment answer text is not part of the current data model, so
  AI cannot explain a specific incorrect response.
- The per-user rate limit is process-local; it is not a shared limiter for
  multiple backend workers.
# Assignment workflow

Volunteers and admins publish a multiple-choice quiz to a batch through the
authenticated assignments API. The backend selects active learners, creates
one assignment row per learner, stores the answer key server-side, and groups
those rows under one assignment ID. Volunteer access is restricted to the
volunteer's assigned village. The learner home response includes question
prompts and options but omits correct answers. Submission scores are computed
and saved by the server; result CSVs are scoped to the caller's role.

Learner answer drafts and offline completed submissions are stored in the
learner-specific IndexedDB metadata namespace. Queued submissions are sent on
the next learner home load while online and removed only after a successful API
response. Quiz publishing is online-only. Browser restart, multi-device
conflict, and real-device offline recovery have not yet been validated.
