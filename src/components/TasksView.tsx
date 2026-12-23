import React, { useMemo, useState } from 'react';
import {
  Bell,
  CalendarClock,
  CheckCircle2,
  Clock,
  Plus,
  Trash2,
} from 'lucide-react';
import type { CrmClient, CrmTask } from '../types';
import { todayISO, uid } from '../utils/storage';
import { GlassCard, SegmentedControl } from './GlassUI';

type TaskFilter = 'today' | 'overdue' | 'upcoming' | 'all' | 'completed';

export function TasksView({
  tasks,
  clients,
  onAddTask,
  onToggleTask,
  onSnoozeTask,
  onDeleteTask,
  onOpenClient,
  onToast,
}: {
  tasks: CrmTask[];
  clients: CrmClient[];
  onAddTask: (task: CrmTask) => void;
  onToggleTask: (id: string) => void;
  onSnoozeTask: (id: string, days: number) => void;
  onDeleteTask: (id: string) => void;
  onOpenClient: (clientId: string) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [filter, setFilter] = useState<TaskFilter>('all');
  const [title, setTitle] = useState('');
  const [clientId, setClientId] = useState('');
  const [dueDate, setDueDate] = useState(todayISO());
  const [dueTime, setDueTime] = useState('10:00');
  const [priority, setPriority] = useState<CrmTask['priority']>('high');
  const [category, setCategory] = useState<CrmTask['category']>('call');

  const today = todayISO();
  const clientById = useMemo(() => new Map(clients.map((c) => [c.id, c])), [clients]);

  const counts = useMemo(
    () => ({
      overdue: tasks.filter((t) => !t.completed && t.dueDate < today).length,
      today: tasks.filter((t) => !t.completed && t.dueDate === today).length,
      upcoming: tasks.filter((t) => !t.completed && t.dueDate > today).length,
      all: tasks.filter((t) => !t.completed).length,
      completed: tasks.filter((t) => t.completed).length,
    }),
    [tasks, today]
  );

  const visibleTasks = useMemo(() => {
    const list = tasks.filter((t) => {
      if (filter === 'completed') return t.completed;
      if (t.completed) return false;
      if (filter === 'overdue') return t.dueDate < today;
      if (filter === 'today') return t.dueDate === today;
      if (filter === 'upcoming') return t.dueDate > today;
      return true;
    });
    return list.sort((a, b) => `${a.dueDate}${a.dueTime || ''}`.localeCompare(`${b.dueDate}${b.dueTime || ''}`));
  }, [tasks, filter, today]);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    onAddTask({
      id: uid('task'),
      title: title.trim(),
      clientId: clientId || undefined,
      dueDate,
      dueTime,
      priority,
      category,
      completed: false,
      createdAt: new Date().toISOString(),
    });
    setTitle('');
    onToast('Reminder Added', `Scheduled for ${dueDate}${dueTime ? ` at ${dueTime}` : ''}`, 'success');
  };

  return (
    <div className="flex flex-col gap-5 animate-in">
      <div>
        <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
          <Bell className="w-6 h-6 text-[var(--accent)]" />
          Reminders &amp; Follow-Up Tasks
        </h1>
        <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
          Never miss a callback, e-app appointment, underwriting check, or first-draft verification.
        </p>
      </div>

      {/* Quick Add Bar */}
      <GlassCard variant="strong" className="p-4">
        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-2.5 items-end">
          <div className="md:col-span-4">
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Task / Reminder
            </label>
            <input
              className="glass-input"
              placeholder="e.g., Follow up on Americo Rx decision..."
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Client
            </label>
            <select className="glass-input" value={clientId} onChange={(e) => setClientId(e.target.value)}>
              <option value="">General</option>
              {clients.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
          </div>
          <div className="md:col-span-2">
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Date
            </label>
            <input type="date" className="glass-input" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          </div>
          <div className="md:col-span-1">
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Time
            </label>
            <input type="time" className="glass-input !px-2" value={dueTime} onChange={(e) => setDueTime(e.target.value)} />
          </div>
          <div className="md:col-span-1">
            <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
              Priority
            </label>
            <select
              className="glass-input !px-2"
              value={priority}
              onChange={(e) => setPriority(e.target.value as CrmTask['priority'])}
            >
              <option value="high">High</option>
              <option value="medium">Med</option>
              <option value="low">Low</option>
            </select>
          </div>
          <div className="md:col-span-2 flex gap-2">
            <select
              className="glass-input !px-2 flex-1"
              value={category}
              onChange={(e) => setCategory(e.target.value as CrmTask['category'])}
              title="Task Category"
            >
              <option value="call">Call</option>
              <option value="follow_up">Follow-Up</option>
              <option value="application">E-App</option>
              <option value="uw_check">UW Check</option>
              <option value="draft_verify">Draft</option>
              <option value="general">General</option>
            </select>
            <button
              type="submit"
              className="primary-glass-btn rounded-xl px-4 py-2.5 text-[13px] font-semibold cursor-pointer shrink-0 inline-flex items-center gap-1"
            >
              <Plus className="w-4 h-4" />
            </button>
          </div>
        </form>
      </GlassCard>

      <SegmentedControl<TaskFilter>
        value={filter}
        onChange={setFilter}
        options={[
          { value: 'all', label: 'Open', badge: counts.all },
          { value: 'overdue', label: 'Overdue', badge: counts.overdue },
          { value: 'today', label: 'Today', badge: counts.today },
          { value: 'upcoming', label: 'Upcoming', badge: counts.upcoming },
          { value: 'completed', label: 'Done', badge: counts.completed },
        ]}
      />

      <div className="flex flex-col gap-2.5">
        {visibleTasks.length === 0 ? (
          <GlassCard className="p-8 text-center text-[13.5px] text-[var(--text-secondary)]">
            No tasks in this view. Add a reminder above to stay on top of every follow-up.
          </GlassCard>
        ) : (
          visibleTasks.map((task) => {
            const client = task.clientId ? clientById.get(task.clientId) : undefined;
            const isOverdue = !task.completed && task.dueDate < today;
            const isToday = task.dueDate === today;
            return (
              <GlassCard key={task.id} className="p-4 flex flex-col sm:flex-row sm:items-center gap-3">
                <div className="flex items-start gap-3 flex-1 min-w-0">
                  <button
                    type="button"
                    onClick={() => onToggleTask(task.id)}
                    className={`mt-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                      task.completed
                        ? 'bg-emerald-500 border-emerald-500 text-white'
                        : 'border-[var(--text-muted)]/45 hover:border-emerald-500'
                    }`}
                    aria-label={`Toggle ${task.title}`}
                  >
                    {task.completed ? <CheckCircle2 className="w-4 h-4" /> : null}
                  </button>
                  <div className="min-w-0 flex-1">
                    <p
                      className={`text-[14px] font-semibold leading-snug ${
                        task.completed ? 'line-through opacity-55' : ''
                      }`}
                    >
                      {task.title}
                    </p>
                    <div className="flex flex-wrap items-center gap-2 mt-1.5">
                      <span
                        className={`text-[11.5px] font-semibold inline-flex items-center gap-1 ${
                          isOverdue ? 'text-rose-500' : isToday ? 'text-[var(--accent)]' : 'text-[var(--text-muted)]'
                        }`}
                      >
                        <Clock className="w-3.5 h-3.5" />
                        {isOverdue ? `Overdue · ${task.dueDate}` : isToday ? `Today` : task.dueDate}
                        {task.dueTime ? ` · ${task.dueTime}` : ''}
                      </span>
                      <span className="pill-neutral text-[10.5px] font-semibold px-2 py-0.5 rounded-full uppercase">
                        {task.category.replace('_', ' ')}
                      </span>
                      <span
                        className={`text-[10.5px] font-bold px-2 py-0.5 rounded-full uppercase ${
                          task.priority === 'high'
                            ? 'pill-decline'
                            : task.priority === 'medium'
                            ? 'pill-depends'
                            : 'pill-neutral'
                        }`}
                      >
                        {task.priority}
                      </span>
                      {client ? (
                        <button
                          type="button"
                          onClick={() => onOpenClient(client.id)}
                          className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
                        >
                          {client.name}
                        </button>
                      ) : null}
                    </div>
                    {task.notes ? (
                      <p className="text-[12px] text-[var(--text-secondary)] mt-1.5">{task.notes}</p>
                    ) : null}
                  </div>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 pl-9 sm:pl-0">
                  {!task.completed ? (
                    <>
                      <button
                        type="button"
                        onClick={() => onSnoozeTask(task.id, 1)}
                        className="glass-btn rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer inline-flex items-center gap-1"
                        title="Snooze 1 day"
                      >
                        <CalendarClock className="w-3 h-3" /> +1d
                      </button>
                      <button
                        type="button"
                        onClick={() => onSnoozeTask(task.id, 3)}
                        className="glass-btn rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer"
                        title="Snooze 3 days"
                      >
                        +3d
                      </button>
                    </>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => onDeleteTask(task.id)}
                    className="p-2 text-[var(--text-muted)] hover:text-rose-500 cursor-pointer"
                    aria-label={`Delete ${task.title}`}
                  >
                    <Trash2 className="w-4 h-4" />
                  </button>
                </div>
              </GlassCard>
            );
          })
        )}
      </div>
    </div>
  );
}
