# Return to call focus and remaining upgrades

Status: deferred at user's request; build Social Media flyer studio first.

Call focus implementation snapshots are saved in `deferred-call-focus/src/`. These are working copies based on c0e95aa, not files to copy over newer source without merging. The in-progress feature adds a script card dock beside editable walkthrough fields, next/back cards, veteran-specific guidance, font/tint controls, collapse, and Escape to exit. Build and lint passed before deferral. Browser flow verification and final styling remain. The tint currently mixes opaque colors; adjust to a translucent treatment per the user's request.

Resume steps:
1. Merge the snapshots into current source, preserving subsequent Social Media work in App.tsx and index.css.
2. Verify both desktop and mobile call mode and simultaneous field edits.
3. Save account-scoped offline walkthrough drafts, implement sync/conflict resolution.
4. Add carrier reference editing/version history.
5. Finish AI call summaries and automated outreach after provider configuration.
6. Activate Google Calendar once OAuth credentials are configured; see CALENDAR_SETUP.md.

Do not claim these deferred items are finished or deploy the snapshot components as active features before completing them.
