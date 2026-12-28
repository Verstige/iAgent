export type DealCelebrationStyle = 'spotlight' | 'aurora' | 'gold';
export type DealTier = 'emerald' | 'sapphire' | 'violet' | 'gold';

export interface DealCardCarrierMeta {
  id: string;
  name: string;
  shortName: string;
  accent: string;
}

export interface DealCardPayload {
  version: number;
  kind: 'policy_issued';
  source: 'crm_auto' | 'crm_manual';
  celebrationStyle: DealCelebrationStyle;
  headline: string;
  tier: DealTier;
  milestoneBadge: string | null;
  agent: {
    id: string;
    name: string;
    avatarData: string;
    role: 'owner' | 'leader' | 'agent';
  };
  agencyName: string;
  monthlyPremium: number;
  annualizedPremium: number;
  coverageAmount: number | null;
  carrier: DealCardCarrierMeta | null;
  productName: string | null;
  state: string | null;
  clientFirstName: string | null;
  status: 'issued';
  issuedDate: string;
  privacy: {
    clientFirstNameIncluded: boolean;
    carrierProductIncluded: boolean;
    stateIncluded: boolean;
    coverageIncluded: boolean;
    noPiiVerified: boolean;
  };
}

export interface ChatWorkspaceSettings {
  dealCardsEnabled: boolean;
  dealCardChannelId: string | null;
  includeClientFirstName: boolean;
  includeCarrierProduct: boolean;
  includeState: boolean;
  includeCoverageAmount: boolean;
  celebrationStyle: DealCelebrationStyle;
  autoMilestoneBadges: boolean;
}

export const DEFAULT_CHAT_WORKSPACE_SETTINGS: ChatWorkspaceSettings = {
  dealCardsEnabled: true,
  dealCardChannelId: null,
  includeClientFirstName: false,
  includeCarrierProduct: true,
  includeState: true,
  includeCoverageAmount: true,
  celebrationStyle: 'spotlight',
  autoMilestoneBadges: true,
};

export const DEAL_CELEBRATION_REACTIONS = ['🎉', '🔥', '👏', '🚀', '💯'] as const;

export function formatDealCurrency(value: number, decimals = 0): string {
  const safe = Number.isFinite(value) ? Math.max(0, value) : 0;
  return safe.toLocaleString('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function getAgentInitials(name: string): string {
  const parts = String(name || '')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'AG';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function buildDemoDealCard(params: {
  agentId: string;
  agentName: string;
  agentRole?: 'owner' | 'leader' | 'agent';
  agentAvatar?: string;
  agencyName: string;
  monthlyPremium: number;
  coverageAmount?: number;
  carrier?: DealCardCarrierMeta;
  productName?: string;
  state?: string;
  clientFirstName?: string | null;
  style?: DealCelebrationStyle;
}): DealCardPayload {
  const monthly = Math.round(params.monthlyPremium * 100) / 100;
  const ap = Math.round(monthly * 12);
  const tier: DealTier =
    ap >= 5000 ? 'gold' : ap >= 3000 ? 'violet' : ap >= 1500 ? 'sapphire' : 'emerald';
  const milestoneBadge =
    ap >= 5000
      ? 'Championship Close'
      : ap >= 3000
      ? 'High Roller'
      : ap >= 1500
      ? 'Power Close'
      : 'New Win';

  return {
    version: 1,
    kind: 'policy_issued',
    source: 'crm_auto',
    celebrationStyle: params.style || 'spotlight',
    headline: ap >= 5000 ? 'Major Policy Issued' : ap >= 3000 ? 'Big Policy Issued' : 'Policy Issued',
    tier,
    milestoneBadge,
    agent: {
      id: params.agentId,
      name: params.agentName,
      avatarData: params.agentAvatar || '',
      role: params.agentRole || 'agent',
    },
    agencyName: params.agencyName,
    monthlyPremium: monthly,
    annualizedPremium: ap,
    coverageAmount: params.coverageAmount ?? null,
    carrier: params.carrier ?? null,
    productName: params.productName ?? null,
    state: params.state ?? null,
    clientFirstName: params.clientFirstName ?? null,
    status: 'issued',
    issuedDate: new Date().toISOString().slice(0, 10),
    privacy: {
      clientFirstNameIncluded: Boolean(params.clientFirstName),
      carrierProductIncluded: Boolean(params.carrier || params.productName),
      stateIncluded: Boolean(params.state),
      coverageIncluded: Boolean(params.coverageAmount),
      noPiiVerified: true,
    },
  };
}
