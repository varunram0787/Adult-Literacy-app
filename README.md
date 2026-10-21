# Adult Literacy Program Registration and Progress Tracker
### Offline-First Progressive Web App (PWA) for Field Volunteers

An **offline-first Progressive Web App (PWA)** built for field volunteers conducting adult literacy classes in rural and remote villages with little or no internet connectivity.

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
   - **Append-only event sourcing**: Each attendance mark is recorded as a tamper-proof event `(learnerId, batchId, date, status, markedBy, timestamp)`. The latest event per learner and date defines the status, ensuring two volunteers never overwrite each other.
4. **Structured Micro-Assessments & Milestones**:
   - Evaluates 5 core pillars: Letter Recognition, Word Reading, Sentence Reading, Basic Writing, Numeracy (0-10 score each).
   - Real-time score computation (0-50) and recommended literacy level.
   - Advancing a level automatically triggers a celebratory **Milestone Badge**.
5. **On-Device Rules-Based Drop-Out Prevention (Tier 1 AI)**:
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
8. **Admin Supervision & Analytics (Online)**:
   - Total enrolled learners, overall attendance rate, at-risk counts, and active batches.
   - Interactive charts: **Level Progression Funnel** (Level 0 through 4) and **Village Attendance Breakdown** using Recharts.
   - Direct one-click **CSV Exports** for Learners and Attendance.
   - **Tier 2 Server-Side AI Insights**: Cohort dropout risk scoring computed via Scikit-Learn with actionable volunteer recommendations.
   - Documented extension point stub (`POST /api/assessments/ai`) for future multimodal voice/vision grading.
9. **Multilingual from Day One (i18n)**:
   - Complete `react-i18next` translations for **English**, **Kannada (ಕನ್ನಡ)**, and **Hindi (हिन्दी)**.

---

## 🏗️ Architecture & Data Model

- **Client Primary Keys**: Every record uses a client-generated **UUID v4** as its primary key.
- **Common Schema Fields**: `id`, `createdAt`, `updatedAt`, `deviceId`, `deleted` (soft-delete), `syncStatus` (`pending` | `synced`).
- **Dexie.js IndexedDB Tables**:
  - `learners`: Demographic info, current level, batch assignment, field timestamps.
  - `batches`: Class batch schedule, village, volunteer assignment.
  - `attendanceEvents`: Append-only attendance events.
  - `assessments`: Append-only milestone evaluation history.
  - `outreachLogs`: Append-only volunteer outreach logs.
  - `outbox`: FIFO queue of local mutations awaiting server push.
  - `meta`: Offline session credentials, sync cursors, device ID.
- **Conflict Resolution**:
  - **Attendance & Assessments**: Append-only event sourcing (`argMax(timestamp)`).
  - **Learners & Batches**: Field-level merge (`fieldTimestamps: Record<string, string>`). The newest timestamp per field wins; untouched fields are preserved.

---

## 🚀 Quick Setup & Run Instructions

### Prerequisites
- Node.js (v18+)
- Python (3.10+)

### 1. Backend Setup (FastAPI + SQLite)
Open a terminal in the root folder:

```bash
# 1. Create and activate Python virtual environment
python -m venv venv
# On Windows:
.\venv\Scripts\activate
# On Linux/macOS:
# source venv/bin/activate

# 2. Install backend dependencies
pip install fastapi uvicorn sqlalchemy pydantic pyjwt bcrypt scikit-learn numpy pytest httpx python-multipart passlib

# 3. Seed demo data (3 batches, 40 learners, 30 days of attendance, at-risk learners)
cd server
python seed.py

# 4. Start the FastAPI server
uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```
The server will start on `http://127.0.0.1:8000` (API docs at `http://127.0.0.1:8000/docs`).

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

## 👥 Demo Credentials

| Role | Username / Email | Password | Assigned Village |
| :--- | :--- | :--- | :--- |
| **Field Volunteer** | `volunteer1@literacy.org` | `Password123!` | Shivapura |
| **Admin Supervisor** | `admin@literacy.org` | `AdminPass123!` | Central Oversight |

> 💡 **Tip:** On the login screen, click **"Demo Volunteer"** or **"Demo Admin"** for 1-click auto-fill.

---

## 🧪 Testing

### Frontend Unit & Integration Tests (Vitest)
Tests drop-out rules, field-level conflict merge, and simulated offline-to-online sync:
```bash
cd client
npm test
```
*Expected: 7 passed tests across 3 test suites.*

### Backend Tests (Pytest)
Tests health, JWT login, push/pull delta sync with cursor, analytics, and AI insights:
```bash
cd server
pytest test_backend.py -v
```
*Expected: 4 passed tests.*

---

## ✈️ How to Verify the Offline Behavior (Step-by-Step)

Follow these steps in Google Chrome or any Chromium browser:

1. **Initial Online Login & Cache**:
   - Open `http://localhost:5173/`.
   - Log in with `volunteer1@literacy.org` and `Password123!`.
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
