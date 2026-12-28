import { APP_URL } from '../utils/appUrl';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Calendar as CalendarIcon,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  ExternalLink,
  Link2,
  Phone,
  Plus,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Unplug,
  User,
  X,
} from 'lucide-react';
import type { CrmClient, CrmTask } from '../types';
import { GlassCard } from './GlassUI';

interface CalendarViewProps {
  agentId?: string;
  tasks: CrmTask[];
  clients: CrmClient[];
  isCloud?: boolean;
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
  duration_min?: number;
  notes: string;
  status: string;
  sync_status?: string;
  google_event_url?: string;
}

interface GoogleEventRow {
  id: string;
  eventId?: string;
  title: string;
  start: string;
  end?: string;
  allDay?: boolean;
  location?: string;
  url?: string;
  calendar?: string;
  source?: string;
  editable?: boolean;
}

interface CalendarStatus {
  configured: boolean;
  connected: boolean;
  provider: 'composio' | 'google_direct' | null;
  composio?: {
    configured: boolean;
    connected: boolean;
    accountEmail: string;
    missingEnv: string[];
    scopeSummary: string;
    lastSyncedAt: string | null;
  };
  capabilities?: {
    read: boolean;
    write: boolean;
    freeBusy: boolean;
  };
}

interface AvailabilitySlot {
  time: string;
  available: boolean;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

export function CalendarView({
  agentId,
  tasks,
  clients,
  isCloud = true,
  onAddTask,
  onDeleteTask,
  onToast,
}: CalendarViewProps) {
  const [todayIso] = useState(() => new Date().toISOString().slice(0, 10));
  const [viewYear, setViewYear] = useState(() => new Date().getFullYear());
  const [viewMonth, setViewMonth] = useState(() => new Date().getMonth());
  const [selectedDate, setSelectedDate] = useState(todayIso);
  const [showModal, setShowModal] = useState(false);
  const [showSetupModal, setShowSetupModal] = useState(false);

  const [publicBookings, setPublicBookings] = useState<PublicBookingRow[]>([]);
  const [googleEvents, setGoogleEvents] = useState<GoogleEventRow[]>([]);
  const [calStatus, setCalStatus] = useState<CalendarStatus | null>(null);
  const [availability, setAvailability] = useState<AvailabilitySlot[]>([]);
  const [syncing, setSyncing] = useState(false);
  const [connecting, setConnecting] = useState(false);

  const [clientName, setClientName] = useState('');
  const [clientPhone, setClientPhone] = useState('');
  const [clientEmail, setClientEmail] = useState('');
  const [date, setDate] = useState(todayIso);
  const [time, setTime] = useState('10:00');
  const [durationMin, setDurationMin] = useState(30);
  const [notes, setNotes] = useState('');
  const [syncToGoogle, setSyncToGoogle] = useState(true);
  const [saving, setSaving] = useState(false);

  // Surface OAuth callback toast once
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const calParam = params.get('calendar');
    if (calParam === 'connected') {
      onToast?.('Google Calendar connected', 'Two-way booking sync and availability checks are now active.', 'success');
    } else if (calParam === 'denied') {
      onToast?.('Calendar connection cancelled', 'You can connect anytime from the Calendar bar.', 'warning');
    } else if (calParam === 'error' || calParam === 'unavailable') {
      onToast?.('Could not connect Google Calendar', 'Check Composio configuration and try again.', 'danger');
    }
    if (calParam) {
      params.delete('calendar');
      const next = `${window.location.pathname}${params.toString() ? `?${params.toString()}` : ''}`;
      window.history.replaceState({}, '', next);
    }
  }, [onToast]);

  const loadBookings = useCallback(async () => {
    if (!isCloud) return;
    try {
      const r = await fetch('/api/bookings', { credentials: 'include' });
      const d = r.ok ? await r.json() : null;
      if (Array.isArray(d?.bookings)) setPublicBookings(d.bookings);
    } catch {
      // ignore offline
    }
  }, [isCloud]);

  const loadCalendarStatusAndEvents = useCallback(async () => {
    if (!isCloud) return;
    setSyncing(true);
    try {
      const sRes = await fetch('/api/calendar/status', { credentials: 'include' });
      const sData = sRes.ok ? await sRes.json() : null;
      if (sData) {
        setCalStatus(sData);
        if (sData.connected) {
          const eRes = await fetch('/api/calendar/events', { credentials: 'include' });
          const eData = eRes.ok ? await eRes.json() : null;
          if (Array.isArray(eData?.events)) setGoogleEvents(eData.events);
        } else {
          setGoogleEvents([]);
        }
      }
    } catch {
      // ignore
    } finally {
      setSyncing(false);
    }
  }, [isCloud]);

  useEffect(() => {
    void loadBookings();
    void loadCalendarStatusAndEvents();
  }, [loadBookings, loadCalendarStatusAndEvents]);

  useEffect(() => {
    if (!isCloud) return;
    let active = true;
    fetch(`/api/calendar/availability?date=${encodeURIComponent(selectedDate)}&duration=30`, {
      credentials: 'include',
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (active && Array.isArray(d?.slots)) setAvailability(d.slots);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [isCloud, selectedDate, publicBookings, googleEvents]);

  const handleConnectComposio = async () => {
    if (!isCloud || connecting) return;
    setConnecting(true);
    try {
      const r = await fetch('/api/calendar/composio/connect', {
        method: 'POST',
        credentials: 'include',
      });
      const d = await r.json();
      if (!r.ok || !d.url) {
        setShowSetupModal(true);
        throw new Error(d.error || 'Google Calendar setup is required.');
      }
      window.location.assign(d.url);
    } catch (err) {
      onToast?.('Calendar setup needed', err instanceof Error ? err.message : undefined, 'warning');
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!isCloud) return;
    try {
      await fetch('/api/calendar/connection', { method: 'DELETE', credentials: 'include' });
      setGoogleEvents([]);
      await loadCalendarStatusAndEvents();
      onToast?.('Google Calendar disconnected', 'Access revoked and local connection cleared.', 'info');
    } catch {
      onToast?.('Disconnect failed', 'Please try again.', 'danger');
    }
  };

  const handleDeleteBooking = async (bookingId: string) => {
    if (!isCloud) return;
    try {
      const r = await fetch(`/api/calendar/events/${encodeURIComponent(bookingId)}`, {
        method: 'DELETE',
        credentials: 'include',
      });
      if (r.ok) {
        setPublicBookings((prev) => prev.filter((b) => b.id !== bookingId));
        onToast?.('Appointment cancelled', 'Removed locally and from Google Calendar if synced.', 'info');
        void loadCalendarStatusAndEvents();
      }
    } catch {
      onToast?.('Could not cancel appointment', undefined, 'danger');
    }
  };

  const bookingUrl = agentId ? `${APP_URL}/book/${encodeURIComponent(agentId)}` : '';

  type CalendarItem = {
    id: string;
    rawId: string;
    title: string;
    timeLabel: string;
    notes: string;
    source: 'task' | 'booking' | 'google';
    syncStatus?: string;
    url?: string;
  };

  const byDate = useMemo(() => {
    const map = new Map<string, CalendarItem[]>();
    const add = (day: string, item: CalendarItem) => {
      map.set(day, [...(map.get(day) || []), item]);
    };
    for (const t of tasks) {
      if (!t.dueDate || t.completed) continue;
      add(t.dueDate.slice(0, 10), {
        id: `task:${t.id}`,
        rawId: t.id,
        title: t.title,
        timeLabel: (t.dueDate || '').slice(11, 16) || 'All day',
        notes: t.notes || '',
        source: 'task',
      });
    }
    for (const b of publicBookings) {
      const d = (b.booking_date || '').slice(0, 10);
      if (!d) continue;
      add(d, {
        id: `pub:${b.id}`,
        rawId: b.id,
        title: `Booked: ${b.client_name}`,
        timeLabel: b.booking_time || '10:00',
        notes: [b.client_phone, b.client_email, b.notes].filter(Boolean).join(' · '),
        source: 'booking',
        syncStatus: b.sync_status,
        url: b.google_event_url || undefined,
      });
    }
    for (const g of googleEvents) {
      const d = (g.start || '').slice(0, 10);
      if (!d) continue;
      add(d, {
        id: `gcal:${g.id}`,
        rawId: g.eventId || g.id,
        title: g.title,
        timeLabel: g.allDay ? 'All day' : new Date(g.start).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }),
        notes: [g.calendar, g.location].filter(Boolean).join(' · '),
        source: 'google',
        url: g.url,
      });
    }
    return map;
  }, [tasks, publicBookings, googleEvents]);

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

  const handleSchedule = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = clientName.trim();
    if (!name || !date || saving) return;

    setSaving(true);
    try {
      if (isCloud) {
        const r = await fetch('/api/calendar/events', {
          method: 'POST',
          credentials: 'include',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientName: name,
            clientPhone: clientPhone.trim(),
            clientEmail: clientEmail.trim(),
            date,
            time,
            durationMin,
            notes: notes.trim(),
            syncToGoogle,
          }),
        });
        const d = await r.json();
        if (!r.ok) throw new Error(d.error || 'Could not schedule appointment.');
        if (d.booking) setPublicBookings((prev) => [d.booking, ...prev]);
        onToast?.(
          d.googleSync?.synced ? 'Booked & synced to Google Calendar' : 'Appointment scheduled',
          `${name} · ${date} at ${time}`,
          'success'
        );
        if (d.googleSync?.synced) void loadCalendarStatusAndEvents();
      } else {
        const match = clients.find(
          (c) => c.name.toLowerCase() === name.toLowerCase() || (clientPhone && c.phone === clientPhone)
        );
        onAddTask({
          id: `appt-${Date.now()}`,
          clientId: match?.id,
          title: `Appointment: ${name}${time ? ` at ${time}` : ''}`,
          dueDate: `${date}T${time || '09:00'}:00`,
          completed: false,
          notes: [clientPhone ? `Phone: ${clientPhone}` : '', notes.trim()].filter(Boolean).join(' · '),
          priority: 'high',
          category: 'call',
          createdAt: new Date().toISOString(),
        });
        onToast?.('Appointment scheduled', `Added for ${name} (${date})`, 'success');
      }
      setSelectedDate(date);
      setClientName('');
      setClientPhone('');
      setClientEmail('');
      setNotes('');
      setShowModal(false);
    } catch (err) {
      onToast?.('Could not schedule', err instanceof Error ? err.message : undefined, 'danger');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 animate-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="type-title-1">Calendar</h1>
          <p className="mt-1 text-[13.5px] text-[var(--text-muted)]">
            Two-way Google Calendar sync via Composio, real availability checks, and public bookings.
          </p>
        </div>
        <button
          type="button"
          onClick={() => {
            setDate(selectedDate);
            setShowModal(true);
          }}
          className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
        >
          <Plus className="h-4 w-4" />
          Schedule Appointment
        </button>
      </div>

      {/* Google Calendar (Composio) Connection Bar */}
      <GlassCard className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className={`flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl ${
              calStatus?.connected ? 'bg-[var(--status-ok-bg)] text-[var(--status-ok)]' : 'bg-[var(--bg-fill)] text-[var(--text-secondary)]'
            }`}
          >
            {calStatus?.connected ? <CheckCircle2 className="h-5 w-5" /> : <CalendarIcon className="h-5 w-5" />}
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                Google Calendar
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
                  calStatus?.connected
                    ? 'pill-ok'
                    : calStatus?.configured
                      ? 'pill-neutral'
                      : 'pill-depends'
                }`}
              >
                {calStatus?.connected
                  ? calStatus.provider === 'composio'
                    ? 'Connected via Composio (Two-Way)'
                    : 'Connected via Google (Read-Only)'
                  : !isCloud
                    ? 'Demo Mode'
                    : calStatus?.configured
                      ? 'Not connected'
                      : 'Setup required'}
              </span>
            </div>
            <p className="mt-0.5 text-[12px] text-[var(--text-muted)]">
              {calStatus?.connected
                ? `${calStatus.composio?.accountEmail ? `${calStatus.composio.accountEmail} · ` : ''}${googleEvents.length} synced event${googleEvents.length === 1 ? '' : 's'} · Booking sync & availability active.`
                : 'Connect your personal Google Calendar with per-user OAuth via Composio — tokens stay server-side.'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {calStatus?.connected ? (
            <>
              <button
                type="button"
                onClick={() => void loadCalendarStatusAndEvents()}
                className="glass-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`} />
                Sync
              </button>
              <button
                type="button"
                onClick={() => void handleDisconnect()}
                className="inline-flex items-center gap-1.5 rounded-full border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3.5 py-1.5 text-xs font-semibold text-[var(--status-danger)] cursor-pointer"
              >
                <Unplug className="h-3.5 w-3.5" />
                Disconnect
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={() => setShowSetupModal(true)}
                className="glass-btn rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
              >
                Setup guide
              </button>
              <button
                type="button"
                disabled={connecting || !isCloud}
                onClick={() => void handleConnectComposio()}
                className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer disabled:opacity-45"
              >
                <Link2 className="h-3.5 w-3.5" />
                {connecting ? 'Opening…' : 'Connect Google Calendar'}
              </button>
            </>
          )}
        </div>
      </GlassCard>

      {bookingUrl && (
        <GlassCard className="flex flex-wrap items-center justify-between gap-3 border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-3.5 text-xs">
          <div className="min-w-0 flex-1">
            <div className="text-[11px] font-bold uppercase tracking-wider text-[var(--status-ok)]">
              Your Public Booking Link
            </div>
            <div className="mt-0.5 truncate font-mono text-[var(--text-primary)]">{bookingUrl}</div>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                void navigator.clipboard?.writeText(bookingUrl);
                onToast?.('Booking link copied!', 'Share with clients to auto-book into your calendar.', 'success');
              }}
              className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 font-semibold cursor-pointer"
            >
              <Copy className="h-3.5 w-3.5" />
              Copy Link
            </button>
            <a
              href={bookingUrl}
              target="_blank"
              rel="noreferrer"
              className="glass-btn inline-flex items-center gap-1 rounded-full px-3 py-1.5 font-semibold"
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
                className="glass-btn rounded-xl p-1.5 cursor-pointer"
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
                className="glass-btn rounded-xl px-3 py-1 text-xs font-semibold cursor-pointer"
              >
                Today
              </button>
              <button
                type="button"
                onClick={goNextMonth}
                className="glass-btn rounded-xl p-1.5 cursor-pointer"
                title="Next month"
              >
                <ChevronRight className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="mb-2 grid grid-cols-7 gap-1 text-center text-[11.5px] font-semibold uppercase text-[var(--text-muted)]">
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
              const items = byDate.get(cell.iso) || [];
              const count = items.length;
              const isSelected = cell.iso === selectedDate;
              const isToday = cell.iso === todayIso;
              return (
                <button
                  key={cell.iso}
                  type="button"
                  onClick={() => setSelectedDate(cell.iso!)}
                  className={`flex min-h-[68px] flex-col items-start justify-between rounded-2xl border p-2 text-left transition cursor-pointer ${
                    isSelected
                      ? 'border-[var(--accent)] bg-[var(--bg-fill-hover)] shadow-sm'
                      : isToday
                        ? 'border-[var(--status-ok-border)] bg-[var(--status-ok-bg)]'
                        : 'border-[var(--divider)] bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)]'
                  }`}
                >
                  <span className={`text-xs font-bold ${isToday ? 'text-[var(--status-ok)]' : ''}`}>
                    {cell.day}
                  </span>
                  {count > 0 && (
                    <span className="rounded-full bg-[var(--glass-bg-elevated)] px-2 py-0.5 text-[10.5px] font-semibold tabular-nums text-[var(--text-primary)]">
                      {count} {count === 1 ? 'item' : 'items'}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </GlassCard>

        {/* Right-Side Day Window + Availability */}
        <GlassCard className="flex flex-col gap-3 p-5">
          <div className="flex items-center justify-between border-b border-[var(--divider)] pb-3">
            <div className="flex items-center gap-2 text-sm font-bold">
              <CalendarIcon className="h-4 w-4 text-[var(--text-secondary)]" />
              {selectedDate}
            </div>
            <span className="text-xs text-[var(--text-muted)]">{dayEvents.length} scheduled</span>
          </div>

          {availability.length > 0 && (
            <div className="space-y-1.5 border-b border-[var(--divider)] pb-3">
              <p className="text-[11px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                Open Slots {calStatus?.capabilities?.freeBusy ? '(Google Live)' : '(Local)'}
              </p>
              <div className="flex flex-wrap gap-1.5">
                {availability.map((s) => (
                  <button
                    key={s.time}
                    type="button"
                    disabled={!s.available}
                    onClick={() => {
                      setDate(selectedDate);
                      setTime(s.time);
                      setShowModal(true);
                    }}
                    className={`rounded-full px-2.5 py-1 text-[11px] font-medium tabular-nums transition ${
                      s.available
                        ? 'border border-[var(--divider)] bg-[var(--bg-fill)] text-[var(--text-primary)] hover:bg-[var(--bg-fill-hover)] cursor-pointer'
                        : 'bg-[var(--bg-fill)] text-[var(--text-muted)] line-through opacity-45 cursor-not-allowed'
                    }`}
                  >
                    {s.time}
                  </button>
                ))}
              </div>
            </div>
          )}

          {dayEvents.length === 0 ? (
            <div className="flex flex-1 flex-col items-center justify-center rounded-2xl border border-dashed border-[var(--divider)] p-6 text-center text-xs text-[var(--text-muted)]">
              No appointments or tasks for this day.
              <button
                type="button"
                onClick={() => {
                  setDate(selectedDate);
                  setShowModal(true);
                }}
                className="glass-btn mt-3 rounded-full px-3 py-1.5 text-[12px] font-semibold cursor-pointer"
              >
                + Add for {selectedDate}
              </button>
            </div>
          ) : (
            <div className="space-y-2.5 overflow-y-auto">
              {dayEvents.map((ev) => (
                <div
                  key={ev.id}
                  className="flex items-start justify-between gap-2 rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] p-3 text-xs"
                >
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 font-semibold text-[var(--text-primary)]">
                      <User className="h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" />
                      {ev.url ? (
                        <a href={ev.url} target="_blank" rel="noreferrer" className="hover:underline">
                          {ev.title} ↗
                        </a>
                      ) : (
                        <span>{ev.title}</span>
                      )}
                    </div>
                    <div className="flex flex-wrap items-center gap-2 text-[var(--text-muted)]">
                      <span className="inline-flex items-center gap-1 tabular-nums">
                        <Clock className="h-3 w-3" />
                        {ev.timeLabel}
                      </span>
                      <span className="rounded-full bg-[var(--glass-bg-elevated)] px-2 py-0.5 text-[10px] font-medium capitalize">
                        {ev.source === 'google'
                          ? 'Google'
                          : ev.source === 'booking'
                            ? ev.syncStatus === 'synced'
                              ? 'Synced'
                              : 'Booking'
                            : 'Task'}
                      </span>
                    </div>
                    {ev.notes && (
                      <div className="flex items-center gap-1 text-[var(--text-muted)] truncate">
                        <Phone className="h-3 w-3 shrink-0" />
                        <span className="truncate">{ev.notes}</span>
                      </div>
                    )}
                  </div>
                  {ev.source === 'booking' && (
                    <button
                      type="button"
                      onClick={() => void handleDeleteBooking(ev.rawId)}
                      className="rounded-lg bg-[var(--status-danger-bg)] p-1.5 text-[var(--status-danger)] hover:opacity-85 cursor-pointer"
                      title="Cancel appointment"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  )}
                  {ev.source === 'task' && onDeleteTask && (
                    <button
                      type="button"
                      onClick={() => onDeleteTask(ev.rawId)}
                      className="rounded-lg bg-[var(--status-danger-bg)] p-1.5 text-[var(--status-danger)] hover:opacity-85 cursor-pointer"
                      title="Delete task"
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

      {/* Schedule Appointment Modal */}
      {showModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowModal(false);
          }}
        >
          <div className="glass-elevated w-full max-w-md rounded-[24px] p-5 shadow-2xl">
            <div className="mb-4 flex items-center justify-between">
              <h3 className="text-base font-bold">Schedule Appointment</h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSchedule(e)} className="space-y-3">
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Client Name</label>
                <input
                  required
                  value={clientName}
                  onChange={(e) => setClientName(e.target.value)}
                  placeholder="Jane Doe"
                  className="glass-input"
                />
              </div>
              <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Phone</label>
                  <input
                    value={clientPhone}
                    onChange={(e) => setClientPhone(e.target.value)}
                    placeholder="(443) 555-1234"
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Email (for invite)</label>
                  <input
                    type="email"
                    value={clientEmail}
                    onChange={(e) => setClientEmail(e.target.value)}
                    placeholder="jane@example.com"
                    className="glass-input"
                  />
                </div>
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Time</label>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Minutes</label>
                  <select
                    value={durationMin}
                    onChange={(e) => setDurationMin(Number(e.target.value))}
                    className="glass-input"
                  >
                    <option value={15}>15m</option>
                    <option value={30}>30m</option>
                    <option value={45}>45m</option>
                    <option value={60}>60m</option>
                  </select>
                </div>
              </div>
              <div>
                <label className="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">Meeting / Call Notes</label>
                <textarea
                  rows={2}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Coverage goal, best option to review..."
                  className="glass-input resize-none"
                />
              </div>
              {calStatus?.capabilities?.write && (
                <label className="flex items-center gap-2 text-[12.5px] text-[var(--text-secondary)]">
                  <input
                    type="checkbox"
                    checked={syncToGoogle}
                    onChange={(e) => setSyncToGoogle(e.target.checked)}
                  />
                  Push to my Google Calendar automatically (two-way sync)
                </label>
              )}
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="glass-btn rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="primary-glass-btn rounded-full px-5 py-2 text-xs font-semibold cursor-pointer disabled:opacity-45"
                >
                  {saving ? 'Saving…' : 'Save Appointment'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Setup Guide Modal */}
      {showSetupModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-md"
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowSetupModal(false);
          }}
        >
          <div className="glass-elevated w-full max-w-lg rounded-[24px] p-5 shadow-2xl space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2.5">
                <ShieldCheck className="h-5 w-5 text-[var(--status-ok)]" />
                <h3 className="text-base font-bold">Connect Google Calendar via Composio</h3>
              </div>
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[var(--bg-fill)] cursor-pointer"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <ol className="space-y-2.5 text-[12.5px] text-[var(--text-secondary)]">
              <li className="rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] p-3">
                <p className="font-semibold text-[var(--text-primary)]">1. Server Environment Variables (Admin)</p>
                <p className="mt-1">
                  Configure <code className="rounded bg-[var(--glass-bg-elevated)] px-1 font-mono text-[11.5px]">COMPOSIO_API_KEY</code> and{' '}
                  <code className="rounded bg-[var(--glass-bg-elevated)] px-1 font-mono text-[11.5px]">COMPOSIO_GCAL_AUTH_CONFIG_ID</code> on Railway.
                </p>
              </li>
              <li className="rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] p-3">
                <p className="font-semibold text-[var(--text-primary)]">2. Least-Privilege Scopes</p>
                <p className="mt-1">
                  Requests <code className="font-mono text-[11.5px]">calendar.readonly</code> and <code className="font-mono text-[11.5px]">calendar.events</code> for reading availability and two-way booking sync. Tokens never reach the browser.
                </p>
              </li>
              <li className="rounded-xl border border-[var(--divider)] bg-[var(--bg-fill)] p-3">
                <p className="font-semibold text-[var(--text-primary)]">3. Authorize Your Personal Account</p>
                <p className="mt-1">
                  Each agent connects their own Google Calendar privately from this page and can revoke access anytime with one click.
                </p>
              </li>
            </ol>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowSetupModal(false)}
                className="glass-btn rounded-full px-4 py-1.5 text-xs font-semibold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
