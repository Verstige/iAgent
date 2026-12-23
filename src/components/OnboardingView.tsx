import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  ExternalLink,
  GraduationCap,
  Lock,
  LogOut,
  Phone,
  ShieldCheck,
  Sparkles,
  Unlock,
} from 'lucide-react';
import { US_STATES } from '../data/carriers';
import { EXAM_QUESTIONS } from '../data/examQuestions';
import {
  CARRIER_APPROVAL_TIMELINES,
  CARRIER_QUICKLINKS,
  CLOSED_SALE_TEXT,
  ONBOARDING_PHASES,
  ONBOARDING_STEPS,
  RETENTION_CODES,
  TOTAL_REQUIRED_ONBOARDING_STEPS,
  WEEKLY_CALL_SCHEDULE,
} from '../data/onboardingSteps';
import type { LicensedStatus, OnboardingProgress, StudyProgress, TeamMember } from '../types';
import { ExamPrepModule } from './ExamPrepModule';
import { GlassCard, SegmentedControl } from './GlassUI';

export function OnboardingView({
  user,
  isGated,
  initialOpenExam = false,
  onSaveProgress,
  onSaveStudyProgress,
  onLogout,
  onToast,
}: {
  user: TeamMember;
  isGated: boolean;
  initialOpenExam?: boolean;
  onSaveProgress: (payload: {
    checkedIds: string[];
    alreadyLicensed?: boolean;
    npn?: string;
    licenseState?: string;
    licensedStatus?: LicensedStatus;
    writingNumbers?: Record<string, string>;
    complete?: boolean;
  }) => Promise<void> | void;
  onSaveStudyProgress: (next: StudyProgress) => void;
  onLogout?: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [view, setView] = useState<'checklist' | 'exam' | 'quicklinks' | 'schedule' | 'retention'>(
    initialOpenExam ? 'exam' : 'checklist'
  );
  const [activePhase, setActivePhase] = useState<number>(1);
  const [saving, setSaving] = useState(false);

  const progress: OnboardingProgress = user.onboardingProgress || { checkedIds: [] };
  const checkedSet = useMemo(() => new Set(progress.checkedIds || []), [progress.checkedIds]);
  const [npn, setNpn] = useState(user.npn || '');
  const [licenseState, setLicenseState] = useState(user.licenseState || 'MD');
  const [writingNumbers, setWritingNumbers] = useState<Record<string, string>>(user.writingNumbers || {});

  const completedRequired = ONBOARDING_STEPS.filter(
    (s) => s.required && checkedSet.has(s.id)
  ).length;
  const pct = Math.round((completedRequired / TOTAL_REQUIRED_ONBOARDING_STEPS) * 100);
  const allDone = completedRequired >= TOTAL_REQUIRED_ONBOARDING_STEPS;

  const persist = async (
    nextChecked: string[],
    extra?: Partial<{
      alreadyLicensed: boolean;
      npn: string;
      licenseState: string;
      licensedStatus: LicensedStatus;
      writingNumbers: Record<string, string>;
      complete: boolean;
    }>
  ) => {
    setSaving(true);
    try {
      await onSaveProgress({
        checkedIds: nextChecked,
        alreadyLicensed: extra?.alreadyLicensed ?? progress.alreadyLicensed,
        npn: extra?.npn ?? npn,
        licenseState: extra?.licenseState ?? licenseState,
        licensedStatus: extra?.licensedStatus ?? user.licensedStatus,
        writingNumbers: extra?.writingNumbers ?? writingNumbers,
        complete: extra?.complete,
      });
    } finally {
      setSaving(false);
    }
  };

  const toggleStep = async (stepId: string) => {
    const next = new Set(checkedSet);
    if (next.has(stepId)) next.delete(stepId);
    else next.add(stepId);
    await persist(Array.from(next));
  };

  const markAlreadyLicensed = async () => {
    const next = new Set(checkedSet);
    ONBOARDING_STEPS.filter((s) => s.phase === 1).forEach((s) => next.add(s.id));
    await persist(Array.from(next), { alreadyLicensed: true, licensedStatus: 'licensed' });
    setActivePhase(2);
    onToast('Phase 1 Completed', 'Marked as already licensed — moved to HCMS.', 'success');
  };

  const completeOnboarding = async () => {
    if (!allDone) {
      onToast(
        'Finish Remaining Steps',
        `${TOTAL_REQUIRED_ONBOARDING_STEPS - completedRequired} required step(s) left before unlocking the portal.`,
        'warning'
      );
      return;
    }
    await persist(Array.from(checkedSet), { complete: true });
    onToast('Onboarding Complete!', 'Welcome to iAgent — your full portal is now unlocked.', 'success');
  };

  const phaseSteps = ONBOARDING_STEPS.filter((s) => s.phase === activePhase);
  const currentPhaseMeta = ONBOARDING_PHASES.find((p) => p.phase === activePhase) || ONBOARDING_PHASES[0];

  const copyClosedText = async () => {
    try {
      await navigator.clipboard.writeText(CLOSED_SALE_TEXT);
      onToast('Copied Closed Sale Text', 'Paste and fill in policy details after approval.', 'success');
    } catch {
      onToast('Copy unavailable', 'Please copy manually.', 'warning');
    }
  };

  return (
    <div className="flex flex-col gap-5 animate-in max-w-[1160px] mx-auto w-full">
      {/* Top Gate Banner */}
      <GlassCard variant="strong" className="p-5 md:p-6 relative overflow-hidden">
        <div
          className="hero-glow absolute -top-24 -right-24 w-72 h-72 rounded-full pointer-events-none opacity-30 blur-3xl"
          aria-hidden="true"
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="space-y-1.5 max-w-2xl">
            <div className="inline-flex items-center gap-2 rounded-full px-3 py-1 glass-subtle text-[11px] font-semibold text-[var(--accent)]">
              {isGated && !user.onboardingCompleted ? (
                <>
                  <Lock className="w-3.5 h-3.5" /> Mandatory Onboarding Gate
                </>
              ) : (
                <>
                  <Unlock className="w-3.5 h-3.5 text-emerald-500" /> Onboarding &amp; Blueprint Hub
                </>
              )}
            </div>
            <h1 className="text-2xl md:text-3xl font-bold tracking-tight">
              {isGated && !user.onboardingCompleted
                ? `Welcome, ${user.name.split(' ')[0]} — complete onboarding to unlock iAgent`
                : 'New Agent Onboarding & Blueprint Hub'}
            </h1>
            <p className="text-[13.5px] text-[var(--text-secondary)] leading-relaxed">
              Follow every step from licensing → HCMS → SuranceBay/SureLC → NLC &amp; carriers →
              writing numbers → New Broker Blueprint. Check off each item as you complete it.
            </p>
          </div>

          <div className="flex flex-col items-start lg:items-end gap-2 shrink-0 min-w-[230px]">
            <div className="flex items-center justify-between w-full text-[12px] font-bold">
              <span>Progress</span>
              <span className="text-[var(--accent)]">
                {completedRequired} / {TOTAL_REQUIRED_ONBOARDING_STEPS} ({pct}%)
              </span>
            </div>
            <div className="w-full h-3 rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
              <div
                className="h-full rounded-full transition-all duration-300"
                style={{
                  width: `${pct}%`,
                  background: allDone
                    ? '#10b981'
                    : 'linear-gradient(90deg, #0a84ff, #38bdf8)',
                }}
              />
            </div>
            <div className="flex items-center gap-2 pt-1">
              {saving ? (
                <span className="text-[11px] text-[var(--text-muted)]">Saving...</span>
              ) : (
                <span className="text-[11px] text-emerald-500 font-semibold">✓ Auto-saved</span>
              )}
              {isGated && onLogout ? (
                <button
                  type="button"
                  onClick={onLogout}
                  className="glass-btn rounded-full px-3 py-1 text-[11px] font-semibold inline-flex items-center gap-1 cursor-pointer"
                >
                  <LogOut className="w-3 h-3" /> Log Out
                </button>
              ) : null}
            </div>
          </div>
        </div>
      </GlassCard>

      {/* Sub-navigation */}
      <SegmentedControl<'checklist' | 'exam' | 'quicklinks' | 'schedule' | 'retention'>
        value={view}
        onChange={setView}
        options={[
          { value: 'checklist', label: 'Onboarding Steps', badge: `${completedRequired}/${TOTAL_REQUIRED_ONBOARDING_STEPS}` },
          { value: 'exam', label: '90-Q Exam Prep', badge: EXAM_QUESTIONS.length },
          { value: 'quicklinks', label: 'Carrier Quicklinks', badge: CARRIER_QUICKLINKS.length },
          { value: 'schedule', label: 'Call Schedule' },
          { value: 'retention', label: 'Closed Sale & Codes' },
        ]}
      />

      {view === 'exam' ? (
        <ExamPrepModule
          progress={user.studyProgress}
          onSaveProgress={onSaveStudyProgress}
          onBack={() => setView('checklist')}
          onToast={onToast}
        />
      ) : null}

      {view === 'checklist' ? (
        <>
          {/* Phase Pills */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
            {ONBOARDING_PHASES.map((ph) => {
              const steps = ONBOARDING_STEPS.filter((s) => s.phase === ph.phase);
              const doneCount = steps.filter((s) => checkedSet.has(s.id)).length;
              const phaseDone = doneCount === steps.length;
              const active = activePhase === ph.phase;
              return (
                <button
                  key={ph.phase}
                  type="button"
                  onClick={() => setActivePhase(ph.phase)}
                  className={`rounded-2xl p-3 text-left flex flex-col gap-1 transition-all cursor-pointer border ${
                    active
                      ? 'primary-glass-btn border-transparent'
                      : phaseDone
                      ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                      : 'glass-surface border-transparent hover:border-[var(--accent)]/40'
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase opacity-80">
                      Phase {ph.phase}
                    </span>
                    <span className="text-[10.5px] font-bold">
                      {doneCount}/{steps.length}
                    </span>
                  </div>
                  <p className="text-[12.5px] font-bold truncate">{ph.shortTitle}</p>
                </button>
              );
            })}
          </div>

          {/* Current Phase Header & Steps */}
          <GlassCard className="p-5 md:p-6 flex flex-col gap-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-[var(--divider)] pb-4">
              <div>
                <span className="text-[10.5px] font-bold uppercase tracking-wider text-[var(--accent)]">
                  Phase {currentPhaseMeta.phase} · {currentPhaseMeta.badge}
                </span>
                <h2 className="text-xl font-bold mt-0.5">{currentPhaseMeta.title}</h2>
                <p className="text-[13px] text-[var(--text-secondary)]">{currentPhaseMeta.subtitle}</p>
              </div>
              {activePhase === 1 ? (
                <button
                  type="button"
                  onClick={markAlreadyLicensed}
                  className="glass-btn rounded-full px-4 py-2 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                  Already Licensed? Skip Phase 1
                </button>
              ) : null}
            </div>

            <div className="flex flex-col gap-3">
              {phaseSteps.map((step) => {
                const checked = checkedSet.has(step.id);
                return (
                  <div
                    key={step.id}
                    className={`rounded-2xl p-4 border transition-all flex flex-col gap-2.5 ${
                      checked
                        ? 'bg-emerald-500/8 border-emerald-500/30'
                        : 'glass-subtle border-transparent'
                    }`}
                  >
                    <div className="flex items-start gap-3">
                      <button
                        type="button"
                        onClick={() => toggleStep(step.id)}
                        className={`mt-0.5 w-6 h-6 rounded-full border-2 flex items-center justify-center shrink-0 cursor-pointer transition-all ${
                          checked
                            ? 'bg-emerald-500 border-emerald-500 text-white'
                            : 'border-[var(--text-muted)]/50 hover:border-[var(--accent)]'
                        }`}
                        aria-label={`Toggle ${step.title}`}
                      >
                        {checked ? <Check className="w-3.5 h-3.5" /> : null}
                      </button>
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3
                            className={`text-[14.5px] font-bold leading-snug ${
                              checked ? 'line-through opacity-75' : ''
                            }`}
                          >
                            {step.title}
                          </h3>
                          {checked ? (
                            <span className="pill-ok text-[10px] font-bold px-2 py-0.5 rounded-full">
                              DONE
                            </span>
                          ) : null}
                        </div>
                        <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
                          {step.summary}
                        </p>
                        <ul className="mt-2 space-y-1 text-[12px] text-[var(--text-secondary)]">
                          {step.details.map((d) => (
                            <li key={d} className="flex items-start gap-1.5">
                              <span className="text-[var(--accent)] mt-0.5">•</span>
                              <span>{d}</span>
                            </li>
                          ))}
                        </ul>
                        {step.importantNote ? (
                          <div className="mt-2.5 rounded-xl px-3 py-2 bg-amber-500/12 border border-amber-500/25 text-[11.5px] text-amber-800 dark:text-amber-200 flex items-start gap-2">
                            <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                            <span>{step.importantNote}</span>
                          </div>
                        ) : null}
                        {step.id === 'lic_practice_exam' ? (
                          <div className="flex flex-wrap items-center gap-2 mt-3">
                            <button
                              type="button"
                              onClick={() => setView('exam')}
                              className="primary-glass-btn rounded-full px-4 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                            >
                              <GraduationCap className="w-3.5 h-3.5" />
                              Open 90-Q Practice Exam &amp; Flashcards
                            </button>
                            {(user.studyProgress?.attempts?.length || 0) > 0 ? (
                              <span className="pill-ok text-[11px] font-bold px-2.5 py-1 rounded-full">
                                Best: {Math.max(...user.studyProgress!.attempts.map((a) => a.scorePct))}% ·{' '}
                                {user.studyProgress!.attempts.length} attempt(s) saved
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                        {step.links && step.links.length > 0 ? (
                          <div className="flex flex-wrap gap-2 mt-3">
                            {step.links.map((lk) => (
                              <a
                                key={lk.url}
                                href={lk.url}
                                target="_blank"
                                rel="noreferrer"
                                className="glass-btn rounded-full px-3 py-1.5 text-[11.5px] font-semibold inline-flex items-center gap-1.5 text-[var(--accent)]"
                              >
                                <ExternalLink className="w-3 h-3" /> {lk.label}
                              </a>
                            ))}
                          </div>
                        ) : null}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>

            {/* Phase 1 Inline NPN & Resident State Inputs */}
            {activePhase === 1 ? (
              <div className="rounded-2xl p-4 glass-subtle grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Resident License State
                  </label>
                  <select
                    className="glass-input"
                    value={licenseState}
                    onChange={(e) => setLicenseState(e.target.value)}
                  >
                    {US_STATES.map((st) => (
                      <option key={st} value={st}>
                        {st}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Your NPN (Once Issued)
                  </label>
                  <input
                    className="glass-input"
                    placeholder="e.g., 21994812"
                    value={npn}
                    onChange={(e) => setNpn(e.target.value)}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => {
                    persist(Array.from(checkedSet), { npn, licenseState });
                    onToast('License Details Saved', undefined, 'success');
                  }}
                  className="primary-glass-btn rounded-xl py-2.5 px-4 text-[13px] font-semibold cursor-pointer"
                >
                  Save License Info
                </button>
              </div>
            ) : null}

            {/* Phase 5 Inline Carrier Writing Numbers Tracker */}
            {activePhase === 5 ? (
              <div className="rounded-2xl p-4 glass-subtle flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h3 className="text-[14px] font-bold">Carrier Writing Numbers &amp; Approval Timelines</h3>
                    <p className="text-[11.5px] text-[var(--text-secondary)]">
                      Record your Agent IDs here AND remember to add every one into HCMS.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      persist(Array.from(checkedSet), { writingNumbers });
                      onToast('Writing Numbers Saved', 'Visible to your admin/upline.', 'success');
                    }}
                    className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer shrink-0"
                  >
                    Save Writing #s
                  </button>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {CARRIER_APPROVAL_TIMELINES.map((c) => (
                    <div key={c.key} className="glass-surface rounded-xl p-2.5">
                      <div className="flex items-center justify-between text-[11px] mb-1">
                        <span className="font-bold">{c.name}</span>
                        <span className="text-[var(--text-muted)]">{c.timeline}</span>
                      </div>
                      <input
                        className="glass-input !py-1.5 !text-[12.5px]"
                        placeholder="Agent ID / Writing #"
                        value={writingNumbers[c.key] || ''}
                        onChange={(e) =>
                          setWritingNumbers((prev) => ({ ...prev, [c.key]: e.target.value }))
                        }
                      />
                    </div>
                  ))}
                </div>
              </div>
            ) : null}

            {/* Phase Navigation + Final Unlock Button */}
            <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-[var(--divider)]">
              <button
                type="button"
                disabled={activePhase === 1}
                onClick={() => setActivePhase((p) => Math.max(1, p - 1))}
                className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer disabled:opacity-40"
              >
                ← Previous Phase
              </button>
              <div className="flex items-center gap-2">
                {activePhase < 6 ? (
                  <button
                    type="button"
                    onClick={() => setActivePhase((p) => Math.min(6, p + 1))}
                    className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    Next Phase <ArrowRight className="w-4 h-4" />
                  </button>
                ) : null}
                {!user.onboardingCompleted ? (
                  <button
                    type="button"
                    onClick={completeOnboarding}
                    className={`rounded-full px-5 py-2.5 text-[13px] font-semibold inline-flex items-center gap-1.5 cursor-pointer transition-all ${
                      allDone ? 'primary-glass-btn' : 'glass-btn opacity-65'
                    }`}
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {allDone
                      ? 'Complete Onboarding & Unlock Portal'
                      : `Unlock Portal (${completedRequired}/${TOTAL_REQUIRED_ONBOARDING_STEPS})`}
                  </button>
                ) : (
                  <span className="pill-ok text-[12px] font-bold px-3.5 py-2 rounded-full inline-flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5" /> Portal Unlocked
                  </span>
                )}
              </div>
            </div>
          </GlassCard>
        </>
      ) : null}

      {view === 'quicklinks' ? (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {CARRIER_QUICKLINKS.map((c) => (
            <GlassCard key={c.name} className="p-4 flex flex-col justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold">{c.name}</h3>
                <a
                  href={`tel:${c.phone}`}
                  className="text-[12.5px] font-semibold text-[var(--accent)] inline-flex items-center gap-1.5 mt-1"
                >
                  <Phone className="w-3.5 h-3.5" /> {c.phone}
                </a>
              </div>
              <a
                href={c.url}
                target="_blank"
                rel="noreferrer"
                className="glass-btn rounded-full px-3.5 py-2 text-[12px] font-semibold inline-flex items-center justify-center gap-1.5"
              >
                Open Agent Portal <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </GlassCard>
          ))}
        </div>
      ) : null}

      {view === 'schedule' ? (
        <GlassCard className="p-5 flex flex-col gap-4">
          <div>
            <h2 className="text-[17px] font-bold flex items-center gap-2">
              <CalendarClock className="w-5 h-5 text-[var(--accent)]" />
              Weekly F90 Call Schedule (PST)
            </h2>
            <p className="text-[12.5px] text-[var(--text-secondary)] mt-0.5">
              F90 trainings are required for new agents in their first 90 days. Rules: on time, on
              camera, dialing or training — notify your upline if late or absent.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-3">
            {WEEKLY_CALL_SCHEDULE.map((d) => (
              <div key={d.day} className="glass-subtle rounded-2xl p-3.5 flex flex-col gap-2">
                <p className="text-[13.5px] font-bold text-[var(--accent)]">{d.day}</p>
                <ul className="space-y-1.5 text-[12px] text-[var(--text-primary)] leading-snug">
                  {d.items.map((item) => (
                    <li key={item}>• {item}</li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </GlassCard>
      ) : null}

      {view === 'retention' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-[16px] font-bold">Closed Sale Text Message (Send Every Policy!)</h2>
              <button
                type="button"
                onClick={copyClosedText}
                className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <ClipboardCopy className="w-3.5 h-3.5" /> Copy Template
              </button>
            </div>
            <pre className="glass-subtle rounded-2xl p-4 text-[12.5px] whitespace-pre-wrap font-sans leading-relaxed text-[var(--text-primary)]">
              {CLOSED_SALE_TEXT}
            </pre>
          </GlassCard>

          <GlassCard className="p-5 lg:col-span-5 flex flex-col gap-3">
            <h2 className="text-[16px] font-bold">Policy Fall-Off Codes</h2>
            <div className="flex flex-col gap-2.5">
              {RETENTION_CODES.map((rc) => (
                <div key={rc.code} className="glass-subtle rounded-2xl p-3">
                  <span className="pill-decline text-[11px] font-bold px-2 py-0.5 rounded-full">
                    {rc.code}
                  </span>
                  <p className="text-[12.5px] text-[var(--text-secondary)] mt-1.5">{rc.meaning}</p>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      ) : null}
    </div>
  );
}
