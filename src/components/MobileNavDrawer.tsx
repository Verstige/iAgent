import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Grid2x2,
  Layers,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppTab, AppearanceMode, TeamMember } from '../types';
import { cycleTheme, getThemeLabel, resolveTheme } from '../utils/theme';
import {
  BACK_GESTURE_EVENT,
  currentHistoryState,
  OVERLAY_HISTORY_KEY,
  pushHistoryState,
  readHistoryOverlay,
  replaceHistoryState,
  TAB_HISTORY_KEY,
} from '../utils/appNavigation';

export interface MobileNavItem {
  id: AppTab;
  label: string;
  Icon: LucideIcon;
}

export function MobileNavDrawer({
  navItems,
  activeTab,
  openDueCount,
  appearance,
  activeUser,
  hasProAccess,
  chatUnreadCount = 0,
  onNavigate,
  onToggleAppearance,
  onOpenSettings,
  hidden = false,
}: {
  navItems: MobileNavItem[];
  activeTab: AppTab;
  openDueCount: number;
  appearance: AppearanceMode;
  activeUser: TeamMember;
  hasProAccess?: boolean;
  chatUnreadCount?: number;
  onNavigate: (tab: AppTab) => void;
  onToggleAppearance: () => void;
  onOpenSettings: () => void;
  hidden?: boolean;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const lastScrollY = useRef(0);
  const overlayPushedRef = useRef(false);

  // Opening the sheet pushes a history entry, so the browser/Android back
  // button closes the menu instead of leaving the app.
  useEffect(() => {
    if (!drawerOpen) return;
    pushHistoryState({ ...currentHistoryState(), [OVERLAY_HISTORY_KEY]: 'nav' });
    overlayPushedRef.current = true;
    const onBack = () => {
      // The entry was already popped by the browser — do not pop it again.
      overlayPushedRef.current = false;
      setDrawerOpen(false);
    };
    window.addEventListener(BACK_GESTURE_EVENT, onBack);
    return () => {
      window.removeEventListener(BACK_GESTURE_EVENT, onBack);
      if (overlayPushedRef.current) {
        overlayPushedRef.current = false;
        // Drop the entry we pushed so the back button keeps working normally.
        if (readHistoryOverlay(currentHistoryState()) === 'nav') window.history.back();
      }
    };
  }, [drawerOpen]);

  useEffect(() => {
    const onScroll = () => {
      if (drawerOpen) return;
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      if (y > 90 && delta > 14) {
        setMinimized(true);
      } else if (delta < -14 || y <= 40) {
        setMinimized(false);
      }
      lastScrollY.current = y;
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => window.removeEventListener('scroll', onScroll);
  }, [drawerOpen]);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [drawerOpen]);

  const hasChatTab = navItems.some((item) => item.id === 'chat');
  const quickIds: AppTab[] = hasChatTab
    ? ['home', 'chat', 'crm']
    : ['home', 'walkthrough', 'crm'];
  const quickTabs = quickIds
    .map((id) => navItems.find((item) => item.id === id))
    .filter((item): item is MobileNavItem => Boolean(item));
  const shortLabel = (id: AppTab, fallback: string) =>
    id === 'walkthrough' ? 'Contract' : id === 'crm' ? 'CRM' : id === 'chat' ? 'Chat' : fallback;

  const initials = (activeUser.name || 'AG')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);

  const handleSelect = (id: AppTab) => {
    // Reuse the sheet's history entry for the page we navigate to, so back
    // returns to the previous page instead of to the closed sheet.
    overlayPushedRef.current = false;
    replaceHistoryState({
      ...currentHistoryState(),
      [TAB_HISTORY_KEY]: id,
      [OVERLAY_HISTORY_KEY]: undefined,
    });
    setDrawerOpen(false);
    setMinimized(false);
    onNavigate(id);
  };

  return (
    <>
      {/* Minimal Floating Mobile Dock — quiet frosted Liquid Glass */}
      {!hidden ? (
      <div className="md:hidden fixed bottom-0 left-1/2 -translate-x-1/2 z-50 safe-pb pt-1 pointer-events-none">
        {minimized ? (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="tab-dock pointer-events-auto rounded-full px-4 h-11 min-w-[44px] flex items-center gap-2 text-[13px] font-medium text-[var(--text-primary)] cursor-pointer transition-transform active:scale-95"
            aria-label="Open app menu"
          >
            <Grid2x2 className="w-4 h-4 text-[var(--text-secondary)]" />
            <span>Menu</span>
            {openDueCount > 0 || chatUnreadCount > 0 ? (
              <span className="w-2 h-2 rounded-full bg-[var(--badge-danger-bg)]" />
            ) : null}
          </button>
        ) : (
          <nav
            className="tab-dock pointer-events-auto max-w-[calc(100vw-20px)] rounded-full p-1 flex items-center gap-0.5"
            aria-label="Primary mobile navigation"
          >
            {quickTabs.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelect(id)}
                  className={`relative rounded-full h-11 min-w-[44px] px-3 flex items-center gap-1.5 text-[13px] whitespace-nowrap transition-colors cursor-pointer active:scale-95 ${
                    active
                      ? 'bg-[var(--accent)] text-[var(--accent-fg)] font-semibold'
                      : 'text-[var(--text-secondary)] font-medium hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-[18px] h-[18px] shrink-0" strokeWidth={active ? 2 : 1.75} />
                  <span>{shortLabel(id, label)}</span>
                  {id === 'chat' && chatUnreadCount > 0 && !active ? (
                    <span className="ml-0.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--badge-danger-bg)] text-[var(--badge-danger-fg)] text-[10.5px] font-bold flex items-center justify-center tabular-nums leading-none antialiased">
                      {chatUnreadCount > 9 ? '9+' : chatUnreadCount}
                    </span>
                  ) : null}
                </button>
              );
            })}

            <div className="w-px h-5 bg-[var(--divider)] mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="relative rounded-full h-11 min-w-[44px] px-3 flex items-center gap-1.5 text-[13px] font-medium text-[var(--text-primary)] hover:bg-[var(--bg-fill)] transition-colors cursor-pointer active:scale-95"
              aria-label="Open all apps drawer"
            >
              <Grid2x2 className="w-[18px] h-[18px] text-[var(--text-secondary)]" />
              <span>More</span>
              {openDueCount > 0 ? (
                <span className="w-2 h-2 rounded-full bg-[var(--badge-danger-bg)] shrink-0" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="rounded-full w-11 h-11 flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] transition-colors cursor-pointer shrink-0"
              aria-label="Minimize navigation dock"
              title="Hide dock"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </nav>
        )}
      </div>
      ) : null}

      {/* Native-feeling App Sheet */}
      {drawerOpen ? (
        <div
          className="md:hidden fixed inset-0 z-[95] flex items-end justify-center p-0 sm:p-3"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation menu"
        >
          <div
            className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm transition-opacity"
            onClick={() => setDrawerOpen(false)}
          />

          <div className="relative z-10 w-full max-w-[480px] rounded-t-[28px] sm:rounded-[28px] glass-elevated p-5 flex flex-col gap-5 animate-sheet safe-pb">
            <div className="w-9 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto -mt-1" />

            {/* Profile header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-[13px] overflow-hidden bg-[var(--bg-fill)] flex items-center justify-center shrink-0">
                  {activeUser.avatarData ? (
                    <img
                      src={activeUser.avatarData}
                      alt={activeUser.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                      {initials}
                    </span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[16px] font-semibold tracking-tight truncate">
                      {activeUser.name}
                    </p>
                    {activeUser.isLeader || activeUser.role === 'owner' || activeUser.role === 'leader' ? (
                      <span className="text-[12px] font-medium px-2 py-0.5 rounded-full bg-[var(--pill-bg)] text-[var(--text-muted)] shrink-0">
                        Leader
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[12.5px] text-[var(--text-muted)] truncate">
                    Workspace navigation
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="w-11 h-11 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer shrink-0"
                aria-label="Close navigation menu"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Organized Category Sections */}
            <div className="flex flex-col gap-5 max-h-[56dvh] overflow-y-auto overscroll-contain pr-0.5">
              {[
                { heading: 'Core', ids: ['home', 'inbox', 'chat', 'walkthrough', 'crm', 'calendar', 'tasks', 'affiliates'] },
                { heading: 'Automation', ids: ['ai_chat', 'ai_outreach', 'campaigns', 'social'] },
                { heading: 'Agency', ids: ['business', 'downline', 'leaderboard', 'rankings', 'payments'] },
                { heading: 'Tools', ids: ['carriers', 'lookup', 'demographics', 'onboarding', 'education', 'workspace', 'billing', 'admin'] },
              ].map((group) => {
                const items = group.ids
                  .map((id) => navItems.find((item) => item.id === id))
                  .filter((item): item is MobileNavItem => Boolean(item));
                if (items.length === 0) return null;
                return (
                  <div key={group.heading} className="space-y-2">
                    <div className="px-1 text-[12px] font-medium text-[var(--text-muted)]">
                      {group.heading}
                    </div>
                    <div className="grid grid-cols-3 gap-2">
                      {items.map(({ id, label, Icon }) => {
                        const active = activeTab === id;
                        const isOwner =
                          Boolean(hasProAccess) ||
                          activeUser.role === 'owner' ||
                          String(activeUser.email || '').toLowerCase() === 'julylan.johnson@gmail.com';
                        const isLockedPro = !isOwner && (id === 'ai_outreach' || id === 'social');
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => handleSelect(id)}
                            className={`relative rounded-[16px] px-2 py-3.5 min-h-[68px] flex flex-col items-center justify-center gap-1.5 transition-colors cursor-pointer active:scale-95 ${
                              active
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                : isLockedPro
                                ? 'opacity-45 bg-[var(--bg-fill)] text-[var(--text-muted)]'
                                : 'bg-[var(--bg-fill)] text-[var(--text-primary)] hover:bg-[var(--bg-fill-hover)]'
                            }`}
                          >
                            <Icon
                              className={`w-[20px] h-[20px] ${
                                active ? 'text-[var(--accent-fg)]' : 'text-[var(--text-secondary)]'
                              }`}
                              strokeWidth={active ? 2 : 1.75}
                            />
                            <span className="text-[12px] font-medium truncate max-w-full">
                              {label === 'Funnels & Workflows' ? 'Campaigns' : label}
                            </span>
                            {isLockedPro ? (
                              <span className="absolute top-1.5 right-1.5 rounded-full bg-[var(--pill-bg)] px-1.5 py-0.5 text-[12px] font-medium text-[var(--text-muted)]">
                                Pro
                              </span>
                            ) : id === 'tasks' && openDueCount > 0 ? (
                              <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--badge-danger-bg)] text-[var(--badge-danger-fg)] text-[12px] font-bold flex items-center justify-center tabular-nums antialiased">
                                {openDueCount > 9 ? '9+' : openDueCount}
                              </span>
                            ) : id === 'chat' && chatUnreadCount > 0 ? (
                              <span className="absolute top-1.5 right-1.5 min-w-[18px] h-[18px] px-1 rounded-full bg-[var(--accent)] text-[var(--accent-fg)] text-[12px] font-semibold flex items-center justify-center tabular-nums">
                                {chatUnreadCount > 9 ? '9+' : chatUnreadCount}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Quick Actions Row */}
            <div className="grid grid-cols-3 gap-2 pt-3 border-t border-[var(--divider)]">
              <button
                type="button"
                onClick={() => handleSelect('walkthrough')}
                className="primary-glass-btn rounded-[14px] h-11 px-2 text-[12.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Compass className="w-4 h-4" /> Contract
              </button>
              <button
                type="button"
                onClick={onToggleAppearance}
                className="glass-btn rounded-[14px] h-11 px-2 text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
                aria-label={`Theme: ${getThemeLabel(appearance)}. Switch to ${getThemeLabel(cycleTheme(appearance))}`}
                title={`Theme: ${getThemeLabel(appearance)} → ${getThemeLabel(cycleTheme(appearance))}`}
              >
                {resolveTheme(appearance) === 'white' ? (
                  <>
                    <Sun className="w-4 h-4" /> White
                  </>
                ) : resolveTheme(appearance) === 'black' ? (
                  <>
                    <Moon className="w-4 h-4" /> Black
                  </>
                ) : (
                  <>
                    <Layers className="w-4 h-4" /> Standard
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenSettings();
                }}
                className="glass-btn rounded-[14px] h-11 px-2 text-[12.5px] font-medium inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-4 h-4" /> Settings
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
