import { useEffect, useState } from 'react';
import { Building2, RefreshCw, Send, Trophy, Users } from 'lucide-react';
import type { TeamMember } from '../types';
import { formatCurrency } from '../utils/storage';
import { GlassCard } from './GlassUI';

interface ProducerRow {
  id: string;
  name: string;
  agencyName: string;
  role: string;
  policies: number;
  monthly: number;
  ap: number;
}

interface AgencyRow {
  agencyName: string;
  agents: number;
  policies: number;
  monthly: number;
  ap: number;
}

export function LeaderboardView({ activeUser }: { activeUser: TeamMember }) {
  const [boardTab, setBoardTab] = useState<'producers' | 'agencies'>('producers');
  const [producers, setProducers] = useState<ProducerRow[]>([]);
  const [agencies, setAgencies] = useState<AgencyRow[]>([]);
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const isOwner =
    activeUser.role === 'owner' ||
    String(activeUser.email || '').toLowerCase() === 'julylan.johnson@gmail.com' ||
    Boolean(activeUser.isLeader || activeUser.isAdmin || activeUser.role === 'leader');

  const loadBoard = async () => {
    setLoading(true);
    try {
      const r = await fetch('/api/leaderboard', { credentials: 'include' });
      if (!r.ok) return;
      const d = await r.json();
      setProducers(Array.isArray(d.producers) ? d.producers : []);
      setAgencies(Array.isArray(d.agencies) ? d.agencies : []);
      setUpdatedAt(d.updatedAt || new Date().toISOString());
    } catch {
      // keep existing rows
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const id = window.setTimeout(() => void loadBoard(), 0);
    const poll = window.setInterval(() => void loadBoard(), 30_000);
    return () => {
      window.clearTimeout(id);
      window.clearInterval(poll);
    };
  }, []);

  const totalAP = producers.reduce((s, p) => s + p.ap, 0);
  const totalPolicies = producers.reduce((s, p) => s + p.policies, 0);
  const top3 = producers.slice(0, 3);

  return (
    <div className="flex flex-col gap-5 animate-in">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="flex items-center gap-2.5 text-2xl font-bold tracking-tight">
            <Trophy className="h-6 w-6 text-[var(--status-ok)]" />
            Live Leaderboard
          </h1>
          <p className="mt-1 text-sm text-[var(--text-muted)]">
            Real-time issued &amp; paid AP rankings across every producer and agency
            {updatedAt ? ` · Updated ${new Date(updatedAt).toLocaleTimeString()}` : ''}.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => void loadBoard()}
            disabled={loading}
            className="glass-btn inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-semibold cursor-pointer"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
          {isOwner && (
            <>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await fetch('/api/discord/post-leaderboard', {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({ producers }),
                    });
                    setNotice(r.ok ? 'Posted leaderboard to Discord!' : 'Discord post failed.');
                  } catch {
                    setNotice('Discord post failed.');
                  }
                  window.setTimeout(() => setNotice(null), 4000);
                }}
                className="inline-flex items-center gap-1.5 rounded-full bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 hover:bg-emerald-400 cursor-pointer"
              >
                <Send className="h-3.5 w-3.5" />
                Post to Discord
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const r = await fetch('/api/discord/post-huddle', {
                      method: 'POST',
                      credentials: 'include',
                      headers: { 'Content-Type': 'application/json' },
                      body: JSON.stringify({}),
                    });
                    setNotice(r.ok ? 'Posted Morning Huddle reminder!' : 'Huddle post failed.');
                  } catch {
                    setNotice('Huddle post failed.');
                  }
                  window.setTimeout(() => setNotice(null), 4000);
                }}
                className="rounded-full border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--status-ok)] hover:opacity-90 cursor-pointer"
              >
                Huddle Reminder
              </button>
            </>
          )}
        </div>
      </div>

      {notice && (
        <div className="rounded-xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-4 py-2 text-xs font-semibold text-[var(--status-ok)]">
          {notice}
        </div>
      )}

      {/* Summary KPI strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <GlassCard className="p-4">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Total Issued &amp; Paid AP</div>
          <div className="mt-1 text-2xl font-extrabold text-[var(--status-ok)]">{formatCurrency(totalAP)}</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Total Policies</div>
          <div className="mt-1 text-2xl font-extrabold">{totalPolicies}</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Active Producers</div>
          <div className="mt-1 text-2xl font-extrabold">{producers.length}</div>
        </GlassCard>
        <GlassCard className="p-4">
          <div className="text-[12px] font-semibold uppercase tracking-wider text-[var(--text-muted)]">Agencies Tracked</div>
          <div className="mt-1 text-2xl font-extrabold">{agencies.length}</div>
        </GlassCard>
      </div>

      {/* Top 3 Podium */}
      {top3.length > 0 && boardTab === 'producers' && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-3.5">
          {top3.map((p, idx) => (
            <GlassCard
              key={p.id}
              className={`p-5 border ${
                idx === 0
                  ? 'border-amber-500/40 bg-amber-500/10'
                  : idx === 1
                  ? 'border-[var(--divider)] bg-[var(--bg-fill)]'
                  : 'border-orange-500/35 bg-orange-500/10'
              }`}
            >
              <div className="flex items-center justify-between">
                <span className="text-2xl">{idx === 0 ? '🥇' : idx === 1 ? '🥈' : '🥉'}</span>
                <span className="rounded-full border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--status-ok)]">
                  {p.agencyName}
                </span>
              </div>
              <div className="mt-3 text-lg font-bold">{p.name}</div>
              <div className="mt-1 text-2xl font-extrabold text-[var(--status-ok)]">{formatCurrency(p.ap)}</div>
              <div className="text-xs opacity-70">
                {p.policies} {p.policies === 1 ? 'policy' : 'policies'} · {formatCurrency(p.monthly)}/mo
              </div>
            </GlassCard>
          ))}
        </div>
      )}

      {/* Full Rankings Table */}
      <GlassCard className="p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <div className="inline-flex rounded-full border border-[var(--divider)] bg-[var(--bg-fill)] p-0.5">
            <button
              type="button"
              onClick={() => setBoardTab('producers')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                boardTab === 'producers' ? 'bg-emerald-500 text-slate-950' : 'opacity-75 hover:opacity-100'
              }`}
            >
              <Users className="w-3.5 h-3.5" /> Producers
            </button>
            <button
              type="button"
              onClick={() => setBoardTab('agencies')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold transition cursor-pointer ${
                boardTab === 'agencies' ? 'bg-emerald-500 text-slate-950' : 'opacity-75 hover:opacity-100'
              }`}
            >
              <Building2 className="w-3.5 h-3.5" /> Agencies
            </button>
          </div>
        </div>

        {boardTab === 'producers' ? (
          producers.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-black/15 p-8 text-center text-sm opacity-65 dark:border-white/15">
              No live rankings yet — submit and issue policies to climb the board!
            </div>
          ) : (
            <div className="space-y-2">
              {producers.map((p, idx) => (
                <div
                  key={p.id}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[var(--divider)] bg-[var(--bg-fill)] px-4 py-3"
                >
                  <div className="flex items-center gap-3">
                    <span className="w-8 text-center text-sm font-extrabold">
                      {idx === 0 ? '🥇' : idx === 1 ? '🥈' : idx === 2 ? '🥉' : `#${idx + 1}`}
                    </span>
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-bold text-sm">{p.name}</span>
                        <span className="rounded-full border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-2.5 py-0.5 text-[12px] font-semibold text-[var(--status-ok)]">
                          {p.agencyName}
                        </span>
                      </div>
                      <div className="text-xs opacity-65">
                        {p.policies} {p.policies === 1 ? 'policy' : 'policies'} · {formatCurrency(p.monthly)}/mo
                      </div>
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="text-lg font-extrabold text-[var(--status-ok)]">{formatCurrency(p.ap)}</div>
                    <div className="text-[12px] uppercase tracking-wider opacity-60">Issued &amp; Paid AP</div>
                  </div>
                </div>
              ))}
            </div>
          )
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
            {agencies.map((a, idx) => (
              <div
                key={a.agencyName}
                className="rounded-2xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] p-5 space-y-1.5"
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-base">{a.agencyName}</span>
                  <span className="text-xs font-extrabold text-[var(--status-ok)]">#{idx + 1}</span>
                </div>
                <div className="text-2xl font-extrabold text-[var(--status-ok)]">{formatCurrency(a.ap)}</div>
                <div className="text-xs opacity-70">
                  {a.agents} agents · {a.policies} policies · {formatCurrency(a.monthly)}/mo
                </div>
              </div>
            ))}
          </div>
        )}
      </GlassCard>
    </div>
  );
}
