import { DEFAULT_SETTINGS, DEMO_CLIENTS, DEMO_TASKS } from '../data/seedData';
import type { AgentSettings, CrmClient, CrmTask } from '../types';

const KEYS = {
  clients: 'iagent_clients_v1',
  tasks: 'iagent_tasks_v1',
  settings: 'iagent_settings_v1',
};

function safeParse<T>(raw: string | null, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function loadClients(): CrmClient[] {
  const existing = localStorage.getItem(KEYS.clients);
  if (existing === null) return DEMO_CLIENTS;
  return safeParse<CrmClient[]>(existing, DEMO_CLIENTS);
}

export function saveClients(clients: CrmClient[]) {
  try {
    localStorage.setItem(KEYS.clients, JSON.stringify(clients));
  } catch {
    // ignore quota errors
  }
}

export function loadTasks(): CrmTask[] {
  const existing = localStorage.getItem(KEYS.tasks);
  if (existing === null) return DEMO_TASKS;
  return safeParse<CrmTask[]>(existing, DEMO_TASKS);
}

export function saveTasks(tasks: CrmTask[]) {
  try {
    localStorage.setItem(KEYS.tasks, JSON.stringify(tasks));
  } catch {
    // ignore
  }
}

export function loadSettings(): AgentSettings {
  const existing = localStorage.getItem(KEYS.settings);
  if (existing === null) return DEFAULT_SETTINGS;
  return { ...DEFAULT_SETTINGS, ...safeParse<Partial<AgentSettings>>(existing, {}) };
}

export function saveSettings(settings: AgentSettings) {
  try {
    localStorage.setItem(KEYS.settings, JSON.stringify(settings));
  } catch {
    // ignore
  }
}

export function exportJsonBackup(clients: CrmClient[], tasks: CrmTask[], settings: AgentSettings) {
  const payload = {
    app: 'iAgent — FFL Carrier Guide & CRM',
    exportedAt: new Date().toISOString(),
    clients,
    tasks,
    settings,
  };
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `iagent-backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export function exportClientsCsv(clients: CrmClient[]) {
  const headers = [
    'Name',
    'Stage',
    'Phone',
    'Email',
    'City',
    'State',
    'Age',
    'Tobacco',
    'Goal',
    'Coverage Amount',
    'Recommended Carrier',
    'Product',
    'Monthly Premium',
    'Annual Premium',
    'Policy Status',
    'Conditions',
    'Medications',
    'Notes',
  ];
  const esc = (v: unknown) => {
    const s = String(v ?? '').replaceAll('"', '""');
    return `"${s}"`;
  };
  const rows = clients.map((c) => {
    const mo = c.policy?.monthlyPremium ?? '';
    const ap = typeof mo === 'number' ? mo * 12 : '';
    return [
      c.name,
      c.stage,
      c.phone,
      c.email,
      c.city,
      c.state,
      c.age,
      c.tobacco,
      c.goal,
      c.coverageAmount,
      c.recommendedCarrierId || '',
      c.policy?.productName || c.recommendedProduct || '',
      mo,
      ap,
      c.policy?.status || '',
      c.conditions.join('; '),
      c.medications.join('; '),
      c.notes,
    ]
      .map(esc)
      .join(',');
  });
  const csv = [headers.join(','), ...rows].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `iagent-clients-${new Date().toISOString().slice(0, 10)}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function formatCurrency(value: number | undefined | null): string {
  if (value === undefined || value === null || Number.isNaN(value)) return '$0';
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: 0,
  }).format(value);
}

export function todayISO(): string {
  return new Date().toISOString().slice(0, 10);
}

export function uid(prefix = 'id'): string {
  return `${prefix}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}
