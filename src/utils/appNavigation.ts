/**
 * History plumbing for the iAgent shell.
 *
 * The PWA is a single document with in-app tabs, so the browser/Android back
 * button used to leave the app instead of returning to the previous tab.
 * Every navigation pushes a history entry that remembers the active tab, and
 * the back gesture is broadcast so open overlays (the mobile nav sheet) can
 * close themselves instead of leaving the app.
 */

export const TAB_HISTORY_KEY = 'iagentTab';
export const OVERLAY_HISTORY_KEY = 'iagentOverlay';
export const BACK_GESTURE_EVENT = 'iagent:back';

export interface AppHistoryState {
  [TAB_HISTORY_KEY]?: string;
  [OVERLAY_HISTORY_KEY]?: string;
  [key: string]: unknown;
}

/** The history state of the entry the user is currently on. */
export function currentHistoryState(): AppHistoryState {
  if (typeof window === 'undefined' || !window.history) return {};
  const state = window.history.state;
  return state && typeof state === 'object' ? (state as AppHistoryState) : {};
}

/** Read the tab remembered on a history entry (null when there is none). */
export function readHistoryTab(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const tab = (state as AppHistoryState)[TAB_HISTORY_KEY];
  return typeof tab === 'string' && tab.length > 0 ? tab : null;
}

/** Read the overlay marker recorded on a history entry. */
export function readHistoryOverlay(state: unknown): string | null {
  if (!state || typeof state !== 'object') return null;
  const overlay = (state as AppHistoryState)[OVERLAY_HISTORY_KEY];
  return typeof overlay === 'string' && overlay.length > 0 ? overlay : null;
}

/** Push a new history entry that keeps the current URL untouched. */
export function pushHistoryState(state: AppHistoryState): boolean {
  if (typeof window === 'undefined' || !window.history) return false;
  try {
    window.history.pushState(state, '', window.location.href);
    return true;
  } catch {
    return false;
  }
}

/** Replace the current history entry, keeping the current URL untouched. */
export function replaceHistoryState(state: AppHistoryState): boolean {
  if (typeof window === 'undefined' || !window.history) return false;
  try {
    window.history.replaceState(state, '', window.location.href);
    return true;
  } catch {
    return false;
  }
}

/** Remember `tab` on the current history entry without creating a new one. */
export function rememberTab(tab: string): void {
  const state = currentHistoryState();
  if (state[TAB_HISTORY_KEY] === tab) return;
  replaceHistoryState({ ...state, [TAB_HISTORY_KEY]: tab });
}

/**
 * Push a history entry for `tab` so the back button returns to the previous
 * page. Nothing is pushed when the current entry already points at `tab`
 * (re-selecting the active tab must not spam the history stack).
 */
export function pushTabHistory(tab: string): boolean {
  const state = currentHistoryState();
  if (state[TAB_HISTORY_KEY] === tab) return false;
  return pushHistoryState({
    ...state,
    [TAB_HISTORY_KEY]: tab,
    [OVERLAY_HISTORY_KEY]: undefined,
  });
}

/** Broadcast the back gesture so open overlays can close themselves. */
export function dispatchBackGesture(): void {
  if (typeof window === 'undefined' || typeof CustomEvent === 'undefined') return;
  window.dispatchEvent(new CustomEvent(BACK_GESTURE_EVENT));
}
