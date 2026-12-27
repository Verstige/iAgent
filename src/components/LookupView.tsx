import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  BookOpen,
  Building2,
  Home,
  Pill,
  Search,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';
import {
  CARRIERS,
  CARRIER_ORDER,
  GI_EVERYWHERE_LIST,
  PIVOT_LADDER,
  QUICK_RULES,
} from '../data/carriers';
import { CONDITION_CATEGORIES, HEALTH_CONDITIONS } from '../data/conditions';
import { MEDICATIONS, MEDICATION_CATEGORIES } from '../data/medications';
import { GlassCard, SegmentedControl, StatusPill } from './GlassUI';
import { RadarChart } from './RadarChart';

type LookupTab = 'carriers' | 'conditions' | 'meds' | 'term' | 'pivot';

export function LookupView() {
  const [tab, setTab] = useState<LookupTab>('carriers');
  const [condSearch, setCondSearch] = useState('');
  const [condCat, setCondCat] = useState('All');
  const [medSearch, setMedSearch] = useState('');
  const [medCat, setMedCat] = useState('All');
  const [medCarrierFilter, setMedCarrierFilter] = useState<'all' | 'decline_moo' | 'term_flag'>('all');

  const filteredConditions = useMemo(() => {
    const q = condSearch.trim().toLowerCase();
    return HEALTH_CONDITIONS.filter((c) => {
      if (condCat !== 'All' && c.category !== condCat) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.pivotTo.toLowerCase().includes(q) ||
        (c.keywords || []).some((k) => k.toLowerCase().includes(q))
      );
    });
  }, [condSearch, condCat]);

  const filteredMeds = useMemo(() => {
    const q = medSearch.trim().toLowerCase();
    return MEDICATIONS.filter((m) => {
      if (medCat !== 'All' && m.category !== medCat) return false;
      if (medCarrierFilter === 'decline_moo' && m.moo !== 'decline') return false;
      if (medCarrierFilter === 'term_flag' && !m.termFlag) return false;
      if (!q) return true;
      return m.name.toLowerCase().includes(q) || m.category.toLowerCase().includes(q);
    });
  }, [medSearch, medCat, medCarrierFilter]);

  return (
    <div className="flex flex-col gap-5 animate-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <BookOpen className="w-6 h-6 text-[var(--accent)]" />
            Carrier &amp; Knockout Lookup
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Instant reference from your Carrier Underwriting &amp; Rx Guide.
          </p>
        </div>
      </div>

      <SegmentedControl<LookupTab>
        value={tab}
        onChange={setTab}
        options={[
          { value: 'carriers', label: 'Carriers & Fit' },
          { value: 'conditions', label: 'Conditions', badge: HEALTH_CONDITIONS.length },
          { value: 'meds', label: 'Rx Meds', badge: MEDICATIONS.length },
          { value: 'term', label: 'Term / MP' },
          { value: 'pivot', label: 'Pivot & Rules' },
        ]}
      />

      {tab === 'carriers' ? (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="lg:col-span-7 grid grid-cols-1 gap-4">
              {CARRIER_ORDER.map((id) => {
                const c = CARRIERS[id];
                return (
                  <GlassCard key={id} className="p-5 relative overflow-hidden">
                    <div
                      className="absolute top-0 bottom-0 left-0 w-1.5"
                      style={{ background: c.accent }}
                    />
                    <div className="pl-2 flex flex-col gap-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h3 className="text-[17px] font-bold flex items-center gap-2">
                            <Building2 className="w-4 h-4" style={{ color: c.accent }} />
                            {c.name}
                          </h3>
                          <p className="text-[12px] text-[var(--text-muted)]">{c.founded}</p>
                        </div>
                        <span
                          className="rounded-full px-3 py-1 text-[12px] font-bold"
                          style={{ background: c.accentSoft, color: c.accent }}
                        >
                          AM Best: {c.amBest}
                        </span>
                      </div>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-[12.5px]">
                        <div className="glass-subtle rounded-xl p-2.5">
                          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Best For
                          </p>
                          <p className="mt-0.5 leading-snug">{c.bestFor}</p>
                        </div>
                        <div className="glass-subtle rounded-xl p-2.5">
                          <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                            Why Agents Pick It
                          </p>
                          <p className="mt-0.5 leading-snug">{c.why}</p>
                        </div>
                      </div>
                      <div className="rounded-xl px-3.5 py-2.5 bg-[var(--accent-soft)]/70 border border-[var(--accent)]/15 text-[12.5px]">
                        <span className="font-bold text-[var(--accent)] not-italic mr-1.5">Pitch:</span>
                        <span className="italic">“{c.pitch}”</span>
                      </div>
                      <p className="text-[12px] text-[var(--text-muted)]">
                        {c.amBestNote ? `${c.amBestNote} · ` : ''}
                        {c.naicNote ? `${c.naicNote} · ` : ''}
                        {c.drugListNote}
                      </p>
                    </div>
                  </GlassCard>
                );
              })}
            </div>

            <GlassCard variant="strong" className="p-5 lg:col-span-5 lg:sticky lg:top-6">
              <h3 className="text-[15px] font-bold mb-1 flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-[var(--accent)]" />
                Which Carrier Fits Which Case?
              </h3>
              <p className="text-[12px] text-[var(--text-secondary)] mb-4">
                Interactive agency fit comparison across all 6 categories.
              </p>
              <RadarChart />
            </GlassCard>
          </div>
        </div>
      ) : null}

      {tab === 'conditions' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col sm:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search condition or pivot (e.g., CHF, stroke, cancer, diabetes, DUI)..."
                value={condSearch}
                onChange={(e) => setCondSearch(e.target.value)}
              />
            </div>
            <select
              className="glass-input sm:w-[220px]"
              value={condCat}
              onChange={(e) => setCondCat(e.target.value)}
            >
              <option value="All">All Categories ({HEALTH_CONDITIONS.length})</option>
              {CONDITION_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center gap-2 text-[12px] text-[var(--text-muted)] px-1">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            Confirm in each carrier’s current agent guide before you submit.
          </div>

          <div className="flex flex-col gap-3">
            {filteredConditions.map((c) => (
              <GlassCard key={c.id} className="p-4 flex flex-col gap-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[15px] font-bold">{c.name}</h3>
                    <p className="text-[12px] text-[var(--text-muted)]">{c.category}</p>
                  </div>
                  <span className="rounded-full px-3 py-1 text-[12px] font-semibold bg-[var(--accent-soft)] text-[var(--accent)]">
                    → {c.pivotTo}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
                  {(
                    [
                      ['americo', 'Americo Eagle Select'],
                      ['mutual_of_omaha', 'Mutual of Omaha'],
                      ['corebridge', 'Corebridge SimpliNow'],
                      ['transamerica', 'Transamerica FE'],
                    ] as const
                  ).map(([key, label]) => {
                    const rule = c.rules[key];
                    return (
                      <div key={key} className="glass-subtle rounded-xl p-2.5 flex flex-col gap-1.5">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[12px] font-bold text-[var(--text-secondary)]">
                            {label}
                          </span>
                          <StatusPill status={rule.status} size="xs" />
                        </div>
                        <p className="text-[12px] text-[var(--text-primary)] leading-snug">
                          {rule.detail}
                        </p>
                      </div>
                    );
                  })}
                </div>
              </GlassCard>
            ))}
          </div>
        </div>
      ) : null}

      {tab === 'meds' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-col md:flex-row gap-2.5">
            <div className="relative flex-1">
              <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                className="glass-input pl-9"
                placeholder="Search any of 190+ medications (e.g., Eliquis, Entresto, Spiriva, Lantus, Biktarvy)..."
                value={medSearch}
                onChange={(e) => setMedSearch(e.target.value)}
              />
            </div>
            <select
              className="glass-input md:w-[220px]"
              value={medCat}
              onChange={(e) => setMedCat(e.target.value)}
            >
              <option value="All">All Drug Classes</option>
              {MEDICATION_CATEGORIES.map((cat) => (
                <option key={cat} value={cat}>
                  {cat}
                </option>
              ))}
            </select>
            <select
              className="glass-input md:w-[175px]"
              value={medCarrierFilter}
              onChange={(e) =>
                setMedCarrierFilter(e.target.value as 'all' | 'decline_moo' | 'term_flag')
              }
            >
              <option value="all">All Medications</option>
              <option value="decline_moo">MoO Decline Only</option>
              <option value="term_flag">Term Knockouts (Eliquis/Xarelto)</option>
            </select>
          </div>

          <GlassCard className="p-3.5 text-[12px] text-[var(--text-secondary)] flex items-start gap-2">
            <Pill className="w-4 h-4 text-[var(--text-secondary)] shrink-0 mt-0.5" />
            <span>
              Showing <strong>{filteredMeds.length}</strong> medications. Mutual of Omaha uses its
              published drug list where listed; Americo, Corebridge, and Transamerica map from the
              condition treated. Instabrain has no published knockout drug list.
            </span>
          </GlassCard>

          <GlassCard className="overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-[var(--divider)] text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    <th className="py-3 px-4">Medication</th>
                    <th className="py-3 px-3">Condition / Class</th>
                    <th className="py-3 px-3">MoO</th>
                    <th className="py-3 px-3">Americo</th>
                    <th className="py-3 px-3">Corebridge</th>
                    <th className="py-3 px-3">Transamerica</th>
                  </tr>
                </thead>
                <tbody>
                  {filteredMeds.map((m) => (
                    <tr
                      key={m.name}
                      className="border-b border-[var(--divider)] last:border-0 hover:bg-white/30 dark:hover:bg-white/5 transition-colors"
                    >
                      <td className="py-2.5 px-4">
                        <span className="text-[13px] font-bold">{m.name}</span>
                        {m.termFlag ? (
                          <span className="ml-2 text-[12px] font-bold px-1.5 py-0.5 rounded-full pill-decline">
                            TERM NO
                          </span>
                        ) : null}
                      </td>
                      <td className="py-2.5 px-3 text-[12px] text-[var(--text-secondary)]">
                        {m.category}
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusPill status={m.moo} size="xs" />
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusPill
                          status={m.americo}
                          label={m.americo === 'unlisted' ? '—' : undefined}
                          size="xs"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusPill
                          status={m.corebridge}
                          label={m.corebridge === 'unlisted' ? '—' : undefined}
                          size="xs"
                        />
                      </td>
                      <td className="py-2.5 px-3">
                        <StatusPill
                          status={m.transamerica}
                          label={m.transamerica === 'unlisted' ? '—' : undefined}
                          size="xs"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </GlassCard>
        </div>
      ) : null}

      {tab === 'term' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <GlassCard className="p-5 flex flex-col gap-2.5">
            <h3 className="text-[16px] font-bold flex items-center gap-2 text-orange-600 dark:text-orange-400">
              <Home className="w-5 h-5" /> Americo HMS / CBO
            </h3>
            <p className="text-[13.5px] leading-relaxed">
              100% instant decision, <strong>accept or reject</strong>. Any “yes” on the application’s
              health questions = reject. No graded fallback inside the term product.
            </p>
          </GlassCard>
          <GlassCard className="p-5 flex flex-col gap-2.5">
            <h3 className="text-[16px] font-bold flex items-center gap-2 text-teal-600 dark:text-teal-400">
              <ShieldCheck className="w-5 h-5" /> Mutual of Omaha TLE / IULE
            </h3>
            <ul className="text-[13px] space-y-1.5 text-[var(--text-secondary)]">
              <li>• DUI / DWI or reckless driving (5 yrs)</li>
              <li>• Alcohol / drug use or treatment (10 yrs)</li>
              <li>• Felony (10 yrs)</li>
              <li>• Hospitalized for high blood pressure (5 yrs)</li>
              <li>• Diabetes with any complication</li>
              <li>• Rating above Table 4 or over build chart</li>
              <li>
                • On <strong className="text-rose-500">Eliquis or Xarelto</strong>
              </li>
            </ul>
          </GlassCard>
          <GlassCard className="p-5 flex flex-col gap-2.5">
            <h3 className="text-[16px] font-bold flex items-center gap-2 text-[var(--accent)]">
              <Zap className="w-5 h-5" /> Pivot When Term Declines
            </h3>
            <p className="text-[13.5px] leading-relaxed">
              Cover part of the mortgage with a level final expense policy that fits their health:{' '}
              <strong>Americo Eagle Select → Transamerica Select</strong>. Still declined: guaranteed
              issue for funeral costs.
            </p>
            <p className="text-[12px] text-[var(--text-muted)] pt-1">
              Note: Corebridge, Transamerica, and Instabrain term knockout lists aren’t loaded in the
              training guide yet — verify in each carrier’s agent guide.
            </p>
          </GlassCard>
        </div>
      ) : null}

      {tab === 'pivot' ? (
        <div className="flex flex-col gap-5">
          <GlassCard className="p-5">
            <h3 className="text-[16px] font-bold mb-3">The Pivot Ladder</h3>
            <div className="flex flex-col gap-2.5">
              {PIVOT_LADDER.map((rung) => (
                <div
                  key={rung.step}
                  className="glass-subtle rounded-2xl p-3.5 flex items-start gap-3.5"
                >
                  <span
                    className="w-8 h-8 rounded-full text-white text-[13px] font-bold flex items-center justify-center shrink-0"
                    style={{ background: rung.color }}
                  >
                    {rung.step}
                  </span>
                  <div>
                    <p className="text-[14px] font-bold">{rung.title}</p>
                    <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">{rung.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </GlassCard>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
            <GlassCard className="p-5">
              <h3 className="text-[15px] font-bold mb-3 flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 text-amber-500" />
                Declined Everywhere → Go Guaranteed Issue
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {GI_EVERYWHERE_LIST.map((item) => (
                  <div
                    key={item}
                    className="glass-subtle rounded-xl px-3 py-2 text-[12.5px] font-medium flex items-center gap-2"
                  >
                    <span className="w-2 h-2 rounded-full bg-rose-500 shrink-0" />
                    {item}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 mt-3.5">
                <div className="rounded-xl p-3 bg-[var(--bg-fill)] border border-[var(--glass-border-outer)] text-[12px]">
                  <p className="font-bold">Corebridge GIWL</p>
                  <p className="text-[var(--text-secondary)] mt-0.5">
                    Ages 50–80 · up to $25,000 · no exam, no health questions.
                  </p>
                </div>
                <div className="rounded-xl p-3 bg-teal-500/10 border border-teal-500/20 text-[12px]">
                  <p className="font-bold">Mutual of Omaha GI</p>
                  <p className="text-[var(--text-secondary)] mt-0.5">
                    Guaranteed Advantage whole life · older ages than Corebridge (confirm issue ages).
                  </p>
                </div>
              </div>
            </GlassCard>

            <GlassCard className="p-5">
              <h3 className="text-[15px] font-bold mb-3 flex items-center gap-2">
                <Zap className="w-4 h-4 text-amber-500" />
                Quick Rules
              </h3>
              <div className="flex flex-col gap-2">
                {QUICK_RULES.map((r) => (
                  <div key={r.label} className="glass-subtle rounded-xl px-3.5 py-2.5 text-[13px]">
                    <strong>{r.label}:</strong>{' '}
                    <span className="text-[var(--text-secondary)]">{r.answer}</span>
                  </div>
                ))}
              </div>
            </GlassCard>
          </div>
        </div>
      ) : null}
    </div>
  );
}
