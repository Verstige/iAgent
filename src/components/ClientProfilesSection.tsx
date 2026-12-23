import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Plus,
  Trash2,
  UserRound,
  X,
} from 'lucide-react';
import { CARRIERS, GOAL_OPTIONS, US_STATES } from '../data/carriers';
import {
  loadCustomProfiles,
  PRELOADED_CLIENT_PROFILES,
  PROFILE_SEGMENTS,
  saveCustomProfiles,
  type ClientProfilePreset,
  type ProfileSegment,
} from '../data/clientProfiles';
import type { CarrierId, CoverageGoal } from '../types';
import { formatCurrency, uid } from '../utils/storage';
import { CarrierDot, GlassCard } from './GlassUI';

export function ClientProfilesSection({
  onLaunchProfile,
  onOpenDemographics,
  onToast,
}: {
  onLaunchProfile: (preset: ClientProfilePreset) => void;
  onOpenDemographics?: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [segment, setSegment] = useState<'all' | ProfileSegment>('all');
  const [customProfiles, setCustomProfiles] = useState<ClientProfilePreset[]>(() =>
    loadCustomProfiles()
  );
  const [showCreator, setShowCreator] = useState(false);

  // Creator form state
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [age, setAge] = useState(55);
  const [gender, setGender] = useState<'female' | 'male' | 'other'>('female');
  const [stateCode, setStateCode] = useState('TX');
  const [tobacco, setTobacco] = useState<'non_smoker' | 'smoker' | 'recent_quit'>('non_smoker');
  const [goal, setGoal] = useState<CoverageGoal>('final_expense');
  const [coverageAmount, setCoverageAmount] = useState(15000);
  const [monthlyBudget, setMonthlyBudget] = useState(72);
  const [recommendedCarrierId, setRecommendedCarrierId] = useState<CarrierId>('mutual_of_omaha');
  const [ruleSummary, setRuleSummary] = useState('');

  const allProfiles = useMemo(
    () => [...customProfiles, ...PRELOADED_CLIENT_PROFILES],
    [customProfiles]
  );

  const visible = useMemo(() => {
    if (segment === 'all') return allProfiles;
    return allProfiles.filter((p) => p.segment === segment);
  }, [allProfiles, segment]);

  // Analytical roll-ups for the visible demographic set
  const analytics = useMemo(() => {
    if (visible.length === 0) {
      return { avgAge: 0, avgMonthly: 0, avgCoverage: 0, avgAnnualAP: 0 };
    }
    const avgAge = Math.round(visible.reduce((s, p) => s + p.age, 0) / visible.length);
    const avgMonthly = Math.round(visible.reduce((s, p) => s + p.monthlyBudget, 0) / visible.length);
    const avgCoverage = Math.round(visible.reduce((s, p) => s + p.coverageAmount, 0) / visible.length);
    return {
      avgAge,
      avgMonthly,
      avgCoverage,
      avgAnnualAP: avgMonthly * 12,
    };
  }, [visible]);

  const maxMonthly = useMemo(
    () => Math.max(100, ...visible.map((p) => p.monthlyBudget)),
    [visible]
  );

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    const inferredSegment: ProfileSegment =
      age >= 50 && age <= 59
        ? '50s_focus'
        : goal === 'mortgage_protection' || goal === 'level_term' || goal === 'rop_term_iul'
        ? 'term_mortgage'
        : 'final_expense';

    const preset: ClientProfilePreset = {
      id: uid('prof'),
      title: title.trim(),
      subtitle: subtitle.trim() || `Custom ${age}yo demographic preset ready for one-tap walkthrough.`,
      badge: 'Custom',
      segment: inferredSegment,
      recommendedCarrierId,
      ruleSummary:
        ruleSummary.trim() ||
        `Lead with ${CARRIERS[recommendedCarrierId].name} (${GOAL_OPTIONS.find((g) => g.id === goal)?.shortLabel || goal}).`,
      age,
      gender,
      state: stateCode,
      tobacco,
      goal,
      coverageAmount,
      monthlyBudget,
      selectedConditions: [],
      notes: subtitle.trim() || undefined,
      isCustom: true,
    };

    const next = [preset, ...customProfiles];
    setCustomProfiles(next);
    saveCustomProfiles(next);
    setShowCreator(false);
    setTitle('');
    setSubtitle('');
    setRuleSummary('');
    onToast('Custom Profile Saved', `${preset.title} added to your playbook.`, 'success');
  };

  const handleDelete = (e: React.MouseEvent, id: string) => {
    e.stopPropagation();
    const next = customProfiles.filter((p) => p.id !== id);
    setCustomProfiles(next);
    saveCustomProfiles(next);
    onToast('Profile Removed', undefined, 'info');
  };

  return (
    <>
      <GlassCard className="p-5 md:p-6 flex flex-col gap-5">
        {/* Header Row */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-[var(--accent)]" />
              Demographic Client Profiles &amp; Playbook
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              Veteran, family, and age-based starting profiles. Confirm all example inputs with each client.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 self-start sm:self-auto shrink-0">
            {onOpenDemographics ? (
              <button
                type="button"
                onClick={onOpenDemographics}
                className="glass-btn rounded-full px-4 py-2 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <BarChart3 className="w-3.5 h-3.5 text-[var(--accent)]" /> Open Demographics
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            ) : null}
            <button
              type="button"
              onClick={() => setShowCreator(true)}
              className="primary-glass-btn rounded-full px-4 py-2 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Custom Profile
            </button>
          </div>
        </div>

        {/* Analytical Snapshot Bar (transparent, hairline-divided) */}
        <div className="grid grid-cols-2 md:grid-cols-4 border-t border-b border-[var(--divider)] py-4 gap-4 md:gap-0 md:divide-x divide-[var(--divider)]">
          <div className="md:pr-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Avg Age
            </p>
            <p className="text-3xl font-bold tracking-tight tabular-nums mt-0.5">
              {analytics.avgAge}
              <span className="text-sm font-medium text-[var(--text-muted)] ml-1">yrs</span>
            </p>
          </div>
          <div className="md:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Avg Monthly Draft
            </p>
            <p className="text-3xl font-bold tracking-tight tabular-nums mt-0.5 text-[var(--accent)]">
              ${analytics.avgMonthly}
              <span className="text-sm font-medium text-[var(--text-muted)] ml-0.5">/mo</span>
            </p>
          </div>
          <div className="md:px-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Avg Target AP
            </p>
            <p className="text-3xl font-bold tracking-tight tabular-nums mt-0.5 text-emerald-500 dark:text-emerald-400">
              {formatCurrency(analytics.avgAnnualAP)}
            </p>
          </div>
          <div className="md:pl-5">
            <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-[var(--text-muted)]">
              Avg Face Amount
            </p>
            <p className="text-3xl font-bold tracking-tight tabular-nums mt-0.5">
              {formatCurrency(analytics.avgCoverage)}
            </p>
          </div>
        </div>

        {/* Segment Filter Pills */}
        <div className="flex flex-wrap items-center gap-2">
          {PROFILE_SEGMENTS.map((seg) => {
            const active = segment === seg.id;
            return (
              <button
                key={seg.id}
                type="button"
                onClick={() => setSegment(seg.id)}
                className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-all cursor-pointer border ${
                  active
                    ? 'primary-glass-btn border-transparent'
                    : 'glass-subtle border-transparent text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                {seg.label}
              </button>
            );
          })}
          <span className="text-[11.5px] text-[var(--text-muted)] ml-auto">
            {visible.length} preset{visible.length === 1 ? '' : 's'}
          </span>
        </div>

        {/* Profile Preset Cards */}
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
          {visible.map((prof) => {
            const carrier = CARRIERS[prof.recommendedCarrierId];
            const budgetPct = Math.round((prof.monthlyBudget / maxMonthly) * 100);
            const annualAP = prof.monthlyBudget * 12;
            return (
              <button
                key={prof.id}
                type="button"
                onClick={() => onLaunchProfile(prof)}
                className="glass-subtle rounded-[22px] p-4 text-left flex flex-col justify-between gap-3 hover:border-[var(--accent)]/45 hover:scale-[1.01] transition-all cursor-pointer group"
              >
                <div className="space-y-2">
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      {prof.veteranProfile ? <span aria-hidden="true">★</span> : <CarrierDot carrierId={prof.recommendedCarrierId} size="sm" />}
                      <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--accent)] truncate">
                        {prof.badge}
                      </span>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {prof.isCustom ? (
                        <span
                          role="button"
                          tabIndex={0}
                          onClick={(e) => handleDelete(e, prof.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') handleDelete(e as unknown as React.MouseEvent, prof.id);
                          }}
                          className="p-1 text-[var(--text-muted)] hover:text-rose-500"
                          title="Delete custom profile"
                        >
                          <Trash2 className="w-3 h-3" />
                        </span>
                      ) : null}
                      <span className="text-[10.5px] font-semibold text-[var(--text-muted)] tabular-nums">
                        {prof.age}
                        {prof.gender === 'female' ? 'F' : prof.gender === 'male' ? 'M' : ''} · {prof.state}
                      </span>
                    </div>
                  </div>

                  <div>
                    <h3 className="text-[14px] font-bold leading-snug group-hover:text-[var(--accent)] transition-colors">
                      {prof.title}
                    </h3>
                    <p className="text-[11.5px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                      {prof.subtitle}
                    </p>
                  </div>

                  <p className="text-[11px] text-[var(--text-muted)] leading-snug border-l-2 border-[var(--accent)]/40 pl-2">
                    {prof.ruleSummary}
                  </p>
                </div>

                <div className="space-y-2 pt-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <div>
                      <span className="text-[19px] font-bold tracking-tight tabular-nums">
                        ${prof.monthlyBudget}
                      </span>
                      <span className="text-[10.5px] text-[var(--text-muted)]">/mo</span>
                    </div>
                    <div className="text-right">
                      <span className="text-[11.5px] font-bold text-emerald-500 dark:text-emerald-400 tabular-nums">
                        {prof.veteranProfile ? 'Example budget' : `${formatCurrency(annualAP)} AP`}
                      </span>
                      <span className="block text-[10px] text-[var(--text-muted)] tabular-nums">
                        {formatCurrency(prof.coverageAmount)} face
                      </span>
                    </div>
                  </div>

                  <div className="h-1.5 rounded-full bg-black/8 dark:bg-white/10 overflow-hidden">
                    <div
                      className="h-full rounded-full"
                      style={{
                        width: `${Math.max(16, budgetPct)}%`,
                        background: carrier.accent,
                      }}
                    />
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-semibold text-[var(--accent)] pt-0.5">
                    <span className="text-[var(--text-muted)] font-medium truncate">
                      {prof.veteranProfile ? 'Verify all starting inputs' : prof.tobacco === 'smoker'
                        ? 'Smoker'
                        : prof.tobacco === 'recent_quit'
                        ? 'Quitting'
                        : 'Non-Smoker'}
                      {prof.veteranProfile ? '' : prof.selectedConditions.length > 0 ? ` · ${prof.selectedConditions.length} cond.` : ' · Clean'}
                    </span>
                    <span className="inline-flex items-center gap-0.5 shrink-0">
                      Load <ArrowRight className="w-3 h-3 group-hover:translate-x-0.5 transition-transform" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </GlassCard>

      {/* Custom Profile Creator Modal */}
      {showCreator ? (
        <div className="fixed inset-0 z-[95] flex items-center justify-center p-4">
          <div
            className="absolute inset-0 bg-black/55 backdrop-blur-md"
            onClick={() => setShowCreator(false)}
          />
          <form
            onSubmit={handleCreate}
            className="relative z-10 w-full max-w-[500px] glass-elevated rounded-[28px] p-6 max-h-[90vh] overflow-y-auto flex flex-col gap-4 animate-in"
          >
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <UserRound className="w-4 h-4 text-[var(--accent)]" />
                  Create Custom Client Profile
                </h3>
                <p className="text-[12px] text-[var(--text-muted)]">
                  Save your most common demographic so contracts start pre-filled.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCreator(false)}
                className="glass-btn rounded-full p-2 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Profile Title *
              </label>
              <input
                required
                className="glass-input"
                placeholder="e.g., 57 · Teacher Burial $20k"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
              />
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Short Description
              </label>
              <input
                className="glass-input"
                placeholder="e.g., Mid-50s non-smoker on fixed budget"
                value={subtitle}
                onChange={(e) => setSubtitle(e.target.value)}
              />
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Age
                </label>
                <input
                  type="number"
                  min={18}
                  max={85}
                  className="glass-input"
                  value={age}
                  onChange={(e) => setAge(Number(e.target.value) || 55)}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Gender
                </label>
                <select
                  className="glass-input"
                  value={gender}
                  onChange={(e) => setGender(e.target.value as 'female' | 'male' | 'other')}
                >
                  <option value="female">Female</option>
                  <option value="male">Male</option>
                  <option value="other">Other</option>
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  State
                </label>
                <select
                  className="glass-input"
                  value={stateCode}
                  onChange={(e) => setStateCode(e.target.value)}
                >
                  {US_STATES.map((st) => (
                    <option key={st} value={st}>
                      {st}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Coverage Goal
                </label>
                <select
                  className="glass-input"
                  value={goal}
                  onChange={(e) => setGoal(e.target.value as CoverageGoal)}
                >
                  {GOAL_OPTIONS.map((g) => (
                    <option key={g.id} value={g.id}>
                      {g.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Tobacco Status
                </label>
                <select
                  className="glass-input"
                  value={tobacco}
                  onChange={(e) =>
                    setTobacco(e.target.value as 'non_smoker' | 'smoker' | 'recent_quit')
                  }
                >
                  <option value="non_smoker">Non-Smoker</option>
                  <option value="smoker">Smoker</option>
                  <option value="recent_quit">Recent Quit</option>
                </select>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Face Amount ($)
                </label>
                <input
                  type="number"
                  step={1000}
                  min={5000}
                  className="glass-input"
                  value={coverageAmount}
                  onChange={(e) => setCoverageAmount(Number(e.target.value) || 15000)}
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                  Monthly Budget ($/mo)
                </label>
                <input
                  type="number"
                  step={5}
                  min={20}
                  className="glass-input"
                  value={monthlyBudget}
                  onChange={(e) => setMonthlyBudget(Number(e.target.value) || 70)}
                />
              </div>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Lead Carrier
              </label>
              <select
                className="glass-input"
                value={recommendedCarrierId}
                onChange={(e) => setRecommendedCarrierId(e.target.value as CarrierId)}
              >
                {Object.values(CARRIERS).map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} — {c.feProduct}
                  </option>
                ))}
              </select>
            </div>

            <div>
              <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                Quick Rule / Coaching Note
              </label>
              <input
                className="glass-input"
                placeholder="e.g., Check MoO Level first, Americo Eagle backup"
                value={ruleSummary}
                onChange={(e) => setRuleSummary(e.target.value)}
              />
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShowCreator(false)}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer"
              >
                Save Profile
              </button>
            </div>
          </form>
        </div>
      ) : null}
    </>
  );
}
