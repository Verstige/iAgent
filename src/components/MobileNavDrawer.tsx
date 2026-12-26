import { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  Compass,
  Grid2x2,
  Moon,
  Settings,
  Sun,
  X,
} from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import type { AppTab, AppearanceMode, TeamMember } from '../types';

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
  onNavigate,
  onToggleAppearance,
  onOpenSettings,
}: {
  navItems: MobileNavItem[];
  activeTab: AppTab;
  openDueCount: number;
  appearance: AppearanceMode;
  activeUser: TeamMember;
  hasProAccess?: boolean;
  onNavigate: (tab: AppTab) => void;
  onToggleAppearance: () => void;
  onOpenSettings: () => void;
}) {
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [minimized, setMinimized] = useState(false);
  const lastScrollY = useRef(0);

  // Auto-minimize floating dock smoothly when scrolling down; re-expand on scroll up
  useEffect(() => {
    const onScroll = () => {
      if (drawerOpen) return;
      const y = window.scrollY;
      const delta = y - lastScrollY.current;
      if (y > 80 && delta > 14) {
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

  const quickTabs = navItems.filter((item) =>
    ['home', 'walkthrough', 'crm'].includes(item.id)
  );
  const shortLabel = (id: AppTab, fallback: string) =>
    id === 'walkthrough' ? 'Contract' : id === 'crm' ? 'CRM' : fallback;

  const initials = (activeUser.name || 'AG')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);

  const handleSelect = (id: AppTab) => {
    setDrawerOpen(false);
    setMinimized(false);
    onNavigate(id);
  };

  return (
    <>
      {/* Minimal Floating Mobile Dock — Auto-minimizes on scroll or manual hide */}
      <div className="md:hidden fixed bottom-3 left-1/2 -translate-x-1/2 z-50 safe-pb">
        {minimized ? (
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="rounded-full px-4 py-2 bg-white/72 dark:bg-[#0b0e14]/78 backdrop-blur-2xl border border-white/30 dark:border-white/15 shadow-[0_12px_32px_rgba(0,0,0,0.45)] flex items-center gap-2 text-[12px] font-semibold text-[var(--text-primary)] cursor-pointer transition-all active:scale-95"
            aria-label="Open app menu"
          >
            <Grid2x2 className="w-4 h-4 text-[var(--accent)]" />
            <span>Menu</span>
            {openDueCount > 0 ? (
              <span className="w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
            ) : null}
          </button>
        ) : (
          <nav
            className="max-w-[calc(100vw-24px)] rounded-full p-1.5 bg-white/74 dark:bg-[#0b0e14]/80 backdrop-blur-3xl border border-white/30 dark:border-white/15 shadow-[0_18px_46px_rgba(0,0,0,0.48)] flex items-center gap-0.5 transition-all"
            aria-label="Primary mobile navigation"
          >
            {quickTabs.map(({ id, label, Icon }) => {
              const active = activeTab === id;
              return (
                <button
                  key={id}
                  type="button"
                  onClick={() => handleSelect(id)}
                  className={`rounded-full px-3 py-2 flex items-center gap-1.5 text-[11.5px] font-semibold whitespace-nowrap transition-all cursor-pointer active:scale-95 ${
                    active
                      ? 'primary-glass-btn'
                      : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  <Icon className="w-[17px] h-[17px] shrink-0" />
                  <span>{shortLabel(id, label)}</span>
                </button>
              );
            })}

            <div className="w-px h-5 bg-[var(--divider)] mx-0.5" aria-hidden="true" />

            <button
              type="button"
              onClick={() => setDrawerOpen(true)}
              className="relative rounded-full px-3 py-2 flex items-center gap-1 text-[11.5px] font-semibold text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer active:scale-95"
              aria-label="Open all apps drawer"
            >
              <Grid2x2 className="w-[17px] h-[17px] text-[var(--accent)]" />
              <span>Apps</span>
              {openDueCount > 0 ? (
                <span className="absolute top-1 right-1.5 w-2 h-2 rounded-full bg-rose-500 shadow-[0_0_8px_#f43f5e]" />
              ) : null}
            </button>

            <button
              type="button"
              onClick={() => setMinimized(true)}
              className="rounded-full p-2 text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-black/5 dark:hover:bg-white/10 transition-all cursor-pointer"
              aria-label="Minimize navigation dock"
              title="Hide dock"
            >
              <ChevronDown className="w-4 h-4" />
            </button>
          </nav>
        )}
      </div>

      {/* Frosted Translucent App Drawer Sheet */}
      {drawerOpen ? (
        <div
          className="md:hidden fixed inset-0 z-[95] flex items-end justify-center p-3 safe-pb"
          role="dialog"
          aria-modal="true"
          aria-label="Navigation app drawer"
        >
          {/* Blended opacity backdrop */}
          <div
            className="absolute inset-0 bg-black/38 dark:bg-black/62 backdrop-blur-lg transition-opacity"
            onClick={() => setDrawerOpen(false)}
          />

          <div className="relative z-10 w-full max-w-[460px] rounded-[34px] border border-white/25 dark:border-white/15 bg-white/80 dark:bg-[#080a0f]/82 backdrop-blur-3xl shadow-[0_28px_80px_rgba(0,0,0,0.62)] p-5 flex flex-col gap-5 animate-in">
            {/* Soft top handle */}
            <div className="w-10 h-1 rounded-full bg-black/15 dark:bg-white/20 mx-auto -mt-1" />

            {/* Profile header */}
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-11 h-11 rounded-2xl overflow-hidden bg-[var(--accent-soft)] ring-1 ring-white/20 flex items-center justify-center shrink-0">
                  {activeUser.avatarData ? (
                    <img
                      src={activeUser.avatarData}
                      alt={activeUser.name}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <span className="text-[14px] font-bold text-[var(--accent)]">{initials}</span>
                  )}
                </div>
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-[15px] font-bold truncate">{activeUser.name}</p>
                    {activeUser.isLeader || activeUser.role === 'owner' || activeUser.role === 'leader' ? (
                      <span className="text-[8.5px] font-bold uppercase px-1.5 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                        ★ Leader
                      </span>
                    ) : null}
                  </div>
                  <p className="text-[11.5px] text-[var(--text-muted)] truncate">
                    Quick Navigation &amp; Tools
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setDrawerOpen(false)}
                className="glass-btn rounded-full p-2 cursor-pointer shrink-0"
                aria-label="Close app drawer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Organized Category Sections (iOS App Grid) */}
            <div className="flex flex-col gap-4 max-h-[58vh] overflow-y-auto pr-1">
              {[
                { heading: 'Core', ids: ['home', 'walkthrough', 'crm', 'calendar', 'tasks'] },
                { heading: 'Automation', ids: ['ai_outreach', 'funnels', 'social'] },
                { heading: 'Agency', ids: ['leaderboard', 'rankings', 'business', 'payments'] },
                { heading: 'Tools', ids: ['carriers', 'lookup', 'demographics', 'onboarding', 'education', 'workspace', 'admin'] },
              ].map((group) => {
                const items = navItems.filter((item) => group.ids.includes(item.id));
                if (items.length === 0) return null;
                return (
                  <div key={group.heading} className="space-y-2">
                    <div className="px-1 text-[10px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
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
                            className={`relative rounded-[20px] px-2 py-3 flex flex-col items-center justify-center gap-1.5 transition-all cursor-pointer border active:scale-95 ${
                              active
                                ? 'primary-glass-btn border-transparent'
                                : isLockedPro
                                ? 'opacity-45 bg-black/[0.02] dark:bg-white/[0.03] border-[var(--divider)]'
                                : 'bg-black/[0.03] dark:bg-white/[0.05] border-[var(--divider)] text-[var(--text-primary)] hover:border-[var(--accent)]/40'
                            }`}
                          >
                            <Icon
                              className={`w-[20px] h-[20px] ${
                                active ? 'text-white' : 'text-[var(--accent)]'
                              }`}
                            />
                            <span className="text-[11px] font-semibold truncate max-w-full">
                              {label === 'Funnels & Workflows' ? 'Funnels' : label}
                            </span>
                            {isLockedPro ? (
                              <span className="absolute top-1.5 right-1.5 rounded-full bg-emerald-500/20 px-1.5 py-0.5 text-[8px] font-bold text-emerald-400">
                                PRO
                              </span>
                            ) : id === 'tasks' && openDueCount > 0 ? (
                              <span className="absolute top-1.5 right-1.5 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center shadow-sm">
                                {openDueCount > 9 ? '9+' : openDueCount}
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
                className="primary-glass-btn rounded-2xl py-2.5 px-2 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Compass className="w-3.5 h-3.5" /> New Contract
              </button>
              <button
                type="button"
                onClick={onToggleAppearance}
                className="glass-btn rounded-2xl py-2.5 px-2 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                {appearance === 'light' ? (
                  <>
                    <Moon className="w-3.5 h-3.5" /> Dark
                  </>
                ) : (
                  <>
                    <Sun className="w-3.5 h-3.5" /> Light
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  onOpenSettings();
                }}
                className="glass-btn rounded-2xl py-2.5 px-2 text-[11.5px] font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Settings className="w-3.5 h-3.5" /> Settings
              </button>
            </div>
          </div>
        </div>
      ) : null}
    </>
  );
}
