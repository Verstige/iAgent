import { useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Phone,
  Plus,
  Trash2,
  User,
  X,
} from 'lucide-react';
import type { CrmClient, CrmTask } from '../types';
import { GlassCard } from './GlassUI';

interface CalendarViewProps {
  agentId?: string;
  tasks: CrmTask[];
  clients: CrmClient[];
  onAddTask: (task: CrmTask) => void;
  onDeleteTask?: (id: string) => void;
  onToast?: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}

interface PublicBookingRow {
  id: string;
  client_name: string;
  client_phone: string;
  client_email: string;
  booking_date: string;
  booking_time: string;
  notes: string;
  status: string;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CalendarView({ agentId, tasks, clients, onAddTask, onDeleteTask, onToast }: CalendarViewProps) {
  const [todayIso] = useState(() => new Date().toISOString().slice(0, 10));
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [showModal, setShowModal] = useState(false);
  const [publicBookings, setPublicBookings] = useState<PublicBookingRow[]>([]);

  useEffect(() => {
    let active = true;
    fetch('/api/bookings', { credentials: 'include' })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && Array.isArray(d?.bookings)) setPublicBookings(d.bookings);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, []);

  const bookingUrl = agentId ? `${window.location.origin}/book/${encodeURIComponent(agentId)}` : '';

  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [date, setDate] = useState(todayIso);
  const [time, setTime] = useState('10:00');
  const [notes, setNotes] = useState('');

  const byDate = useMemo(() => {
    const map = new Map<string, CrmTask[]>();
    for (const t of tasks) {
      if (!t.dueDate || t.completed) continue;
      const d = t.dueDate.slice(0, 10);
      map.set(d, [...(map.get(d) || []), t]);
    }
    for (const b of publicBookings) {
      const d = (b.booking_date || '').slice(0, 10);
      if (!d) continue;
      map.set(d, [
        ...(map.get(d) || []),
        {
          id: `pub_${b.id}`,
          title: `Booked: ${b.client_name}`,
          dueDate: `${d}T${b.booking_time || '10:00'}:00`,
          completed: false,
          priority: 'high',
          category: 'call',
          notes: [b.client_phone, b.client_email, b.notes].filter(Boolean).join(' · '),
          createdAt: d,
        },
      ]);
    }
    return map;
  }, [tasks, publicBookings]);

  const monthLabel = useMemo(
    () => new Date(viewYear, viewMonth, 1).toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    [viewYear, viewMonth]
  );

  const calendarCells = useMemo(() => {
    const firstDay = new Date(viewYear, viewMonth, 1).getDay();
    const daysInMonth = new Date(viewYear, viewMonth + 1, 0).getDate();
    const cells: Array<{ iso: string | null; day: number | null }> = [];
    for (let i = 0; i < firstDay; i += 1) cells.push({ iso: null, day: null });
    for (let d = 1; d <= daysInMonth; d += 1) {
      const mm = String(viewMonth + 1).padStart(2, '0');
      const dd = String(d).padStart(2, '0');
      cells.push({ iso: `${viewYear}-${mm}-${dd}`, day: d });
    }
    return cells;
  }, [viewYear, viewMonth]);

  const dayEvents = useMemo(() => byDate.get(selectedDate) || [], [byDate, selectedDate]);

  const goPrevMonth = () => {
    if (viewMonth === 0) {
      setViewYear((y) => y - 1);
      setViewMonth(11);
    } else {
      setViewMonth((m) => m - 1);
    }
  };

  const goNextMonth = () => {
    if (viewMonth === 11) {
      setViewYear((y) => y + 1);
      setViewMonth(0);
    } else {
      setViewMonth((m) => m + 1);
    }
  };

  const handleSchedule = (e: React.FormEvent) => {
    e.preventDefault();
    const name = clientName.trim();
    if (!name || !date) return;

    const match = clients.find(
      (c) => c.name.toLowerCase() === name.toLowerCase() || (clientPhone && c.phone === clientPhone)
    );
    const newTask: CrmTask = {
      id: `appt-${Date.now()}`,
      clientId: match?.id,
      title: `Appointment: ${name}${time ? ` at ${time}` : ''}`,
      dueDate: `${date}T${time || '09:00'}:00`,
      completed: false,
      notes: [clientPhone ? `Phone: ${clientPhone}` : '', notes.trim()].filter(Boolean).join(' · '),
      priority: 'high',
      category: 'call',
      createdAt: new Date().toISOString(),
    };
    onAddTask(newTask);
    setSelectedDate(date);
    setClientName('');
    setClientPhone('');
    setNotes('');
    setShowModal(false);
    onToast?.('Appointment scheduled', `Added to Calendar & Tasks for ${name} (${date})`, 'success');
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Calendar</h1>
          <p className="mt-1 text-sm opacity-70">
            Click any day to view appointments and scheduled tasks.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDate(selectedDate);
            setShowModal(true);
          }}
          className="inline-flex items-center gap-1.5 rounded-full bg-sky-500 px-4 py-2 text-xs font-semibold text-white shadow hover:bg-sky-400 cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Schedule Appointment
        </button>
      </div>

      {bookingUrl && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-3 border border-emerald-400/20 bg-emerald-500/5 p-3.5 text-xs">
          <div className="min-w-0 flex-1">
            <div className="text-[12px] font-bold uppercase tracking-wider text-emerald-400">
              Your Public Booking Link
            </div>
            <div className="mt-0.5 truncate font-mono opacity-85">{bookingUrl}</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(bookingUrl);
                onToast?.('Booking link copied!', 'Share with any client to auto-book onto your calendar.', 'success');
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-3.5 py-1.5 font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Link
            </button>
            <a
              href={bookingUrl}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 rounded-full border border-white/15 bg-white/10 px-3 py-1.5 font-semibold hover:bg-white/20"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open
            </a>
          </div>
        </GlassCard>
      )}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-3">
        {/* Monthly Calendar Grid */}
        <GlassCard className="p-4 lg:col-span-2">
          <div className="mb-4 flex items-center justify-between">
            <h2 className="text-base font-bold">{monthLabel}</h2>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={goPrevMonth}
                className="rounded-xl border border-black/10 bg-white/50 p-1.5 hover:bg-white/80 dark:border-white/10 dark:bg-white/5"
                title="Previous month"
              >
                <ChevronLeft className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  const now = new Date();
                  setViewYear(now.getFullYear());
                  setViewMonth(now.getMonth());
                  setSelectedDate(todayIso);
                }}
                className="rounded-xl border border-black/10 bg-white/50 px-3 py-1 text-xs font-semibold hover:bg-white/80 dark:border-white/10 dark:bg-white/5"
              >
                Today
              </button>
              <button
                type="button"
                onClick={goNextMonth}
                className="rounded-xl border border-black/10 bg-white/50 p-1.5 hover:bg-white/80 dark:border-white/10 dark:bg-white/5"
                title="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[12px] font-semibold uppercase opacity-55">
            {WEEKDAYS.map((w) => (
              <div key={w} className="py-1">
                {w}
              </div>
            ))}
          </div>

          <div className="grid grid-cols-7 gap-1.5">
            {calendarCells.map((cell, idx) => {
              if (!cell.iso || !cell.day) {
                return <div key={`empty-${idx}`} className="min-h-[68px]" />;
              }
              const count = (byDate.get(cell.iso) || []).length;
              const isSelected = cell.iso === selectedDate;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso!)}
                  className={`flex min-h-[68px] flex-col items-start justify-between rounded-2xl border p-2 text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-sky-500 bg-[var(--bg-fill)] shadow-sm'
                      : isToday
                      ? 'border-emerald-500/50 bg-emerald-500/10'
                      : 'border-black/5 bg-white/40 hover:bg-white/75 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10'
                  }`}
                >
                  <span className={`text-xs font-bold ${isToday ? 'text-emerald-500' : ''}`}>
                    {cell.day}
                  </span>
                  {count > 0 && (
                    <span className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[12px] font-bold text-[var(--text-secondary)] dark:text-[var(--text-primary)]">
                      {count} {count === 1 ? 'item' : 'items'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </GlassCard>

        {/* Right-Side Day Window */}
        <GlassCard className="flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between border-b border-black/10 pb-3 dark:border-white/10">
            <div className="flex items-center gap-2 text-sm font-bold">
              <CalendarIcon className="h-4 w-4 text-[var(--text-secondary)]" />
              {selectedDate}
            </div>
            <span className="text-xs opacity-60">{dayEvents.length} scheduled</span>
          </div>

          {dayEvents.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-black/15 p-6 text-center text-xs opacity-65 dark:border-white/15">
              No appointments or tasks for this day.
              <button
                type="button"
                onClick={() => {
                  setDate(selectedDate);
                  setShowModal(true);
                }}
                className="mt-3 rounded-full bg-[var(--bg-fill)] px-3 py-1.5 text-[12px] font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] dark:text-[var(--text-primary)]"
              >
                + Add for {selectedDate}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 overflow-y-auto">
              {dayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-2 rounded-2xl border border-black/10 bg-white/50 p-3 text-xs dark:border-white/10 dark:bg-white/5"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-1.5 font-bold">
                      <User className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                      {ev.title}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 opacity-70">
                      <span className="inline-flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {(ev.dueDate || '').slice(11, 16) || 'All day'}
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
                      title="Delete"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </GlassCard>
      </div>

      {/* Pop-up Schedule Appointment Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-md">
          <div className="w-full max-w-md rounded-3xl border border-white/20 bg-white/90 p-5 shadow-2xl dark:bg-slate-900/95">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold">Schedule Appointment</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="rounded-full bg-black/5 p-1.5 hover:bg-black/10 dark:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleSchedule} className="space-y-3">
              <div>
                <label className="mb-1 block text-[12px] font-semibold opacity-70">Client Name</label>
                <input
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold opacity-70">Phone Number</label>
                <input
                  value={clientPhone}
                  onChange={(e) => setClientPhone(e.target.value)}
                  placeholder="(443) 555-1234"
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block text-[12px] font-semibold opacity-70">Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-black/10 bg-white/70 px-2.5 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-semibold opacity-70">Time</label>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full rounded-xl border border-black/10 bg-white/70 px-2.5 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                  />
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-semibold opacity-70">Meeting / Call Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Coverage goal, best option to review..."
                  className="w-full rounded-xl border border-black/10 bg-white/70 px-3 py-2 text-xs dark:border-white/15 dark:bg-white/10"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="rounded-full border border-black/10 px-4 py-2 text-xs font-semibold hover:bg-black/5 dark:border-white/15"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="rounded-full bg-sky-500 px-5 py-2 text-xs font-semibold text-white shadow hover:bg-sky-400"
                >
                  Save Appointment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
