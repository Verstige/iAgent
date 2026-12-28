import { useState } from 'react';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import {
  ArrowRight,
  Calculator,
  ClipboardCopy,
  GraduationCap,
  Layers,
  MessageSquare,
  PhoneCall,
  ShieldCheck,
  Sparkles,
} from 'lucide-react';
import { CLOSED_SALE_TEXT, RETENTION_CODES } from '../data/onboardingSteps';
import { formatCurrency } from '../utils/storage';
import { GlassCard, SegmentedControl } from './GlassUI';

type SkillsTab = 'rebuttals' | 'scripts' | 'commissions' | 'products';

const REBUTTALS: Array<{
  group: 'Intro' | 'Closing' | 'SSN' | 'Banking';
  objection: string;
  script: string;
  tip: string;
}> = [
  {
    group: 'Intro',
    objection: '“I already have a policy.”',
    script:
      'Ok, perfect! That makes my job so much easier. Did you receive your policy packet in the mail quite yet? Which carrier did you end up getting set up with? Let me just double-check that you’re not overpaying based on your health—remember how much coverage you got and your monthly payment?',
    tip: 'Never bash their existing policy—position yourself as a helpful comparison check.',
  },
  {
    group: 'Intro',
    objection: '“I’m busy, call me later.”',
    script:
      'Okay, no problem. I was actually just calling to schedule an appointment. Real quick while I have you on the phone—were you looking for coverage for just you, or you and a spouse? Usually folks want income replacement, legacy, or funeral expenses. Which is it for you?',
    tip: 'Keep your tone calm and brief; pivot directly into one easy question.',
  },
  {
    group: 'Intro',
    objection: '“Not interested.”',
    script:
      'Usually when people say that, it’s because the pricing they were quoted previously was high. Is that maybe why you weren’t interested? Looking at your file, you may qualify for one of our preferred carriers—just to confirm, your DOB is ___?',
    tip: 'Acknowledge price fatigue calmly and re-anchor on preferred carrier rates.',
  },
  {
    group: 'Intro',
    objection: '“That wasn’t me / I didn’t fill it out.”',
    script:
      'Got it—looks like you may have started an unfinished quote by accident, which is totally fine. I have you listed as a non-smoker, is that right? Even if you don’t remember submitting it, I want to make sure you see the preferred option you qualify for. Grab a pen and paper when you’re ready.',
    tip: 'Stay confident, unhurried, and zero-pressure.',
  },
  {
    group: 'Closing',
    objection: '“I need to think about it / talk to my spouse.”',
    script:
      'Okay, that’s fine—usually when people say they need to think about it or check with their spouse, it’s because the price is just a little outside their budget. Is that the case? What would be a manageable monthly payment—$50 or $75/mo? It’s better to start small and lock something in today.',
    tip: 'Reassure them nothing drafts today—submit for qualification and lock in their rate.',
  },
  {
    group: 'Closing',
    objection: '“That’s too expensive, I can’t afford that.”',
    script:
      'What monthly payment would be comfortable that you know fits your budget—$50 or $75/mo? I actually have a base starter option right around that number. Let’s start small today so your family has protection in place, and you can always increase it later.',
    tip: 'Use the 3-step downclose (Option C → smaller tier → bare-minimum starter plan).',
  },
  {
    group: 'SSN',
    objection: 'Hesitates when asked for SSN',
    script:
      'For any insurer to approve coverage without a medical exam, they verify health by running your SSN through the MIB (Medical Information Bureau) and prescription history. Go ahead with your social whenever you’re ready—and if you’d like, I’m texting you the official state license lookup link right now so you can verify my license first.',
    tip: 'Text your state license lookup link + share screen on Zoom/CrankWheel when needed.',
  },
  {
    group: 'Banking',
    objection: 'Hesitates when asked for banking info',
    script:
      'I completely understand your hesitation. Insurers require valid U.S. banking info for two reasons: (1) to match the account name to your identity to prevent fraud, and (2) to confirm a valid U.S. bank account. Nothing comes out until your chosen date—checking or savings?',
    tip: 'Always offer to share your screen via Zoom or CrankWheel so they feel secure.',
  },
];

const SCRIPTS: Array<{ title: string; badge: string; body: string }> = [
  {
    title: 'Phone Habits & Assumptive Tone',
    badge: 'Foundation',
    body: '• Sales are made or lost in the first 10 seconds.\n• Call every lead 7–10 times before moving on; aim for 50 dials/hour in call sessions.\n• Swap “Can I have your ___?” → “What is your ___?”\n• Write down height, weight, address, DOB, beneficiary & meds ONCE so you never repeat questions.\n• Loud, commanding, calm, assumptive, and professional.',
  },
  {
    title: 'How to Downclose (Option A → B → C → Starter)',
    badge: 'Closing',
    body: '1. Present Options A ($40k / $320), B ($30k / $240), and C ($20k / $160).\n2. If none fit: “Option C is what most people go with—would $160/mo work?”\n3. Work down cleanly until you hit their comfortable monthly budget ($15k, $10k, bare minimum).\n4. Save SSN for last: confirm all details first, then simply ask: “And your social?”',
  },
  {
    title: 'Accidental Death Upsell (Double Indemnity)',
    badge: 'Upsell',
    body: '“[Insurance Company] also offers the accidental death benefit rider (double indemnity). If you were to pass from an accident, instead of $30,000 it would pay double—$60,000—for just an extra ~$7.20/mo. Did you want to add that on?”',
  },
  {
    title: 'Virtual Screen-Share Close',
    badge: 'Remote Close',
    body: '“Since we’re doing this virtually, I’m going to share my screen so we can go through everything together in real time. For your protection, I don’t store or save any personal or banking information—everything is entered securely during the call.”',
  },
  {
    title: 'Referral Ask (Right After Every Close)',
    badge: 'Referrals',
    body: '“If you liked working with me and had a good experience, anybody you introduce me to—family, friend, or coworker—I offer a referral bonus of $100 per paid policy (up to 5). Who would you like to introduce first?”',
  },
  {
    title: 'Closed Sale Text Message (Send Immediately)',
    badge: 'Retention',
    body: CLOSED_SALE_TEXT,
  },
];

export function EducationView({
  onOpenExamPrep,
  onToast,
}: {
  onOpenExamPrep: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const [subTab, setSubTab] = useState<SkillsTab>('rebuttals');
  useScrollResetOnChange(subTab);
  const [rebGroup, setRebGroup] = useState<'All' | 'Intro' | 'Closing' | 'SSN' | 'Banking'>('All');
  const [monthlyPrem, setMonthlyPrem] = useState(100);
  const [compLevel, setCompLevel] = useState(90);
  const [overrideSpread, setOverrideSpread] = useState(15);

  const ap = monthlyPrem * 12;
  const grossComm = ap * (compLevel / 100);
  const advance9Mo = grossComm * 0.75;
  const backend3Mo = grossComm * 0.25;
  const ovrMonthly = ap * (overrideSpread / 100);

  const copy = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onToast(`Copied ${label}`, 'Ready for your call or text.', 'success');
    } catch {
      onToast('Copy unavailable', 'Select and copy manually.', 'warning');
    }
  };

  const visibleRebuttals = REBUTTALS.filter((r) => rebGroup === 'All' || r.group === rebGroup);

  return (
    <div className="flex flex-col gap-5 animate-in">
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight flex items-center gap-2">
            <GraduationCap className="w-6 h-6 text-[var(--accent)]" />
            Education &amp; Field Skills Lab
          </h1>
          <p className="text-[13px] text-[var(--text-secondary)] mt-0.5">
            Sharpen presentations, rebuttals, closing flow, commissions math, and product mastery.
          </p>
        </div>
        <button
          type="button"
          onClick={onOpenExamPrep}
          className="glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          State Exam Prep (Onboarding) <ArrowRight className="w-3.5 h-3.5 text-[var(--accent)]" />
        </button>
      </div>

      <SegmentedControl<SkillsTab>
        value={subTab}
        onChange={setSubTab}
        options={[
          { value: 'rebuttals', label: 'Objections & Rebuttals', badge: REBUTTALS.length },
          { value: 'scripts', label: 'Scripts & Retention', badge: SCRIPTS.length },
          { value: 'commissions', label: '5 Pillars & Calc' },
          { value: 'products', label: 'Product Mastery' },
        ]}
      />

      {subTab === 'rebuttals' ? (
        <div className="flex flex-col gap-4">
          <div className="flex flex-wrap gap-1.5">
            {(['All', 'Intro', 'Closing', 'SSN', 'Banking'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => setRebGroup(g)}
                className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold cursor-pointer ${
                  rebGroup === g ? 'primary-glass-btn' : 'glass-btn'
                }`}
              >
                {g}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {visibleRebuttals.map((r) => (
              <GlassCard key={r.objection} className="p-5 flex flex-col gap-3">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--accent)]">
                      {r.group} Rebuttal
                    </span>
                    <h3 className="text-[15.5px] font-bold mt-0.5">{r.objection}</h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy(r.objection, r.script)}
                    className="glass-btn rounded-full p-2 cursor-pointer shrink-0"
                    title="Copy rebuttal script"
                  >
                    <ClipboardCopy className="w-3.5 h-3.5" />
                  </button>
                </div>
                <div className="rounded-2xl p-3.5 bg-[var(--accent-soft)]/70 border border-[var(--accent)]/20 text-[13px] italic leading-relaxed">
                  “{r.script}”
                </div>
                <p className="text-[12px] text-[var(--text-secondary)] flex items-start gap-1.5">
                  <Sparkles className="w-3.5 h-3.5 text-[var(--accent)] shrink-0 mt-0.5" />
                  <span>{r.tip}</span>
                </p>
              </GlassCard>
            ))}
          </div>
        </div>
      ) : null}

      {subTab === 'scripts' ? (
        <div className="flex flex-col gap-5">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {SCRIPTS.map((s) => (
              <GlassCard key={s.title} className="p-5 flex flex-col gap-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <span className="text-[12px] font-bold uppercase tracking-wider text-[var(--accent)]">
                      {s.badge}
                    </span>
                    <h3 className="text-[15.5px] font-bold mt-0.5 flex items-center gap-2">
                      {s.badge === 'Retention' ? (
                        <MessageSquare className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <PhoneCall className="w-4 h-4 text-[var(--accent)]" />
                      )}
                      {s.title}
                    </h3>
                  </div>
                  <button
                    type="button"
                    onClick={() => copy(s.title, s.body)}
                    className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0"
                  >
                    <ClipboardCopy className="w-3 h-3" /> Copy
                  </button>
                </div>
                <pre className="glass-subtle rounded-2xl p-3.5 text-[12.5px] whitespace-pre-wrap font-sans leading-relaxed text-[var(--text-primary)]">
                  {s.body}
                </pre>
              </GlassCard>
            ))}
          </div>

          <GlassCard className="p-5">
            <h3 className="text-[15px] font-bold mb-3">Policy Fall-Off &amp; Retention Codes</h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {RETENTION_CODES.map((rc) => (
                <div key={rc.code} className="glass-subtle rounded-2xl p-3">
                  <span className="pill-decline text-[12px] font-bold px-2 py-0.5 rounded-full">
                    {rc.code}
                  </span>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-1.5">{rc.meaning}</p>
                </div>
              ))}
            </div>
          </GlassCard>
        </div>
      ) : null}

      {subTab === 'commissions' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <GlassCard variant="strong" className="p-5 lg:col-span-5 flex flex-col gap-4">
            <h2 className="text-[16px] font-bold flex items-center gap-2">
              <Calculator className="w-5 h-5 text-[var(--accent)]" />
              Commission &amp; Override Calculator
            </h2>
            <div className="space-y-3">
              <div>
                <div className="flex justify-between text-[12px] font-semibold mb-1">
                  <span>Monthly Premium</span>
                  <span className="text-[var(--accent)]">${monthlyPrem}/mo</span>
                </div>
                <input
                  type="range"
                  min={25}
                  max={500}
                  step={5}
                  className="ios-slider w-full"
                  value={monthlyPrem}
                  onChange={(e) => setMonthlyPrem(Number(e.target.value))}
                />
              </div>
              <div>
                <div className="flex justify-between text-[12px] font-semibold mb-1">
                  <span>Contract Comp Level</span>
                  <span className="text-[var(--accent)]">{compLevel}%</span>
                </div>
                <input
                  type="range"
                  min={70}
                  max={140}
                  step={5}
                  className="ios-slider w-full"
                  value={compLevel}
                  onChange={(e) => setCompLevel(Number(e.target.value))}
                />
              </div>
              <div>
                <div className="flex justify-between text-[12px] font-semibold mb-1">
                  <span>Team Override Spread (if Builder)</span>
                  <span className="text-[var(--accent)]">{overrideSpread}%</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={40}
                  step={5}
                  className="ios-slider w-full"
                  value={overrideSpread}
                  onChange={(e) => setOverrideSpread(Number(e.target.value))}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5 pt-2">
              <div className="glass-subtle rounded-2xl p-3">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">AP (Mo × 12)</p>
                <p className="text-xl font-bold mt-0.5">{formatCurrency(ap)}</p>
              </div>
              <div className="glass-subtle rounded-2xl p-3">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">Total Comm</p>
                <p className="text-xl font-bold mt-0.5 text-emerald-500">{formatCurrency(grossComm)}</p>
              </div>
              <div className="glass-subtle rounded-2xl p-3">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">75% Advance (9 Mo)</p>
                <p className="text-lg font-bold mt-0.5 text-[var(--accent)]">{formatCurrency(advance9Mo)}</p>
              </div>
              <div className="glass-subtle rounded-2xl p-3">
                <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">25% Backend (Mos 10–12)</p>
                <p className="text-lg font-bold mt-0.5">{formatCurrency(backend3Mo)}</p>
              </div>
            </div>
            <div className="rounded-2xl p-3 bg-[var(--accent-soft)] border border-[var(--accent)]/20 text-[12px]">
              <strong>Builder Override Example:</strong> On {formatCurrency(ap)} team AP at a{' '}
              {overrideSpread}% spread = <strong>{formatCurrency(ovrMonthly)}</strong> gross override
              ({formatCurrency(ovrMonthly * 0.75)} advance + {formatCurrency(ovrMonthly * 0.25)} backend).
            </div>
          </GlassCard>

          <GlassCard className="p-5 lg:col-span-7 flex flex-col gap-3">
            <h2 className="text-[16px] font-bold">5 Pillars of Income (Blueprint Summary)</h2>
            {[
              {
                num: 1,
                title: 'Advances (75% / 9-Month Upfront)',
                desc: 'When a client pays their first premium, carriers typically advance 75% of your first-year commission upfront (e.g., $1,200 AP × 100% × 0.75 = $900 advance).',
              },
              {
                num: 2,
                title: 'Backends (25% / Months 10–12)',
                desc: 'The remaining 25% pays evenly across months 10, 11, and 12 as the policy stays active. By Month 12, you stack 3 months of backends alongside new advances.',
              },
              {
                num: 3,
                title: 'Residuals / Renewals (Month 13+)',
                desc: 'Permanent policies often pay 3–8% monthly starting in Month 13 for years or lifetime (most term plans do not pay ongoing residuals).',
              },
              {
                num: 4,
                title: 'Bonuses & Carrier Incentives',
                desc: 'Production trips, carrier bonuses, and promotion milestones (requires accurate writing numbers entered into HCMS!).',
              },
              {
                num: 5,
                title: 'Overrides (Team Commissions)',
                desc: 'Managerial spread earned on downline production (e.g., 105% upline − 85% agent = 20% spread), paid in advances, backends, and renewals.',
              },
            ].map((p) => (
              <div key={p.num} className="glass-subtle rounded-2xl p-3.5 flex items-start gap-3">
                <span className="w-7 h-7 rounded-full primary-glass-btn text-[12px] font-bold flex items-center justify-center shrink-0">
                  {p.num}
                </span>
                <div>
                  <p className="text-[13.5px] font-bold">{p.title}</p>
                  <p className="text-[12px] text-[var(--text-secondary)] mt-0.5 leading-snug">
                    {p.desc}
                  </p>
                </div>
              </div>
            ))}
          </GlassCard>
        </div>
      ) : null}

      {subTab === 'products' ? (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {[
            {
              title: 'Whole Life / Final Expense',
              icon: ShieldCheck,
              points: [
                'Permanent lifetime coverage; locked-in premiums never rise.',
                'Guaranteed death benefit + modest cash value.',
                'Lineup: Americo Eagle Select, Mutual of Omaha Living Promise, American Amicable Senior Choice, Corebridge SimpliNow/GIWL, Transamerica FE, Ethos, Aetna.',
              ],
            },
            {
              title: 'Term Life / Mortgage Protection',
              icon: Layers,
              points: [
                'Pure high-impact coverage for 10, 20, or 30 years at lowest cost.',
                'Ideal for income replacement, families & mortgage payoff.',
                'Lineup: Americo Term 100/125/CBO 100, MoO Term Life Express, American Amicable Term Made Simple, Transamerica Trendsetter, InstaBrain, Ladder, Ethos.',
              ],
            },
            {
              title: 'Indexed Universal Life (IUL)',
              icon: Sparkles,
              points: [
                'Permanent flexible coverage with index-linked cash value (0% floor against market losses).',
                'Tax-advantaged policy loans & living benefits riders.',
                'Lineup: National Life Group, Mutual of Omaha IULE, Americo Instant Decision IUL, American Amicable Intelligent Choice, F&G, Transamerica, Ethos Ameritas.',
              ],
            },
          ].map(({ title, icon: Icon, points }) => (
            <GlassCard key={title} className="p-5 flex flex-col gap-3">
              <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                <Icon className="w-5 h-5" />
              </div>
              <h3 className="text-[16px] font-bold">{title}</h3>
              <ul className="space-y-1.5 text-[12.5px] text-[var(--text-secondary)] leading-snug">
                {points.map((pt) => (
                  <li key={pt} className="flex items-start gap-1.5">
                    <span className="text-[var(--accent)] mt-0.5">•</span>
                    <span>{pt}</span>
                  </li>
                ))}
              </ul>
            </GlassCard>
          ))}
        </div>
      ) : null}
    </div>
  );
}
