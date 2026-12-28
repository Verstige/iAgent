/**
 * Scroll restoration for the iAgent PWA.
 *
 * Navigating between pages must always land the user at the top of the new
 * page — never halfway down a list they scrolled in the previous view. The
 * shell scrolls the document, but most views also own nested scroll
 * containers (kanban columns, inboxes, sheets, the mobile nav grid), so a
 * window-only reset leaves stale offsets behind.
 *
 * Everything here is DOM-safe: the helpers no-op when there is no browser
 * environment so they can be imported from plain Node tests.
 */

/** Selector matching the nested scroll containers used across iAgent views. */
export const SCROLL_CONTAINER_SELECTOR = [
  '[class*="overflow-y-auto"]',
  '[class*="overflow-y-scroll"]',
  '[class*="overflow-y-contain"]',
  '[class*="overflow-auto"]',
  '[style*="overflow-y"]',
  '[style*="overflow:auto"]',
  '[data-scroll-container]',
].join(',');

/** Scroll the window scroller back to the very top (instant, never smooth). */
export function scrollWindowToTop(
  target?: Window | null,
  behavior: ScrollBehavior = 'auto'
): boolean {
  const win = target ?? (typeof window !== 'undefined' ? window : null);
  if (!win) return false;
  try {
    win.scrollTo({ top: 0, left: 0, behavior });
  } catch {
    try {
      win.scrollTo(0, 0);
    } catch {
      return false;
    }
  }
  return true;
}

/**
 * Reset the document scrollers. Mobile browsers sometimes scroll `html` or
 * `body` independently from the visual viewport, so both are cleared.
 */
export function resetDocumentScrollers(doc?: Document | null): number {
  const target = doc ?? (typeof document !== 'undefined' ? document : null);
  if (!target) return 0;
  let reset = 0;
  const root = target.documentElement;
  if (root && root.scrollTop > 0) {
    root.scrollTop = 0;
    reset += 1;
  }
  const body = target.body;
  if (body && body.scrollTop > 0) {
    body.scrollTop = 0;
    reset += 1;
  }
  return reset;
}

/**
 * Reset every nested scroll container inside `root` back to the top.
 * Containers that are not scrolled are left untouched so the browser never
 * pays for a layout on elements that were already at the top.
 */
export function resetScrollContainers(root?: ParentNode | null): number {
  const scope = root ?? (typeof document !== 'undefined' ? document : null);
  if (!scope) return 0;
  const nodes = scope.querySelectorAll<HTMLElement>(SCROLL_CONTAINER_SELECTOR);
  let reset = 0;
  nodes.forEach((node) => {
    if (node.scrollTop > 0) {
      node.scrollTop = 0;
      reset += 1;
    }
  });
  return reset;
}

export interface ScrollResetResult {
  /** True when a window scroller was available and reset. */
  window: boolean;
  /** Number of document scrollers (html/body) that were reset. */
  scrollers: number;
  /** Number of nested scroll containers that were reset. */
  containers: number;
}

/**
 * Full reset used on every route / page / tab change: the window, the
 * document scrollers and any nested scroll container in the outgoing view.
 */
export function resetScrollForNavigation(root?: ParentNode | null): ScrollResetResult {
  const containers = resetScrollContainers(root);
  const scrollers = resetDocumentScrollers();
  const win = scrollWindowToTop();
  return { window: win, scrollers, containers };
}

/**
 * Stop the browser from restoring scroll offsets on back/forward. The app
 * decides where the user should land instead (always the top of the page).
 */
export function installManualScrollRestoration(): () => void {
  if (typeof window === 'undefined' || !window.history) return () => {};
  const previous = window.history.scrollRestoration;
  try {
    window.history.scrollRestoration = 'manual';
  } catch {
    return () => {};
  }
  return () => {
    try {
      window.history.scrollRestoration = previous;
    } catch {
      /* ignore — older browsers do not expose scrollRestoration */
    }
  };
}
