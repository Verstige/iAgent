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

Still to build: offline client draft replay/conflict resolution, carrier document ingestion and version editing, automated outreach delivery, AI call transcription/summaries, deeper carrier status integrations, and client proposal/review portals. Current reference v1 identifies its source but has no verified publication date. Current intake collects contact and coverage goals only; health/tobacco/age must be verified before matching.
