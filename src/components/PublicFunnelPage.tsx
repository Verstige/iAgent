import { useEffect, useState } from 'react';
import { Calendar, CheckCircle2, ShieldCheck } from 'lucide-react';

interface PublicFunnelPageProps {
  mode: 'book' | 'quote';
  agentId: string;
}

export function PublicFunnelPage({ mode, agentId }: PublicFunnelPageProps) {
  const [agent, setAgent] = useState<{ name: string; agencyName: string } | null>(null);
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
    fetch(`/api/public/agent/${encodeURIComponent(agentId)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d?.name) setAgent({ name: d.name, agencyName: d.agencyName || 'Vithena Financial' });
      })
      .catch(() => {});
  }, [agentId]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setErr('');
    try {
      const endpoint =
        mode === 'book'
          ? `/api/public/book/${encodeURIComponent(agentId)}`
          : `/api/intake/webhook/${encodeURIComponent(agentId)}`;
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
          'radial-gradient(circle at 20% 10%, rgba(16,185,129,0.22), transparent 42%), linear-gradient(180deg, #050d0a 0%, #071410 100%)',
      }}
    >
      <div className="w-full max-w-md rounded-3xl border border-emerald-400/25 bg-[#06110d]/90 p-6 shadow-2xl backdrop-blur-2xl">
        <div className="mb-4 flex items-center gap-2.5">
          <img src="/brand/iagent-mark-v4.svg" alt="iAgent" className="h-9 w-9 rounded-xl" />
          <div>
            <div className="text-sm font-bold text-white">{agent?.agencyName || 'Vithena Financial'}</div>
            <div className="text-[11px] text-emerald-400">
              {mode === 'book' ? 'Schedule Your Free Coverage Review' : '60-Second Life Insurance Quote Check'}
            </div>
          </div>
        </div>

        {done ? (
          <div className="space-y-3 py-8 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-400" />
            <h2 className="text-xl font-bold text-white">
              {mode === 'book' ? 'You’re All Booked!' : 'Request Received!'}
            </h2>
            <p className="text-sm text-white/70">
              {agent?.name || 'Your advisor'} will follow up shortly at <strong>{phone}</strong>.
            </p>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-3 text-xs">
            <h1 className="text-xl font-bold text-white">
              {mode === 'book'
                ? `Book a Call with ${agent?.name || 'an Advisor'}`
                : 'Check Your Protection Options'}
            </h1>
            {err && (
              <div className="rounded-xl border border-rose-500/40 bg-rose-500/15 px-3 py-2 text-rose-200">
                {err}
              </div>
            )}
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
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="mb-1 block font-semibold text-white/75">Preferred Date</label>
                  <input
                    type="date"
                    required
                    value={date}
                    onChange={(e) => setDate(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-white/10 px-2.5 py-2.5 text-white"
                  />
                </div>
                <div>
                  <label className="mb-1 block font-semibold text-white/75">Preferred Time</label>
                  <input
                    type="time"
                    value={time}
                    onChange={(e) => setTime(e.target.value)}
                    className="w-full rounded-xl border border-white/15 bg-white/10 px-2.5 py-2.5 text-white"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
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
              className="mt-1 inline-flex w-full items-center justify-center gap-2 rounded-full bg-emerald-500 px-5 py-3 text-sm font-bold text-slate-950 shadow hover:bg-emerald-400 disabled:opacity-50"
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
