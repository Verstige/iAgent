import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  clampProgress,
  formatRemainingTime,
  getChatGptPhasePresentation,
  sanitizeVerificationUri,
} from '../src/components/chatGptConnectState.ts';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

test('phase presentation covers all connect lifecycle states cleanly', () => {
  const initiating = getChatGptPhasePresentation('initiating', { mode: 'device-code' });
  assert.equal(initiating.tone, 'active');
  assert.equal(initiating.isActive, true);
  assert.equal(initiating.canCancel, true);
  assert.equal(initiating.steps[0].state, 'active');
  assert.ok(initiating.progress > 0 && initiating.progress < 40);

  const awaiting = getChatGptPhasePresentation('awaiting_user', { mode: 'device-code' });
  assert.equal(awaiting.tone, 'active');
  assert.equal(awaiting.isActive, true);
  assert.equal(awaiting.steps[0].state, 'done');
  assert.equal(awaiting.steps[1].state, 'active');
  assert.match(awaiting.title, /Approve/i);

  const connecting = getChatGptPhasePresentation('connecting', { mode: 'device-code' });
  assert.equal(connecting.tone, 'active');
  assert.equal(connecting.isActive, true);
  assert.ok(connecting.progress > awaiting.progress);

  const verifying = getChatGptPhasePresentation('verifying', { mode: 'api-key' });
  assert.equal(verifying.tone, 'active');
  assert.equal(verifying.steps[1].state, 'done');
  assert.equal(verifying.steps[2].state, 'active');
  assert.match(verifying.title, /API key/i);

  const success = getChatGptPhasePresentation('success', { accountLabel: 'agent@example.com' });
  assert.equal(success.tone, 'success');
  assert.equal(success.isActive, false);
  assert.equal(success.isTerminal, true);
  assert.equal(success.progress, 100);
  assert.ok(success.steps.every((s) => s.state === 'done'));
  assert.match(success.subtitle, /agent@example\.com/);

  const error = getChatGptPhasePresentation('error', { error: 'Authorization denied by user.' });
  assert.equal(error.tone, 'error');
  assert.equal(error.isActive, false);
  assert.equal(error.canRetry, true);
  assert.equal(error.subtitle, 'Authorization denied by user.');
  assert.equal(error.steps[1].state, 'error');

  const expired = getChatGptPhasePresentation('expired');
  assert.equal(expired.tone, 'warning');
  assert.equal(expired.canRetry, true);
  assert.equal(expired.steps[1].state, 'error');

  const cancelled = getChatGptPhasePresentation('cancelled');
  assert.equal(cancelled.tone, 'neutral');
  assert.equal(cancelled.canRetry, true);
  assert.equal(cancelled.progress, 0);

  const idle = getChatGptPhasePresentation('idle');
  assert.equal(idle.tone, 'neutral');
  assert.equal(idle.isActive, false);
});

test('progress clamping, remaining timer formatting, and verification URI sanitization are safe', () => {
  assert.equal(clampProgress(-15, 50), 0);
  assert.equal(clampProgress(145, 50), 100);
  assert.equal(clampProgress(42.6, 50), 43);
  assert.equal(clampProgress(Number.NaN, 33), 33);
  assert.equal(clampProgress(undefined, 28), 28);

  const base = 1_700_000_000_000;
  assert.equal(formatRemainingTime(base + 65_000, base), '1:05');
  assert.equal(formatRemainingTime(base + 9_000, base), '0:09');
  assert.equal(formatRemainingTime(base - 1_000, base), 'Expired');
  assert.equal(formatRemainingTime(undefined, base), null);

  assert.equal(sanitizeVerificationUri('https://auth.openai.com/codex/device'), 'https://auth.openai.com/codex/device');
  assert.equal(sanitizeVerificationUri('javascript:alert(1)'), null);
  assert.equal(sanitizeVerificationUri('data:text/html,hi'), null);
  assert.equal(sanitizeVerificationUri('not a url'), null);
  assert.equal(sanitizeVerificationUri(undefined), null);
});

test('Liquid Glass splash stylesheet supports dark mode, blurred background, mobile safe areas, and reduced motion', () => {
  const css = readText('src/components/chatGptConnectSplash.css');

  // Blurred animated backdrop + aurora orbs
  assert.match(css, /\.cgpt-splash-backdrop[\s\S]*backdrop-filter:\s*blur\(/);
  assert.match(css, /@keyframes\s+cgptOrbDriftA/);
  assert.match(css, /@keyframes\s+cgptLogoSpin/);
  assert.match(css, /@keyframes\s+cgptPulseRing/);
  assert.match(css, /@keyframes\s+cgptCheckDraw/);
  assert.match(css, /@keyframes\s+cgptErrorShake/);

  // Theme tied strictly to html.dark
  assert.match(css, /html\.dark\s+\.cgpt-splash-root/);

  // Mobile dynamic viewport, safe areas, lighter blur, iOS 16px input guard
  assert.match(css, /100dvh/);
  assert.match(css, /env\(safe-area-inset-top\)/);
  assert.match(css, /env\(safe-area-inset-bottom\)/);
  assert.match(css, /@media\s*\(max-width:\s*767px\)/);
  assert.match(css, /font-size:\s*16px\s*!important/);

  // Strict reduced-motion block disables all continuous animations
  const reducedIdx = css.indexOf('@media (prefers-reduced-motion: reduce)');
  assert.ok(reducedIdx !== -1, 'Missing prefers-reduced-motion block');
  const reducedBlock = css.slice(reducedIdx);
  assert.match(reducedBlock, /animation:\s*none\s*!important/);
  assert.match(reducedBlock, /\.cgpt-orb/);
  assert.match(reducedBlock, /\.cgpt-logo-spin-slow/);
  assert.match(reducedBlock, /\.cgpt-pulse-ring/);
  assert.match(reducedBlock, /\.cgpt-progress-fill-active::after/);
});

test('ChatGptConnectSplash component exports agreed props, SVG logo, ARIA semantics, and mobile touch targets', () => {
  const tsx = readText('src/components/ChatGptConnectSplash.tsx');

  // Required exported props contract
  for (const prop of [
    'open',
    'phase',
    'mode',
    'userCode',
    'verificationUri',
    'accountLabel',
    'error',
    'progress',
    'expiresAt',
    'autoCloseOnSuccessMs',
    'onOpenVerification',
    'onCopyCode',
    'onSubmitCode',
    'onRetry',
    'onCancel',
    'onClose',
  ]) {
    assert.match(tsx, new RegExp(`\\b${prop}\\??:`), `Missing prop ${prop} on ChatGptConnectSplashProps`);
  }

  // Accessible modal dialog & live status region
  assert.match(tsx, /role="dialog"/);
  assert.match(tsx, /aria-modal="true"/);
  assert.match(tsx, /role="progressbar"/);
  assert.match(tsx, /role="alert"/);
  assert.match(tsx, /aria-live=/);
  assert.match(tsx, /role="img"/);
  assert.match(tsx, /aria-label=\{label\}/);
  assert.match(tsx, /createPortal/);
  assert.match(tsx, /noopener,noreferrer/);
  assert.match(tsx, /min-h-\[44px\]/);
  assert.match(tsx, /Escape/);
});
