import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSignature,
  Globe,
  GraduationCap,
  LayoutDashboard,
  Link2,
  PlayCircle,
  Target,
} from 'lucide-react';
import { CARRIER_DIRECTORY, CORE_AGENT_PORTALS } from '../data/portals';
import type { CarrierContractEntry } from '../types';
import { GlassCard } from './GlassUI';

function PortalIcon({ id, color }: { id: string; color: string }) {
  const props = { className: 'w-4 h-4', style: { color } };
  switch (id) {
    case 'gateway_hcms':
      return <LayoutDashboard {...props} />;
    case 'surelc':
      return <FileSignature {...props} />;
    case 'integrity':
      return <Target {...props} />;
    case 'diligence':
      return <GraduationCap {...props} />;
    case 'americo_demo':
      return <PlayCircle {...props} />;
    default:
      return <Globe {...props} />;
  }
}

export function QuickPortalsStrip({
  carrierConfig = {},
  onManageCarriers,
}: {
  carrierConfig?: Record<string, CarrierContractEntry>;
  onManageCarriers?: () => void;
}) {
  const [showCarriers, setShowCarriers] = useState(false);
  const approvedList = CARRIER_DIRECTORY.filter((c) => Boolean(carrierConfig[c.key]?.approved));
  const [scope, setScope] = useState<'approved' | 'all'>(() =>
    approvedList.length > 0 ? 'approved' : 'all'
  );

  const visibleCarriers = scope === 'approved' && approvedList.length > 0 ? approvedList : CARRIER_DIRECTORY;

  return (
    <GlassCard className="p-4 md:p-5 flex flex-col gap-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Link2 className="w-4 h-4 text-[var(--accent)]" />
          <h2 className="text-[14.5px] font-bold">Quick Agent Portals &amp; Contract Links</h2>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {onManageCarriers ? (
            <button
              type="button"
              onClick={onManageCarriers}
              className="text-[11.5px] font-semibold text-[var(--accent)] hover:underline px-2 cursor-pointer"
            >
              Manage Carriers
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowCarriers((v) => !v)}
            className="glass-btn rounded-full px-3 py-1 text-[11.5px] font-semibold inline-flex items-center gap-1 cursor-pointer"
          >
            <Globe className="w-3.5 h-3.5 text-[var(--accent)]" />
            {approvedList.length > 0
              ? `Approved E-Apps (${approvedList.length})`
              : `All ${CARRIER_DIRECTORY.length} Carrier E-Apps`}
            {showCarriers ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Core Daily Portals with Crisp Frosted Icon Badges */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
        {CORE_AGENT_PORTALS.map((portal) => (
          <a
            key={portal.id}
            href={portal.url}
            target="_blank"
            rel="noopener noreferrer"
            className="glass-subtle rounded-2xl p-3 flex flex-col gap-2 hover:border-[var(--accent)]/45 hover:scale-[1.01] transition-all group"
          >
            <div className="flex items-center justify-between gap-1.5">
              <div
                className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 border"
                style={{
                  background: `${portal.accent}1f`,
                  borderColor: `${portal.accent}40`,
                }}
              >
                <PortalIcon id={portal.id} color={portal.accent} />
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0 transition-colors" />
            </div>
            <div>
              <p className="text-[12.5px] font-bold leading-snug group-hover:text-[var(--accent)] transition-colors truncate">
                {portal.label}
              </p>
              <p className="text-[10.5px] text-[var(--text-muted)] truncate mt-0.5">
                {portal.hint || portal.subtitle}
              </p>
            </div>
          </a>
        ))}
      </div>

      {/* Expandable Carrier E-App Portals */}
      {showCarriers ? (
        <div className="pt-2.5 border-t border-[var(--divider)] flex flex-col gap-2.5 animate-in">
          {approvedList.length > 0 ? (
            <div className="flex items-center gap-1.5 text-[11px]">
              <button
                type="button"
                onClick={() => setScope('approved')}
                className={`rounded-full px-2.5 py-1 font-semibold cursor-pointer ${
                  scope === 'approved' ? 'primary-glass-btn' : 'glass-subtle text-[var(--text-secondary)]'
                }`}
              >
                Approved ({approvedList.length})
              </button>
              <button
                type="button"
                onClick={() => setScope('all')}
                className={`rounded-full px-2.5 py-1 font-semibold cursor-pointer ${
                  scope === 'all' ? 'primary-glass-btn' : 'glass-subtle text-[var(--text-secondary)]'
                }`}
              >
                All ({CARRIER_DIRECTORY.length})
              </button>
            </div>
          ) : null}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
            {visibleCarriers.map((c) => {
              const url = carrierConfig[c.key]?.eAppUrl?.trim() || c.defaultUrl;
              return (
                <a
                  key={c.key}
                  href={url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl px-3 py-2 bg-black/[0.03] dark:bg-white/[0.04] border border-[var(--divider)] hover:border-[var(--accent)]/45 flex items-center justify-between gap-2 transition-colors group"
                >
                  <div className="min-w-0">
                    <p className="text-[12px] font-semibold truncate group-hover:text-[var(--accent)]">
                      {c.name}
                    </p>
                    <p className="text-[10px] text-[var(--text-muted)] truncate">
                      {c.phone || c.category}
                    </p>
                  </div>
                  <ExternalLink className="w-3 h-3 text-[var(--text-muted)] group-hover:text-[var(--accent)] shrink-0" />
                </a>
              );
            })}
          </div>
        </div>
      ) : null}
    </GlassCard>
  );
}
