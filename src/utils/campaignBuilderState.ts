import { useEffect, useState } from 'react';
import {
  CATEGORY_MAP,
  formatTiming,
  PRESET_WORKFLOW_TEMPLATES,
  type BuilderEdge,
  type BuilderGraph,
  type BuilderNode,
  type CampaignPreset,
  type EdgeKind,
  type PresetCategory,
} from '../data/campaignPresets';

export function useIsDarkMode(): boolean {
  const [dark, setDark] = useState<boolean>(() =>
    typeof document !== 'undefined' ? document.documentElement.classList.contains('dark') : true
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const root = document.documentElement;
    const update = () => setDark(root.classList.contains('dark'));
    update();
    const obs = new MutationObserver(update);
    obs.observe(root, { attributes: true, attributeFilter: ['class'] });
    return () => obs.disconnect();
  }, []);

  return dark;
}

export function usePrefersReducedMotion(): boolean {
  const [reduced, setReduced] = useState<boolean>(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return false;
    return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  });

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (ev: MediaQueryListEvent) => setReduced(ev.matches);
    mq.addEventListener?.('change', onChange);
    return () => mq.removeEventListener?.('change', onChange);
  }, []);

  return reduced;
}

export function categoryAccent(category: PresetCategory, isDark: boolean): string {
  const meta = CATEGORY_MAP[category] || CATEGORY_MAP.sms;
  return isDark ? meta.accentDark : meta.accentLight;
}

export function categoryTint(category: PresetCategory, isDark: boolean): string {
  const meta = CATEGORY_MAP[category] || CATEGORY_MAP.sms;
  return isDark ? meta.tintDark : meta.tintLight;
}

export const NODE_WIDTH = 220;
export const NODE_HEIGHT = 96;
const HORIZONTAL_GAP = 64;
const VERTICAL_GAP = 56;
const CANVAS_PAD_X = 60;
const CANVAS_PAD_Y = 72;

export function makeNodeId(prefix = 'node'): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 8)}`;
}

export function makeEdgeId(): string {
  return `edge_${Math.random().toString(36).slice(2, 8)}`;
}

export function createNodeFromPreset(
  preset: CampaignPreset,
  position?: { x: number; y: number },
  existingNodes: BuilderNode[] = []
): BuilderNode {
  let x = position?.x;
  let y = position?.y;
  if (x === undefined || y === undefined) {
    if (existingNodes.length === 0) {
      x = CANVAS_PAD_X;
      y = CANVAS_PAD_Y + 90;
    } else {
      const rightmost = existingNodes.reduce((max, n) => (n.x > max.x ? n : max), existingNodes[0]);
      x = Math.round(rightmost.x + NODE_WIDTH + HORIZONTAL_GAP);
      y = Math.round(rightmost.y);
    }
  }
  return {
    id: makeNodeId(preset.category),
    presetId: preset.id,
    category: preset.category,
    channel: preset.channel,
    title: preset.name,
    subject: preset.subject,
    copy: preset.copy,
    delayValue: preset.delayValue,
    delayUnit: preset.delayUnit,
    timingLabel: preset.timingLabel || formatTiming(preset.delayValue, preset.delayUnit),
    x: Math.max(24, Math.round(x)),
    y: Math.max(24, Math.round(y)),
    config: preset.config ? { ...preset.config } : undefined,
  };
}

export function wouldCreateCycle(edges: BuilderEdge[], fromId: string, toId: string): boolean {
  if (fromId === toId) return true;
  const adjacency = new Map<string, string[]>();
  for (const e of edges) {
    const list = adjacency.get(e.from) || [];
    list.push(e.to);
    adjacency.set(e.from, list);
  }
  // Check if fromId is reachable from toId
  const stack = [toId];
  const visited = new Set<string>();
  while (stack.length > 0) {
    const curr = stack.pop()!;
    if (curr === fromId) return true;
    if (visited.has(curr)) continue;
    visited.add(curr);
    for (const next of adjacency.get(curr) || []) {
      stack.push(next);
    }
  }
  return false;
}

export function connectNodes(
  graph: BuilderGraph,
  fromId: string,
  toId: string,
  kind?: EdgeKind,
  label?: string
): { graph: BuilderGraph; error?: string } {
  if (fromId === toId) {
    return { graph, error: 'A block cannot connect to itself.' };
  }
  if (graph.edges.some((e) => e.from === fromId && e.to === toId)) {
    return { graph, error: 'Those blocks are already connected.' };
  }
  if (wouldCreateCycle(graph.edges, fromId, toId)) {
    return { graph, error: 'Loop protection: that connection would create a cycle.' };
  }

  const fromNode = graph.nodes.find((n) => n.id === fromId);
  let resolvedKind: EdgeKind = kind || 'default';
  let resolvedLabel = label;

  if (!kind && fromNode?.category === 'condition') {
    const existingOutgoing = graph.edges.filter((e) => e.from === fromId);
    const hasYes = existingOutgoing.some((e) => e.kind === 'yes');
    if (!hasYes) {
      resolvedKind = 'yes';
      resolvedLabel = label || 'Yes';
    } else {
      resolvedKind = 'no';
      resolvedLabel = label || 'No';
    }
  }

  const nextEdge: BuilderEdge = {
    id: makeEdgeId(),
    from: fromId,
    to: toId,
    kind: resolvedKind,
    label: resolvedLabel,
  };

  return {
    graph: {
      ...graph,
      edges: [...graph.edges, nextEdge],
      updatedAt: new Date().toISOString(),
    },
  };
}

export function disconnectEdge(graph: BuilderGraph, edgeId: string): BuilderGraph {
  return {
    ...graph,
    edges: graph.edges.filter((e) => e.id !== edgeId),
    updatedAt: new Date().toISOString(),
  };
}

export function removeNodeAndRebridge(graph: BuilderGraph, nodeId: string): BuilderGraph {
  const incoming = graph.edges.filter((e) => e.to === nodeId);
  const outgoing = graph.edges.filter((e) => e.from === nodeId);
  const remainingEdges = graph.edges.filter((e) => e.from !== nodeId && e.to !== nodeId);

  // Cleanly re-bridge if simple linear removal (1 in, 1 out)
  const bridged = [...remainingEdges];
  if (incoming.length === 1 && outgoing.length === 1) {
    const a = incoming[0];
    const b = outgoing[0];
    if (a.from !== b.to && !wouldCreateCycle(bridged, a.from, b.to)) {
      bridged.push({
        id: makeEdgeId(),
        from: a.from,
        to: b.to,
        kind: a.kind,
        label: a.label,
      });
    }
  }

  return {
    ...graph,
    nodes: graph.nodes.filter((n) => n.id !== nodeId),
    edges: bridged,
    updatedAt: new Date().toISOString(),
  };
}

export function autoLayoutGraph(nodes: BuilderNode[], edges: BuilderEdge[]): BuilderNode[] {
  if (nodes.length === 0) return [];
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  const nodeMap = new Map<string, BuilderNode>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    children.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeMap.has(e.from) || !nodeMap.has(e.to)) continue;
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
    children.get(e.from)!.push(e.to);
  }

  // Assign topological column depths
  const depth = new Map<string, number>();
  const queue: string[] = [];
  for (const n of nodes) {
    if ((inDegree.get(n.id) || 0) === 0) {
      queue.push(n.id);
      depth.set(n.id, 0);
    }
  }
  if (queue.length === 0) {
    queue.push(nodes[0].id);
    depth.set(nodes[0].id, 0);
  }

  let head = 0;
  while (head < queue.length) {
    const curr = queue[head++];
    const d = depth.get(curr) || 0;
    for (const next of children.get(curr) || []) {
      const prevDepth = depth.get(next) ?? -1;
      if (d + 1 > prevDepth && d < nodes.length) {
        depth.set(next, d + 1);
        queue.push(next);
      }
    }
  }

  // Assign any disconnected nodes
  for (const n of nodes) {
    if (!depth.has(n.id)) depth.set(n.id, 0);
  }

  const columns = new Map<number, BuilderNode[]>();
  for (const n of nodes) {
    const col = depth.get(n.id) || 0;
    const list = columns.get(col) || [];
    list.push(n);
    columns.set(col, list);
  }

  const maxColHeight = Math.max(...Array.from(columns.values()).map((c) => c.length), 1);
  const totalHeight = maxColHeight * (NODE_HEIGHT + VERTICAL_GAP) - VERTICAL_GAP;

  const laidOut = new Map<string, { x: number; y: number }>();
  for (const [col, colNodes] of columns.entries()) {
    const colHeight = colNodes.length * (NODE_HEIGHT + VERTICAL_GAP) - VERTICAL_GAP;
    const startY = CANVAS_PAD_Y + Math.max(0, (totalHeight - colHeight) / 2);
    colNodes.forEach((n, idx) => {
      laidOut.set(n.id, {
        x: Math.round(CANVAS_PAD_X + col * (NODE_WIDTH + HORIZONTAL_GAP)),
        y: Math.round(startY + idx * (NODE_HEIGHT + VERTICAL_GAP)),
      });
    });
  }

  return nodes.map((n) => {
    const pos = laidOut.get(n.id);
    return pos ? { ...n, x: pos.x, y: pos.y } : n;
  });
}

export function reorderLinearNodes(
  graph: BuilderGraph,
  fromIndex: number,
  toIndex: number
): BuilderGraph {
  const ordered = getOrderedNodes(graph.nodes, graph.edges);
  if (
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= ordered.length ||
    toIndex >= ordered.length ||
    fromIndex === toIndex
  ) {
    return graph;
  }
  const copy = [...ordered];
  const [moved] = copy.splice(fromIndex, 1);
  copy.splice(toIndex, 0, moved);

  // Rebuild clean linear edges when graph has no condition branching
  const hasCondition = copy.some((n) => n.category === 'condition');
  const nextEdges: BuilderEdge[] = hasCondition
    ? graph.edges
    : copy.slice(0, -1).map((n, idx) => ({
        id: makeEdgeId(),
        from: n.id,
        to: copy[idx + 1].id,
        kind: 'default',
      }));

  const repositioned = hasCondition
    ? copy
    : copy.map((n, idx) => ({
        ...n,
        x: CANVAS_PAD_X + idx * (NODE_WIDTH + HORIZONTAL_GAP),
        y: CANVAS_PAD_Y + 90,
      }));

  return {
    ...graph,
    nodes: repositioned,
    edges: nextEdges,
    updatedAt: new Date().toISOString(),
  };
}

export function getOrderedNodes(nodes: BuilderNode[], edges: BuilderEdge[]): BuilderNode[] {
  if (nodes.length === 0) return [];
  const inDegree = new Map<string, number>();
  const children = new Map<string, string[]>();
  const nodeMap = new Map<string, BuilderNode>();
  for (const n of nodes) {
    nodeMap.set(n.id, n);
    inDegree.set(n.id, 0);
    children.set(n.id, []);
  }
  for (const e of edges) {
    if (!nodeMap.has(e.from) || !nodeMap.has(e.to)) continue;
    inDegree.set(e.to, (inDegree.get(e.to) || 0) + 1);
    children.get(e.from)!.push(e.to);
  }
  const queue = nodes
    .filter((n) => (inDegree.get(n.id) || 0) === 0)
    .sort((a, b) => a.x - b.x || a.y - b.y)
    .map((n) => n.id);
  const visited = new Set<string>();
  const result: BuilderNode[] = [];
  while (queue.length > 0) {
    const id = queue.shift()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const node = nodeMap.get(id);
    if (node) result.push(node);
    for (const next of children.get(id) || []) {
      if (!visited.has(next)) {
        const nextIn = (inDegree.get(next) || 1) - 1;
        inDegree.set(next, nextIn);
        if (nextIn <= 0) queue.push(next);
      }
    }
  }
  for (const n of nodes) {
    if (!visited.has(n.id)) result.push(n);
  }
  return result;
}

/**
 * Returns upstream and downstream node IDs & edge IDs connected to the selected block,
 * so the animated flow visualizer highlights the real customer path through that block.
 */
export function getReachableSubgraph(
  nodes: BuilderNode[],
  edges: BuilderEdge[],
  focusNodeId: string | null
): { nodeIds: Set<string>; edgeIds: Set<string> } {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  if (!focusNodeId || !nodes.some((n) => n.id === focusNodeId)) {
    for (const n of nodes) nodeIds.add(n.id);
    for (const e of edges) edgeIds.add(e.id);
    return { nodeIds, edgeIds };
  }

  nodeIds.add(focusNodeId);

  // Downstream BFS
  const downStack = [focusNodeId];
  const downVisited = new Set<string>([focusNodeId]);
  while (downStack.length > 0) {
    const curr = downStack.pop()!;
    for (const e of edges) {
      if (e.from === curr) {
        edgeIds.add(e.id);
        nodeIds.add(e.to);
        if (!downVisited.has(e.to)) {
          downVisited.add(e.to);
          downStack.push(e.to);
        }
      }
    }
  }

  // Upstream BFS
  const upStack = [focusNodeId];
  const upVisited = new Set<string>([focusNodeId]);
  while (upStack.length > 0) {
    const curr = upStack.pop()!;
    for (const e of edges) {
      if (e.to === curr) {
        edgeIds.add(e.id);
        nodeIds.add(e.from);
        if (!upVisited.has(e.from)) {
          upVisited.add(e.from);
          upStack.push(e.from);
        }
      }
    }
  }

  return { nodeIds, edgeIds };
}

export interface SimulationStep {
  index: number;
  node: BuilderNode;
  incomingEdge?: BuilderEdge;
  elapsedMinutes: number;
  elapsedLabel: string;
}

function delayToMinutes(value: number, unit: BuilderNode['delayUnit']): number {
  const v = Math.max(0, Number(value) || 0);
  if (unit === 'minutes') return v;
  if (unit === 'hours') return v * 60;
  return v * 60 * 24;
}

export function formatElapsed(totalMinutes: number): string {
  if (totalMinutes <= 0) return 'Day 0 · Instant';
  const days = Math.floor(totalMinutes / (60 * 24));
  const remAfterDays = totalMinutes % (60 * 24);
  const hours = Math.floor(remAfterDays / 60);
  const mins = remAfterDays % 60;
  const parts: string[] = [];
  if (days > 0) parts.push(`Day ${days}`);
  else parts.push('Day 0');
  if (hours > 0) parts.push(`+${hours}h`);
  if (mins > 0) parts.push(`+${mins}m`);
  return parts.join(' ');
}

export function getSimulationPath(
  nodes: BuilderNode[],
  edges: BuilderEdge[],
  branchDecisions: Record<string, 'yes' | 'no'> = {}
): SimulationStep[] {
  if (nodes.length === 0) return [];
  const nodeMap = new Map(nodes.map((n) => [n.id, n]));
  const hasIncoming = new Set(edges.map((e) => e.to));
  const startNode =
    nodes
      .filter((n) => !hasIncoming.has(n.id))
      .sort((a, b) => a.x - b.x || a.y - b.y)[0] || nodes[0];

  const steps: SimulationStep[] = [];
  const visited = new Set<string>();
  let curr: BuilderNode | undefined = startNode;
  let incomingEdge: BuilderEdge | undefined;
  let elapsedMinutes = 0;

  while (curr && !visited.has(curr.id)) {
    visited.add(curr.id);
    elapsedMinutes += delayToMinutes(curr.delayValue, curr.delayUnit);
    steps.push({
      index: steps.length,
      node: curr,
      incomingEdge,
      elapsedMinutes,
      elapsedLabel: formatElapsed(elapsedMinutes),
    });

    const outgoing = edges.filter((e) => e.from === curr!.id && nodeMap.has(e.to));
    if (outgoing.length === 0) break;

    let chosenEdge = outgoing[0];
    if (curr.category === 'condition' && outgoing.length > 1) {
      const choice = branchDecisions[curr.id] || 'yes';
      chosenEdge =
        outgoing.find((e) => e.kind === choice) ||
        outgoing.find((e) => (e.label || '').toLowerCase() === choice) ||
        outgoing[0];
    }
    incomingEdge = chosenEdge;
    curr = nodeMap.get(chosenEdge.to);
  }

  return steps;
}

export interface DripStepLike {
  day?: number;
  channel?: string;
  action?: string;
  subject?: string;
  copy?: string;
}

const VALID_CHANNELS = new Set<PresetCategory>([
  'sms',
  'email',
  'call',
  'voicemail',
  'wait',
  'condition',
  'task',
  'tag',
  'appointment',
]);

export function graphToDripSteps(graph: BuilderGraph): Array<{
  day: number;
  channel: string;
  action: string;
  subject?: string;
  copy?: string;
}> {
  const ordered = getOrderedNodes(graph.nodes, graph.edges);
  let cumulativeDays = 0;
  return ordered.map((n) => {
    if (n.delayUnit === 'days') cumulativeDays += Math.max(0, n.delayValue);
    else if (n.delayUnit === 'hours' && n.delayValue >= 24) cumulativeDays += Math.floor(n.delayValue / 24);
    const label = n.title || n.copy || 'Follow-up step';
    return {
      day: cumulativeDays,
      channel: n.channel,
      action: label,
      ...(n.subject ? { subject: n.subject } : {}),
      ...(n.copy ? { copy: n.copy } : {}),
    };
  });
}

export function dripStepsToGraph(
  name: string,
  triggerStage: string,
  steps: DripStepLike[],
  id?: string,
  active = true
): BuilderGraph {
  if (!Array.isArray(steps) || steps.length === 0) {
    const tpl = PRESET_WORKFLOW_TEMPLATES[0];
    return {
      id,
      campaignName: name || tpl.name,
      triggerStage: triggerStage || tpl.triggerStage,
      active,
      nodes: tpl.nodes.map((n) => ({ ...n })),
      edges: tpl.edges.map((e) => ({ ...e })),
      updatedAt: new Date().toISOString(),
    };
  }
  const nodes: BuilderNode[] = steps.map((s, idx) => {
    const rawCh = String(s.channel || 'sms').toLowerCase() as PresetCategory;
    const cat: PresetCategory = VALID_CHANNELS.has(rawCh) ? rawCh : 'sms';
    const prevDay = idx > 0 ? Number(steps[idx - 1]?.day || 0) : 0;
    const currDay = Math.max(prevDay, Number(s.day || 0));
    const deltaDays = Math.max(0, currDay - prevDay);
    return {
      id: makeNodeId(cat),
      category: cat,
      channel: cat,
      title: s.action || `Step ${idx + 1}`,
      subject: s.subject,
      copy: s.copy || s.action || '',
      delayValue: deltaDays,
      delayUnit: 'days',
      timingLabel: formatTiming(deltaDays, 'days'),
      x: CANVAS_PAD_X + idx * (NODE_WIDTH + HORIZONTAL_GAP),
      y: CANVAS_PAD_Y + 90,
    };
  });
  const edges: BuilderEdge[] = nodes.slice(0, -1).map((n, idx) => ({
    id: makeEdgeId(),
    from: n.id,
    to: nodes[idx + 1].id,
    kind: 'default',
  }));
  return {
    id,
    campaignName: name || 'Untitled Campaign',
    triggerStage: triggerStage || 'new_lead',
    active,
    nodes,
    edges,
    updatedAt: new Date().toISOString(),
  };
}

export function templateToGraph(templateId: string): BuilderGraph {
  const tpl =
    PRESET_WORKFLOW_TEMPLATES.find((t) => t.id === templateId) || PRESET_WORKFLOW_TEMPLATES[0];
  return {
    campaignName: tpl.name,
    triggerStage: tpl.triggerStage,
    active: true,
    nodes: tpl.nodes.map((n) => ({ ...n, config: n.config ? { ...n.config } : undefined })),
    edges: tpl.edges.map((e) => ({ ...e })),
    updatedAt: new Date().toISOString(),
  };
}

const AUTOSAVE_PREFIX = 'iagent_campaign_builder_draft_v1_';

export function saveDraftGraph(key: string, graph: BuilderGraph): boolean {
  try {
    localStorage.setItem(`${AUTOSAVE_PREFIX}${key}`, JSON.stringify(graph));
    return true;
  } catch {
    return false;
    // Storage may be full or unavailable
  }
}

export function loadDraftGraph(key: string): BuilderGraph | null {
  try {
    const raw = localStorage.getItem(`${AUTOSAVE_PREFIX}${key}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as BuilderGraph;
    if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.edges)) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function clearDraftGraph(key: string): void {
  try {
    localStorage.removeItem(`${AUTOSAVE_PREFIX}${key}`);
  } catch {
    // Ignore
  }
}
