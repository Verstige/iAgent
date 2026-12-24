import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Mail,
  Phone,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react';

type ReviewAgent = {
  name: string;
  agencyName: string;
  agencyLogo: string;
  avatarData: string;
  npn: string;
  licenseState: string;
  phone: string;
  email: string;
};

type Review = {
  snapshot: {
    coverageGoal: string;
    coverageAmount: number;
    monthlyBudget: number;
    carrier: string;
    product: string;
    agentName: string;
  };
  agencyName: string;
  agencyLogo: string;
  agent?: ReviewAgent;
  responded: boolean;
};

const GOAL_HIGHLIGHTS: Record<string, string[]> = {
  final_expense: [
    'Permanent protection designed for final expenses & legacy',
    'Fixed monthly premium that never increases',
    'Simplified underwriting with no medical exam options',
  ],
  mortgage_protection: [
    'Helps protect your family home & mortgage balance',
    'Optional living benefits for critical/chronic illness',
    'Tailored term length to match your payoff timeline',
  ],
  iul: [
    'Permanent coverage with tax-advantaged cash value growth',
    'Growth potential linked to the S&P 500® index with downside floor',
    'Flexible premiums & living benefits options',
  ],
  term: [
    'High coverage protection at budget-friendly monthly rates',
    'Level premiums locked in for the full term period',
    'Option to convert to permanent coverage later',
  ],
  living_benefits: [
    'Access benefits while living for qualifying illnesses',
    'Protects income and savings during major health events',
    'Pairs seamlessly with term or permanent protection',
  ],
};

function fmt(n: number) {
  return '$' + Math.round(n || 0).toLocaleString();
}

export function ClientReviewView({ token }: { token: string }) {
  const [data, setData] = useState<Review>();
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  // Real-time interactive customizer state
  const [coverage, setCoverage] = useState(100000);
  const [monthly, setMonthly] = useState(75);
  const [responseChoice, setResponseChoice] = useState('request_call');
  const [note, setNote] = useState('');

  useEffect(() => {
    fetch('/api/reviews/' + encodeURIComponent(token))
      .then(async (r) => {
        const d = await r.json();
        if (!r.ok) throw new Error(d.error);
        setData(d);
        setCoverage(Math.max(10000, Number(d.snapshot?.coverageAmount) || 100000));
        setMonthly(Math.max(25, Number(d.snapshot?.monthlyBudget) || 75));
      })
      .catch((e) => setError(e.message));
  }, [token]);

  const agent = useMemo<ReviewAgent | null>(() => {
    if (!data) return null;
    return (
      data.agent || {
        name: data.snapshot.agentName || 'Your Licensed Agent',
        agencyName: data.agencyName || 'iAgent',
        agencyLogo: data.agencyLogo || '',
        avatarData: '',
        npn: '',
        licenseState: '',
        phone: '',
        email: '',
      }
    );
  }, [data]);

  const initials = (agent?.name || 'AG')
    .trim()
    .split(/\s+/)
    .map((p) => p[0]?.toUpperCase() || '')
    .join('')
    .slice(0, 2);

  const goalKey = (data?.snapshot.coverageGoal || '').toLowerCase();
  const highlights =
    GOAL_HIGHLIGHTS[goalKey] ||
    Object.entries(GOAL_HIGHLIGHTS).find(([k]) => goalKey.includes(k))?.[1] || [
      'Personalized coverage structured around your household budget',
      'Flexible options to adjust protection as life changes',
      'Guided support directly with your licensed agent',
    ];

  const annual = monthly * 12;
  const daily = monthly / 30;
  const adjusted =
    data && (coverage !== Number(data.snapshot.coverageAmount) || monthly !== Number(data.snapshot.monthlyBudget));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    const customSummary = adjusted
      ? `Adjusted preview: ${fmt(coverage)} coverage at ~${fmt(monthly)}/mo. `
      : '';
    try {
      const r = await fetch('/api/reviews/' + encodeURIComponent(token), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          response: responseChoice,
          note: (customSummary + note).trim().slice(0, 2000),
        }),
      });
      const d = await r.json();
      if (!r.ok) throw new Error(d.error);
      setData((prev) => (prev ? { ...prev, responded: true } : prev));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="min-h-screen px-4 py-6 sm:py-10 flex justify-center">
      <div className="w-full max-w-lg flex flex-col gap-4">
        {/* Header Brand */}
        <div className="flex items-center justify-between px-1">
          <div className="flex items-center gap-2.5">
            {agent?.agencyLogo ? (
              <img
                src={agent.agencyLogo}
                alt={agent.agencyName || 'Agency'}
                className="w-9 h-9 rounded-xl object-cover border border-white/15"
              />
            ) : (
              <img
                src="/brand/iagent-mark-v3.png"
                alt="iAgent"
                className="w-9 h-9 rounded-xl object-cover border border-white/15"
              />
            )}
            <div>
              <p className="text-[14px] font-bold leading-none">
                {agent?.agencyName || data?.agencyName || 'iAgent'}
              </p>
              <p className="text-[10.5px] uppercase tracking-[0.16em] text-[var(--text-muted)] mt-1">
                Private Policy Preview
              </p>
            </div>
          </div>
          <span className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[10.5px] font-semibold bg-emerald-500/12 border border-emerald-500/30 text-emerald-500 dark:text-emerald-300">
            <ShieldCheck className="w-3 h-3" /> Verified Link
          </span>
        </div>

        {error && !data ? (
          <div role="alert" className="glass-strong rounded-3xl p-6 text-center space-y-2">
            <p className="font-bold text-rose-400">Link Unavailable</p>
            <p className="text-sm text-[var(--text-muted)]">{error}</p>
          </div>
        ) : null}

        {!data && !error ? (
          <div className="glass-strong rounded-3xl p-8 text-center text-sm text-[var(--text-muted)]">
            Loading your private policy review…
          </div>
        ) : null}

        {data && agent ? (
          <>
            {/* Licensed Agent Insurance Card */}
            <section className="glass-strong rounded-3xl p-5 relative overflow-hidden">
              <div
                className="absolute -top-20 -right-16 w-48 h-48 rounded-full bg-[var(--accent)] opacity-15 blur-3xl pointer-events-none"
                aria-hidden="true"
              />
              <div className="relative flex items-center gap-4">
                <div className="w-16 h-20 rounded-2xl overflow-hidden ring-2 ring-white/25 bg-gradient-to-br from-[#0a84ff]/25 to-slate-900/50 flex items-center justify-center shrink-0">
                  {agent.avatarData ? (
                    <img src={agent.avatarData} alt={agent.name} className="w-full h-full object-cover" />
                  ) : (
                    <span className="text-xl font-bold text-[var(--accent)]">{initials}</span>
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-[var(--text-muted)]">
                    Your Licensed Producer
                  </p>
                  <h1 className="text-[20px] font-bold tracking-tight truncate mt-0.5">
                    {agent.name}
                  </h1>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11.5px] text-[var(--text-secondary)] mt-1">
                    {agent.npn ? (
                      <span className="tabular-nums">
                        <strong className="text-[var(--text-muted)] uppercase text-[10px] mr-1">NPN</strong>
                        {agent.npn}
                      </span>
                    ) : null}
                    {agent.licenseState ? (
                      <span>
                        <strong className="text-[var(--text-muted)] uppercase text-[10px] mr-1">State</strong>
                        {agent.licenseState}
                      </span>
                    ) : null}
                  </div>
                  {(agent.phone || agent.email) ? (
                    <div className="flex flex-wrap gap-2 mt-2.5">
                      {agent.phone ? (
                        <a
                          href={`tel:${agent.phone}`}
                          className="glass-btn rounded-full px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Phone className="w-3 h-3 text-emerald-500" /> Call
                        </a>
                      ) : null}
                      {agent.email ? (
                        <a
                          href={`mailto:${agent.email}`}
                          className="glass-btn rounded-full px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1"
                        >
                          <Mail className="w-3 h-3 text-[var(--accent)]" /> Email
                        </a>
                      ) : null}
                    </div>
                  ) : null}
                </div>
              </div>
            </section>

            {/* Policy Breakdown Hero */}
            <section className="glass-strong rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[10.5px] font-bold uppercase tracking-[0.18em] text-[var(--accent)]">
                    {(data.snapshot.coverageGoal || 'Life Protection').replaceAll('_', ' ')}
                  </p>
                  <h2 className="text-[22px] font-bold tracking-tight mt-0.5 capitalize">
                    {data.snapshot.carrier ? data.snapshot.carrier.replaceAll('_', ' ') : 'Custom Policy Plan'}
                  </h2>
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    {data.snapshot.product || 'Option under discussion with your agent'}
                  </p>
                </div>
                {adjusted ? (
                  <span className="shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider bg-[var(--accent-soft)] text-[var(--accent)]">
                    Customized
                  </span>
                ) : null}
              </div>

              {/* Big Side-by-Side Numbers */}
              <div className="grid grid-cols-2 border-t border-b border-[var(--divider)] py-4 divide-x divide-[var(--divider)]">
                <div className="pr-3">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                    Coverage
                  </p>
                  <p className="text-[30px] sm:text-[34px] font-bold tracking-tight tabular-nums leading-tight mt-0.5">
                    {fmt(coverage)}
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
                    Protection amount
                  </p>
                </div>
                <div className="pl-4">
                  <p className="text-[10px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)]">
                    Monthly Budget
                  </p>
                  <p className="text-[30px] sm:text-[34px] font-bold tracking-tight tabular-nums leading-tight mt-0.5 text-emerald-500 dark:text-emerald-400">
                    {fmt(monthly)}
                    <span className="text-[13px] font-semibold text-[var(--text-muted)]">/mo</span>
                  </p>
                  <p className="text-[11px] text-[var(--text-muted)] mt-0.5 tabular-nums">
                    ~${daily.toFixed(2)}/day · {fmt(annual)}/yr
                  </p>
                </div>
              </div>

              {/* Real-Time Interactive Policy Customizer */}
              <div className="space-y-4">
                <div className="flex items-center justify-between">
                  <p className="text-[11px] font-bold uppercase tracking-[0.15em] text-[var(--text-muted)] flex items-center gap-1.5">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-[var(--accent)]" />
                    Customize in Real Time
                  </p>
                  {adjusted ? (
                    <button
                      type="button"
                      onClick={() => {
                        setCoverage(Math.max(10000, Number(data.snapshot.coverageAmount) || 100000));
                        setMonthly(Math.max(25, Number(data.snapshot.monthlyBudget) || 75));
                      }}
                      className="text-[11px] font-semibold text-[var(--accent)] cursor-pointer hover:underline"
                    >
                      Reset
                    </button>
                  ) : null}
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1.5">
                    <span className="text-[var(--text-secondary)]">Target Coverage</span>
                    <span className="font-bold text-[var(--accent)] tabular-nums">{fmt(coverage)}</span>
                  </div>
                  <input
                    type="range"
                    min={10000}
                    max={1000000}
                    step={5000}
                    value={coverage}
                    onChange={(e) => setCoverage(Number(e.target.value))}
                    className="w-full accent-[var(--accent)] cursor-pointer"
                  />
                  <div className="flex justify-between text-[10.5px] text-[var(--text-muted)] mt-0.5">
                    <span>$10k</span>
                    <span>$1M</span>
                  </div>
                </div>

                <div>
                  <div className="flex justify-between text-[12px] mb-1.5">
                    <span className="text-[var(--text-secondary)]">Comfortable Monthly Budget</span>
                    <span className="font-bold text-emerald-500 tabular-nums">{fmt(monthly)}/mo</span>
                  </div>
                  <input
                    type="range"
                    min={25}
                    max={500}
                    step={5}
                    value={monthly}
                    onChange={(e) => setMonthly(Number(e.target.value))}
                    className="w-full accent-emerald-500 cursor-pointer"
                  />
                  <div className="flex justify-between text-[10.5px] text-[var(--text-muted)] mt-0.5">
                    <span>$25/mo</span>
                    <span>$500/mo</span>
                  </div>
                </div>
              </div>

              {/* Policy Highlights */}
              <div className="glass-subtle rounded-2xl p-4 space-y-2">
                <p className="text-[10.5px] font-bold uppercase tracking-[0.16em] text-[var(--text-muted)] flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-amber-400" /> What’s Included in This Option
                </p>
                <ul className="space-y-1.5">
                  {highlights.map((h) => (
                    <li key={h} className="text-[12.5px] text-[var(--text-secondary)] flex items-start gap-2">
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                      <span>{h}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </section>

            {/* Response Card */}
            <form onSubmit={handleSubmit} className="glass-strong rounded-3xl p-5 sm:p-6 space-y-4">
              {data.responded ? (
                <div className="text-center py-3 space-y-1.5">
                  <CheckCircle2 className="w-8 h-8 text-emerald-500 mx-auto" />
                  <p className="font-bold">Response Sent to {agent.name}</p>
                  <p className="text-[12.5px] text-[var(--text-muted)]">
                    Thank you! Your agent will follow up with your updated options.
                  </p>
                </div>
              ) : (
                <>
                  <h3 className="text-[15px] font-bold">Share Your Preference</h3>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                    Next step
                    <select
                      name="response"
                      value={responseChoice}
                      onChange={(e) => setResponseChoice(e.target.value)}
                      className="glass-input mt-1"
                    >
                      <option value="request_call">Please call me to finalize</option>
                      <option value="changes_requested">I’d like to adjust my coverage</option>
                      <option value="reviewed">I have reviewed this summary</option>
                    </select>
                  </label>
                  <label className="block text-[12px] font-semibold text-[var(--text-secondary)]">
                    Questions (optional)
                    <textarea
                      name="note"
                      maxLength={2000}
                      value={note}
                      onChange={(e) => setNote(e.target.value)}
                      className="glass-input mt-1 min-h-[76px]"
                      placeholder="Please omit medical, bank, and Social Security details."
                    />
                  </label>
                  <button
                    disabled={busy}
                    className="primary-glass-btn rounded-full px-5 py-2.5 text-[13px] font-bold w-full cursor-pointer disabled:opacity-50"
                  >
                    {busy ? 'Sending…' : adjusted ? 'Send Customized Preference' : 'Send Response'}
                  </button>
                </>
              )}

              {error ? (
                <p role="alert" className="text-xs text-rose-400">
                  {error}
                </p>
              ) : null}

              <p className="text-[10.5px] text-[var(--text-muted)] leading-relaxed pt-1">
                This private preview is for discussion only — budget numbers are not a binding carrier quote, offer of coverage, approval, or request to cancel existing coverage. Please keep this link confidential.
              </p>
            </form>
          </>
        ) : null}
      </div>
    </main>
  );
}
