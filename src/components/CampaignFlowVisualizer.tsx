import { useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  GitBranch,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
  Sparkles,
  User,
  Zap,
} from 'lucide-react';
import {
  CATEGORY_MAP,
  renderCopyWithCustomer,
  SAMPLE_CUSTOMERS,
  TRIGGER_STAGE_OPTIONS,
  type BuilderEdge,
  type BuilderNode,
  type SampleCustomer,
} from '../data/campaignPresets';
import {
  categoryAccent,
  categoryTint,
  getReachableSubgraph,
  getSimulationPath,
  NODE_HEIGHT,
  NODE_WIDTH,
  useIsDarkMode,
  usePrefersReducedMotion,
} from '../utils/campaignBuilderState';
import { CategoryIcon } from './CampaignPresetLibrary';

function buildBezierPath(x1: number, y1: number, x2: number, y2: number): string {
  const dx = Math.max(48, Math.abs(x2 - x1) * 0.48);
  const c1x = x1 + dx;
  const c2x = x2 - dx;
  return `M ${x1} ${y1} C ${c1x} ${y1}, ${c2x} ${y2}, ${x2} ${y2}`;
}

export function CampaignFlowVisualizer({
  nodes,
  edges,
  triggerStage,
  selectedNodeId,
  onSelectNode,
  compact = false,
}: {
  nodes: BuilderNode[];
  edges: BuilderEdge[];
  triggerStage: string;
  selectedNodeId: string | null;
  onSelectNode?: (id: string) => void;
  compact?: boolean;
}) {
  const isDark = useIsDarkMode();
  const osReducedMotion = usePrefersReducedMotion();
  const [motionOverride, setMotionOverride] = useState<'auto' | 'reduced'>('auto');
  const reducedMotion = osReducedMotion || motionOverride === 'reduced';

  const [customerId, setCustomerId] = useState<string>(SAMPLE_CUSTOMERS[0].id);
  const customer: SampleCustomer = useMemo(
    () => SAMPLE_CUSTOMERS.find((c) => c.id === customerId) || SAMPLE_CUSTOMERS[0],
    [customerId]
  );

  // Branch decisions for any condition node
  const conditionNodes = useMemo(
    () => nodes.filter((n) => n.category === 'condition'),
    [nodes]
  );
  const [branchDecisions, setBranchDecisions] = useState<Record<string, 'yes' | 'no'>>({});

  const simSteps = useMemo(
    () => getSimulationPath(nodes, edges, branchDecisions),
    [nodes, edges, branchDecisions]
  );

  const [simPlaying, setSimPlaying] = useState(false);
  const [simStepIdx, setSimStepIdx] = useState(0);
  const [simSpeed, setSimSpeed] = useState<0.5 | 1 | 2>(1);
  const [edgeProgress, setEdgeProgress] = useState(0); // 0..1 animation along incoming edge during playback

  const safeSimIdx = Math.min(simStepIdx, Math.max(0, simSteps.length - 1));
  const activeSimStep = simSteps[safeSimIdx] || null;
  const focusedNodeId = selectedNodeId || activeSimStep?.node.id || null;

  const reachable = useMemo(
    () => getReachableSubgraph(nodes, edges, focusedNodeId),
    [nodes, edges, focusedNodeId]
  );

  // Trigger anchor node positioning (always cleanly to the left of leftmost node)
  const triggerPos = useMemo(() => {
    if (nodes.length === 0) return { x: -120, y: 160 };
    const leftmost = nodes.reduce((min, n) => (n.x < min.x ? n : min), nodes[0]);
    return {
      x: leftmost.x - 172,
      y: leftmost.y + NODE_HEIGHT / 2 - 28,
    };
  }, [nodes]);

  const entryNode = useMemo(() => {
    if (nodes.length === 0) return null;
    const hasIncoming = new Set(edges.map((e) => e.to));
    return (
      nodes
        .filter((n) => !hasIncoming.has(n.id))
        .sort((a, b) => a.x - b.x || a.y - b.y)[0] || nodes[0]
    );
  }, [nodes, edges]);

  // Compute SVG viewBox bounding all nodes + trigger
  const bounds = useMemo(() => {
    const minX = Math.min(triggerPos.x - 24, ...nodes.map((n) => n.x - 24));
    const minY = Math.min(triggerPos.y - 40, ...nodes.map((n) => n.y - 48));
    const maxX = Math.max(triggerPos.x + 200, ...nodes.map((n) => n.x + NODE_WIDTH + 48));
    const maxY = Math.max(triggerPos.y + 100, ...nodes.map((n) => n.y + NODE_HEIGHT + 48));
    return {
      minX,
      minY,
      width: Math.max(680, maxX - minX),
      height: Math.max(260, maxY - minY),
    };
  }, [nodes, triggerPos]);

  // Build path lookup
  const nodeMap = useMemo(() => new Map(nodes.map((n) => [n.id, n])), [nodes]);
  const renderedEdges = useMemo(() => {
    const list: Array<{
      id: string;
      from: string;
      to: string;
      d: string;
      kind: BuilderEdge['kind'];
      label?: string;
      color: string;
      midX: number;
      midY: number;
      isHighlighted: boolean;
      isSimEdge: boolean;
    }> = [];

    if (entryNode) {
      const x1 = triggerPos.x + 128;
      const y1 = triggerPos.y + 28;
      const x2 = entryNode.x;
      const y2 = entryNode.y + NODE_HEIGHT / 2;
      list.push({
        id: '__trigger__',
        from: '__trigger__',
        to: entryNode.id,
        d: buildBezierPath(x1, y1, x2, y2),
        kind: 'default',
        label: undefined,
        color: isDark ? '#f5f5f7' : '#1d1d1f',
        midX: (x1 + x2) / 2,
        midY: (y1 + y2) / 2,
        isHighlighted: true,
        isSimEdge: safeSimIdx === 0 && simPlaying,
      });
    }

    for (const e of edges) {
      const a = nodeMap.get(e.from);
      const b = nodeMap.get(e.to);
      if (!a || !b) continue;
      const x1 = a.x + NODE_WIDTH;
      const y1 = a.y + NODE_HEIGHT / 2;
      const x2 = b.x;
      const y2 = b.y + NODE_HEIGHT / 2;
      const color =
        e.kind === 'yes'
          ? isDark
            ? '#65c991'
            : '#1f7a4d'
          : e.kind === 'no'
          ? isDark
            ? '#e5b265'
            : '#9a5b13'
          : categoryAccent(a.category, isDark);

      const isSimEdge = simSteps.some((s) => s.incomingEdge?.id === e.id && s.index <= safeSimIdx);
      const isHighlighted = reachable.edgeIds.has(e.id) || isSimEdge;

      list.push({
        id: e.id,
        from: e.from,
        to: e.to,
        d: buildBezierPath(x1, y1, x2, y2),
        kind: e.kind,
        label: e.label,
        color,
        midX: (x1 + x2) / 2,
        midY: (y1 + y2) / 2 - (e.kind === 'yes' ? 12 : e.kind === 'no' ? -16 : 10),
        isHighlighted,
        isSimEdge,
      });
    }

    return list;
  }, [edges, entryNode, triggerPos, nodeMap, isDark, reachable.edgeIds, simSteps, safeSimIdx, simPlaying]);

  // Ref map for real SVG path sampling via requestAnimationFrame
  const pathRefs = useRef<Map<string, SVGPathElement>>(new Map());
  const pulseRefs = useRef<Map<string, SVGGElement>>(new Map());
  const arrowRefs = useRef<Map<string, SVGGElement>>(new Map());
  const customerDotRef = useRef<SVGGElement | null>(null);
  const simProgressRef = useRef(0);

  // Continuous JS requestAnimationFrame animation loop for flowing directional arrows + pulses
  useEffect(() => {
    if (reducedMotion || renderedEdges.length === 0) return;

    let rafId = 0;
    const startTime = performance.now();

    const animate = (now: number) => {
      const elapsed = (now - startTime) / 1000;
      const baseSpeed = simPlaying ? 0.55 * simSpeed : 0.34;

      for (let i = 0; i < renderedEdges.length; i++) {
        const edge = renderedEdges[i];
        const pathEl = pathRefs.current.get(edge.id);
        if (!pathEl) continue;

        let len = 0;
        try {
          len = pathEl.getTotalLength();
        } catch {
          continue;
        }
        if (len <= 0) continue;

        // Traveling arrow chevron along highlighted edges
        const arrowEl = arrowRefs.current.get(edge.id);
        if (arrowEl) {
          if (edge.isHighlighted) {
            const t = ((elapsed * baseSpeed + i * 0.17) % 1 + 1) % 1;
            const pt = pathEl.getPointAtLength(t * len);
            const pt2 = pathEl.getPointAtLength(Math.min(len, t * len + 4));
            const angle = (Math.atan2(pt2.y - pt.y, pt2.x - pt.x) * 180) / Math.PI;
            arrowEl.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)}) rotate(${angle.toFixed(1)})`);
            const fade = Math.sin(t * Math.PI);
            arrowEl.setAttribute('opacity', Math.max(0.18, fade).toFixed(2));
          } else {
            arrowEl.setAttribute('opacity', '0');
          }
        }

        // Secondary glowing pulse dot following behind the chevron
        const pulseEl = pulseRefs.current.get(edge.id);
        if (pulseEl) {
          if (edge.isHighlighted) {
            const t = ((elapsed * baseSpeed + i * 0.17 + 0.5) % 1 + 1) % 1;
            const pt = pathEl.getPointAtLength(t * len);
            pulseEl.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
            const fade = Math.sin(t * Math.PI);
            pulseEl.setAttribute('opacity', (fade * 0.92).toFixed(2));
          } else {
            pulseEl.setAttribute('opacity', '0');
          }
        }
      }

      // Live customer dot gliding along active simulation edge
      const dotEl = customerDotRef.current;
      if (dotEl && activeSimStep) {
        const activeEdgeId = activeSimStep.incomingEdge?.id || (safeSimIdx === 0 ? '__trigger__' : '');
        const activePath = activeEdgeId ? pathRefs.current.get(activeEdgeId) : undefined;
        if (simPlaying && activePath) {
          try {
            const len = activePath.getTotalLength();
            const pt = activePath.getPointAtLength(Math.min(1, Math.max(0, simProgressRef.current)) * len);
            dotEl.setAttribute('transform', `translate(${pt.x.toFixed(1)}, ${pt.y.toFixed(1)})`);
            dotEl.setAttribute('opacity', '1');
          } catch {
            // ignore
          }
        } else {
          const cx = activeSimStep.node.x + 28;
          const cy = activeSimStep.node.y;
          dotEl.setAttribute('transform', `translate(${cx}, ${cy})`);
          dotEl.setAttribute('opacity', '1');
        }
      }

      rafId = requestAnimationFrame(animate);
    };

    rafId = requestAnimationFrame(animate);
    return () => cancelAnimationFrame(rafId);
  }, [reducedMotion, renderedEdges, simPlaying, simSpeed, activeSimStep, safeSimIdx]);

  // Simulation playback timer advancing sample customer smoothly step-by-step
  useEffect(() => {
    if (!simPlaying || simSteps.length === 0) {
      simProgressRef.current = 1;
      return;
    }

    const stepDurationMs = 2400 / simSpeed;
    const travelRatio = reducedMotion ? 0 : 0.48;
    const start = performance.now();
    let rafId = 0;

    const tick = (now: number) => {
      const elapsed = now - start;
      const normalized = Math.min(1, elapsed / stepDurationMs);
      const travelT = travelRatio > 0 ? Math.min(1, normalized / travelRatio) : 1;
      simProgressRef.current = travelT;
      setEdgeProgress(travelT);

      if (normalized >= 1) {
        if (safeSimIdx < simSteps.length - 1) {
          setSimStepIdx((prev) => Math.min(simSteps.length - 1, prev + 1));
          simProgressRef.current = 0;
        } else {
          setSimPlaying(false);
          simProgressRef.current = 1;
        }
        return;
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [simPlaying, safeSimIdx, simSpeed, simSteps.length, reducedMotion]);

  const triggerLabel =
    TRIGGER_STAGE_OPTIONS.find((t) => t.value === triggerStage)?.label ||
    triggerStage.replace(/_/g, ' ');

  const handlePlayToggle = () => {
    if (simPlaying) {
      setSimPlaying(false);
      return;
    }
    if (safeSimIdx >= simSteps.length - 1) {
      setSimStepIdx(0);
    }
    setSimPlaying(true);
  };

  if (nodes.length === 0) {
    return (
      <div className="rounded-[20px] border border-dashed border-[var(--divider)] p-8 text-center">
        <p className="text-[14px] font-medium text-[var(--text-primary)]">No blocks to visualize yet</p>
        <p className="text-[12.5px] text-[var(--text-muted)] mt-1">
          Drop a preset block or load a template to watch animated arrows flow between icons.
        </p>
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-3">
      {/* Control bar */}
      <div className="glass-surface rounded-[18px] p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-fill)] px-3 py-1.5 text-[12px] font-medium text-[var(--text-primary)]">
            <User className="w-3.5 h-3.5 text-[var(--text-secondary)]" />
            <select
              value={customerId}
              onChange={(e) => {
                setCustomerId(e.target.value);
                setSimStepIdx(0);
                setSimPlaying(false);
              }}
              aria-label="Choose sample customer"
              className="bg-transparent outline-none text-[12px] font-medium text-[var(--text-primary)] cursor-pointer pr-1"
            >
              {SAMPLE_CUSTOMERS.map((c) => (
                <option key={c.id} value={c.id} className="bg-[var(--bg-elevated)] text-[var(--text-primary)]">
                  {c.firstName} {c.lastName} · {c.product}
                </option>
              ))}
            </select>
          </div>

          <div className="inline-flex items-center gap-1 bg-[var(--bg-fill)] rounded-full p-1">
            <button
              type="button"
              onClick={() => {
                setSimPlaying(false);
                setSimStepIdx((i) => Math.max(0, i - 1));
              }}
              disabled={safeSimIdx === 0}
              className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
              aria-label="Previous step"
            >
              <SkipBack className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={handlePlayToggle}
              className="primary-glass-btn inline-flex items-center gap-1.5 rounded-full h-7 px-3.5 text-[12px] font-medium cursor-pointer"
            >
              {simPlaying ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
              <span>{simPlaying ? 'Pause' : safeSimIdx >= simSteps.length - 1 ? 'Replay' : 'Simulate'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSimPlaying(false);
                setSimStepIdx((i) => Math.min(simSteps.length - 1, i + 1));
              }}
              disabled={safeSimIdx >= simSteps.length - 1}
              className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-primary)] disabled:opacity-35 cursor-pointer"
              aria-label="Next step"
            >
              <SkipForward className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => {
                setSimPlaying(false);
                setSimStepIdx(0);
              }}
              className="w-7 h-7 rounded-full hover:bg-[var(--bg-fill-hover)] flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
              aria-label="Reset simulation"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Speed pills */}
          <div className="inline-flex items-center rounded-full bg-[var(--bg-fill)] p-0.5 text-[11px] font-medium">
            {([0.5, 1, 2] as const).map((sp) => (
              <button
                key={sp}
                type="button"
                onClick={() => setSimSpeed(sp)}
                className={`rounded-full px-2 py-1 tabular-nums cursor-pointer transition-colors ${
                  simSpeed === sp
                    ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                    : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                }`}
              >
                {sp}x
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* Dynamic condition branch switches */}
          {conditionNodes.map((cond) => {
            const current = branchDecisions[cond.id] || 'yes';
            return (
              <div
                key={cond.id}
                className="inline-flex items-center gap-1.5 rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-[11.5px]"
              >
                <GitBranch className="w-3 h-3 text-[var(--status-warn)]" />
                <span className="text-[var(--text-secondary)] max-w-[110px] truncate">{cond.title}</span>
                {(['yes', 'no'] as const).map((choice) => (
                  <button
                    key={choice}
                    type="button"
                    onClick={() => {
                      setBranchDecisions((prev) => ({ ...prev, [cond.id]: choice }));
                      setSimPlaying(false);
                    }}
                    className={`rounded-full px-2 py-0.5 text-[10.5px] font-semibold uppercase cursor-pointer transition-colors ${
                      current === choice
                        ? choice === 'yes'
                          ? 'pill-ok'
                          : 'pill-depends'
                        : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                    }`}
                  >
                    {choice}
                  </button>
                ))}
              </div>
            );
          })}

          <button
            type="button"
            onClick={() => setMotionOverride((m) => (m === 'auto' ? 'reduced' : 'auto'))}
            className={`rounded-full px-2.5 py-1 text-[11.5px] font-medium border cursor-pointer transition-colors ${
              reducedMotion
                ? 'bg-[var(--bg-fill)] border-[var(--divider)] text-[var(--text-muted)]'
                : 'bg-[var(--accent-soft)] border-transparent text-[var(--text-primary)]'
            }`}
            title={
              osReducedMotion
                ? 'System reduced-motion preference is active'
                : 'Toggle animated flow arrows'
            }
          >
            {reducedMotion ? 'Motion: Reduced' : 'Motion: Live'}
          </button>
        </div>
      </div>

      {/* Interactive animated SVG Flow Stage */}
      <div className="relative glass-strong rounded-[22px] overflow-hidden border border-[var(--glass-border-outer)]">
        {/* Subtle architectural dot grid */}
        <div
          aria-hidden="true"
          className="absolute inset-0 pointer-events-none opacity-45"
          style={{
            backgroundImage: isDark
              ? 'radial-gradient(rgba(255,255,255,0.12) 1px, transparent 1px)'
              : 'radial-gradient(rgba(0,0,0,0.09) 1px, transparent 1px)',
            backgroundSize: '22px 22px',
          }}
        />

        {/* Top status badge */}
        <div className="absolute top-3 left-3.5 right-3.5 z-10 flex items-center justify-between gap-2 pointer-events-none">
          <div className="inline-flex items-center gap-1.5 rounded-full glass-elevated px-3 py-1 text-[11.5px] font-medium text-[var(--text-primary)]">
            <Sparkles className="w-3 h-3 opacity-80" />
            <span>
              {simPlaying
                ? `Stepping ${customer.firstName} through workflow…`
                : selectedNodeId
                ? 'Showing live flow through selected block'
                : 'Tap any block to trace animated arrows'}
            </span>
          </div>
          {activeSimStep && (
            <div className="inline-flex items-center gap-1.5 rounded-full glass-elevated px-3 py-1 text-[11.5px] font-medium text-[var(--text-secondary)] tabular-nums">
              <Clock className="w-3 h-3" />
              <span>
                Step {safeSimIdx + 1}/{simSteps.length} · {activeSimStep.elapsedLabel}
              </span>
            </div>
          )}
        </div>

        <div className="overflow-x-auto overflow-y-hidden relative z-[1] pt-12 pb-3 px-2">
          <svg
            viewBox={`${bounds.minX} ${bounds.minY} ${bounds.width} ${bounds.height}`}
            className={`w-full min-w-[680px] ${compact ? 'h-[260px]' : 'h-[360px] sm:h-[410px]'}`}
            role="img"
            aria-label="Animated campaign workflow diagram"
          >
            <defs>
              <filter id="iagent-soft-glow" x="-40%" y="-40%" width="180%" height="180%">
                <feGaussianBlur stdDeviation="3" result="blur" />
                <feMerge>
                  <feMergeNode in="blur" />
                  <feMergeNode in="SourceGraphic" />
                </feMerge>
              </filter>
            </defs>

            {/* Layer 1: Base & highlighted curved connector edges */}
            {renderedEdges.map((edge) => (
              <g key={edge.id}>
                {/* Subtle wide halo behind highlighted active wire */}
                {edge.isHighlighted && (
                  <path
                    d={edge.d}
                    fill="none"
                    stroke={edge.color}
                    strokeWidth={6}
                    strokeOpacity={isDark ? 0.16 : 0.11}
                    strokeLinecap="round"
                  />
                )}
                {/* Primary Bezier path (sampled by JS animation loop) */}
                <path
                  ref={(el) => {
                    if (el) pathRefs.current.set(edge.id, el);
                    else pathRefs.current.delete(edge.id);
                  }}
                  d={edge.d}
                  fill="none"
                  stroke={edge.color}
                  strokeWidth={edge.isHighlighted ? 2.4 : 1.5}
                  strokeOpacity={edge.isHighlighted ? 0.78 : 0.24}
                  strokeDasharray={edge.isHighlighted && !reducedMotion ? '6 8' : undefined}
                  strokeLinecap="round"
                />

                {/* Animated directional arrow chevron (driven by JS rAF) */}
                {!reducedMotion && (
                  <g
                    ref={(el) => {
                      if (el) arrowRefs.current.set(edge.id, el);
                      else arrowRefs.current.delete(edge.id);
                    }}
                    opacity={edge.isHighlighted ? 0.9 : 0}
                  >
                    <path
                      d="M -6 -4.5 L 3 0 L -6 4.5 L -3.5 0 Z"
                      fill={edge.color}
                    />
                  </g>
                )}

                {/* Secondary glowing pulse particle (driven by JS rAF) */}
                {!reducedMotion && (
                  <g
                    ref={(el) => {
                      if (el) pulseRefs.current.set(edge.id, el);
                      else pulseRefs.current.delete(edge.id);
                    }}
                    opacity={0}
                  >
                    <circle
                      r={4.2}
                      fill={edge.color}
                      filter="url(#iagent-soft-glow)"
                    />
                    <circle r={1.8} fill={isDark ? '#000000' : '#ffffff'} />
                  </g>
                )}

                {/* Edge label chip for Yes / No condition branches */}
                {edge.label && (
                  <g transform={`translate(${edge.midX}, ${edge.midY})`}>
                    <rect
                      x={-20}
                      y={-10}
                      width={40}
                      height={20}
                      rx={10}
                      fill={isDark ? '#1c1c1e' : '#ffffff'}
                      stroke={edge.color}
                      strokeOpacity={0.55}
                      strokeWidth={1.2}
                    />
                    <text
                      textAnchor="middle"
                      dominantBaseline="central"
                      fontSize={10}
                      fontWeight={600}
                      fill={edge.color}
                    >
                      {edge.label}
                    </text>
                  </g>
                )}
              </g>
            ))}

            {/* Layer 2: Trigger Anchor Pill */}
            <g transform={`translate(${triggerPos.x}, ${triggerPos.y})`}>
              <rect
                width={128}
                height={56}
                rx={18}
                fill={isDark ? 'rgba(44,44,46,0.92)' : 'rgba(255,255,255,0.94)'}
                stroke={isDark ? 'rgba(255,255,255,0.16)' : 'rgba(0,0,0,0.12)'}
                strokeWidth={1.2}
              />
              <foreignObject x={0} y={0} width={128} height={56}>
                <div className="w-full h-full flex items-center gap-2 px-3">
                  <span className="w-7 h-7 rounded-[10px] bg-[var(--accent)] text-[var(--accent-fg)] flex items-center justify-center shrink-0">
                    <Zap className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[9.5px] font-semibold uppercase tracking-wide text-[var(--text-muted)]">
                      Trigger
                    </div>
                    <div className="text-[11px] font-semibold text-[var(--text-primary)] truncate">
                      {triggerLabel}
                    </div>
                  </div>
                </div>
              </foreignObject>
            </g>

            {/* Layer 3: Interactive Vectorized Workflow Nodes */}
            {nodes.map((node) => {
              const accent = categoryAccent(node.category, isDark);
              const tint = categoryTint(node.category, isDark);
              const isSelected = selectedNodeId === node.id;
              const isSimCurrent = activeSimStep?.node.id === node.id;
              const isInFlow = reachable.nodeIds.has(node.id);
              const isActive = isSelected || isSimCurrent;

              return (
                <g
                  key={node.id}
                  transform={`translate(${node.x}, ${node.y})`}
                  onClick={() => onSelectNode?.(node.id)}
                  style={{ cursor: onSelectNode ? 'pointer' : 'default' }}
                  opacity={isInFlow || isActive ? 1 : 0.45}
                >
                  {/* Crisp focus halo for selected / simulated node */}
                  {isActive && (
                    <rect
                      x={-5}
                      y={-5}
                      width={NODE_WIDTH + 10}
                      height={NODE_HEIGHT + 10}
                      rx={22}
                      fill="none"
                      stroke={accent}
                      strokeWidth={2}
                      strokeOpacity={isSimCurrent ? 0.9 : 0.65}
                    />
                  )}
                  <rect
                    width={NODE_WIDTH}
                    height={NODE_HEIGHT}
                    rx={18}
                    fill={isDark ? 'rgba(28,28,30,0.92)' : 'rgba(255,255,255,0.94)'}
                    stroke={isActive ? accent : isDark ? 'rgba(255,255,255,0.12)' : 'rgba(0,0,0,0.09)'}
                    strokeWidth={isActive ? 1.8 : 1.1}
                  />
                  {/* Left semantic accent bar */}
                  <rect
                    x={0}
                    y={16}
                    width={3.5}
                    height={NODE_HEIGHT - 32}
                    rx={2}
                    fill={accent}
                    opacity={isActive ? 1 : 0.65}
                  />
                  <foreignObject x={0} y={0} width={NODE_WIDTH} height={NODE_HEIGHT}>
                    <div className="w-full h-full px-3.5 py-2.5 flex flex-col justify-between">
                      <div className="flex items-start gap-2.5 min-w-0">
                        <div
                          className="w-9 h-9 rounded-[11px] flex items-center justify-center shrink-0"
                          style={{ background: tint, color: accent }}
                        >
                          <CategoryIcon category={node.category} className="w-[18px] h-[18px]" />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[12px] font-semibold text-[var(--text-primary)] truncate leading-snug">
                            {node.title}
                          </div>
                          <div className="text-[10.5px] font-medium text-[var(--text-muted)] truncate">
                            {CATEGORY_MAP[node.category]?.shortLabel} · {node.timingLabel}
                          </div>
                        </div>
                      </div>
                      <div className="text-[10.5px] text-[var(--text-secondary)] truncate leading-tight pl-0.5">
                        {renderCopyWithCustomer(node.copy || node.title, customer)}
                      </div>
                    </div>
                  </foreignObject>
                </g>
              );
            })}

            {/* Layer 4: Live Simulated Customer Avatar Token gliding along wires */}
            {activeSimStep && (
              <g
                ref={customerDotRef}
                transform={`translate(${activeSimStep.node.x + 28}, ${activeSimStep.node.y})`}
              >
                <circle
                  r={15}
                  fill={isDark ? '#f5f5f7' : '#1d1d1f'}
                  stroke={isDark ? '#000000' : '#ffffff'}
                  strokeWidth={2.5}
                />
                <text
                  textAnchor="middle"
                  dominantBaseline="central"
                  fontSize={10}
                  fontWeight={700}
                  fill={isDark ? '#1d1d1f' : '#ffffff'}
                >
                  {customer.firstName.slice(0, 1)}
                  {customer.lastName.slice(0, 1)}
                </text>
              </g>
            )}
          </svg>
        </div>

        {/* Scrubber timeline */}
        <div className="px-4 py-2.5 border-t border-[var(--divider)] bg-[var(--glass-bg-subtle)] flex items-center gap-3">
          <div className="flex items-center gap-1.5 overflow-x-auto flex-1 py-0.5">
            {simSteps.map((step, idx) => {
              const isCurrent = idx === safeSimIdx;
              const isPast = idx < safeSimIdx;
              const accent = categoryAccent(step.node.category, isDark);
              return (
                <button
                  key={step.node.id}
                  type="button"
                  onClick={() => {
                    setSimPlaying(false);
                    setSimStepIdx(idx);
                    onSelectNode?.(step.node.id);
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11.5px] font-medium whitespace-nowrap transition-all cursor-pointer shrink-0 border ${
                    isCurrent
                      ? 'bg-[var(--bg-elevated)] text-[var(--text-primary)] shadow-sm'
                      : isPast
                      ? 'bg-[var(--bg-fill)] text-[var(--text-primary)] border-transparent'
                      : 'bg-transparent text-[var(--text-muted)] border-transparent hover:bg-[var(--bg-fill)]'
                  }`}
                  style={isCurrent ? { borderColor: accent } : undefined}
                >
                  <span
                    className="w-2 h-2 rounded-full shrink-0"
                    style={{ background: accent, opacity: isCurrent || isPast ? 1 : 0.45 }}
                  />
                  <span className="max-w-[120px] truncate">{step.node.title}</span>
                </button>
              );
            })}
          </div>
          {simPlaying && !reducedMotion && (
            <div className="w-16 h-1.5 rounded-full bg-[var(--bg-fill-hover)] overflow-hidden shrink-0 hidden sm:block">
              <div
                className="h-full bg-[var(--accent)] transition-all duration-75"
                style={{ width: `${Math.round(edgeProgress * 100)}%` }}
              />
            </div>
          )}
        </div>
      </div>

      {/* Live Preview Card showing rendered message for the active sample customer */}
      {activeSimStep && (
        <div className="glass-surface rounded-[18px] p-4 flex flex-col sm:flex-row sm:items-start gap-3.5">
          <div
            className="w-11 h-11 rounded-[13px] flex items-center justify-center shrink-0"
            style={{
              background: categoryTint(activeSimStep.node.category, isDark),
              color: categoryAccent(activeSimStep.node.category, isDark),
            }}
          >
            <CategoryIcon category={activeSimStep.node.category} className="w-5 h-5" />
          </div>
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2 min-w-0">
                <span className="text-[14px] font-semibold text-[var(--text-primary)]">
                  {activeSimStep.node.title}
                </span>
                <span className="rounded-full bg-[var(--bg-fill)] px-2 py-0.5 text-[11px] font-medium text-[var(--text-secondary)]">
                  {CATEGORY_MAP[activeSimStep.node.category]?.label}
                </span>
              </div>
              <span className="text-[12px] font-medium text-[var(--text-muted)] tabular-nums">
                {activeSimStep.elapsedLabel} · To {customer.firstName} {customer.lastName}
              </span>
            </div>
            {activeSimStep.node.subject && (
              <p className="text-[12.5px] font-medium text-[var(--text-secondary)]">
                Subject: {renderCopyWithCustomer(activeSimStep.node.subject, customer)}
              </p>
            )}
            <p className="text-[13.5px] leading-relaxed text-[var(--text-primary)] whitespace-pre-wrap">
              {renderCopyWithCustomer(activeSimStep.node.copy || activeSimStep.node.title, customer)}
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
