import { useMemo, useState } from 'react';
import { Calendar as CalendarIcon, Clock, Phone, Plus, Trash2, User } from 'lucide-react';
import type { CrmClient, CrmTask } from '../types';
import { GlassCard } from './GlassUI';

interface CalendarViewProps {
  tasks: CrmTask[];
  clients: CrmClient[];
  onAddTask: (task: CrmTask) => void;
  onDeleteTask?: (id: string) => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}

export function CalendarView({ tasks, clients, onAddTask, onDeleteTask, onToast }: CalendarViewProps) {
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [selectedDate, setSelectedDate] = useState(today);
  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [date, setDate] = useState(today);
  const [time, setTime] = useState('10:00');
  const [notes, setNotes] = useState('');

  const upcoming = useMemo(() => {
    return [...tasks]
      .filter((t) => t.dueDate && !t.completed)
      .sort((a, b) => (a.dueDate || '').localeCompare(b.dueDate || ''));
  }, [tasks]);

  const byDate = useMemo(() => {
    const map = new Map<string, CrmTask[]>();
    for (const t of upcoming) {
      const d = (t.dueDate || '').slice(0, 10);
      if (!d) continue;
      map.set(d, [...(map.get(d) || []), t]);
    }
    return map;
  }, [upcoming]);

  const dayEvents = useMemo(() => byDate.get(selectedDate) || [], [byDate, selectedDate]);

  const [next14Days] = useState(() => {
    const days: { iso: string; weekday: string; day: number; month: string }[] = [];
    const base = new Date();
    for (let i = 0; i < 14; i += 1) {
      const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() + i);
      days.push({
        iso: d.toISOString().slice(0, 10),
        weekday: d.toLocaleDateString('en-US', { weekday: 'short' }),
        day: d.getDate(),
        month: d.toLocaleDateString('en-US', { month: 'short' }),
      });
    }
    return days;
  });

  const handleSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    const name = clientName.trim();
    if (!name || !date) return;

    const match = clients.find(
      (c) => c.name.toLowerCase() === name.toLowerCase() || (clientPhone && c.phone === clientPhone)
    );
    const id = `appt-${Date.now()}`;
    const newTask: CrmTask = {
      id,
      clientId: match?.id,
      title: `Appointment: ${name}${time ? ` at ${time}` : ''}`,
      dueDate: `${date}T${time || '09:00'}:00`,
      completed: false,
      notes: [
        clientPhone ? `Phone: ${clientPhone}` : '',
        notes.trim(),
      ]
        .filter(Boolean)
        .join(' · '),
      priority: 'high',
      category: 'call',
      createdAt: new Date().toISOString(),
    };
    onAddTask(newTask);
    setSelectedDate(date);
    setClientName('');
    setClientPhone('');
    setNotes('');
    onToast?.('Appointment scheduled', `Added to Calendar & Tasks for ${name} (${date})`, 'success');
  };

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Calendar &amp; Appointments</h1>
        <p className="mt-1 text-sm opacity-70">
          Schedule meetings and AI-booked callbacks — every appointment automatically creates a linked task in your Tasks queue.
        </p>
      </div>

      {/* 14-day quick strip */}
      <GlassCard className="p-3">
        <div className="flex gap-2 overflow-x-auto pb-1">
          {next14Days.map((d) => {
            const count = (byDate.get(d.iso) || []).length;
            const active = selectedDate === d.iso;
            return (
              <button
                key={d.iso}
                type="button"
                onClick={() => {
                  setSelectedDate(d.iso);
                  setDate(d.iso);
                }}
                className={`flex min-w-[66px] shrink-0 flex-col items-center rounded-2xl border px-3 py-2 text-xs transition cursor-pointer ${
                  active
                    ? 'border-sky-500 bg-sky-500 text-white shadow'
                    : 'border-black/10 bg-white/50 hover:bg-white/80 dark:border-white/10 dark:bg-white/5'
                }`}
              >
                <span className="text-[10px] uppercase opacity-75">{d.weekday}</span>
                <span className="text-lg font-bold">{d.day}</span>
                <span className="text-[10px] opacity-75">{d.month}</span>
                {count > 0 && (
                  <span className={`mt-1 rounded-full px-1.5 py-0.5 text-[9px] font-bold ${active ? 'bg-white/25' : 'bg-sky-500/20 text-sky-600 dark:text-sky-300'}`}>
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </GlassCard>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Quick Schedule Form */}
        <GlassCard className="p-5">
          <div className="mb-3 flex items-center gap-2 text-sm font-bold">
            <Plus className="h-4 w-4 text-sky-500" />
            Schedule Appointment
          </div>
          <form onSubmit={handleSchedule} className="space-y-3">
            <div>
              <label className="mb-1 block text-[11px] font-semibold opacity-70">Client Name</label>
              <input
                required
                value={clientName}
                onChange={(e) => setClientName(e.target.value)}
                placeholder="Jane Doe"
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold opacity-70">Phone Number</label>
              <input
                value={clientPhone}
                onChange={(e) => setClientPhone(e.target.value)}
                placeholder="(443) 555-1234"
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="mb-1 block text-[11px] font-semibold opacity-70">Date</label>
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-2.5 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div>
                <label className="mb-1 block text-[11px] font-semibold opacity-70">Time</label>
                <input
                  type="time"
                  value={time}
                  onChange={(e) => setTime(e.target.value)}
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-2.5 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold opacity-70">Meeting / Call Notes</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Coverage goal, best option to review..."
                className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
              />
            </div>
            <button
              type="submit"
              className="w-full rounded-full bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white shadow hover:bg-slate-800 dark:bg-white dark:text-slate-900"
            >
              Add to Calendar &amp; Tasks
            </button>
          </form>
        </GlassCard>

        {/* Agenda for Selected Day + Upcoming */}
        <GlassCard className="space-y-4 p-5 lg:col-span-2">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-sm font-bold">
              <CalendarIcon className="h-4 w-4 text-sky-500" />
              Schedule for {selectedDate}
            </div>
            <span className="text-xs opacity-60">{dayEvents.length} event(s)</span>
          </div>

          {dayEvents.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-6 text-center text-xs opacity-65 dark:border-white/15">
              No appointments scheduled for {selectedDate}.
            </div>
          ) : (
            <div className="space-y-2.5">
              {dayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-3 rounded-2xl border border-black/10 bg-white/50 p-3.5 text-xs dark:border-white/10 dark:bg-white/5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2 font-bold">
                      <User className="h-3.5 w-3.5 text-sky-500" />
                      {ev.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-3 opacity-70">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {(ev.dueDate || '').slice(11, 16) || 'Scheduled'}
                      </span>
                      {ev.notes && (
                        <span className="inline-flex items-center gap-1">
                          <Phone className="h-3 w-3" />
                          {ev.notes}
                        </span>
                      )}
                    </div>
                  </div>
                  {onDeleteTask && (
                    <button
                      type="button"
                      onClick={() => onDeleteTask(ev.id)}
                      className="rounded-lg bg-rose-500/15 p-1.5 text-rose-600 hover:bg-rose-500/25 dark:text-rose-300"
                      title="Delete appointment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}

          {upcoming.length > 0 && (
            <div className="pt-2">
              <div className="mb-2 text-[11px] font-semibold uppercase tracking-wide opacity-60">
                All Upcoming ({upcoming.length})
              </div>
              <div className="max-h-56 space-y-1.5 overflow-y-auto pr-1">
                {upcoming.map((ev) => (
                  <div
                    key={ev.id}
                    className="flex items-center justify-between rounded-xl border border-black/5 bg-white/35 px-3 py-2 text-xs dark:border-white/10 dark:bg-white/5"
                  >
                    <span className="font-medium">{ev.title}</span>
                    <span className="opacity-65">{(ev.dueDate || '').slice(0, 10)}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </GlassCard>
      </div>
    </div>
  );
}
