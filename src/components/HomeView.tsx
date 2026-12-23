import {
  ArrowRight,
  Bell,
  CalendarClock,
  CheckCircle2,
  ClipboardList,
  Compass,
  Plus,
  Sparkles,
  TrendingUp,
  Users,
  Zap,
} from 'lucide-react';
import { CLIENT_ARCHETYPES, QUICK_RULES } from '../data/carriers';
import type { AgentSettings, AppTab, CarrierContact, CrmClient, CrmTask, TeamMember } from '../types';
import { formatCurrency, todayISO } from '../utils/storage';
import { AgentPassportCard } from './AgentPassportCard';
import { CarrierContactsWidget } from './CarrierContactsWidget';
import { CarrierChip, GlassCard } from './GlassUI';

export function HomeView({
  settings,
  activeUser,
  clients,
  tasks,
  onNavigate,
  onLaunchArchetype,
  onOpenClient,
  onToggleTask,
  onSavePassport,
  onToast,
}: {
  settings: AgentSettings;
  activeUser: TeamMember;
  clients: CrmClient[];
  tasks: CrmTask[];
  onNavigate: (tab: AppTab) => void;
  onLaunchArchetype: (preset: (typeof CLIENT_ARCHETYPES)[number]) => void;
  onOpenClient: (clientId: string) => void;
  onToggleTask: (taskId: string) => void;
  onSavePassport: (payload: {
    npn?: string;
    licenseState?: string;
    writingNumbers?: Record<string, string>;
    carrierContacts?: CarrierContact[];
    avatarData?: string;
  }) => Promise<void> | void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const today = todayISO();
  const activeLeads = clients.filter((c) => c.stage !== 'issued').length;
  const submittedOrPending = clients.filter(
    (c) => c.stage === 'app_submitted' || c.stage === 'pending_uw'
  ).length;
  const totalAP = clients.reduce((sum, c) => {
    const mo = c.policy?.monthlyPremium || 0;
    return sum + mo * 12;
  }, 0);
  const openTasksToday = tasks.filter((t) => !t.completed && t.dueDate <= today);
  const overdueCount = tasks.filter((t) => !t.completed && t.dueDate < today).length;

  const clientById = new Map(clients.map((c) => [c.id, c]));
  const firstName = settings.agentName.split(' ')[0] || 'Agent';

  const greeting = 'Welcome back';

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Hero Launch Card */}
      <GlassCard variant="strong" className="p-6 md:p-7 relative overflow-hidden">
        <div
          className="hero-glow absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none opacity-35 blur-3xl"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 glass-subtle text-[11px] font-semibold text-[var(--accent)]">
              <Sparkles className="w-3.5 h-3.5" />
              {settings.agencyName}
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
              {greeting}, {firstName}
            </h1>
            <p className="text-[14px] md:text-[15px] text-[var(--text-secondary)] leading-relaxed">
              Launch the live call walkthrough to match clients against all 5 carriers, check knockout
              medications in seconds, and drop a contract-ready packet straight into your CRM.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-2">
              <button
                type="button"
                onClick={() => onNavigate('walkthrough')}
                className="primary-glass-btn rounded-full px-5 py-2.5 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Compass className="w-4 h-4" />
                Start Call Walkthrough
                <ArrowRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onNavigate('lookup')}
                className="glass-btn rounded-full px-4 py-2.5 text-[13.5px] font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                <Zap className="w-4 h-4 text-amber-500" />
                Rx &amp; Knockout Lookup
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3 shrink-0 lg:w-[300px]">
            <div className="glass-subtle rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <Users className="w-3.5 h-3.5" /> Active Leads
              </p>
              <p className="text-2xl font-bold mt-1">{activeLeads}</p>
            </div>
            <div className="glass-subtle rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <ClipboardList className="w-3.5 h-3.5" /> Pending Apps
              </p>
              <p className="text-2xl font-bold mt-1">{submittedOrPending}</p>
            </div>
            <div className="glass-subtle rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <Bell className="w-3.5 h-3.5" /> Due Today
              </p>
              <p className="text-2xl font-bold mt-1 flex items-baseline gap-1.5">
                {openTasksToday.length}
                {overdueCount > 0 ? (
                  <span className="text-[11px] font-semibold text-rose-500">{overdueCount} late</span>
                ) : null}
              </p>
            </div>
            <div className="glass-subtle rounded-2xl p-3.5">
              <p className="text-[11px] font-semibold text-[var(--text-muted)] flex items-center gap-1">
                <TrendingUp className="w-3.5 h-3.5" /> Tracked AP
              </p>
              <p className="text-xl font-bold mt-1.5 truncate">{formatCurrency(totalAP)}</p>
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Agent Passport & Carrier Customer Service Widget */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <div className="xl:col-span-7">
          <AgentPassportCard
            user={activeUser}
            agencyName={settings.agencyName}
            onSavePassport={onSavePassport}
            onToast={onToast}
          />
        </div>
        <div className="xl:col-span-5">
          <CarrierContactsWidget
            contacts={activeUser.carrierContacts || []}
            onSaveContacts={(carrierContacts) => onSavePassport({ carrierContacts })}
            onToast={onToast}
          />
        </div>
      </div>

      {/* Quick Case Presets ("Pick the Client" p10) */}
      <div className="space-y-3">
        <div className="flex items-center justify-between px-1">
          <h2 className="text-[15px] font-bold">Quick Start — Pick the Client</h2>
          <span className="text-[12px] text-[var(--text-muted)]">Pre-fills the walkthrough</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {CLIENT_ARCHETYPES.map((arch) => (
            <GlassCard
              key={arch.title}
              onClick={() => onLaunchArchetype(arch)}
              className="p-4 flex flex-col gap-1.5 hover:scale-[1.01] transition-transform"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[13.5px] font-bold">{arch.title}</span>
                <span className="text-[10px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] shrink-0">
                  {arch.badge}
                </span>
              </div>
              <p className="text-[12px] text-[var(--text-secondary)] leading-snug">{arch.lead}</p>
            </GlassCard>
          ))}
        </div>
      </div>

      {/* Main Split: Tasks & Pipeline */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <GlassCard className="p-5 lg:col-span-6 flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[var(--accent)]" />
              Today’s Reminders &amp; Calls
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('tasks')}
              className="text-[12px] font-semibold text-[var(--accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
            >
              <Plus className="w-3.5 h-3.5" /> Manage
            </button>
          </div>
          {openTasksToday.length === 0 ? (
            <div className="glass-subtle rounded-2xl p-6 text-center text-[13px] text-[var(--text-secondary)]">
              You’re all caught up for today!
            </div>
          ) : (
            <div className="flex flex-col gap-2">
              {openTasksToday.slice(0, 5).map((task) => {
                const client = task.clientId ? clientById.get(task.clientId) : undefined;
                const isOverdue = task.dueDate < today;
                return (
                  <div
                    key={task.id}
                    className="glass-subtle rounded-2xl p-3 flex items-start gap-3"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      className="mt-0.5 w-5 h-5 rounded-full border-2 border-[var(--text-muted)]/50 hover:border-emerald-500 flex items-center justify-center shrink-0 cursor-pointer transition-colors"
                      aria-label={`Complete ${task.title}`}
                    >
                      {task.completed ? <CheckCircle2 className="w-4 h-4 text-emerald-500" /> : null}
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] font-semibold leading-snug">{task.title}</p>
                      <div className="flex flex-wrap items-center gap-2 mt-1">
                        <span
                          className={`text-[11px] font-semibold ${
                            isOverdue ? 'text-rose-500' : 'text-[var(--text-muted)]'
                          }`}
                        >
                          {isOverdue ? `Overdue (${task.dueDate})` : task.dueTime || 'Today'}
                        </span>
                        {client ? (
                          <button
                            type="button"
                            onClick={() => onOpenClient(client.id)}
                            className="text-[11px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                          >
                            {client.name}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold uppercase px-2 py-0.5 rounded-full ${
                        task.priority === 'high'
                          ? 'pill-decline'
                          : task.priority === 'medium'
                          ? 'pill-depends'
                          : 'pill-neutral'
                      }`}
                    >
                      {task.priority}
                    </span>
                  </div>
                );
              })}
            </div>
          )}
        </GlassCard>

        <GlassCard className="p-5 lg:col-span-6 flex flex-col gap-3.5">
          <div className="flex items-center justify-between">
            <h2 className="text-[15px] font-bold flex items-center gap-2">
              <Users className="w-4 h-4 text-[var(--accent)]" />
              Recent Clients
            </h2>
            <button
              type="button"
              onClick={() => onNavigate('crm')}
              className="text-[12px] font-semibold text-[var(--accent)] hover:underline cursor-pointer inline-flex items-center gap-1"
            >
              Open CRM <ArrowRight className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="flex flex-col gap-2">
            {clients.slice(0, 5).map((client) => (
              <button
                key={client.id}
                type="button"
                onClick={() => onOpenClient(client.id)}
                className="glass-subtle rounded-2xl p-3 flex items-center justify-between gap-3 text-left hover:scale-[1.005] transition-transform cursor-pointer"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <p className="text-[13.5px] font-semibold truncate">{client.name}</p>
                    <span className="text-[11px] text-[var(--text-muted)] shrink-0">
                      {client.age} · {client.state}
                    </span>
                  </div>
                  <div className="mt-1 flex flex-wrap items-center gap-1.5">
                    {client.recommendedCarrierId ? (
                      <CarrierChip
                        carrierId={client.recommendedCarrierId}
                        product={client.recommendedProduct}
                      />
                    ) : null}
                  </div>
                </div>
                <span className="text-[12px] font-bold text-[var(--text-secondary)] shrink-0">
                  {formatCurrency(client.coverageAmount)}
                </span>
              </button>
            ))}
          </div>
        </GlassCard>
      </div>

      {/* Quick Rules Cheat Sheet (p30) */}
      <GlassCard className="p-5">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[15px] font-bold flex items-center gap-2">
            <Zap className="w-4 h-4 text-amber-500" />
            Quick Rules Cheat Sheet
          </h2>
          <span className="text-[11px] text-[var(--text-muted)]">From FFL Carrier Training Guide</span>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
          {QUICK_RULES.map((rule) => (
            <div key={rule.label} className="glass-subtle rounded-2xl px-3.5 py-2.5">
              <p className="text-[12px] font-bold text-[var(--text-primary)]">{rule.label}</p>
              <p className="text-[12px] text-[var(--text-secondary)] mt-0.5">{rule.answer}</p>
            </div>
          ))}
        </div>
      </GlassCard>
    </div>
  );
}
