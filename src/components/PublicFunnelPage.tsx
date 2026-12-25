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
    <div
      className="min-h-screen flex items-center justify-center p-4 text-slate-100"
      style={{
        background:
          'radial-gradient(circle at 20% 10%, rgba(16,185,129,0.24), transparent 42%), radial-gradient(circle at 80% 90%, rgba(5,150,105,0.16), transparent 45%), linear-gradient(180deg, #050d0a 0%, #071410 100%)',
      }}
    >
      <div className="w-full max-w-lg rounded-3xl border border-emerald-400/25 bg-[#06110d]/95 p-6 sm:p-7 shadow-2xl backdrop-blur-2xl">
        <div className="mb-5 flex items-center gap-3">
          <img src="/brand/iagent-mark-v4.svg" alt="iAgent" className="h-10 w-10 rounded-xl" />
          <div>
            <div className="text-base font-bold text-white">{agent?.agencyName || 'Vithena Financial'}</div>
            <div className="text-[11.5px] font-medium text-emerald-400">
              {mode === 'book' ? 'Schedule Your Free Coverage Review' : '60-Second Life Insurance Quote Check'}
            </div>
          </div>
        </div>

        {agentError ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-500/10 p-5 text-center text-sm text-rose-200">
            {agentError}
          </div>
        ) : done ? (
          <div className="space-y-4 py-6 text-center">
            <CheckCircle2 className="mx-auto h-14 w-14 text-emerald-400" />
            <h2 className="text-2xl font-bold text-white">
              {mode === 'book' ? 'Appointment Confirmed!' : 'Quote Request Received!'}
            </h2>
            <p className="text-sm text-white/75">
              {agent?.name || 'Your advisor'} will call you at <strong>{phone}</strong>.
            </p>
            {mode === 'book' && (
              <div className="mx-auto max-w-xs rounded-2xl border border-emerald-400/25 bg-emerald-500/10 p-4 text-xs text-emerald-100 space-y-1">
                <div className="font-bold text-emerald-300">Booking Summary</div>
                <div>Date: {date}</div>
                <div>Time: {TIME_SLOTS.find((s) => s.value === time)?.label || time}</div>
                <div>Advisor: {agent?.name || 'Licensed Advisor'}</div>
              </div>
            )}
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3.5 text-xs">
            <h1 className="text-xl sm:text-2xl font-bold text-white">
              {mode === 'book'
                ? `Book a Call with ${agent?.name || 'Your Advisor'}`
                : 'Check Your Protection Options'}
            </h1>
            {err && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-rose-200">
                {err}
              </div>
            )}
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              <div>
                <label className="mb-1 block font-semibold text-white/75">Full Name</label>
                <input
                  required
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Jane Doe"
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-white"
                />
              </div>
              <div>
                <label className="mb-1 block font-semibold text-white/75">Mobile Phone</label>
                <input
                  required
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="(443) 555-1234"
                  className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-white"
                />
              </div>
            </div>
            <div>
              <label className="mb-1 block font-semibold text-white/75">Email (Optional)</label>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="jane@example.com"
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-white"
              />
            </div>

            {mode === 'book' ? (
              <div className="space-y-3">
                <div>
                  <label className="mb-1 block font-semibold text-white/75">Preferred Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1.5 flex items-center gap-1.5 font-semibold text-white/75">
                    <Clock className="h-3.5 w-3.5 text-emerald-400" />
                    Select a Time Slot
                  </label>
                  <div className="grid grid-cols-4 gap-1.5">
                    {TIME_SLOTS.map((slot) => (
                      <button
                        key={slot.value}
                        type="button"
                        onClick={() => setTime(slot.value)}
                        className={`rounded-xl border px-2 py-2 text-[11px] font-semibold transition cursor-pointer ${
                          time === slot.value
                            ? 'border-emerald-400 bg-emerald-500 text-slate-950'
                            : 'border-white/15 bg-white/5 text-white/80 hover:bg-white/10'
                        }`}
                      >
                        {slot.label}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="mb-1 block font-semibold text-white/75">State</label>
                  <input
                    value={stateCode}
                    onChange={(e) => setStateCode(e.target.value.toUpperCase().slice(0, 2))}
                    placeholder="MD"
                    className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-white/75">Coverage Goal</label>
                  <select
                    value={goal}
                    onChange={(e) => setGoal(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-slate-900 px-2.5 py-2.5 text-white"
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
              <label className="mb-1 block font-semibold text-white/75">Notes (Optional)</label>
              <textarea
                rows={2}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Best time to reach you or questions..."
                className="w-full rounded-xl border border-white/15 bg-white/10 px-3 py-2 text-white"
              />
            </div>

            <button
              type="submit"
              disabled={submitting}
              className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 shadow-[0_0_24px_rgba(16,185,129,0.35)] hover:bg-emerald-400 disabled:opacity-50 cursor-pointer"
            >
              <Calendar className="h-4 w-4" />
              {submitting ? 'Submitting…' : mode === 'book' ? 'Confirm Appointment' : 'Check My Options'}
            </button>
            <div className="flex items-center justify-center gap-1.5 pt-1 text-[10.5px] text-white/50">
              <ShieldCheck className="h-3.5 w-3.5 text-emerald-400" />
              By submitting, you agree to be contacted by phone or text about your request.
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
