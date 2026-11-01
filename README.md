# DebateCo 🏛️ — Autonomous AI Dialectic Arena

> AI-powered formal debate platform where two autonomous Gemini agents argue opposing sides of complex motions in real time.

[![Firebase Hosting](https://img.shields.io/badge/Firebase-Hosting-orange?logo=firebase)](https://firebase.google.com)
[![Cloud Run](https://img.shields.io/badge/Google%20Cloud-Cloud%20Run-blue?logo=googlecloud)](https://cloud.google.com/run)
[![Gemini](https://img.shields.io/badge/Google-Gemini%202.5%20Flash-purple?logo=google)](https://aistudio.google.com)

---

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│  Firebase Hosting (CDN)                                 │
│  Vite + Vanilla JS SPA                                  │
└─────────────┬───────────────────────────────────────────┘
              │ Firebase Auth (Google Sign-In)
              │ Firestore onSnapshot (real-time turns)
              │ REST API calls
              ▼
┌─────────────────────────────────────────────────────────┐
│  Cloud Run — Node.js / Express API                      │
│  ├─ /api/auth     Firebase token verification           │
│  ├─ /api/debate   Session CRUD + engine control         │
│  ├─ /api/report   AI adjudication + Markdown export     │
│  └─ /api/user     Profile + stats                       │
└─────────────┬───────────────────────────────────────────┘
              │
     ┌────────┴────────┐
     ▼                 ▼
  Firestore         Gemini 2.5 Flash → 2.0 → 1.5
  (sessions,        (grounded research, turns,
  turns, reports)    adjudication)
```

**Flow (client-paced, server-authoritative):**
1. `POST /api/debate/create` — the server researches evidence with Google Search grounding and stores the session.
2. For every speech the arena calls `POST /api/debate/:id/turn`. The server loads the transcript, consumes any queued
   moderator POI, generates the speech, validates its citations, scores it, and persists it to Firestore.
3. The client paces playback (reading time, or waiting for text-to-speech to finish).
4. `POST /api/report/:id/generate` runs the AI adjudicator and stores the report; the history view and Markdown export read from it.

A fully headless mode (`POST /api/debate/:id/start`) runs the same pipeline server-side while the client listens via Firestore `onSnapshot`.
If the backend is unreachable the browser falls back to the same AI core directly (with your key) so a debate never dead-ends.

---

## The AI Engine

All AI logic lives in one dependency-free module, [`server/src/ai/core.mjs`](server/src/ai/core.mjs), imported by both the server and the browser.

| Capability | How it works |
|---|---|
| **Resilient transport** | Key sent in a header (never the URL), per-request timeout, exponential backoff honouring `retryDelay`, model fallback chain, fatal-key detection. |
| **Structured output** | `responseSchema`-constrained JSON; 2.5 "thinking" is disabled so tokens are never spent before the answer is truncated. |
| **Quote verification** | The server fetches each cited page (public `https` only, redirects re-validated) and checks whether the claimed finding really appears on it. Badges: *Quote on page*, *Paraphrase*, *Not found*, and *Figure not on page* when a statistic is missing — the debater prompt is then told not to repeat that number. |
| **Evidence you can open** | Citations are built only from pages Google Search itself retrieved (grounding chunks) paired with the sentence attributed to each — the model never writes a URL. The server resolves each redirect, fetches the page, takes its real title and site name, and **drops 404/410 pages**. Bot-blocked pages keep their real retrieved link. Thin results trigger one broader search (everyday topics need more than journals). If nothing credible is found the agents argue from reasoning alone, and nothing is cited. |
| **Smarter debating** | Phase-aware prompts (opening / rebuttal / closing), a priority target (the opponent's latest key claim), an argument ledger to prevent repetition, and POIs treated as untrusted data. |
| **Citation integrity** | Hallucinated `[Ref #N]` tags are stripped; a draft with no valid citation, or that repeats earlier arguments, triggers a self-repair retry; as a last resort a faithful quote of a real source is injected. |
| **Real scoring** | Per-speech quality index from measurable signals — evidence grounding, direct clash, novelty, length discipline — instead of model self-scores or random numbers. |
| **Argument flow** | Every speech declares which opponent claims it answers (`rebuts`). The arena shows answered vs. dropped arguments and a quality-gap chart; the judge is told which claims went unanswered. |
| **Streaming** | Speeches stream live (`/turn/stream`, Server-Sent Events) with a typing caret; if the stream breaks after the server saved the speech, the client recovers it instead of skipping a turn. |
| **Fair adjudication** | Judge scores four weighted rubrics; the server computes totals and derives the winner (including draws) so verdict and numbers can never disagree. Falls back to a deterministic metrics-based verdict when no judge is available. |

---

---

## Quick Start — Local Development

### Prerequisites
- Node.js 18+
- Firebase CLI (`npm install -g firebase-tools`)
- Google Cloud CLI (`gcloud`) 
- A [Gemini API key](https://aistudio.google.com/app/apikey)

### 1. Clone and Install

```bash
git clone https://github.com/ManasNair1209/DebateCo.git
cd DebateCo
npm run install:all
```

### 2. Firebase Setup

```bash
# Login to Firebase
firebase login

# Create a new project (or use existing)
firebase projects:create debateco-prod

# Initialize Firebase in the project
firebase use debateco-prod
firebase init firestore    # Use existing rules: firestore.rules
firebase init hosting      # Public dir: dist, SPA: yes
```

### 3. Get Firebase Credentials

1. Go to [Firebase Console](https://console.firebase.google.com)
2. Project Settings → Service Accounts → **Generate new private key**
3. Download JSON and extract: `project_id`, `private_key`, `client_email`

Also get Web App Config:
4. Project Settings → Your Apps → Add Web App
5. Copy the `firebaseConfig` object values

### 4. Enable Google Auth

1. Firebase Console → Authentication → Sign-in method
2. Enable **Google** provider
3. Add `localhost` and your production domain to Authorized Domains

### 5. Set Up Environment

```bash
# Copy example
cp .env.example .env

# Fill in all values from steps 3-4
```

```env
FIREBASE_PROJECT_ID=debateco-prod
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n..."
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxx@debateco-prod.iam.gserviceaccount.com

VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=debateco-prod.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=debateco-prod
# ... (other VITE_ vars from Firebase console)

VITE_API_URL=http://localhost:4000
GEMINI_API_KEY=AIzaSy...  # Optional server-side fallback
```

### 6. Run Locally

```bash
npm run dev
```

- Frontend: http://localhost:3000
- Backend API: http://localhost:4000
- Health check: http://localhost:4000/health

---

## Deployment

### Deploy Frontend to Firebase Hosting

```bash
npm run build
firebase deploy --only hosting
```

### Deploy Backend to Cloud Run

```bash
cd server

# Build and deploy (first time — ~3 mins)
gcloud run deploy debateco-api \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --no-cpu-throttling \
  --set-env-vars "FIREBASE_PROJECT_ID=debateco-prod,NODE_ENV=production" \
  --set-secrets "FIREBASE_PRIVATE_KEY=firebase-private-key:latest,FIREBASE_CLIENT_EMAIL=firebase-client-email:latest" \
  --project debateco-prod
```

`--no-cpu-throttling` keeps CPU allocated for the headless engine (`/start`) after its HTTP response returns; the client-paced `/turn` flow does not need it.
Set `CLIENT_URL` to your hosting origin(s) (comma-separated); CORS is an exact-match allow-list.

After deployment, copy the Cloud Run URL and set it as:
```bash
# In your .env
VITE_API_URL=https://debateco-api-xxxx-el.a.run.app
```

Then rebuild and redeploy the frontend.

### Deploy Firestore Rules

```bash
firebase deploy --only firestore
```

---

## API Reference

| Method | Endpoint | Description |
|--------|----------|-------------|
| GET | `/health` | Health check |
| GET | `/api/auth/me` | Get/create user profile |
| POST | `/api/debate/validate-key` | Test Gemini API key |
| POST | `/api/debate/create` | Create session + research grounded evidence |
| POST | `/api/debate/research` | Standalone evidence research |
| GET | `/api/debate/:id` | Session + persisted transcript |
| POST | `/api/debate/:id/turn` | Generate + persist the next speech (consumes queued POI) |
| POST | `/api/debate/:id/turn/stream` | Same as `/turn`, as Server-Sent Events with live drafts |
| POST | `/api/debate/:id/start` | Start the autonomous headless engine |
| PATCH | `/api/debate/:id/pause` | Pause debate |
| PATCH | `/api/debate/:id/resume` | Resume debate |
| POST | `/api/debate/:id/end` | Force-end debate |
| POST | `/api/debate/:id/poi` | Queue a Point of Information (≤500 chars) for the next speech |
| DELETE | `/api/debate/:id` | Delete (soft) a session |
| GET | `/api/debate/history` | User's past sessions |
| POST | `/api/report/:id/generate` | Generate AI adjudication |
| GET | `/api/report/:id` | Get report |
| GET | `/api/report/:id/markdown` | Download Markdown |
| POST / DELETE | `/api/report/:id/share` | Create / revoke a public read-only replay link |
| GET | `/api/public/:token` | Public replay payload (no auth, no user data) |

All endpoints (except `/health`) require an `Authorization` header carrying a Firebase ID token (`Bearer <token>`). Every session route enforces ownership.

---

## Cost Estimate (Google Cloud Free Tier)

| Service | Free Tier | DebateCo Usage |
|---------|-----------|----------------|
| Firebase Hosting | 10GB/month bandwidth | ~Few MB |
| Firestore | 50K reads, 20K writes/day | Well within |
| Firebase Auth | Unlimited users | ✓ Free |
| Cloud Run | 2M req/month, 360K vCPU-sec | Scales to zero |
| **Total** | | **~$0/month for demo** |

---

## Running on a Free-Tier Gemini Key

Free keys are limited per **model**, per minute and per day (roughly 10 requests/min and a few hundred/day for Flash-class models; check the
[current limits](https://ai.google.dev/gemini-api/docs/rate-limits), they change). The harness is built around that:

- **Pacing:** calls are spaced per key to `GEMINI_RPM` (default 9). Set `GEMINI_RPM=0` on a paid key.
- **Quota-aware retries:** a per-minute 429 waits for Google's `retryDelay`; a daily-quota 429 (or a delay > 20 s) skips straight to the next model.
- **Model chain as overflow:** `gemini-2.5-flash → 2.5-flash-lite → 2.0-flash`, each with its own quota bucket.
- **Research cache:** identical motions reuse grounded research for 6 h (grounding has its own small daily allowance).
- **Budget:** a debate costs ≈ `1 research + 2×rounds speeches + 1 judge` calls, plus occasional repair retries. 4 rounds ≈ 10–12 calls.

Measure the agent with `npm run eval` (from `server/`, needs `GEMINI_API_KEY`). It runs full debates and prints citation validity,
repetition, clash, length, judge success, call count and 429s, then gates on thresholds.

## Local Development Without Any Credentials

```bash
npm run dev:fake-ai                                   # fake Gemini on :4999
cd server && GEMINI_API_BASE=http://localhost:4999/v1beta/models npm run dev   # API in in-memory mode
VITE_FIREBASE_API_KEY= npm run dev:client             # demo sign-in (dev only)
```

With no Firebase credentials the API uses an in-memory store and a mock user — **only when `NODE_ENV` is not `production`**.
In production, missing credentials stop the server from starting; they never fall back to the mock user.

## Testing

```bash
npm test      # 44 tests: AI core (retry, fallback, citation integrity, scoring, adjudication) + full API flow
```

The API tests run the real Express app against the in-memory store with a stubbed Gemini transport, covering the
create → turn → POI → report → Markdown flow, the headless engine, ownership enforcement, and input validation.

## Security Notes

- Gemini keys are sent per request over TLS, kept in `sessionStorage` only, never persisted server-side, and never read from `VITE_*` variables (those are public).
- All LLM-, search-, and user-originated text is HTML-escaped before rendering; source links are restricted to `http(s)`.
- Server-side link checks only touch public `https` hosts (no IPs/private ranges, no redirects).
- Rate limits are per user and per route; AI endpoints have tighter limits than reads.
- Share links use 96-bit random tokens, expose only debate content (never user ids, names, e-mails or keys), and can be revoked at any time.
- Set `SKIP_LINK_CHECK=1` to disable server-side page fetching (offline development).

---

## Project Structure

```
DebateCo/
├── index.html              # SPA entry
├── vite.config.js          # Vite + API proxy
├── firebase.json           # Firebase Hosting + Firestore
├── firestore.rules         # Firestore security rules
├── .env.example            # Environment variable template
├── tailwind.config.js      # Tailwind build (no CDN)
├── .github/workflows/ci.yml # Tests + production build on every push
├── src/
│   ├── app.js              # Arena controller (pacing, rendering, report)
│   ├── aiEngine.js         # Browser fallback client + text-to-speech
│   ├── safe.js             # HTML escaping, URL safety, verification badges, toasts
│   ├── debateData.js       # Preset topics + scripted demo replays
│   ├── firebase.js         # Firebase SDK + real-time listeners
│   └── api.js              # Backend API client
└── server/
    ├── Dockerfile
    ├── test/               # node:test suites (core + API)
    ├── dev/fake-gemini.mjs # Offline Gemini stand-in
    └── src/
        ├── index.js
        ├── ai/core.mjs     # Shared AI engine (prompts, validation, scoring, adjudication)
        ├── config/firebase.js
        ├── middleware/     # auth, errorHandler
        ├── routes/         # auth, debate, report, user
        └── services/
            ├── geminiService.js  # Server adapter over the AI core (+ link checks)
            └── debateEngine.js   # Turn pipeline, POI consumption, headless loop, finalisation
```

---

*Built with ❤️ by Manas Nair — DebateCo Dialectic Systems*
