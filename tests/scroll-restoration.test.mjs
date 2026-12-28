import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  SCROLL_CONTAINER_SELECTOR,
  installManualScrollRestoration,
  resetDocumentScrollers,
  resetScrollContainers,
  resetScrollForNavigation,
  scrollWindowToTop,
} from '../src/utils/scrollRestoration.ts';
import {
  BACK_GESTURE_EVENT,
  OVERLAY_HISTORY_KEY,
  TAB_HISTORY_KEY,
  dispatchBackGesture,
  pushTabHistory,
  readHistoryOverlay,
  readHistoryTab,
  rememberTab,
} from '../src/utils/appNavigation.ts';

const root = path.resolve(new URL('..', import.meta.url).pathname);
const readText = (rel) => fs.readFileSync(path.join(root, rel), 'utf8');

const withFakeWindow = (fake, run) => {
  const had = Object.prototype.hasOwnProperty.call(globalThis, 'window');
  const previous = globalThis.window;
  globalThis.window = fake;
  try {
    return run();
  } finally {
    if (had) globalThis.window = previous;
    else delete globalThis.window;
  }
};

const makeFakeHistory = () => {
  const entries = [];
  const history = {
    state: null,
    scrollRestoration: 'auto',
    pushState: (state) => {
      entries.push(state);
      history.state = state;
    },
    replaceState: (state) => {
      entries.push(state);
      history.state = state;
    },
  };
  return { entries, history };
};

test('nested scroll containers are reset to the top on navigation', () => {
  const scrolled = { scrollTop: 420 };
  const untouched = { scrollTop: 0 };
  const root = { querySelectorAll: () => [scrolled, untouched] };

  const reset = resetScrollContainers(root);

  assert.equal(reset, 1);
  assert.equal(scrolled.scrollTop, 0);
  assert.equal(untouched.scrollTop, 0);
});

test('scroll container selector covers the overflow classes used across views', () => {
  assert.match(SCROLL_CONTAINER_SELECTOR, /overflow-y-auto/);
  assert.match(SCROLL_CONTAINER_SELECTOR, /overflow-y-scroll/);
  assert.match(SCROLL_CONTAINER_SELECTOR, /overflow-auto/);
  assert.match(SCROLL_CONTAINER_SELECTOR, /overflow-y/);
});

test('window scroller is reset instantly to the top', () => {
  const calls = [];
  const fakeWindow = { scrollTo: (arg) => calls.push(arg) };

  assert.equal(scrollWindowToTop(fakeWindow), true);
  assert.deepEqual(calls, [{ top: 0, left: 0, behavior: 'auto' }]);
});

test('document scrollers (html/body) are reset independently of the window', () => {
  const doc = { documentElement: { scrollTop: 120 }, body: { scrollTop: 0 } };

  assert.equal(resetDocumentScrollers(doc), 1);
  assert.equal(doc.documentElement.scrollTop, 0);
  assert.equal(doc.body.scrollTop, 0);
});

test('scroll restoration is a no-op without a browser environment', () => {
  assert.deepEqual(resetScrollForNavigation(), {
    window: false,
    scrollers: 0,
    containers: 0,
  });
  assert.equal(scrollWindowToTop(null), false);
  assert.equal(typeof installManualScrollRestoration(), 'function');
});

test('navigation history records one entry per visited page', () => {
  const { entries, history } = makeFakeHistory();
  const fakeWindow = { history, location: { href: 'https://app.test/' } };

  withFakeWindow(fakeWindow, () => {
    rememberTab('home');
    assert.equal(history.state[TAB_HISTORY_KEY], 'home');

    // Re-selecting the active page must not spam the history stack.
    assert.equal(pushTabHistory('home'), false);
    assert.equal(pushTabHistory('crm'), true);
    assert.equal(pushTabHistory('crm'), false);
    assert.equal(pushTabHistory('tasks'), true);

    assert.equal(entries.length, 3);
    assert.equal(readHistoryTab(history.state), 'tasks');
    assert.equal(readHistoryOverlay(history.state), null);
  });
});

test('overlay entries are marked so the back gesture can close the sheet', () => {
  const { history } = makeFakeHistory();
  const fakeWindow = { history, location: { href: 'https://app.test/' } };

  withFakeWindow(fakeWindow, () => {
    history.state = { [TAB_HISTORY_KEY]: 'home', [OVERLAY_HISTORY_KEY]: 'nav' };
    assert.equal(readHistoryOverlay(history.state), 'nav');
    assert.equal(readHistoryTab(history.state), 'home');
  });
});

test('back gesture is broadcast so open overlays can close', () => {
  let closed = 0;
  const fakeWindow = {
    addEventListener: (type, fn) => {
      if (type === BACK_GESTURE_EVENT) fakeWindow.listener = fn;
    },
    dispatchEvent: (event) => {
      if (fakeWindow.listener) fakeWindow.listener(event);
      return true;
    },
    listener: null,
  };

  withFakeWindow(fakeWindow, () => {
    fakeWindow.addEventListener(BACK_GESTURE_EVENT, () => {
      closed += 1;
    });
    dispatchBackGesture();
    assert.equal(closed, 1);
  });
});

test('shell resets scroll on every tab change and wires the back button', () => {
  const app = readText('src/App.tsx');

  const setTabBlock = app.slice(
    app.indexOf('const setTab = useCallback'),
    app.indexOf('const [selectedClientId')
  );
  assert.match(setTabBlock, /resetScrollForNavigation\(\)/);
  assert.match(setTabBlock, /pushTabHistory\(resolved\)/);

  assert.match(app, /installManualScrollRestoration\(\)/);
  assert.match(app, /addEventListener\('popstate', onPopState\)/);
  assert.match(app, /readHistoryTab\(event\.state\)/);
  assert.match(app, /dispatchBackGesture\(\)/);

  // The window is re-asserted after the new view mounts so browsers cannot
  // drop the user halfway down the page.
  const tabEffect = app.slice(
    app.indexOf('const frame = requestAnimationFrame'),
    app.indexOf('const restoreScrollRestoration')
  );
  assert.match(tabEffect, /scrollWindowToTop\(\)/);
});

test('mobile nav drawer opens on a history entry and closes on the back gesture', () => {
  const nav = readText('src/components/MobileNavDrawer.tsx');

  assert.match(nav, /pushHistoryState\(\{ \.\.\.currentHistoryState\(\), \[OVERLAY_HISTORY_KEY\]: 'nav' \}\)/);
  assert.match(nav, /window\.addEventListener\(BACK_GESTURE_EVENT, onBack\)/);
  assert.match(nav, /replaceHistoryState\(\{/);
  assert.match(nav, /\[TAB_HISTORY_KEY\]: id/);
});

test('in-app tabs reset their own scroll position', () => {
  const hook = readText('src/hooks/useScrollReset.ts');
  assert.match(hook, /resetScrollForNavigation\(\)/);

  const wired = [
    'AdminView.tsx',
    'AffiliatesView.tsx',
    'AgencySettingsModal.tsx',
    'AiOutreachView.tsx',
    'CampaignsView.tsx',
    'CrmView.tsx',
    'DownlineSnapshotView.tsx',
    'EducationView.tsx',
    'InboxView.tsx',
  ];
  for (const file of wired) {
    const source = readText(path.join('src', 'components', file));
    assert.match(source, /useScrollResetOnChange\(/, `${file} must reset scroll on tab change`);
  }
});

test('every app tab is registered so history entries can be validated', () => {
  const types = readText('src/types.ts');
  assert.match(types, /export const APP_TABS = \[/);
  assert.match(types, /export function isAppTab\(value: unknown\): value is AppTab/);

  const app = readText('src/App.tsx');
  assert.match(app, /isAppTab\(next\)/);
});
