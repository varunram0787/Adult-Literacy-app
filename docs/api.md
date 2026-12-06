# Adult Literacy Program Tracker - API Specification

## Base URL
`/api`

---

## 1. Authentication Endpoints

### `POST /api/auth/login`
Authenticates a volunteer, admin, or linked learner account online. Learner
responses include `learnerId`; account provisioning remains an operator task.
- **Request Body**:
  ```json
  {
    "username": "volunteer1@literacy.org",
    "password": "Password123!"
  }
  ```
- **Success Response (200 OK)**:
  ```json
  {
    "access_token": "eyJhbGciOi...",
    "token_type": "bearer",
    "expires_in": 86400,
    "user": {
      "id": "u-uuid-1",
      "email": "volunteer1@literacy.org",
      "fullName": "Meera Patel",
      "role": "volunteer",
      "assignedVillage": "Shivapura"
    }
  }
  ```

### `GET /api/auth/me`
Returns current authenticated user.
- **Headers**: `Authorization: Bearer <token>`
- **Response**: User object with roles and permissions.

### `POST /api/auth/demo-learner`
Development-only one-tap login for the first active learner profile. The
endpoint returns 404 unless `APP_ENV=development`. It creates a learner user
with a randomly generated, unusable password and returns a short-lived bearer
token; it does not expose a reusable demo password.

### `GET /api/learner/home`
Returns the authenticated learner's own profile, assigned batch, next five
recurring class sessions, and assignment summaries. Each assignment includes
its title, assigned date, deadline, state, and completed/total question counts.
Requires a learner account linked through `users.learner_id`. Session dates are
generated in the `Asia/Kolkata` timezone. The client caches this response in
IndexedDB for offline viewing. In development, Demo Learner creates one sample
in-progress assignment when none exists. Learners do not receive access to the
volunteer/admin sync API. Volunteer assignment creation and learner answer
submission are not implemented yet.

Batch sync payloads may include `scheduleDays` (ISO weekdays 1=Monday through
7=Sunday), `startTime`, and `endTime` (`HH:MM`). These optional fields support
upcoming learner sessions; existing `scheduleDescription` remains supported.

---

## 2. Sync Endpoints (Idempotent, Cursor-Based)

### `POST /api/sync/push`
Receives batched mutations queued in the client's local IndexedDB outbox.
Every item is validated independently. Supported records are learners, batches,
attendance events, assessments, lesson attempts, AI consent events, and outreach
logs. Learner and batch changes use field timestamps; attendance, assessment,
lesson-attempt, consent, and outreach records are append-only. Lesson attempt scores are recomputed by the
server from the published lesson's answer key; client-supplied scores are not
trusted.
Lesson-attempt payloads include `learnerId`, `batchId`, `lessonId`,
`attemptedAt`, and an `answers` map containing the published question IDs and
selected option indexes. The server validates the lesson and complete answer
set, records the authenticated user's name, and returns the verified score,
question count, and pass status in `changes.lessonAttempts`. Only attempts with
at least two correct answers out of three are marked passed.
Each operation ID is persisted with a payload fingerprint so replaying the same
operation is safe, while reusing an ID for different data is rejected. Volunteer
operations are restricted to the authenticated user's assigned village.
- **Headers**: `Authorization: Bearer <token>`
- **Request Body**:
  ```json
  {
    "deviceId": "client-device-uuid-xxx",
    "clientTimestamp": "2026-10-18T14:30:00Z",
    "items": [
      {
        "id": "outbox-op-1",
        "entityType": "learner",
        "entityId": "learner-uuid-1",
        "operation": "create",
        "payload": {
          "id": "learner-uuid-1",
          "name": "Lakshmi Gowda",
          "age": 34,
          "gender": "female",
          "village": "Shivapura",
          "phone": "+919876543210",
          "language": "kn",
          "baselineLevel": 0,
          "currentLevel": 1,
          "batchId": "batch-uuid-1",
          "createdAt": "2026-10-18T10:00:00Z",
          "updatedAt": "2026-10-18T10:00:00Z",
          "fieldTimestamps": {
            "name": "2026-10-18T10:00:00Z",
            "age": "2026-10-18T10:00:00Z",
            "currentLevel": "2026-10-18T10:00:00Z"
          }
        }
      },
      {
        "id": "outbox-op-2",
        "entityType": "attendanceEvent",
        "entityId": "att-event-uuid-1",
        "operation": "create",
        "payload": {
          "id": "att-event-uuid-1",
          "learnerId": "learner-uuid-1",
          "batchId": "batch-uuid-1",
          "date": "2026-10-18",
          "status": "present",
          "markedBy": "Meera Patel",
          "timestamp": "2026-10-18T10:15:00Z",
          "createdAt": "2026-10-18T10:15:00Z",
          "updatedAt": "2026-10-18T10:15:00Z"
        }
      }
    ]
  }
  ```
- **Response (200 OK)**:
  ```json
  {
    "processedItemIds": ["outbox-op-1"],
    "acknowledgements": [
      {"itemId": "outbox-op-1", "success": true, "retryable": false},
      {"itemId": "outbox-op-2", "success": false, "retryable": false, "error": "Payload validation failed"}
    ],
    "serverCursor": 1042,
    "serverTimestamp": "2026-10-18T14:30:02Z"
  }
  ```
  `processedItemIds` contains only successfully applied or safely deduplicated
  operations. Clients must retain failed operations; retryable failures may be
  retried with exponential backoff, while validation and authorization failures
  require correction rather than automatic retries.

### `GET /api/sync/pull?since=<cursor>`
Retrieves all records modified or created on the server since the given cursor.
Volunteer responses contain only records in the volunteer's assigned village
and related attendance, assessment, lesson-attempt, AI-consent, and outreach
records.
- **Query Parameters**:
  - `since`: Integer cursor or 0 for initial fetch.
  - `deviceId`: Client device ID to avoid echoing recent changes back if requested.
- **Response (200 OK)**:
  ```json
  {
    "newCursor": 1045,
    "serverTimestamp": "2026-10-18T14:31:00Z",
    "changes": {
      "learners": [ ... ],
      "batches": [ ... ],
      "attendanceEvents": [ ... ],
      "assessments": [ ... ],
      "lessonAttempts": [ ... ],
      "aiConsentEvents": [ ... ],
      "outreachLogs": [ ... ]
    }
  }
  ```

---

## 3. Analytics & Admin Endpoints

### `GET /api/admin/analytics`
Admin-only endpoint calculated from active server records. Attendance is
resolved to the latest non-deleted mark per learner, batch, and date before
rates are computed. If the denominator is empty, the rate is `null`, not an
estimated percentage.

Response fields include:
- `totalLearners`, `totalBatches`, `attendanceRecords`, and `assessmentCount`
- `overallAttendanceRate` (integer percent or `null`)
- `levelFunnel` (current learner levels 0 through 4)
- `villageAttendance` and `batchAttendance`, including learner and mark counts
- `atRiskCount`, based on actual session dates and the attendance rules:
  three consecutive missed sessions, less than 50% attendance in the last 14
  calendar days with at least two held sessions, or no attendance in the last
  seven days when sessions occurred. Sessions before learner enrollment are
  excluded.
- `volunteerActivity`; a session is a distinct batch/date pair per volunteer,
  and assessments are counted from saved assessment records.
- `attendanceMethod`, `riskRule`, and `calculatedAt` to make the metrics
  auditable.

These are operational summaries, not causal trends or predictions. The API
does not return month-over-month changes because the data model has no
historical enrollment snapshots.

### `GET /api/admin/export/learners.csv`
Returns a CSV of active learner records and batch names.

### `GET /api/admin/export/attendance.csv`
Streams detailed attendance session events formatted for administrative audits.

---

## 4. Consent-Gated AI Assistance

The fixed-output insight stubs are not mounted. Provider-backed assistance is
disabled unless `AI_ENABLED=true` and a server-side `OPENAI_API_KEY` is
configured. Requests require a synchronized `aiConsent` grant for every
included learner. Consent grants and revocations are append-only events stored
through the normal sync outbox and are restricted by the volunteer's assigned
village. A newer revocation blocks subsequent provider requests.

The provider receives only the data needed for the action: current literacy
level, official assessment skill scores, lesson IDs and verified practice
scores/status, or anonymized group counts. Learner names, contact information,
village, database IDs, assessment notes, and raw answer text are excluded.
Group requests accept at most 20 learner IDs and only a predefined topic; free
text is not sent to the model. Provider responses are schema-validated and
lesson recommendations are restricted to published lessons at or below the
learner's existing level. AI output never writes to official assessment or
learner records.

All endpoints require `Authorization: Bearer <token>` and return `503` when AI
is disabled or not configured, `429` when the request limit is reached, and
`502` when provider output is invalid.

### `POST /api/ai/learners/{learner_id}/analysis`
Generates a progress summary, evidence-based strengths and practice areas,
revision activities, volunteer suggestions, and published lesson
recommendations from actual assessment and lesson records. Returns `422` when
there is insufficient learning history. Evidence counts are returned separately
from generated suggestions.

### `POST /api/ai/learners/{learner_id}/assessments/{assessment_id}/feedback`
Generates simple feedback from the saved skill scores. The assessment must
belong to the authorized learner. Assessment answers are not stored by the
current assessment schema, so this endpoint cannot explain a particular
incorrect answer; it must not claim to have seen one. Official scores and
computed levels remain unchanged.

### `POST /api/ai/assistant`
Accepts up to 20 authorized, consented `learnerIds`, a predefined `topic`
(`letter_recognition`, `everyday_words`, `sentences`, `short_messages`,
`practical_lists`, or `general_progress`), and a supported `language`
(`en`, `kn`, or `hi`). Returns a group summary, practical support actions, and
published lesson IDs. Every learner is authorized and consent-checked before
records are retrieved for the provider request.

AI-generated language has not been reviewed by literacy educators or
professional translators. The frontend stores analysis and assessment-feedback
responses per volunteer for offline viewing; generating new output still
requires connectivity. Request limiting is in-process and is not shared across
multiple backend workers.
# Assignment delivery

- `POST /api/assignments` — authenticated volunteer or admin publishes a quiz
  to active learners in a batch. Volunteers are restricted to their assigned
  village. The request contains `title`, `batchId`, `deadline` (`YYYY-MM-DD`),
  and `questions` with a `prompt`, 2–6 `options`, and zero-based
  `correctOption`. The API creates a learner-specific assignment row for every
  active learner in that batch.
- `GET /api/assignments` — returns assignments in the caller's scope with batch,
  recipient, and submission counts.
- `GET /api/assignments/{groupId}/export.csv` — exports learner status and
  server-calculated scores; admin scope is program-wide and volunteer scope is
  village-limited.
- `POST /api/assignments/{assignmentId}/submit` — learner account submits an
  answer map keyed by question ID. The server checks learner ownership, answer
  completeness, deadline, and calculates the score. Correct answers are not
  returned by the learner home API.

Migration `0005_assignment_delivery_and_scores.sql` must be applied with
`python migrate.py` before starting the updated API. Quiz publication needs a
connection. Learner quiz content is returned with `/api/learner/home`; local
answer drafts and queued complete submissions are held in IndexedDB, with queued
submissions retried when the learner reconnects.
