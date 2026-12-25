# iAgent

An iOS-style Liquid Glass agent copilot, CRM, and AI Voice & SMS Call Center for modern life insurance agencies and IMOs.

## Core Features

- **Guided Call Walkthrough & Underwriting Engine**: Step-by-step intake with **Agent Copilot** and **DIY Client** modes, live carrier ranking, Pivot Ladder placement (Steps 1–5), 35 Final Expense health conditions, Mortgage Protection / Term knockouts, and 226 mapped medications.
- **Built-in CRM & Pipeline**: Kanban/List pipeline, e-App Copy Sheet, Policy & AP tracking, activity timeline, CSV/JSON export, and one-click AI call summary syncing into client notes.
- **AI Voice & SMS Call Center (Private Beta / Owner-Only)**:
  - Outbound calling & live recordings via **ElevenLabs Conversational AI + Twilio**
  - Real-time transcript sync, audio playback, and live Twilio balance tracking
  - In-app **Live Voice Picker** with one-click voice previews, speed, and stability tuning
  - Two-way SMS outreach with OpenAI drafts, natural auto-replies, and `STOP` opt-out handling
  - **8:00 AM Daily Executive Briefing & Auto-Tasks** plus performance & sentiment analytics
  - **Work Hours Schedule** & automated queue controls
- **4-Tier Credit Billing & Whop Integration**:
  - Starter ($49/mo · 300 credits), Growth ($99/mo · 900 credits), Pro ($179/mo · 2,000 credits), Agency ($299/mo · 4,500 credits)
  - One-time credit top-up packs (250 / 1,000 / 3,000 credits)
  - 30-day cycle auto-reset, hard stop on limit (`402`), Whop webhook (`/api/billing/whop/webhook`), and Owner Admin billing panel
- **Business & Team Analytics**: Total/Personal/Downline AP, commissions & overrides, leaderboards, Social Media flyer studio, and Private Client Policy Review with downloadable Agent Passport card PNG.

## Stack

- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4
- **Backend**: Express 5 + PostgreSQL (`server/index.mjs`, `server/aiOutreach.mjs`, `server/billing.mjs`, `server/calendar.mjs`, `server/reviews.mjs`, `server/intake.mjs`)
- **Deployment**: Railway (`railway.json`)

## Local Development

```bash
npm install
npm run dev      # Frontend (Vite)
npm run dev:api  # Backend (Express)
```

## Build & Verify

```bash
npm run build
node --check server/index.mjs server/aiOutreach.mjs server/billing.mjs
```

> **Disclaimer**: Always confirm final eligibility, product availability, and underwriting guidelines in each carrier's current agent guide before submitting an application. Never ask for SSNs or bank numbers via AI calls or browser storage.
