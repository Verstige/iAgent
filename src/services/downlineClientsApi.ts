import type { DownlinePolicyStatusCounts } from './api';

export type DownlineClientSortKey =
  | 'last_activity'
  | 'name'
  | 'stage'
  | 'ap'
  | 'next_appt'
  | 'issued_date';

export type DownlineClientSortDir = 'asc' | 'desc';

export interface DownlineCustomerRow {
  id: string;
  name: string;
  state: string;
  stage: string;
  goal: string;
  source: string;
  coverageAmount: number;
  monthlyPremium: number;
  annualizedAP: number;
  carrierId: string;
  productName: string;
  policyStatus: string | null;
  policyNumber?: string;
  draftDay?: string;
  submittedDate?: string;
  effectiveDate?: string;
  issuedPaidDate?: string;
  lastActivityAt?: string | null;
  lastActivityType?: string | null;
  openTasksCount?: number;
  nextAppointmentAt?: string | null;
  nextAppointmentTime?: string;
  nextAppointmentKind?: 'call_task' | 'task' | 'booking' | null;
  nextAppointmentStatus?: string | null;
  nextAppointmentSource?: 'client_id_task' | 'booking_name_match' | null;
  lastAppointmentAt?: string | null;
  updatedAt: string;
  createdAt: string;
}

export interface DownlineCustomersPayload {
  memberId: string;
  memberName: string;
  agencyName: string;
  totalCount: number;
  filteredCount: number;
  limit: number;
  offset: number;
  hasMore: boolean;
  stageCounts: Record<string, number>;
  policyStatusCounts: DownlinePolicyStatusCounts;
  items: DownlineCustomerRow[];
  sort: DownlineClientSortKey;
  dir: DownlineClientSortDir;
  dataSource: string;
  updatedAt: string;
}

export interface DownlineCustomersQuery {
  q?: string;
  stage?: string;
  policyStatus?: string;
  sort?: DownlineClientSortKey;
  dir?: DownlineClientSortDir;
  limit?: number;
  offset?: number;
}

export async function fetchDownlineClients(
  memberId: string,
  query: DownlineCustomersQuery = {}
): Promise<DownlineCustomersPayload> {
  const params = new URLSearchParams();
  if (query.q && query.q.trim()) params.set('q', query.q.trim());
  if (query.stage && query.stage !== 'all') params.set('stage', query.stage);
  if (query.policyStatus && query.policyStatus !== 'all') params.set('policyStatus', query.policyStatus);
  if (query.sort) params.set('sort', query.sort);
  if (query.dir) params.set('dir', query.dir);
  if (query.limit) params.set('limit', String(query.limit));
  if (query.offset !== undefined && query.offset > 0) params.set('offset', String(query.offset));

  const qs = params.toString();
  const res = await fetch(
    `/api/downline/${encodeURIComponent(memberId)}/clients${qs ? `?${qs}` : ''}`,
    {
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
    }
  );
  const text = await res.text();
  let data: unknown = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }
  if (!res.ok) {
    const errMsg =
      data && typeof data === 'object' && 'error' in data
        ? String((data as { error: unknown }).error)
        : `Request failed (${res.status})`;
    const err = new Error(errMsg) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return data as DownlineCustomersPayload;
}
