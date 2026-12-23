# Google Calendar setup

Each agent connects their own Google account from Workspace → Calendar. Tokens are stored encrypted on the server and never returned to the browser or team members. The connection reads calendars and events for the upcoming 90 days. Disconnect deletes the stored connection and attempts to revoke it at Google.

Configure a Google Cloud project with the Calendar API enabled, an OAuth consent screen, and a Web application OAuth client. Register this exact redirect URI:

https://iagent-production-71267844.up.railway.app/api/calendar/callback

Set these Railway environment variables privately:

- GOOGLE_CLIENT_ID
- GOOGLE_CLIENT_SECRET
- GOOGLE_REDIRECT_URI (the URI above)
- CALENDAR_TOKEN_KEY (a persistent 32-byte key encoded as 64 hexadecimal characters; generate with `openssl rand -hex 32`)
- APP_URL (canonical public application origin for intake links)

Keep the encryption key stable across deployments. Configure Google test users while the OAuth app is in testing, or complete Google's publishing/verification requirements before opening Calendar connections to all agents.

No credentials were available during implementation. Real Google consent, token refresh, and calendar reads require this setup and an account connection before end-to-end verification is possible.

# Workspace release scope

Included: case stages and requirement checklists, manual communication history, task completion/snoozing, source conversion tables, read-only Google Calendar, expiring single-use intake links, and an offline reference fallback without caching client data.

Still to build: offline client draft replay/conflict resolution, carrier document ingestion and version editing, automated outreach delivery, AI call transcription/summaries, deeper carrier status integrations, and carrier-sourced proposals. Expiring client coverage review snapshots are now included. Current reference v1 identifies its source but has no verified publication date. Current intake collects contact and coverage goals only; health/tobacco/age must be verified before matching.


# Veteran coverage reviews

Home → Demographic Client Profiles → Veterans & Military Families provides three starting templates: transition, family/mortgage, and final expense/legacy. Inputs are examples that require client verification. Veteran status is saved separately and does not affect the underwriting engine. The guided walkthrough and Workspace → Cases both expose optional veteran coverage fields. Selecting a next review date in the walkthrough creates or updates a linked CRM task on save.

VA resource links were reviewed December 23, 2026. The app links to current official guidance instead of calculating VA eligibility, deadlines, or benefits. The private agency is identified as unaffiliated with VA or the military.

Client review links expose a fixed snapshot of coverage goals/budget and an optional carrier/product discussion, omit private health/contact information, expire after seven days, and accept one response. Creating a link is restricted to the record owner. Links are shared manually by the agent; the app does not send messages automatically.
