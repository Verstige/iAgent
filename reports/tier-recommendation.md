# Tier proposal for Julylan

Only Live Coach gating is approved and enforced in this change. Other rows are recommendations, not new entitlements. Existing Pro ($179) and Agency ($299) plans remain.

| Feature | Starter $49.99 | Growth $99 | Reason |
|---|---|---|---|
| CRM, funnels, script/Rx tools, standard outreach | Included | Included | Daily utility and retention; relatively low marginal software cost |
| Full Live Coach including voice, chat and live-call cues | Preview/upsell | Included, metered | Confirmed decision; inference, voice and context processing have recurring cost; immediate sales value |
| Parallel AI Outreach lines | Recommend 3 | Recommend 5; reserve 10 for Pro/Agency | Concurrent telephony and inference increase peak exposure; validate provider capacity before promising |
| HD voice | Standard voice | Recommend HD option, higher credit rate | Premium quality is tangible; recover higher vendor cost through usage |
| Campaign enterprise automations | Standard campaigns | Recommend advanced automations | High workflow value; execution volume and support cost need limits |
| Composio Gmail/Calendar | Recommend basic connection | Recommend agent-driven actions | Keep onboarding useful; advanced tool execution has vendor/usage and support costs |
| Agency downline snapshots | Personal reporting | Recommend agency snapshots with existing role scoping | Leadership value; preserve tenant permissions and measure query/inference cost |
| Monthly credits | Existing 300 | Existing 900 | Already configured; do not increase until actual blended costs and utilization are measured |
| Priority | Standard support | Recommend priority support, no SLA yet | Valuable service distinction; staffing must support any published promise |

Recommended launch story: Starter runs your business; Growth adds your personal Live Coach. Do not promise unlimited voice, guaranteed concurrency, enterprise SLAs or unmeasured margins. Actual vendor bills, per-action credit pricing, concurrency limits and support staffing must establish unit economics before the remaining gates are approved.

Spark benchmark (checked December 27, 2026): https://www.runspark.ai/spark-life/pricing publishes Starter at $89, Basic with live coaching, and Pro with its AI agent; https://www.runspark.ai/spark-life lists Pro at $399. iAgent $99 offers a lower entry point for coaching, but is not feature- or usage-equivalent to Spark Pro.

Implementation: server middleware protects all /api/coach endpoints using persisted active Growth/Pro/Agency status, with role-based owner access. Starter sees a static preview and upgrade message. Existing billing price IDs / Whop checkout products must also reflect $49.99; application catalog changes do not rewrite existing provider prices or subscriptions.
