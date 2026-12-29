import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {
  buildEmailUnsubscribeUrl,
  createEmailUnsubscribeToken,
  getMissingResendEnvVars,
  mountOnboardingEmails,
  renderOnboardingEmail,
  renderTransactionalEmail,
  sendOnboardingStep,
  sendResendEmail,
  verifyEmailUnsubscribeToken,
} from '../onboardingEmails.mjs';

test('Resend onboarding fails soft without throwing when env vars are missing and reports exact missing names', async () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.RESEND_FROM_EMAIL;
  delete process.env.RESEND_API_KEY;
  delete process.env.RESEND_FROM_EMAIL;
  try {
    assert.deepEqual(getMissingResendEnvVars(), ['RESEND_API_KEY', 'RESEND_FROM_EMAIL']);
    process.env.RESEND_FROM_EMAIL = 'iAgent <hello@iagentsystem.com>';
    process.env.RESEND_API_KEY = '   ';
    assert.deepEqual(getMissingResendEnvVars(), ['RESEND_API_KEY']);

    const res = await sendResendEmail({
      to: 'agent@example.com',
      subject: 'Welcome',
      html: '<p>Hi</p>',
      text: 'Hi',
    });
    assert.equal(res.sent, false);
    assert.equal(res.skipped, true);
    assert.equal(res.reason, 'email_provider_not_configured');

    // Non-2xx response returns status and error (no silent drop)
    process.env.RESEND_API_KEY = 're_bad_key';
    const failRes = await sendResendEmail({
      to: 'agent@example.com',
      subject: 'Welcome',
      html: '<p>Hi</p>',
      text: 'Hi',
      fetchImpl: async () => ({ ok: false, status: 403, text: async () => '{"message":"Domain not verified"}' }),
    });
    assert.equal(failRes.sent, false);
    assert.equal(failRes.skipped, false);
    assert.equal(failRes.status, 403);
    assert.match(failRes.error, /Domain not verified/);
  } finally {
    if (prevKey !== undefined) process.env.RESEND_API_KEY = prevKey;
    else delete process.env.RESEND_API_KEY;
    if (prevFrom !== undefined) process.env.RESEND_FROM_EMAIL = prevFrom;
    else delete process.env.RESEND_FROM_EMAIL;
  }
});

test('Onboarding templates use 150 cap, Day 7 pricing, plain text, no margins/parallel claims', () => {
  const d3 = renderOnboardingEmail('day3_crm', { name: 'Alex Test', unsubUrl: 'https://iagentsystem.com/u' });
  assert.match(d3.subject, /150/);
  assert.match(d3.html, /150/);
  assert.match(d3.text, /150/);
  assert.match(d3.text, /Unsubscribe in one click/);
  assert.doesNotMatch(d3.text, /margin|parallel|3-line|5-line|10-line/i);

  const d7 = renderOnboardingEmail('day7_upgrade', { name: 'Alex', unsubUrl: 'https://iagentsystem.com/u' });
  assert.match(d7.html, /\$49\.99/);
  assert.match(d7.html, /\$99/);
  assert.match(d7.html, /150/);
  assert.doesNotMatch(d7.text, /margin|parallel/i);

  const tx = renderTransactionalEmail('billing', { title: 'Plan updated', message: 'Growth is now active.' });
  assert.match(tx.subject, /Plan updated/);
  assert.match(tx.text, /required account or billing message/i);
});

test('HMAC unsubscribe token verifies and rejects tampering', () => {
  const tok = createEmailUnsubscribeToken('usr_123', 'marketing');
  assert.deepEqual(verifyEmailUnsubscribeToken(tok), { userId: 'usr_123', scope: 'marketing' });
  assert.equal(verifyEmailUnsubscribeToken(`${tok}x`), null);
  assert.match(buildEmailUnsubscribeUrl('usr_123'), /\/api\/email\/unsubscribe\?token=/);
});

test('sendOnboardingStep enforces idempotency, opt-out, paid stop for Day 7, rate limit, and List-Unsubscribe', async () => {
  const prevKey = process.env.RESEND_API_KEY;
  const prevFrom = process.env.RESEND_FROM_EMAIL;
  process.env.RESEND_API_KEY = 're_test_123';
  process.env.RESEND_FROM_EMAIL = 'hello@iagentsystem.com';

  const prefs = new Map();
  const sends = [];
  const paidUsers = new Set(['u_paid']);
  const captured = [];

  const pool = {
    async query(sql, params = []) {
      const s = sql.replace(/\s+/g, ' ').trim();
      if (s.includes('FROM user_email_preferences')) {
        const p = prefs.get(params[0]);
        return { rowCount: p ? 1 : 0, rows: p ? [p] : [] };
      }
      if (s.includes('FROM user_billing')) {
        return {
          rowCount: paidUsers.has(params[0]) ? 1 : 0,
          rows: paidUsers.has(params[0]) ? [{ status: 'active', stripe_subscription_id: 'sub_1', whop_membership_id: '' }] : [],
        };
      }
      if (s.startsWith('SELECT status FROM email_onboarding_sends')) {
        const hit = sends.find((r) => r.user_id === params[0] && r.template_key === params[1]);
        return { rowCount: hit ? 1 : 0, rows: hit ? [hit] : [] };
      }
      if (s.includes('COUNT(*)::int AS cnt FROM email_onboarding_sends')) {
        const cnt = sends.filter((r) => r.user_id === params[0] && r.status === 'sent').length;
        return { rowCount: 1, rows: [{ cnt }] };
      }
      if (s.startsWith('INSERT INTO email_onboarding_sends')) {
        sends.push({ user_id: params[0], template_key: params[1], status: 'sent', provider_id: params[2] });
        return { rowCount: 1, rows: [] };
      }
      if (s.startsWith('INSERT INTO user_email_preferences')) {
        if (s.includes('one_click_unsubscribe')) {
          prefs.set(params[0], {
            onboarding_enabled: false,
            product_tips_enabled: false,
            unsubscribed_all: true,
            suppressed: true,
          });
        } else {
          prefs.set(params[0], {
            onboarding_enabled: params[1],
            product_tips_enabled: params[2],
            unsubscribed_all: params[3],
            suppressed: params[3],
          });
        }
        return { rowCount: 1, rows: [] };
      }
      return { rowCount: 0, rows: [] };
    },
  };

  const fetchImpl = async (_url, opts) => {
    captured.push(JSON.parse(opts.body));
    return { ok: true, json: async () => ({ id: `em_${captured.length}` }) };
  };

  try {
    // Sends once with List-Unsubscribe + One-Click headers
    const r1 = await sendOnboardingStep(pool, { id: 'u1', email: 'u1@test.com', name: 'Jordan' }, 'day0_welcome', { fetchImpl });
    assert.equal(r1.sent, true);
    assert.match(captured[0].headers['List-Unsubscribe'], /unsubscribe\?token=/);
    assert.equal(captured[0].headers['List-Unsubscribe-Post'], 'List-Unsubscribe=One-Click');

    // Idempotent: second send skipped
    const r2 = await sendOnboardingStep(pool, { id: 'u1', email: 'u1@test.com', name: 'Jordan' }, 'day0_welcome', { fetchImpl });
    assert.equal(r2.sent, false);
    assert.equal(r2.reason, 'already_sent');

    // Paid user skips Day 7 upgrade nudge
    const rPaid = await sendOnboardingStep(pool, { id: 'u_paid', email: 'p@test.com', name: 'Paid' }, 'day7_upgrade', { fetchImpl });
    assert.equal(rPaid.sent, false);
    assert.equal(rPaid.reason, 'already_paid');

    // Rate limit stops 4th email in same hour
    await sendOnboardingStep(pool, { id: 'u1', email: 'u1@test.com', name: 'Jordan' }, 'day1_recruit', { fetchImpl });
    await sendOnboardingStep(pool, { id: 'u1', email: 'u1@test.com', name: 'Jordan' }, 'day3_crm', { fetchImpl });
    const rLimited = await sendOnboardingStep(pool, { id: 'u1', email: 'u1@test.com', name: 'Jordan' }, 'day5_chat_tasks', { fetchImpl });
    assert.equal(rLimited.sent, false);
    assert.equal(rLimited.reason, 'rate_limited');

    // Test GET/PUT /api/email-preferences and POST one-click unsubscribe
    const app = express();
    app.use(express.json());
    mountOnboardingEmails(app, pool, (_req, _res, next) => next(), (req, _res, next) => {
      req.user = { id: 'u2', email: 'u2@test.com' };
      next();
    });
    const srv = app.listen(0);
    await new Promise((res) => srv.once('listening', res));
    const base = `http://127.0.0.1:${srv.address().port}`;
    try {
      const tok = createEmailUnsubscribeToken('u2', 'marketing');
      const unsub = await fetch(`${base}/api/email/unsubscribe?token=${encodeURIComponent(tok)}`, { method: 'POST' });
      assert.equal(unsub.status, 200);
      const prefRes = await fetch(`${base}/api/email-preferences`);
      const prefJson = await prefRes.json();
      assert.equal(prefJson.preferences.suppressed, true);
      assert.equal(prefJson.preferences.billingSecurityLocked, true);
    } finally {
      srv.close();
    }
  } finally {
    if (prevKey === undefined) delete process.env.RESEND_API_KEY;
    else process.env.RESEND_API_KEY = prevKey;
    if (prevFrom === undefined) delete process.env.RESEND_FROM_EMAIL;
    else process.env.RESEND_FROM_EMAIL = prevFrom;
  }
});
