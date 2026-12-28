import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, Clock, ShieldCheck } from 'lucide-react';

interface PublicFunnelPageProps {
  mode: 'book' | 'quote';
  agentId: string;
}

const TIME_SLOTS = [
  { value: '09:00', label: '9:00 AM' },
  { value: '10:00', label: '10:00 AM' },
  { value: '11:30', label: '11:30 AM' },
  { value: '13:00', label: '1:00 PM' },
  { value: '14:30', label: '2:30 PM' },
  { value: '16:00', label: '4:00 PM' },
  { value: '17:30', label: '5:30 PM' },
  { value: '19:00', label: '7:00 PM' },
];

export function PublicFunnelPage({ mode, agentId }: PublicFunnelPageProps) {
  const [agent, setAgent] = useState<{ id: string; name: string; agencyName: string } | null>(null);
  const [agentError, setAgentError] = useState('');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [stateCode, setStateCode] = useState('');
  const [goal, setGoal] = useState('final_expense');
  const [date, setDate] = useState(() => new Date(Date.now() + 86400000).toISOString().slice(0, 10));
  const [time, setTime] = useState('10:00');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [err, setErr] = useState('');
  const [busySlots, setBusySlots] = useState<Set<string>>(() => new Set());

  useEffect(() => {
    let active = true;
    fetch(`/api/public/agent/${encodeURIComponent(agentId)}`)
      .then(async (r) => {
        const d = await r.json().catch(() => ({}));
        if (!active) return;
        if (!r.ok) {
          setAgentError(d.error || 'This booking link could not be found.');
          return;
        }
        setAgent({ id: d.id, name: d.name, agencyName: d.agencyName || 'Vithena Financial' });
      })
      .catch(() => {
        if (active) setAgentError('Unable to reach server. Please try again in a moment.');
      });
    return () => {
      active = false;
    };
  }, [agentId]);

  useEffect(() => {
    if (mode !== 'book' || !date) return;
    const targetId = agent?.id || agentId;
    let active = true;
    fetch(`/api/public/availability/${encodeURIComponent(targetId)}?date=${encodeURIComponent(date)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (!active || !Array.isArray(d?.slots)) return;
        const busy = new Set<string>(
          d.slots.filter((s: { time: string; available: boolean }) => !s.available).map((s: { time: string }) => s.time)
        );
        setBusySlots(busy);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [mode, date, agent?.id, agentId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr('');
    try {
      const targetId = agent?.id || agentId;
      const endpoint =
        mode === 'book'
          ? `/api/public/book/${encodeURIComponent(targetId)}`
          : `/api/intake/webhook/${encodeURIComponent(targetId)}`;
      const body =
        mode === 'book'
          ? { name, phone, email, date, time, notes }
          : { name, phone, email, state: stateCode, goal, source: 'quote_funnel', notes };
      const r = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || 'Could not submit request.');
      setDone(true);
    } catch (error) {
      setErr(error instanceof Error ? error.message : 'Something went wrong.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4 bg-[var(--bg-base)] text-[var(--text-primary)]">
      <div className="ambient-canvas" aria-hidden="true" />
      <div className="relative z-10 w-full max-w-lg glass-strong rounded-[24px] p-6 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <img src="/brand/iagent-mark-v4.svg" alt="iAgent" className="h-10 w-10 rounded-[11px]" />
          <div>
            <div className="text-[16px] font-semibold text-[var(--text-primary)]">{agent?.agencyName || 'Vithena Financial'}</div>
            <div className="text-[12.5px] font-medium text-[var(--text-muted)]">
              {mode === 'book' ? 'Schedule your free coverage review' : '60-second life insurance quote check'}
            </div>
          </div>
        </div>

        {agentError ? (
          <div className="rounded-[16px] pill-decline p-5 text-center text-[13.5px]">
            {agentError}
          </div>
        ) : done ? (
          <div className="space-y-4 py-6 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-[var(--status-ok)]" />
            <h2 className="type-title-1">
              {mode === 'book' ? 'Appointment confirmed' : 'Quote request received'}
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)]">
              {agent?.name || 'Your advisor'} will call you at <strong className="text-[var(--text-primary)]">{phone}</strong>.
            </p>
            {mode === 'book' && (
              <div className="mx-auto max-w-xs rounded-[16px] bg-[var(--bg-fill)] p-4 text-[13px] text-[var(--text-secondary)] space-y-1">
                <div className="font-semibold text-[var(--text-primary)]">Booking summary</div>
                <div>Date: {date}</div>
                <div>Time: {TIME_SLOTS.find((s) => s.value === time)?.label || time}</div>
                <div>Advisor: {agent?.name || 'Licensed Advisor'}</div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-4">
            <div>
              <h1 className="type-title-1">
                {mode === 'book'
                  ? `Book a Call with ${agent?.name || 'Your Advisor'}`
                  : 'Check Your Protection Options'}
              </h1>
              <p className="mt-1 text-[13.5px] text-[var(--text-secondary)]">
                {mode === 'book'
                  ? 'Pick a convenient date and time for a brief coverage review.'
                  : 'Share a few basics and we will reach out with tailored options.'}
              </p>
            </div>
            {err && (
              <div className="rounded-[12px] pill-decline px-3.5 py-2.5 text-[13px]" role="alert">
                {err}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  className="glass-input"
                />
              </div>
              <div>
                <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">Mobile Phone</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(443) 555-1234"
                  className="glass-input"
                />
              </div>
            </div>
            <div>
              <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">Email (Optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jane@example.com"
                className="glass-input"
              />
            </div>

            {mode === 'book' ? (
              <div className="space-y-3.5">
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">Preferred Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="mb-2 flex items-center gap-1.5 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    <Clock className="h-3.5 w-3.5 text-[var(--text-muted)]" />
                    Select a Time Slot
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {TIME_SLOTS.map((slot) => {
                      const isBusy = busySlots.has(slot.value);
                      return (
                        <button
                          key={slot.value}
                          type="button"
                          disabled={isBusy}
                          onClick={() => setTime(slot.value)}
                          className={`rounded-[11px] border px-2 py-2.5 text-[12.5px] font-medium transition tabular-nums ${
                            isBusy
                              ? 'bg-[var(--bg-fill)] text-[var(--text-muted)] border-[var(--divider)] line-through opacity-45 cursor-not-allowed'
                              : time === slot.value
                                ? 'bg-[var(--accent)] text-[var(--accent-fg)] border-transparent shadow-sm cursor-pointer'
                                : 'bg-[var(--bg-fill)] text-[var(--text-secondary)] border-[var(--divider)] hover:bg-[var(--bg-fill-hover)] hover:text-[var(--text-primary)] cursor-pointer'
                          }`}
                        >
                          {slot.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">State</label>
                  <input
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value.toUpperCase().slice(0, 2))}
                    placeholder="MD"
                    className="glass-input"
                  />
                </div>
                <div>
                  <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">Coverage Goal</label>
                  <select
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    className="glass-input"
                  >
                    <option value="final_expense">Final Expense</option>
                    <option value="mortgage_protection">Mortgage Protection</option>
                    <option value="level_term">Term Life</option>
                    <option value="iul_cash_value">IUL / Cash Value</option>
                  </select>
                </div>
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-[12.5px] font-medium text-[var(--text-secondary)]">Notes (Optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Best time to reach you or questions…"
                className="glass-input resize-none"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="primary-glass-btn mt-2 inline-flex w-full items-center justify-center gap-2 rounded-full px-5 h-11 text-[14px] font-medium disabled:opacity-45 cursor-pointer"
            >
              <Calendar className="h-4 w-4" />
              {submitting ? 'Submitting…' : mode === 'book' ? 'Confirm Appointment' : 'Check My Options'}
            </button>
            <div className="flex items-center justify-center gap-1.5 pt-1 text-[12px] text-[var(--text-muted)] text-center">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[var(--status-ok)]" />
              By submitting, you agree to be contacted by phone or text about your request.
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
