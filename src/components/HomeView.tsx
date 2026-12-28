import { LiveCoach } from './LiveCoach';
import { useState } from 'react';
import {
  ArrowRight,
  BookOpen,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  FileClock,
  Headphones,
  Layers,
  PhoneCall,
  Plus,
  Search,
  Sparkles,
  Users,
} from 'lucide-react';
import { CLIENT_ARCHETYPES } from '../data/carriers';
import type { ClientProfilePreset } from '../data/clientProfiles';
import type { AgentSettings, AppTab, CarrierContact, CrmClient, CrmTask, TeamMember } from '../types';
import { formatCurrency, todayISO } from '../utils/storage';
import { computeUserProduction } from '../utils/productionMetrics';
import { AgentPassportCard } from './AgentPassportCard';
import { CarrierContactsWidget } from './CarrierContactsWidget';
import { ClientProfilesSection } from './ClientProfilesSection';
import { CarrierChip, EmptyState, ListGroup, PageHeader, SectionHeader } from './GlassUI';
import { QuickPortalsStrip } from './QuickPortalsStrip';

function getGreeting(): string {
  const hour = new Date().getHours();
  if (hour < 12) return 'Good morning';
  if (hour < 18) return 'Good afternoon';
  return 'Good evening';
}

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
  const [activeResource, setActiveResource] = useState<'quickstart' | 'profiles' | 'directory' | null>(null);
  const toggleResource = (key: 'quickstart' | 'profiles' | 'directory') =>
    setActiveResource((cur) => (cur === key ? null : key));

  const today = todayISO();
  const prod = computeUserProduction(activeUser.id, clients, { scopeToPersonal: true });
  const activeLeads = prod.activeLeadsCount;
  const submittedOrPending = prod.writingCount;
  const writingAP = prod.writingAP;
  const issuedPaidAP = prod.issuedPaidAP;
  const issuedCount = prod.issuedCount;
  const openTasksToday = tasks.filter((t) => !t.completed && t.dueDate <= today);
  const overdueCount = tasks.filter((t) => !t.completed && t.dueDate < today).length;
  const followUpCount = clients.filter((c) => c.stage === 'follow_up').length;
  const callbacksBooked = tasks.filter((t) => !t.completed && t.category === 'call').length;

  const clientById = new Map(clients.map((c) => [c.id, c]));
  const firstName = (activeUser.name || 'Agent').split(' ')[0];
  const [dateLabel] = useState(() =>
    new Date().toLocaleDateString('en-US', {
      weekday: 'long',
      month: 'long',
      day: 'numeric',
    })
  );
  const [greeting] = useState(() => getGreeting());

  const summaryItems = [
    {
      label: 'Active leads',
      value: activeLeads,
      sub: `${followUpCount} follow-up${followUpCount === 1 ? '' : 's'}`,
      Icon: Users,
      iconTone: 'text-emerald-500',
      onClick: () => onNavigate('crm'),
      alert: false,
    },
    {
      label: 'Pending apps',
      value: submittedOrPending,
      sub: `${issuedCount} issued`,
      Icon: FileClock,
      iconTone: 'text-sky-500',
      onClick: () => onNavigate('crm'),
      alert: false,
    },
    {
      label: 'Callbacks',
      value: callbacksBooked,
      sub: 'On calendar',
      Icon: PhoneCall,
      iconTone: 'text-violet-500',
      onClick: () => onNavigate('calendar'),
      alert: false,
    },
    {
      label: 'Due today',
      value: openTasksToday.length,
      sub: overdueCount > 0 ? `${overdueCount} overdue` : 'On track',
      Icon: CalendarCheck2,
      iconTone: overdueCount > 0 ? 'text-[var(--status-danger)]' : 'text-amber-500',
      onClick: () => onNavigate('tasks'),
      alert: overdueCount > 0,
    },
  ];

  return (
    <div className="flex flex-col gap-8 animate-in">
      {/* 1. Large-Title Header */}
      <PageHeader
        eyebrow={dateLabel}
        title={`${greeting}, ${firstName}`}
        actions={
          <>
            <button
              type="button"
              onClick={() => onNavigate('lookup')}
              className="glass-btn rounded-full px-4 h-11 sm:h-10 text-[13.5px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Search className="w-4 h-4 text-[var(--text-secondary)]" />
              Rx lookup
            </button>
            <button
              type="button"
              onClick={() => onNavigate('walkthrough')}
              className="primary-glass-btn rounded-full px-5 h-11 sm:h-10 text-[13.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              <Compass className="w-4 h-4" />
              New contract
            </button>
          </>
        }
      />

      {/* 2. Flagship Focal Summary (Production + Identity + Rank) */}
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

      <LiveCoach />

      {/* 3. Clean Icon KPI Row — transparent open-canvas style, zero frosted/opaque box fill */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 sm:gap-4" aria-label="Daily activity summary">
        {summaryItems.map((item) => {
          const Icon = item.Icon;
          return (
            <button
              key={item.label}
              type="button"
              onClick={item.onClick}
              className="group text-left bg-transparent px-4 py-4 rounded-[18px] border border-[var(--divider)] hover:border-[var(--accent)]/45 transition-colors cursor-pointer flex items-start gap-3.5"
            >
              <span
                className={`w-10 h-10 rounded-[12px] border border-[var(--divider)] bg-transparent flex items-center justify-center shrink-0 mt-0.5 transition-colors group-hover:border-[var(--accent)]/45 ${item.iconTone}`}
                aria-hidden="true"
              >
                <Icon className="w-[18px] h-[18px]" strokeWidth={1.85} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-[12px] font-medium text-[var(--text-muted)]">
                  {item.label}
                </span>
                <span className="block text-[26px] sm:text-[28px] font-bold tracking-[-0.03em] tabular-nums text-[var(--text-primary)] leading-tight mt-0.5">
                  {item.value}
                </span>
                <span
                  className={`block text-[11.5px] mt-0.5 tabular-nums truncate ${
                    item.alert ? 'text-[var(--status-danger)] font-semibold' : 'text-[var(--text-muted)]'
                  }`}
                >
                  {item.sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {/* 4. Focus Split: Reminders & Recent Clients with cleaner desktop rhythm */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-7 items-stretch">
        <section className="lg:col-span-6 flex flex-col gap-3">
          <SectionHeader
            title="Today’s reminders"
            subtitle={
              openTasksToday.length > 0
                ? `${openTasksToday.length} open item${openTasksToday.length === 1 ? '' : 's'}${overdueCount > 0 ? ` · ${overdueCount} overdue` : ''}`
                : 'Nothing overdue'
            }
            action={
              <button
                type="button"
                onClick={() => onNavigate('tasks')}
                className="text-[13px] font-medium text-[var(--accent)] hover:opacity-75 cursor-pointer inline-flex items-center gap-1 transition-opacity"
              >
                <Plus className="w-3.5 h-3.5" /> Manage
              </button>
            }
          />
          {openTasksToday.length === 0 ? (
            <EmptyState
              title="All caught up"
              description="No reminders or callbacks are due today."
            />
          ) : (
            <ListGroup className="flex-1">
              {openTasksToday.slice(0, 5).map((task) => {
                const client = task.clientId ? clientById.get(task.clientId) : undefined;
                const isOverdue = task.dueDate < today;
                return (
                  <div
                    key={task.id}
                    className="px-4 py-3.5 flex items-center gap-3 hover:bg-[var(--bg-fill)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      className="w-10 h-10 -m-2.5 flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={`Complete ${task.title}`}
                    >
                      <span className="w-5 h-5 rounded-full border-[1.5px] border-[var(--text-muted)]/50 hover:border-[var(--status-ok)] flex items-center justify-center transition-colors">
                        {task.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--status-ok)]" />
                        ) : null}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-medium text-[var(--text-primary)] leading-snug truncate">
                        {task.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 mt-0.5 text-[12px]">
                        <span
                          className={
                            isOverdue
                              ? 'text-[var(--status-danger)] font-medium'
                              : 'text-[var(--text-muted)]'
                          }
                        >
                          {isOverdue ? `Overdue · ${task.dueDate}` : task.dueTime || 'Today'}
                        </span>
                        {client ? (
                          <>
                            <span className="text-[var(--text-muted)] opacity-50">·</span>
                            <button
                              type="button"
                              onClick={() => onOpenClient(client.id)}
                              className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline cursor-pointer truncate max-w-[180px]"
                            >
                              {client.name}
                            </button>
                          </>
                        ) : null}
                      </div>
                    </div>
                    {task.priority === 'high' ? (
                      <span className="pill-decline rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0">
                        High
                      </span>
                    ) : isOverdue ? (
                      <span className="pill-depends rounded-full px-2.5 py-0.5 text-[11px] font-semibold shrink-0">
                        Late
                      </span>
                    ) : (
                      <span className="text-[11px] font-medium text-[var(--text-muted)] shrink-0 capitalize">
                        {task.category || 'task'}
                      </span>
                    )}
                  </div>
                );
              })}
            </ListGroup>
          )}
        </section>

        <section className="lg:col-span-6 flex flex-col gap-3">
          <SectionHeader
            title="Recent clients"
            subtitle={`${clients.length} total in pipeline`}
            action={
              <button
                type="button"
                onClick={() => onNavigate('crm')}
                className="text-[13px] font-medium text-[var(--accent)] hover:opacity-75 cursor-pointer inline-flex items-center gap-1 transition-opacity"
              >
                Open CRM <ArrowRight className="w-3.5 h-3.5" />
              </button>
            }
          />
          {clients.length === 0 ? (
            <EmptyState
              title="No clients yet"
              description="Start a new contract walkthrough to match carriers and add your first client."
              action={
                <button
                  type="button"
                  onClick={() => onNavigate('walkthrough')}
                  className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer"
                >
                  New contract
                </button>
              }
            />
          ) : (
            <ListGroup className="flex-1">
              {clients.slice(0, 5).map((client) => {
                const initials = (client.name || '?')
                  .split(/\s+/)
                  .slice(0, 2)
                  .map((p) => p[0] || '')
                  .join('')
                  .toUpperCase();
                return (
                  <button
                    key={client.id}
                    type="button"
                    onClick={() => onOpenClient(client.id)}
                    className="w-full px-4 py-3 flex items-center gap-3 text-left hover:bg-[var(--bg-fill)] transition-colors cursor-pointer"
                  >
                    <span
                      className="w-9 h-9 rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] text-[12px] font-bold text-[var(--text-secondary)] flex items-center justify-center shrink-0"
                      aria-hidden="true"
                    >
                      {initials}
                    </span>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                          {client.name}
                        </p>
                        <span className="text-[11.5px] text-[var(--text-muted)] shrink-0 tabular-nums">
                          {client.age ? `${client.age} · ` : ''}
                          {client.state}
                        </span>
                      </div>
                      <div className="mt-1 flex items-center gap-2 min-w-0">
                        {client.recommendedCarrierId ? (
                          <CarrierChip
                            carrierId={client.recommendedCarrierId}
                            product={client.recommendedProduct}
                          />
                        ) : (
                          <span className="text-[12px] text-[var(--text-muted)] capitalize">
                            {(client.stage || 'new_lead').replace(/_/g, ' ')}
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="text-[13.5px] font-semibold text-[var(--text-primary)] tabular-nums">
                        {formatCurrency(client.coverageAmount)}
                      </span>
                      <ChevronRight className="w-4 h-4 text-[var(--text-muted)] opacity-60" />
                    </div>
                  </button>
                );
              })}
            </ListGroup>
          )}
        </section>
      </div>

      {/* 5. Agent Portals Strip */}
      <section>
        <QuickPortalsStrip
          carrierConfig={activeUser.carrierConfig}
          onManageCarriers={() => onNavigate('carriers')}
        />
      </section>

      {/* 6. Clean 4-Button Side-by-Side Resource Bar with smooth reveal-below animation */}
      <section className="flex flex-col gap-3">
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-2.5">
          {[
            {
              key: 'quickstart' as const,
              label: 'Quick Start',
              sub: `${CLIENT_ARCHETYPES.length} presets`,
              Icon: Sparkles,
              active: activeResource === 'quickstart',
              onClick: () => toggleResource('quickstart'),
            },
            {
              key: 'profiles' as const,
              label: 'Client Profiles',
              sub: 'Demographic playbook',
              Icon: Layers,
              active: activeResource === 'profiles',
              onClick: () => toggleResource('profiles'),
            },
            {
              key: 'playbooks' as const,
              label: 'Playbooks',
              sub: 'Scripts & training',
              Icon: BookOpen,
              active: false,
              onClick: () => onNavigate('education'),
            },
            {
              key: 'directory' as const,
              label: 'Carrier Directory',
              sub: `${(activeUser.carrierContacts || []).length} saved lines`,
              Icon: Headphones,
              active: activeResource === 'directory',
              onClick: () => toggleResource('directory'),
            },
          ].map((btn) => {
            const Icon = btn.Icon;
            const hasDrawer = btn.key !== 'playbooks';
            return (
              <button
                key={btn.key}
                type="button"
                aria-expanded={hasDrawer ? btn.active : undefined}
                onClick={btn.onClick}
                className={`group rounded-[16px] px-4 py-3.5 text-left border transition-all cursor-pointer flex items-center justify-between gap-2.5 ${
                  btn.active
                    ? 'border-[var(--accent)] bg-[var(--accent-soft)]'
                    : 'border-[var(--divider)] bg-transparent hover:border-[var(--accent)]/45 hover:bg-[var(--bg-fill)]'
                }`}
              >
                <div className="flex items-center gap-2.5 min-w-0">
                  <span
                    className={`w-8 h-8 rounded-[10px] border flex items-center justify-center shrink-0 transition-colors ${
                      btn.active
                        ? 'border-[var(--accent)]/40 text-[var(--accent)]'
                        : 'border-[var(--divider)] text-[var(--text-secondary)] group-hover:text-[var(--accent)]'
                    }`}
                  >
                    <Icon className="w-4 h-4" strokeWidth={1.85} />
                  </span>
                  <span className="min-w-0">
                    <span className="block text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                      {btn.label}
                    </span>
                    <span className="block text-[11.5px] text-[var(--text-muted)] truncate">
                      {btn.sub}
                    </span>
                  </span>
                </div>
                {hasDrawer ? (
                  <ChevronDown
                    className={`w-4 h-4 text-[var(--text-muted)] shrink-0 transition-transform duration-300 ${
                      btn.active ? 'rotate-180 text-[var(--accent)]' : ''
                    }`}
                  />
                ) : (
                  <ArrowRight className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 group-hover:translate-x-0.5 transition-transform" />
                )}
              </button>
            );
          })}
        </div>

        {/* Smooth CSS grid-row reveal animation below */}
        <div
          className={`grid transition-[grid-template-rows,opacity] duration-300 ease-out ${
            activeResource ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
          }`}
        >
          <div className="overflow-hidden">
            {activeResource === 'quickstart' ? (
              <div className="flex flex-col gap-3 pt-2">
                <SectionHeader title="Pick the client" subtitle="Tap any preset to launch the walkthrough" />
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {CLIENT_ARCHETYPES.map((arch) => (
                    <button
                      key={arch.title}
                      type="button"
                      onClick={() => onLaunchArchetype(arch)}
                      className="rounded-[16px] border border-[var(--divider)] bg-transparent hover:bg-[var(--bg-fill)] hover:border-[var(--accent)]/40 p-4 text-left flex flex-col gap-1.5 transition-colors cursor-pointer"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                          {arch.title}
                        </span>
                        <span className="text-[11.5px] font-medium px-2 py-0.5 rounded-full bg-[var(--pill-bg)] text-[var(--text-secondary)] shrink-0">
                          {arch.badge}
                        </span>
                      </div>
                      <p className="text-[12.5px] text-[var(--text-secondary)] leading-snug">{arch.lead}</p>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {activeResource === 'profiles' ? (
              <div className="pt-2">
                <ClientProfilesSection
                  onLaunchProfile={onLaunchProfile}
                  onOpenDemographics={() => onNavigate('demographics')}
                  onToast={onToast}
                />
              </div>
            ) : null}

            {activeResource === 'directory' ? (
              <div className="pt-2">
                <CarrierContactsWidget
                  contacts={activeUser.carrierContacts || []}
                  onSaveContacts={(carrierContacts) => onSavePassport({ carrierContacts })}
                  onToast={onToast}
                />
              </div>
            ) : null}
          </div>
        </div>
      </section>
    </div>
  );
}
