import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Bell,
  BellRing,
  CheckCircle2,
  ClipboardList,
  Clock,
  Send,
  X,
} from 'lucide-react';
import type { AppTab, CrmClient, CrmTask } from '../types';
import { getNotificationPermission, showAppNotification } from '../utils/notifications';
import { isClientWriting } from '../utils/productionMetrics';
import { todayISO } from '../utils/storage';

export function NotificationCenter({
  tasks,
  clients,
  browserAlertsEnabled,
  onEnableAlerts,
  onToggleTask,
  onSnoozeTask,
  onOpenClient,
  onNavigate,
  onToast,
  compact = false,
}: {
  tasks: CrmTask[];
  clients: CrmClient[];
  browserAlertsEnabled: boolean;
  onEnableAlerts: () => void;
  onToggleTask: (taskId: string) => void;
  onSnoozeTask: (taskId: string, days: number) => void;
  onOpenClient: (clientId: string) => void;
  onNavigate: (tab: AppTab) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const today = todayISO();
  const perm = getNotificationPermission();

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open]);

  const { overdueTasks, dueTodayTasks, pendingApps } = useMemo(() => {
    const overdue = tasks.filter((t) => !t.completed && t.dueDate < today);
    const dueToday = tasks.filter((t) => !t.completed && t.dueDate === today);
    const pending = clients.filter(isClientWriting);
    return { overdueTasks: overdue, dueTodayTasks: dueToday, pendingApps: pending };
  }, [tasks, clients, today]);

  const badgeCount = overdueTasks.length + dueTodayTasks.length;

  const handleTestNotification = async () => {
    const ok = await showAppNotification(
      'iAgent Notification Test',
      'Browser alerts are working properly! You will be notified for due and overdue tasks.',
      'iagent-test'
    );
    if (ok) {
      onToast('Test Notification Sent', 'Check your device notification banner.', 'success');
    } else {
      onToast(
        'Alerts Not Active Yet',
        'Tap "Enable Alerts" first to grant browser permission.',
        'warning'
      );
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`relative glass-btn cursor-pointer flex items-center justify-center ${
          compact ? 'rounded-full p-2' : 'rounded-2xl py-2 px-2.5'
        }`}
        aria-label="Open notifications"
        title="Notifications & alerts"
      >
        <Bell className="w-4 h-4" />
        {badgeCount > 0 ? (
          <span className="absolute -top-1 -right-1 min-w-[17px] h-[17px] px-1 rounded-full bg-rose-500 text-white text-[9.5px] font-bold flex items-center justify-center shadow-sm">
            {badgeCount > 9 ? '9+' : badgeCount}
          </span>
        ) : null}
      </button>

      {open
        ? createPortal(
            <div className="fixed inset-0 z-[120] flex justify-end">
              <div
                className="absolute inset-0 bg-black/45 dark:bg-black/68 backdrop-blur-md"
                onClick={() => setOpen(false)}
                aria-hidden="true"
              />
              <div className="relative z-10 w-full sm:max-w-[440px] h-[100dvh] glass-elevated sm:border-l border-[var(--glass-border)] flex flex-col overflow-hidden">
                {/* Header */}
                <div className="p-4 sm:p-5 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-2.5">
                    <div className="w-9 h-9 rounded-2xl primary-glass-btn flex items-center justify-center">
                      <BellRing className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-[16px] font-bold leading-none">Notifications</h2>
                      <p className="text-[11px] text-[var(--text-muted)] mt-1">
                        {badgeCount === 0
                          ? 'You’re all caught up'
                          : `${badgeCount} actionable reminder${badgeCount === 1 ? '' : 's'}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="glass-btn rounded-full p-2 cursor-pointer"
                    aria-label="Close notifications"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Browser Alert Controls */}
                <div className="px-4 sm:px-5 py-3 border-b border-[var(--divider)] bg-black/[0.03] dark:bg-white/[0.03] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <span className="text-[11.5px] font-medium text-[var(--text-secondary)]">
                    OS Alerts:{' '}
                    <strong
                      className={
                        perm === 'granted' && browserAlertsEnabled
                          ? 'text-emerald-500'
                          : 'text-[var(--text-muted)]'
                      }
                    >
                      {perm === 'unsupported'
                        ? 'Not Supported'
                        : perm === 'granted' && browserAlertsEnabled
                        ? 'Active'
                        : perm === 'denied'
                        ? 'Blocked in Browser'
                        : 'Off'}
                    </strong>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {perm !== 'granted' || !browserAlertsEnabled ? (
                      <button
                        type="button"
                        onClick={onEnableAlerts}
                        className="primary-glass-btn rounded-full px-3 py-1 text-[11px] font-semibold cursor-pointer"
                      >
                        Enable Alerts
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleTestNotification}
                      className="glass-btn rounded-full px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" /> Test
                    </button>
                  </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-4 sm:p-5 flex flex-col gap-4 safe-pb">
                  {/* Overdue Tasks */}
                  {overdueTasks.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-rose-500">
                        Overdue ({overdueTasks.length})
                      </p>
                      {overdueTasks.map((t) => (
                        <div
                          key={t.id}
                          className="glass-subtle rounded-2xl p-3 border border-rose-500/25 flex items-start gap-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onToggleTask(t.id)}
                            className="mt-0.5 text-[var(--text-muted)] hover:text-emerald-500 cursor-pointer shrink-0"
                            title="Mark complete"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold leading-snug">{t.title}</p>
                            <p className="text-[11px] text-rose-500 font-medium mt-0.5">
                              Due {t.dueDate}
                              {t.dueTime ? ` · ${t.dueTime}` : ''}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSnoozeTask(t.id, 1)}
                            className="glass-btn rounded-full px-2.5 py-1 text-[10.5px] font-semibold shrink-0 cursor-pointer"
                          >
                            +1d
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Due Today */}
                  {dueTodayTasks.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--accent)]">
                        Due Today ({dueTodayTasks.length})
                      </p>
                      {dueTodayTasks.map((t) => (
                        <div
                          key={t.id}
                          className="glass-subtle rounded-2xl p-3 flex items-start gap-2.5"
                        >
                          <button
                            type="button"
                            onClick={() => onToggleTask(t.id)}
                            className="mt-0.5 text-[var(--text-muted)] hover:text-emerald-500 cursor-pointer shrink-0"
                            title="Mark complete"
                          >
                            <CheckCircle2 className="w-4 h-4" />
                          </button>
                          <div className="min-w-0 flex-1">
                            <p className="text-[13px] font-semibold leading-snug">{t.title}</p>
                            <p className="text-[11px] text-[var(--text-muted)] mt-0.5 inline-flex items-center gap-1">
                              <Clock className="w-3 h-3" /> {t.dueTime || 'Today'}
                            </p>
                          </div>
                          <button
                            type="button"
                            onClick={() => onSnoozeTask(t.id, 1)}
                            className="glass-btn rounded-full px-2.5 py-1 text-[10.5px] font-semibold shrink-0 cursor-pointer"
                          >
                            +1d
                          </button>
                        </div>
                      ))}
                    </div>
                  ) : null}

                  {/* Pending Underwriting Apps */}
                  {pendingApps.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[10.5px] font-bold uppercase tracking-wider text-amber-500">
                        Pending Underwriting ({pendingApps.length})
                      </p>
                      {pendingApps.slice(0, 5).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => {
                            setOpen(false);
                            onOpenClient(c.id);
                          }}
                          className="glass-subtle rounded-2xl p-3 flex items-center justify-between gap-2 text-left hover:border-[var(--accent)]/40 cursor-pointer"
                        >
                          <div className="min-w-0">
                            <p className="text-[13px] font-semibold truncate">{c.name}</p>
                            <p className="text-[11px] text-[var(--text-muted)] truncate">
                              {c.policy?.productName || c.recommendedProduct || 'Pending app'}
                            </p>
                          </div>
                          <ClipboardList className="w-4 h-4 text-amber-500 shrink-0" />
                        </button>
                      ))}
                    </div>
                  ) : null}

                  {overdueTasks.length === 0 &&
                  dueTodayTasks.length === 0 &&
                  pendingApps.length === 0 ? (
                    <div className="glass-subtle rounded-2xl p-8 text-center flex flex-col items-center gap-2 my-auto">
                      <Bell className="w-7 h-7 text-[var(--text-muted)] opacity-50" />
                      <p className="text-[13.5px] font-semibold">No active alerts</p>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        Tasks due today and pending underwriting updates will appear here automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onNavigate('tasks');
                        }}
                        className="glass-btn rounded-full px-4 py-1.5 text-[12px] font-semibold mt-1 cursor-pointer"
                      >
                        Go to Tasks
                      </button>
                    </div>
                  ) : null}
                </div>
              </div>
            </div>,
            document.body
          )
        : null}
    </>
  );
}
