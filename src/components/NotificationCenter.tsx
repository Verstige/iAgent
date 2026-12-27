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
        className={`relative cursor-pointer flex items-center justify-center transition-colors ${
          compact
            ? 'w-10 h-10 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] text-[var(--text-primary)]'
            : 'rounded-[11px] py-2 px-2.5 text-[var(--text-secondary)] hover:bg-[var(--bg-fill)] hover:text-[var(--text-primary)]'
        }`}
        aria-label="Open notifications"
        title="Notifications"
      >
        <Bell className={compact ? 'w-[18px] h-[18px]' : 'w-4 h-4'} />
        {badgeCount > 0 ? (
          <span className="absolute -top-0.5 -right-0.5 min-w-[17px] h-[17px] px-1 rounded-full bg-[var(--status-danger)] text-white text-[12px] font-semibold flex items-center justify-center tabular-nums">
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
              <div className="relative z-10 w-full sm:max-w-[420px] h-[100dvh] glass-elevated sm:border-l border-[var(--glass-border-outer)] flex flex-col overflow-hidden animate-sheet">
                {/* Header */}
                <div className="px-5 py-4 border-b border-[var(--divider)] flex items-center justify-between gap-2 shrink-0">
                  <div className="flex items-center gap-3">
                    <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-primary)]">
                      <BellRing className="w-4 h-4" />
                    </div>
                    <div>
                      <h2 className="text-[16px] font-semibold leading-tight">Notifications</h2>
                      <p className="text-[12.5px] text-[var(--text-muted)] mt-0.5">
                        {badgeCount === 0
                          ? 'You’re all caught up'
                          : `${badgeCount} actionable reminder${badgeCount === 1 ? '' : 's'}`}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setOpen(false)}
                    className="w-9 h-9 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer transition-colors"
                    aria-label="Close notifications"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                {/* Browser Alert Controls */}
                <div className="px-5 py-3 border-b border-[var(--divider)] bg-[var(--bg-fill)] flex flex-wrap items-center justify-between gap-2 shrink-0">
                  <span className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                    OS alerts:{' '}
                    <strong
                      className={
                        perm === 'granted' && browserAlertsEnabled
                          ? 'text-[var(--status-ok)]'
                          : 'text-[var(--text-primary)]'
                      }
                    >
                      {perm === 'unsupported'
                        ? 'Not supported'
                        : perm === 'granted' && browserAlertsEnabled
                        ? 'Active'
                        : perm === 'denied'
                        ? 'Blocked in browser'
                        : 'Off'}
                    </strong>
                  </span>
                  <div className="flex items-center gap-1.5">
                    {perm !== 'granted' || !browserAlertsEnabled ? (
                      <button
                        type="button"
                        onClick={onEnableAlerts}
                        className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-medium cursor-pointer"
                      >
                        Enable
                      </button>
                    ) : null}
                    <button
                      type="button"
                      onClick={handleTestNotification}
                      className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-medium inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Send className="w-3 h-3" /> Test
                    </button>
                  </div>
                </div>

                {/* Body */}
                <div className="flex-1 overflow-y-auto p-5 flex flex-col gap-6 safe-pb">
                  {/* Overdue Tasks */}
                  {overdueTasks.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[12px] font-semibold text-[var(--status-danger)] px-0.5">
                        Overdue ({overdueTasks.length})
                      </p>
                      <div className="list-group">
                        {overdueTasks.map((t) => (
                          <div key={t.id} className="p-3.5 flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => onToggleTask(t.id)}
                              className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--status-ok)] cursor-pointer shrink-0"
                              title="Mark complete"
                            >
                              <CheckCircle2 className="w-[18px] h-[18px]" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13.5px] font-medium leading-snug">{t.title}</p>
                              <p className="text-[12px] text-[var(--status-danger)] mt-0.5">
                                Due {t.dueDate}
                                {t.dueTime ? ` · ${t.dueTime}` : ''}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onSnoozeTask(t.id, 1)}
                              className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2.5 py-1 text-[12px] font-medium shrink-0 cursor-pointer"
                            >
                              +1d
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Due Today */}
                  {dueTodayTasks.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[12px] font-semibold text-[var(--text-secondary)] px-0.5">
                        Due today ({dueTodayTasks.length})
                      </p>
                      <div className="list-group">
                        {dueTodayTasks.map((t) => (
                          <div key={t.id} className="p-3.5 flex items-start gap-3">
                            <button
                              type="button"
                              onClick={() => onToggleTask(t.id)}
                              className="mt-0.5 text-[var(--text-muted)] hover:text-[var(--status-ok)] cursor-pointer shrink-0"
                              title="Mark complete"
                            >
                              <CheckCircle2 className="w-[18px] h-[18px]" />
                            </button>
                            <div className="min-w-0 flex-1">
                              <p className="text-[13.5px] font-medium leading-snug">{t.title}</p>
                              <p className="text-[12px] text-[var(--text-muted)] mt-0.5 inline-flex items-center gap-1">
                                <Clock className="w-3 h-3" /> {t.dueTime || 'Today'}
                              </p>
                            </div>
                            <button
                              type="button"
                              onClick={() => onSnoozeTask(t.id, 1)}
                              className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2.5 py-1 text-[12px] font-medium shrink-0 cursor-pointer"
                            >
                              +1d
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {/* Pending Underwriting Apps */}
                  {pendingApps.length > 0 ? (
                    <div className="flex flex-col gap-2">
                      <p className="text-[12px] font-semibold text-[var(--text-secondary)] px-0.5">
                        Pending underwriting ({pendingApps.length})
                      </p>
                      <div className="list-group">
                        {pendingApps.slice(0, 5).map((c) => (
                          <button
                            key={c.id}
                            type="button"
                            onClick={() => {
                              setOpen(false);
                              onOpenClient(c.id);
                            }}
                            className="w-full p-3.5 flex items-center justify-between gap-2 text-left hover:bg-[var(--bg-fill)] cursor-pointer transition-colors"
                          >
                            <div className="min-w-0">
                              <p className="text-[13.5px] font-medium truncate">{c.name}</p>
                              <p className="text-[12px] text-[var(--text-muted)] truncate">
                                {c.policy?.productName || c.recommendedProduct || 'Pending application'}
                              </p>
                            </div>
                            <ClipboardList className="w-4 h-4 text-[var(--text-muted)] shrink-0" />
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : null}

                  {overdueTasks.length === 0 &&
                  dueTodayTasks.length === 0 &&
                  pendingApps.length === 0 ? (
                    <div className="py-12 px-6 text-center flex flex-col items-center gap-2 my-auto">
                      <Bell className="w-7 h-7 text-[var(--text-muted)] opacity-50" />
                      <p className="text-[15px] font-semibold">No active alerts</p>
                      <p className="text-[13px] text-[var(--text-muted)] max-w-xs">
                        Tasks due today and pending underwriting updates appear here automatically.
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setOpen(false);
                          onNavigate('tasks');
                        }}
                        className="glass-btn rounded-full px-4 py-2 text-[13px] font-medium mt-2 cursor-pointer"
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
