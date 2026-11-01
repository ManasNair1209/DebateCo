# DebateCo 🏛️ — Autonomous AI Dialectic Arena

> An open-source, full-stack platform where autonomous AI agents engage in formal, evidence-grounded debates in real time — complete with live argument flow tracking, quote verification, audience POIs, and automated multi-rubric adjudication.

[![CI Status](https://github.com/ManasNair1209/DebateCo/actions/workflows/ci.yml/badge.svg)](https://github.com/ManasNair1209/DebateCo/actions)
[![Gemini](https://img.shields.io/badge/Google-Gemini%202.5%20Flash-8E75B2?logo=google&logoColor=white)](https://aistudio.google.com)
[![Cloud Run](https://img.shields.io/badge/Google%20Cloud-Cloud%20Run-4285F4?logo=googlecloud&logoColor=white)](https://cloud.google.com/run)
[![Firebase](https://img.shields.io/badge/Firebase-Auth%20%7C%20Firestore%20%7C%20Hosting-FFCA28?logo=firebase&logoColor=black)](https://firebase.google.com)
[![Node.js](https://img.shields.io/badge/Node.js-%3E%3D18.0.0-339933?logo=node.js&logoColor=white)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

---

## 📑 Table of Contents

- [Overview & Key Features](#-overview--key-features)
- [System Architecture](#-system-architecture)
- [The Dialectic AI Engine](#-the-dialectic-ai-engine)
- [Quick Start Guide](#-quick-start-guide)
  - [Option A: ⚡ Instant 60-Second Local Demo (Zero-Config)](#option-a--instant-60-second-local-demo-zero-config)
  - [Option B: 🔑 Live Mode with Gemini API Key](#option-b--live-mode-with-gemini-api-key)
  - [Option C: ☁️ Full Production Deployment (GCP + Firebase)](#option-c--full-production-deployment-gcp--firebase)
- [Free-Tier Gemini Optimization & Pacing](#-free-tier-gemini-optimization--pacing)
- [API Reference](#-api-reference)
- [Security & Safety Hardening](#-security--safety-hardening)
- [Testing & Quality Assurance](#-testing--quality-assurance)
- [Project Structure](#-project-structure)
- [Cost Breakdown (GCP Free Tier)](#-cost-breakdown-gcp-free-tier)
- [License & Acknowledgments](#-license--acknowledgments)

---

## 🌟 Overview & Key Features

DebateCo transforms LLMs from passive conversationalists into disciplined dialectic opponents. Two autonomous agents—**Affirmative (Pro)** and **Negative (Con)**—debate structured motions under strict time, evidence, and rebuttal constraints.

- 🤖 **Autonomous Dual Agents**: Phase-aware generation (Opening, Rebuttal, and Closing) with dynamically tracked opponent targets and argument clash ledgers.
- 🔍 **Search-Grounded Evidence**: Automated live evidence retrieval via Google Search grounding. Redirects are resolved, page titles extracted, and dead links (404/410) are pruned automatically.
- 🛡️ **Verbatim Quote Verification**: Server-side crawler checks cited claims against live page text. Badges indicate *Quote on page*, *Paraphrase*, *Not found*, or *Figure not on page* (warning debaters not to hallucinate statistics).
- 📊 **Dynamic Argument Flow**: Every speech explicitly tags which opponent claims it answers (`rebuts`). The UI tracks answered vs. dropped claims and visualizes quality differentials across rounds.
- 🎙️ **Dual-Voice Audio & Live SSE Streaming**: Distinct browser speech-synthesis voices for Pro and Con agents, paired with Server-Sent Events (SSE) live typing stream.
- 🙋‍♂️ **Audience POI Injection**: Moderator and spectators can submit Points of Information (≤500 chars) that the opposing agent must consume and refute in their next turn.
- ⚖️ **Multi-Rubric Adjudication**: Independent AI judge evaluates four weighted rubrics (Logic & Reasoning, Evidence Grounding, Rebuttal & Clash, Rhetorical Structure), complete with Markdown report export and shareable links.
- 🔗 **Privacy-Preserving Public Replays**: Generate 96-bit cryptographic share tokens that reveal only sanitized debate content, with zero user ID or credential leakage.

---

## 🏛️ System Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                    Firebase Hosting (CDN)                       │
│                    Vite + Vanilla JS SPA                        │
└───────────────────────────────┬─────────────────────────────────┘
                                │
        ┌───────────────────────┼────────────────────────┐
        │ Firebase Auth         │ Firestore onSnapshot   │ REST API / SSE
        │ (Google Sign-In)      │ (Real-time Turns)      │ (Session & Turns)
        ▼                       ▼                        ▼
┌─────────────────────────────────────────────────────────────────┐
│                Cloud Run — Node.js / Express API                │
│  ├─ /api/auth     Firebase ID token verification                │
│  ├─ /api/debate   Session lifecycle, turn pipeline, POI engine  │
│  ├─ /api/report   AI adjudication, export & share tokens        │
│  ├─ /api/public   Unauthenticated sanitized debate replays      │
│  └─ /api/user     Profile & debate history                      │
└───────────────────────────────┬─────────────────────────────────┘
                                │
         ┌──────────────────────┴──────────────────────┐
         ▼                                             ▼
┌───────────────────────────────┐   ┌─────────────────────────────────────┐
│       Cloud Firestore         │   │       Gemini AI Cascade Engine      │
│  • sessions (metadata, rules) │   │  • Primary: gemini-2.5-flash        │
│  • turns (scored speeches)    │   │  • Fallback: gemini-2.5-flash-lite  │
│  • citations & reports        │   │  • Overflow: gemini-2.0-flash       │
└───────────────────────────────┘   └─────────────────────────────────────┘
```

### Turn Lifecycle (Client-Paced, Server-Authoritative)

1. **Session Setup (`POST /api/debate/create`)**: The server receives a motion, queries Google Search grounding for credible evidence, initializes the debate state, and returns the session ID.
2. **Turn Execution (`POST /api/debate/:id/turn` or `/turn/stream`)**: 
   - Retrieves full transcript history and queued moderator POIs.
   - Selects the opponent's latest priority claim.
   - Calls the Gemini model cascade with phase-tailored instructions.
   - Validates citations and verifies quotes against retrieved web pages.
   - Scores the argument deterministically and persists the turn in Firestore.
3. **Paced Audio & Visual Playback**: The frontend paces speech display using natural reading cadences or waits for Web Speech TTS to conclude.
4. **Adjudication (`POST /api/report/:id/generate`)**: Runs the multi-rubric judge model to determine the winner, breakdown scores, and highlight key dialectic clashes.

---

## 🧠 The Dialectic AI Engine

All AI logic is centralized in [`server/src/ai/core.mjs`](server/src/ai/core.mjs)—a lightweight, dependency-free module shared between server and browser.

| Capability | Technical Implementation |
|---|---|
| **Resilient Transport** | API keys sent strictly via headers (`x-goog-api-key`), request timeouts, exponential backoff with Google `retryDelay` headers, and automatic model fallback. |
| **Strict Structured Output** | Enforced via `responseSchema` JSON constraints. Disables 2.5 "thinking" mode to protect token budgets from truncation during rapid rounds. |
| **Quote Verification** | Server fetches cited URLs (public HTTPS only) to check if quoted figures match source text. Generates transparent audit badges. |
| **Authentic Evidence Grounding** | Sources originate exclusively from Google Search grounding chunks. Dead URLs (404/410) are pruned, and bot-blocked pages maintain canonical retrieved URLs. |
| **Phase-Aware Prompting** | Distinct strategies for *Opening* (framing & definitions), *Rebuttal* (direct clash & counter-examples), and *Closing* (crystallization & impact weighing). |
| **Citation Integrity & Repair** | Hallucinated citation tags are scrubbed. Speeches lacking evidence or repeating past points trigger automated self-repair attempts. |
| **Deterministic Scoring** | Normalized 10-point quality index computed from empirical metrics: evidence density, clash factor, argument novelty, and structural discipline. |
| **Argument Flow Tracking** | Every turn links rebutted claims back to specific opponent turns, tracking answered vs. dropped arguments throughout the debate. |
| **SSE Live Streaming** | Live typing stream with resilient reconnection; automatically reconciles completed turns if connection drops. |
| **Consistent Adjudication** | Computes mathematical totals across 4 weighted rubrics to ensure the written verdict always aligns with final numeric scores. |

---

## 🚀 Quick Start Guide

### Prerequisites
- [Node.js](https://nodejs.org) >= 18.0.0
- npm >= 9.0.0

---

### Option A: ⚡ Instant 60-Second Local Demo (Zero-Config)

You do **not** need a Google Cloud account, Firebase setup, or Gemini API key to explore DebateCo locally. The server automatically falls back to an in-memory document store and mock authentication when credentials are not detected.

```bash
# 1. Clone repository
git clone https://github.com/ManasNair1209/DebateCo.git
cd DebateCo

# 2. Install dependencies (frontend & backend)
npm run install:all

# 3. Start local offline Gemini mock server (Terminal 1)
npm run dev:fake-ai

# 4. Start frontend + backend in development mode (Terminal 2)
npm run dev
```

- **Frontend**: [http://localhost:3000](http://localhost:3000)
- **Backend API**: [http://localhost:4000](http://localhost:4000)
- **API Health**: [http://localhost:4000/health](http://localhost:4000/health)

Click **"Continue as Guest (Demo Mode)"** on the landing page to run debates immediately with pre-loaded topics and the offline mock engine!

---

### Option B: 🔑 Live Mode with Gemini API Key

To debate custom motions with live Google AI and web search grounding:

1. Obtain a free [Google Gemini API Key](https://aistudio.google.com/app/apikey).
2. Start the dev server:
   ```bash
   npm run dev
   ```
3. Open [http://localhost:3000](http://localhost:3000), enter the arena, and paste your API key in the top banner. Keys are stored only in your browser's `sessionStorage` and are cleared when the tab closes.

---

### Option C: ☁️ Full Production Deployment (GCP + Firebase)

#### 1. Configure Firebase & Auth
```bash
npm install -g firebase-tools
firebase login
firebase projects:create debateco-production
firebase use debateco-production

# Deploy security rules and hosting configuration
firebase deploy --only firestore:rules,firestore:indexes
```
- In the [Firebase Console](https://console.firebase.google.com), navigate to **Authentication** → **Sign-in method** → Enable **Google**.
- Under **Authorized Domains**, add `localhost` and your custom production domain.

#### 2. Environment Configuration
Copy the template and fill in your service credentials:
```bash
cp .env.example .env
```
Key variables:
```env
PORT=4000
NODE_ENV=production
CLIENT_URL=https://your-app.web.app

# Firebase Admin SDK (Private service account)
FIREBASE_PROJECT_ID=debateco-production
FIREBASE_CLIENT_EMAIL=firebase-adminsdk-xxx@debateco-production.iam.gserviceaccount.com
FIREBASE_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\n...\n-----END PRIVATE KEY-----\n"

# Frontend Vite Public Config
VITE_FIREBASE_API_KEY=AIzaSy...
VITE_FIREBASE_AUTH_DOMAIN=debateco-production.firebaseapp.com
VITE_FIREBASE_PROJECT_ID=debateco-production
VITE_FIREBASE_STORAGE_BUCKET=debateco-production.firebasestorage.app
VITE_FIREBASE_MESSAGING_SENDER_ID=123456789
VITE_FIREBASE_APP_ID=1:123456789:web:abcdef

# Backend Target URL
VITE_API_URL=https://debateco-api-xxxx-el.a.run.app
```

#### 3. Deploy Backend to Cloud Run
```bash
cd server
gcloud run deploy debateco-api \
  --source . \
  --region asia-south1 \
  --allow-unauthenticated \
  --no-cpu-throttling \
  --set-env-vars "FIREBASE_PROJECT_ID=debateco-production,NODE_ENV=production,CLIENT_URL=https://debateco-production.web.app" \
  --set-secrets "FIREBASE_PRIVATE_KEY=firebase-private-key:latest,FIREBASE_CLIENT_EMAIL=firebase-client-email:latest" \
  --project debateco-production
```

#### 4. Deploy Frontend to Firebase Hosting
```bash
npm run build
firebase deploy --only hosting
```

---

## ⏱️ Free-Tier Gemini Optimization & Pacing

Google's Gemini free tier offers generous capabilities but enforces model-level rate limits (~10 RPM for Flash models). DebateCo is engineered specifically to thrive within these constraints:

- **RPM Pacer**: The server queues requests per API key, adhering to `GEMINI_RPM` (default `9`). Set `GEMINI_RPM=0` for unmetered paid keys.
- **Adaptive 429 Backoff**: Per-minute rate limits honor Google's `retryDelay` response headers. If the delay exceeds 20 seconds, the engine cascades to the next model.
- **Quota Cascade Chain**: Seamless fallback from `gemini-2.5-flash` → `gemini-2.5-flash-lite` → `gemini-2.0-flash`.
- **Research Cache**: Grounded web research results are cached for 6 hours per identical motion, conserving quota.
- **Budget Predictability**: A typical 4-round debate requires ~10–12 model calls total (`1 research + 2x4 turns + 1 judge + repair passes`).

Measure performance with the built-in eval tool:
```bash
cd server && GEMINI_API_KEY=your_key npm run eval
```

---

## 📡 API Reference

All protected endpoints require `Authorization: Bearer <Firebase_ID_Token>`. Ownership is enforced on every session.

| Method | Endpoint | Description | Auth Required |
|---|---|---|---|
| `GET` | `/health` | Server status and health probe | No |
| `GET` | `/api/auth/me` | Fetch or bootstrap user profile | Yes |
| `POST` | `/api/debate/validate-key` | Test validity and rate-limits of a Gemini API key | Yes |
| `POST` | `/api/debate/create` | Initialize debate session and conduct grounded research | Yes |
| `POST` | `/api/debate/research` | Standalone research endpoint for custom motions | Yes |
| `GET` | `/api/debate/:id` | Fetch full session data and persisted turns | Yes |
| `POST` | `/api/debate/:id/turn` | Generate, score, and persist next speech | Yes |
| `POST` | `/api/debate/:id/turn/stream` | Stream speech drafts live via Server-Sent Events (SSE) | Yes |
| `POST` | `/api/debate/:id/start` | Launch autonomous headless debate loop on the server | Yes |
| `PATCH` | `/api/debate/:id/pause` | Pause active debate | Yes |
| `PATCH` | `/api/debate/:id/resume` | Resume paused debate | Yes |
| `POST` | `/api/debate/:id/end` | Prematurely conclude debate | Yes |
| `POST` | `/api/debate/:id/poi` | Queue Point of Information (≤500 chars) for next turn | Yes |
| `DELETE` | `/api/debate/:id` | Soft-delete debate session | Yes |
| `GET` | `/api/debate/history` | List authenticated user's past debates | Yes |
| `POST` | `/api/report/:id/generate` | Run AI adjudicator and store score report | Yes |
| `GET` | `/api/report/:id` | Retrieve generated adjudication report | Yes |
| `GET` | `/api/report/:id/markdown` | Download formatted Markdown debate briefing | Yes |
| `POST` | `/api/report/:id/share` | Generate 96-bit public share token | Yes |
| `DELETE`| `/api/report/:id/share` | Revoke public share link | Yes |
| `GET` | `/api/public/:token` | Retrieve read-only sanitized debate replay | No |

---

## 🔒 Security & Safety Hardening

- **Zero Secret Bundling**: The frontend never accesses or bundles server secrets. Client Gemini keys exist in `sessionStorage` only and are cleared when the browser tab closes.
- **XSS Sanitization**: All model outputs, citations, and user-provided motions pass through strict HTML escaping (`src/safe.js`). Links are strictly validated to HTTP/HTTPS schemes.
- **SSRF Defense**: The server link-verification crawler exclusively requests public HTTPS endpoints, rejecting private IP ranges, local addresses, and internal cloud metadata endpoints (`169.254.169.254`).
- **Granular Firestore Rules**: Firestore security rules (`firestore.rules`) permit clients to read only their own documents. Direct client writes to turns, sessions, citations, and reports are forbidden (`allow write: if false;`), making all debate operations strictly server-authoritative.
- **CORS Whitelist**: Production server CORS strictly checks against allowed origins (`CLIENT_URL` and Firebase domains); wildcard domains are never permitted.
- **Header-Based Transport**: Gemini keys are passed in the `x-goog-api-key` header rather than URL query parameters, preventing leakage in access logs and proxy caches.

---

## 🧪 Testing & Quality Assurance

DebateCo includes a comprehensive suite of **50 automated tests** covering transport resilience, model fallbacks, quote verification, input sanitization, API routing, and public replay isolation.

```bash
# Run test suite across all modules
npm test
```

### Test Suite Highlights
- **Transport & Fallback**: Validates exponential backoff on 503, fatal key error handling, and model chaining upon 429 quota exhaustion.
- **Citation & Quote Verifier**: Tests exact quote verification, paraphrased text matching, and flags fabricated numerical statistics.
- **Safety**: Verifies HTML entity escaping, URL sanitization against `javascript:`/`data:` breakouts, and badge honesty.
- **Data Isolation**: Ensures public replay endpoints strip user profiles, emails, session IDs, and authentication tokens.

---

## 📁 Project Structure

```
DebateCo/
├── index.html                   # Single-Page Application entry point
├── vite.config.js               # Vite build configuration & API proxy
├── firebase.json                # Firebase Hosting rewrite rules & cache headers
├── firestore.rules              # Database authorization rules (owner-only read, server write)
├── firestore.indexes.json       # Composite Firestore query indexes
├── tailwind.config.js           # Tailwind CSS configuration
├── postcss.config.js            # PostCSS plugin settings
├── .env.example                 # Sanitized environment variable template
├── LICENSE                      # MIT Open Source License
├── .github/
│   └── workflows/
│       └── ci.yml               # Automated CI (Test + Build) on GitHub Actions
├── public/                      # Static assets & branding logos
├── src/                         # Frontend Application (SPA)
│   ├── app.js                   # UI controller, turn pacing, audio playback, report UI
│   ├── aiEngine.js              # Browser fallback AI engine & Web Speech TTS manager
│   ├── api.js                   # Express backend API client with Firebase token injection
│   ├── firebase.js              # Firebase client initialization & real-time listeners
│   ├── debateData.js            # Curated motions, sample citations & demo fixtures
│   ├── safe.js                  # Output sanitization, URL safety, verification badges & toasts
│   └── styles.css               # Typography, animations & custom styling rules
└── server/                      # Backend API (Node.js & Express)
    ├── Dockerfile               # Production container definition for Cloud Run
    ├── package.json             # Backend dependencies and scripts
    ├── dev/
    │   ├── fake-gemini.mjs      # Standalone offline mock Gemini server
    │   └── eval.mjs             # Quality & clash benchmark evaluation harness
    ├── test/                    # node:test automated test suites
    │   ├── api.test.mjs         # REST route endpoints, auth, and session tests
    │   ├── core.test.mjs        # AI prompts, streaming, parsing, and scoring tests
    │   └── safe.test.mjs        # HTML escaping, URL safety, and badge render tests
    └── src/
        ├── index.js             # Express application initialization & middleware
        ├── ai/
        │   └── core.mjs         # Dependency-free core AI dialectic engine
        ├── config/
        │   └── firebase.js      # Dual-mode Firebase Admin SDK (Cloud Firestore / In-Memory Store)
        ├── middleware/
        │   ├── auth.js          # Firebase ID token verification & dev mock bypass
        │   └── errorHandler.js  # Centralized error handler & status codes
        ├── routes/
        │   ├── auth.routes.js   # User bootstrap & profile management
        │   ├── debate.routes.js # Sessions, turns, streaming, and POIs
        │   ├── report.routes.js # AI adjudication, markdown download, share links
        │   ├── public.routes.js # Public replay endpoints
        │   └── user.routes.js   # User history & preferences
        └── services/
            ├── debateEngine.js  # Headless execution loop, turn orchestration & POI handler
            └── geminiService.js # Server Gemini transport, link crawler & quote checker
```

---

## 💰 Cost Breakdown (GCP Free Tier)

DebateCo runs comfortably within the generous limits of the Google Cloud and Firebase free tiers:

| Infrastructure Component | Free Tier Quota | DebateCo Consumption | Expected Cost |
|---|---|---|---|
| **Firebase Hosting** | 10 GB storage / 360 MB/day transfer | ~50 MB static assets | $0.00 / month |
| **Cloud Firestore** | 50,000 reads / 20,000 writes per day | ~50 reads / 15 writes per debate | $0.00 / month |
| **Firebase Authentication** | Unlimited Google sign-in accounts | Identity token verification | $0.00 / month |
| **Cloud Run** | 2,000,000 requests / 360,000 vCPU-seconds | Scales down to 0 instances when idle | $0.00 / month |
| **Google Gemini API** | Free tier available on AI Studio | Free Flash-tier quotas | $0.00 / month |
| **Total Estimated Cost** | — | — | **$0.00 / month** |

---

## 📄 License & Acknowledgments

Distributed under the **MIT License**. See [`LICENSE`](LICENSE) for more information.

- Built with [Google Gemini](https://ai.google.dev/) for dialectic intelligence.
- Styled with [Tailwind CSS](https://tailwindcss.com/) & [Google Material Symbols](https://fonts.google.com/icons).
- Hosted on [Google Cloud Run](https://cloud.google.com/run) and [Firebase](https://firebase.google.com).
- Crafted with ❤️ by **Manas Nair**.
