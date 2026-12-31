import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Compass,
  Layers,
  Lock,
  Moon,
  Pill,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { api, type AuthUser } from '../services/api';
import type { AppearanceMode } from '../types';
import { cycleTheme, getThemeLabel, resolveTheme } from '../utils/theme';
import { ApplicationModal } from './ApplicationModal';
import { ComparisonSection } from './ComparisonSection';
import { GlassCard, ListGroup } from './GlassUI';

const RAILWAY_APP_URL = 'https://iagentsystem.com';

export function LandingView({
  appearance,
  onToggleAppearance,
  cloudAvailable,
  onAuthenticated,
  onEnterDemo,
}: {
  appearance: AppearanceMode;
  onToggleAppearance: () => void;
  cloudAvailable: boolean;
  onAuthenticated: (user: AuthUser) => void;
  onEnterDemo: () => void;
}) {
  const activeTheme = resolveTheme(appearance);
  const themeLabel = getThemeLabel(appearance);
  const nextThemeLabel = getThemeLabel(cycleTheme(appearance));
  const [authModal, setAuthModal] = useState<'login' | 'signup' | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') || params.get('ref') ? 'signup' : null;
  });
  const [showApplyModal, setShowApplyModal] = useState(false);

  // Track incoming affiliate referral link clicks (?ref=CODE) across session & 30-day localStorage
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const ref = (params.get('ref') || '').trim().toUpperCase();
    if (!ref) return;
    try {
      sessionStorage.setItem('iagent_ref_code', ref);
    } catch {
      // ignore storage restrictions
    }
    try {
      localStorage.setItem(
        'iagent_ref_code_v2',
        JSON.stringify({ code: ref, expiresAt: Date.now() + 30 * 24 * 60 * 60 * 1000 })
      );
    } catch {
      // ignore storage restrictions
    }
    if (cloudAvailable) {
      fetch(`/api/affiliates/ref/${encodeURIComponent(ref)}`).catch(() => {});
    }
  }, [cloudAvailable]);

  return (
    <div className="min-h-dvh relative flex flex-col bg-[var(--bg-base)] text-[var(--text-primary)]">
      <div className="ambient-canvas" aria-hidden="true" />

      {/* Quiet Fixed Frosted Navbar */}
      <header className="fixed top-0 left-0 right-0 z-30 w-full border-b border-[var(--divider)] bg-[var(--glass-bg-elevated)] backdrop-blur-xl safe-pt">
        <div className="mx-auto flex w-full max-w-[1160px] items-center justify-between gap-3 px-4 py-2.5 md:py-3 md:px-8">
          <div className="flex items-center gap-2.5">
            <img
              src="/brand/iagent-mark-v4.svg"
              alt="iAgent"
              className="h-8 w-8 sm:h-9 sm:w-9 rounded-[10px] object-contain"
            />
            <span className="text-[17px] font-semibold tracking-tight text-[var(--text-primary)]">
              iAgent
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-7 text-[13.5px] font-medium text-[var(--text-secondary)]">
            <a href="#features" className="hover:text-[var(--text-primary)] transition-colors">
              Features
            </a>
            <a href="#compare" className="hover:text-[var(--text-primary)] transition-colors">
              Compare
            </a>
            <a href="#pricing" className="hover:text-[var(--text-primary)] transition-colors">
              Pricing
            </a>
            <a href="#faq" className="hover:text-[var(--text-primary)] transition-colors">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAppearance}
              className="w-11 h-11 md:w-9 md:h-9 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-primary)] cursor-pointer transition-colors"
              aria-label={`Theme: ${themeLabel}. Switch to ${nextThemeLabel}`}
              title={`Theme: ${themeLabel} → ${nextThemeLabel}`}
            >
              {activeTheme === 'white' ? (
                <Sun className="w-4 h-4" />
              ) : activeTheme === 'black' ? (
                <Moon className="w-4 h-4" />
              ) : (
                <Layers className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setAuthModal('login')}
              className="glass-btn rounded-full px-4 h-11 md:h-9 text-[13px] font-medium cursor-pointer"
            >
              Log in
            </button>
            <button
              type="button"
              onClick={() => setAuthModal('signup')}
              className="primary-glass-btn rounded-full px-4 h-9 text-[13px] font-medium cursor-pointer hidden sm:inline-flex items-center"
            >
              Get started
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10 flex-1 max-w-[1160px] w-full mx-auto px-4 md:px-8 pt-[calc(8.5rem+env(safe-area-inset-top,0px))] md:pt-36 pb-[calc(5rem+env(safe-area-inset-bottom))] flex flex-col gap-24 md:gap-28">
        {/* Hero */}
        <section className="flex flex-col items-center text-center gap-6">
          <p className="text-[13px] font-medium text-[var(--text-muted)]">
            Built for modern life insurance agencies
          </p>

          <h1 className="max-w-3xl text-[36px] sm:text-[54px] md:text-[64px] font-bold tracking-[-0.035em] leading-[1.06] text-[var(--text-primary)]">
            The operating system for life agencies.
          </h1>

          <p className="max-w-2xl text-[16px] md:text-[18px] text-[var(--text-secondary)] leading-relaxed">
            Automate outbound AI voice calls and SMS, screen 35+ health conditions and 226
            medications live, follow a guided call script, and keep every transcript, callback, and
            policy inside one calm workspace.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setShowApplyModal(true)}
              className="primary-glass-btn rounded-full px-6 h-11 text-[14.5px] font-medium inline-flex items-center gap-2 cursor-pointer"
            >
              Apply to join
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={onEnterDemo}
              className="glass-btn rounded-full px-6 h-11 text-[14.5px] font-medium cursor-pointer"
            >
              Try interactive demo
            </button>
          </div>

          {/* Serene App Preview Window */}
          <div className="mt-8 w-full max-w-5xl text-left">
            <div className="glass-strong rounded-[24px] overflow-hidden">
              <div className="flex items-center justify-between border-b border-[var(--divider)] px-5 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-black/15 dark:bg-white/20" />
                  <span className="h-2.5 w-2.5 rounded-full bg-black/15 dark:bg-white/20" />
                  <span className="h-2.5 w-2.5 rounded-full bg-black/15 dark:bg-white/20" />
                  <span className="ml-2 text-[12px] font-medium text-[var(--text-muted)]">
                    iAgent workspace
                  </span>
                </div>
                <span className="pill-ok rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                  Cloud synced
                </span>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 divide-y md:divide-y-0 md:divide-x divide-[var(--divider)]">
                <div className="p-6 space-y-2.5">
                  <p className="text-[12px] font-medium text-[var(--text-muted)]">AI call center</p>
                  <p className="text-[16px] font-semibold text-[var(--text-primary)]">
                    Active call · Answered
                  </p>
                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    Real-time recording, sentiment summary, and full transcript synced straight to
                    CRM follow-up.
                  </p>
                  <div className="flex items-end gap-1 pt-2 h-8">
                    {[30, 55, 40, 80, 65, 95, 50, 75, 45, 60].map((h, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-full bg-[var(--text-muted)]/35"
                        style={{ height: `${Math.round(h * 0.28)}px` }}
                      />
                    ))}
                  </div>
                </div>

                <div className="p-6 space-y-2.5">
                  <p className="text-[12px] font-medium text-[var(--text-muted)]">5-carrier Rx engine</p>
                  <p className="text-[16px] font-semibold text-[var(--text-primary)]">
                    Transamerica Select
                  </p>
                  <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">
                    Immediate level · 35 conditions and 226 Rx meds screened with instant backup
                    pivot.
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-2">
                    <span className="pill-ok rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                      Day-one eligible
                    </span>
                    <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                      Living benefits
                    </span>
                  </div>
                </div>

                <div className="p-6 space-y-2.5">
                  <p className="text-[12px] font-medium text-[var(--text-muted)]">Monthly production</p>
                  <p className="text-[28px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                    $148,200
                  </p>
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    Team roll-up AP · 12 AI-booked callbacks synced directly to Tasks.
                  </p>
                  <div className="flex items-end gap-1.5 h-8 pt-1">
                    {[35, 50, 42, 68, 78, 96].map((h, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-t-[4px] bg-[var(--accent)]/75"
                        style={{ height: `${h}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Trusted IMOs & agencies */}
        <section aria-label="Trusted agencies and IMOs" className="-mt-12 md:-mt-16">
          <p className="mb-7 sm:mb-9 text-center text-[11px] sm:text-xs font-medium uppercase tracking-[0.2em] text-[var(--text-muted)]">
            Trusted by agents at top agencies &amp; IMOs
          </p>
          <div className="trusted-imo-marquee relative overflow-hidden py-3 sm:py-4">
            <div
              className="trusted-imo-track flex w-max items-center"
              aria-label="Family First Life, Symmetry Financial Group, Equis Financial, PHP Agency, Integrity Marketing Group, All-Star, World Financial Group, and Experior Financial Group"
            >
              {[0, 1].map((copy) => (
                <div
                  key={copy}
                  aria-hidden={copy === 1}
                  className="flex shrink-0 items-center gap-12 sm:gap-20 pr-12 sm:pr-20"
                >
                  <img
                    src="/logos/imos/family-first-life-white.png"
                    alt="Family First Life — An Integrity Company"
                    className="trusted-imo-logo h-[34px] sm:h-[40px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                  <span className="trusted-imo-logo inline-flex flex-col items-center gap-1 select-none" aria-label="All-Star">
                    <img
                      src="/logos/imos/all-star-white.png"
                      alt="All-Star"
                      className="h-[24px] sm:h-[28px] w-auto"
                      loading="eager"
                      decoding="async"
                    />
                    <span className="text-[8px] sm:text-[9px] font-bold italic tracking-[0.22em] leading-none text-white">
                      ALL-STAR
                    </span>
                  </span>
                  <img
                    src="/logos/imos/symmetry.svg"
                    alt="Symmetry Financial Group"
                    className="trusted-imo-logo h-[28px] sm:h-[34px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                  <img
                    src="/logos/imos/equis-financial-white.png"
                    alt="Equis Financial — An Integrity Company"
                    className="trusted-imo-logo h-[38px] sm:h-[44px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                  <img
                    src="/logos/imos/php-agency-white.png"
                    alt="PHP Agency — An Integrity Company"
                    className="trusted-imo-logo h-[38px] sm:h-[44px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                  <img
                    src="/logos/imos/integrity.svg"
                    alt="Integrity Marketing Group"
                    className="trusted-imo-logo h-[26px] sm:h-[30px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                  <img
                    src="/logos/imos/wfg-white.png"
                    alt="World Financial Group"
                    className="trusted-imo-logo h-[36px] sm:h-[42px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                  <img
                    src="/logos/imos/experior.svg"
                    alt="Experior Financial Group"
                    className="trusted-imo-logo h-[38px] sm:h-[44px] w-auto"
                    loading="eager"
                    decoding="async"
                  />
                </div>
              ))}
            </div>
          </div>
        </section>

        {/* Metrics Strip */}
        <ListGroup className="grid grid-cols-2 lg:grid-cols-4 divide-x-0 lg:divide-x divide-[var(--divider)]">
          {[
            { value: '35+', label: 'Health conditions', sub: 'Real-time knockouts' },
            { value: '226', label: 'Medications mapped', sub: 'Instant Rx lookup' },
            { value: '24/7', label: 'AI voice & SMS', sub: 'Native voice engine' },
            { value: '10-step', label: 'Guided call script', sub: 'Split-screen flow' },
          ].map((stat, idx) => (
            <div
              key={stat.label}
              className={`px-6 py-6 border-t-0 ${
                idx >= 2 ? 'border-t border-[var(--divider)] lg:border-t-0' : ''
              } ${idx % 2 === 1 ? 'border-l border-[var(--divider)] lg:border-l-0' : ''}`}
            >
              <div className="text-[30px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                {stat.value}
              </div>
              <div className="mt-1 text-[14px] font-medium text-[var(--text-primary)]">{stat.label}</div>
              <div className="mt-0.5 text-[12.5px] text-[var(--text-muted)]">{stat.sub}</div>
            </div>
          ))}
        </ListGroup>

        {/* Sneak Peek Slideshow */}
        <BackOfficeSlideshow />

        {/* Features Grid */}
        <section id="features" className="flex flex-col gap-10">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="type-large-title">Everything your agency needs in one place</h2>
            <p className="text-[15px] text-[var(--text-secondary)] mt-2.5 leading-relaxed">
              Designed for live phone calls, kitchen-table presentations, and growing teams.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-x-8 gap-y-10">
            {[
              {
                Icon: Compass,
                title: 'Guided call walkthrough',
                desc: 'Switch between agent copilot and client view while carrier rankings, pitches, and the pivot ladder update live.',
              },
              {
                Icon: Pill,
                title: '35 conditions & 226 Rx meds',
                desc: 'Instant screening across Mutual of Omaha, Americo, Corebridge, Transamerica, and Instabrain.',
              },
              {
                Icon: Users,
                title: 'Built-in CRM & contract sheet',
                desc: 'Pipeline view, policy & AP tracking, reminders, activity timelines, and one-click copy fields for e-apps.',
              },
              {
                Icon: BarChart3,
                title: 'Business & team analytics',
                desc: 'Track personal AP, downline AP, carrier mix, funnel conversion, and estimated overrides.',
              },
              {
                Icon: Bot,
                title: 'iAgent AI & CoachAI',
                desc: 'Ask about clients, overdue tasks, AP, medications, objections, or chargebacks with instant answers and Growth coaching.',
              },
              {
                Icon: Lock,
                title: 'Cloud accounts & security',
                desc: 'Isolated workspaces with encrypted sign-in, protected sessions, and strict per-agent data privacy.',
              },
            ].map(({ Icon, title, desc }) => (
              <div key={title} className="flex flex-col gap-3">
                <div className="w-10 h-10 rounded-[12px] bg-[var(--bg-fill)] text-[var(--text-primary)] flex items-center justify-center">
                  <Icon className="w-5 h-5" strokeWidth={1.75} />
                </div>
                <h3 className="text-[16px] font-semibold tracking-tight text-[var(--text-primary)]">
                  {title}
                </h3>
                <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">{desc}</p>
              </div>
            ))}
          </div>
        </section>

        {/* Team Invite Highlight */}
        <section id="teams">
          <GlassCard variant="strong" className="p-8 md:p-10 grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
            <div className="lg:col-span-7 space-y-3">
              <p className="text-[13px] font-medium text-[var(--text-muted)]">
                Agency hierarchy
              </p>
              <h2 className="type-title-1">
                Invite your team. Every sale rolls up automatically.
              </h2>
              <p className="text-[14.5px] text-[var(--text-secondary)] leading-relaxed">
                Every agency owner gets a personal invite code. New agents work inside their own
                private CRM while every policy feeds your analytics, leaderboard, and overrides.
              </p>
            </div>
            <div className="lg:col-span-5 flex flex-wrap gap-3 lg:justify-end">
              <button
                type="button"
                onClick={() => setAuthModal('signup')}
                className="primary-glass-btn rounded-full px-6 h-11 text-[14px] font-medium inline-flex items-center gap-2 cursor-pointer"
              >
                Start agency account
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </GlassCard>
        </section>

        {/* Comparison Chart & Savings Calculator */}
        <ComparisonSection onSelectTier={() => setAuthModal('signup')} />

        {/* Pricing Section */}
        <section id="pricing" className="space-y-8">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="type-large-title">Simple, transparent pricing</h2>
            <p className="mt-2 text-[15px] text-[var(--text-secondary)]">
              Start with a free workspace, then add paid tools when you need them. Cancel paid plans anytime.
            </p>
          </div>
          <p className="text-center text-sm">Free includes a team workspace, CRM and Kanban for up to 150 contacts, tasks, agency chat, profile and affiliate link. Starter adds Gmail, Google Calendar booking and basic Copilot. Growth adds full Copilot, Live Coach, AI Outreach and Campaigns.</p>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-5 gap-4">
            {[
              {
                name: 'Free',
                price: '$0',
                credits: 'No payment required',
                sub: 'Start here',
                features: ['CRM and Kanban for up to 150 contacts', 'Agency chat and tasks', 'Profile and personal affiliate link'],
                featured: false,
              },
              {
                name: 'Starter',
                price: '$49.99',
                credits: '300 credits / mo',
                sub: 'New agents',
                features: ['Full CRM, script & Rx engine', 'Gmail + Google Calendar booking', 'Basic Copilot chat, reads & insights', '300 monthly credits; Outreach requires Growth', 'Campaign viewing; upgrade to build & automate'],
                featured: false,
              },
              {
                name: 'Growth',
                price: '$99',
                credits: '900 credits / mo',
                sub: 'Most popular',
                features: ['Everything in Starter', '~180 Standard AI call mins', 'AI Outreach calls & smart messaging', 'Campaign builder & scheduled automations', 'Full Live Coach, including voice', 'Copilot confirmed edits & sends'],
                featured: true,
              },
              {
                name: 'Pro',
                price: '$179',
                credits: '2,000 credits / mo',
                sub: 'Top producers',
                features: ['Everything in Growth', '2,000 credits per account', '~400 Standard AI call mins', 'No bundled seats or pooled credits'],
                featured: false,
              },
              {
                name: 'Agency',
                price: '$299.99',
                credits: '4,500 credits / mo',
                sub: 'Teams & leaders',
                features: ['Everything in Growth', '4,500 credits per account', 'Business portal: leadership permission required', 'Downline snapshots: leadership permission required', 'No bundled seats or pooled credits'],
                featured: false,
              },
            ].map((tier) => (
              <GlassCard
                key={tier.name}
                variant={tier.featured ? 'strong' : 'default'}
                className={`p-6 flex flex-col justify-between ${
                  tier.featured ? 'ring-1 ring-[var(--accent)]' : ''
                }`}
              >
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <h3 className="text-[17px] font-semibold text-[var(--text-primary)]">{tier.name}</h3>
                    <span className="pill-neutral rounded-full px-2.5 py-0.5 text-[12px] font-medium">
                      {tier.sub}
                    </span>
                  </div>
                  <div className="mt-4 flex items-baseline gap-1">
                    <span className="text-[34px] font-bold tracking-tight tabular-nums text-[var(--text-primary)]">
                      {tier.price}
                    </span>
                    <span className="text-[13px] text-[var(--text-muted)]">/mo</span>
                  </div>
                  <div className="mt-1 text-[12.5px] font-medium text-[var(--text-secondary)]">
                    {tier.credits}
                  </div>
                  <ul className="mt-5 space-y-2.5 text-[13px] text-[var(--text-secondary)]">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-start gap-2">
                        <span className="text-[var(--status-ok)] font-medium">✓</span>
                        <span>{f}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModal('signup')}
                  className={`mt-6 w-full rounded-full h-10 text-[13px] font-medium transition cursor-pointer ${
                    tier.featured ? 'primary-glass-btn' : 'glass-btn'
                  }`}
                >
                  Start {tier.name}
                </button>
              </GlassCard>
            ))}
          </div>
          <div className="overflow-x-auto rounded-2xl border border-[var(--divider)]">
            <table className="w-full text-sm text-left">
              <caption className="p-4 text-left font-semibold">Compare monthly plans</caption>
              <thead><tr>{['Feature', 'Free · $0', 'Starter · $49.99', 'Growth · $99', 'Pro · $179', 'Agency · $299.99'].map(label => <th key={label} scope="col" className="p-4 border-b border-[var(--divider)]">{label}</th>)}</tr></thead>
              <tbody>{[
                ['CRM contacts', 'Up to 150', 'Included', 'Included', 'Included', 'Included'],
                ['Kanban contacts', 'Up to 150', 'Included', 'Included', 'Included', 'Included'],
                ['Tasks, agency chat, profile & affiliate link', 'Included', 'Included', 'Included', 'Included', 'Included'],
                ['CRM, script & Rx engine', 'Included', 'Included', 'Included', 'Included', 'Included'],
                ['Gmail + Google Calendar booking', 'Upgrade to Starter', 'Included', 'Included', 'Included', 'Included'],
                ['Basic Copilot: chat, reads & insights', 'Upgrade to Starter', 'Included', 'Included', 'Included', 'Included'],
                ['Full Live Coach, including voice', 'Upgrade to Growth', 'Upgrade to Growth', 'Included', 'Included', 'Included'],
                ['Copilot confirmed edits & sends', 'Upgrade to Growth', 'Upgrade to Growth', 'Included', 'Included', 'Included'],
                ['AI Outreach calls & messaging', 'Upgrade to Growth', 'Upgrade to Growth', 'Included', 'Included', 'Included'],
                ['Campaigns & automations', 'Upgrade to Starter', 'View existing only', 'Included', 'Included', 'Included'],
                ['Standard AI call minutes (approximate)', 'Unavailable', 'Outreach unavailable', '180', '400', '900'],
                ['AI calling, SMS & outreach email volume', 'Upgrade to Growth', 'Upgrade to Growth', 'Included with paid credits', 'Included with paid credits', 'Included with paid credits'],
                ['Branding controls', 'Upgrade to Starter', 'Included', 'Included', 'Included', 'Included'],
                ['Hierarchy controls', 'Upgrade to Starter', 'Leadership permission', 'Leadership permission', 'Leadership permission', 'Leadership permission'],
                ['Public booking & Google Calendar', 'Upgrade to Starter', 'Included', 'Included', 'Included', 'Included'],
                ['Public quote link', 'Included', 'Included', 'Included', 'Included', 'Included'],
                ['Credits per account / 30 days', 'None', '300', '900', '2,000', '4,500'],
                ['Business portal & downline snapshots', 'Basic monitoring', 'Leadership permission', 'Leadership permission', 'Leadership permission', 'Leadership permission'],
                ['AI Outreach parallel lines', 'Unavailable', 'Unavailable', 'Unavailable', 'Unavailable', 'Unavailable'],
              ].map(([feature, ...values]) => <tr key={feature}><th scope="row" className="p-4 font-medium border-b border-[var(--divider)]">{feature}</th>{values.map((value, index) => <td key={index} className="p-4 border-b border-[var(--divider)] text-[var(--text-secondary)]">{value}</td>)}</tr>)}</tbody>
            </table>
          </div>
          <p className="text-center text-sm text-[var(--text-secondary)]">Plans are per account. Leadership and administrator views require separate permissions. Call-minute estimates assume Standard AI calls; mixed usage changes the total. Connected Gmail and Calendar accounts require authorization. Copilot writes require confirmation. Parallel calling is unavailable and is not included in any package. Affiliate participation is optional: earn 20% on all Whop subscription packages; credit top-ups are excluded.</p>
          <p className="text-center text-[13px] text-[var(--text-muted)]">
            Need extra volume mid-month? Non-expiring credit packs: 250 for $19 · 1,000 for $59 · 3,000 for $149.
          </p>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="max-w-3xl mx-auto w-full space-y-6">
          <h2 className="text-center type-title-1">Frequently asked questions</h2>
          <ListGroup>
            {[
              {
                q: 'Do I need to set up my own API keys or phone carriers?',
                a: 'No. Everything runs out of the box inside iAgent — pick your plan, search your area code, claim your local calling line, and go live in minutes.',
              },
              {
                q: 'Is my client data private from other agents?',
                a: 'Yes. Every producer gets an isolated workspace secured with hashed passwords and HttpOnly sessions. Discord cards and leaderboards show only non-PII production totals.',
              },
              {
                q: 'What features are included for free?',
                a: 'Free includes account signup with no payment required, CRM and Kanban for up to 150 contacts, tasks, agency chat, your profile, and your personal affiliate link. Starter adds Gmail, Google Calendar booking, and basic Copilot.',
              },
              {
                q: 'What happens if I use all my monthly credits?',
                a: 'Outbound AI calls pause automatically so you never get surprise bills. Wait for your cycle reset, upgrade your tier, or grab a non-expiring credit pack anytime.',
              },
            ].map((item) => (
              <details key={item.q} className="group px-5 py-4">
                <summary className="cursor-pointer text-[14.5px] font-medium text-[var(--text-primary)] list-none flex items-center justify-between gap-4">
                  {item.q}
                  <span className="text-[var(--text-muted)] text-[18px] leading-none transition-transform group-open:rotate-45">
                    +
                  </span>
                </summary>
                <p className="mt-2.5 text-[13.5px] leading-relaxed text-[var(--text-secondary)]">
                  {item.a}
                </p>
              </details>
            ))}
          </ListGroup>
        </section>

        {/* Final CTA */}
        <section className="text-center py-12 px-6 space-y-4">
          <h2 className="type-large-title max-w-2xl mx-auto">
            Ready to close more policies with less busywork?
          </h2>
          <p className="max-w-lg mx-auto text-[15px] text-[var(--text-secondary)]">
            Run your entire life insurance sales floor inside iAgent.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setAuthModal('signup')}
              className="primary-glass-btn rounded-full px-7 h-11 text-[14px] font-medium cursor-pointer"
            >
              Create account
            </button>
            <button
              type="button"
              onClick={onEnterDemo}
              className="glass-btn rounded-full px-6 h-11 text-[14px] font-medium cursor-pointer"
            >
              Try interactive demo
            </button>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-[var(--divider)] py-7 px-4 text-center text-[12.5px] text-[var(--text-muted)]">
        iAgent · Powered by Vithena Financial · Confirm underwriting eligibility in each carrier’s current guide before submitting.
      </footer>

      {showApplyModal ? (
        <ApplicationModal
          cloudAvailable={cloudAvailable}
          onClose={() => setShowApplyModal(false)}
          onOpenSignup={() => {
            setShowApplyModal(false);
            setAuthModal('signup');
          }}
        />
      ) : null}

      {authModal ? (
        <AuthModal
          initialMode={authModal}
          cloudAvailable={cloudAvailable}
          onClose={() => setAuthModal(null)}
          onAuthenticated={(u) => {
            setAuthModal(null);
            onAuthenticated(u);
          }}
          onEnterDemo={() => {
            setAuthModal(null);
            onEnterDemo();
          }}
        />
      ) : null}
    </div>
  );
}

function AuthModal({
  initialMode,
  cloudAvailable,
  onClose,
  onAuthenticated,
  onEnterDemo,
}: {
  initialMode: 'login' | 'signup';
  cloudAvailable: boolean;
  onClose: () => void;
  onAuthenticated: (user: AuthUser) => void;
  onEnterDemo: () => void;
}) {
  const [mode, setMode] = useState<'login' | 'signup'>(initialMode);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [agencyName, setAgencyName] = useState('');
  const [npn, setNpn] = useState('');
  const [inviteCode, setInviteCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').toUpperCase();
  });
  const [referralCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    const fromUrl = (params.get('ref') || '').trim().toUpperCase();
    if (fromUrl) return fromUrl;
    try {
      const fromSession = (sessionStorage.getItem('iagent_ref_code') || '').trim().toUpperCase();
      if (fromSession) return fromSession;
    } catch {
      // ignore storage restrictions
    }
    try {
      const raw = localStorage.getItem('iagent_ref_code_v2');
      if (raw) {
        const parsed = JSON.parse(raw) as { code?: string; expiresAt?: number };
        if (parsed?.code && (!parsed.expiresAt || parsed.expiresAt > Date.now())) {
          return String(parsed.code).trim().toUpperCase();
        }
        localStorage.removeItem('iagent_ref_code_v2');
      }
    } catch {
      // ignore storage restrictions
    }
    return '';
  });
  const [inviteInfo, setInviteInfo] = useState<{ uplineName: string; agencyName: string } | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [needsFirstAdmin, setNeedsFirstAdmin] = useState(false);

  useEffect(() => {
    if (!cloudAvailable) return;
    let active = true;
    api
      .setupStatus()
      .then((res) => {
        if (active) setNeedsFirstAdmin(Boolean(res?.needsFirstAdmin));
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [cloudAvailable]);

  useEffect(() => {
    const code = inviteCode.trim().toUpperCase();
    if (!cloudAvailable || code.length < 4) return;
    let active = true;
    const timer = setTimeout(async () => {
      try {
        const res = await api.lookupInvite(code);
        if (!active) return;
        setInviteInfo({ uplineName: res.uplineName, agencyName: res.agencyName });
        setInviteError('');
      } catch {
        if (!active) return;
        setInviteInfo(null);
        setInviteError('Invite code not found');
      }
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [inviteCode, cloudAvailable]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!cloudAvailable) {
      setError('Cloud workspace is unavailable on this static host. Sign in on the live app or click Explore Demo.');
      return;
    }
    setLoading(true);
    try {
      if (mode === 'signup') {
        const { user } = await api.signup({
          name,
          email,
          password,
          agencyName,
          npn,
          inviteCode: inviteCode.trim() || undefined,
          referralCode: referralCode || undefined,
        });
        try {
          sessionStorage.removeItem('iagent_ref_code');
          localStorage.removeItem('iagent_ref_code_v2');
        } catch {
          // ignore storage restrictions
        }
        onAuthenticated(user);
      } else {
        const { user } = await api.login({ email, password });
        onAuthenticated(user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Something went wrong. Please try again.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[110] flex items-end sm:items-center justify-center p-0 sm:p-4">
      <div className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={submit}
        className="relative z-10 w-full max-w-[460px] glass-elevated rounded-t-[24px] sm:rounded-[24px] p-6 md:p-7 flex flex-col gap-5 animate-sheet max-h-[92dvh] overflow-y-auto safe-pb"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <img src="/brand/iagent-mark-v3.png" alt="iAgent" className="w-9 h-9 rounded-[11px] object-cover" />
            <div>
              <h2 className="text-[18px] font-semibold leading-tight">
                {mode === 'signup' ? 'Create account' : 'Welcome back'}
              </h2>
              <p className="text-[13px] text-[var(--text-muted)] mt-0.5">
                {mode === 'signup'
                  ? 'Start solo or join a team with an invite code.'
                  : 'Sign in to sync your workspace.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-full bg-[var(--bg-fill)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer shrink-0"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1 p-1 rounded-[12px] bg-[var(--bg-fill)]">
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`rounded-[9px] py-2 text-[13px] font-medium cursor-pointer transition-all ${
              mode === 'signup'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Create account
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`rounded-[9px] py-2 text-[13px] font-medium cursor-pointer transition-all ${
              mode === 'login'
                ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Log in
          </button>
        </div>

        {!cloudAvailable ? (
          <div className="rounded-[16px] p-4 bg-[var(--bg-fill)] text-[13px] text-[var(--text-secondary)] leading-snug flex flex-col gap-2.5">
            <p>
              You’re viewing the static preview. Open the live app to create real accounts and sync
              to Postgres:
            </p>
            <a
              href={RAILWAY_APP_URL}
              className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-medium text-center"
            >
              Open live iAgent app
            </a>
            <button
              type="button"
              onClick={onEnterDemo}
              className="text-[12.5px] font-medium text-[var(--accent)] hover:underline cursor-pointer"
            >
              Or explore the interactive demo
            </button>
          </div>
        ) : mode === 'signup' && needsFirstAdmin ? (
          <div className="rounded-[14px] p-3.5 pill-ok text-[12.5px] font-medium leading-snug">
            Agency owner setup: you’re the first account on this workspace and will automatically
            receive Admin Console access.
          </div>
        ) : null}

        {error ? (
          <div className="rounded-[14px] p-3.5 pill-decline text-[13px] font-medium">
            {error}
          </div>
        ) : null}

        <div className="flex flex-col gap-3.5">
          {mode === 'signup' && referralCode ? (
            <div className="rounded-[12px] px-3.5 py-2.5 bg-[var(--status-ok-bg)] border border-[var(--status-ok-border)] text-[12.5px] font-medium text-[var(--status-ok)]">
              Referred with partner code <span className="font-bold tracking-wider">{referralCode}</span>
            </div>
          ) : null}

          {mode === 'signup' ? (
            <div>
              <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                Full name *
              </label>
              <input
                required
                className="glass-input"
                placeholder="Jordan Vance"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          ) : null}

          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Email address *
            </label>
            <input
              required
              type="email"
              className="glass-input"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div>
            <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
              Password * {mode === 'signup' ? <span className="text-[var(--text-muted)] font-normal">(min 8 characters)</span> : null}
            </label>
            <input
              required
              type="password"
              minLength={mode === 'signup' ? 8 : 1}
              className="glass-input"
              placeholder="••••••••"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {mode === 'signup' ? (
            <>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                    Agency name
                  </label>
                  <input
                    className="glass-input"
                    value={agencyName}
                    onChange={(e) => setAgencyName(e.target.value)}
                    placeholder="Your agency"
                  />
                </div>
                <div>
                  <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                    NPN (optional)
                  </label>
                  <input
                    className="glass-input"
                    value={npn}
                    onChange={(e) => setNpn(e.target.value)}
                    placeholder="20481922"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[12.5px] font-medium text-[var(--text-secondary)] mb-1.5">
                  Team invite code <span className="text-[var(--text-muted)] font-normal">(optional)</span>
                </label>
                <input
                  className="glass-input uppercase tracking-wider"
                  value={inviteCode}
                  onChange={(e) => {
                    const val = e.target.value;
                    setInviteCode(val);
                    if (val.trim().length < 4) {
                      setInviteInfo(null);
                      setInviteError('');
                    }
                  }}
                  placeholder="IAG-JV-A1B2C"
                />
                {inviteInfo ? (
                  <p className="text-[12.5px] text-[var(--status-ok)] font-medium mt-1.5">
                    Joining {inviteInfo.uplineName}’s team ({inviteInfo.agencyName})
                  </p>
                ) : inviteError ? (
                  <p className="text-[12.5px] text-[var(--status-danger)] font-medium mt-1.5">
                    {inviteError}
                  </p>
                ) : null}
              </div>
            </>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="primary-glass-btn rounded-full h-11 text-[14px] font-medium cursor-pointer disabled:opacity-45"
        >
          {loading
            ? mode === 'signup'
              ? 'Creating account…'
              : 'Signing in…'
            : mode === 'signup'
            ? 'Create account'
            : 'Log in'}
        </button>

        <div className="text-center text-[12.5px] text-[var(--text-muted)]">
          Just browsing?{' '}
          <button
            type="button"
            onClick={onEnterDemo}
            className="text-[var(--accent)] font-medium hover:underline cursor-pointer"
          >
            Open interactive demo
          </button>
        </div>
      </form>
    </div>
  );
}

const SLIDES = [
  {
    id: 'ai',
    label: 'AI call center',
    badge: 'Live voice engine',
    title: 'Automated outbound calling and real-time transcripts',
    desc: 'Place natural voice calls from your pipeline, track live status, replay recordings, and sync transcripts straight into CRM profiles.',
    metrics: [
      { k: 'Avg call', v: '3m 42s' },
      { k: 'Positive rate', v: '68%' },
      { k: 'Auto-sync', v: 'CRM notes' },
    ],
  },
  {
    id: 'script',
    label: 'Call script',
    badge: '10-step guided flow',
    title: 'Follow your script side by side with every contract',
    desc: 'Translucent dock with smooth step transitions, live token fill-in, quick health checklist, and keyboard shortcuts.',
    metrics: [
      { k: 'Stages', v: '10 steps' },
      { k: 'Shortcuts', v: '← / → / Esc' },
      { k: 'Tokens', v: 'Live fill' },
    ],
  },
  {
    id: 'calendar',
    label: 'Calendar',
    badge: 'Monthly view',
    title: 'Every callback booked straight onto your schedule',
    desc: 'Monthly calendar grid with a day agenda panel, appointment scheduler, and one-click AI callback booking linked to Tasks.',
    metrics: [
      { k: 'View', v: 'Monthly' },
      { k: 'Sync', v: 'Tasks hub' },
      { k: 'Booking', v: '1-click' },
    ],
  },
  {
    id: 'rx',
    label: 'Rx engine',
    badge: 'Instant eligibility',
    title: 'Screen 35 conditions and 226 medications live',
    desc: 'Compare Mutual of Omaha, Americo, Corebridge, Transamerica, and Instabrain in real time with pivot placement and copy sheets.',
    metrics: [
      { k: 'Conditions', v: '35+' },
      { k: 'Medications', v: '226' },
      { k: 'Carriers', v: '5 live' },
    ],
  },
];

function BackOfficeSlideshow() {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setIdx((n) => (n + 1) % SLIDES.length), 5000);
    return () => window.clearInterval(t);
  }, []);
  const slide = SLIDES[idx];

  return (
    <section className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-[13px] font-medium text-[var(--text-muted)]">Inside the workspace</p>
          <h2 className="type-title-1 mt-1">A calmer command center</h2>
        </div>
        <div className="flex flex-wrap gap-1 p-1 rounded-[12px] bg-[var(--bg-fill)]">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setIdx(i)}
              className={`rounded-[9px] px-3.5 py-1.5 text-[12.5px] font-medium transition cursor-pointer ${
                i === idx
                  ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-[0_1px_3px_rgba(0,0,0,0.08)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <GlassCard key={slide.id} className="p-6 sm:p-8 animate-in">
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center">
          <div className="lg:col-span-7 space-y-3">
            <span className="pill-neutral inline-flex rounded-full px-2.5 py-0.5 text-[12px] font-medium">
              {slide.badge}
            </span>
            <h3 className="text-[22px] sm:text-[24px] font-semibold tracking-tight text-[var(--text-primary)]">
              {slide.title}
            </h3>
            <p className="text-[14.5px] leading-relaxed text-[var(--text-secondary)]">{slide.desc}</p>
          </div>
          <ListGroup className="lg:col-span-5 grid grid-cols-3 divide-x divide-[var(--divider)]">
            {slide.metrics.map((m) => (
              <div key={m.k} className="p-4 text-center border-t-0">
                <div className="text-[16px] font-semibold tabular-nums text-[var(--text-primary)]">{m.v}</div>
                <div className="mt-0.5 text-[12px] text-[var(--text-muted)]">{m.k}</div>
              </div>
            ))}
          </ListGroup>
        </div>
      </GlassCard>
    </section>
  );
}
