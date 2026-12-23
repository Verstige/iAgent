import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  Globe,
  Link2,
} from 'lucide-react';
import { CARRIER_QUICKLINKS } from '../data/onboardingSteps';
import { CORE_AGENT_PORTALS } from '../data/portals';
import { GlassCard } from './GlassUI';

export function QuickPortalsStrip() {
  const [showCarriers, setShowCarriers] = useState(false);

  return (
    <GlassCard className="p-4 md:p-5 flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="text-[14.5px] font-bold">Quick Agent Portals &amp; Contract Links</h2>
        </div>
        <button
          type="button"
          onClick={() => setShowCarriers((v) => !v)}
          className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
        >
          <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
          All {CARRIER_QUICKLINKS.length} Carrier E-Apps
          {showCarriers ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
        </button>
      </div>

      {/* Core Daily Portals */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {CORE_AGENT_PORTALS.map((portal) => (
          <a
            key={portal.id}
            href={portal.url}
            target="_blank"
            rel="noopener noreferrer"
            className="glass-subtle rounded-2xl p-3 flex flex-col gap-1 hover:border-[var(--accent)]/45 hover:scale-[1.01] transition-all group"
          >
            <div className="flex items-center justify-between gap-1.5">
              <span
                className="w-2 h-2 rounded-full shrink-0"
                style={{ background: portal.accent, boxShadow: `0 0 8px ${portal.accent}` }}
              />
              <ExternalLink className="w-3 h-3 text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0" />
            </div>
            <p className="text-[12.5px] font-bold leading-snug group-hover:text-[var(--accent)] transition-colors truncate">
              {portal.label}
            </p>
            <p className="text-[10.5px] text-[var(--text-muted)] truncate">
              {portal.hint || portal.subtitle}
            </p>
          </a>
        ))}
      </div>

      {/* Expandable Carrier E-App Portals */}
      {showCarriers ? (
        <div className="pt-2 border-t border-[var(--divider)] animate-in">
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {CARRIER_QUICKLINKS.map((c) => (
              <a
                key={c.name}
                href={c.url}
                target="_blank"
                rel="noopener noreferrer"
                className="rounded-xl px-3 py-2 bg-black/[0.03] dark:bg-white/[0.04] border border-[var(--divider)] hover:border-[var(--accent)]/45 flex items-center justify-between gap-2 transition-colors group"
              >
                <div className="min-w-0">
                  <p className="text-[12px] font-semibold truncate group-hover:text-[var(--accent)]">
                    {c.name}
                  </p>
                  <p className="text-[10px] text-[var(--text-muted)] truncate">{c.phone}</p>
                </div>
                <ExternalLink className="w-3 h-3 text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0" />
              </a>
            ))}
          </div>
        </div>
      ) : null}
    </GlassCard>
  );
}
