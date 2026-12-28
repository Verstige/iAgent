# Parallel calling: NO-GO (3 / 5 / 10)

December 28, 2026. Internal release evidence; do not publish account/provider details.

Implemented:
- Existing persisted settings, settings PUT, and runtime call admission default now enforce one line per owner. No public parallel paid entitlement is enabled. Test dependency injection can exercise candidate limits without enabling sales.
- Billing no longer treats an agency `owner` role as platform unlimited billing. Outreach access uses the same correction.
- Credit reservation and refund recheck idempotency after obtaining the billing row lock; cross-user key collisions reject rather than returning another user's successful result.
- Cycle-reset UPDATE predicates on the cycle still being expired, preventing a waiting stale request from resetting credits consumed after another request reset the cycle.

Evidence:
- `node --test server/tests/aiOutreachIntegration.test.mjs`: 19 passed, 0 failed. Actual implementation with transactional in-process PostgreSQL model and injected providers, **not actual PostgreSQL**. Covers 3/5/10 contenders, same-key concurrent charge/refund, queue ownership, quota/pacing logic, webhook monotonicity, unpaid agency-owner denial, production single-line cap. No outbound network calls.
- A reusable actual-PostgreSQL runner is `scripts/verify-outreach-postgres.mjs`. Creates and drops a unique isolated schema; does not touch customer tables or providers. It has **not executed successfully**, so no actual-PostgreSQL pass is claimed.
- Railway Postgres variables expose only a private connection; no public DB endpoint is configured. Railway CLI v4.42 SSH is rejected by current service; latest CLI reaches SSH registration but fails `No registered SSH keys found`. No new key, public DB endpoint, or account setting was added.
- Read-only ElevenLabs local configured credential `/v1/user/subscription`: HTTP 200, subscription tier/status `free`; response has no concurrent-call allowance. This is the local credential, not verified Railway credential parity. Does not prove 3/5/10 voice capacity.

Exact blockers for every parallel tier:
1. Actual PostgreSQL 3/5/10 tests must run in Railway private network (registered SSH execution or a dedicated accessible test DB required).
2. Account-specific Twilio CPS/concurrent-call limits, ElevenLabs conversational concurrency, and OpenAI Realtime model/account capacity are not established. Local 1 CPS pacing is a configured bound, not a provider allowance.
3. Ambiguous post-dispatch timeouts remain `unknown` / `pending_reconciliation`, retain reservation and prevent duplicate retry. No automatic provider reconciliation worker currently resolves these calls. Holding safely is not automated recovery.
4. Provider-backed synthetic-number concurrency/recovery evidence is absent. No customer calls were placed.

Keep 3/5/10 tiers unavailable and unsold until all gates pass. Single-line cap limits exposure; it does not establish a complete launch GO.
