import type { CrmClient } from '../types';

export function getClientAnnualAP(client: CrmClient): number {
  const mo = Number(client.policy?.monthlyPremium || 0);
  if (!Number.isFinite(mo) || mo <= 0) return 0;
  return Math.round(mo * 12);
}

export function isClientIssued(client: CrmClient): boolean {
  return client.stage === 'issued' || client.policy?.status === 'issued';
}

export function isClientWriting(client: CrmClient): boolean {
  if (isClientIssued(client)) return false;
  return (
    client.stage === 'app_submitted' ||
    client.stage === 'pending_uw' ||
    client.policy?.status === 'submitted' ||
    client.policy?.status === 'pending_uw' ||
    client.policy?.status === 'approved'
  );
}

export function isClientOwnedBy(client: CrmClient, userId: string): boolean {
  return !client.ownerId || client.ownerId === userId;
}

export interface UserProductionSummary {
  personalClients: CrmClient[];
  writingClients: CrmClient[];
  issuedClients: CrmClient[];
  writingAP: number;
  issuedPaidAP: number;
  totalTrackedAP: number;
  activeLeadsCount: number;
  writingCount: number;
  issuedCount: number;
}

/**
 * Single source of truth for personal production metrics across Home,
 * Agent Passport, Payments, Rankings, Business, and the local AI Assistant.
 */
export function computeUserProduction(
  userId: string,
  clients: CrmClient[],
  options?: { scopeToPersonal?: boolean; currentMonthOnly?: string }
): UserProductionSummary {
  const scopeToPersonal = options?.scopeToPersonal ?? true;
  const monthFilter = options?.currentMonthOnly;

  const base = scopeToPersonal
    ? clients.filter((c) => isClientOwnedBy(c, userId))
    : clients;

  const scoped = monthFilter
    ? base.filter((c) => {
        const refDate = c.policy?.effectiveDate || c.policy?.submittedDate || c.updatedAt || '';
        return refDate.slice(0, 7) === monthFilter;
      })
    : base;

  const issuedClients = scoped.filter(isClientIssued);
  const writingClients = scoped.filter(isClientWriting);

  const issuedPaidAP = issuedClients.reduce((sum, c) => sum + getClientAnnualAP(c), 0);
  const writingAP = writingClients.reduce((sum, c) => sum + getClientAnnualAP(c), 0);
  const totalTrackedAP = scoped.reduce((sum, c) => sum + getClientAnnualAP(c), 0);
  const activeLeadsCount = base.filter((c) => !isClientIssued(c)).length;

  return {
    personalClients: base,
    writingClients,
    issuedClients,
    writingAP,
    issuedPaidAP,
    totalTrackedAP,
    activeLeadsCount,
    writingCount: writingClients.length,
    issuedCount: issuedClients.length,
  };
}
