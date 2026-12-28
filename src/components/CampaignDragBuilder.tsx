import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Clock,
  Copy,
  GitBranch,
  Layers,
  LayoutGrid,
  Link2,
  List,
  Maximize2,
  Minus,
  Play,
  Plus,
  Redo2,
  Save,
  Sparkles,
  Trash2,
  Undo2,
  Unlink,
  X,
  Zap,
} from 'lucide-react';
import {
  BUILTIN_CAMPAIGN_PRESETS,
  CATEGORY_MAP,
  fetchCampaignPresets,
  formatTiming,
  MERGE_TOKENS,
  PRESET_CATEGORIES,
  PRESET_WORKFLOW_TEMPLATES,
  trackPresetUse,
  TRIGGER_STAGE_OPTIONS,
  type BuilderEdge,
  type BuilderGraph,
  type BuilderNode,
  type CampaignPreset,
  type DelayUnit,
  type PresetCategory,
} from '../data/campaignPresets';
import {
  autoLayoutGraph,
  categoryAccent,
  categoryTint,
  connectNodes,
  createNodeFromPreset,
  disconnectEdge,
  dripStepsToGraph,
  loadDraftGraph,
  NODE_HEIGHT,
  NODE_WIDTH,
  removeNodeAndRebridge,
  reorderLinearNodes,
  saveDraftGraph,
  templateToGraph,
  getOrderedNodes,
  getReachableSubgraph,
  useIsDarkMode,
  usePrefersReducedMotion,
  type DripStepLike,
} from '../utils/campaignBuilderState';
import { CampaignFlowVisualizer } from './CampaignFlowVisualizer';
import {
  CampaignPresetLibrary,
  CategoryIcon,
  PresetEditorSheet,
} from './CampaignPresetLibrary';
import { SegmentedControl, Sheet } from './GlassUI';

function bezier(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(46, Math.abs(x2 - x1) * 0.48);
  return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
}

export interface CampaignDragBuilderProps {
  draftKey?: string;
  initialGraph?: BuilderGraph;
  initialCampaign?: {
    id?: string;
    name: string;
    triggerStage: string;
    active?: boolean;
    steps: DripStepLike[];
  };
  agencyName?: string;
  isCloud?: boolean;
  onSaveGraph?: (graph: BuilderGraph) => Promise<void> | void;
  onToast?: (msg: string, tone?: 'success' | 'danger' | 'info') => void;
  onClose?: () => void;
}

type BuilderMode = 'canvas' | 'simulate' | 'list';

export function CampaignDragBuilder({
  draftKey = 'default',
  initialGraph,
  initialCampaign,
  agencyName,
  isCloud = false,
  onSaveGraph,
  onToast,
  onClose,
}: CampaignDragBuilderProps) {
  const isDark = useIsDarkMode();
  const reducedMotion = usePrefersReducedMotion();

  const resolveInitialGraph = (): BuilderGraph => {
    const saved = loadDraftGraph(draftKey);
    if (saved) return saved;
    if (initialGraph) return initialGraph;
    if (initialCampaign) {
      return dripStepsToGraph(
        initialCampaign.name,
        initialCampaign.triggerStage,
        initialCampaign.steps,
        initialCampaign.id,
        initialCampaign.active !== false
      );
    }
    return templateToGraph(PRESET_WORKFLOW_TEMPLATES[0].id);
  };

  // Undo / Redo history state
  const [history, setHistory] = useState<{
    past: BuilderGraph[];
    present: BuilderGraph;
    future: BuilderGraph[];
  }>(() => ({
    past: [],
    present: resolveInitialGraph(),
    future: [],
  }));

  const graph = history.present;
  const canUndo = history.past.length > 0;
  const canRedo = history.future.length > 0;

  const commitGraph = useCallback((next: BuilderGraph, recordHistory = true) => {
    setHistory((h) => {
      if (!recordHistory) {
        return { ...h, present: next };
      }
      const nextPast = [...h.past.slice(-49), h.present];
      return { past: nextPast, present: next, future: [] };
    });
  }, []);

  const undo = useCallback(() => {
    setHistory((h) => {
      if (h.past.length === 0) return h;
      const previous = h.past[h.past.length - 1];
      return {
        past: h.past.slice(0, -1),
        present: previous,
        future: [h.present, ...h.future].slice(0, 50),
      };
    });
  }, []);

  const redo = useCallback(() => {
    setHistory((h) => {
      if (h.future.length === 0) return h;
      const next = h.future[0];
      return {
        past: [...h.past, h.present].slice(-50),
        present: next,
        future: h.future.slice(1),
      };
    });
  }, []);

  // Presets catalog (built-in + personal + agency shared)
  const [presets, setPresets] = useState<CampaignPreset[]>(BUILTIN_CAMPAIGN_PRESETS);
  useEffect(() => {
    let active = true;
    void fetchCampaignPresets(isCloud).then((list) => {
      if (active) setPresets(list);
    });
    return () => {
      active = false;
    };
  }, [isCloud]);

  // UI state
  const [mode, setMode] = useState<BuilderMode>('canvas');
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(() => graph.nodes[0]?.id || null);
  const [connectingFromId, setConnectingFromId] = useState<string | null>(null);
  const [wirePointer, setWirePointer] = useState<{ x: number; y: number } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const [zoom, setZoom] = useState(0.78);
  const [mobilePaletteOpen, setMobilePaletteOpen] = useState(false);
  const [presetModalNode, setPresetModalNode] = useState<Partial<CampaignPreset> | null>(null);
  const [autosaveStatus, setAutosaveStatus] = useState<'saved' | 'saving' | 'idle'>('idle');
  const [autosaveLabel, setAutosaveLabel] = useState<string>('Autosave ready');
  const [savingCloud, setSavingCloud] = useState(false);
  const [listDragIdx, setListDragIdx] = useState<number | null>(null);

  // Sync if initialCampaign changes externally
  const initCampaignIdRef = useRef<string | undefined>(initialCampaign?.id);
  useEffect(() => {
    if (initialCampaign && initialCampaign.id !== initCampaignIdRef.current) {
      initCampaignIdRef.current = initialCampaign.id;
      const next = dripStepsToGraph(
        initialCampaign.name,
        initialCampaign.triggerStage,
        initialCampaign.steps,
        initialCampaign.id,
        initialCampaign.active !== false
      );
      setHistory({ past: [], present: next, future: [] });
      setSelectedNodeId(next.nodes[0]?.id || null);
    }
  }, [initialCampaign]);

  // Debounced autosave to localStorage
  const firstRenderRef = useRef(true);
  useEffect(() => {
    if (firstRenderRef.current) {
      firstRenderRef.current = false;
      return;
    }
    setAutosaveStatus('saving');
    const timer = window.setTimeout(() => {
      if (!saveDraftGraph(draftKey, graph)) {
        setAutosaveStatus('idle');
        setAutosaveLabel('Autosave unavailable — save before closing');
        return;
      }
      setAutosaveStatus('saved');
      const now = new Date();
      setAutosaveLabel(
        `Autosaved ${now.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`
      );
    }, 550);
    return () => window.clearTimeout(timer);
  }, [graph, draftKey]);

  const selectedNode = useMemo(
    () => graph.nodes.find((n) => n.id === selectedNodeId) || null,
    [graph.nodes, selectedNodeId]
  );

  // Keyboard shortcuts: Cmd/Ctrl+Z undo, Cmd/Ctrl+Shift+Z redo, Escape cancels connect
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const isInput =
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable);

      if (e.key === 'Escape') {
        setConnectingFromId(null);
        setWirePointer(null);
        return;
      }
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        if (isInput) return;
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
        return;
      }
      if (!isInput && (e.key === 'Delete' || e.key === 'Backspace') && selectedNodeId) {
        e.preventDefault();
        commitGraph(removeNodeAndRebridge(graph, selectedNodeId));
        setSelectedNodeId(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [undo, redo, selectedNodeId, graph, commitGraph]);

  // Canvas geometry & drag state (Pointer Events for mouse + touch!)
  const canvasScrollRef = useRef<HTMLDivElement | null>(null);
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);
  const dragStateRef = useRef<{
    nodeId: string;
    startClientX: number;
    startClientY: number;
    startX: number;
    startY: number;
    snapshot: BuilderGraph;
    moved: boolean;
  } | null>(null);

  const canvasSize = useMemo(() => {
    const maxX = Math.max(920, ...graph.nodes.map((n) => n.x + NODE_WIDTH + 140));
    const maxY = Math.max(420, ...graph.nodes.map((n) => n.y + NODE_HEIGHT + 120));
    return { width: maxX, height: maxY };
  }, [graph.nodes]);

  const toCanvasCoords = (clientX: number, clientY: number) => {
    const el = canvasInnerRef.current;
    if (!el) return { x: 80, y: 120 };
    const rect = el.getBoundingClientRect();
    return {
      x: Math.round((clientX - rect.left) / zoom),
      y: Math.round((clientY - rect.top) / zoom),
    };
  };

  const handleAddPreset = useCallback(
    (preset: CampaignPreset, dropPos?: { x: number; y: number }) => {
      const node = createNodeFromPreset(preset, dropPos, graph.nodes);
      let nextEdges = graph.edges;
      // Smart auto-link when added via tap/button (not dropped freely in open space)
      if (!dropPos && selectedNodeId && graph.nodes.some((n) => n.id === selectedNodeId)) {
        const res = connectNodes({ ...graph, nodes: [...graph.nodes, node] }, selectedNodeId, node.id);
        nextEdges = res.graph.edges;
      } else if (!dropPos && graph.nodes.length > 0 && !selectedNodeId) {
        const last = graph.nodes.reduce((max, n) => (n.x > max.x ? n : max), graph.nodes[0]);
        const res = connectNodes({ ...graph, nodes: [...graph.nodes, node] }, last.id, node.id);
        nextEdges = res.graph.edges;
      }
      const next: BuilderGraph = {
        ...graph,
        nodes: [...graph.nodes, node],
        edges: nextEdges,
        updatedAt: new Date().toISOString(),
      };
      commitGraph(next);
      setSelectedNodeId(node.id);
      setMobilePaletteOpen(false);
      trackPresetUse(preset.id, isCloud);
      onToast?.(`Added "${preset.name}"`, 'success');
    },
    [graph, selectedNodeId, commitGraph, isCloud, onToast]
  );

  const handleCanvasDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDropActive(false);
    const raw = e.dataTransfer.getData('application/x-iagent-preset');
    let preset: CampaignPreset | undefined;
    if (raw) {
      try {
        preset = JSON.parse(raw) as CampaignPreset;
      } catch {
        preset = undefined;
      }
    }
    if (!preset) {
      const id = e.dataTransfer.getData('text/plain');
      preset = presets.find((p) => p.id === id);
    }
    if (!preset) return;
    const coords = toCanvasCoords(e.clientX, e.clientY);
    handleAddPreset(preset, {
      x: Math.max(24, coords.x - NODE_WIDTH / 2),
      y: Math.max(24, coords.y - NODE_HEIGHT / 2),
    });
  };

  // Pointer drag for nodes (mouse & touch)
  const startNodeDrag = (e: React.PointerEvent, node: BuilderNode) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.stopPropagation();
    (e.currentTarget as HTMLElement).setPointerCapture?.(e.pointerId);
    setSelectedNodeId(node.id);
    dragStateRef.current = {
      nodeId: node.id,
      startClientX: e.clientX,
      startClientY: e.clientY,
      startX: node.x,
      startY: node.y,
      snapshot: graph,
      moved: false,
    };
  };

  const handleCanvasPointerMove = (e: React.PointerEvent) => {
    if (connectingFromId) {
      setWirePointer(toCanvasCoords(e.clientX, e.clientY));
    }
    const drag = dragStateRef.current;
    if (!drag) return;
    const dx = (e.clientX - drag.startClientX) / zoom;
    const dy = (e.clientY - drag.startClientY) / zoom;
    if (Math.abs(dx) > 3 || Math.abs(dy) > 3) drag.moved = true;
    if (!drag.moved) return;
    const nx = Math.max(20, Math.round((drag.startX + dx) / 8) * 8);
    const ny = Math.max(20, Math.round((drag.startY + dy) / 8) * 8);
    setHistory((h) => ({
      ...h,
      present: {
        ...h.present,
        nodes: h.present.nodes.map((n) => (n.id === drag.nodeId ? { ...n, x: nx, y: ny } : n)),
      },
    }));
  };

  const handleCanvasPointerUp = () => {
    const drag = dragStateRef.current;
    if (drag) {
      if (drag.moved) {
        // Push pre-drag snapshot into undo stack so node movement is undoable
        setHistory((h) => ({
          past: [...h.past.slice(-49), drag.snapshot],
          present: { ...h.present, updatedAt: new Date().toISOString() },
          future: [],
        }));
      }
      dragStateRef.current = null;
    }
  };

  const completeConnection = (targetId: string) => {
    if (!connectingFromId) return;
    const res = connectNodes(graph, connectingFromId, targetId);
    if (res.error) {
      onToast?.(res.error, 'info');
    } else {
      commitGraph(res.graph);
      onToast?.('Connected blocks', 'success');
    }
    setConnectingFromId(null);
    setWirePointer(null);
  };

  const updateSelectedNode = (patch: Partial<BuilderNode>) => {
    if (!selectedNodeId) return;
    const nextNodes = graph.nodes.map((n) => {
      if (n.id !== selectedNodeId) return n;
      const merged = { ...n, ...patch };
      if (patch.delayValue !== undefined || patch.delayUnit !== undefined) {
        merged.timingLabel = formatTiming(merged.delayValue, merged.delayUnit);
      }
      return merged;
    });
    commitGraph({ ...graph, nodes: nextNodes, updatedAt: new Date().toISOString() });
  };

  const duplicateSelectedNode = () => {
    if (!selectedNode) return;
    const copy: BuilderNode = {
      ...selectedNode,
      id: `${selectedNode.category}_${Math.random().toString(36).slice(2, 8)}`,
      title: `${selectedNode.title} (Copy)`,
      x: selectedNode.x + 36,
      y: selectedNode.y + 44,
    };
    commitGraph({
      ...graph,
      nodes: [...graph.nodes, copy],
      updatedAt: new Date().toISOString(),
    });
    setSelectedNodeId(copy.id);
  };

  const handleAutoLayout = () => {
    const arranged = autoLayoutGraph(graph.nodes, graph.edges);
    commitGraph({ ...graph, nodes: arranged, updatedAt: new Date().toISOString() });
    onToast?.('Auto-arranged canvas blocks', 'info');
  };

  const handleLoadTemplate = (templateId: string) => {
    const next = templateToGraph(templateId);
    commitGraph(next);
    setSelectedNodeId(next.nodes[0]?.id || null);
    onToast?.(`Loaded "${next.campaignName}" blueprint`, 'success');
  };

  const handleExplicitSave = async () => {
    saveDraftGraph(draftKey, graph);
    if (!onSaveGraph) {
      setAutosaveStatus('saved');
      setAutosaveLabel('Draft saved');
      onToast?.('Campaign workflow saved.', 'success');
      return;
    }
    setSavingCloud(true);
    try {
      await onSaveGraph(graph);
      setAutosaveStatus('saved');
      setAutosaveLabel('Saved');
      onToast?.(`Saved "${graph.campaignName}"`, 'success');
    } catch {
      onToast?.('Could not save campaign.', 'danger');
    } finally {
      setSavingCloud(false);
    }
  };

  // Highlighted edges + JS requestAnimationFrame animated flow arrows inside Canvas mode!
  const reachable = useMemo(
    () => getReachableSubgraph(graph.nodes, graph.edges, selectedNodeId),
    [graph.nodes, graph.edges, selectedNodeId]
  );

  const nodeMap = useMemo(() => new Map(graph.nodes.map((n) => [n.id, n])), [graph.nodes]);
  const canvasPathRefs = useRef<Map<string, SVGPathElement>>(new Map());
  const canvasArrowRefs = useRef<Map<string, SVGGElement>>(new Map());

  useEffect(() => {
    if (mode !== 'canvas' || reducedMotion || graph.edges.length === 0) return;
    let rafId = 0;
    const t0 = performance.now();

    const step = (now: number) => {
      const elapsed = (now - t0) / 1000;
      for (let i = 0; i < graph.edges.length; i++) {
        const edge = graph.edges[i];
        const pathEl = canvasPathRefs.current.get(edge.id);
        const arrowEl = canvasArrowRefs.current.get(edge.id);
        if (!pathEl || !arrowEl) continue;

        if (!reachable.edgeIds.has(edge.id)) {
          arrowEl.setAttribute('opacity', '0');
          continue;
        }
        let len = 0;
        try {
          len = pathEl.getTotalLength();
        } catch {
          continue;
        }
        if (len <= 0) continue;
        const u = ((elapsed * 0.36 + i * 0.21) % 1 + 1) % 1;
        const p1 = pathEl.getPointAtLength(u * len);
        const p2 = pathEl.getPointAtLength(Math.min(len, u * len + 4));
        const deg = (Math.atan2(p2.y - p1.y, p2.x - p1.x) * 180) / Math.PI;
        arrowEl.setAttribute('transform', `translate(${p1.x.toFixed(1)}, ${p1.y.toFixed(1)}) rotate(${deg.toFixed(1)})`);
        arrowEl.setAttribute('opacity', Math.max(0.22, Math.sin(u * Math.PI)).toFixed(2));
      }
      rafId = requestAnimationFrame(step);
    };

    rafId = requestAnimationFrame(step);
    return () => cancelAnimationFrame(rafId);
  }, [mode, reducedMotion, graph.edges, reachable.edgeIds]);

  const orderedNodes = useMemo(
    () => getOrderedNodes(graph.nodes, graph.edges),
    [graph.nodes, graph.edges]
  );

  const connectingFromNode = connectingFromId ? nodeMap.get(connectingFromId) : undefined;
  const triggerLabel =
    TRIGGER_STAGE_OPTIONS.find((t) => t.value === graph.triggerStage)?.label ||
    graph.triggerStage.replace(/_/g, ' ');

  return (
    <div className="flex flex-col gap-3.5">
      {/* Top Toolbar — Liquid Glass, responsive */}
      <div className="glass-strong rounded-[20px] p-3 sm:p-3.5 flex flex-col gap-3">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-2.5">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0 sm:flex-1">
            {onClose && (
              <button
                type="button"
                onClick={onClose}
                className="w-8 h-8 rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer shrink-0 self-start sm:self-auto"
                aria-label="Close builder"
              >
                <X className="w-4 h-4" />
              </button>
            )}
            <input
              value={graph.campaignName}
              onChange={(e) =>
                commitGraph({ ...graph, campaignName: e.target.value, updatedAt: new Date().toISOString() })
              }
              aria-label="Campaign workflow name"
              className="glass-input !py-2 !px-3 !text-[14px] !font-semibold w-full sm:!w-auto sm:min-w-[200px] sm:max-w-[300px] sm:flex-1"
            />
            <select
              value={graph.triggerStage}
              onChange={(e) =>
                commitGraph({ ...graph, triggerStage: e.target.value, updatedAt: new Date().toISOString() })
              }
              aria-label="Trigger stage"
              className="glass-input !py-2 !px-2.5 !text-[12.5px] w-full sm:!w-auto"
            >
              {TRIGGER_STAGE_OPTIONS.map((opt) => (
                <option key={opt.value} value={opt.value}>
                  Trigger: {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="flex items-center justify-between sm:justify-end gap-1.5 flex-wrap">
            {/* Autosave status pill */}
            <span className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-muted)]">
              {autosaveStatus === 'saving' ? (
                <Clock className="w-3 h-3 animate-pulse" />
              ) : (
                <Check className="w-3 h-3 text-[var(--status-ok)]" />
              )}
              <span className="hidden sm:inline">{autosaveLabel}</span>
            </span>

            <button
              type="button"
              onClick={undo}
              disabled={!canUndo}
              className="w-8 h-8 rounded-full glass-btn flex items-center justify-center disabled:opacity-35 cursor-pointer"
              title="Undo (Cmd/Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={redo}
              disabled={!canRedo}
              className="w-8 h-8 rounded-full glass-btn flex items-center justify-center disabled:opacity-35 cursor-pointer"
              title="Redo (Cmd/Ctrl+Shift+Z)"
              aria-label="Redo"
            >
              <Redo2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handleAutoLayout}
              className="glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-[12px] font-medium cursor-pointer"
              title="Auto-arrange nodes"
            >
              <LayoutGrid className="w-3.5 h-3.5" />
              <span className="hidden md:inline">Auto-layout</span>
            </button>
            <button
              type="button"
              disabled={savingCloud}
              onClick={() => void handleExplicitSave()}
              className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-4 text-[12.5px] font-medium cursor-pointer disabled:opacity-45"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingCloud ? 'Saving…' : 'Save'}</span>
            </button>
          </div>
        </div>

        {/* Second row: mode switcher + blueprints + mobile palette button */}
        <div className="flex flex-wrap items-center justify-between gap-2.5 pt-1 border-t border-[var(--divider)]">
          <div className="flex flex-wrap items-center gap-2">
            <SegmentedControl<BuilderMode>
              size="sm"
              value={mode}
              onChange={(m) => {
                setMode(m);
                setConnectingFromId(null);
              }}
              options={[
                { value: 'canvas', label: 'Canvas', badge: graph.nodes.length },
                { value: 'simulate', label: 'Animate & Preview' },
                { value: 'list', label: 'List Order' },
              ]}
            />
            <button
              type="button"
              onClick={() => setMobilePaletteOpen(true)}
              className="lg:hidden glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3 text-[12px] font-medium cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Presets</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5 overflow-x-auto max-w-full">
            <span className="text-[11.5px] font-medium text-[var(--text-muted)] whitespace-nowrap hidden sm:inline">
              Blueprints:
            </span>
            {PRESET_WORKFLOW_TEMPLATES.map((tpl) => (
              <button
                key={tpl.id}
                type="button"
                onClick={() => handleLoadTemplate(tpl.id)}
                className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] whitespace-nowrap transition-colors cursor-pointer"
              >
                {tpl.name}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Main workspace grid: Preset Library (desktop) + Active Stage + Inspector */}
      {mode === 'simulate' ? (
        <div className="space-y-3">
          <CampaignFlowVisualizer
            nodes={graph.nodes}
            edges={graph.edges}
            triggerStage={graph.triggerStage}
            selectedNodeId={selectedNodeId}
            onSelectNode={setSelectedNodeId}
          />
          <div className="flex justify-end">
            <button
              type="button"
              onClick={() => setMode('canvas')}
              className="glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3.5 text-[12px] font-medium cursor-pointer"
            >
              <Layers className="w-3.5 h-3.5" />
              <span>Back to drag-and-drop canvas</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-[248px_minmax(0,1fr)_258px] xl:grid-cols-[268px_minmax(0,1fr)_274px] gap-3.5 items-start">
          {/* Left: Preset Block Library (Desktop sticky) */}
          <div className="hidden lg:block glass-surface rounded-[20px] p-3.5 h-[610px] sticky top-4">
            <CampaignPresetLibrary
              presets={presets}
              onPresetsChange={setPresets}
              onAddPreset={(p) => handleAddPreset(p)}
              agencyName={agencyName}
              isCloud={isCloud}
              compact
              onToast={onToast}
            />
          </div>

          {/* Center: Interactive Canvas OR Mobile-Friendly Reorderable List */}
          {mode === 'list' ? (
            <div className="glass-surface rounded-[20px] p-4 space-y-3 min-h-[420px]">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14px] font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
                    <List className="w-4 h-4 text-[var(--text-secondary)]" />
                    <span>Ordered Steps (Touch &amp; Mobile Friendly)</span>
                  </h3>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Drag cards or use arrows to reorder sequence steps effortlessly.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setMode('simulate')}
                  className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full h-8 px-3.5 text-[12px] font-medium cursor-pointer shrink-0"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>Preview</span>
                </button>
              </div>

              <div className="inline-flex items-center gap-2 rounded-full bg-[var(--bg-fill)] border border-[var(--divider)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-secondary)]">
                <Zap className="w-3.5 h-3.5 text-[var(--text-primary)]" />
                <span>Starts when lead enters</span>
                <strong className="text-[var(--text-primary)]">{triggerLabel}</strong>
              </div>

              <div className="space-y-2">
                {orderedNodes.map((node, idx) => {
                  const accent = categoryAccent(node.category, isDark);
                  const tint = categoryTint(node.category, isDark);
                  const active = selectedNodeId === node.id;
                  return (
                    <div
                      key={node.id}
                      draggable
                      onDragStart={() => setListDragIdx(idx)}
                      onDragOver={(e) => e.preventDefault()}
                      onDrop={() => {
                        if (listDragIdx !== null && listDragIdx !== idx) {
                          commitGraph(reorderLinearNodes(graph, listDragIdx, idx));
                        }
                        setListDragIdx(null);
                      }}
                      onClick={() => setSelectedNodeId(node.id)}
                      className={`rounded-[16px] p-3 border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[var(--bg-elevated)] border-[var(--accent)] shadow-sm'
                          : 'bg-[var(--bg-fill)] border-[var(--divider)] hover:bg-[var(--bg-fill-hover)]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2.5">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <span className="text-[11px] font-semibold text-[var(--text-muted)] tabular-nums mt-2 w-4">
                            {idx + 1}
                          </span>
                          <div
                            className="w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0"
                            style={{ background: tint, color: accent }}
                          >
                            <CategoryIcon category={node.category} className="w-4 h-4" />
                          </div>
                          <div className="min-w-0">
                            <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                              {node.title}
                            </p>
                            <p className="text-[11.5px] text-[var(--text-muted)]">
                              {CATEGORY_MAP[node.category]?.shortLabel} · {node.timingLabel}
                            </p>
                            {node.copy && (
                              <p className="text-[12px] text-[var(--text-secondary)] mt-1 line-clamp-2">
                                {node.copy}
                              </p>
                            )}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={(e) => {
                              e.stopPropagation();
                              commitGraph(reorderLinearNodes(graph, idx, idx - 1));
                            }}
                            className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                            aria-label="Move up"
                          >
                            <ArrowUp className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === orderedNodes.length - 1}
                            onClick={(e) => {
                              e.stopPropagation();
                              commitGraph(reorderLinearNodes(graph, idx, idx + 1));
                            }}
                            className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] disabled:opacity-30 cursor-pointer"
                            aria-label="Move down"
                          >
                            <ArrowDown className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              commitGraph(removeNodeAndRebridge(graph, node.id));
                              if (selectedNodeId === node.id) setSelectedNodeId(null);
                            }}
                            className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                            aria-label="Delete step"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : (
            <div className="relative glass-strong rounded-[22px] overflow-hidden border border-[var(--glass-border-outer)] h-[520px] lg:h-[610px] flex flex-col">
              {/* Top canvas floating controls */}
              <div className="absolute top-3 left-3.5 right-3.5 z-20 flex items-center justify-between gap-2 pointer-events-none">
                <div className="inline-flex items-center gap-1.5 rounded-full glass-elevated px-3 py-1 text-[11.5px] font-medium text-[var(--text-primary)] pointer-events-auto">
                  {connectingFromId ? (
                    <>
                      <Link2 className="w-3.5 h-3.5 text-[var(--status-ok)]" />
                      <span>Tap any target block to connect</span>
                      <button
                        type="button"
                        onClick={() => {
                          setConnectingFromId(null);
                          setWirePointer(null);
                        }}
                        className="ml-1 text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
                        aria-label="Cancel connection"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </>
                  ) : (
                    <>
                      <Sparkles className="w-3 h-3 opacity-80 shrink-0" />
                      <span className="hidden sm:inline whitespace-nowrap">Drag blocks · drop presets · select to animate</span>
                      <span className="sm:hidden whitespace-nowrap">Drag or tap blocks</span>
                    </>
                  )}
                </div>

                <div className="inline-flex items-center gap-1 rounded-full glass-elevated p-1 pointer-events-auto">
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.max(0.55, Number((z - 0.1).toFixed(2))))}
                    className="w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                    aria-label="Zoom out"
                  >
                    <Minus className="w-3 h-3" />
                  </button>
                  <span className="text-[11px] font-medium text-[var(--text-primary)] tabular-nums w-9 text-center">
                    {Math.round(zoom * 100)}%
                  </span>
                  <button
                    type="button"
                    onClick={() => setZoom((z) => Math.min(1.3, Number((z + 0.1).toFixed(2))))}
                    className="w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                    aria-label="Zoom in"
                  >
                    <Plus className="w-3 h-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setZoom(0.78)}
                    className="w-6 h-6 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                    title="Reset zoom"
                    aria-label="Reset zoom"
                  >
                    <Maximize2 className="w-3 h-3" />
                  </button>
                </div>
              </div>

              {/* Scrollable drop canvas */}
              <div
                ref={canvasScrollRef}
                onDragOver={(e) => {
                  e.preventDefault();
                  e.dataTransfer.dropEffect = 'copy';
                  setDropActive(true);
                }}
                onDragLeave={() => setDropActive(false)}
                onDrop={handleCanvasDrop}
                onPointerMove={handleCanvasPointerMove}
                onPointerUp={handleCanvasPointerUp}
                onClick={() => {
                  if (connectingFromId) {
                    setConnectingFromId(null);
                    setWirePointer(null);
                  }
                }}
                className={`flex-1 overflow-auto relative transition-colors ${
                  dropActive ? 'bg-[var(--accent-soft)]' : ''
                }`}
                style={{
                  backgroundImage: isDark
                    ? 'radial-gradient(rgba(255,255,255,0.12) 1px, transparent 1px)'
                    : 'radial-gradient(rgba(0,0,0,0.09) 1px, transparent 1px)',
                  backgroundSize: '22px 22px',
                }}
              >
                <div
                  ref={canvasInnerRef}
                  style={{
                    width: canvasSize.width * zoom,
                    height: canvasSize.height * zoom,
                    position: 'relative',
                  }}
                >
                  <div
                    style={{
                      width: canvasSize.width,
                      height: canvasSize.height,
                      transform: `scale(${zoom})`,
                      transformOrigin: 'top left',
                      position: 'relative',
                    }}
                  >
                    {/* SVG Edge Layer with JS rAF animated directional arrows */}
                    <svg
                      width={canvasSize.width}
                      height={canvasSize.height}
                      className="absolute inset-0 pointer-events-none"
                    >
                      {graph.edges.map((edge) => {
                        const a = nodeMap.get(edge.from);
                        const b = nodeMap.get(edge.to);
                        if (!a || !b) return null;
                        const x1 = a.x + NODE_WIDTH;
                        const y1 = a.y + NODE_HEIGHT / 2;
                        const x2 = b.x;
                        const y2 = b.y + NODE_HEIGHT / 2;
                        const d = bezier(x1, y1, x2, y2);
                        const color =
                          edge.kind === 'yes'
                            ? isDark
                              ? '#65c991'
                              : '#1f7a4d'
                            : edge.kind === 'no'
                            ? isDark
                              ? '#e5b265'
                              : '#9a5b13'
                            : categoryAccent(a.category, isDark);
                        const active = reachable.edgeIds.has(edge.id);

                        return (
                          <g key={edge.id}>
                            {active && (
                              <path
                                d={d}
                                fill="none"
                                stroke={color}
                                strokeWidth={6}
                                strokeOpacity={isDark ? 0.14 : 0.1}
                                strokeLinecap="round"
                              />
                            )}
                            <path
                              ref={(el) => {
                                if (el) canvasPathRefs.current.set(edge.id, el);
                                else canvasPathRefs.current.delete(edge.id);
                              }}
                              d={d}
                              fill="none"
                              stroke={color}
                              strokeWidth={active ? 2.4 : 1.5}
                              strokeOpacity={active ? 0.8 : 0.28}
                              strokeDasharray={active && !reducedMotion ? '6 7' : undefined}
                              strokeLinecap="round"
                            />
                            {!reducedMotion && (
                              <g
                                ref={(el) => {
                                  if (el) canvasArrowRefs.current.set(edge.id, el);
                                  else canvasArrowRefs.current.delete(edge.id);
                                }}
                                opacity={active ? 0.9 : 0}
                              >
                                <path d="M -6 -4 L 3 0 L -6 4 L -3.5 0 Z" fill={color} />
                              </g>
                            )}
                          </g>
                        );
                      })}

                      {/* Live elastic connector preview while dragging a wire */}
                      {connectingFromNode && wirePointer && (
                        <path
                          d={bezier(
                            connectingFromNode.x + NODE_WIDTH,
                            connectingFromNode.y + NODE_HEIGHT / 2,
                            wirePointer.x,
                            wirePointer.y
                          )}
                          fill="none"
                          stroke={isDark ? '#f5f5f7' : '#1d1d1f'}
                          strokeWidth={2}
                          strokeDasharray="5 5"
                          strokeLinecap="round"
                        />
                      )}
                    </svg>

                    {/* Edge clickable label / disconnect chips */}
                    {graph.edges.map((edge) => {
                      const a = nodeMap.get(edge.from);
                      const b = nodeMap.get(edge.to);
                      if (!a || !b) return null;
                      const mx = (a.x + NODE_WIDTH + b.x) / 2;
                      const my = (a.y + b.y + NODE_HEIGHT) / 2;
                      return (
                        <button
                          key={`chip_${edge.id}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            commitGraph(disconnectEdge(graph, edge.id));
                            onToast?.('Removed connection', 'info');
                          }}
                          style={{ left: mx, top: my, transform: 'translate(-50%, -50%)' }}
                          className="group/edge absolute z-[5] inline-flex items-center gap-1 rounded-full glass-elevated px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] hover:text-[var(--status-danger)] cursor-pointer transition-colors"
                          title="Click to disconnect"
                        >
                          <span>{edge.label || '•'}</span>
                          <Unlink className="w-2.5 h-2.5 hidden group-hover/edge:inline" />
                        </button>
                      );
                    })}

                    {/* Draggable Liquid Glass Nodes */}
                    {graph.nodes.map((node) => {
                      const accent = categoryAccent(node.category, isDark);
                      const tint = categoryTint(node.category, isDark);
                      const isSelected = selectedNodeId === node.id;
                      const isConnectSource = connectingFromId === node.id;
                      const isConnectTarget = Boolean(connectingFromId && connectingFromId !== node.id);

                      return (
                        <div
                          key={node.id}
                          onPointerDown={(e) => {
                            if (isConnectTarget) {
                              e.stopPropagation();
                              completeConnection(node.id);
                              return;
                            }
                            startNodeDrag(e, node);
                          }}
                          onClick={(e) => e.stopPropagation()}
                          style={{
                            position: 'absolute',
                            left: node.x,
                            top: node.y,
                            width: NODE_WIDTH,
                            height: NODE_HEIGHT,
                            touchAction: 'none',
                            borderColor: isSelected || isConnectSource ? accent : undefined,
                          }}
                          className={`group rounded-[18px] glass-elevated border select-none flex flex-col justify-between p-3 transition-shadow cursor-grab active:cursor-grabbing z-10 ${
                            isSelected ? 'ring-2 ring-offset-0 shadow-[var(--shadow-lg)]' : ''
                          } ${isConnectTarget ? 'ring-2 ring-[var(--status-ok)]' : ''}`}
                        >
                          {/* Input Port (left) */}
                          <button
                            type="button"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              if (connectingFromId && connectingFromId !== node.id) {
                                completeConnection(node.id);
                              }
                            }}
                            onClick={(e) => e.stopPropagation()}
                            title="Input port"
                            aria-label={`Input port for ${node.title}`}
                            className={`absolute -left-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-transform cursor-crosshair ${
                              isConnectTarget
                                ? 'bg-[var(--status-ok)] border-[var(--bg-elevated)] scale-115'
                                : 'bg-[var(--bg-elevated)] border-[var(--divider)] hover:scale-110'
                            }`}
                          >
                            <span className="w-1.5 h-1.5 rounded-full bg-[var(--text-muted)]" />
                          </button>

                          {/* Output Port (right) */}
                          <button
                            type="button"
                            onPointerDown={(e) => {
                              e.stopPropagation();
                              setConnectingFromId(node.id);
                              setWirePointer({ x: node.x + NODE_WIDTH + 40, y: node.y + NODE_HEIGHT / 2 });
                            }}
                            onClick={(e) => e.stopPropagation()}
                            title="Drag or tap to connect to next block"
                            aria-label={`Connect from ${node.title}`}
                            className={`absolute -right-2.5 top-1/2 -translate-y-1/2 w-5 h-5 rounded-full border-2 flex items-center justify-center transition-transform cursor-crosshair ${
                              isConnectSource
                                ? 'bg-[var(--accent)] border-[var(--bg-elevated)] scale-120'
                                : 'bg-[var(--bg-elevated)] hover:scale-115'
                            }`}
                            style={{ borderColor: accent }}
                          >
                            <span
                              className="w-2 h-2 rounded-full"
                              style={{ background: isConnectSource ? 'var(--accent-fg)' : accent }}
                            />
                          </button>

                          <div className="flex items-start gap-2.5 min-w-0">
                            <div
                              className="w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0"
                              style={{ background: tint, color: accent }}
                            >
                              <CategoryIcon category={node.category} className="w-[18px] h-[18px]" />
                            </div>
                            <div className="min-w-0 flex-1">
                              <p className="text-[12.5px] font-semibold text-[var(--text-primary)] truncate leading-snug">
                                {node.title}
                              </p>
                              <p className="text-[11px] text-[var(--text-muted)] truncate tabular-nums">
                                {CATEGORY_MAP[node.category]?.shortLabel} · {node.timingLabel}
                              </p>
                            </div>
                          </div>

                          <p className="text-[11px] text-[var(--text-secondary)] truncate pl-0.5">
                            {node.copy || node.title}
                          </p>
                        </div>
                      );
                    })}

                    {/* Empty canvas prompt */}
                    {graph.nodes.length === 0 && (
                      <div className="absolute inset-0 flex flex-col items-center justify-center text-center p-8 pointer-events-none">
                        <p className="text-[15px] font-semibold text-[var(--text-primary)]">
                          Drop preset blocks here
                        </p>
                        <p className="text-[13px] text-[var(--text-muted)] mt-1 max-w-sm">
                          Drag SMS, email, call, voicemail, wait, or condition blocks onto the canvas or pick a blueprint above.
                        </p>
                      </div>
                    )}
                  </div>
                </div>
              </div>

              {/* Quick bottom action bar inside canvas */}
              <div className="px-3.5 py-2 border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)] flex items-center justify-between gap-2 text-[11.5px] text-[var(--text-muted)]">
                <span className="tabular-nums">
                  {graph.nodes.length} block{graph.nodes.length === 1 ? '' : 's'} · {graph.edges.length} link
                  {graph.edges.length === 1 ? '' : 's'}
                </span>
                <button
                  type="button"
                  onClick={() => setMode('simulate')}
                  className="inline-flex items-center gap-1 text-[var(--text-primary)] font-medium hover:underline cursor-pointer"
                >
                  <Play className="w-3 h-3" />
                  <span>Step sample customer through flow</span>
                </button>
              </div>
            </div>
          )}

          {/* Right: Live Block Inspector */}
          <div className="glass-surface rounded-[20px] p-4 space-y-4 lg:h-[610px] lg:overflow-y-auto">
            {selectedNode ? (
              <>
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <div
                      className="w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0"
                      style={{
                        background: categoryTint(selectedNode.category, isDark),
                        color: categoryAccent(selectedNode.category, isDark),
                      }}
                    >
                      <CategoryIcon category={selectedNode.category} className="w-[18px] h-[18px]" />
                    </div>
                    <div className="min-w-0">
                      <p className="text-[13.5px] font-semibold text-[var(--text-primary)] truncate">
                        Edit block
                      </p>
                      <p className="text-[11.5px] text-[var(--text-muted)]">
                        {CATEGORY_MAP[selectedNode.category]?.label}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={duplicateSelectedNode}
                      className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] cursor-pointer"
                      title="Duplicate block"
                      aria-label="Duplicate block"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        commitGraph(removeNodeAndRebridge(graph, selectedNode.id));
                        setSelectedNodeId(null);
                      }}
                      className="w-7 h-7 rounded-full hover:bg-[var(--status-danger-bg)] flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                      title="Delete block"
                      aria-label="Delete block"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                      Block title
                    </label>
                    <input
                      value={selectedNode.title}
                      onChange={(e) => updateSelectedNode({ title: e.target.value })}
                      className="glass-input !py-2 !text-[13px]"
                    />
                  </div>

                  <div>
                    <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                      Channel / category
                    </label>
                    <select
                      value={selectedNode.category}
                      onChange={(e) => {
                        const cat = e.target.value as PresetCategory;
                        updateSelectedNode({ category: cat, channel: cat });
                      }}
                      className="glass-input !py-2 !text-[13px]"
                    >
                      {PRESET_CATEGORIES.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                        Delay
                      </label>
                      <input
                        type="number"
                        min={0}
                        max={365}
                        value={selectedNode.delayValue}
                        onChange={(e) =>
                          updateSelectedNode({ delayValue: Math.max(0, Number(e.target.value) || 0) })
                        }
                        className="glass-input !py-2 !text-[13px] tabular-nums"
                      />
                    </div>
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                        Unit
                      </label>
                      <select
                        value={selectedNode.delayUnit}
                        onChange={(e) =>
                          updateSelectedNode({ delayUnit: e.target.value as DelayUnit })
                        }
                        className="glass-input !py-2 !text-[13px]"
                      >
                        <option value="minutes">Minutes</option>
                        <option value="hours">Hours</option>
                        <option value="days">Days</option>
                      </select>
                    </div>
                  </div>

                  {selectedNode.channel === 'email' && (
                    <div>
                      <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                        Email subject
                      </label>
                      <input
                        value={selectedNode.subject || ''}
                        onChange={(e) => updateSelectedNode({ subject: e.target.value })}
                        placeholder="Quick recap: {{carrier_name}}"
                        className="glass-input !py-2 !text-[13px]"
                      />
                    </div>
                  )}

                  <div>
                    <label className="block text-[11.5px] font-medium text-[var(--text-secondary)] mb-1">
                      Message copy / instructions
                    </label>
                    <textarea
                      rows={4}
                      value={selectedNode.copy}
                      onChange={(e) => updateSelectedNode({ copy: e.target.value })}
                      className="glass-input !py-2 !text-[12.5px] resize-none"
                    />
                    <div className="flex flex-wrap gap-1 mt-1.5">
                      {MERGE_TOKENS.slice(0, 5).map((tok) => (
                        <button
                          key={tok}
                          type="button"
                          onClick={() =>
                            updateSelectedNode({
                              copy: selectedNode.copy
                                ? `${selectedNode.copy}${selectedNode.copy.endsWith(' ') ? '' : ' '}${tok}`
                                : tok,
                            })
                          }
                          className="rounded-full bg-[var(--bg-fill)] hover:bg-[var(--bg-fill-hover)] px-2 py-0.5 text-[10.5px] font-medium text-[var(--text-secondary)] cursor-pointer"
                        >
                          +{tok.replace(/[{}]/g, '')}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* Connections manager (super touch-friendly!) */}
                  <div className="pt-2 border-t border-[var(--divider)] space-y-2">
                    <div className="flex items-center justify-between">
                      <span className="text-[11.5px] font-semibold text-[var(--text-secondary)] flex items-center gap-1">
                        <GitBranch className="w-3 h-3" />
                        Connections
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          setConnectingFromId(selectedNode.id);
                          setMode('canvas');
                          onToast?.('Now tap another block on the canvas to link.', 'info');
                        }}
                        className="text-[11.5px] font-medium text-[var(--text-primary)] hover:underline cursor-pointer"
                      >
                        + Connect
                      </button>
                    </div>

                    {graph.edges.filter((e) => e.from === selectedNode.id).length === 0 ? (
                      <p className="text-[11.5px] text-[var(--text-muted)]">
                        End of branch. Tap &ldquo;+ Connect&rdquo; or drag the right dot to link another block.
                      </p>
                    ) : (
                      <div className="space-y-1.5">
                        {graph.edges
                          .filter((e) => e.from === selectedNode.id)
                          .map((edge) => {
                            const target = nodeMap.get(edge.to);
                            return (
                              <div
                                key={edge.id}
                                className="rounded-[11px] bg-[var(--bg-fill)] px-2.5 py-1.5 flex items-center justify-between gap-2 text-[11.5px]"
                              >
                                <span className="truncate text-[var(--text-primary)]">
                                  → {target?.title || 'Block'}
                                </span>
                                <div className="flex items-center gap-1 shrink-0">
                                  {selectedNode.category === 'condition' && (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        const nextKind: BuilderEdge['kind'] =
                                          edge.kind === 'yes' ? 'no' : 'yes';
                                        const nextLabel = nextKind === 'yes' ? 'Yes' : 'No';
                                        commitGraph({
                                          ...graph,
                                          edges: graph.edges.map((x) =>
                                            x.id === edge.id
                                              ? { ...x, kind: nextKind, label: nextLabel }
                                              : x
                                          ),
                                        });
                                      }}
                                      className={`rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase cursor-pointer ${
                                        edge.kind === 'yes' ? 'pill-ok' : 'pill-depends'
                                      }`}
                                    >
                                      {edge.label || edge.kind}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => commitGraph(disconnectEdge(graph, edge.id))}
                                    className="text-[var(--text-muted)] hover:text-[var(--status-danger)] cursor-pointer"
                                    aria-label="Remove link"
                                  >
                                    <X className="w-3 h-3" />
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                      </div>
                    )}
                  </div>

                  {/* Save edited block as custom preset (personal or agency-shared!) */}
                  <button
                    type="button"
                    onClick={() =>
                      setPresetModalNode({
                        name: selectedNode.title,
                        category: selectedNode.category,
                        channel: selectedNode.channel,
                        subject: selectedNode.subject,
                        copy: selectedNode.copy,
                        delayValue: selectedNode.delayValue,
                        delayUnit: selectedNode.delayUnit,
                        timingLabel: selectedNode.timingLabel,
                      })
                    }
                    className="w-full glass-btn inline-flex items-center justify-center gap-1.5 rounded-full h-9 text-[12.5px] font-medium cursor-pointer"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Save block as preset</span>
                  </button>
                </div>
              </>
            ) : (
              <div className="h-full flex flex-col items-center justify-center text-center py-10 space-y-2">
                <p className="text-[13.5px] font-semibold text-[var(--text-primary)]">
                  Select a block
                </p>
                <p className="text-[12px] text-[var(--text-muted)] max-w-[200px] leading-relaxed">
                  Tap any block on the canvas to trace animated arrows, edit copy &amp; timing, or save it as a reusable preset.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Mobile Presets Bottom Sheet */}
      <Sheet
        open={mobilePaletteOpen}
        onClose={() => setMobilePaletteOpen(false)}
        title="Add preset block"
        subtitle="Tap + to add directly onto your workflow."
        maxWidth="max-w-[520px]"
      >
        <div className="h-[62vh] flex flex-col">
          <CampaignPresetLibrary
            presets={presets}
            onPresetsChange={setPresets}
            onAddPreset={(p) => handleAddPreset(p)}
            agencyName={agencyName}
            isCloud={isCloud}
            onToast={onToast}
          />
        </div>
      </Sheet>

      {/* Save selected block as personal/agency-shared preset */}
      <PresetEditorSheet
        open={Boolean(presetModalNode)}
        onClose={() => setPresetModalNode(null)}
        initialPreset={presetModalNode}
        agencyName={agencyName}
        isCloud={isCloud}
        onSaved={(saved) => setPresets((prev) => [saved, ...prev.filter((p) => p.id !== saved.id)])}
        onToast={onToast}
      />
    </div>
  );
}
