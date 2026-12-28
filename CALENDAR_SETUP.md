# Google Calendar setup

Agents open Workspace → Calendar → Connect Google Calendar, sign in to Google, and approve access. Each agent connects their own account. The connection bar shows status and supports disconnect.

The server uses the Composio SDK connected accounts OAuth flow, not MCP. Composio manages Google credentials; API keys stay on the server.

Administrator setup:

1. Create an enabled Google Calendar OAuth auth config in Composio with calendar read/write access.
2. Set `COMPOSIO_API_KEY` privately in Railway. `COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID` defaults to `ac_sHIE6rNOQb_N` (project `pr_MaZ3ayKYb7Q5`); legacy `COMPOSIO_GCAL_AUTH_CONFIG_ID` is also supported as an override.
3. Set `APP_URL` to the canonical HTTPS application origin. Allow its `/api/calendar/composio/callback` callback in the OAuth configuration.
4. Deploy, connect a test account, create an appointment, confirm it in Google, and confirm Google events and busy slots appear in iAgent. Disconnect and verify status clears.

Bookings push to Google Calendar. Google events are read into the calendar view and Google busy times inform booking availability. This is not a background reconciliation service: Google edits are displayed on refresh and do not rewrite local booking records. Legacy direct Google OAuth connections remain read-only.

Live consent and calendar operations require administrator configuration and a real connected account; automated tests use injected SDK clients.

# Workspace release scope

Included: case stages and requirement checklists, manual communication history, task completion/snoozing, source conversion tables, read-only Google Calendar, expiring single-use intake links, and an offline reference fallback without caching client data.

Still to build: offline client draft replay/conflict resolution, carrier document ingestion and version editing, automated outreach delivery, AI call transcription/summaries, deeper carrier status integrations, and carrier-sourced proposals. Expiring client coverage review snapshots are now included. Current reference v1 identifies its source but has no verified publication date. Current intake collects contact and coverage goals only; health/tobacco/age must be verified before matching.


# Veteran coverage reviews

Home → Demographic Client Profiles → Veterans & Military Families provides three starting templates: transition, family/mortgage, and final expense/legacy. Inputs are examples that require client verification. Veteran status is saved separately and does not affect the underwriting engine. The guided walkthrough and Workspace → Cases both expose optional veteran coverage fields. Selecting a next review date in the walkthrough creates or updates a linked CRM task on save.

VA resource links were reviewed December 23, 2026. The app links to current official guidance instead of calculating VA eligibility, deadlines, or benefits. The private agency is identified as unaffiliated with VA or the military.

Client review links expose a fixed snapshot of coverage goals/budget and an optional carrier/product discussion, omit private health/contact information, expire after seven days, and accept one response. Creating a link is restricted to the record owner. Links are shared manually by the agent; the app does not send messages automatically.
