# Gmail and Google Calendar through Composio

Create separate Gmail and Google Calendar OAuth auth configurations in your Composio project. Enable the corresponding Google APIs and the read/write permissions needed for mail and event creation. For custom Google OAuth credentials, register the redirect URI supplied by Composio in Google Cloud.

Set Railway variables privately: `COMPOSIO_API_KEY`, `COMPOSIO_GMAIL_AUTH_CONFIG_ID`, and `COMPOSIO_GCAL_AUTH_CONFIG_ID`. Restart the service after configuration. Use the app's Gmail and Calendar setup panels to inspect configuration readiness and initiate consent.

Each signed-in agent connects their own account. Server requests derive the owner from the authenticated session and use the Composio identity `iagent:<userId>`; shared platform credentials do not grant another agent access to a mailbox. OAuth callbacks validate stored state before saving the connection. Disconnect from the relevant setup panel to revoke access.

Open Inbox to connect Gmail, read conversations, compose, save drafts, and send. Open Calendar to connect Google Calendar and manage events. Sending requires a connected account; campaign delivery has separate readiness and self-test requirements.

Release validation: connect two separate agent accounts and verify neither can view or modify the other's mail or events. Read an email, save a draft, send to your own inbox, create an event, then disconnect. Automated tests use mocked providers; live OAuth and provider delivery require configured credentials and consent.
