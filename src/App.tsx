import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  Bell,
  BookOpen,
  Compass,
  Home,
  Moon,
  Settings,
  Shield,
  Sun,
  Users,
} from 'lucide-react';
import { AssistantSheet } from './components/AssistantSheet';
import { BusinessView } from './components/BusinessView';
import { CrmView } from './components/CrmView';
import { ToastHost } from './components/GlassUI';
import { HomeView } from './components/HomeView';
import { LookupView } from './components/LookupView';
import { SettingsModal } from './components/SettingsModal';
import { TasksView } from './components/TasksView';
import { WalkthroughView } from './components/WalkthroughView';
import { CLIENT_ARCHETYPES } from './data/carriers';
import { CONDITION_MAP } from './data/conditions';
import { DEMO_CLIENTS, DEMO_TASKS, DEMO_TEAM } from './data/seedData';
import type {
  AgentSettings,
  AppTab,
  CrmClient,
  CrmTask,
  TeamMember,
  ToastMessage,
  WalkthroughState,
} from './types';
import { computeBusinessMetrics } from './utils/assistantEngine';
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

const NAV_ITEMS: Array<{ id: AppTab; label: string; Icon: typeof Home }> = [
  { id: 'home', label: 'Home', Icon: Home },
  { id: 'walkthrough', label: 'Walkthrough', Icon: Compass },
  { id: 'crm', label: 'CRM', Icon: Users },
  { id: 'business', label: 'Business', Icon: BarChart3 },
  { id: 'lookup', label: 'Lookup', Icon: BookOpen },
  { id: 'tasks', label: 'Tasks', Icon: Bell },
];

export default function App() {
  const [settings, setSettings] = useState<AgentSettings>(() => loadSettings());
  const [clients, setClients] = useState<CrmClient[]>(() => loadClients());
  const [tasks, setTasks] = useState<CrmTask[]>(() => loadTasks());
  const [team, setTeam] = useState<TeamMember[]>(() => loadTeam());
  const [tab, setTab] = useState<AppTab>('home');
  const [selectedClientId, setSelectedClientId] = useState<string | null>(null);
  const [showSettings, setShowSettings] = useState(false);
  const [walkthrough, setWalkthrough] = useState<WalkthroughState>(() =>
    createInitialWalkthrough(loadSettings().defaultMode)
  );
  const [toasts, setToasts] = useState<ToastMessage[]>([]);

  // Apply appearance theme
  useEffect(() => {
    const root = document.documentElement;
    if (settings.appearance === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.setAttribute('content', settings.appearance === 'dark' ? '#000000' : '#eef4ff');
  }, [settings.appearance]);

  // Persist to localStorage
  useEffect(() => saveClients(clients), [clients]);
  useEffect(() => saveTasks(tasks), [tasks]);
  useEffect(() => saveTeam(team), [team]);
  useEffect(() => saveSettings(settings), [settings]);

  const activeUser = useMemo(
    () => team.find((m) => m.id === settings.activeUserId) || team[0],
    [team, settings.activeUserId]
  );

  const businessMetrics = useMemo(
    () => computeBusinessMetrics(activeUser.id, clients, team),
    [activeUser.id, clients, team]
  );

  const result = useMemo(() => evaluateWalkthrough(walkthrough), [walkthrough]);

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

  const handleToggleTask = (taskId: string) => {
    setTasks((prev) =>
      prev.map((t) => (t.id === taskId ? { ...t, completed: !t.completed } : t))
    );
  };

  const handleSnoozeTask = (taskId: string, days: number) => {
    setTasks((prev) =>
      prev.map((t) => {
        if (t.id !== taskId) return t;
        const d = new Date(`${t.dueDate}T12:00:00`);
        d.setDate(d.getDate() + days);
        return { ...t, dueDate: d.toISOString().slice(0, 10) };
      })
    );
    pushToast(`Snoozed +${days} day${days > 1 ? 's' : ''}`, undefined, 'info');
  };

  const handleSaveWalkthroughToCrm = (createTask: boolean) => {
    const now = new Date().toISOString();
    const displayName = walkthrough.clientName.trim() || `Walkthrough Prospect (${walkthrough.state})`;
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

    if (savedId && clients.some((c) => c.id === savedId)) {
      setClients((prev) =>
        prev.map((c) => {
          if (c.id !== savedId) return c;
          return {
            ...c,
            name: walkthrough.clientName.trim() || c.name,
            phone: walkthrough.clientPhone || c.phone,
            email: walkthrough.clientEmail || c.email,
            age: walkthrough.age,
            gender: walkthrough.gender,
            state: walkthrough.state,
            tobacco: walkthrough.tobacco,
            goal: walkthrough.goal,
            coverageAmount: walkthrough.coverageAmount,
            monthlyBudget: walkthrough.monthlyBudget,
            conditions: walkthrough.selectedConditions,
            followUpAnswers: walkthrough.followUpAnswers,
            medications: walkthrough.selectedMedications,
            recommendedCarrierId: result.primaryPick.carrierId,
            recommendedProduct: result.primaryPick.productTier,
            backupCarrierId: result.backupPick?.carrierId,
            pivotStep: result.pivotStep,
            notes: walkthrough.notes || c.notes,
            contract: {
              ...c.contract,
              fullName: walkthrough.clientName.trim() || c.name,
              age: String(walkthrough.age),
              phone: walkthrough.clientPhone || c.phone,
              email: walkthrough.clientEmail || c.email,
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
              ...c.activity,
            ],
            updatedAt: now,
          };
        })
      );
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
        source: 'Guided Walkthrough',
        tags: result.giTriggered ? ['GI Only'] : [walkthrough.goal.replace('_', ' ')],
        coverageAmount: walkthrough.coverageAmount,
        monthlyBudget: walkthrough.monthlyBudget,
        conditions: walkthrough.selectedConditions,
        followUpAnswers: walkthrough.followUpAnswers,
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
      setClients((prev) => [newClient, ...prev]);
      setWalkthrough((prev) => ({ ...prev, linkedClientId: newClient.id }));
      pushToast('Saved to CRM', `${displayName} → ${result.primaryPick.carrier.name}`, 'success');
    }

    if (createTask && savedId) {
      setTasks((prev) => [
        {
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
        },
        ...prev,
      ]);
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
      selectedMedications: client.medications,
      notes: client.notes,
      step: 1,
    });
    setSelectedClientId(null);
    setTab('walkthrough');
  };

  const handleOpenClient = (clientId: string) => {
    setSelectedClientId(clientId);
    setTab('crm');
  };

  const handleRequestBrowserAlerts = async () => {
    if (!('Notification' in window)) {
      pushToast('Not supported', 'This browser does not support desktop alerts.', 'warning');
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm === 'granted') {
      setSettings((s) => ({ ...s, browserAlertsEnabled: true }));
      pushToast('Alerts Enabled', 'Task notifications are active.', 'success');
    } else {
      pushToast('Permission Declined', 'You can enable alerts in browser settings later.', 'warning');
    }
  };

  return (
    <div className="min-h-screen relative">
      {/* Ambient Liquid Glass Mesh Background */}
      <div className="ambient-canvas" aria-hidden="true">
        <div className="ambient-orb ambient-orb-1" />
        <div className="ambient-orb ambient-orb-2" />
        <div className="ambient-orb ambient-orb-3" />
      </div>

      <div className="relative z-10 flex min-h-screen">
        {/* Desktop Floating Glass Sidebar */}
        <aside className="hidden md:flex flex-col w-[240px] shrink-0 p-4 sticky top-0 h-screen">
          <div className="glass-strong rounded-[28px] p-4 flex flex-col h-full justify-between">
            <div className="flex flex-col gap-5">
              {/* Brand */}
              <div className="flex items-center gap-2.5 px-1 pt-1">
                <div className="w-10 h-10 rounded-2xl primary-glass-btn flex items-center justify-center shrink-0">
                  <Shield className="w-5 h-5" />
                </div>
                <div className="min-w-0">
                  <p className="text-[16px] font-bold tracking-tight leading-none">iAgent</p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-1 truncate">
                    FFL Copilot &amp; CRM
                  </p>
                </div>
              </div>

              {/* Nav Items */}
              <nav className="flex flex-col gap-1">
                {NAV_ITEMS.map(({ id, label, Icon }) => {
                  const active = tab === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setTab(id)}
                      className={`w-full rounded-2xl px-3.5 py-2.5 flex items-center justify-between text-[13.5px] font-semibold transition-all cursor-pointer ${
                        active
                          ? 'primary-glass-btn'
                          : 'text-[var(--text-secondary)] hover:bg-white/45 dark:hover:bg-white/8 hover:text-[var(--text-primary)]'
                      }`}
                    >
                      <span className="flex items-center gap-2.5">
                        <Icon className="w-4 h-4" />
                        {label}
                      </span>
                      {id === 'tasks' && openDueCount > 0 ? (
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10.5px] font-bold ${
                            active ? 'bg-white/25 text-white' : 'bg-rose-500 text-white'
                          }`}
                        >
                          {openDueCount}
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </nav>
            </div>

            {/* Bottom Controls */}
            <div className="flex flex-col gap-2 pt-3 border-t border-[var(--divider)]">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() =>
                    setSettings((s) => ({
                      ...s,
                      appearance: s.appearance === 'light' ? 'dark' : 'light',
                    }))
                  }
                  className="glass-btn flex-1 rounded-2xl py-2 px-3 text-[12px] font-semibold flex items-center justify-center gap-1.5 cursor-pointer"
                >
                  {settings.appearance === 'light' ? (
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
                  onClick={() => setShowSettings(true)}
                  className="glass-btn rounded-2xl p-2 cursor-pointer"
                  aria-label="Open settings"
                >
                  <Settings className="w-4 h-4" />
                </button>
              </div>
              <div className="px-1 py-1 text-[11px] text-[var(--text-muted)]">
                <select
                  className="glass-input !py-1.5 !px-2.5 !text-[11.5px] font-semibold"
                  value={activeUser.id}
                  onChange={(e) => {
                    const nextUser = team.find((m) => m.id === e.target.value);
                    setSettings((s) => ({
                      ...s,
                      activeUserId: e.target.value,
                      agentName: nextUser?.name || s.agentName,
                    }));
                  }}
                  aria-label="Active account"
                >
                  {team.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </div>
        </aside>

        {/* Main Content Area */}
        <main className="flex-1 min-w-0 px-4 pt-4 pb-28 md:px-6 md:py-5 lg:px-8 max-w-[1380px] mx-auto w-full">
          {/* Mobile top header */}
          <header className="md:hidden flex items-center justify-between mb-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl primary-glass-btn flex items-center justify-center">
                <Shield className="w-4 h-4" />
              </div>
              <div>
                <p className="text-[15px] font-bold leading-none">iAgent</p>
                <p className="text-[10.5px] text-[var(--text-muted)] mt-0.5">FFL Copilot &amp; CRM</p>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() =>
                  setSettings((s) => ({
                    ...s,
                    appearance: s.appearance === 'light' ? 'dark' : 'light',
                  }))
                }
                className="glass-btn rounded-full p-2 cursor-pointer"
                aria-label="Toggle theme"
              >
                {settings.appearance === 'light' ? (
                  <Moon className="w-4 h-4" />
                ) : (
                  <Sun className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowSettings(true)}
                className="glass-btn rounded-full p-2 cursor-pointer"
                aria-label="Open settings"
              >
                <Settings className="w-4 h-4" />
              </button>
            </div>
          </header>

          {tab === 'home' ? (
            <HomeView
              settings={settings}
              clients={clients}
              tasks={tasks}
              onNavigate={setTab}
              onLaunchArchetype={handleLaunchArchetype}
              onOpenClient={handleOpenClient}
              onToggleTask={handleToggleTask}
            />
          ) : null}

          {tab === 'walkthrough' ? (
            <WalkthroughView
              state={walkthrough}
              result={result}
              onChange={setWalkthrough}
              onReset={() => {
                setWalkthrough(createInitialWalkthrough(settings.defaultMode));
                pushToast('Walkthrough Reset', undefined, 'info');
              }}
              onSaveToCrm={handleSaveWalkthroughToCrm}
            />
          ) : null}

          {tab === 'crm' ? (
            <CrmView
              clients={clients}
              tasks={tasks}
              selectedClientId={selectedClientId}
              onSelectClient={setSelectedClientId}
              onAddClient={(c) =>
                setClients((prev) => [{ ...c, ownerId: c.ownerId || activeUser.id }, ...prev])
              }
              onUpdateClient={(updated) =>
                setClients((prev) => prev.map((c) => (c.id === updated.id ? updated : c)))
              }
              onDeleteClient={(id) => {
                setClients((prev) => prev.filter((c) => c.id !== id));
                pushToast('Client Removed', undefined, 'info');
              }}
              onAddTask={(t) => setTasks((prev) => [t, ...prev])}
              onToggleTask={handleToggleTask}
              onOpenWalkthroughForClient={handleOpenWalkthroughForClient}
              onToast={pushToast}
            />
          ) : null}

          {tab === 'business' ? (
            <BusinessView
              clients={clients}
              team={team}
              activeUser={activeUser}
              onSwitchUser={(userId) => {
                const next = team.find((m) => m.id === userId);
                setSettings((s) => ({
                  ...s,
                  activeUserId: userId,
                  agentName: next?.name || s.agentName,
                }));
              }}
              onAddMember={(m) => setTeam((prev) => [...prev, m])}
              onUpdateMember={(updated) =>
                setTeam((prev) => prev.map((m) => (m.id === updated.id ? updated : m)))
              }
              onDeleteMember={(memberId) => {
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

          {tab === 'lookup' ? <LookupView /> : null}

          {tab === 'tasks' ? (
            <TasksView
              tasks={tasks}
              clients={clients}
              onAddTask={(t) => setTasks((prev) => [t, ...prev])}
              onToggleTask={handleToggleTask}
              onSnoozeTask={handleSnoozeTask}
              onDeleteTask={(id) => setTasks((prev) => prev.filter((t) => t.id !== id))}
              onOpenClient={handleOpenClient}
              onToast={pushToast}
            />
          ) : null}
        </main>
      </div>

      {/* Mobile Floating iOS Liquid Glass Tab Bar */}
      <nav
        className="md:hidden fixed bottom-3 left-3 right-3 z-50 tab-dock rounded-[28px] p-1.5 flex items-center justify-around safe-pb"
        aria-label="Primary navigation"
      >
        {NAV_ITEMS.map(({ id, label, Icon }) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`relative flex-1 rounded-[22px] py-2 flex flex-col items-center justify-center gap-0.5 transition-all cursor-pointer ${
                active ? 'bg-[var(--accent-soft)] text-[var(--accent)]' : 'text-[var(--text-secondary)]'
              }`}
            >
              <Icon className="w-[18px] h-[18px]" />
              <span className="text-[10px] font-semibold">{label}</span>
              {id === 'tasks' && openDueCount > 0 ? (
                <span className="absolute top-1.5 right-[22%] w-4 h-4 rounded-full bg-rose-500 text-white text-[9px] font-bold flex items-center justify-center">
                  {openDueCount > 9 ? '9+' : openDueCount}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>

      {/* Settings Modal */}
      {showSettings ? (
        <SettingsModal
          settings={settings}
          onChange={setSettings}
          onClose={() => setShowSettings(false)}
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
        />
      ) : null}

      <AssistantSheet
        context={{
          settings,
          clients,
          tasks,
          team,
          activeUser,
          downlineIds: businessMetrics.scopeIds,
        }}
        onNavigate={setTab}
        onOpenClient={handleOpenClient}
        onToast={pushToast}
      />

      <ToastHost
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
}
