import { useEffect } from 'react';
import { resetScrollForNavigation } from '../utils/scrollRestoration.ts';

/**
 * Reset the document and every nested scroll container whenever the tracked
 * value changes.
 *
 * Used by the in-app tabs (CRM pipeline/list, admin sub-tabs, campaign
 * sub-tabs, sheets) so switching a tab always opens at the top of its
 * content instead of wherever the previous tab happened to be scrolled to.
 */
export function useScrollResetOnChange(dependency: unknown): void {
  useEffect(() => {
    resetScrollForNavigation();
  }, [dependency]);
}
