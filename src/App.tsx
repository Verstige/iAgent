import { APP_URL } from './utils/appUrl';
import { SocialMediaView } from './components/SocialMediaView';
import { WorkspaceView } from './components/WorkspaceView';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Award,
  Banknote,
  BarChart3,
  Bell,
  BookOpen,
  Bot,
  Briefcase,
  Calendar,
  ClipboardCheck,
  Compass,
  GitBranch,
  GraduationCap,
  Handshake,
  Camera,
  Home,
  Inbox,
  Layers,
  LogOut,
  Megaphone,
  MessageCircle,
  Moon,
  PieChart,
  Settings,
  ShieldCheck,
  Sparkles,
  Sun,
  Trophy,
  Users,
} from 'lucide-react';
import { AdminView } from './components/AdminView';
import { AffiliateOptInPopup } from './components/AffiliateOptInPopup';
import { AffiliatesView } from './components/AffiliatesView';
import { AiOutreachView } from './components/AiOutreachView';
import { AiChatView } from './components/AiChatView';
import { AssistantSheet } from './components/AssistantSheet';
import { BusinessView } from './components/BusinessView';
import { CalendarView } from './components/CalendarView';
import { CarriersView } from './components/CarriersView';
import { ChatView } from './components/ChatView';
import { CrmView } from './components/CrmView';
import { DemographicsView } from './components/DemographicsView';
import { DownlineView } from './components/DownlineView';
import { EducationView } from './components/EducationView';
import { CampaignsView } from './components/CampaignsView';
import { ToastHost } from './components/GlassUI';
import { HomeView } from './components/HomeView';
import { InboxView } from './components/InboxView';
import { LandingView } from './components/LandingView';
import { LeaderboardView } from './components/LeaderboardView';
import { LookupView } from './components/LookupView';
import { MobileNavDrawer } from './components/MobileNavDrawer';
import { NotificationCenter } from './components/NotificationCenter';
import { PushPermissionPrompt } from './components/PushPermissionPrompt';
import { OnboardingView } from './components/OnboardingView';
import { PaymentsView } from './components/PaymentsView';
import { RankingsView } from './components/RankingsView';
import { SettingsModal } from './components/SettingsModal';
import { TasksView } from './components/TasksView';
import { WalkthroughView } from './components/WalkthroughView';
import { getAccentTheme } from './data/accentThemes';
import { CLIENT_ARCHETYPES } from './data/carriers';
import type { ClientProfilePreset } from './data/clientProfiles';
import { CONDITION_MAP } from './data/conditions';
import { DEFAULT_SETTINGS, DEMO_CLIENTS, DEMO_TASKS, DEMO_TEAM } from './data/seedData';
import { api, type AuthUser } from './services/api';
import { isAppTab } from './types';
import type {
  AgentSettings,
  AppTab,
  CarrierContact,
  CarrierContractEntry,
  CrmClient,
  CrmTask,
  KanbanColumnScope,
  KanbanColumnsState,
  PipelineColumn,
  TeamMember,
  ToastMessage,
  WalkthroughState,
} from './types';
import {
  dispatchBackGesture,
  pushTabHistory,
  readHistoryTab,
  rememberTab,
} from './utils/appNavigation';
import {
  installManualScrollRestoration,
  resetScrollForNavigation,
  scrollWindowToTop,
} from './utils/scrollRestoration';
import {
  createDefaultColumnsState,
  getStageMeta,
  loadLocalKanbanColumnsState,
  resetLocalKanbanColumns,
  saveLocalKanbanColumns,
} from './utils/kanbanColumns';
import { computeBusinessMetrics } from './utils/assistantEngine';
import { dispatchDueTaskNotifications } from './utils/notifications';
import { parseDeepLinkFromSearch, type NotificationDeepLink } from './utils/push';
import { computeUserProduction } from './utils/productionMetrics';
import {
  applyThemeToDocument,
  cycleTheme,
  getSystemPrefersDark,
  getThemeLabel,
  normalizeAppearance,
  resolveTheme,
} from './utils/theme';
import {
  exportJsonBackup,
  formatCurrency,
  loadClients,
  loadSettings,
  loadTasks,
  loadTeam,
  saveClients,
  saveSettings,
  saveTasks,
  saveTeam,
  todayISO,
  uid,
} from './utils/storage';
import { createInitialWalkthrough, evaluateWalkthrough } from './utils/underwritingEngine';

const BASE_NAV_ITEMS: Array<{ id: AppTab; label: string; Icon: typeof Home }> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'inbox', label: 'Inbox', Icon: Inbox },
  { id: 'chat', label: 'Chat', Icon: MessageCircle },
  { id: 'ai_chat', label: 'Copilot', Icon: Sparkles },
  { id: 'walkthrough', label: 'New Contract', Icon: Compass },
  { id: 'crm', label: 'CRM', Icon: Users },
  { id: 'calendar', label: 'Calendar', Icon: Calendar },
  { id: 'tasks', label: 'Tasks', Icon: Bell },
  { id: 'campaigns', label: 'Campaigns', Icon: Megaphone },
  { id: 'workspace', label: 'Workspace', Icon: ClipboardCheck },
  { id: 'carriers', label: 'Carriers', Icon: Briefcase },
  { id: 'payments', label: 'Payments', Icon: Banknote },
  { id: 'affiliates', label: 'Affiliates', Icon: Handshake },
  { id: 'leaderboard', label: 'Leaderboard', Icon: Trophy },
  { id: 'rankings', label: 'Rankings', Icon: Award },
  { id: 'demographics', label: 'Demographics', Icon: PieChart },
  { id: 'business', label: 'Business', Icon: BarChart3 },
  { id: 'downline', label: 'Downline', Icon: GitBranch },
  { id: 'onboarding', label: 'Onboarding', Icon: ClipboardCheck },
  { id: 'education', label: 'Education', Icon: GraduationCap },
  { id: 'lookup', label: 'Lookup', Icon: BookOpen },
  { id: 'social', label: 'Social Media', Icon: Camera },
];

type AuthMode = 'checking' | 'landing' | 'cloud' | 'demo';

export default function App() {
  const [authMode, setAuthMode] = useState<AuthMode>('checking');
  const [cloudAvailable, setCloudAvailable] = useState(false);
  const [settings, setSettings] = useState<AgentSettings>(() => loadSettings());
  const [clients, setClients] = useState<CrmClient[]>(() => loadClients());
  const [tasks, setTasks] = useState<CrmTask[]>(() => loadTasks());
  const [team, setTeam] = useState<TeamMember[]>(() => loadTeam());
  const [tab, setTabState] = useState<AppTab>(() => {
    const ntfLink = parseDeepLinkFromSearch(location.search);
    if (ntfLink) {
      return ntfLink.tab === 'funnels' ? 'campaigns' : ntfLink.tab;
    }
    const params = new URLSearchParams(location.search);
    const path = location.pathname.toLowerCase();
    const t = (params.get('tab') || '').toLowerCase();
    if (path === '/inbox' || t === 'inbox' || params.has('gmail')) return 'inbox';
    if (path === '/chat' || t === 'chat') return 'chat';
    if (path === '/ai-workspace' || path === '/ai-chat' || t === 'ai_chat' || t === 'ai-chat') return 'ai_chat';
    if (path === '/calendar' || t === 'calendar' || params.has('calendar')) return 'calendar';
    if (path === '/funnels' || path === '/funnel' || path === '/drip' || path === '/drips' || path === '/campaigns' || t === 'funnels' || t === 'drip' || t === 'campaigns') {
      if (path !== '/campaigns' && (path === '/funnels' || path === '/funnel' || path === '/drip' || path === '/drips')) {
        window.history.replaceState({}, '', '/campaigns' + location.search);
      }
      return 'campaigns';
    }
    return 'home';
  });
  const [chatThreadActive, setChatThreadActive] = useState(false);
  const tabRef = useRef<AppTab>(tab);
  useEffect(() => {
    tabRef.current = tab;
  }, [tab]);
  const setTab = useCallback((next: AppTab) => {
    const resolved = next === 'funnels' ? 'campaigns' : next;
    if (resolved !== 'chat') setChatThreadActive(false);
    // Every navigation starts at the top: clear the document scroller plus the
    // nested scroll containers of the view we are leaving before it unmounts.
    resetScrollForNavigation();
    tabRef.current = resolved;
    setTabState(resolved);
    // Remember the page in the history stack so the back button returns here.
    pushTabHistory(resolved);
  }, []);

  // A page always opens at the top — re-assert it after the new view mounts so
  // browsers that restore offsets (or scroll-anchor on layout shifts) cannot
  // drop the user halfway down the new page.
  useEffect(() => {
    scrollWindowToTop();
    const frame = requestAnimationFrame(() => scrollWindowToTop());
    return () => cancelAnimationFrame(frame);
  }, [tab]);

  // Back/forward handling: the browser must not restore stale scroll offsets
  // and the back button has to walk back through the pages the user visited.
  useEffect(() => {
    const restoreScrollRestoration = installManualScrollRestoration();
    rememberTab(tabRef.current);
    const onPopState = (event: PopStateEvent) => {
      // Let open overlays (mobile nav sheet, notification panel) close first.
      dispatchBackGesture();
      const next = readHistoryTab(event.state);
      if (!next || !isAppTab(next) || next === tabRef.current) return;
      resetScrollForNavigation();
      tabRef.current = next;
      setChatThreadActive(false);
      setTabState(next);
    };
    window.addEventListener('popstate', onPopState);
    return () => {
      window.removeEventListener('popstate', onPopState);
      restoreScrollRestoration();
    };
  }, []);
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [chatTargetChannelId, setChatTargetChannelId] = useState<string | null>(null);
  const [kanbanColumnsState, setKanbanColumnsState] = useState<KanbanColumnsState>(() =>
    createDefaultColumnsState()
  );
  const [openExamOnOnboarding, setOpenExamOnOnboarding] = useState(false);
  const [gateView, setGateView] = useState<'onboarding' | 'affiliates'>('onboarding');
  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'general' | 'notifications'>('general');
  const [walkthrough, setWalkthrough] = useState<WalkthroughState>(() =>
    createInitialWalkthrough(loadSettings().defaultMode)
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [systemDark, setSystemDark] = useState<boolean>(() => getSystemPrefersDark());
  const [freeCrmLimit, setFreeCrmLimit] = useState<number | null>(null);

  const isCloud = authMode === 'cloud';

  // Follow OS prefers-color-scheme live when appearance is set to 'system'
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = (e: MediaQueryListEvent) => setSystemDark(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  const resolvedTheme = resolveTheme(settings.appearance, systemDark);
  const resolvedThemeLabel = getThemeLabel(settings.appearance, systemDark);
  const ThemeIcon = resolvedTheme === 'white' ? Sun : resolvedTheme === 'black' ? Moon : Layers;
  const nextThemeLabel = getThemeLabel(cycleTheme(settings.appearance, systemDark), systemDark);

  // Apply appearance (Standard / Black / White / System) & personalized accent color theme
  useEffect(() => {
    const activeTheme = applyThemeToDocument(settings.appearance, systemDark);
    const isDark = activeTheme !== 'white';
    const root = document.documentElement;
    const theme = getAccentTheme(settings.accentTheme);
    const isPureBlackGraphite = activeTheme === 'black' && theme.id === 'graphite';
    root.style.setProperty(
      '--accent',
      isPureBlackGraphite ? '#ffffff' : isDark ? theme.accentDark : theme.accent
    );
    root.style.setProperty('--accent-strong', isDark ? theme.strongDark : theme.strong);
    root.style.setProperty(
      '--accent-fg',
      isPureBlackGraphite ? '#000000' : isDark ? theme.fgDark : theme.fg
    );
    root.style.setProperty('--accent-soft', isDark ? theme.softDark : theme.softLight);
    root.style.setProperty(
      '--accent-btn-top',
      isPureBlackGraphite ? '#ffffff' : isDark ? theme.accentDark : theme.accent
    );
    root.style.setProperty(
      '--accent-btn-bottom',
      isPureBlackGraphite ? '#ffffff' : isDark ? theme.accentDark : theme.accent
    );
    root.style.setProperty('--accent-glow', 'transparent');
    root.style.setProperty('--orb-1-dark', 'transparent');
    root.style.setProperty('--orb-2-dark', 'transparent');
    root.style.removeProperty('--glass-border-outer');
  }, [settings.appearance, settings.accentTheme, systemDark]);

  // Persist to localStorage only in Demo mode (Cloud mode persists directly to Postgres!)
  useEffect(() => {
    if (authMode === 'demo') saveClients(clients);
  }, [clients, authMode]);
  useEffect(() => {
    if (authMode === 'demo') saveTasks(tasks);
  }, [tasks, authMode]);
  useEffect(() => {
    if (authMode === 'demo') saveTeam(team);
  }, [team, authMode]);
  useEffect(() => {
    saveSettings(settings);
  }, [settings]);

  const hydrateCloudWorkspace = useCallback(async () => {
    const ws = await api.getWorkspace();
    setTeam(ws.team.length > 0 ? ws.team : [ws.user]);
    setClients(ws.clients);
    setTasks(ws.tasks);
    setSettings((prev) => ({
      ...prev,
      agentName: ws.user.name,
      agencyName: ws.user.agencyName,
      npn: ws.user.npn,
      phone: ws.user.phone || '',
      email: ws.user.email,
      activeUserId: ws.user.id,
      appearance: ws.user.appearance ? normalizeAppearance(ws.user.appearance) : prev.appearance,
      defaultMode: ws.user.defaultMode || prev.defaultMode,
    }));
    setAuthMode('cloud');
    api
      .getKanbanColumns()
      .then((cols) => setKanbanColumnsState(cols))
      .catch(() => setKanbanColumnsState(createDefaultColumnsState(ws.user)));
    fetch('/api/billing/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((data) => {
        const limit = data?.billing?.isFree ? Number(data?.billing?.limits?.crmContacts || 150) : null;
        setFreeCrmLimit(limit);
      })
      .catch(() => setFreeCrmLimit(null));
  }, []);

  useEffect(() => {
    if (authMode !== 'cloud') return;
    const refresh = () => { void hydrateCloudWorkspace().catch(error => console.error('Copilot workspace refresh failed', error)); };
    window.addEventListener('copilot:applied', refresh);
    return () => window.removeEventListener('copilot:applied', refresh);
  }, [authMode, hydrateCloudWorkspace]);

  // Boot check: probe backend health + existing session cookie
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const h = await api.health();
        if (!active) return;
        const dbReady = Boolean(h?.ok && h?.db);
        setCloudAvailable(dbReady);
        if (dbReady) {
          try {
            await hydrateCloudWorkspace();
            return;
          } catch {
            // Not signed in yet — show landing page
          }
        }
      } catch {
        if (!active) return;
        setCloudAvailable(false);
      }
      if (active) setAuthMode('landing');
    })();
    return () => {
      active = false;
    };
  }, [hydrateCloudWorkspace]);

  const activeUser = useMemo(
    () => team.find((m) => m.id === settings.activeUserId) || team[0] || DEMO_TEAM[0],
    [team, settings.activeUserId]
  );

  // Hydrate local/demo Kanban column customizations when not in cloud mode
  useEffect(() => {
    if (authMode === 'demo') {
      // oxlint-disable-next-line react/set-state-in-effect -- Hydrate persisted Kanban configuration when the local account changes.
      setKanbanColumnsState(loadLocalKanbanColumnsState(activeUser, settings.agencyName));
    }
  }, [authMode, activeUser, settings.agencyName]);

  const businessMetrics = useMemo(
    () => computeBusinessMetrics(activeUser.id, clients, team),
    [activeUser.id, clients, team]
  );

  const result = useMemo(() => evaluateWalkthrough(walkthrough), [walkthrough]);

  // Periodically fire real browser notifications for overdue & due-today tasks when enabled
  useEffect(() => {
    if (!settings.browserAlertsEnabled || authMode === 'checking' || authMode === 'landing') {
      return;
    }
    dispatchDueTaskNotifications(tasks).catch(() => {});
    const timer = window.setInterval(() => {
      dispatchDueTaskNotifications(tasks).catch(() => {});
    }, 60_000);
    return () => window.clearInterval(timer);
  }, [settings.browserAlertsEnabled, tasks, authMode]);

  const openDueCount = useMemo(() => {
    const today = todayISO();
    return tasks.filter((t) => !t.completed && t.dueDate <= today).length;
  }, [tasks]);

  const pushToast = (
    title: string,
    subtitle?: string,
    tone: ToastMessage['tone'] = 'info'
  ) => {
    const id = uid('toast');
    setToasts((prev) => [...prev.slice(-3), { id, title, subtitle, tone }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== id));
    }, 3400);
  };

  // Sync helpers (optimistic UI + live Postgres API when signed in)
  const upsertClient = (client: CrmClient) => {
    const previous = clients.find((c) => c.id === client.id);
    setClients((prev) => {
      const exists = prev.some((c) => c.id === client.id);
      return exists ? prev.map((c) => (c.id === client.id ? client : c)) : [client, ...prev];
    });
    if (isCloud) {
      api.upsertClient(client).catch((err) => {
        setClients((prev) =>
          previous ? prev.map((c) => (c.id === client.id ? previous : c)) : prev.filter((c) => c.id !== client.id)
        );
        const msg = err instanceof Error ? err.message : 'Could not save client.';
        const isLimit = /free crm supports up to|free_crm_limit_reached/i.test(msg);
        pushToast(
          isLimit ? 'Free CRM Limit Reached' : 'Sync Error',
          isLimit ? `${msg} Open Billing to upgrade.` : msg,
          isLimit ? 'warning' : 'danger'
        );
      });
    }
  };

  const removeClient = (id: string) => {
    setClients((prev) => prev.filter((c) => c.id !== id));
    if (isCloud) {
      api.deleteClient(id).catch((err) => {
        pushToast('Sync Error', err instanceof Error ? err.message : 'Could not delete client.', 'danger');
      });
    }
    pushToast('Client Removed', undefined, 'info');
  };

  const handleSaveKanbanColumns = async (payload: {
    scope: KanbanColumnScope;
    columns: PipelineColumn[];
    reassignMap: Record<string, string>;
  }) => {
    const validIds = new Set(payload.columns.map((c) => c.id));
    const applyLocalReassign = (targetOwnerOnly: boolean) => {
      if (payload.scope !== 'user') return 0;
      let count = 0;
      const nowIso = new Date().toISOString();
      setClients((prev) =>
        prev.map((c) => {
          if (targetOwnerOnly && c.ownerId && c.ownerId !== activeUser.id) return c;
          if (validIds.has(c.stage)) return c;
          const nextStage =
            payload.reassignMap[c.stage] && validIds.has(payload.reassignMap[c.stage])
              ? payload.reassignMap[c.stage]
              : payload.columns[0].id;
          count += 1;
          const targetLabel = getStageMeta(nextStage, payload.columns).label;
          return {
            ...c,
            stage: nextStage,
            updatedAt: nowIso,
            activity: [
              {
                id: uid('act'),
                type: 'stage',
                text: `Stage moved to ${targetLabel} (column removed).`,
                timestamp: nowIso,
              },
              ...c.activity,
            ],
          };
        })
      );
      return count;
    };

    if (isCloud) {
      const res = await api.saveKanbanColumns({
        scope: payload.scope,
        columns: payload.columns,
        reassignMap: payload.reassignMap,
        reassignDeletedTo: payload.columns[0]?.id,
      });
      setKanbanColumnsState(res);
      if (res.reassignedCount > 0) {
        applyLocalReassign(true);
      }
      pushToast(
        payload.scope === 'agency' ? 'Agency Pipeline Saved' : 'Columns Saved',
        res.reassignedCount > 0
          ? `${res.reassignedCount} client${res.reassignedCount === 1 ? '' : 's'} reassigned.`
          : payload.scope === 'agency'
          ? 'Shared default updated for your agency.'
          : 'Your Kanban board is updated.',
        'success'
      );
    } else {
      const nextState = saveLocalKanbanColumns(
        payload.scope,
        activeUser,
        settings.agencyName,
        payload.columns
      );
      setKanbanColumnsState(nextState);
      const count = applyLocalReassign(false);
      pushToast(
        payload.scope === 'agency' ? 'Agency Pipeline Saved' : 'Columns Saved',
        count > 0 ? `${count} client${count === 1 ? '' : 's'} reassigned.` : 'Your Kanban board is updated.',
        'success'
      );
    }
  };

  const handleResetKanbanColumns = async (scope: KanbanColumnScope) => {
    if (isCloud) {
      const res = await api.resetKanbanColumns(scope);
      setKanbanColumnsState(res);
    } else {
      setKanbanColumnsState(resetLocalKanbanColumns(scope, activeUser, settings.agencyName));
    }
    pushToast(
      scope === 'agency' ? 'Agency Board Reset' : 'Board Reset',
      scope === 'agency'
        ? 'Restored the 7 default stages for your agency.'
        : 'Restored default columns.',
      'info'
    );
  };

  const upsertTask = (task: CrmTask) => {
    setTasks((prev) => {
      const exists = prev.some((t) => t.id === task.id);
      return exists ? prev.map((t) => (t.id === task.id ? task : t)) : [task, ...prev];
    });
    if (isCloud) {
      api.upsertTask(task).catch((err) => {
        pushToast('Sync Error', err instanceof Error ? err.message : 'Could not save task.', 'danger');
      });
    }
  };

  const removeTask = (id: string) => {
    setTasks((prev) => prev.filter((t) => t.id !== id));
    if (isCloud) {
      api.deleteTask(id).catch(() => {
        // ignore
      });
    }
  };

  const handleUpdateSettings = (next: AgentSettings) => {
    setSettings(next);
    if (isCloud) {
      api
        .updateMe({
          name: next.agentName,
          agencyName: next.agencyName,
          npn: next.npn,
          phone: next.phone,
          appearance: next.appearance,
          defaultMode: next.defaultMode,
        })
        .catch((err) => {
          if (next.appearance !== settings.appearance) {
            pushToast(
              'Theme saved on this device',
              err instanceof Error ? `Cloud sync skipped: ${err.message}` : 'Could not sync appearance to cloud.',
              'warning'
            );
          }
        });
    }
  };

  const handleToggleTask = (taskId: string) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;
    upsertTask({ ...target, completed: !target.completed });
  };

  const handleSnoozeTask = (taskId: string, days: number) => {
    const target = tasks.find((t) => t.id === taskId);
    if (!target) return;
    const d = new Date(`${target.dueDate}T12:00:00`);
    d.setDate(d.getDate() + days);
    upsertTask({ ...target, dueDate: d.toISOString().slice(0, 10) });
    pushToast(`Snoozed +${days} day${days > 1 ? 's' : ''}`, undefined, 'info');
  };

  const handleSaveWalkthroughToCrm = (createTask: boolean) => {
    const now = new Date().toISOString();
    const displayName =
      walkthrough.clientName.trim() || `Walkthrough Prospect (${walkthrough.state})`;
    const healthSummary =
      walkthrough.selectedConditions.length > 0
        ? walkthrough.selectedConditions
            .map((id) => CONDITION_MAP.get(id)?.name || id)
            .join(', ')
        : 'No conditions selected';
    const medsList =
      walkthrough.selectedMedications.length > 0
        ? walkthrough.selectedMedications.join(', ')
        : 'None';

    let savedId = walkthrough.linkedClientId;
    const existing = savedId ? clients.find((c) => c.id === savedId) : undefined;

    if (existing) {
      const updated: CrmClient = {
        ...existing,
        name: walkthrough.clientName.trim() || existing.name,
        phone: walkthrough.clientPhone || existing.phone,
        email: walkthrough.clientEmail || existing.email,
        age: walkthrough.age,
        gender: walkthrough.gender,
        state: walkthrough.state,
        tobacco: walkthrough.tobacco,
        goal: walkthrough.goal,
        coverageAmount: walkthrough.coverageAmount,
        monthlyBudget: walkthrough.monthlyBudget,
        conditions: walkthrough.selectedConditions,
        followUpAnswers: walkthrough.followUpAnswers,
        veteranProfile: walkthrough.veteranProfile,
        medications: walkthrough.selectedMedications,
        recommendedCarrierId: result.primaryPick.carrierId,
        recommendedProduct: result.primaryPick.productTier,
        backupCarrierId: result.backupPick?.carrierId,
        pivotStep: result.pivotStep,
        notes: walkthrough.notes || existing.notes,
        tags: walkthrough.veteranProfile?.enabled ? [...new Set([...existing.tags, 'Veteran'])] : existing.tags.filter(t => t !== 'Veteran'),
        contract: {
          ...existing.contract,
          fullName: walkthrough.clientName.trim() || existing.name,
          age: String(walkthrough.age),
          phone: walkthrough.clientPhone || existing.phone,
          email: walkthrough.clientEmail || existing.email,
          tobaccoStatus:
            walkthrough.tobacco === 'non_smoker'
              ? 'Non-smoker'
              : walkthrough.tobacco === 'smoker'
              ? 'Smoker'
              : 'Recent quit',
          healthSummary,
          medicationsList: medsList,
          recommendedCarrier: result.primaryPick.carrier.name,
          recommendedProduct: result.primaryPick.productTier,
          coverageAmount: formatCurrency(walkthrough.coverageAmount),
        },
        activity: [
          {
            id: uid('act'),
            type: 'walkthrough',
            text: `Re-ran walkthrough → ${result.primaryPick.carrier.name} (${result.primaryPick.productTier}, Pivot Step ${result.pivotStep}).`,
            timestamp: now,
          },
          ...existing.activity,
        ],
        updatedAt: now,
      };
      upsertClient(updated);
      pushToast('CRM Client Updated', `${result.primaryPick.carrier.name} packet saved.`, 'success');
    } else {
      const newClient: CrmClient = {
        id: uid('client'),
        ownerId: activeUser.id,
        name: displayName,
        phone: walkthrough.clientPhone,
        email: walkthrough.clientEmail,
        city: '',
        state: walkthrough.state,
        address: '',
        dob: '',
        age: walkthrough.age,
        gender: walkthrough.gender,
        tobacco: walkthrough.tobacco,
        goal: walkthrough.goal,
        stage: 'quoted',
        source: walkthrough.veteranProfile?.enabled ? 'Veteran coverage review' : 'Guided Walkthrough',
        tags: [...(walkthrough.veteranProfile?.enabled ? ['Veteran'] : []), ...(result.giTriggered ? ['GI Only'] : [walkthrough.goal.replace('_', ' ')])],
        coverageAmount: walkthrough.coverageAmount,
        monthlyBudget: walkthrough.monthlyBudget,
        conditions: walkthrough.selectedConditions,
        followUpAnswers: walkthrough.followUpAnswers,
        veteranProfile: walkthrough.veteranProfile,
        medications: walkthrough.selectedMedications,
        recommendedCarrierId: result.primaryPick.carrierId,
        recommendedProduct: result.primaryPick.productTier,
        backupCarrierId: result.backupPick?.carrierId,
        pivotStep: result.pivotStep,
        contract: {
          fullName: displayName,
          age: String(walkthrough.age),
          gender: walkthrough.gender,
          phone: walkthrough.clientPhone,
          email: walkthrough.clientEmail,
          cityStateZip: walkthrough.state,
          tobaccoStatus:
            walkthrough.tobacco === 'non_smoker'
              ? 'Non-smoker'
              : walkthrough.tobacco === 'smoker'
              ? 'Smoker'
              : 'Recent quit',
          healthSummary,
          medicationsList: medsList,
          recommendedCarrier: result.primaryPick.carrier.name,
          recommendedProduct: result.primaryPick.productTier,
          coverageAmount: formatCurrency(walkthrough.coverageAmount),
          notes: walkthrough.notes,
        },
        notes: walkthrough.notes,
        activity: [
          {
            id: uid('act'),
            type: 'walkthrough',
            text: `Matched via walkthrough → ${result.primaryPick.carrier.name} (${result.primaryPick.productTier}, Pivot Step ${result.pivotStep}).`,
            timestamp: now,
          },
        ],
        createdAt: now,
        updatedAt: now,
      };
      savedId = newClient.id;
      upsertClient(newClient);
      setWalkthrough((prev) => ({ ...prev, linkedClientId: newClient.id }));
      pushToast('Saved to CRM', `${displayName} → ${result.primaryPick.carrier.name}`, 'success');
    }

    if (savedId && walkthrough.veteranProfile?.enabled && walkthrough.veteranProfile.nextReviewDate) {
      const veteranTaskId = `veteran-review-${savedId}`;
      const previousTask = tasks.find(t => t.id === veteranTaskId);
      upsertTask({ id: veteranTaskId, clientId: savedId, title: `Veteran coverage review: ${displayName}`,
        dueDate: walkthrough.veteranProfile.nextReviewDate, priority: 'medium', category: 'follow_up',
        completed: previousTask?.dueDate === walkthrough.veteranProfile.nextReviewDate ? previousTask.completed : false,
        notes: 'Review existing VA/private coverage and family goals. Confirm permission before contacting.',
        createdAt: previousTask?.createdAt || now });
    }

    if (createTask && savedId) {
      upsertTask({
        id: uid('task'),
        title: `Follow up with ${displayName} (${result.primaryPick.carrier.shortName})`,
        clientId: savedId,
        dueDate: todayISO(),
        dueTime: '15:00',
        priority: 'high',
        category: 'follow_up',
        completed: false,
        notes: `Present ${result.primaryPick.productTier}${
          result.backupPick ? ` (backup: ${result.backupPick.carrier.name})` : ''
        }.`,
        createdAt: now,
      });
    }

    setSelectedClientId(savedId || null);
    setTab('crm');
  };

  const handleLaunchArchetype = (preset: (typeof CLIENT_ARCHETYPES)[number]) => {
    setWalkthrough({
      ...createInitialWalkthrough(settings.defaultMode),
      goal: preset.goal,
      age: preset.presetAge,
      coverageAmount: preset.presetCoverage,
      selectedConditions: preset.presetConditions,
      step: 0,
    });
    setTab('walkthrough');
    pushToast(`Preset Loaded: ${preset.title}`, preset.lead, 'info');
  };

  const handleLaunchProfile = (preset: ClientProfilePreset) => {
    setWalkthrough({
      ...createInitialWalkthrough(settings.defaultMode),
      goal: preset.goal,
      age: preset.age,
      gender: preset.gender,
      state: preset.state,
      tobacco: preset.tobacco,
      coverageAmount: preset.coverageAmount,
      monthlyBudget: preset.monthlyBudget,
      selectedConditions: [...preset.selectedConditions],
      followUpAnswers: { ...(preset.followUpAnswers || {}) },
      veteranProfile: preset.veteranProfile ? { ...preset.veteranProfile } : undefined,
      selectedMedications: [...(preset.selectedMedications || [])],
      notes: preset.notes || '',
      step: 0,
    });
    setTab('walkthrough');
    pushToast(
      `Profile Loaded: ${preset.title}`,
      `${preset.age}${preset.gender === 'female' ? 'F' : preset.gender === 'male' ? 'M' : ''} · $${preset.monthlyBudget}/mo · ${formatCurrency(preset.coverageAmount)}`,
      'info'
    );
  };

  const handleOpenWalkthroughForClient = (client: CrmClient) => {
    setWalkthrough({
      ...createInitialWalkthrough(settings.defaultMode),
      linkedClientId: client.id,
      clientName: client.name,
      clientPhone: client.phone,
      clientEmail: client.email,
      age: client.age,
      gender: client.gender,
      state: client.state,
      tobacco: client.tobacco,
      goal: client.goal,
      coverageAmount: client.coverageAmount,
      monthlyBudget: client.monthlyBudget,
      selectedConditions: client.conditions,
      followUpAnswers: client.followUpAnswers,
      veteranProfile: client.veteranProfile,
      selectedMedications: client.medications,
      notes: client.notes,
      step: 0,
    });
    setSelectedClientId(null);
    setTab('walkthrough');
    pushToast(
      `Converted to Deal: ${client.name}`,
      'Client profile pre-filled inside New Contract.',
      'success'
    );
  };

  const handleOpenClient = (clientId: string) => {
    setSelectedClientId(clientId);
    setTab('crm');
  };

  const handleNotificationDeepLink = useCallback(
    (link: NotificationDeepLink) => {
      if (link.tab === 'crm' && link.entityType === 'client' && link.entityId) {
        setSelectedClientId(link.entityId);
        setTab('crm');
        return;
      }
      if (link.tab === 'chat' && link.entityType === 'channel' && link.entityId) {
        setChatTargetChannelId(link.entityId);
        setTab('chat');
        return;
      }
      setTab(link.tab || 'home');
    },
    [setTab]
  );

  const handleRequestBrowserAlerts = async () => {
    if (!('Notification' in window)) {
      pushToast('Not supported', 'This browser does not support desktop alerts.', 'warning');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      handleUpdateSettings({ ...settings, browserAlertsEnabled: true });
      pushToast('Alerts Enabled', 'Task notifications are active.', 'success');
    } else {
      pushToast('Permission Declined', 'You can enable alerts in browser settings later.', 'warning');
    }
  };

  const handleAuthenticated = async (user: AuthUser) => {
    try {
      await hydrateCloudWorkspace();
      pushToast(`Welcome, ${user.name.split(' ')[0]}!`, 'Your cloud workspace is synced.', 'success');
    } catch {
      setTeam([user]);
      setClients([]);
      setTasks([]);
      setAuthMode('cloud');
    }
  };

  const handleEnterDemo = () => {
    setTeam(loadTeam());
    setClients(loadClients());
    setTasks(loadTasks());
    setSettings((prev) => ({
      ...DEFAULT_SETTINGS,
      appearance: prev.appearance,
    }));
    setAuthMode('demo');
    setTab('home');
    pushToast('Interactive Demo Mode', 'Explore freely with sample clients & team data.', 'info');
  };

  const handleLogout = async () => {
    if (isCloud) {
      await api.logout().catch(() => {});
    }
    setShowSettings(false);
    setSelectedClientId(null);
    setTab('home');
    setAuthMode('landing');
    pushToast(isCloud ? 'Signed out' : 'Exited demo', undefined, 'info');
  };

  const handleCopyInvite = async () => {
    const url = `${APP_URL}/?invite=${activeUser.inviteCode}`;
    const text = `Join my iAgent team with invite code ${activeUser.inviteCode}: ${url}`;
    try {
      await navigator.clipboard.writeText(text);
      pushToast('Invite Copied', activeUser.inviteCode, 'success');
    } catch {
      pushToast('Invite Code', activeUser.inviteCode, 'info');
    }
  };

  const handleSaveInviteCode = async (newCode: string): Promise<{ ok: boolean; error?: string }> => {
    const cleaned = newCode.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (cleaned.length < 4 || cleaned.length > 24) {
      return { ok: false, error: 'Invite code must be 4–24 characters.' };
    }
    if (!isCloud) {
      setTeam((prev) =>
        prev.map((m) => (m.id === activeUser.id ? { ...m, inviteCode: cleaned } : m))
      );
      pushToast('Invite Code Saved (Demo)', cleaned, 'success');
      return { ok: true };
    }
    try {
      const { user } = await api.updateMe({ inviteCode: cleaned });
      setTeam((prev) => prev.map((m) => (m.id === user.id ? user : m)));
      pushToast('Invite Code Saved', `Share ${user.inviteCode} to recruit under your upline.`, 'success');
      return { ok: true };
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save invite code.';
      return { ok: false, error: msg };
    }
  };

  const handleSaveOnboarding = async (payload: {
    checkedIds: string[];
    alreadyLicensed?: boolean;
    npn?: string;
    licenseState?: string;
    licensedStatus?: 'licensed' | 'studying' | 'unlicensed';
    writingNumbers?: Record<string, string>;
    complete?: boolean;
  }) => {
    const nextProgress = {
      checkedIds: payload.checkedIds,
      alreadyLicensed: payload.alreadyLicensed,
      updatedAt: new Date().toISOString(),
    };
    setTeam((prev) =>
      prev.map((m) =>
        m.id === activeUser.id
          ? {
              ...m,
              onboardingProgress: nextProgress,
              onboardingCompleted: payload.complete ? true : m.onboardingCompleted,
              npn: payload.npn !== undefined ? payload.npn : m.npn,
              licenseState: payload.licenseState !== undefined ? payload.licenseState : m.licenseState,
              licensedStatus: payload.licensedStatus || m.licensedStatus,
              writingNumbers: payload.writingNumbers || m.writingNumbers,
              lifecycleStage: payload.complete ? 'active' : m.lifecycleStage,
            }
          : m
      )
    );
    if (isCloud) {
      try {
        const { user } = await api.saveOnboarding(payload);
        setTeam((prev) => prev.map((m) => (m.id === user.id ? user : m)));
        if (payload.complete) {
          setTab('home');
        }
      } catch (err) {
        pushToast('Save Error', err instanceof Error ? err.message : 'Could not sync onboarding.', 'danger');
      }
    } else if (payload.complete) {
      setTab('home');
    }
  };

  const [hasAgencyOverride, setHasAgencyOverride] = useState(false);
  const canSeeBusiness = Boolean(
    hasAgencyOverride ||
    activeUser.isLeader ||
      activeUser.isAdmin ||
      activeUser.role === 'owner' ||
      activeUser.role === 'leader'
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        `iagent_walkthrough_draft_${activeUser.id}`,
        JSON.stringify({ state: walkthrough, savedAt: new Date().toISOString() })
      );
    } catch {
      // Ignore storage quota issues
    }
  }, [walkthrough, activeUser.id]);

  const [hasPaidProAccess, setHasPaidProAccess] = useState(false);
  const [hasCoachPlanAccess, setHasCoachPlanAccess] = useState(false);

  useEffect(() => {
    if (!isCloud || !activeUser?.id) return;
    let active = true;
    fetch('/api/billing/me', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !d?.billing) return;
        setHasPaidProAccess(Boolean(d.billing.hasOutreachAccess));
        setHasCoachPlanAccess(Boolean(d.billing.hasCoachAccess ?? d.billing.hasOutreachAccess));
        setHasAgencyOverride(d.billing.tierOverride === 'agency');
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isCloud, activeUser?.id]);

  const canSeeAiOutreach =
    hasPaidProAccess ||
    String(activeUser.email || '').toLowerCase() === 'julylan.johnson@gmail.com';

  const hasCoachAccess =
    hasCoachPlanAccess ||
    String(activeUser.email || '').toLowerCase() === 'julylan.johnson@gmail.com';

  const canSeeDownline = Boolean(
    activeUser.isLeader ||
      activeUser.role === 'owner' ||
      activeUser.role === 'leader'
  );

  // Agency Team Chat visibility: ONLY users under an agency owner or agency owners/leaders
  const [cloudChatEligible, setCloudChatEligible] = useState(false);
  const [chatUnreadCount, setChatUnreadCount] = useState(0);

  useEffect(() => {
    if (!isCloud || !activeUser?.id) {
      // oxlint-disable-next-line react/set-state-in-effect -- Clear server-derived chat access when the authenticated session ends.
      setCloudChatEligible(false);
      setChatUnreadCount(0);
      return;
    }
    let active = true;
    const refreshChatAccess = () => {
      fetch('/api/chat/access', { credentials: 'include' })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (!active || !d) return;
          setCloudChatEligible(Boolean(d.eligible));
          setChatUnreadCount(Number(d.unreadCount) || 0);
        })
        .catch(() => {});
    };
    refreshChatAccess();
    const iv = setInterval(refreshChatAccess, 30_000);
    return () => {
      active = false;
      clearInterval(iv);
    };
  }, [isCloud, activeUser?.id]);

  const canSeeChat = isCloud
    ? cloudChatEligible
    : Boolean(
        activeUser.uplineId ||
          activeUser.isLeader ||
          activeUser.isAdmin ||
          activeUser.role === 'owner' ||
          activeUser.role === 'leader'
      );

  useEffect(() => { const open = () => setTab('billing'); window.addEventListener('open-billing', open); return () => window.removeEventListener('open-billing', open); }, [setTab]);

  const navItems = useMemo(() => {
    const items = BASE_NAV_ITEMS.filter((item) => {
      if (item.id === 'business') return canSeeBusiness;
      if (item.id === 'downline') return canSeeDownline;
      if (item.id === 'chat') return canSeeChat;
      return true;
    });
    const tasksIdx = items.findIndex((i) => i.id === 'tasks');
    items.push({ id: 'billing', label: 'Billing', Icon: Bot });
    const aiItem = { id: 'ai_outreach' as AppTab, label: 'AI Outreach', Icon: Bot };
    if (tasksIdx >= 0) {
      items.splice(tasksIdx + 1, 0, aiItem);
    } else {
      items.push(aiItem);
    }
    if (activeUser.isAdmin || (!isCloud && activeUser.role === 'owner')) {
      items.push({ id: 'admin', label: 'Admin', Icon: ShieldCheck });
    }
    return items;
  }, [activeUser.isAdmin, activeUser.role, isCloud, canSeeBusiness, canSeeDownline, canSeeChat]);

  // Initial loading splash
  if (authMode === 'checking') {
    return (
      <div className="min-h-dvh flex items-center justify-center relative bg-[var(--bg-base)] safe-pt safe-pb">
        <div className="ambient-canvas" aria-hidden="true" />
        <div className="relative z-10 flex items-center gap-3.5 px-6 py-4">
          <div className="w-9 h-9 rounded-[11px] overflow-hidden bg-black shrink-0 shadow-[var(--shadow-sm)]">
            <img src="/brand/iagent-mark-v3.png" alt="" className="w-full h-full object-cover opacity-90 animate-pulse" />
          </div>
          <div>
            <p className="text-[15px] font-semibold tracking-tight">iAgent</p>
            <p className="text-[12.5px] text-[var(--text-muted)]">Loading workspace…</p>
          </div>
        </div>
      </div>
    );
  }

  // Landing Page (with Create Account & Log In)
  if (authMode === 'landing') {
    return (
      <>
        <LandingView
          appearance={settings.appearance}
          onToggleAppearance={() =>
            setSettings((s) => ({
              ...s,
              appearance: cycleTheme(s.appearance, systemDark),
            }))
          }
          cloudAvailable={cloudAvailable}
          onAuthenticated={handleAuthenticated}
          onEnterDemo={handleEnterDemo}
        />
        <ToastHost
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </>
    );
  }

  const handleSaveStudyProgress = (nextStudy: NonNullable<TeamMember['studyProgress']>) => {
    setTeam((prev) =>
      prev.map((m) => (m.id === activeUser.id ? { ...m, studyProgress: nextStudy } : m))
    );
    if (isCloud) {
      api.saveStudyProgress(nextStudy).catch(() => {
        pushToast('Sync Error', 'Could not save study progress.', 'danger');
      });
    }
  };

  const handleSavePassport = async (payload: {
    npn?: string;
    licenseState?: string;
    writingNumbers?: Record<string, string>;
    carrierContacts?: CarrierContact[];
    carrierConfig?: Record<string, CarrierContractEntry>;
    avatarData?: string;
    agencyLogo?: string;
  }) => {
    setTeam((prev) =>
      prev.map((m) =>
        m.id === activeUser.id
          ? {
              ...m,
              npn: payload.npn !== undefined ? payload.npn : m.npn,
              licenseState: payload.licenseState !== undefined ? payload.licenseState : m.licenseState,
              writingNumbers: payload.writingNumbers !== undefined ? payload.writingNumbers : m.writingNumbers,
              carrierContacts:
                payload.carrierContacts !== undefined ? payload.carrierContacts : m.carrierContacts,
              carrierConfig:
                payload.carrierConfig !== undefined ? payload.carrierConfig : m.carrierConfig,
              avatarData: payload.avatarData !== undefined ? payload.avatarData : m.avatarData,
              agencyLogo: payload.agencyLogo !== undefined ? payload.agencyLogo : m.agencyLogo,
            }
          : m
      )
    );
    if (payload.npn !== undefined) {
      setSettings((s) => ({ ...s, npn: payload.npn || '' }));
    }
    if (isCloud) {
      try {
        const { user } = await api.savePassport(payload);
        setTeam((prev) => prev.map((m) => (m.id === user.id ? user : m)));
      } catch (err) {
        pushToast('Save Error', err instanceof Error ? err.message : 'Could not save passport.', 'danger');
      }
    }
  };

  // Affiliate-only accounts land directly on the Affiliates portal without CRM/agent access
  if (isCloud && activeUser.affiliateOnly && !activeUser.isAdmin) {
    return (
      <div className="min-h-screen relative">
        <div className="ambient-canvas" aria-hidden="true">
          <div className="ambient-orb ambient-orb-1" />
          <div className="ambient-orb ambient-orb-2" />
          <div className="ambient-orb ambient-orb-3" />
        </div>
        <main className="relative z-10 max-w-[1160px] mx-auto px-4 mobile-safe-top pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-8 md:py-10 flex flex-col gap-6">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <img src="/brand/iagent-mark-v3.png" alt="iAgent" className="w-9 h-9 rounded-[11px] object-cover" />
              <div>
                <p className="text-[15px] font-semibold tracking-tight leading-tight">iAgent Partner Portal</p>
                <p className="text-[12px] text-[var(--text-muted)]">{activeUser.name}</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() =>
                  handleUpdateSettings({
                    ...settings,
                    appearance: cycleTheme(settings.appearance, systemDark),
                  })
                }
                className="w-9 h-9 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center cursor-pointer"
                aria-label={`Theme: ${resolvedThemeLabel}. Switch to ${nextThemeLabel}`}
                title={`Theme: ${resolvedThemeLabel} → ${nextThemeLabel}`}
              >
                <ThemeIcon className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="glass-btn rounded-full px-3.5 h-9 text-[12.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" /> Sign out
              </button>
            </div>
          </div>
          <AffiliatesView activeUser={activeUser} isCloud={isCloud} onToast={pushToast} />
        </main>
        <ToastHost
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </div>
    );
  }

  // Mandatory Onboarding Gate: every user still gets immediate Affiliates access via the toggle
  if (isCloud && !activeUser.onboardingCompleted && !activeUser.isAdmin) {
    return (
      <div className="min-h-screen relative">
        <div className="ambient-canvas" aria-hidden="true">
          <div className="ambient-orb ambient-orb-1" />
          <div className="ambient-orb ambient-orb-2" />
          <div className="ambient-orb ambient-orb-3" />
        </div>
        <main className="relative z-10 px-4 mobile-safe-top pb-[max(1.5rem,env(safe-area-inset-bottom))] md:px-8 md:py-10 flex flex-col gap-5 max-w-[1160px] mx-auto">
          <div className="flex items-center justify-center">
            <div className="inline-flex gap-1 p-1 rounded-full bg-[var(--bg-fill)] border border-[var(--divider)]">
              <button
                type="button"
                onClick={() => setGateView('onboarding')}
                className={`rounded-full px-4 py-1.5 text-[13px] font-medium cursor-pointer transition-all ${
                  gateView === 'onboarding'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Agent Onboarding
              </button>
              <button
                type="button"
                onClick={() => setGateView('affiliates')}
                className={`rounded-full px-4 py-1.5 text-[13px] font-medium cursor-pointer transition-all ${
                  gateView === 'affiliates'
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                Affiliates
              </button>
            </div>
          </div>
          {gateView === 'affiliates' ? (
            <AffiliatesView activeUser={activeUser} isCloud={isCloud} onToast={pushToast} />
          ) : (
            <OnboardingView
              user={activeUser}
              isGated={true}
              onSaveProgress={handleSaveOnboarding}
              onSaveStudyProgress={handleSaveStudyProgress}
              onLogout={handleLogout}
              onToast={pushToast}
            />
          )}
        </main>
        <ToastHost
          toasts={toasts}
          onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
        />
      </div>
    );
  }

  return (
    <div className="min-h-dvh relative">
      {/* Ambient Liquid Glass Mesh Background */}
      <div className="ambient-canvas" aria-hidden="true">
        <div className="ambient-orb ambient-orb-1" />
        <div className="ambient-orb ambient-orb-2" />
        <div className="ambient-orb ambient-orb-3" />
      </div>

      <div className="relative z-10 flex min-h-dvh">
        {/* Desktop Quiet Glass Sidebar */}
        <aside className="hidden md:flex flex-col w-[248px] shrink-0 p-3.5 sticky top-0 h-screen">
          <div className="glass-surface rounded-[20px] p-3.5 flex flex-col h-full justify-between overflow-hidden">
            <div className="flex flex-col gap-5 min-h-0 flex-1 overflow-y-auto pr-0.5">
              {/* Brand */}
              <div className="flex items-center gap-2.5 px-2 pt-1.5 pb-1 shrink-0">
                <div className="w-9 h-9 rounded-[11px] overflow-hidden bg-black border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0">
                  {activeUser.agencyLogo ? (
                    <img src={activeUser.agencyLogo} alt="Agency logo" className="w-full h-full object-cover" />
                  ) : (
                    <img src="/brand/iagent-mark-v3.png" alt="iAgent" className="w-full h-full object-cover" />
                  )}
                </div>
                <div className="min-w-0">
                  <p className="text-[15px] font-semibold tracking-tight leading-tight truncate text-[var(--text-primary)]">
                    {settings.agencyName || 'iAgent'}
                  </p>
                  <p className="text-[12px] text-[var(--text-muted)] leading-tight truncate">
                    {isCloud ? 'Cloud synced' : 'Demo mode'}
                  </p>
                </div>
              </div>

              {/* Nav Items organized into quiet sections */}
              <nav className="flex flex-col gap-3.5 pb-2" aria-label="Main navigation">
                {[
                  { heading: 'Core', ids: ['home', 'inbox', 'chat', 'walkthrough', 'crm', 'calendar', 'tasks', 'affiliates'] },
                  { heading: 'Automation', ids: ['ai_chat', 'ai_outreach', 'campaigns', 'social'] },
                  { heading: 'Agency', ids: ['business', 'downline', 'leaderboard', 'rankings', 'payments'] },
                  { heading: 'Tools', ids: ['carriers', 'lookup', 'demographics', 'onboarding', 'education', 'workspace', 'billing', 'admin'] },
                ].map((group) => {
                  const groupItems = group.ids
                    .map((id) => navItems.find((item) => item.id === id))
                    .filter((item): item is (typeof navItems)[number] => Boolean(item));
                  if (groupItems.length === 0) return null;
                  return (
                    <div key={group.heading} className="flex flex-col gap-0.5">
                      <div className="px-2.5 pb-1.5 text-[12px] font-medium text-[var(--text-muted)]">
                        {group.heading}
                      </div>
                      {groupItems.map(({ id, label, Icon }) => {
                        const active = tab === id;
                        const isLockedPro =
                          !canSeeAiOutreach && id === 'social';
                        return (
                          <button
                            key={id}
                            type="button"
                            onClick={() => {
                              if (isLockedPro) {
                                pushToast(
                                  `${label} is a Pro feature`,
                                  'Subscription required to unlock this module.',
                                  'warning'
                                );
                                return;
                              }
                              if (id === 'onboarding') setOpenExamOnOnboarding(false);
                              setTab(id);
                            }}
                            className={`w-full rounded-[10px] px-2.5 py-1.5 flex items-center justify-between text-[13.5px] transition-colors cursor-pointer ${
                              active
                                ? 'bg-[var(--accent-soft)] text-[var(--accent)] font-semibold'
                                : isLockedPro
                                ? 'opacity-45 text-[var(--text-muted)] font-medium hover:opacity-70'
                                : 'text-[var(--text-secondary)] font-medium hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)]'
                            }`}
                          >
                            <span className="flex items-center gap-2.5 min-w-0">
                              <Icon className="w-[17px] h-[17px] shrink-0" strokeWidth={active ? 2 : 1.75} />
                              <span className="truncate">{label}</span>
                            </span>
                            {isLockedPro ? (
                              <span className="rounded-full bg-[var(--pill-bg)] px-2 py-0.5 text-[12px] font-medium text-[var(--text-muted)] shrink-0">
                                Pro
                              </span>
                            ) : id === 'tasks' && openDueCount > 0 ? (
                              <span
                                className={`rounded-full px-1.5 min-w-[20px] text-center py-0.5 text-[12px] font-semibold tabular-nums shrink-0 ${
                                  active
                                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'bg-[var(--status-danger-bg)] text-[var(--status-danger)]'
                                }`}
                              >
                                {openDueCount}
                              </span>
                            ) : id === 'chat' && chatUnreadCount > 0 ? (
                              <span
                                className={`rounded-full px-1.5 min-w-[20px] text-center py-0.5 text-[12px] font-semibold tabular-nums shrink-0 ${
                                  active
                                    ? 'bg-[var(--accent)] text-[var(--accent-fg)]'
                                    : 'bg-[var(--accent-soft)] text-[var(--accent)]'
                                }`}
                              >
                                {chatUnreadCount > 99 ? '99+' : chatUnreadCount}
                              </span>
                            ) : null}
                          </button>
                        );
                      })}
                    </div>
                  );
                })}
              </nav>
            </div>

            {/* Bottom Controls */}
            <div className="flex flex-col gap-2.5 pt-3 border-t border-[var(--divider)] shrink-0">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    handleUpdateSettings({
                      ...settings,
                      appearance: cycleTheme(settings.appearance, systemDark),
                    })
                  }
                  className="flex-1 rounded-[11px] py-2 px-2.5 text-[12.5px] font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] flex items-center justify-center gap-1.5 cursor-pointer transition-colors"
                  title={`Theme: ${resolvedThemeLabel} (click for ${nextThemeLabel})`}
                  aria-label={`Theme: ${resolvedThemeLabel}. Switch to ${nextThemeLabel}`}
                >
                  <ThemeIcon className="w-3.5 h-3.5" /> {resolvedThemeLabel}
                </button>
                <button
                  type="button"
                  onClick={() => setShowSettings(true)}
                  className="rounded-[11px] p-2 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
                  aria-label="Open settings"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
              {isCloud ? (
                <div className="flex items-center justify-between gap-2 px-2 py-1 text-[12px] text-[var(--text-muted)]">
                  <div className="min-w-0 flex items-center gap-1.5">
                    <span className="truncate font-medium text-[var(--text-secondary)]">{activeUser.name}</span>
                    {canSeeBusiness ? (
                      <span className="text-[12px] font-medium px-1.5 py-0.5 rounded-full bg-[var(--pill-bg)] text-[var(--text-muted)] shrink-0">
                        Leader
                      </span>
                    ) : null}
                  </div>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="hover:text-[var(--status-danger)] cursor-pointer shrink-0 p-1 rounded-lg transition-colors"
                    title="Log out"
                    aria-label="Log out"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                  </button>
                </div>
              ) : (
                <div className="flex flex-col gap-1.5">
                  <select
                    className="glass-input !py-1.5 !px-2.5 !text-[12.5px] font-medium"
                    value={activeUser.id}
                    onChange={(e) => {
                      const nextUser = team.find((m) => m.id === e.target.value);
                      setSettings((s) => ({
                        ...s,
                        activeUserId: e.target.value,
                        agentName: nextUser?.name || s.agentName,
                      }));
                    }}
                    aria-label="Active demo account"
                  >
                    {team.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.name} ({m.role})
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    onClick={handleLogout}
                    className="text-[12px] font-medium text-[var(--text-muted)] hover:text-[var(--text-primary)] text-center py-0.5 cursor-pointer transition-colors"
                  >
                    Exit demo
                  </button>
                </div>
              )}
            </div>
          </div>
        </aside>

        {/* Main Content Area — generous breathing room on mobile & desktop */}
        <main
          className={`flex-1 min-w-0 max-w-[1280px] mx-auto w-full ${
            tab === 'chat' && chatThreadActive
              ? 'px-0 pt-0 pb-0 md:px-8 md:py-7 lg:px-10 lg:py-8'
              : 'pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-0 pb-[calc(7rem+env(safe-area-inset-bottom))] md:px-8 md:py-7 lg:px-10 lg:py-8'
          }`}
        >
          {/* Desktop top-right utility bar (notification bell lives top-right everywhere) */}
          <div className="hidden md:flex items-center justify-end gap-2 mb-4 sticky top-4 z-30 pointer-events-none">
            <div className="pointer-events-auto flex items-center gap-2">
              <NotificationCenter
                isCloud={isCloud}
                tasks={tasks}
                clients={clients}
                browserAlertsEnabled={settings.browserAlertsEnabled}
                onEnableAlerts={handleRequestBrowserAlerts}
                onToggleTask={handleToggleTask}
                onSnoozeTask={handleSnoozeTask}
                onOpenClient={handleOpenClient}
                onNavigate={setTab}
                onDeepLink={handleNotificationDeepLink}
                onOpenPreferences={() => {
                  setSettingsInitialSection('notifications');
                  setShowSettings(true);
                }}
                onToast={pushToast}
              />
            </div>
          </div>

          {/* Mobile top header (collapses inside an active mobile chat thread for full-screen focus) */}
          <header
            className={`${
              tab === 'chat' && chatThreadActive ? 'hidden' : 'flex'
            } md:hidden mobile-app-header items-center justify-between mb-5 gap-2`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-9 h-9 rounded-[11px] overflow-hidden bg-black border border-black/10 dark:border-white/10 flex items-center justify-center shrink-0">
                {activeUser.agencyLogo ? (
                  <img src={activeUser.agencyLogo} alt="Agency logo" className="w-full h-full object-cover" />
                ) : (
                  <img src="/brand/iagent-mark-v3.png" alt="iAgent" className="w-full h-full object-cover" />
                )}
              </div>
              <div className="min-w-0">
                <p className="text-[15px] font-semibold tracking-tight leading-tight truncate">
                  {settings.agencyName || 'iAgent'}
                </p>
                <p className="text-[12px] text-[var(--text-muted)] leading-tight truncate">
                  {isCloud ? activeUser.name : 'Demo mode'}
                </p>
              </div>
            </div>
            <div className="flex items-center gap-1.5 shrink-0">
              <NotificationCenter
                compact
                isCloud={isCloud}
                tasks={tasks}
                clients={clients}
                browserAlertsEnabled={settings.browserAlertsEnabled}
                onEnableAlerts={handleRequestBrowserAlerts}
                onToggleTask={handleToggleTask}
                onSnoozeTask={handleSnoozeTask}
                onOpenClient={handleOpenClient}
                onNavigate={setTab}
                onDeepLink={handleNotificationDeepLink}
                onOpenPreferences={() => {
                  setSettingsInitialSection('notifications');
                  setShowSettings(true);
                }}
                onToast={pushToast}
              />
              <button
                type="button"
                onClick={() =>
                  handleUpdateSettings({
                    ...settings,
                    appearance: cycleTheme(settings.appearance, systemDark),
                  })
                }
                className="w-11 h-11 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer transition-colors"
                aria-label={`Theme: ${resolvedThemeLabel}. Switch to ${nextThemeLabel}`}
                title={`Theme: ${resolvedThemeLabel} → ${nextThemeLabel}`}
              >
                <ThemeIcon className="w-[18px] h-[18px]" />
              </button>
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="w-11 h-11 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer transition-colors"
                aria-label="Open settings"
              >
                <Settings className="w-[18px] h-[18px]" />
              </button>
            </div>
          </header>

          {tab === 'social' ? <SocialMediaView key={activeUser.id} user={activeUser} settings={settings} clients={clients} onOpenClient={handleOpenClient} /> : null}
          {tab === 'workspace' ? <WorkspaceView clients={clients} tasks={tasks} user={activeUser} team={team} cloud={isCloud} onUpdate={upsertClient} onTask={upsertTask} onOpen={handleOpenClient} onToggle={handleToggleTask} /> : null}
          {tab === 'home' ? (
            <HomeView
              settings={settings}
              activeUser={activeUser}
              clients={clients}
              tasks={tasks}
              onNavigate={setTab}
              onLaunchArchetype={handleLaunchArchetype}
              onLaunchProfile={handleLaunchProfile}
              onOpenClient={handleOpenClient}
              onToggleTask={handleToggleTask}
              onSavePassport={handleSavePassport}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'walkthrough' ? (
            <WalkthroughView
              state={walkthrough}
              result={result}
              clients={clients}
              onChange={setWalkthrough}
              onReset={() => {
                setWalkthrough(createInitialWalkthrough(settings.defaultMode));
                pushToast('Contract Builder Reset', undefined, 'info');
              }}
              onSaveToCrm={handleSaveWalkthroughToCrm}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'crm' ? (
            <CrmView
              clients={clients}
              tasks={tasks}
              agentName={activeUser.name}
              columnsState={kanbanColumnsState}
              selectedClientId={selectedClientId}
              onSelectClient={setSelectedClientId}
              onAddClient={(c) => upsertClient({ ...c, ownerId: c.ownerId || activeUser.id })}
              onUpdateClient={upsertClient}
              onDeleteClient={removeClient}
              onAddTask={upsertTask}
              onToggleTask={handleToggleTask}
              onSaveColumns={handleSaveKanbanColumns}
              onResetColumns={handleResetKanbanColumns}
              onOpenWalkthroughForClient={handleOpenWalkthroughForClient}
              onToast={pushToast}
              freeCrmLimit={freeCrmLimit}
              onUpgrade={() => setTab('billing')}
            />
          ) : null}

          {tab === 'carriers' ? (
            <CarriersView
              activeUser={activeUser}
              onSaveCarriers={handleSavePassport}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'payments' ? (
            <PaymentsView
              activeUser={activeUser}
              clients={clients}
              overrideEst={businessMetrics.overrideEst}
              onOpenRankings={() => setTab('rankings')}
            />
          ) : null}

          {tab === 'affiliates' ? (
            <AffiliatesView
              activeUser={activeUser}
              isCloud={isCloud}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'leaderboard' ? (
            <LeaderboardView activeUser={activeUser} />
          ) : null}

          {tab === 'rankings' ? (
            <RankingsView
              activeUser={activeUser}
              issuedPaidAP={computeUserProduction(activeUser.id, clients).issuedPaidAP}
            />
          ) : null}

          {tab === 'demographics' ? (
            <DemographicsView
              onLaunchProfile={handleLaunchProfile}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'downline' && canSeeDownline ? (
            <DownlineView
              activeUser={activeUser}
              team={team}
              clients={clients}
              tasks={tasks}
              isCloud={isCloud}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'business' && canSeeBusiness ? (
            <BusinessView
              clients={clients}
              team={team}
              activeUser={activeUser}
              isCloud={isCloud}
              onSaveAgencyBranding={async (patch) => {
                if (isCloud) {
                  try {
                    const res = await api.updateAgencyBranding(patch);
                    const updated = res.user;
                    setTeam((prev) =>
                      prev.map((m) =>
                        m.id === updated.id
                          ? {
                              ...m,
                              agencyName: updated.agencyName,
                              agencyLogo: updated.agencyLogo,
                              brandingLocked: updated.brandingLocked,
                              brandingLockedByUpline: updated.brandingLockedByUpline,
                              brandingLockedByName: updated.brandingLockedByName,
                            }
                          : m
                      )
                    );
                    if (patch.agencyName !== undefined) {
                      setSettings((s) => ({ ...s, agencyName: updated.agencyName }));
                    }
                    pushToast(
                      patch.brandingLocked !== undefined
                        ? updated.brandingLocked
                          ? 'Branding Locked for Downline'
                          : 'Branding Lock Disabled'
                        : patch.agencyLogo !== undefined
                        ? patch.agencyLogo
                          ? 'Agency Logo Updated'
                          : 'Agency Logo Removed'
                        : 'Agency Name Updated',
                      undefined,
                      'success'
                    );
                  } catch (err) {
                    pushToast(
                      'Branding Update Blocked',
                      err instanceof Error ? err.message : 'Could not update agency branding.',
                      'danger'
                    );
                  }
                  return;
                }
                setTeam((prev) =>
                  prev.map((m) =>
                    m.id === activeUser.id
                      ? {
                          ...m,
                          agencyName: patch.agencyName ?? m.agencyName,
                          agencyLogo: patch.agencyLogo ?? m.agencyLogo,
                          brandingLocked: patch.brandingLocked ?? m.brandingLocked,
                        }
                      : m
                  )
                );
                if (patch.agencyName !== undefined) {
                  setSettings((s) => ({ ...s, agencyName: patch.agencyName || s.agencyName }));
                }
                pushToast('Agency Branding Updated', undefined, 'success');
              }}
              onSwitchUser={(userId) => {
                if (isCloud) {
                  pushToast(
                    'Cloud Account View',
                    'In cloud mode, agents sign in with their own password. Share your invite code so they join your downline!',
                    'info'
                  );
                  return;
                }
                const next = team.find((m) => m.id === userId);
                setSettings((s) => ({
                  ...s,
                  activeUserId: userId,
                  agentName: next?.name || s.agentName,
                }));
              }}
              onAddMember={(m) => {
                if (isCloud) {
                  handleCopyInvite();
                  return;
                }
                setTeam((prev) => [...prev, m]);
              }}
              onUpdateMember={(updated) => {
                setTeam((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
                if (isCloud) {
                  api.updateTeamMember(updated.id, updated.compLevel).catch(() => {
                    pushToast('Sync Error', 'Could not update comp level.', 'danger');
                  });
                }
              }}
              onDeleteMember={(memberId) => {
                if (isCloud) {
                  pushToast('Cloud Mode', 'Team removal requires admin action.', 'info');
                  return;
                }
                setClients((prev) =>
                  prev.map((c) => (c.ownerId === memberId ? { ...c, ownerId: 'user-owner' } : c))
                );
                setTeam((prev) => prev.filter((m) => m.id !== memberId));
                if (settings.activeUserId === memberId) {
                  setSettings((s) => ({ ...s, activeUserId: 'user-owner' }));
                }
                pushToast('Team Member Removed', 'Their clients moved to the owner account.', 'info');
              }}
              onOpenClient={handleOpenClient}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'onboarding' ? (
            <OnboardingView
              key={openExamOnOnboarding ? 'onb-exam' : 'onb-list'}
              user={activeUser}
              isGated={false}
              initialOpenExam={openExamOnOnboarding}
              onSaveProgress={handleSaveOnboarding}
              onSaveStudyProgress={handleSaveStudyProgress}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'education' ? (
            <EducationView
              onOpenExamPrep={() => {
                setOpenExamOnOnboarding(true);
                setTab('onboarding');
              }}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'billing' && (
            <div className="flex flex-col gap-6 animate-in">
              <h1 className="type-large-title">Billing</h1>
              <AiOutreachView
                key="billing"
                billingOnly
                clients={clients}
                ownerName={activeUser.name}
                onOpenAffiliates={() => setTab('affiliates')}
              />
            </div>
          )}
          {tab === 'ai_outreach' && !canSeeAiOutreach && <div className="p-8 space-y-4"><h1 className="text-2xl font-bold">AI Outreach starts with Growth</h1><p>Unlock AI calling, email outreach and automated follow-up with Growth at $99/month.</p><button onClick={() => setTab('billing')}>Explore Growth in Billing →</button></div>}
          {tab === 'ai_outreach' && canSeeAiOutreach ? (
            <AiOutreachView
              clients={clients}
              ownerName={activeUser.name}
              onOpenAffiliates={() => setTab('affiliates')}
              onAddCalendarCallback={({ clientId, clientName, clientPhone, notes }) => {
                const tomorrow = new Date(Date.now() + 86400000).toISOString().slice(0, 10);
                upsertTask({
                  id: uid('task'),
                  clientId: clientId || undefined,
                  title: `AI Callback: ${clientName}`,
                  dueDate: `${tomorrow}T10:00:00`,
                  completed: false,
                  priority: 'high',
                  category: 'call',
                  notes: `${clientPhone ? `Phone: ${clientPhone} · ` : ''}${notes}`,
                  createdAt: new Date().toISOString(),
                });
                pushToast(`Scheduled AI Callback for ${clientName} on ${tomorrow}`);
              }}
              onSyncCallToCrm={({ clientId, clientName, clientPhone, summary, sentiment, durationSec, nextAction, transcript }) => {
                const digits = String(clientPhone || '').replace(/\D/g, '').slice(-10);
                const match = clients.find(
                  (c) =>
                    (clientId && c.id === clientId) ||
                    (digits && String(c.phone || '').replace(/\D/g, '').slice(-10) === digits) ||
                    c.name.toLowerCase() === clientName.toLowerCase()
                );
                const aiCallRecord = {
                  id: uid('aicall'),
                  summary,
                  sentiment,
                  durationSec,
                  nextAction,
                  transcript: Array.isArray(transcript) ? transcript : [],
                  createdAt: new Date().toISOString(),
                };

                if (!match) {
                  const newClient: CrmClient = {
                    id: uid('client'),
                    ownerId: activeUser.id,
                    name: clientName || 'AI Call Lead',
                    phone: clientPhone || '',
                    email: '',
                    city: '',
                    state: '',
                    address: '',
                    dob: '',
                    age: 0,
                    gender: 'female',
                    tobacco: 'non_smoker',
                    goal: 'final_expense',
                    stage: 'follow_up',
                    source: 'AI Call Center',
                    tags: ['ai-called'],
                    coverageAmount: 0,
                    monthlyBudget: 0,
                    conditions: [],
                    followUpAnswers: {},
                    medications: [],
                    notes: '',
                    aiCalls: [aiCallRecord],
                    activity: [
                      {
                        id: uid('act'),
                        type: 'call',
                        text: `AI Call Completed (${durationSec}s · ${sentiment}): ${summary}`,
                        timestamp: new Date().toISOString(),
                      },
                    ],
                    createdAt: new Date().toISOString(),
                    updatedAt: new Date().toISOString(),
                    contract: {
                      fullName: clientName || 'AI Call Lead',
                      age: '',
                      phone: clientPhone || '',
                      email: '',
                      tobaccoStatus: 'Non-smoker',
                    },
                  };
                  upsertClient(newClient);
                  pushToast(`Created CRM profile for ${clientName} in Follow Up with AI transcript!`);
                  return;
                }

                const nextStage =
                  match.stage === 'ai_call_center' || match.stage === 'new_lead'
                    ? 'follow_up'
                    : match.stage;
                upsertClient({
                  ...match,
                  stage: nextStage,
                  aiCalls: [aiCallRecord, ...(match.aiCalls || [])],
                  activity: [
                    {
                      id: uid('act'),
                      type: 'call',
                      text: `AI Call Completed (${durationSec}s · ${sentiment}): ${summary}`,
                      timestamp: new Date().toISOString(),
                    },
                    ...(match.activity || []),
                  ],
                  updatedAt: new Date().toISOString(),
                });
                pushToast(
                  `Synced full transcript to ${match.name}'s CRM profile${
                    nextStage === 'follow_up' && match.stage !== 'follow_up' ? ' & moved to Follow Up' : ''
                  }!`
                );
              }}
            />
          ) : null}

          {tab === 'admin' ? (
            <AdminView
              inviteCode={activeUser.inviteCode}
              isCloud={isCloud}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'lookup' ? <LookupView /> : null}

          {tab === 'campaigns' || tab === 'funnels' ? (
            <CampaignsView
              activeUser={activeUser}
              clients={clients}
              pipelineStages={kanbanColumnsState.columns}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'inbox' ? (
            <InboxView
              activeUser={activeUser}
              isCloud={isCloud}
              canAccessChat={canSeeChat}
              chatUnreadCount={chatUnreadCount}
              onOpenChat={() => setTab('chat')}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'ai_chat' ? (
            <AiChatView
              activeUser={activeUser}
              isCloud={isCloud}
              onToast={pushToast}
            />
          ) : null}

          {/* Subtle Web Push / iOS Home Screen install prompt (user-gesture only, cooldown on dismiss) */}
          {isCloud && !(tab === 'chat' && chatThreadActive) && activeUser.onboardingCompleted !== false ? (
            <PushPermissionPrompt isCloud={isCloud} variant="banner" onToast={pushToast} />
          ) : null}

          {tab === 'chat' ? (
            canSeeChat ? (
              <ChatView
                activeUser={activeUser}
                team={team}
                isCloud={isCloud}
                initialChannelId={chatTargetChannelId}
                onInitialChannelHandled={() => setChatTargetChannelId(null)}
                onUnreadChange={setChatUnreadCount}
                onThreadOpenChange={setChatThreadActive}
                onToast={pushToast}
              />
            ) : (
              <div className="glass-surface rounded-[24px] p-8 max-w-xl mx-auto mt-8 text-center space-y-2">
                <h2 className="text-[19px] font-semibold text-[var(--text-primary)]">
                  Agency Team Chat
                </h2>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                  Team chat is only available for agency owners and agents under an agency owner.
                  Join an agency with an invite code or invite your first agent to unlock private
                  channels and direct messaging.
                </p>
              </div>
            )
          ) : null}

          {tab === 'calendar' ? (
            <CalendarView
              agentId={activeUser.id}
              tasks={tasks}
              clients={clients}
              isCloud={isCloud}
              onAddTask={upsertTask}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'tasks' ? (
            <TasksView
              tasks={tasks}
              clients={clients}
              onAddTask={upsertTask}
              onToggleTask={handleToggleTask}
              onSnoozeTask={handleSnoozeTask}
              onDeleteTask={removeTask}
              onOpenClient={handleOpenClient}
              onToast={pushToast}
            />
          ) : null}
        </main>
      </div>

      {/* Mobile Minimizing Floating Dock + Frosted App Drawer */}
      <MobileNavDrawer
        navItems={navItems}
        activeTab={tab}
        openDueCount={openDueCount}
        appearance={settings.appearance}
        activeUser={activeUser}
        hasProAccess={canSeeAiOutreach}
        chatUnreadCount={chatUnreadCount}
        onNavigate={(id) => {
          if (id === 'onboarding') setOpenExamOnOnboarding(false);
          setTab(id);
        }}
        onToggleAppearance={() =>
          handleUpdateSettings({
            ...settings,
            appearance: cycleTheme(settings.appearance, systemDark),
          })
        }
        onOpenSettings={() => setShowSettings(true)}
        hidden={tab === 'chat' && chatThreadActive}
      />

      {/* Settings Modal */}
      {showSettings ? (
        <SettingsModal
          settings={settings}
          isCloud={isCloud}
          isLeader={canSeeBusiness}
          avatarData={activeUser.avatarData}
          inviteCode={activeUser.inviteCode}
          onSaveAvatar={async (avatarData) => {
            await handleSavePassport({ avatarData });
            pushToast(avatarData ? 'Profile Photo Updated' : 'Photo Removed', undefined, 'success');
          }}
          onChange={handleUpdateSettings}
          initialSection={settingsInitialSection}
          onToast={pushToast}
          onClose={() => {
            setShowSettings(false);
            setSettingsInitialSection('general');
          }}
          onExportJson={() => {
            exportJsonBackup(clients, tasks, settings, team);
            pushToast('Backup Exported', 'JSON snapshot downloaded.', 'success');
          }}
          onResetDemo={() => {
            setClients(DEMO_CLIENTS);
            setTasks(DEMO_TASKS);
            setTeam(DEMO_TEAM);
            setSettings((s) => ({ ...s, activeUserId: 'user-owner', agentName: DEMO_TEAM[0].name }));
            setShowSettings(false);
            pushToast('Demo Data Restored', '8 sample clients, 4 team members & tasks loaded.', 'success');
          }}
          onClearAll={() => {
            if (window.confirm('Clear all clients and tasks? Consider exporting JSON first.')) {
              setClients([]);
              setTasks([]);
              setSelectedClientId(null);
              setShowSettings(false);
              pushToast('Data Cleared', 'Workspace is now empty.', 'warning');
            }
          }}
          onRequestBrowserAlerts={handleRequestBrowserAlerts}
          onCopyInvite={handleCopyInvite}
          onSaveInviteCode={handleSaveInviteCode}
          onLogout={handleLogout}
        />
      ) : null}

      <AssistantSheet
        key={activeUser.id}
        context={{
          settings,
          clients,
          tasks,
          team,
          activeUser,
          downlineIds: businessMetrics.scopeIds,
        }}
        hasCoachAccess={hasCoachAccess}
        isCloud={isCloud}
        hideLauncher={tab === 'ai_chat'}
        pipelineColumns={kanbanColumnsState.columns}
        onClientUpsert={(client) => {
          setClients((prev) => {
            const exists = prev.some((c) => c.id === client.id);
            return exists ? prev.map((c) => (c.id === client.id ? client : c)) : [client, ...prev];
          });
        }}
        onClientRemove={(clientId) => {
          setClients((prev) => prev.filter((c) => c.id !== clientId));
          setSelectedClientId((cur) => (cur === clientId ? null : cur));
        }}
        onNavigate={setTab}
        onOpenClient={handleOpenClient}
        onOpenSettings={() => setShowSettings(true)}
        onToast={pushToast}
      />

      <AffiliateOptInPopup
        activeUser={activeUser}
        isCloud={isCloud}
        currentTab={tab}
        onGoToAffiliates={() => setTab('affiliates')}
      />

      <ToastHost
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
