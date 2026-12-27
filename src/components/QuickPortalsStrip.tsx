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
  Target,
} from 'lucide-react';
import { CARRIER_DIRECTORY, CORE_AGENT_PORTALS } from '../data/portals';
import type { CarrierContractEntry } from '../types';
import { ListGroup } from './GlassUI';

function PortalIcon({ id }: { id: string }) {
  const props = { className: 'w-4 h-4 text-[var(--text-secondary)]', strokeWidth: 1.75 };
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

      {/* Single clean hairline-divided grid instead of 5 competing boxed cards */}
      <ListGroup className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 divide-y sm:divide-y-0 sm:divide-x divide-[var(--divider)]">
        {CORE_AGENT_PORTALS.map((portal) => (
          <a
            key={portal.id}
            href={portal.url}
            target="_blank"
            rel="noopener noreferrer"
            className="p-4 flex items-center sm:flex-col sm:items-start justify-between gap-3 hover:bg-[var(--bg-fill)] transition-colors group border-t-0"
          >
            <div className="flex items-center gap-3 sm:w-full sm:justify-between min-w-0">
              <div className="w-9 h-9 rounded-[11px] bg-[var(--bg-fill)] flex items-center justify-center shrink-0">
                <PortalIcon id={portal.id} />
              </div>
              <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] opacity-0 sm:opacity-60 group-hover:opacity-100 shrink-0 transition-opacity hidden sm:block" />
            </div>
            <div className="min-w-0 flex-1 sm:flex-initial">
              <p className="text-[13.5px] font-semibold text-[var(--text-primary)] leading-snug truncate">
                {portal.label}
              </p>
              <p className="text-[12px] text-[var(--text-muted)] truncate mt-0.5">
                {portal.hint || portal.subtitle}
              </p>
            </div>
            <ExternalLink className="w-3.5 h-3.5 text-[var(--text-muted)] shrink-0 sm:hidden" />
          </a>
        ))}
      </ListGroup>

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
