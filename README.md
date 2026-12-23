# iAgent

An iOS-style Liquid Glass agent copilot and built-in CRM for Family First Life agents.

## Features

- **Guided Call Walkthrough**: Step-by-step intake with **Agent Copilot** and **DIY Client** modes, live carrier ranking, Pivot Ladder placement (Steps 1–5), and instant Guaranteed Issue detection.
- **Health & Rx Knockout Engine**: Covers 35 Final Expense health conditions with smart follow-up timing questions, Mortgage Protection / Term knockouts, and 226 medications mapped across Mutual of Omaha, Americo, Corebridge, and Transamerica.
- **Local AI Assistant (No External API)**: Floating assistant that reads your live CRM clients, tasks, policies, team roll-up, 35 health conditions, 226 medications, and a curated 30-topic insurance knowledge base (objections, scripts, commissions, chargebacks, persistency, compliance, underwriting).
- **Business & Team Analytics**: Full agency dashboard with Total/Personal/Downline AP, estimated commissions & overrides, 6-month AP bar chart, carrier mix donut chart, conversion funnel, team leaderboard, and multi-level upline/downline account switcher (add team members so sales automatically roll up to their upline).
- **Built-in CRM**: Pipeline Kanban and List views, search/filters, **Contract-Ready e-App Copy Sheet** (one-click copy per field or copy all), Policy & AP tracker, call/SMS/email activity timeline, and CSV/JSON export.
- **Carrier & Knockout Lookup**: Carrier cards with AM Best ratings and pitch scripts, interactive Agency Fit Scores radar chart, searchable conditions matrix, Rx table, Term/MP knockouts, Pivot Ladder, and Quick Rules.
- **Reminders & Tasks Hub**: Overdue, Today, Upcoming, Open, and Done task queues linked to clients, with snooze buttons and optional browser alerts.
- **Local-First Storage**: All CRM clients, tasks, notes, and preferences persist in browser `localStorage`.

> **Disclaimer**: Always confirm final eligibility, product availability, and underwriting guidelines in each carrier's current agent guide before submitting an application. Do not store full SSNs or bank account numbers in browser storage.

## Local Development

```bash
npm install
npm run dev
```

## Build

```bash
npm run build
npm run preview
```

## Deployment

Pushes to `main` automatically build and deploy to GitHub Pages via `.github/workflows/deploy.yml`.
