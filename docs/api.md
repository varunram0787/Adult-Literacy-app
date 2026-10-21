# Adult Literacy Program Tracker - API Specification

## Base URL
`/api`

---

## 1. Authentication Endpoints

### `POST /api/auth/login`
Authenticates a volunteer or admin user online.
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

---

## 2. Sync Endpoints (Idempotent, Cursor-Based)

### `POST /api/sync/push`
Receives batched mutations queued in the client's local IndexedDB outbox.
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
    "processedItemIds": ["outbox-op-1", "outbox-op-2"],
    "serverCursor": 1042,
    "serverTimestamp": "2026-10-18T14:30:02Z"
  }
  ```

### `GET /api/sync/pull?since=<cursor>`
Retrieves all records modified or created on the server since the given cursor.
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
      "outreachLogs": [ ... ]
    }
  }
  ```

---

## 3. Analytics & Admin Endpoints

### `GET /api/admin/analytics`
Online endpoint providing consolidated KPIs:
- Total active enrollments
- Overall and village-wise attendance rates
- 5-stage Literacy progression funnel (Level 0 through 4)
- At-risk learners count & trends
- Volunteer activity summary (sessions conducted, assessments recorded)

### `GET /api/admin/export/learners.csv`
Streams CSV formatted data of learners, attendance percentages, and current literacy milestones.

### `GET /api/admin/export/attendance.csv`
Streams detailed attendance session events formatted for administrative audits.

---

## 4. AI & Insights Endpoints

### `GET /api/insights/cohort-risk`
Calculates server-side statistical drop-out probability across all cohorts using attendance delta, consistency decay, and demographic velocity.

### `POST /api/assessments/ai` (Extension Point Stub)
Documented hook for future multimodal voice or handwriting recognition AI grading. Currently responds with structured analysis metadata and fallback flags.
