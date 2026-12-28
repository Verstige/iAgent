import { PIPELINE_STAGES } from '../data/carriers';
import type {
  KanbanColumnScope,
  KanbanColumnsState,
  PipelineColumn,
  TeamMember,
} from '../types';

export const KANBAN_COLOR_PALETTE = [
  '#475569', // Slate
  '#5c5478', // Plum
  '#475a7d', // Steel Blue
  '#2563eb', // Blue
  '#0891b2', // Cyan
  '#2a626b', // Teal
  '#1f7a4d', // Forest Green
  '#9a5b13', // Amber
  '#d97706', // Gold
  '#8f5440', // Terracotta
  '#dc2626', // Crimson
  '#9333ea', // Violet
];

const DEFAULT_IDS = new Set<string>(PIPELINE_STAGES.map((s) => s.id));
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function getDefaultPipelineColumns(): PipelineColumn[] {
  return PIPELINE_STAGES.map((s) => ({
    id: s.id,
    label: s.label,
    color: s.color,
    bg: s.bg,
    isDefault: true,
  }));
}

export function hexToRgbaBg(hex: string, alpha = 0.12): string {
  const clean = HEX_RE.test(hex) ? hex : '#475569';
  const r = parseInt(clean.slice(1, 3), 16);
  const g = parseInt(clean.slice(3, 5), 16);
  const b = parseInt(clean.slice(5, 7), 16);
  return `rgba(${r},${g},${b},${alpha})`;
}

export function slugifyStageId(label: string, existingIds: Set<string> = new Set()): string {
  const base =
    label
      .toLowerCase()
      .trim()
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '')
      .slice(0, 36) || `stage_${Math.random().toString(36).slice(2, 8)}`;

  if (!existingIds.has(base)) return base;
  let i = 2;
  while (existingIds.has(`${base}_${i}`) && i < 100) i += 1;
  return `${base}_${i}`;
}

export function getStageMeta(stageId: string, columns: PipelineColumn[]): PipelineColumn {
  const found = columns.find((c) => c.id === stageId);
  if (found) return found;
  const def = PIPELINE_STAGES.find((c) => c.id === stageId);
  if (def) {
    return { id: def.id, label: def.label, color: def.color, bg: def.bg, isDefault: true };
  }
  const cleanLabel = stageId
    ? stageId.replace(/_/g, ' ').replace(/\b\w/g, (ch) => ch.toUpperCase())
    : 'Unassigned';
  return {
    id: stageId || 'unassigned',
    label: cleanLabel,
    color: '#64748b',
    bg: 'rgba(100,116,139,0.12)',
    isDefault: false,
  };
}

export function createDefaultColumnsState(user?: Partial<TeamMember> | null): KanbanColumnsState {
  const defaults = getDefaultPipelineColumns();
  const canManageAgency = Boolean(
    user?.isAdmin || user?.isLeader || user?.role === 'owner' || user?.role === 'leader'
  );
  return {
    columns: defaults,
    source: 'default',
    userColumns: null,
    agencyColumns: null,
    agencyName: 'Independent Agency',
    canManageAgency,
    defaults,
  };
}

export function isDefaultStageId(id: string): boolean {
  return DEFAULT_IDS.has(id);
}

// Local / demo mode persistence
const localKey = (scope: KanbanColumnScope, scopeKey: string) =>
  `iagent_kanban_cols_v1_${scope}_${scopeKey}`;

function normalizeLocalColumns(raw: unknown): PipelineColumn[] | null {
  if (!Array.isArray(raw) || raw.length === 0) return null;
  const valid = raw
    .filter((c): c is Partial<PipelineColumn> => Boolean(c && typeof c === 'object' && typeof c.label === 'string' && c.label.trim()))
    .map((c, idx) => {
      const color = c.color && HEX_RE.test(c.color) ? c.color.toLowerCase() : KANBAN_COLOR_PALETTE[idx % KANBAN_COLOR_PALETTE.length];
      const id = String(c.id || slugifyStageId(String(c.label))).trim();
      return {
        id,
        label: String(c.label).trim().slice(0, 40),
        color,
        bg: c.bg || hexToRgbaBg(color),
        isDefault: DEFAULT_IDS.has(id),
      };
    });
  return valid.length > 0 ? valid : null;
}

export function loadLocalKanbanColumnsState(user: TeamMember, agencyName = 'Independent Agency'): KanbanColumnsState {
  const defaults = getDefaultPipelineColumns();
  const agencyKey = agencyName.trim().toLowerCase() || 'default';
  const canManageAgency = Boolean(
    user.isAdmin || user.isLeader || user.role === 'owner' || user.role === 'leader'
  );

  let userColumns: PipelineColumn[] | null = null;
  let agencyColumns: PipelineColumn[] | null = null;
  try {
    userColumns = normalizeLocalColumns(JSON.parse(localStorage.getItem(localKey('user', user.id)) || 'null'));
    agencyColumns = normalizeLocalColumns(JSON.parse(localStorage.getItem(localKey('agency', agencyKey)) || 'null'));
  } catch {
    // ignore storage errors
  }

  const source = userColumns ? 'user' : agencyColumns ? 'agency' : 'default';
  const columns = userColumns || agencyColumns || defaults;

  return {
    columns,
    source,
    userColumns,
    agencyColumns,
    agencyKey,
    agencyName,
    canManageAgency,
    defaults,
  };
}

export function saveLocalKanbanColumns(
  scope: KanbanColumnScope,
  user: TeamMember,
  agencyName: string,
  columns: PipelineColumn[]
): KanbanColumnsState {
  const agencyKey = agencyName.trim().toLowerCase() || 'default';
  const scopeKey = scope === 'agency' ? agencyKey : user.id;
  try {
    localStorage.setItem(localKey(scope, scopeKey), JSON.stringify(columns));
  } catch {
    // ignore quota errors
  }
  return loadLocalKanbanColumnsState(user, agencyName);
}

export function resetLocalKanbanColumns(
  scope: KanbanColumnScope,
  user: TeamMember,
  agencyName: string
): KanbanColumnsState {
  const agencyKey = agencyName.trim().toLowerCase() || 'default';
  const scopeKey = scope === 'agency' ? agencyKey : user.id;
  try {
    localStorage.removeItem(localKey(scope, scopeKey));
  } catch {
    // ignore
  }
  return loadLocalKanbanColumnsState(user, agencyName);
}
