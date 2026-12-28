# Gmail and Google Calendar through Composio

Create separate Gmail and Google Calendar OAuth auth configurations in your Composio project. Enable the corresponding Google APIs and the read/write permissions needed for mail and event creation. For custom Google OAuth credentials, register the redirect URI supplied by Composio in Google Cloud.

Set Railway variable privately: `COMPOSIO_API_KEY` (required). The app defaults to Composio project `pr_MaZ3ayKYb7Q5`, Gmail auth config `ac_XC7JozgvuLjC` (`COMPOSIO_GMAIL_AUTH_CONFIG_ID`), and Google Calendar auth config `ac_sHIE6rNOQb_N` (`COMPOSIO_GOOGLECALENDAR_AUTH_CONFIG_ID`, with legacy `COMPOSIO_GCAL_AUTH_CONFIG_ID` fallback). Restart or redeploy the service after setting `COMPOSIO_API_KEY`. Use the app's Gmail and Calendar setup panels to inspect configuration readiness and initiate consent.

OAuth callback URLs (built from `APP_URL` / `PUBLIC_APP_URL`, defaulting to `https://iagentsystem.com`):
- Gmail: `https://iagentsystem.com/api/mail/gmail/callback`
- Google Calendar: `https://iagentsystem.com/api/calendar/composio/callback`

Each signed-in agent connects their own account. Server requests derive the owner from the authenticated session and use the Composio identity `iagent:<userId>`; shared platform credentials do not grant another agent access to a mailbox. OAuth callbacks validate stored state before saving the connection. Disconnect from the relevant setup panel to revoke access.

Open Inbox to connect Gmail, read conversations, compose, save drafts, and send. Open Calendar to connect Google Calendar and manage events. Sending requires a connected account; campaign delivery has separate readiness and self-test requirements.

Release validation: connect two separate agent accounts and verify neither can view or modify the other's mail or events. Read an email, save a draft, send to your own inbox, create an event, then disconnect. Automated tests use mocked providers; live OAuth and provider delivery require configured credentials and consent.
