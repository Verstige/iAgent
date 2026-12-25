import React, { useEffect, useState } from 'react';
import {
  ArrowRight,
  BarChart3,
  Bot,
  Compass,
  Lock,
  Moon,
  Pill,
  Sparkles,
  Sun,
  Users,
  X,
} from 'lucide-react';
import { api, type AuthUser } from '../services/api';
import { ApplicationModal } from './ApplicationModal';
import { GlassCard } from './GlassUI';

const RAILWAY_APP_URL = 'https://iagent-production-71267844.up.railway.app';

export function LandingView({
  appearance,
  onToggleAppearance,
  cloudAvailable,
  onAuthenticated,
  onEnterDemo,
}: {
  appearance: 'light' | 'dark';
  onToggleAppearance: () => void;
  cloudAvailable: boolean;
  onAuthenticated: (user: AuthUser) => void;
  onEnterDemo: () => void;
}) {
  const [authModal, setAuthModal] = useState<'login' | 'signup' | null>(() => {
    const params = new URLSearchParams(window.location.search);
    return params.get('invite') ? 'signup' : null;
  });
  const [showApplyModal, setShowApplyModal] = useState(false);

  return (
    <div
      className="min-h-screen relative flex flex-col bg-[#050d0a] text-slate-100"
      style={
        {
          '--accent': '#10b981',
          '--accent-soft': 'rgba(16, 185, 129, 0.18)',
          '--text-primary': '#f1f5f9',
          '--text-secondary': 'rgba(226, 232, 240, 0.72)',
          '--text-muted': 'rgba(148, 163, 184, 0.75)',
          backgroundImage:
            'radial-gradient(circle at 18% 12%, rgba(16, 185, 129, 0.22), transparent 42%), radial-gradient(circle at 82% 28%, rgba(5, 150, 105, 0.16), transparent 40%), linear-gradient(180deg, #050d0a 0%, #071410 50%, #040a08 100%)',
        } as React.CSSProperties
      }
    >
      {/* Ambient Liquid Glass Mesh Background */}
      <div className="ambient-canvas opacity-60" aria-hidden="true">
        <div className="ambient-orb ambient-orb-1" style={{ background: 'rgba(16,185,129,0.28)' }} />
        <div className="ambient-orb ambient-orb-2" style={{ background: 'rgba(52,211,153,0.18)' }} />
        <div className="ambient-orb ambient-orb-3" style={{ background: 'rgba(6,95,70,0.32)' }} />
      </div>

      {/* Fixed Black Navbar flush at very top (zero gap) */}
      <header className="fixed top-0 left-0 right-0 z-30 w-full border-b border-emerald-400/15 bg-black/95 backdrop-blur-xl">
        <div className="mx-auto flex w-full max-w-[1240px] items-center justify-between gap-3 px-4 py-3 md:px-8">
          <div className="flex items-center gap-2.5">
            <img
              src="/brand/iagent-mark-v4.svg"
              alt="iAgent"
              className="h-9 w-9 sm:h-10 sm:w-10 rounded-xl object-contain"
            />
            <span className="text-lg sm:text-xl font-bold tracking-tight text-white">
              i<span className="text-emerald-400">Agent</span>
            </span>
          </div>

          <nav className="hidden md:flex items-center gap-6 text-[13px] font-semibold text-[var(--text-secondary)]">
            <a href="#features" className="hover:text-[var(--text-primary)] transition-colors">
              Features
            </a>
            <a href="#compare" className="hover:text-[var(--text-primary)] transition-colors">
              Why iAgent
            </a>
            <a href="#pricing" className="hover:text-[var(--text-primary)] transition-colors">
              Pricing
            </a>
            <a href="#teams" className="hover:text-[var(--text-primary)] transition-colors">
              Teams
            </a>
            <a href="#faq" className="hover:text-[var(--text-primary)] transition-colors">
              FAQ
            </a>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onToggleAppearance}
              className="glass-btn rounded-full p-2 cursor-pointer"
              aria-label="Toggle theme"
            >
              {appearance === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
            </button>
            <button
              type="button"
              onClick={() => setShowApplyModal(true)}
              className="glass-btn rounded-full px-3.5 py-2 text-[12.5px] font-semibold cursor-pointer hidden sm:inline-flex"
            >
              Apply to Join
            </button>
            <button
              type="button"
              onClick={() => setAuthModal('login')}
              className="glass-btn rounded-full px-3.5 py-2 text-[12.5px] font-semibold cursor-pointer"
            >
              Log In
            </button>
            <button
              type="button"
              onClick={() => setAuthModal('signup')}
              className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold cursor-pointer hidden sm:inline-flex items-center gap-1"
            >
              Create Account
            </button>
          </div>
        </div>
      </header>

      {/* Hero Section — Centered Enterprise Command Center */}
      <main className="relative z-10 flex-1 max-w-[1240px] w-full mx-auto px-4 md:px-8 pt-24 md:pt-28 pb-20 flex flex-col gap-20">
        <section className="relative flex flex-col items-center text-center gap-6">
          {/* Architectural emerald micro-grid backdrop */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-[520px] w-[100vw] opacity-35"
            style={{
              backgroundImage:
                'linear-gradient(rgba(16,185,129,0.16) 1px, transparent 1px), linear-gradient(90deg, rgba(16,185,129,0.16) 1px, transparent 1px)',
              backgroundSize: '48px 48px',
              maskImage: 'radial-gradient(ellipse 60% 65% at 50% 25%, #000 15%, transparent 75%)',
              WebkitMaskImage: 'radial-gradient(ellipse 60% 65% at 50% 25%, #000 15%, transparent 75%)',
            }}
          />

          <div className="relative inline-flex items-center gap-2 rounded-full border border-emerald-400/30 bg-emerald-500/10 px-4 py-1.5 text-[11.5px] font-semibold text-emerald-300 backdrop-blur-md">
            <span className="relative flex h-2 w-2">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
              <span className="relative inline-flex h-2 w-2 rounded-full bg-emerald-400" />
            </span>
            iAgent Command Center · Built for Top-Producing Agencies
          </div>

          <h1 className="relative max-w-4xl text-4xl sm:text-6xl md:text-[68px] font-extrabold tracking-tight leading-[1.03] text-white">
            The AI operating system for{' '}
            <span className="bg-gradient-to-r from-emerald-300 via-emerald-400 to-teal-300 bg-clip-text text-transparent">
              modern life agencies.
            </span>
          </h1>

          <p className="relative max-w-2xl text-[15.5px] md:text-[18px] text-[var(--text-secondary)] leading-relaxed">
            Automate outbound AI voice calls &amp; SMS, screen 35+ health conditions and 226
            medications live, follow a split-screen call script, and sync every transcript,
            callback, and policy inside one dark-glass workspace.
          </p>

          <div className="relative flex flex-wrap items-center justify-center gap-3 pt-1">
            <button
              type="button"
              onClick={() => setShowApplyModal(true)}
              className="inline-flex items-center gap-2 rounded-full bg-emerald-500 px-7 py-3.5 text-[14.5px] font-bold text-slate-950 shadow-[0_0_40px_rgba(16,185,129,0.4)] hover:bg-emerald-400 transition cursor-pointer"
            >
              Apply to Join
              <ArrowRight className="w-4 h-4" />
            </button>
            <button
              type="button"
              onClick={() => setAuthModal('login')}
              className="rounded-full border border-white/20 bg-white/5 px-6 py-3.5 text-[14px] font-semibold text-white hover:bg-white/10 transition cursor-pointer backdrop-blur-md"
            >
              Agent Sign In
            </button>
            <button
              type="button"
              onClick={onEnterDemo}
              className="rounded-full px-4 py-3.5 text-[13.5px] font-semibold text-emerald-300 hover:text-emerald-200 transition cursor-pointer"
            >
              Try Interactive Demo →
            </button>
          </div>

          {/* Full-width Floating Enterprise App Window Preview */}
          <div className="relative mt-6 w-full max-w-5xl animate-[floatSlow_7s_ease-in-out_infinite]">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -inset-4 rounded-[36px] opacity-40 blur-3xl"
              style={{
                background:
                  'radial-gradient(ellipse at 50% 40%, rgba(16,185,129,0.45), rgba(5,150,105,0.12) 55%, transparent 80%)',
              }}
            />
            <div className="relative overflow-hidden rounded-[26px] border border-emerald-400/25 bg-[#06110d]/90 shadow-[0_24px_90px_rgba(0,0,0,0.65)] backdrop-blur-2xl text-left">
              {/* Mock Window Titlebar */}
              <div className="flex items-center justify-between border-b border-white/10 bg-black/50 px-4 py-3">
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-rose-500/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/70" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-400/80" />
                  <span className="ml-2 text-[11px] font-medium text-white/50">
                    iagent · command center · live
                  </span>
                </div>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/30 bg-emerald-500/15 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                  <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Synced to Cloud
                </span>
              </div>

              {/* 3-Column Live Snapshot */}
              <div className="grid grid-cols-1 md:grid-cols-3 gap-4 p-5">
                <div className="rounded-2xl border border-emerald-400/25 bg-black/45 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                      AI Call Center · Live
                    </span>
                    <span className="text-[10px] font-semibold text-white/60">Bella · 1:42</span>
                  </div>
                  <p className="text-sm font-bold text-white">Active Call · Answered</p>
                  <p className="text-xs leading-relaxed text-white/65">
                    Real-time recording, sentiment analysis, and full transcript synced straight to CRM Follow Up.
                  </p>
                  <div className="flex gap-1 pt-1">
                    {[30, 55, 40, 80, 65, 95, 50, 75, 45, 60].map((h, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-full bg-emerald-400/75"
                        style={{ height: `${Math.round(h * 0.28)}px` }}
                      />
                    ))}
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-black/45 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-teal-300">
                      5-Carrier Rx Engine
                    </span>
                    <BarChart3 className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <p className="text-sm font-bold text-white">Transamerica Select</p>
                  <p className="text-xs leading-relaxed text-white/65">
                    Immediate Level · 35 conditions &amp; 226 Rx meds screened with instant backup pivot.
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                      Day-One
                    </span>
                    <span className="rounded-full bg-white/10 px-2 py-0.5 text-[10px] font-semibold text-white/75">
                      Living Benefits
                    </span>
                  </div>
                </div>

                <div className="rounded-2xl border border-white/10 bg-black/45 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-300">
                      Monthly Calendar &amp; AP
                    </span>
                    <Bot className="w-3.5 h-3.5 text-emerald-400" />
                  </div>
                  <p className="text-2xl font-extrabold text-white">$148,200</p>
                  <p className="text-xs text-white/65">
                    Team Roll-Up AP · 12 AI-booked callbacks synced directly to Tasks.
                  </p>
                  <div className="flex items-end gap-1 h-7 pt-1">
                    {[35, 50, 42, 68, 78, 96].map((h, i) => (
                      <div
                        key={i}
                        className="flex-1 rounded-t-sm bg-emerald-400/80"
                        style={{ height: `${h}%` }}
                      />
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* Enterprise Metrics Strip */}
        <section className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
          {[
            { value: '35+', label: 'Health Conditions Screened', sub: 'Real-time carrier knockouts' },
            { value: '226', label: 'Medications Mapped', sub: 'Instant Rx eligibility lookup' },
            { value: '24/7', label: 'AI Voice & SMS Outreach', sub: 'Proprietary iAgent Voice Engine' },
            { value: '10-Step', label: 'Split-Screen Call Script', sub: 'Guided side-by-side flow' },
          ].map((stat) => (
            <GlassCard
              key={stat.label}
              className="p-5 border border-emerald-400/15 bg-slate-950/50 hover:border-emerald-400/40 transition-all duration-300 hover:-translate-y-0.5"
            >
              <div className="text-2xl sm:text-3xl font-extrabold text-emerald-400">{stat.value}</div>
              <div className="mt-1 text-sm font-bold text-white">{stat.label}</div>
              <div className="mt-0.5 text-xs text-[var(--text-muted)]">{stat.sub}</div>
            </GlassCard>
          ))}
        </section>

        {/* Animated Back-Office Sneak-Peek Slideshow */}
        <BackOfficeSlideshow />

        {/* Features Grid */}
        <section id="features" className="flex flex-col gap-6">
          <div className="text-center max-w-2xl mx-auto">
            <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
              Everything a new or top-producing agent needs in one glass app
            </h2>
            <p className="text-[14px] text-[var(--text-secondary)] mt-2">
              Designed for live phone calls, kitchen-table presentations, and growing agencies.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
            {[
              {
                Icon: Compass,
                title: 'Guided Call Walkthrough',
                desc: 'Switch between Agent Copilot and DIY Client View while carrier rankings, pitches, and the 5-step Pivot Ladder update on every click.',
              },
              {
                Icon: Pill,
                title: '35 Conditions & 226 Rx Meds',
                desc: 'Instant screening across Mutual of Omaha, Americo, Corebridge, Transamerica, and Instabrain—including GI-Everywhere triggers and term knockouts.',
              },
              {
                Icon: Users,
                title: 'Built-In CRM & Contract Sheet',
                desc: 'Kanban pipeline, policy & AP tracking, reminders, activity timelines, and one-click Copy Fields for fast carrier e-app entry.',
              },
              {
                Icon: BarChart3,
                title: 'Business & Team Analytics',
                desc: 'Track personal AP, downline AP, monthly bars, carrier mix, funnel conversion, and estimated overrides from one clean dashboard.',
              },
              {
                Icon: Bot,
                title: 'Local iAgent AI Assistant',
                desc: 'Ask about your clients, overdue tasks, AP, medications, objections, or chargebacks—instant answers with zero external LLM required.',
              },
              {
                Icon: Lock,
                title: 'Cloud Accounts & Security',
                desc: 'Every user creates their own account backed by Postgres, scrypt password hashing, and HttpOnly sessions. Only last-4 hints are stored in copy sheets.',
              },
            ].map(({ Icon, title, desc }) => (
              <GlassCard key={title} className="p-5 flex flex-col gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
                  <Icon className="w-5 h-5" />
                </div>
                <h3 className="text-[16px] font-bold">{title}</h3>
                <p className="text-[13px] text-[var(--text-secondary)] leading-relaxed">{desc}</p>
              </GlassCard>
            ))}
          </div>
        </section>

        {/* Team Invite Highlight */}
        <section id="teams">
          <GlassCard variant="strong" className="p-7 md:p-9 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
            <div className="lg:col-span-7 space-y-3">
              <span className="text-[11px] font-bold uppercase tracking-wider text-[var(--accent)]">
                Auto-Tracked Agency Hierarchy
              </span>
              <h2 className="text-2xl md:text-3xl font-bold tracking-tight">
                Invite your team. Watch every sale roll up automatically.
              </h2>
              <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
                Every agency owner gets a personal <strong>Invite Code</strong>. When a new agent
                creates their account with your code, they work inside their own private CRM and
                every policy they write automatically feeds your Business Analytics, Leaderboard, and
                override estimates.
              </p>
            </div>
            <div className="lg:col-span-5 flex flex-wrap gap-3 lg:justify-end">
              <button
                type="button"
                onClick={() => setAuthModal('signup')}
                className="primary-glass-btn rounded-full px-6 py-3 text-[14px] font-semibold inline-flex items-center gap-2 cursor-pointer"
              >
                Start Your Agency Account
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </GlassCard>
        </section>

        {/* AI Banner */}
        <section id="ai" className="text-center max-w-3xl mx-auto flex flex-col items-center gap-3">
          <div className="w-12 h-12 rounded-2xl bg-[var(--accent-soft)] text-[var(--accent)] flex items-center justify-center">
            <Sparkles className="w-6 h-6" />
          </div>
          <h2 className="text-2xl font-bold tracking-tight">
            Always-on answers, right inside your call flow
          </h2>
          <p className="text-[14px] text-[var(--text-secondary)] leading-relaxed">
            Whether it’s handling <em>“I need to think about it”</em>, checking Eliquis across 5
            carriers, understanding chargebacks and 13-month persistency, or pulling up your overdue
            tasks—<strong>iAgent AI</strong> responds instantaneously from your own data.
          </p>
        </section>

        {/* How It Works — 3-Step Self-Serve Funnel */}
        <section className="space-y-6">
          <div className="text-center max-w-2xl mx-auto">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Zero Setup Headaches
            </span>
            <h2 className="mt-1 text-2xl md:text-3xl font-bold tracking-tight text-white">
              Launch your AI-powered agency in under 3 minutes
            </h2>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {[
              {
                step: '01',
                title: 'Create Account & Pick Your Plan',
                desc: 'Start with core CRM, Split-Screen Call Script, and Rx Engine free — upgrade anytime to unlock AI Voice & Smart Messaging.',
              },
              {
                step: '02',
                title: 'Claim Your Local Line & Voice',
                desc: 'Search any 3-digit area code, claim your dedicated calling number, preview Standard or Flagship HD voices, and activate live.',
              },
              {
                step: '03',
                title: 'Drop Leads, Close & Celebrate',
                desc: 'Move leads into AI Call Center, watch live calls & transcripts sync straight to CRM, book callbacks to Calendar, and post wins to Discord.',
              },
            ].map((item) => (
              <GlassCard key={item.step} className="p-6 border border-emerald-400/20 bg-slate-950/55 space-y-2">
                <div className="text-xs font-extrabold tracking-widest text-emerald-400">STEP {item.step}</div>
                <h3 className="text-lg font-bold text-white">{item.title}</h3>
                <p className="text-[13px] leading-relaxed text-[var(--text-secondary)]">{item.desc}</p>
              </GlassCard>
            ))}
          </div>
        </section>

        {/* Comparison Table — Replace $300+/mo of stitched-together tools */}
        <section id="compare" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              One Platform Replaces Everything
            </span>
            <h2 className="mt-1 text-2xl md:text-3xl font-bold tracking-tight text-white">
              Built for life insurance — not generic marketers
            </h2>
          </div>
          <GlassCard className="overflow-x-auto border border-emerald-400/20 bg-slate-950/60 p-2 sm:p-4">
            <table className="w-full text-left text-xs sm:text-sm min-w-[540px]">
              <thead>
                <tr className="border-b border-white/10 text-white/60">
                  <th className="py-3 px-3">Capability</th>
                  <th className="py-3 px-3 text-emerald-400 font-bold">iAgent</th>
                  <th className="py-3 px-3">Generic CRM (GHL)</th>
                  <th className="py-3 px-3">Dialer Only (Ringy)</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {[
                  ['5-Carrier Health & 226 Rx Engine', '✓ Built-In', '✕ None', '✕ None'],
                  ['Split-Screen Guided Call Script', '✓ Free Included', '✕ None', 'Add-On'],
                  ['AI Voice Engine (Standard & HD)', '✓ Native', '3rd-Party Setup', 'Basic Only'],
                  ['Live Transcripts & Recording Sync', '✓ Auto to CRM', 'Extra Cost', 'Limited'],
                  ['Public Booking & Quote Funnel', '✓ Built-In', '✓ Included', '✕ Limited'],
                  ['Multi-Agency Issued AP Leaderboard', '✓ Live & Free', 'Manual', '✕ None'],
                  ['Discord Production Win Cards', '✓ 1-Click', 'Needs Zapier', '✕ None'],
                ].map(([cap, ia, ghl, ringy]) => (
                  <tr key={cap}>
                    <td className="py-3 px-3 font-medium text-white">{cap}</td>
                    <td className="py-3 px-3 font-bold text-emerald-400">{ia}</td>
                    <td className="py-3 px-3 text-white/55">{ghl}</td>
                    <td className="py-3 px-3 text-white/55">{ringy}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </GlassCard>
        </section>

        {/* Pricing Section — 4 SaaS Tiers */}
        <section id="pricing" className="space-y-6">
          <div className="text-center max-w-2xl mx-auto">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
              Simple, Transparent Pricing
            </span>
            <h2 className="mt-1 text-2xl md:text-3xl font-bold tracking-tight text-white">
              Flexible AI Outreach plans built for every producer
            </h2>
            <p className="mt-2 text-sm text-[var(--text-secondary)]">
              Dedicated calling line included · Switch between Standard (5 cr/min) &amp; Flagship HD (10 cr/min) anytime · Cancel anytime.
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
            {[
              {
                name: 'Starter',
                price: '$49',
                credits: '300 credits / mo',
                sub: 'New Agents',
                features: ['Core CRM, Script & Rx Engine', '~60 Standard AI call mins', 'Live transcripts & recordings', 'Dedicated calling line included'],
                featured: false,
              },
              {
                name: 'Growth',
                price: '$99',
                credits: '900 credits / mo',
                sub: 'Most Popular',
                features: ['Everything in Starter', '~180 Standard AI call mins', 'Two-way Smart Messaging', '8 AM Briefing & Auto-Tasks'],
                featured: true,
              },
              {
                name: 'Pro',
                price: '$179',
                credits: '2,000 credits / mo',
                sub: 'Top Producers',
                features: ['Everything in Growth', '~400 Standard AI call mins', 'Flagship HD voice ready', 'Priority analytics & drips'],
                featured: false,
              },
              {
                name: 'Agency',
                price: '$299',
                credits: '4,500 credits / mo',
                sub: 'Teams & Leaders',
                features: ['Everything in Pro', '~900 Standard AI call mins', 'Multi-agency leaderboard', 'Discord production automation'],
                featured: false,
              },
            ].map((tier) => (
              <GlassCard
                key={tier.name}
                className={`p-5 flex flex-col justify-between border ${
                  tier.featured
                    ? 'border-emerald-400 bg-emerald-500/10 shadow-[0_0_40px_rgba(16,185,129,0.2)]'
                    : 'border-white/10 bg-slate-950/60'
                }`}
              >
                <div>
                  <div className="flex items-center justify-between">
                    <h3 className="text-lg font-bold text-white">{tier.name}</h3>
                    <span className="rounded-full bg-emerald-500/20 px-2.5 py-0.5 text-[10px] font-bold text-emerald-300">
                      {tier.sub}
                    </span>
                  </div>
                  <div className="mt-3 flex items-baseline gap-1">
                    <span className="text-3xl font-extrabold text-white">{tier.price}</span>
                    <span className="text-xs text-white/55">/mo</span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-emerald-400">{tier.credits}</div>
                  <ul className="mt-4 space-y-2 text-xs text-white/75">
                    {tier.features.map((f) => (
                      <li key={f} className="flex items-center gap-2">
                        <span className="text-emerald-400">✓</span> {f}
                      </li>
                    ))}
                  </ul>
                </div>
                <button
                  type="button"
                  onClick={() => setAuthModal('signup')}
                  className={`mt-5 w-full rounded-full py-2.5 text-xs font-bold transition cursor-pointer ${
                    tier.featured
                      ? 'bg-emerald-500 text-slate-950 hover:bg-emerald-400'
                      : 'border border-white/20 bg-white/10 text-white hover:bg-white/20'
                  }`}
                >
                  Get Started with {tier.name}
                </button>
              </GlassCard>
            ))}
          </div>
          <p className="text-center text-xs text-[var(--text-muted)]">
            Need extra volume mid-month? Non-expiring credit packs available: <strong>250 for $19</strong> · <strong>1,000 for $59</strong> · <strong>3,000 for $149</strong>.
          </p>
        </section>

        {/* FAQ Section */}
        <section id="faq" className="max-w-3xl mx-auto w-full space-y-4">
          <h2 className="text-center text-2xl font-bold text-white">Frequently Asked Questions</h2>
          <div className="space-y-2.5">
            {[
              {
                q: 'Do I need to set up my own API keys or phone carriers?',
                a: 'No. Everything runs out-of-the-box inside iAgent — just pick your plan, search your area code, claim your local calling line, and go live in minutes.',
              },
              {
                q: 'Is my client data private from other agents?',
                a: '100%. Every producer gets an isolated workspace secured with hashed passwords and HttpOnly sessions. Discord cards and Leaderboards only show non-PII production totals.',
              },
              {
                q: 'What features are included for free?',
                a: 'Your CRM, New Contract Walkthrough, Split-Screen Guided Call Script, 5-Carrier Rx Engine, Calendar, Tasks, Business & Downline Analytics, and Live Leaderboard are all included free.',
              },
              {
                q: 'What happens if I use all my monthly credits?',
                a: 'Your account pauses outbound AI calls automatically so you never get surprise bills. You can wait for your 30-day reset, upgrade your tier, or grab a non-expiring credit pack anytime.',
              },
            ].map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border border-white/10 bg-slate-950/60 p-4 text-sm open:border-emerald-400/35"
              >
                <summary className="cursor-pointer font-semibold text-white list-none flex items-center justify-between">
                  {item.q}
                  <span className="text-emerald-400 transition group-open:rotate-45">+</span>
                </summary>
                <p className="mt-2 text-xs leading-relaxed text-[var(--text-secondary)]">{item.a}</p>
              </details>
            ))}
          </div>
        </section>

        {/* Final CTA */}
        <section className="text-center rounded-3xl border border-emerald-400/25 bg-gradient-to-br from-emerald-500/15 via-slate-950/70 to-black p-8 sm:p-12 space-y-4">
          <h2 className="text-2xl sm:text-4xl font-extrabold text-white">
            Ready to close more policies with less busywork?
          </h2>
          <p className="max-w-xl mx-auto text-sm text-[var(--text-secondary)]">
            Join modern life insurance agencies running their entire sales floor inside <strong>iAgent</strong>.
          </p>
          <div className="flex flex-wrap justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={() => setAuthModal('signup')}
              className="rounded-full bg-emerald-500 px-7 py-3 text-sm font-bold text-slate-950 shadow-[0_0_32px_rgba(16,185,129,0.4)] hover:bg-emerald-400 cursor-pointer"
            >
              Create Your Account Free
            </button>
            <button
              type="button"
              onClick={onEnterDemo}
              className="rounded-full border border-white/20 bg-white/5 px-6 py-3 text-sm font-semibold text-white hover:bg-white/10 cursor-pointer"
            >
              Try Interactive Demo
            </button>
          </div>
        </section>
      </main>

      <footer className="relative z-10 border-t border-[var(--divider)] py-6 px-4 text-center text-[11.5px] text-[var(--text-muted)]">
        iAgent · Powered by Vithena Financial · Always confirm underwriting eligibility in each carrier’s current agent guide before submitting.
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
  const [agencyName, setAgencyName] = useState('Family First Life');
  const [npn, setNpn] = useState('');
  const [inviteCode, setInviteCode] = useState(() => {
    const params = new URLSearchParams(window.location.search);
    return (params.get('invite') || '').toUpperCase();
  });
  const [inviteInfo, setInviteInfo] = useState<{ uplineName: string; agencyName: string } | null>(null);
  const [inviteError, setInviteError] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const [needsFirstAdmin, setNeedsFirstAdmin] = useState(false);

  // Ask backend whether first account will receive automatic Admin access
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

  // Check invite code live as user types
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
      setError('Cloud database is unavailable on this static host. Use the Railway app URL or click Explore Demo.');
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
        });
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
    <div className="fixed inset-0 z-[90] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/60 backdrop-blur-md" onClick={onClose} />
      <form
        onSubmit={submit}
        className="relative z-10 w-full max-w-[460px] glass-elevated rounded-[30px] p-6 md:p-7 flex flex-col gap-4 animate-in max-h-[92vh] overflow-y-auto"
      >
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-2xl overflow-hidden flex items-center justify-center">
              <img src="/brand/iagent-mark-v3.png" alt="iAgent" className="w-full h-full rounded-xl object-cover" />
            </div>
            <div>
              <h2 className="text-lg font-bold leading-none">
                {mode === 'signup' ? 'Create Your iAgent Account' : 'Welcome Back'}
              </h2>
              <p className="text-[11.5px] text-[var(--text-muted)] mt-1">
                {mode === 'signup'
                  ? 'Start solo or join an upline team with an invite code.'
                  : 'Sign in to sync your CRM, tasks & team sales.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full p-2 cursor-pointer"
            aria-label="Close auth modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Switcher */}
        <div className="grid grid-cols-2 gap-1 p-1 rounded-full glass-subtle">
          <button
            type="button"
            onClick={() => {
              setMode('signup');
              setError('');
            }}
            className={`rounded-full py-1.5 text-[12.5px] font-semibold cursor-pointer transition-all ${
              mode === 'signup' ? 'primary-glass-btn' : 'text-[var(--text-secondary)]'
            }`}
          >
            Create Account
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('login');
              setError('');
            }}
            className={`rounded-full py-1.5 text-[12.5px] font-semibold cursor-pointer transition-all ${
              mode === 'login' ? 'primary-glass-btn' : 'text-[var(--text-secondary)]'
            }`}
          >
            Log In
          </button>
        </div>

        {!cloudAvailable ? (
          <div className="rounded-2xl p-3.5 bg-[var(--accent-soft)] border border-[var(--accent)]/35 text-[12px] text-[var(--text-primary)] leading-snug flex flex-col gap-2">
            <p>
              You’re viewing the <strong>static GitHub Pages preview</strong>. To create real
              accounts, save applications, and sync your team to PostgreSQL, open the live Railway
              app:
            </p>
            <a
              href={RAILWAY_APP_URL}
              className="primary-glass-btn rounded-full px-4 py-2 text-[12.5px] font-semibold text-center"
            >
              Open Live iAgent App →
            </a>
            <button
              type="button"
              onClick={onEnterDemo}
              className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline cursor-pointer"
            >
              Or explore the local interactive demo here
            </button>
          </div>
        ) : mode === 'signup' && needsFirstAdmin ? (
          <div className="rounded-2xl p-3 bg-emerald-500/12 border border-emerald-500/30 text-[12px] text-emerald-700 dark:text-emerald-300 font-medium leading-snug">
            <strong>Agency Owner Setup:</strong> You’re the first account on this workspace — you
            will automatically get full <strong>Admin Console</strong> access and skip the
            onboarding gate.
          </div>
        ) : null}

        {error ? (
          <div className="rounded-2xl p-3 bg-rose-500/14 border border-rose-500/30 text-[12.5px] text-rose-500 font-medium">
            {error}
          </div>
        ) : null}

        <div className="flex flex-col gap-3">
          {mode === 'signup' ? (
            <div>
              <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                Full Name *
              </label>
              <input
                required
                className="glass-input"
                placeholder="e.g., Jordan Vance"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
          ) : null}

          <div>
            <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
              Email Address *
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
            <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
              Password * {mode === 'signup' ? <span className="text-[var(--text-muted)]">(min 8 chars)</span> : null}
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
                  <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                    Agency Name
                  </label>
                  <input
                    className="glass-input"
                    value={agencyName}
                    onChange={(e) => setAgencyName(e.target.value)}
                    placeholder="Family First Life"
                  />
                </div>
                <div>
                  <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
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
                <label className="block text-[11.5px] font-semibold text-[var(--text-secondary)] mb-1">
                  Team Invite Code <span className="text-[var(--text-muted)]">(optional — joins your upline)</span>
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
                  placeholder="e.g., IAG-JV-A1B2C"
                />
                {inviteInfo ? (
                  <p className="text-[11.5px] text-emerald-500 font-semibold mt-1">
                    ✓ Joining {inviteInfo.uplineName}’s team ({inviteInfo.agencyName})
                  </p>
                ) : inviteError ? (
                  <p className="text-[11.5px] text-rose-500 font-medium mt-1">{inviteError}</p>
                ) : null}
              </div>
            </>
          ) : null}
        </div>

        <button
          type="submit"
          disabled={loading}
          className="primary-glass-btn rounded-full py-3 text-[14px] font-semibold cursor-pointer disabled:opacity-50"
        >
          {loading
            ? mode === 'signup'
              ? 'Creating account...'
              : 'Signing in...'
            : mode === 'signup'
            ? 'Create Account'
            : 'Log In'}
        </button>

        <div className="text-center text-[12px] text-[var(--text-muted)]">
          Just browsing?{' '}
          <button
            type="button"
            onClick={onEnterDemo}
            className="text-[var(--accent)] font-semibold hover:underline cursor-pointer"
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
    label: 'AI Call Center',
    badge: 'Live Voice · iAgent Voice Engine',
    title: 'Automated Outbound Calling & Real-Time Transcripts',
    desc: 'Place natural voice calls from your pipeline column, watch live answered status & ticking call timers, replay recordings, and sync full transcripts straight into CRM profiles.',
    metrics: [
      { k: 'Avg Call', v: '3m 42s' },
      { k: 'Positive Rate', v: '68%' },
      { k: 'Auto-Sync', v: 'CRM Notes' },
    ],
  },
  {
    id: 'script',
    label: 'Split-Screen Script',
    badge: '10-Step Guided Flow',
    title: 'Follow Your Script Side-by-Side With Every Contract',
    desc: 'Translucent blurred dock with smooth step transitions, live client token fill-in, quick health checklist, keyboard shortcuts, and adjustable reading font size.',
    metrics: [
      { k: 'Stages', v: '10 Steps' },
      { k: 'Shortcuts', v: '← / → / Esc' },
      { k: 'Tokens', v: 'Live Fill' },
    ],
  },
  {
    id: 'calendar',
    label: 'Calendar & Tasks',
    badge: 'Monthly View + Modal',
    title: 'Every Callback Booked Straight Onto Your Schedule',
    desc: 'Full monthly calendar grid with a right-side day agenda panel, pop-up appointment scheduler, and one-click AI callback booking linked directly to Tasks.',
    metrics: [
      { k: 'View', v: 'Monthly' },
      { k: 'Sync', v: 'Tasks Hub' },
      { k: 'Booking', v: '1-Click' },
    ],
  },
  {
    id: 'rx',
    label: '5-Carrier Rx Engine',
    badge: 'Instant Eligibility',
    title: 'Screen 35 Conditions & 226 Medications Live on the Call',
    desc: 'Compare Mutual of Omaha, Americo, Corebridge, Transamerica, and Instabrain in real time with Pivot Ladder placement and one-click e-App Copy Sheets.',
    metrics: [
      { k: 'Conditions', v: '35+' },
      { k: 'Medications', v: '226' },
      { k: 'Carriers', v: '5 Live' },
    ],
  },
];

function BackOfficeSlideshow() {
  const [idx, setIdx] = useState(0);
  useEffect(() => {
    const t = window.setInterval(() => setIdx((n) => (n + 1) % SLIDES.length), 4500);
    return () => window.clearInterval(t);
  }, []);
  const slide = SLIDES[idx];

  return (
    <section className="space-y-5">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-400">
            Inside the Back Office
          </span>
          <h2 className="mt-1 text-2xl sm:text-3xl font-bold text-white">
            Sneak peek of your command center
          </h2>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {SLIDES.map((s, i) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setIdx(i)}
              className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition cursor-pointer ${
                i === idx
                  ? 'bg-emerald-500 text-slate-950 shadow'
                  : 'border border-white/15 bg-white/5 text-white/75 hover:bg-white/10'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

      <GlassCard
        key={slide.id}
        className="p-6 sm:p-8 border border-emerald-400/20 bg-slate-950/65 animate-[fadeSlide_280ms_ease-out]"
      >
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
          <div className="lg:col-span-7 space-y-3">
            <span className="inline-flex rounded-full border border-emerald-400/30 bg-emerald-500/15 px-3 py-1 text-[11px] font-bold text-emerald-300">
              {slide.badge}
            </span>
            <h3 className="text-xl sm:text-2xl font-bold text-white">{slide.title}</h3>
            <p className="text-sm leading-relaxed text-[var(--text-secondary)]">{slide.desc}</p>
          </div>
          <div className="lg:col-span-5 grid grid-cols-3 gap-3">
            {slide.metrics.map((m) => (
              <div
                key={m.k}
                className="rounded-2xl border border-emerald-400/20 bg-black/40 p-3.5 text-center"
              >
                <div className="text-lg font-extrabold text-emerald-400">{m.v}</div>
                <div className="mt-0.5 text-[11px] text-white/65">{m.k}</div>
              </div>
            ))}
          </div>
        </div>
      </GlassCard>
    </section>
  );
}
