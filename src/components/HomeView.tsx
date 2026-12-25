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
import { CLIENT_ARCHETYPES } from '../data/carriers';
import type { ClientProfilePreset } from '../data/clientProfiles';
import type { AgentSettings, AppTab, CarrierContact, CrmClient, CrmTask, TeamMember } from '../types';
import { formatCurrency, todayISO } from '../utils/storage';
import { computeUserProduction } from '../utils/productionMetrics';
import { AgentPassportCard } from './AgentPassportCard';
import { CarrierContactsWidget } from './CarrierContactsWidget';
import { ClientProfilesSection } from './ClientProfilesSection';
import { CarrierChip, GlassCard } from './GlassUI';
import { QuickPortalsStrip } from './QuickPortalsStrip';

export function HomeView({
  activeUser,
  clients,
  tasks,
  onNavigate,
  onLaunchArchetype,
  onLaunchProfile,
  onOpenClient,
  onToggleTask,
  onSavePassport,
  onToast,
}: {
  settings?: AgentSettings;
  activeUser: TeamMember;
  clients: CrmClient[];
  tasks: CrmTask[];
  onNavigate: (tab: AppTab) => void;
  onLaunchArchetype: (preset: (typeof CLIENT_ARCHETYPES)[number]) => void;
  onLaunchProfile: (preset: ClientProfilePreset) => void;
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
  const prod = computeUserProduction(activeUser.id, clients, { scopeToPersonal: true });
  const activeLeads = prod.activeLeadsCount;
  const submittedOrPending = prod.writingCount;
  const writingAP = prod.writingAP;
  const issuedPaidAP = prod.issuedPaidAP;
  const totalAP = prod.totalTrackedAP;
  const issuedCount = prod.issuedCount;
  const openTasksToday = tasks.filter((t) => !t.completed && t.dueDate <= today);
  const overdueCount = tasks.filter((t) => !t.completed && t.dueDate < today).length;

  const clientById = new Map(clients.map((c) => [c.id, c]));

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* #1 Hero Section: Agent Passport (clean transparent display numbers, Welcome back inside) */}
      <AgentPassportCard
        user={activeUser}
        writingAP={writingAP}
        issuedPaidAP={issuedPaidAP}
        writtenCount={submittedOrPending}
        issuedCount={issuedCount}
        onSavePassport={onSavePassport}
        onOpenRankings={() => onNavigate('rankings')}
        onOpenPayments={() => onNavigate('payments')}
        onOpenCarriers={() => onNavigate('carriers')}
        onToast={onToast}
      />

      {/* Command Center Quick Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <button
          type="button"
          onClick={() => onNavigate('crm')}
          className="text-left rounded-2xl border border-violet-500/20 bg-violet-500/10 p-3.5 transition hover:border-violet-400/50 cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-violet-400">
            AI Call Center
          </div>
          <div className="mt-1 text-2xl font-bold">
            {clients.filter((c) => c.stage === 'ai_call_center').length}
          </div>
          <div className="text-[11px] opacity-65">Leads queued in column</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('crm')}
          className="text-left rounded-2xl border border-sky-500/20 bg-sky-500/10 p-3.5 transition hover:border-sky-400/50 cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-sky-400">
            Follow Ups
          </div>
          <div className="mt-1 text-2xl font-bold">
            {clients.filter((c) => c.stage === 'follow_up').length}
          </div>
          <div className="text-[11px] opacity-65">Ready for licensed review</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('calendar')}
          className="text-left rounded-2xl border border-emerald-500/20 bg-emerald-500/10 p-3.5 transition hover:border-emerald-400/50 cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-emerald-400">
            Callbacks Booked
          </div>
          <div className="mt-1 text-2xl font-bold">
            {tasks.filter((t) => !t.completed && t.category === 'call').length}
          </div>
          <div className="text-[11px] opacity-65">On your Calendar</div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('tasks')}
          className="text-left rounded-2xl border border-amber-500/20 bg-amber-500/10 p-3.5 transition hover:border-amber-400/50 cursor-pointer"
        >
          <div className="text-[10.5px] font-bold uppercase tracking-wider text-amber-400">
            Overdue Tasks
          </div>
          <div className="mt-1 text-2xl font-bold">{overdueCount}</div>
          <div className="text-[11px] opacity-65">{openTasksToday.length} due today</div>
        </button>
      </div>

      {/* Clean Social-Widget Stats Strip right below the Passport */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <GlassCard onClick={() => onNavigate('crm')} className="p-4 hover:scale-[1.01] transition-transform">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-[var(--accent)]" /> Active Leads
          </p>
          <p className="text-3xl font-bold tracking-tight tabular-nums mt-1.5">{activeLeads}</p>
        </GlassCard>
        <GlassCard onClick={() => onNavigate('crm')} className="p-4 hover:scale-[1.01] transition-transform">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <ClipboardList className="w-3.5 h-3.5 text-amber-500" /> Pending Apps
          </p>
          <p className="text-3xl font-bold tracking-tight tabular-nums mt-1.5">{submittedOrPending}</p>
        </GlassCard>
        <GlassCard onClick={() => onNavigate('tasks')} className="p-4 hover:scale-[1.01] transition-transform">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <Bell className="w-3.5 h-3.5 text-rose-500" /> Due Today
          </p>
          <p className="text-3xl font-bold tracking-tight tabular-nums mt-1.5 flex items-baseline gap-1.5">
            {openTasksToday.length}
            {overdueCount > 0 ? (
              <span className="text-[11px] font-semibold text-rose-500">{overdueCount} late</span>
            ) : null}
          </p>
        </GlassCard>
        <GlassCard onClick={() => onNavigate('crm')} className="p-4 hover:scale-[1.01] transition-transform">
          <p className="text-[11px] font-semibold uppercase tracking-wider text-[var(--text-muted)] flex items-center gap-1.5">
            <TrendingUp className="w-3.5 h-3.5 text-emerald-500" /> Tracked AP
          </p>
          <p className="text-3xl font-bold tracking-tight tabular-nums mt-1.5 truncate">{formatCurrency(totalAP)}</p>
        </GlassCard>
      </div>

      {/* Quick Portals & Contract Links (Gateway/HCMS, SureLC, Integrity, Diligence + Approved Carrier E-Apps) */}
      <QuickPortalsStrip
        carrierConfig={activeUser.carrierConfig}
        onManageCarriers={() => onNavigate('carriers')}
      />

      {/* Action Launcher Bar + Carrier Customer Service Widget */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <GlassCard className="p-5 xl:col-span-7 flex flex-col justify-between gap-4">
          <div className="space-y-1.5">
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-[var(--accent)]" />
              Ready for your next call?
            </h2>
            <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
              Launch the live call walkthrough to match clients against all 5 carriers, screen
              knockout medications in seconds, and drop a contract-ready packet into your CRM.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => onNavigate('walkthrough')}
              className="primary-glass-btn rounded-full px-5 py-2.5 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              Create New Contract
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
        </GlassCard>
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

      {/* Upgraded Demographic Client Profiles & Playbook (replaces static Quick Rules Cheat Sheet) */}
      <ClientProfilesSection
        onLaunchProfile={onLaunchProfile}
        onOpenDemographics={() => onNavigate('demographics')}
        onToast={onToast}
      />
    </div>
  );
}
