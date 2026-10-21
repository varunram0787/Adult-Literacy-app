# Adult Literacy Program Tracker - Architecture & Design

## 1. Overview
The "Adult Literacy Program Registration and Progress Tracker" is an **Offline-First Progressive Web App (PWA)** designed for field volunteers conducting adult literacy classes in rural and remote villages where internet connectivity is intermittent or absent.

## 2. Core Personas
1. **Field Volunteer**:
   - Primary user of the PWA in rural areas.
   - Registers adult learners, manages batches, marks daily attendance, records micro-assessments, and tracks learners at risk of dropping out.
   - Operates 95%+ of the time completely offline.
   - Requires one-tap quick actions, high contrast, 48px+ touch targets, and resilient local storage.
2. **Admin**:
   - Accesses centralized analytics, monitors batch progression, village-level literacy rates, dropout alerts, and volunteer activity.
   - Requires online connectivity for aggregated reporting, server-side logistic regression insights, and CSV exports.
3. **Adult Learner**:
   - Hands-on interaction via volunteer's phone.
   - Large-touch, audio-assisted (Web Speech API) screens for practice and micro-assessments in English, Kannada, and Hindi.
   - Does not have a login or credentials.

---

## 3. Offline-First Sync Architecture

### Client-Side Database (Dexie.js / IndexedDB)
- `learners`: Demographic info, baseline literacy level, current level, village, batchId, timestamps.
- `batches`: Class batch details, schedule, village, volunteer assignment.
- `attendanceEvents`: **Append-only** attendance events. Each attendance mark generates a new event record `(learnerId, batchId, date, status, markedBy, timestamp)`. Latest event per `(learnerId, date)` defines the active status.
- `assessments`: **Append-only** evaluations spanning 5 core literacy pillars (Letter Recognition, Word Reading, Sentence Reading, Basic Writing, Numeracy).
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
1. **Attendance & Assessments**:
   - **Append-only event sourcing**. Multiple volunteers or devices marking attendance on the same date never overwrite each other's audit trails. Current status is calculated deterministically as `argMax(timestamp)`.
2. **Learners & Batches**:
   - **Field-level merge**. Every record maintains a `fieldTimestamps: Record<string, string>` map. When merging client and server versions, each individual field is resolved independently by comparing field update timestamps (newest timestamp wins).

### Outbox Pattern & Sync Triggers
- Any local write operation automatically enqueues a mutation payload to `outbox`.
- Sync triggers:
  1. `online` event fired by browser.
  2. App startup / service worker activation.
  3. Immediately following any save operation if `navigator.onLine` is true.
  4. Manual "Sync Now" button (critical for iOS Safari and browsers without Background Sync API).
  5. Service Worker Background Sync (`sync` event) where supported.
- Push endpoint: `POST /api/sync/push` (processes outbox in idempotent batches).
- Pull endpoint: `GET /api/sync/pull?since=<cursor>` (returns server change set since last cursor).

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

## 5. Drop-Out Risk Assessment (Tier 1 & Tier 2)

### Tier 1: On-Device Rules-Based Engine (Pure Offline Function)
Runs directly against local IndexedDB attendance events without network.
A learner is flagged as **At Risk** if:
1. Absent for 3 or more consecutive recorded sessions.
2. Attendance rate is below 50% across the last 14 days (with at least 2 sessions held).
3. No attendance recorded in the last 7 days (despite sessions having occurred).

### Tier 2: Server-Side Cohort Insights
- Executes on the server after sync.
- Computes aggregated village-level retention, cohort risk score, and logistic regression probability based on attendance frequency, level advancement velocity, and historical outreach outcomes.
- Surfaces on Admin Dashboard with trend lines.
