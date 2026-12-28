import { GmailConnectCard } from './GmailConnectCard';
import { LiveCoach } from './LiveCoach';
import { useState } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Compass,
  Plus,
  Search,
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
  const [showTemplates, setShowTemplates] = useState(false);
  const [showSupport, setShowSupport] = useState(false);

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
      onClick: () => onNavigate('crm'),
      alert: false,
    },
    {
      label: 'Pending apps',
      value: submittedOrPending,
      sub: `${issuedCount} issued`,
      onClick: () => onNavigate('crm'),
      alert: false,
    },
    {
      label: 'Callbacks',
      value: callbacksBooked,
      sub: 'On calendar',
      onClick: () => onNavigate('calendar'),
      alert: false,
    },
    {
      label: 'Due today',
      value: openTasksToday.length,
      sub: overdueCount > 0 ? `${overdueCount} overdue` : 'On track',
      onClick: () => onNavigate('tasks'),
      alert: overdueCount > 0,
    },
  ];

  return (
    <div className="flex flex-col gap-8 animate-in">
      <GmailConnectCard key={activeUser.id} onInbox={() => onNavigate('inbox')} />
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

      {/* 3. Calm Consolidated Metrics Strip (replaces two stacked rows of 8 colored cards) */}
      <ListGroup className="grid grid-cols-2 lg:grid-cols-4 divide-x-0 lg:divide-x divide-[var(--divider)]">
        {summaryItems.map((item, idx) => (
          <button
            key={item.label}
            type="button"
            onClick={item.onClick}
            className={`text-left px-5 py-4 hover:bg-[var(--bg-fill)] transition-colors cursor-pointer border-t-0 ${
              idx >= 2 ? 'border-t border-[var(--divider)] lg:border-t-0' : ''
            } ${idx % 2 === 1 ? 'border-l border-[var(--divider)] lg:border-l-0' : ''}`}
          >
            <p className="text-[12.5px] font-medium text-[var(--text-muted)]">{item.label}</p>
            <p className="text-[28px] font-bold tracking-[-0.025em] tabular-nums text-[var(--text-primary)] mt-1 leading-tight">
              {item.value}
            </p>
            <p
              className={`text-[12px] mt-1 tabular-nums ${
                item.alert ? 'text-[var(--status-danger)] font-medium' : 'text-[var(--text-muted)]'
              }`}
            >
              {item.sub}
            </p>
          </button>
        ))}
      </ListGroup>

      {/* 4. Focus Split: Reminders & Recent Clients as clean grouped lists */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8">
        <section className="lg:col-span-6 flex flex-col gap-3">
          <SectionHeader
            title="Today’s reminders"
            subtitle={
              openTasksToday.length > 0
                ? `${openTasksToday.length} open item${openTasksToday.length === 1 ? '' : 's'}`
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
            <ListGroup>
              {openTasksToday.slice(0, 5).map((task) => {
                const client = task.clientId ? clientById.get(task.clientId) : undefined;
                const isOverdue = task.dueDate < today;
                return (
                  <div
                    key={task.id}
                    className="px-4 py-3.5 flex items-start gap-3.5 hover:bg-[var(--bg-fill)] transition-colors"
                  >
                    <button
                      type="button"
                      onClick={() => onToggleTask(task.id)}
                      className="w-11 h-11 -m-3 flex items-center justify-center shrink-0 cursor-pointer"
                      aria-label={`Complete ${task.title}`}
                    >
                      <span className="w-5 h-5 rounded-full border-[1.5px] border-[var(--text-muted)]/50 hover:border-[var(--status-ok)] flex items-center justify-center transition-colors">
                        {task.completed ? (
                          <CheckCircle2 className="w-4 h-4 text-[var(--status-ok)]" />
                        ) : null}
                      </span>
                    </button>
                    <div className="min-w-0 flex-1">
                      <p className="text-[14px] font-medium text-[var(--text-primary)] leading-snug">
                        {task.title}
                      </p>
                      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5 mt-1 text-[12px]">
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
                          <button
                            type="button"
                            onClick={() => onOpenClient(client.id)}
                            className="font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:underline cursor-pointer"
                          >
                            {client.name}
                          </button>
                        ) : null}
                      </div>
                    </div>
                    {task.priority === 'high' ? (
                      <span className="pill-decline rounded-full px-2 py-0.5 text-[12px] font-medium shrink-0">
                        High
                      </span>
                    ) : null}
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
            <ListGroup>
              {clients.slice(0, 5).map((client) => (
                <button
                  key={client.id}
                  type="button"
                  onClick={() => onOpenClient(client.id)}
                  className="w-full px-4 py-3.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-fill)] transition-colors cursor-pointer"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <p className="text-[14px] font-medium text-[var(--text-primary)] truncate">
                        {client.name}
                      </p>
                      <span className="text-[12px] text-[var(--text-muted)] shrink-0 tabular-nums">
                        {client.age ? `${client.age} · ` : ''}
                        {client.state}
                      </span>
                    </div>
                    {client.recommendedCarrierId ? (
                      <div className="mt-1.5">
                        <CarrierChip
                          carrierId={client.recommendedCarrierId}
                          product={client.recommendedProduct}
                        />
                      </div>
                    ) : null}
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <span className="text-[13.5px] font-medium text-[var(--text-secondary)] tabular-nums">
                      {formatCurrency(client.coverageAmount)}
                    </span>
                    <ChevronRight className="w-4 h-4 text-[var(--text-muted)] opacity-60" />
                  </div>
                </button>
              ))}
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

      {/* 6. Progressive Disclosure: Templates & Carrier Support */}
      <section className="flex flex-col gap-3">
        <ListGroup>
          <button
            type="button"
            onClick={() => setShowTemplates((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-fill)] transition-colors cursor-pointer"
          >
            <div>
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                Quick-start client presets &amp; playbooks
              </p>
              <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
                Pre-fill the walkthrough with common client archetypes and demographics
              </p>
            </div>
            {showTemplates ? (
              <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setShowSupport((v) => !v)}
            className="w-full px-5 py-4 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-fill)] transition-colors cursor-pointer"
          >
            <div>
              <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                Carrier customer service directory
              </p>
              <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
                {(activeUser.carrierContacts || []).length > 0
                  ? `${activeUser.carrierContacts?.length} saved support contacts`
                  : 'Save direct phone lines and rep emails'}
              </p>
            </div>
            {showSupport ? (
              <ChevronUp className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            ) : (
              <ChevronDown className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
            )}
          </button>
        </ListGroup>

        {showTemplates ? (
          <div className="flex flex-col gap-6 pt-3 animate-in">
            <div className="flex flex-col gap-3">
              <SectionHeader title="Pick the client" subtitle="Tap any preset to launch the walkthrough" />
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {CLIENT_ARCHETYPES.map((arch) => (
                  <button
                    key={arch.title}
                    type="button"
                    onClick={() => onLaunchArchetype(arch)}
                    className="glass-surface rounded-[16px] p-4 text-left flex flex-col gap-1.5 hover:bg-[var(--glass-bg-strong)] transition-colors cursor-pointer"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                        {arch.title}
                      </span>
                      <span className="text-[12px] font-medium px-2 py-0.5 rounded-full bg-[var(--pill-bg)] text-[var(--text-secondary)] shrink-0">
                        {arch.badge}
                      </span>
                    </div>
                    <p className="text-[12.5px] text-[var(--text-secondary)] leading-snug">{arch.lead}</p>
                  </button>
                ))}
              </div>
            </div>

            <ClientProfilesSection
              onLaunchProfile={onLaunchProfile}
              onOpenDemographics={() => onNavigate('demographics')}
              onToast={onToast}
            />
          </div>
        ) : null}

        {showSupport ? (
          <div className="pt-3 animate-in">
            <CarrierContactsWidget
              contacts={activeUser.carrierContacts || []}
              onSaveContacts={(carrierContacts) => onSavePassport({ carrierContacts })}
              onToast={onToast}
            />
          </div>
        ) : null}
      </section>
    </div>
  );
}
