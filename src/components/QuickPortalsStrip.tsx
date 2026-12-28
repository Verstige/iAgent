import { useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  ExternalLink,
  FileSignature,
  Globe,
  GraduationCap,
  LayoutDashboard,
  PlayCircle,
  Send,
  Target,
} from 'lucide-react';
import { CARRIER_DIRECTORY, CORE_AGENT_PORTALS } from '../data/portals';
import type { CarrierContractEntry } from '../types';

function PortalIcon({ id, accent }: { id: string; accent: string }) {
  const props = { className: 'w-5 h-5 sm:w-4 sm:h-4', strokeWidth: 1.85, style: { color: accent } };
  switch (id) {
    case 'gateway_hcms':
      return <LayoutDashboard {...props} />;
    case 'surelc':
      return <FileSignature {...props} />;
    case 'integrity':
      return <Target {...props} />;
    case 'diligence':
      return <GraduationCap {...props} />;
    case 'diligence_submit':
      return <Send {...props} />;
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

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2 px-0.5">
        <h2 className="type-title-2">Agent portals</h2>
        <div className="flex flex-wrap items-center gap-3">
          {onManageCarriers ? (
            <button
              type="button"
              onClick={onManageCarriers}
              className="text-[13px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer transition-colors"
            >
              Manage carriers
            </button>
          ) : null}
          <button
            type="button"
            onClick={() => setShowCarriers((v) => !v)}
            className="text-[13px] font-medium text-[var(--accent)] hover:opacity-75 inline-flex items-center gap-1 cursor-pointer transition-opacity"
          >
            Approved ({approvedList.length})
            {showCarriers ? <ChevronUp className="w-3.5 h-3.5" /> : <ChevronDown className="w-3.5 h-3.5" />}
          </button>
        </div>
      </div>

      {/* Liquid Glass 2x3 widget button grid on mobile, 3x2 / 6x1 on wider screens */}
      <div
        className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2.5 sm:gap-3"
        role="list"
        aria-label="Agent portals"
      >
        {CORE_AGENT_PORTALS.map((portal) => (
          <a
            key={portal.id}
            href={portal.url}
            target="_blank"
            rel="noopener noreferrer"
            role="listitem"
            className="group relative overflow-hidden rounded-[22px] p-3.5 sm:p-4 min-h-[108px] flex flex-col justify-between gap-3 bg-[var(--glass)] backdrop-blur-xl border border-[var(--divider)] shadow-[inset_0_1px_0_rgba(255,255,255,0.16),0_8px_24px_rgba(0,0,0,0.12)] hover:bg-[var(--bg-fill-hover)] active:scale-[0.97] transition-all touch-manipulation focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
          >
            {/* Subtle Liquid Glass specular corner tint */}
            <span
              aria-hidden="true"
              className="pointer-events-none absolute -top-8 -right-8 w-20 h-20 rounded-full opacity-[0.14] blur-xl transition-opacity group-hover:opacity-[0.24]"
              style={{ backgroundColor: portal.accent }}
            />
            <div className="relative flex items-center justify-between gap-2">
              <div
                className="w-10 h-10 sm:w-9 sm:h-9 rounded-[14px] flex items-center justify-center shrink-0 border border-[var(--divider)] shadow-[inset_0_1px_0_rgba(255,255,255,0.18)]"
                style={{ backgroundColor: `${portal.accent}1f` }}
              >
                <PortalIcon id={portal.id} accent={portal.accent} />
              </div>
              <ExternalLink
                aria-hidden="true"
                className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-65 group-hover:opacity-100 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0 transition-all"
              />
            </div>
            <div className="relative min-w-0">
              <p className="text-[13.5px] sm:text-[13px] font-semibold text-[var(--text-primary)] leading-tight line-clamp-2">
                {portal.label}
              </p>
              <p className="text-[11.5px] text-[var(--text-muted)] truncate mt-1">
                {portal.hint || portal.subtitle}
              </p>
            </div>
          </a>
        ))}
      </div>

      {showCarriers ? (
        <div className="animate-in pt-1">
          {approvedList.length === 0 ? (
            <div className="rounded-[18px] border border-dashed border-[var(--divider)] p-6 text-center flex flex-col items-center gap-2">
              <p className="text-[13px] text-[var(--text-secondary)] max-w-md">
                No approved carriers selected yet. Check off your contracted carriers on the Carriers tab.
              </p>
              {onManageCarriers ? (
                <button
                  type="button"
                  onClick={onManageCarriers}
                  className="primary-glass-btn rounded-full px-4 py-2 text-[13px] font-medium cursor-pointer mt-1"
                >
                  Choose approved carriers
                </button>
              ) : null}
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2">
              {approvedList.map((c) => {
                const url = carrierConfig[c.key]?.eAppUrl?.trim() || c.defaultUrl;
                return (
                  <a
                    key={c.key}
                    href={url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="rounded-[14px] px-3.5 py-2.5 bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-between gap-2 transition-colors"
                  >
                    <div className="min-w-0">
                      <p className="text-[13px] font-medium text-[var(--text-primary)] truncate">
                        {c.name}
                      </p>
                      <p className="text-[12px] text-[var(--text-muted)] truncate">
                        {c.phone || c.category}
                      </p>
                    </div>
                    <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0" />
                  </a>
                );
              })}
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}
