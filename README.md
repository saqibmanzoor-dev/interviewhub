# InterviewHub — Technical Interview Platform

> **Cal.com-Style Scheduling + Live Collaborative Coding + WebRTC Video Conferencing + Structured Evaluations & Analytics**

InterviewHub is a full-stack technical interviewing platform combining self-serve calendar scheduling, 1-on-1 WebRTC audio/video rooms, a real-time collaborative Monaco code editor with isolated JavaScript execution, structured hiring scorecards, and role-based analytics.

---

## System Architecture

```mermaid
graph TD
  User(["Candidate / Interviewer / Recruiter / Admin"]) -->|HTTPS / WSS| Client["Vite + React 18 SPA"]

  subgraph Frontend ["Client Layer (client/)"]
    Client --> Pages["Dashboard, Interviews, Scheduling, Booking, Room, Admin"]
    Client --> Monaco["Monaco Code Workspace"]
    Client --> WebRTCClient["WebRTC Peer Media (useRoomMedia)"]
  end

  subgraph Backend ["Backend Layer (server/ + api/index.js)"]
    Express["Express.js REST API"]
    SocketIO["Socket.IO Server (Stateful Node Runtime)"]
    HttpSync["Atomic HTTP /sync Endpoint (Vercel Serverless)"]
    Worker["Reminder Worker (Persistent Runtime)"]

    Express -->|GET /api/v1/health isServerless| Client
    SocketIO -->|WebRTC Signaling & Live Sync| Client
    HttpSync -->|WebRTC Signaling & Live Sync| Client
    Express --> Auth["bcryptjs + JWT + Google OAuth + SHA-256 OTP"]
    Express --> Scheduler["Availability & Conflict-Safe Booking Engine"]
    Express --> Sandbox["Isolated JS Worker / External Runner"]
    Express --> Email["Nodemailer + RFC 5545 .ics Invites"]
    Worker --> Email
  end

  subgraph Persistence ["Data Tier"]
    Express --> MongoDB[("MongoDB (Mongoose)")]
    HttpSync --> MongoDB
  end
```

### Dual-Mode Room Transport (Zero Split-Brain)
Every client entering `/room/:meetingCode` queries `GET /api/v1/health` first:
- **Stateful Node.js Server (`isServerless: false`)**: Uses **Socket.IO** (`polling` -> `websocket` upgrade) for instant real-time code sync, chat, presence, and WebRTC signaling.
- **Serverless Vercel Deployment (`isServerless: true`)**: Automatically selects **MongoDB-backed atomic HTTP `/sync`** (`RoomState` collection) for presence, chat, code updates, and WebRTC offer/answer/ICE signal exchange.

Because transport selection is server-declared, all peers connected to the same backend always use the same signaling store.

---

## Key Features

### 1. Cal.com-Style Scheduling & Availability Engine
- **Unified Scheduling Console (`/scheduling`)**: Manage event types (durations, buffers, minimum notice, booking horizon, custom questions), weekly working hours, date overrides, and time-off blocks.
- **Timezone-Accurate Slot Calculation**: DST-aware conversion (`zonedWallTimeToUtc`) with server-side double-booking protection.
- **Public Booking Flow (`/book/:slug` & `/schedule/:username/:slug`)**: Live slot picker in the candidate's timezone, unique room code generation, confirmation page, and automated **iCalendar (`.ics`)** email attachments.
- **Self-Service Reschedule & Cancel**: Candidates and hosts can reschedule or cancel via tokenized links (`/booking/:code/reschedule`, `/booking/:code/cancel`).

### 2. Live Interview Room (`/room/:meetingCode`)
- **1-on-1 WebRTC Audio/Video**: Unified Plan transceiver negotiation, deterministic single-caller election (eliminates offer glare), automatic stall/ICE-restart watchdog + manual Retry button, `keepalive` leave beacons, mic/camera/screen-share controls, and server-served STUN/TURN config (`GET /api/v1/interviews/ice-servers`).
- **Collaborative Code Workspace**: Debounced Monaco Editor synchronization across interviewer and candidate with selectable coding challenges.
- **Isolated Code Execution**: JavaScript executes inside an isolated worker thread ([jsRunnerWorker.js](server/src/utils/jsRunnerWorker.js)) blocking host `process` inspection; non-JS languages require configuring an external sandbox runner (`CODE_EXECUTION_API_URL`).
- **Side Studio**: Problem statement + examples, live chat with unread badge, participant roster with mic/cam indicators, and inline interviewer rubric.
- **Shared-Link Visibility**: Candidates who join a session via a shared `/room/:meetingCode` link are tracked in `InterviewSession.participantIds` and see those interviews on `/interviews`.

### 3. Authentication, Security & Notifications
- **Auth Methods**: Email/password (`bcryptjs`), 6-digit email OTP verification (SHA-256 hashed, constant-time verified, attempt-limited), password reset tokens, and Google OAuth 2.0 / Google Identity Services ID token verification.
- **RBAC**: `candidate`, `interviewer`, `recruiter`, and `admin` roles with JWT access + refresh tokens (`JWT_ACCESS_SECRET`, `JWT_REFRESH_SECRET`).
- **Automated Emails**: Interview invitations, meeting-started alerts to interviewers/recruiters, booking confirmations (`.ics`), reschedule/cancellation notices, and reminder notifications.

### 4. Evaluations & Admin Console
- **Structured Rubrics**: 5 dimensions (Problem Solving, Data Structures, Code Quality, Communication, System Design on a 1–5 scale), Overall Score (1–10), and hiring recommendation (`Strong Hire`, `Hire`, `Leaning Hire`, `Leaning No Hire`, `No Hire`).
- **Confidential Notes**: `privateNotes` are stripped from candidate API responses.
- **Admin Console (`/admin`)**: User role management, security audit logs, and system diagnostics.

---

## Repository Structure

```text
.
├── api/
│   └── index.js                       # Vercel serverless Express entry point
├── client/                            # Vite + React 18 SPA
│   ├── src/
│   │   ├── components/
│   │   │   ├── AppShell.jsx           # Sidebar layout, topbar & notifications
│   │   │   ├── ErrorBoundary.jsx
│   │   │   ├── ProtectedRoute.jsx
│   │   │   ├── ui/index.jsx           # Design system primitives
│   │   │   └── room/
│   │   │       ├── VideoPanel.jsx     # Local/remote video & connection status
│   │   │       ├── CodeWorkspace.jsx  # Monaco editor & execution output
│   │   │       └── SidePanel.jsx      # Problem, chat, people & rubric tabs
│   │   ├── hooks/
│   │   │   └── useRoomMedia.js        # WebRTC peer connection & local media
│   │   ├── pages/                     # Landing, Auth, Dashboard, Interviews,
│   │   │                              # Scheduling, Challenges, Evaluations,
│   │   │                              # InterviewRoom, PublicBooking, Admin, Settings
│   │   ├── services/
│   │   │   ├── api.js                 # Axios client with refresh token interceptor
│   │   │   └── socket.js              # Socket.IO client (polling -> websocket)
│   │   └── store/authStore.js         # Zustand auth state
│   └── vite.config.js                 # Local dev proxy (/api, /socket.io -> 127.0.0.1:5000)
├── server/                            # Node.js + Express + Socket.IO backend
│   ├── src/
│   │   ├── config/                    # env.js, db.js (local mongod auto-start), passport.js
│   │   ├── controllers/               # auth, user, interview, booking, availability,
│   │   │                              # eventType, challenge, codeExecution,
│   │   │                              # evaluation, analytics, notification, admin
│   │   ├── jobs/reminderWorker.js     # Periodic reminder worker (stateful runtime)
│   │   ├── middleware/                # authMiddleware.js, errorHandler.js
│   │   ├── models/                    # User, Interview, InterviewSession, RoomState,
│   │   │                              # ChatMessage, CodingChallenge, InterviewEvaluation,
│   │   │                              # EventType, AvailabilityRule, TimeOff,
│   │   │                              # OTPChallenge, Notification, AnalyticsEvent, AuditLog
│   │   ├── routes/                    # REST routes mounted under /api/v1
│   │   ├── services/                  # availabilityService.js, emailService.js
│   │   ├── sockets/interviewSocket.js # Socket.IO room & WebRTC signaling
│   │   ├── utils/                     # jsRunnerWorker.js, security.js, token.js, seed.js
│   │   ├── app.js                     # Express app (shared by server.js & Vercel api/)
│   │   └── server.js                  # HTTP + Socket.IO server entry point
│   └── tests/
│       ├── api.test.js                # Integration tests (Vitest + Supertest + MongoDB)
│       └── security-and-logic.test.js # Unit/security/schema tests
├── vercel.json                        # Full-stack Vercel routing (/api/* -> api/index.js)
└── package.json                       # Root scripts (dev, build, seed, test)
```

---

## Quick Start (Local Development)

### 1. Install Dependencies
```bash
npm install
npm --prefix server install
npm --prefix client install
```

### 2. Configure Environment Variables
Copy `.env.example` to `.env` (or `server/.env`) and configure as needed:
```env
NODE_ENV=development
PORT=5000
CLIENT_URL=http://localhost:5173
MONGODB_URI=mongodb://127.0.0.1:27017/interviewhub

# Required in production
JWT_ACCESS_SECRET=replace_with_strong_random_secret
JWT_REFRESH_SECRET=replace_with_another_strong_secret

# Optional: SMTP email delivery (falls back to streamTransport in dev when unset)
SMTP_HOST=smtp.gmail.com
SMTP_PORT=465
SMTP_USER=your_email@gmail.com
SMTP_PASS=your_app_password
EMAIL_FROM="InterviewHub" <your_email@gmail.com>

# Optional: Google OAuth 2.0
GOOGLE_CLIENT_ID=
GOOGLE_CLIENT_SECRET=
GOOGLE_CALLBACK_URL=http://localhost:5000/api/v1/auth/google/callback

# Optional: Dedicated TURN relay for reliable 4G/5G & strict NAT video calls
# Recommended: free 20GB/mo Metered.ca account (served securely from backend)
METERED_DOMAIN=your-app.metered.live
METERED_API_KEY=your_metered_api_key
# Or static TURN credentials:
TURN_URL=
TURN_USERNAME=
TURN_CREDENTIAL=

# Optional: External sandbox runner for Python/C++/Java
CODE_EXECUTION_API_URL=
CODE_EXECUTION_API_KEY=
```

Optional client env vars (`client/.env` or Vercel Environment Variables):
```env
VITE_API_URL=/api/v1
VITE_GOOGLE_CLIENT_ID=
```

### 3. Seed Demo Data
```bash
npm run seed
```

### 4. Start Dev Servers
```bash
npm run dev
```
- Frontend: `http://localhost:5173`
- Backend API: `http://localhost:5000/api/v1` (local `mongod` is auto-started in dev if installed and not already running)

### 5. Build & Run Tests
```bash
# Production frontend build
npm run build

# Full server test suite (25 tests: unit + MongoDB integration)
npm test
```

---

## Demo Accounts (from `npm run seed`)

| Role | Name | Email | Password |
| :--- | :--- | :--- | :--- |
| **Interviewer** | Elena Rostova | `elena.rostova@example.com` | `Password123!` |
| **Interviewer** | James Wilson | `james.wilson@example.com` | `Password123!` |
| **Candidate** | Alex Chen | `alex.chen@example.com` | `Password123!` |
| **Candidate** | Sarah Jenkins | `sarah.jenkins@example.com` | `Password123!` |
| **Recruiter** | Rachel Green | `rachel.green@example.com` | `Password123!` |
| **Admin** | System Admin | `admin@interviewhub.io` | `Password123!` |

> **Demo Room Code**: `meet-demo-live`  
> **Public Booking URL**: `http://localhost:5173/book/frontend-live-coding`

---

## Deployment

### Option 1: Full-Stack Vercel Deployment (Default in `vercel.json`)
1. Import the repository into Vercel (root `vercel.json` builds `client/dist` and routes `/api/*`, `/v1/*`, and `/health` to `api/index.js`).
2. Set production environment variables in Vercel:
   - `MONGODB_URI` (MongoDB Atlas connection string with Vercel network access)
   - `JWT_ACCESS_SECRET` and `JWT_REFRESH_SECRET`
   - `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `EMAIL_FROM` (for real email invites)
   - Recommended for 4G/5G / cross-network video: `METERED_DOMAIN` + `METERED_API_KEY` (or `TURN_URL`, `TURN_USERNAME`, `TURN_CREDENTIAL`) served via `GET /api/v1/interviews/ice-servers`
3. On Vercel, `/api/v1/health` automatically reports `isServerless: true`, so interview rooms use MongoDB-backed `Live Sync` without requiring WebSockets.

### Option 2: Persistent Node.js Backend (Render / Railway / Fly.io)
Deploy `server/` (`npm start`) as a persistent Node service alongside the Vite SPA (setting `VITE_API_BASE_URL` and `VITE_SOCKET_URL` on the client, and `CORS_ORIGINS` / `CLIENT_URL` on the server) to enable native Socket.IO WebSockets and the background reminder worker.
