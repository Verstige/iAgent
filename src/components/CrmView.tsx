import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useScrollResetOnChange } from '../hooks/useScrollReset';
import { createPortal } from 'react-dom';
import {
  ArrowUpRight,
  CalendarClock,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Compass,
  Download,
  FileText,
  GripVertical,
  Mail,
  MessageSquare,
  Phone,
  Plus,
  Search,
  SlidersHorizontal,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import { CARRIERS, CARRIER_ORDER, GOAL_OPTIONS, US_STATES } from '../data/carriers';
import { CONDITION_MAP } from '../data/conditions';
import type {
  CarrierId,
  ContractPacket,
  CrmClient,
  CrmTask,
  KanbanColumnScope,
  KanbanColumnsState,
  PipelineColumn,
  PipelineStage,
  PolicyRecord,
} from '../types';
import { exportClientsCsv, formatCurrency, todayISO, uid } from '../utils/storage';
import { createDefaultColumnsState, getStageMeta } from '../utils/kanbanColumns';
import { ClientMessagesPanel } from './ClientMessagesPanel';
import { CarrierChip, GlassCard, SegmentedControl } from './GlassUI';
import { KanbanColumnsModal } from './KanbanColumnsModal';

type DrawerTab = 'overview' | 'contract' | 'policy' | 'messages' | 'timeline';

interface ActiveDragVisual {
  client: CrmClient;
  x: number;
  y: number;
  offsetX: number;
  offsetY: number;
  width: number;
}

export function CrmView({
  clients,
  tasks,
  agentName,
  columnsState,
  selectedClientId,
  onSelectClient,
  onAddClient,
  onUpdateClient,
  onDeleteClient,
  onAddTask,
  onToggleTask,
  onSaveColumns,
  onResetColumns,
  onOpenWalkthroughForClient,
  onToast,
  freeCrmLimit = null,
  onUpgrade,
}: {
  clients: CrmClient[];
  tasks: CrmTask[];
  agentName?: string;
  columnsState?: KanbanColumnsState;
  selectedClientId: string | null;
  onSelectClient: (id: string | null) => void;
  onAddClient: (client: CrmClient) => void;
  onUpdateClient: (client: CrmClient) => void;
  onDeleteClient: (id: string) => void;
  onAddTask: (task: CrmTask) => void;
  onToggleTask: (taskId: string) => void;
  onSaveColumns?: (payload: {
    scope: KanbanColumnScope;
    columns: PipelineColumn[];
    reassignMap: Record<string, string>;
  }) => Promise<void>;
  onResetColumns?: (scope: KanbanColumnScope) => Promise<void>;
  onOpenWalkthroughForClient: (client: CrmClient) => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
  freeCrmLimit?: number | null;
  onUpgrade?: () => void;
}) {
  const freeCapReached = typeof freeCrmLimit === 'number' && freeCrmLimit > 0 && clients.length >= freeCrmLimit;
  const effectiveColumnsState = useMemo(
    () => columnsState || createDefaultColumnsState(),
    [columnsState]
  );
  const columns = effectiveColumnsState.columns;
  const stageMeta = useCallback(
    (stage: PipelineStage) => getStageMeta(stage, columns),
    [columns]
  );

  const [viewMode, setViewMode] = useState<'pipeline' | 'list'>('pipeline');
  useScrollResetOnChange(viewMode);
  const [search, setSearch] = useState('');
  const [stageFilter, setStageFilter] = useState<string>('all');
  const [carrierFilter, setCarrierFilter] = useState<string>('all');
  const [showNewModal, setShowNewModal] = useState(false);
  const [showColumnsModal, setShowColumnsModal] = useState(false);
  const [dragVisual, setDragVisual] = useState<ActiveDragVisual | null>(null);
  const [dropStageId, setDropStageId] = useState<string | null>(null);

  const boardScrollRef = useRef<HTMLDivElement | null>(null);
  const colRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const suppressClickRef = useRef(false);
  const dropStageRef = useRef<string | null>(null);
  const dragRef = useRef<{
    client: CrmClient;
    pointerId: number;
    pointerType: string;
    startX: number;
    startY: number;
    curX: number;
    curY: number;
    offsetX: number;
    offsetY: number;
    width: number;
    active: boolean;
    longPressTimer: ReturnType<typeof setTimeout> | null;
    rafId: number | null;
  } | null>(null);

  const selectedClient = useMemo(
    () => clients.find((c) => c.id === selectedClientId) || null,
    [clients, selectedClientId]
  );

  const activeStageIds = useMemo(() => new Set<string>(columns.map((c) => c.id)), [columns]);

  const effectiveStageFilter =
    stageFilter !== 'all' && activeStageIds.has(stageFilter) ? stageFilter : 'all';

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return clients.filter((c) => {
      if (effectiveStageFilter !== 'all' && c.stage !== effectiveStageFilter) return false;
      if (carrierFilter !== 'all' && c.recommendedCarrierId !== carrierFilter) return false;
      if (!q) return true;
      return (
        c.name.toLowerCase().includes(q) ||
        c.phone.toLowerCase().includes(q) ||
        c.email.toLowerCase().includes(q) ||
        c.state.toLowerCase().includes(q) ||
        c.tags.some((t) => t.toLowerCase().includes(q)) ||
        (c.recommendedProduct || '').toLowerCase().includes(q)
      );
    });
  }, [clients, search, effectiveStageFilter, carrierFilter]);

  // Keep any clients whose stage isn't in the active custom board visible so nothing gets hidden
  const orphanClients = useMemo(
    () => filtered.filter((c) => !activeStageIds.has(c.stage)),
    [filtered, activeStageIds]
  );

  const totalPipelineAP = clients.reduce((sum, c) => sum + (c.policy?.monthlyPremium || 0) * 12, 0);

  const moveClientToStage = useCallback(
    (client: CrmClient, nextStage: PipelineStage) => {
      if (!nextStage || client.stage === nextStage) return;
      const fromMeta = getStageMeta(client.stage, columns);
      const toMeta = getStageMeta(nextStage, columns);
      let nextPolicy = client.policy;
      if (client.policy) {
        let nextPolicyStatus = client.policy.status;
        if (nextStage === 'issued') nextPolicyStatus = 'issued';
        else if (nextStage === 'app_submitted') nextPolicyStatus = 'submitted';
        else if (nextStage === 'pending_uw') nextPolicyStatus = 'pending_uw';
        else if (nextStage === 'quoted') nextPolicyStatus = 'quoting';
        nextPolicy = { ...client.policy, status: nextPolicyStatus };
      }

      onUpdateClient({
        ...client,
        stage: nextStage,
        policy: nextPolicy,
        activity: [
          {
            id: uid('act'),
            type: 'stage',
            text: `Moved stage from ${fromMeta.label} to ${toMeta.label}.`,
            timestamp: new Date().toISOString(),
          },
          ...client.activity,
        ],
        updatedAt: new Date().toISOString(),
      });
      onToast(`Moved to ${toMeta.label}`, `${client.name}`, 'success');
    },
    [columns, onUpdateClient, onToast]
  );

  const computeDropStage = useCallback((clientX: number): string | null => {
    const board = boardScrollRef.current;
    if (!board) return null;
    for (const [stageId, el] of colRefs.current.entries()) {
      const rect = el.getBoundingClientRect();
      if (clientX >= rect.left - 8 && clientX <= rect.right + 8) {
        return stageId;
      }
    }
    return null;
  }, []);

  const cleanupDrag = useCallback(() => {
    const d = dragRef.current;
    if (d?.longPressTimer) clearTimeout(d.longPressTimer);
    if (d?.rafId) cancelAnimationFrame(d.rafId);
    dragRef.current = null;
    dropStageRef.current = null;
    setDragVisual(null);
    setDropStageId(null);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
  }, []);

  useEffect(() => cleanupDrag, [cleanupDrag]);

  const startCardPointerDrag = useCallback(
    (client: CrmClient, e: React.PointerEvent<HTMLElement>, immediate = false) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (dragRef.current) return;

      const cardEl = (e.currentTarget.closest('[data-kanban-card="true"]') as HTMLElement | null) || e.currentTarget;
      const rect = cardEl.getBoundingClientRect();

      const state = {
        client,
        pointerId: e.pointerId,
        pointerType: e.pointerType,
        startX: e.clientX,
        startY: e.clientY,
        curX: e.clientX,
        curY: e.clientY,
        offsetX: e.clientX - rect.left,
        offsetY: e.clientY - rect.top,
        width: rect.width,
        active: false,
        longPressTimer: null as ReturnType<typeof setTimeout> | null,
        rafId: null as number | null,
      };
      dragRef.current = state;

      const runAutoScroll = () => {
        const cur = dragRef.current;
        if (!cur || !cur.active) return;
        const scroller = boardScrollRef.current;
        if (scroller) {
          const sRect = scroller.getBoundingClientRect();
          const edge = 68;
          let delta = 0;
          if (cur.curX < sRect.left + edge) {
            delta = -Math.ceil(((sRect.left + edge - cur.curX) / edge) * 18);
          } else if (cur.curX > sRect.right - edge) {
            delta = Math.ceil(((cur.curX - (sRect.right - edge)) / edge) * 18);
          }
          if (delta !== 0) {
            scroller.scrollLeft += delta;
            const nextStage = computeDropStage(cur.curX);
            if (nextStage !== dropStageRef.current) {
              dropStageRef.current = nextStage;
              setDropStageId(nextStage);
            }
          }
        }
        cur.rafId = requestAnimationFrame(runAutoScroll);
      };

      const activateDrag = () => {
        const cur = dragRef.current;
        if (!cur || cur.active) return;
        cur.active = true;
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'grabbing';
        if (cur.pointerType === 'touch') {
          try {
            navigator.vibrate?.(12);
          } catch {
            // ignore
          }
        }
        setDragVisual({
          client: cur.client,
          x: cur.curX,
          y: cur.curY,
          offsetX: cur.offsetX,
          offsetY: cur.offsetY,
          width: cur.width,
        });
        const stage = computeDropStage(cur.curX);
        dropStageRef.current = stage;
        setDropStageId(stage);
        cur.rafId = requestAnimationFrame(runAutoScroll);
      };

      const onWindowPointerMove = (ev: PointerEvent) => {
        const cur = dragRef.current;
        if (!cur || ev.pointerId !== cur.pointerId) return;
        cur.curX = ev.clientX;
        cur.curY = ev.clientY;
        const dx = ev.clientX - cur.startX;
        const dy = ev.clientY - cur.startY;
        const dist = Math.hypot(dx, dy);

        if (!cur.active) {
          if (cur.pointerType === 'touch' && !immediate) {
            // Finger moved before long-press: cancel drag so native scroll works smoothly
            if (dist > 10) {
              if (cur.longPressTimer) clearTimeout(cur.longPressTimer);
              detach();
              cleanupDrag();
            }
            return;
          }
          if (dist > 6) {
            activateDrag();
          }
          return;
        }

        setDragVisual({
          client: cur.client,
          x: ev.clientX,
          y: ev.clientY,
          offsetX: cur.offsetX,
          offsetY: cur.offsetY,
          width: cur.width,
        });
        const stage = computeDropStage(ev.clientX);
        if (stage !== dropStageRef.current) {
          dropStageRef.current = stage;
          setDropStageId(stage);
        }
      };

      const onTouchMove = (ev: TouchEvent) => {
        if (dragRef.current?.active) {
          ev.preventDefault();
        }
      };

      const onWindowPointerUp = (ev: PointerEvent) => {
        const cur = dragRef.current;
        if (!cur || ev.pointerId !== cur.pointerId) return;
        const wasActive = cur.active;
        const targetStage = dropStageRef.current;
        const draggedClient = cur.client;
        detach();
        cleanupDrag();
        if (wasActive) {
          suppressClickRef.current = true;
          setTimeout(() => {
            suppressClickRef.current = false;
          }, 80);
          if (targetStage && targetStage !== draggedClient.stage) {
            moveClientToStage(draggedClient, targetStage);
          }
        }
      };

      const onWindowPointerCancel = (ev: PointerEvent) => {
        const cur = dragRef.current;
        if (!cur || ev.pointerId !== cur.pointerId) return;
        detach();
        cleanupDrag();
      };

      const detach = () => {
        window.removeEventListener('pointermove', onWindowPointerMove);
        window.removeEventListener('pointerup', onWindowPointerUp);
        window.removeEventListener('pointercancel', onWindowPointerCancel);
        window.removeEventListener('touchmove', onTouchMove);
      };

      window.addEventListener('pointermove', onWindowPointerMove);
      window.addEventListener('pointerup', onWindowPointerUp);
      window.addEventListener('pointercancel', onWindowPointerCancel);
      window.addEventListener('touchmove', onTouchMove, { passive: false });

      if (immediate) {
        e.stopPropagation();
        if (e.pointerType === 'touch') {
          activateDrag();
        }
      } else if (e.pointerType === 'touch') {
        state.longPressTimer = setTimeout(() => {
          activateDrag();
        }, 240);
      }
    },
    [cleanupDrag, computeDropStage, moveClientToStage]
  );

  const scrollToColumn = useCallback((stageId: string) => {
    const el = colRefs.current.get(stageId);
    if (!el) return;
    el.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' });
  }, []);

  const boardLabelBadge =
    effectiveColumnsState.source === 'user'
      ? 'Personal board'
      : effectiveColumnsState.source === 'agency'
      ? 'Agency shared'
      : null;

  return (
    <div className="flex flex-col gap-5 animate-in">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <p className="text-[13px] font-medium text-[var(--text-muted)] mb-1 flex flex-wrap items-center gap-2">
            <span>{clients.length} clients · {formatCurrency(totalPipelineAP)} tracked AP</span>
            {boardLabelBadge ? (
              <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-[var(--bg-fill)] text-[var(--text-secondary)]">
                {boardLabelBadge}
              </span>
            ) : null}
          </p>
          <h1 className="type-large-title">Clients</h1>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowColumnsModal(true)}
            className="glass-btn rounded-full px-4 h-11 sm:h-10 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <SlidersHorizontal className="w-3.5 h-3.5" /> Columns
          </button>
          <button
            type="button"
            onClick={() => {
              exportClientsCsv(clients);
              onToast('Exported CSV', `${clients.length} clients downloaded.`);
            }}
            className="glass-btn rounded-full px-4 h-11 sm:h-10 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" /> Export
          </button>
          <button
            type="button"
            onClick={() => {
              if (freeCapReached) {
                onToast(
                  'Free CRM Limit Reached',
                  `Free supports up to ${freeCrmLimit} contacts. Upgrade to Starter ($49.99/mo) to add more.`,
                  'warning'
                );
                onUpgrade?.();
                return;
              }
              setShowNewModal(true);
            }}
            className="primary-glass-btn rounded-full px-4 h-11 sm:h-10 text-[13px] font-medium inline-flex items-center gap-1.5 cursor-pointer"
          >
            <UserPlus className="w-4 h-4" /> {freeCapReached ? 'Upgrade to add' : 'New client'}
          </button>
        </div>
      </div>

      {typeof freeCrmLimit === 'number' && freeCrmLimit > 0 ? (
        <GlassCard className={`px-4 py-3 flex flex-wrap items-center justify-between gap-3 ${freeCapReached ? 'border border-[var(--status-warn-border,rgba(245,158,11,0.45))]' : ''}`}>
          <div className="min-w-0 text-[13px] text-[var(--text-secondary)]">
            <span className="font-semibold text-[var(--text-primary)] tabular-nums">
              Free plan: {clients.length} / {freeCrmLimit} contacts used
            </span>
            {freeCapReached
              ? ' — contact limit reached. Upgrade to Starter ($49.99/mo) to add unlimited CRM and Kanban contacts.'
              : ' — CRM and Kanban include up to 150 contacts on Free.'}
          </div>
          {onUpgrade ? (
            <button
              type="button"
              onClick={onUpgrade}
              className="glass-btn rounded-full px-3.5 h-8 text-[12.5px] font-medium cursor-pointer"
            >
              {freeCapReached ? 'Upgrade to Starter' : 'View plans'}
            </button>
          ) : null}
        </GlassCard>
      ) : null}

      {/* Filters Bar */}
      <GlassCard className="p-3 flex flex-col lg:flex-row gap-2.5 lg:items-center justify-between">
        <div className="flex flex-col sm:flex-row gap-2.5 flex-1 min-w-0">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              className="glass-input pl-10"
              placeholder="Search name, phone, state, tag, or product..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
          </div>
          <select
            className="glass-input sm:w-[175px]"
            value={effectiveStageFilter}
            onChange={(e) => setStageFilter(e.target.value)}
          >
            <option value="all">All Stages</option>
            {columns.map((s) => (
              <option key={s.id} value={s.id}>
                {s.label}
              </option>
            ))}
          </select>
          <select
            className="glass-input sm:w-[165px]"
            value={carrierFilter}
            onChange={(e) => setCarrierFilter(e.target.value)}
          >
            <option value="all">All Carriers</option>
            {CARRIER_ORDER.map((id) => (
              <option key={id} value={id}>
                {CARRIERS[id].name}
              </option>
            ))}
          </select>
        </div>
        <SegmentedControl<'pipeline' | 'list'>
          size="sm"
          value={viewMode}
          onChange={setViewMode}
          options={[
            { value: 'pipeline', label: 'Pipeline' },
            { value: 'list', label: 'List' },
          ]}
        />
      </GlassCard>

      {/* Pipeline Kanban View */}
      {viewMode === 'pipeline' ? (
        <div className="flex flex-col gap-2.5">
          {/* Mobile & quick column jump strip */}
          <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar -mx-1 px-1">
            {columns.map((stage) => {
              const count = filtered.filter((c) => c.stage === stage.id).length;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => scrollToColumn(stage.id)}
                  className="glass-subtle hover:bg-[var(--glass-bg-strong)] rounded-full px-3 h-8 text-[12px] font-semibold inline-flex items-center gap-1.5 shrink-0 cursor-pointer transition-colors"
                >
                  <span className="w-2 h-2 rounded-full shrink-0" style={{ background: stage.color }} />
                  <span className="whitespace-nowrap">{stage.label}</span>
                  <span className="text-[11px] font-bold text-[var(--text-muted)]">{count}</span>
                </button>
              );
            })}
            <span className="hidden md:inline-flex text-[11px] text-[var(--text-muted)] ml-auto pl-2 whitespace-nowrap">
              Drag cards to move stages
            </span>
          </div>

          <div
            ref={boardScrollRef}
            className={`flex gap-3.5 overflow-x-auto pb-3 -mx-1 px-1 ${
              dragVisual ? '' : 'snap-x snap-mandatory'
            }`}
            style={{ WebkitOverflowScrolling: 'touch' }}
          >
            {columns.map((stage) => {
              const stageClients = filtered.filter((c) => c.stage === stage.id);
              const isDropTarget =
                Boolean(dragVisual) &&
                dropStageId === stage.id &&
                dragVisual?.client.stage !== stage.id;
              return (
                <div
                  key={stage.id}
                  data-stage-id={stage.id}
                  ref={(el) => {
                    if (el) colRefs.current.set(stage.id, el);
                    else colRefs.current.delete(stage.id);
                  }}
                  className={`min-w-[82vw] sm:min-w-[265px] max-w-[300px] sm:w-[285px] shrink-0 snap-start flex flex-col gap-2.5 rounded-[22px] transition-all p-1 -m-1 ${
                    isDropTarget ? 'bg-[var(--bg-fill)]' : ''
                  }`}
                  style={
                    isDropTarget
                      ? { boxShadow: `inset 0 0 0 2px ${stage.color}` }
                      : undefined
                  }
                >
                  <div className="glass-subtle rounded-2xl px-3.5 py-2.5 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: stage.color }} />
                      <span className="text-[12.5px] font-bold truncate">{stage.label}</span>
                    </div>
                    <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10 shrink-0">
                      {stageClients.length}
                    </span>
                  </div>

                  {isDropTarget ? (
                    <div
                      className="rounded-2xl border-2 border-dashed px-3 py-2 text-center text-[11.5px] font-semibold"
                      style={{ borderColor: stage.color, color: stage.color, background: stage.bg }}
                    >
                      Drop to move to {stage.label}
                    </div>
                  ) : null}

                  <div className="flex flex-col gap-2.5 min-h-[120px]">
                    {stageClients.length === 0 ? (
                      <div className="rounded-2xl border border-dashed border-[var(--divider)] p-5 text-center text-[12px] text-[var(--text-muted)]">
                        {dragVisual ? 'Drop card here' : `No clients in ${stage.label}`}
                      </div>
                    ) : (
                      stageClients.map((client) => {
                        const openTasks = tasks.filter(
                          (t) => t.clientId === client.id && !t.completed
                        ).length;
                        const isBeingDragged = dragVisual?.client.id === client.id;
                        return (
                          <div
                            key={client.id}
                            data-kanban-card="true"
                            onPointerDown={(e) => startCardPointerDrag(client, e, false)}
                            onClick={() => {
                              if (suppressClickRef.current) return;
                              onSelectClient(client.id);
                            }}
                            className={`transition-opacity select-none ${
                              isBeingDragged ? 'opacity-30' : 'opacity-100'
                            }`}
                          >
                            <GlassCard className="p-3.5 flex flex-col gap-2 hover:scale-[1.01] transition-transform cursor-pointer">
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex items-start gap-1.5 min-w-0">
                                  <button
                                    type="button"
                                    aria-label={`Drag ${client.name}`}
                                    onPointerDown={(e) => startCardPointerDrag(client, e, true)}
                                    onClick={(e) => e.stopPropagation()}
                                    className="-ml-1.5 -mt-0.5 p-1.5 rounded-lg text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-fill)] cursor-grab active:cursor-grabbing touch-none shrink-0"
                                  >
                                    <GripVertical className="w-3.5 h-3.5" />
                                  </button>
                                  <div className="min-w-0">
                                    <p className="text-[13.5px] font-bold truncate">{client.name}</p>
                                    <p className="text-[12px] text-[var(--text-muted)]">
                                      {client.age} yrs · {client.city ? `${client.city}, ` : ''}
                                      {client.state}
                                    </p>
                                  </div>
                                </div>
                                <span className="text-[12px] font-bold text-[var(--text-secondary)] shrink-0">
                                  {formatCurrency(client.coverageAmount)}
                                </span>
                              </div>
                              {client.recommendedCarrierId ? (
                                <CarrierChip
                                  carrierId={client.recommendedCarrierId}
                                  product={client.recommendedProduct}
                                />
                              ) : null}
                              <div className="flex items-center justify-between pt-1 border-t border-[var(--divider)] text-[12px] text-[var(--text-muted)]">
                                <span>
                                  {client.policy?.monthlyPremium
                                    ? `$${client.policy.monthlyPremium}/mo`
                                    : client.phone || 'No phone'}
                                </span>
                                {openTasks > 0 ? (
                                  <span className="font-semibold text-amber-600 dark:text-amber-400 inline-flex items-center gap-1">
                                    <CalendarClock className="w-3 h-3" /> {openTasks} task{openTasks > 1 ? 's' : ''}
                                  </span>
                                ) : (
                                  <span>{client.source}</span>
                                )}
                              </div>
                            </GlassCard>
                          </div>
                        );
                      })
                    )}
                  </div>
                </div>
              );
            })}

            {/* Graceful fallback column if any clients have stages outside the active custom board */}
            {orphanClients.length > 0 ? (
              <div className="min-w-[82vw] sm:min-w-[265px] max-w-[300px] sm:w-[285px] shrink-0 snap-start flex flex-col gap-2.5 p-1 -m-1">
                <div className="glass-subtle rounded-2xl px-3.5 py-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-2">
                    <span className="w-2.5 h-2.5 rounded-full bg-slate-400" />
                    <span className="text-[12.5px] font-bold">Other Stages</span>
                  </div>
                  <span className="text-[12px] font-bold px-2 py-0.5 rounded-full bg-black/5 dark:bg-white/10">
                    {orphanClients.length}
                  </span>
                </div>
                <div className="flex flex-col gap-2.5">
                  {orphanClients.map((client) => {
                    const st = stageMeta(client.stage);
                    return (
                      <div
                        key={client.id}
                        data-kanban-card="true"
                        onPointerDown={(e) => startCardPointerDrag(client, e, false)}
                        onClick={() => {
                          if (suppressClickRef.current) return;
                          onSelectClient(client.id);
                        }}
                        className={`transition-opacity select-none ${
                          dragVisual?.client.id === client.id ? 'opacity-30' : 'opacity-100'
                        }`}
                      >
                        <GlassCard className="p-3.5 flex flex-col gap-2 cursor-pointer">
                          <div className="flex items-start justify-between gap-2">
                            <p className="text-[13.5px] font-bold truncate">{client.name}</p>
                            <span
                              className="rounded-full px-2 py-0.5 text-[10.5px] font-semibold shrink-0"
                              style={{ background: st.bg, color: st.color }}
                            >
                              {st.label}
                            </span>
                          </div>
                          <p className="text-[11.5px] text-[var(--text-muted)]">
                            Drag into a column to reassign.
                          </p>
                        </GlassCard>
                      </div>
                    );
                  })}
                </div>
              </div>
            ) : null}
          </div>

          <p className="text-[11.5px] text-[var(--text-muted)] text-center sm:hidden">
            Swipe to scroll · Hold a card or drag its grip handle to move columns
          </p>
        </div>
      ) : (
        /* Table List View */
        <GlassCard className="overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--divider)] text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  <th className="py-3 px-4">Client</th>
                  <th className="py-3 px-3">Stage</th>
                  <th className="py-3 px-3">Carrier &amp; Product</th>
                  <th className="py-3 px-3">Coverage</th>
                  <th className="py-3 px-3">Est. AP</th>
                  <th className="py-3 px-3">Phone</th>
                  <th className="py-3 px-3"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((c) => {
                  const st = stageMeta(c.stage);
                  const ap = (c.policy?.monthlyPremium || 0) * 12;
                  return (
                    <tr
                      key={c.id}
                      onClick={() => onSelectClient(c.id)}
                      className="border-b border-[var(--divider)] last:border-0 hover:bg-white/35 dark:hover:bg-white/5 cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4">
                        <p className="text-[13.5px] font-bold">{c.name}</p>
                        <p className="text-[12px] text-[var(--text-muted)]">
                          {c.age} · {c.state} · {c.tobacco === 'non_smoker' ? 'Non-smoker' : c.tobacco === 'smoker' ? 'Smoker' : 'Quitting'}
                        </p>
                      </td>
                      <td className="py-3 px-3">
                        <span
                          className="rounded-full px-2.5 py-1 text-[12px] font-semibold whitespace-nowrap"
                          style={{ background: st.bg, color: st.color }}
                        >
                          {st.label}
                        </span>
                      </td>
                      <td className="py-3 px-3">
                        {c.recommendedCarrierId ? (
                          <CarrierChip carrierId={c.recommendedCarrierId} product={c.recommendedProduct} />
                        ) : (
                          <span className="text-[12px] text-[var(--text-muted)]">Not matched yet</span>
                        )}
                      </td>
                      <td className="py-3 px-3 text-[13px] font-semibold">
                        {formatCurrency(c.coverageAmount)}
                      </td>
                      <td className="py-3 px-3 text-[13px] font-semibold">
                        {ap > 0 ? formatCurrency(ap) : '—'}
                      </td>
                      <td className="py-3 px-3 text-[12px] text-[var(--text-secondary)]">
                        {c.phone || '—'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <ArrowUpRight className="w-4 h-4 text-[var(--text-muted)] inline" />
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[var(--text-muted)]">
                No clients match your search.
              </div>
            ) : null}
          </div>
        </GlassCard>
      )}

      {/* Client Detail Drawer */}
      {selectedClient ? (
        <ClientDetailDrawer
          client={selectedClient}
          columns={columns}
          tasks={tasks.filter((t) => t.clientId === selectedClient.id)}
          agentName={agentName || 'Your Agent'}
          onClose={() => onSelectClient(null)}
          onUpdate={onUpdateClient}
          onDelete={() => {
            onDeleteClient(selectedClient.id);
            onSelectClient(null);
          }}
          onAddTask={onAddTask}
          onToggleTask={onToggleTask}
          onOpenWalkthrough={() => onOpenWalkthroughForClient(selectedClient)}
          onToast={onToast}
        />
      ) : null}

      {/* New Client Modal */}
      {showNewModal ? (
        <NewClientModal
          defaultStage={columns.find((c) => c.id === 'new_lead')?.id || columns[0]?.id || 'new_lead'}
          onClose={() => setShowNewModal(false)}
          onCreate={(client) => {
            onAddClient(client);
            setShowNewModal(false);
            onSelectClient(client.id);
            onToast('Client Added', `${client.name} added to your CRM.`, 'success');
          }}
        />
      ) : null}

      {/* Customize Kanban Columns Modal */}
      {showColumnsModal && onSaveColumns && onResetColumns ? (
        <KanbanColumnsModal
          columnsState={effectiveColumnsState}
          clients={clients}
          onSave={onSaveColumns}
          onReset={onResetColumns}
          onClose={() => setShowColumnsModal(false)}
        />
      ) : null}

      {/* Floating drag preview card */}
      {dragVisual
        ? createPortal(
            <div
              className="fixed z-[150] pointer-events-none glass-elevated rounded-[20px] p-3.5 shadow-2xl border border-[var(--accent)]/45"
              style={{
                left: dragVisual.x - dragVisual.offsetX,
                top: dragVisual.y - dragVisual.offsetY,
                width: dragVisual.width,
                transform: 'rotate(2deg) scale(1.03)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13.5px] font-bold truncate">{dragVisual.client.name}</p>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    {dragVisual.client.age} yrs · {dragVisual.client.state}
                  </p>
                </div>
                <span className="text-[12px] font-bold text-[var(--text-secondary)] shrink-0">
                  {formatCurrency(dragVisual.client.coverageAmount)}
                </span>
              </div>
            </div>,
            document.body
          )
        : null}
    </div>
  );
}

function ClientDetailDrawer({
  client,
  columns,
  tasks,
  agentName,
  onClose,
  onUpdate,
  onDelete,
  onAddTask,
  onToggleTask,
  onOpenWalkthrough,
  onToast,
}: {
  client: CrmClient;
  columns: PipelineColumn[];
  tasks: CrmTask[];
  agentName: string;
  onClose: () => void;
  onUpdate: (c: CrmClient) => void;
  onDelete: () => void;
  onAddTask: (t: CrmTask) => void;
  onToggleTask: (id: string) => void;
  onOpenWalkthrough: () => void;
  onToast: (title: string, subtitle?: string, tone?: 'info' | 'success' | 'warning' | 'danger') => void;
}) {
  const stageMeta = (stage: PipelineStage) => getStageMeta(stage, columns);
  const [tab, setTab] = useState<DrawerTab>('overview');
  useScrollResetOnChange(tab);
  const [noteInput, setNoteInput] = useState('');
  const [noteType, setNoteType] = useState<'note' | 'call' | 'sms' | 'email'>('call');
  const [quickTaskTitle, setQuickTaskTitle] = useState('');
  const [quickTaskDate, setQuickTaskDate] = useState(todayISO());
  const [copiedKey, setCopiedKey] = useState<string | null>(null);

  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const contract: ContractPacket = {
    fullName: client.contract.fullName ?? client.name,
    dob: client.contract.dob ?? client.dob,
    age: client.contract.age ?? String(client.age),
    gender: client.contract.gender ?? client.gender,
    ssnLast4: client.contract.ssnLast4 ?? '',
    phone: client.contract.phone ?? client.phone,
    email: client.contract.email ?? client.email,
    address: client.contract.address ?? client.address,
    cityStateZip: client.contract.cityStateZip ?? `${client.city}${client.city ? ', ' : ''}${client.state}`,
    heightWeight: client.contract.heightWeight ?? '',
    tobaccoStatus:
      client.contract.tobaccoStatus ??
      (client.tobacco === 'non_smoker' ? 'Non-smoker' : client.tobacco === 'smoker' ? 'Smoker' : 'Recent quit'),
    primaryBeneficiary: client.contract.primaryBeneficiary ?? '',
    beneficiaryRelation: client.contract.beneficiaryRelation ?? '',
    contingentBeneficiary: client.contract.contingentBeneficiary ?? '',
    bankName: client.contract.bankName ?? '',
    accountType: client.contract.accountType ?? '',
    routingHint: client.contract.routingHint ?? '',
    draftDate: client.contract.draftDate ?? '',
    healthSummary:
      client.contract.healthSummary ??
      (client.conditions.length > 0
        ? client.conditions.map((id) => CONDITION_MAP.get(id)?.name || id).join(', ')
        : 'No reported conditions'),
    medicationsList:
      client.contract.medicationsList ??
      (client.medications.length > 0 ? client.medications.join(', ') : 'None'),
    recommendedCarrier:
      client.contract.recommendedCarrier ??
      (client.recommendedCarrierId ? CARRIERS[client.recommendedCarrierId].name : ''),
    recommendedProduct: client.contract.recommendedProduct ?? client.recommendedProduct ?? '',
    coverageAmount: client.contract.coverageAmount ?? formatCurrency(client.coverageAmount),
    notes: client.contract.notes ?? client.notes,
  };

  const updateContract = (field: keyof ContractPacket, value: string) => {
    onUpdate({
      ...client,
      contract: { ...client.contract, [field]: value },
      updatedAt: new Date().toISOString(),
    });
  };

  const copyValue = async (key: string, label: string, value: string) => {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey((prev) => (prev === key ? null : prev)), 1400);
      onToast(`Copied ${label}`, value, 'success');
    } catch {
      onToast('Copy unavailable', 'Please copy manually from the field.', 'warning');
    }
  };

  const copyAllPacket = async () => {
    const lines = [
      `=== CONTRACT PREP PACKET — ${client.name} ===`,
      `Recommended Carrier: ${contract.recommendedCarrier} (${contract.recommendedProduct})`,
      `Coverage Amount: ${contract.coverageAmount}`,
      `Full Name: ${contract.fullName}`,
      `DOB / Age: ${contract.dob} (${contract.age}) · ${contract.gender}`,
      `SSN Last 4: ${contract.ssnLast4 || '—'}`,
      `Phone: ${contract.phone} · Email: ${contract.email}`,
      `Address: ${contract.address}, ${contract.cityStateZip}`,
      `Height/Weight: ${contract.heightWeight || '—'} · Tobacco: ${contract.tobaccoStatus}`,
      `Primary Beneficiary: ${contract.primaryBeneficiary || '—'} (${contract.beneficiaryRelation || '—'})`,
      `Contingent Beneficiary: ${contract.contingentBeneficiary || '—'}`,
      `Bank: ${contract.bankName || '—'} (${contract.accountType || '—'}) · Draft: ${contract.draftDate || '—'}`,
      `Health Summary: ${contract.healthSummary}`,
      `Medications: ${contract.medicationsList}`,
      `Notes: ${contract.notes}`,
    ].join('\n');
    await copyValue('__ALL__', 'Full Contract Packet', lines);
  };

  const logActivity = (e: React.FormEvent) => {
    e.preventDefault();
    if (!noteInput.trim()) return;
    onUpdate({
      ...client,
      activity: [
        {
          id: uid('act'),
          type: noteType,
          text: noteInput.trim(),
          timestamp: new Date().toISOString(),
        },
        ...client.activity,
      ],
      updatedAt: new Date().toISOString(),
    });
    setNoteInput('');
    onToast('Logged to timeline', undefined, 'success');
  };

  const addQuickTask = (e: React.FormEvent) => {
    e.preventDefault();
    if (!quickTaskTitle.trim()) return;
    onAddTask({
      id: uid('task'),
      title: quickTaskTitle.trim(),
      clientId: client.id,
      dueDate: quickTaskDate,
      priority: 'medium',
      category: 'follow_up',
      completed: false,
      createdAt: new Date().toISOString(),
    });
    setQuickTaskTitle('');
    onToast('Reminder Scheduled', `Due ${quickTaskDate}`, 'success');
  };

  const [showDiscordModal, setShowDiscordModal] = useState(false);
  const [discordForm, setDiscordForm] = useState({
    carrier: '',
    product: '',
    monthlyPremium: '',
    status: 'Submitted',
    state: '',
  });
  const [discordSending, setDiscordSending] = useState(false);
  const [chatCardSending, setChatCardSending] = useState(false);

  const policy: PolicyRecord = client.policy || {
    carrierId: client.recommendedCarrierId || 'mutual_of_omaha',
    productName: client.recommendedProduct || '',
    policyNumber: '',
    coverageAmount: client.coverageAmount,
    monthlyPremium: 0,
    draftDay: contract.draftDate || '',
    effectiveDate: '',
    submittedDate: '',
    status: 'quoting',
  };

  const updatePolicy = (patch: Partial<PolicyRecord>) => {
    const nextPolicy = { ...policy, ...patch };
    let nextStage = client.stage;
    if (patch.status === 'issued') nextStage = 'issued';
    else if (patch.status === 'submitted') nextStage = 'app_submitted';
    else if (patch.status === 'pending_uw' || patch.status === 'approved') nextStage = 'pending_uw';
    else if (patch.status === 'quoting' && client.stage === 'issued') nextStage = 'quoted';

    onUpdate({
      ...client,
      stage: nextStage,
      policy: nextPolicy,
      updatedAt: new Date().toISOString(),
    });
  };

  return createPortal(
    <div className="fixed inset-0 z-[110] flex justify-end">
      <div
        className="hidden sm:block absolute inset-0 bg-black/45 dark:bg-black/68 backdrop-blur-md"
        onClick={onClose}
        aria-hidden="true"
      />
      <div className="relative z-10 w-full sm:max-w-[780px] h-[100dvh] glass-elevated sm:border-l border-[var(--glass-border-outer)] flex flex-col overflow-y-auto sm:overflow-hidden animate-sheet">
        {/* Drawer Header — compact on mobile, scrolls naturally on phone, fixed on desktop */}
        <div className="p-4 sm:p-5 border-b border-[var(--divider)] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-lg sm:text-2xl font-bold truncate">{client.name}</h2>
              {client.isDemo ? (
                <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full pill-neutral">
                  Demo
                </span>
              ) : null}
            </div>
            <p className="text-[12px] sm:text-[13px] text-[var(--text-secondary)] mt-0.5">
              {client.age} yrs · {client.city ? `${client.city}, ` : ''}
              {client.state} · {formatCurrency(client.coverageAmount)} target
            </p>
            <div className="flex items-center gap-2 mt-2.5 overflow-x-auto pb-0.5">
              <select
                className="glass-input !w-auto !py-1.5 !px-3 !text-[12px] font-semibold !rounded-full shrink-0"
                value={client.stage}
                onChange={(e) => {
                  const nextStage = e.target.value as PipelineStage;
                  let nextPolicyStatus = policy.status;
                  if (nextStage === 'issued') nextPolicyStatus = 'issued';
                  else if (nextStage === 'app_submitted') nextPolicyStatus = 'submitted';
                  else if (nextStage === 'pending_uw') nextPolicyStatus = 'pending_uw';
                  else if (nextStage === 'quoted') nextPolicyStatus = 'quoting';

                  onUpdate({
                    ...client,
                    stage: nextStage,
                    policy: client.policy ? { ...client.policy, status: nextPolicyStatus } : client.policy,
                    activity: [
                      {
                        id: uid('act'),
                        type: 'stage',
                        text: `Moved stage to ${stageMeta(nextStage).label}.`,
                        timestamp: new Date().toISOString(),
                      },
                      ...client.activity,
                    ],
                    updatedAt: new Date().toISOString(),
                  });
                }}
              >
                {!columns.some((s) => s.id === client.stage) ? (
                  <option value={client.stage}>{stageMeta(client.stage).label}</option>
                ) : null}
                {columns.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
              {client.phone ? (
                <a
                  href={`tel:${client.phone}`}
                  className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <Phone className="w-3 h-3 text-emerald-500" /> Call
                </a>
              ) : null}
              {client.phone ? (
                <a
                  href={`sms:${client.phone}`}
                  className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <MessageSquare className="w-3 h-3 text-[var(--text-secondary)]" /> SMS
                </a>
              ) : null}
              {client.email ? (
                <a
                  href={`mailto:${client.email}`}
                  className="glass-btn rounded-full px-3 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 shrink-0"
                >
                  <Mail className="w-3 h-3 text-[var(--text-secondary)]" /> Email
                </a>
              ) : null}
              <button
                type="button"
                onClick={onOpenWalkthrough}
                className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <Compass className="w-3 h-3" /> Convert to Deal
              </button>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="glass-btn rounded-full w-11 h-11 sm:w-9 sm:h-9 flex items-center justify-center cursor-pointer shrink-0"
            aria-label="Close client drawer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Sticky Drawer Tabs */}
        <div className="sticky sm:static top-0 z-20 px-4 sm:px-5 pt-2.5 pb-2.5 border-b border-[var(--divider)] bg-[var(--glass-bg-elevated)] backdrop-blur-2xl shrink-0">
          <SegmentedControl<DrawerTab>
            size="sm"
            value={tab}
            onChange={setTab}
            options={[
              { value: 'overview', label: 'Overview' },
              { value: 'contract', label: 'Contract' },
              { value: 'policy', label: 'Policy & AP' },
              { value: 'messages', label: 'SMS / Email' },
              { value: 'timeline', label: 'Tasks', badge: tasks.filter((t) => !t.completed).length },
            ]}
          />
        </div>

        {/* Drawer Content — full height scrolling with safe bottom padding */}
        <div className="sm:flex-1 sm:overflow-y-auto p-4 sm:p-6 pb-24 sm:pb-8 safe-pb flex flex-col gap-4">
          {tab === 'overview' ? (
            <>
              <GlassCard className="p-4 flex flex-col gap-2">
                <p className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Recommended Match
                </p>
                {client.recommendedCarrierId ? (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <CarrierChip
                      carrierId={client.recommendedCarrierId}
                      product={client.recommendedProduct}
                    />
                    {client.pivotStep ? (
                      <span className="text-[12px] font-semibold text-[var(--text-secondary)]">
                        Pivot Ladder Step {client.pivotStep}/5
                      </span>
                    ) : null}
                  </div>
                ) : (
                  <p className="text-[13px] text-[var(--text-secondary)]">
                    No carrier walkthrough completed yet. Click “Re-run Guide” to match.
                  </p>
                )}
              </GlassCard>

              <GlassCard className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">Phone</p>
                  <p className="font-semibold mt-0.5">{client.phone || '—'}</p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">Email</p>
                  <p className="font-semibold mt-0.5 truncate">{client.email || '—'}</p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">Goal</p>
                  <p className="font-semibold mt-0.5">
                    {GOAL_OPTIONS.find((g) => g.id === client.goal)?.label || client.goal}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">Tobacco</p>
                  <p className="font-semibold mt-0.5 capitalize">{client.tobacco.replace('_', ' ')}</p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">Conditions</p>
                  <p className="font-medium mt-0.5">
                    {client.conditions.length > 0
                      ? client.conditions.map((id) => CONDITION_MAP.get(id)?.name || id).join(', ')
                      : 'None reported'}
                  </p>
                </div>
                <div>
                  <p className="text-[12px] font-semibold text-[var(--text-muted)]">Medications</p>
                  <p className="font-medium mt-0.5">
                    {client.medications.length > 0 ? client.medications.join(', ') : 'None listed'}
                  </p>
                </div>
              </GlassCard>

              <GlassCard className="p-4 flex flex-col gap-2">
                <label className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                  Client Notes
                </label>
                <textarea
                  rows={4}
                  className="glass-input resize-none"
                  value={client.notes}
                  onChange={(e) =>
                    onUpdate({ ...client, notes: e.target.value, updatedAt: new Date().toISOString() })
                  }
                  placeholder="Call highlights, family notes, best times to call..."
                />
              </GlassCard>

              {client.aiCalls && client.aiCalls.length > 0 ? (
                <div className="space-y-4">
                  {client.aiCalls.map((call) => (
                    <GlassCard key={call.id} className="p-4 space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                          AI Call · {new Date(call.createdAt).toLocaleString()} · {call.durationSec}s
                        </div>
                        <span className="inline-flex items-center rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2.5 py-0.5 text-[12px] font-semibold text-emerald-700 dark:text-emerald-300">
                          {call.sentiment}
                        </span>
                      </div>

                      <div className="rounded-2xl border border-[var(--glass-border-outer)] bg-[var(--bg-fill)] p-4">
                        <div className="mb-1 flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] dark:text-[var(--text-primary)]">
                          AI Call Summary
                        </div>
                        <p className="text-sm">{call.summary}</p>
                        {call.nextAction ? (
                          <div className="mt-2 text-xs font-medium opacity-80">
                            Next Action: {call.nextAction}
                          </div>
                        ) : null}
                      </div>

                      {call.transcript && call.transcript.length > 0 ? (
                        <div className="space-y-2">
                          <div className="text-[12px] font-bold uppercase tracking-wider opacity-60">
                            Transcript
                          </div>
                          <div className="max-h-72 space-y-2 overflow-y-auto pr-1">
                            {call.transcript.map((turn, idx) => (
                              <div
                                key={idx}
                                className={`rounded-xl px-3.5 py-2 text-xs ${
                                  turn.role === 'agent'
                                    ? 'bg-[var(--bg-fill)] text-slate-900 dark:text-white'
                                    : 'bg-black/5 text-slate-800 dark:bg-white/10 dark:text-white/90'
                                }`}
                              >
                                <div className="mb-0.5 text-[12px] font-semibold uppercase opacity-60">
                                  {turn.role === 'agent' ? 'AI Agent' : 'Client'}
                                </div>
                                {turn.text}
                              </div>
                            ))}
                          </div>
                        </div>
                      ) : null}
                    </GlassCard>
                  ))}
                </div>
              ) : null}

              <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                {client.stage === 'issued' ? (
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={chatCardSending}
                      onClick={async () => {
                        setChatCardSending(true);
                        try {
                          const r = await fetch('/api/chat/deal-card', {
                            method: 'POST',
                            credentials: 'include',
                            headers: { 'Content-Type': 'application/json' },
                            body: JSON.stringify({ clientId: client.id }),
                          });
                          const d = await r.json().catch(() => ({}));
                          if (!r.ok) {
                            throw new Error(
                              d.error || 'Could not share deal card to agency chat.'
                            );
                          }
                          onToast(
                            `Shared deal card to #${d.channelName || 'wins'}!`,
                            'Agency-only · Zero PII shared.',
                            'success'
                          );
                        } catch (err) {
                          onToast(
                            'Agency chat share failed',
                            err instanceof Error ? err.message : 'Requires an agency team.',
                            'warning'
                          );
                        } finally {
                          setChatCardSending(false);
                        }
                      }}
                      className="primary-glass-btn inline-flex items-center gap-2 rounded-full px-5 h-11 text-[13.5px] font-medium cursor-pointer disabled:opacity-55"
                    >
                      {chatCardSending ? 'Sharing…' : 'Share to Agency Chat'}
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const monthly = Number(client.policy?.monthlyPremium || client.monthlyBudget || 0);
                        setDiscordForm({
                          carrier: client.policy?.carrierId || client.recommendedCarrierId || 'Mutual of Omaha',
                          product: client.policy?.productName || client.recommendedProduct || 'Whole Life',
                          monthlyPremium: monthly ? String(monthly) : '',
                          status: 'Approved',
                          state: client.state || '',
                        });
                        setShowDiscordModal(true);
                      }}
                      className="glass-btn inline-flex items-center gap-2 rounded-full px-5 h-11 text-[13.5px] font-medium cursor-pointer"
                    >
                      Post Win to Discord
                    </button>
                  </div>
                ) : (
                  <span />
                )}
                <button
                  type="button"
                  onClick={() => {
                    if (window.confirm(`Delete ${client.name} from CRM?`)) onDelete();
                  }}
                  className="text-[12px] font-semibold text-rose-500 hover:underline inline-flex items-center gap-1 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" /> Delete Client
                </button>
              </div>

              {showDiscordModal ? (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/45 dark:bg-black/65 p-4 backdrop-blur-md">
                  <div className="w-full max-w-md rounded-3xl glass-elevated border border-[var(--glass-border-outer)] p-5 text-[var(--text-primary)] shadow-2xl">
                    <div className="mb-3 flex items-center justify-between">
                      <h3 className="text-base font-bold">Post Production Win to Discord</h3>
                      <button
                        type="button"
                        onClick={() => setShowDiscordModal(false)}
                        className="rounded-full bg-[var(--bg-fill)] px-2.5 py-1 text-xs text-[var(--text-secondary)] hover:bg-[var(--bg-fill-hover)] cursor-pointer"
                      >
                        ✕
                      </button>
                    </div>
                    <p className="mb-3 text-xs text-[var(--text-muted)]">
                      Client-safe card for <strong>Vithena Financial</strong> — zero PII is sent.
                    </p>
                    <div className="space-y-2.5 text-xs">
                      <div className="grid grid-cols-2 gap-2">
                        <div>
                          <label className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]">Carrier</label>
                          <input
                            value={discordForm.carrier}
                            onChange={(e) => setDiscordForm((f) => ({ ...f, carrier: e.target.value }))}
                            className="glass-input !rounded-xl !px-3 !py-2 !text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]">Product</label>
                          <input
                            value={discordForm.product}
                            onChange={(e) => setDiscordForm((f) => ({ ...f, product: e.target.value }))}
                            className="glass-input !rounded-xl !px-3 !py-2 !text-xs"
                          />
                        </div>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div>
                          <label className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]">Monthly ($)</label>
                          <input
                            type="number"
                            value={discordForm.monthlyPremium}
                            onChange={(e) => setDiscordForm((f) => ({ ...f, monthlyPremium: e.target.value }))}
                            className="glass-input !rounded-xl !px-3 !py-2 !text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]">Status</label>
                          <select
                            value={discordForm.status}
                            onChange={(e) => setDiscordForm((f) => ({ ...f, status: e.target.value }))}
                            className="glass-input !rounded-xl !px-2 !py-2 !text-xs"
                          >
                            <option value="Approved">Approved</option>
                            <option value="Submitted">Submitted</option>
                            <option value="Pending UW">Pending UW</option>
                          </select>
                        </div>
                        <div>
                          <label className="mb-1 block text-[12px] font-semibold text-[var(--text-secondary)]">State</label>
                          <input
                            value={discordForm.state}
                            onChange={(e) => setDiscordForm((f) => ({ ...f, state: e.target.value.toUpperCase().slice(0, 2) }))}
                            placeholder="MD"
                            className="glass-input !rounded-xl !px-3 !py-2 !text-xs"
                          />
                        </div>
                      </div>
                      <div className="rounded-xl border border-[var(--status-ok-border)] bg-[var(--status-ok-bg)] px-3 py-2 text-[var(--status-ok)] font-semibold">
                        Annualized Premium (AP): ${Math.round((Number(discordForm.monthlyPremium) || 0) * 12).toLocaleString()}
                      </div>
                    </div>
                    <div className="mt-4 flex justify-end gap-2">
                      <button
                        type="button"
                        onClick={() => setShowDiscordModal(false)}
                        className="glass-btn rounded-full px-4 py-2 text-xs font-semibold cursor-pointer"
                      >
                        Cancel
                      </button>
                      <button
                        type="button"
                        disabled={discordSending}
                        onClick={async () => {
                          setDiscordSending(true);
                          const monthly = Number(discordForm.monthlyPremium) || 0;
                          try {
                            const r = await fetch('/api/discord/submit-policy', {
                              method: 'POST',
                              credentials: 'include',
                              headers: { 'Content-Type': 'application/json' },
                              body: JSON.stringify({
                                carrier: discordForm.carrier || 'TBD',
                                product: discordForm.product || 'Whole Life',
                                monthlyPremium: monthly,
                                annualizedPremium: monthly * 12,
                                status: discordForm.status,
                                state: discordForm.state || '—',
                              }),
                            });
                            const d = await r.json().catch(() => ({}));
                            if (!r.ok) throw new Error(d.error || 'Could not post to Discord.');
                            setShowDiscordModal(false);
                            onToast('Posted win to Discord!', `${discordForm.carrier} · $${Math.round(monthly * 12).toLocaleString()} AP`, 'success');
                          } catch (err) {
                            onToast('Discord post failed', err instanceof Error ? err.message : 'Check webhook config.', 'danger');
                          } finally {
                            setDiscordSending(false);
                          }
                        }}
                        className="primary-glass-btn rounded-full px-5 py-2 text-xs font-bold cursor-pointer disabled:opacity-50"
                      >
                        {discordSending ? 'Posting…' : 'Post to Discord'}
                      </button>
                    </div>
                  </div>
                </div>
              ) : null}
            </>
          ) : null}

          {tab === 'contract' ? (
            <div className="flex flex-col gap-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-[14.5px] font-bold flex items-center gap-1.5">
                    <FileText className="w-4 h-4 text-[var(--accent)]" />
                    Contract-Ready e-App Copy Sheet
                  </h3>
                  <p className="text-[12px] text-[var(--text-muted)]">
                    Tap any copy button to paste straight into Mutual of Omaha, Americo, Transamerica, or Corebridge e-apps.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={copyAllPacket}
                  className="primary-glass-btn rounded-full px-3.5 py-1.5 text-[12px] font-semibold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ClipboardCopy className="w-3.5 h-3.5" /> Copy All
                </button>
              </div>

              <div className="rounded-2xl p-3 bg-amber-500/10 border border-amber-500/25 text-[12px] text-[var(--text-secondary)]">
                Security tip: Only store the last 4 digits or a hint here. Never save full SSNs or full bank account numbers in browser storage.
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                {(
                  [
                    ['fullName', 'Full Legal Name'],
                    ['dob', 'Date of Birth'],
                    ['phone', 'Phone Number'],
                    ['email', 'Email Address'],
                    ['address', 'Street Address'],
                    ['cityStateZip', 'City, State, ZIP'],
                    ['heightWeight', 'Height / Weight'],
                    ['tobaccoStatus', 'Tobacco Status'],
                    ['ssnLast4', 'SSN (Last 4 Only)'],
                    ['draftDate', 'Preferred Draft Date'],
                    ['primaryBeneficiary', 'Primary Beneficiary'],
                    ['beneficiaryRelation', 'Relationship'],
                    ['contingentBeneficiary', 'Contingent Beneficiary'],
                    ['bankName', 'Bank Name'],
                    ['routingHint', 'Routing Hint (Last 4)'],
                    ['recommendedCarrier', 'Target Carrier'],
                    ['recommendedProduct', 'Target Product'],
                    ['coverageAmount', 'Coverage Amount'],
                  ] as Array<[keyof ContractPacket, string]>
                ).map(([field, label]) => (
                  <div key={field} className="glass-subtle rounded-xl p-2.5 flex flex-col gap-1">
                    <div className="flex items-center justify-between gap-2">
                      <label className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                        {label}
                      </label>
                      <button
                        type="button"
                        onClick={() => copyValue(field, label, contract[field] || '')}
                        className="text-[12px] font-semibold text-[var(--accent)] hover:underline inline-flex items-center gap-0.5 cursor-pointer"
                      >
                        {copiedKey === field ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-500" /> Copied
                          </>
                        ) : (
                          <>
                            <ClipboardCopy className="w-3 h-3" /> Copy
                          </>
                        )}
                      </button>
                    </div>
                    <input
                      className="bg-transparent text-[13px] font-medium outline-none text-[var(--text-primary)] placeholder:text-[var(--text-muted)]"
                      value={contract[field] || ''}
                      placeholder="Tap to enter..."
                      onChange={(e) => updateContract(field, e.target.value)}
                    />
                  </div>
                ))}
              </div>

              <div className="glass-subtle rounded-xl p-3 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Health Summary (e-App Prep)
                  </label>
                  <button
                    type="button"
                    onClick={() => copyValue('healthSummary', 'Health Summary', contract.healthSummary)}
                    className="text-[12px] font-semibold text-[var(--accent)] cursor-pointer"
                  >
                    Copy
                  </button>
                </div>
                <textarea
                  rows={2}
                  className="bg-transparent text-[13px] outline-none resize-none text-[var(--text-primary)]"
                  value={contract.healthSummary}
                  onChange={(e) => updateContract('healthSummary', e.target.value)}
                />
              </div>

              <div className="glass-subtle rounded-xl p-3 flex flex-col gap-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-[12px] font-bold uppercase tracking-wider text-[var(--text-muted)]">
                    Medications List
                  </label>
                  <button
                    type="button"
                    onClick={() => copyValue('medicationsList', 'Medications', contract.medicationsList)}
                    className="text-[12px] font-semibold text-[var(--accent)] cursor-pointer"
                  >
                    Copy
                  </button>
                </div>
                <textarea
                  rows={2}
                  className="bg-transparent text-[13px] outline-none resize-none text-[var(--text-primary)]"
                  value={contract.medicationsList}
                  onChange={(e) => updateContract('medicationsList', e.target.value)}
                />
              </div>
            </div>
          ) : null}

          {tab === 'policy' ? (
            <div className="flex flex-col gap-4">
              <GlassCard className="p-4 grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Carrier
                  </label>
                  <select
                    className="glass-input"
                    value={policy.carrierId}
                    onChange={(e) => updatePolicy({ carrierId: e.target.value as CarrierId })}
                  >
                    {CARRIER_ORDER.map((id) => (
                      <option key={id} value={id}>
                        {CARRIERS[id].name}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Policy Status
                  </label>
                  <select
                    className="glass-input"
                    value={policy.status}
                    onChange={(e) =>
                      updatePolicy({ status: e.target.value as PolicyRecord['status'] })
                    }
                  >
                    <option value="quoting">Quoting</option>
                    <option value="submitted">App Submitted</option>
                    <option value="pending_uw">Pending Underwriting</option>
                    <option value="approved">Approved</option>
                    <option value="issued">Issued / In Force</option>
                    <option value="declined">Declined (Pivot)</option>
                    <option value="lapsed">Lapsed</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Product Name
                  </label>
                  <input
                    className="glass-input"
                    value={policy.productName}
                    onChange={(e) => updatePolicy({ productName: e.target.value })}
                    placeholder="e.g., Living Promise Level"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Policy Number
                  </label>
                  <input
                    className="glass-input"
                    value={policy.policyNumber}
                    onChange={(e) => updatePolicy({ policyNumber: e.target.value })}
                    placeholder="e.g., MOO-123456"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Coverage Amount ($)
                  </label>
                  <input
                    type="number"
                    className="glass-input"
                    value={policy.coverageAmount}
                    onChange={(e) =>
                      updatePolicy({ coverageAmount: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Quoted Monthly Premium ($)
                  </label>
                  <input
                    type="number"
                    className="glass-input"
                    value={policy.monthlyPremium || ''}
                    placeholder="Enter quote from carrier tool"
                    onChange={(e) =>
                      updatePolicy({ monthlyPremium: Number(e.target.value) || 0 })
                    }
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Draft Day
                  </label>
                  <input
                    className="glass-input"
                    value={policy.draftDay}
                    onChange={(e) => updatePolicy({ draftDay: e.target.value })}
                    placeholder="e.g., 3rd of month"
                  />
                </div>
                <div>
                  <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1">
                    Effective Date
                  </label>
                  <input
                    type="date"
                    className="glass-input"
                    value={policy.effectiveDate}
                    onChange={(e) => updatePolicy({ effectiveDate: e.target.value })}
                  />
                </div>
              </GlassCard>

              <GlassCard className="p-4">
                <label className="block text-[12px] font-bold uppercase text-[var(--text-muted)] mb-1" htmlFor="issued-paid-date">Issued &amp; paid date</label>
                <input id="issued-paid-date" type="date" className="glass-input" value={policy.issuedPaidDate || ''} onChange={e => updatePolicy({ issuedPaidDate: e.target.value })} />
                <p className="text-xs text-[var(--text-muted)] mt-2">Set this when issue and initial payment are confirmed. Social Media uses this date to calculate daily production for issued policies.</p>
              </GlassCard>

              <GlassCard variant="strong" className="p-4 flex items-center justify-between">
                <div>
                  <p className="text-[12px] font-bold uppercase text-[var(--text-muted)]">
                    Annualized Premium (AP = Monthly × 12)
                  </p>
                  <p className="text-2xl font-bold mt-0.5">
                    {formatCurrency((policy.monthlyPremium || 0) * 12)}
                  </p>
                </div>
                <span className="text-[12px] text-[var(--text-muted)]">
                  No rate table in PDF — enter quoted rate.
                </span>
              </GlassCard>
            </div>
          ) : null}

          {tab === 'messages' ? (
            <ClientMessagesPanel
              client={client}
              policy={policy}
              agentName={agentName}
              onToast={onToast}
            />
          ) : null}

          {tab === 'timeline' ? (
            <div className="flex flex-col gap-4">
              {/* Quick add reminder */}
              <form onSubmit={addQuickTask} className="glass-subtle rounded-2xl p-3.5 flex flex-col gap-2">
                <p className="text-[12px] font-bold flex items-center gap-1.5">
                  <CalendarClock className="w-3.5 h-3.5 text-[var(--accent)]" />
                  Set Follow-Up Reminder
                </p>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    className="glass-input flex-1"
                    placeholder="e.g., Call to verify Social Security draft..."
                    value={quickTaskTitle}
                    onChange={(e) => setQuickTaskTitle(e.target.value)}
                  />
                  <input
                    type="date"
                    className="glass-input sm:w-[145px]"
                    value={quickTaskDate}
                    onChange={(e) => setQuickTaskDate(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="primary-glass-btn rounded-xl px-3.5 py-2 text-[12.5px] font-semibold cursor-pointer shrink-0"
                  >
                    <Plus className="w-4 h-4 inline mr-1" /> Add
                  </button>
                </div>
                {tasks.length > 0 ? (
                  <div className="flex flex-col gap-1.5 pt-2">
                    {tasks.map((t) => (
                      <div
                        key={t.id}
                        className="flex items-center gap-2 text-[12.5px] py-1 border-t border-[var(--divider)]"
                      >
                        <button
                          type="button"
                          onClick={() => onToggleTask(t.id)}
                          className="cursor-pointer shrink-0"
                        >
                          <CheckCircle2
                            className={`w-4 h-4 ${t.completed ? 'text-emerald-500' : 'text-[var(--text-muted)]'}`}
                          />
                        </button>
                        <span className={`flex-1 ${t.completed ? 'line-through opacity-55' : ''}`}>
                          {t.title}
                        </span>
                        <span className="text-[12px] text-[var(--text-muted)]">{t.dueDate}</span>
                      </div>
                    ))}
                  </div>
                ) : null}
              </form>

              {/* Log Call / Note / SMS */}
              <form onSubmit={logActivity} className="glass-subtle rounded-2xl p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[12px] font-bold">Log Activity</p>
                  <div className="flex gap-1">
                    {(['call', 'sms', 'email', 'note'] as const).map((t) => (
                      <button
                        key={t}
                        type="button"
                        onClick={() => setNoteType(t)}
                        className={`rounded-full px-2.5 py-0.5 text-[12px] font-semibold uppercase cursor-pointer ${
                          noteType === t ? 'bg-[var(--accent)] text-[var(--accent-fg)]' : 'bg-black/5 dark:bg-white/10'
                        }`}
                      >
                        {t}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="flex gap-2">
                  <input
                    className="glass-input flex-1"
                    placeholder={`Log a ${noteType}...`}
                    value={noteInput}
                    onChange={(e) => setNoteInput(e.target.value)}
                  />
                  <button
                    type="submit"
                    className="glass-btn rounded-xl px-4 py-2 text-[12.5px] font-semibold cursor-pointer"
                  >
                    Log
                  </button>
                </div>
              </form>

              {/* Activity Timeline */}
              <div className="flex flex-col gap-2">
                {client.activity.map((a) => (
                  <div key={a.id} className="glass-subtle rounded-2xl p-3 flex items-start gap-3">
                    <span className="text-[12px] font-bold uppercase px-2 py-0.5 rounded-full bg-[var(--accent-soft)] text-[var(--accent)] shrink-0 mt-0.5">
                      {a.type}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="text-[13px] leading-snug">{a.text}</p>
                      <p className="text-[12px] text-[var(--text-muted)] mt-1">
                        {new Date(a.timestamp).toLocaleString()}
                      </p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      </div>
    </div>,
    document.body
  );
}

function NewClientModal({
  defaultStage,
  onClose,
  onCreate,
}: {
  defaultStage: PipelineStage;
  onClose: () => void;
  onCreate: (c: CrmClient) => void;
}) {
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [email, setEmail] = useState('');
  const [state, setState] = useState('TX');
  const [age, setAge] = useState(55);
  const [source, setSource] = useState('Inbound Call');
  const [goal, setGoal] = useState<CrmClient['goal']>('final_expense');
  const [coverageAmount, setCoverageAmount] = useState(15000);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    const now = new Date().toISOString();
    onCreate({
      id: uid('client'),
      name: name.trim(),
      phone: phone.trim(),
      email: email.trim(),
      city: '',
      state,
      address: '',
      dob: '',
      age: Number(age) || 55,
      gender: 'female',
      tobacco: 'non_smoker',
      goal,
      stage: defaultStage,
      source,
      tags: [],
      coverageAmount: Number(coverageAmount) || 15000,
      monthlyBudget: 85,
      conditions: [],
      followUpAnswers: {},
      medications: [],
      contract: { fullName: name.trim(), phone: phone.trim(), email: email.trim(), age: String(age) },
      notes: '',
      activity: [{ id: uid('act'), type: 'note', text: `Created client profile (${source}).`, timestamp: now }],
      createdAt: now,
      updatedAt: now,
    });
  };

  return (
    <div className="fixed inset-0 z-[80] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/35 dark:bg-black/60 backdrop-blur-sm" onClick={onClose} />
      <form
        onSubmit={submit}
        className="relative z-10 w-full max-w-[460px] glass-elevated rounded-[28px] p-6 flex flex-col gap-4 animate-in"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-lg font-bold flex items-center gap-2">
            <UserPlus className="w-5 h-5 text-[var(--accent)]" /> Add New Client
          </h3>
          <button type="button" onClick={onClose} className="glass-btn rounded-full p-1.5 cursor-pointer">
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="sm:col-span-2">
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Full Name *
            </label>
            <input
              required
              autoFocus
              className="glass-input"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g., Anthony Morales"
            />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">Phone</label>
            <input className="glass-input" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="(555) 555-0100" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">Email</label>
            <input className="glass-input" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="email@example.com" />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">Age</label>
            <input type="number" className="glass-input" value={age} onChange={(e) => setAge(Number(e.target.value))} />
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">State</label>
            <select className="glass-input" value={state} onChange={(e) => setState(e.target.value)}>
              {US_STATES.map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">Goal</label>
            <select
              className="glass-input"
              value={goal}
              onChange={(e) => setGoal(e.target.value as CrmClient['goal'])}
            >
              {GOAL_OPTIONS.map((g) => (
                <option key={g.id} value={g.id}>{g.shortLabel}</option>
              ))}
            </select>
          </div>
          <div>
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">
              Target Coverage ($)
            </label>
            <input
              type="number"
              className="glass-input"
              value={coverageAmount}
              onChange={(e) => setCoverageAmount(Number(e.target.value))}
            />
          </div>
          <div className="sm:col-span-2">
            <label className="block text-[12px] font-semibold text-[var(--text-secondary)] mb-1">Lead Source</label>
            <input className="glass-input" value={source} onChange={(e) => setSource(e.target.value)} />
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-1">
          <button type="button" onClick={onClose} className="glass-btn rounded-full px-4 py-2 text-[13px] font-semibold cursor-pointer">
            Cancel
          </button>
          <button type="submit" className="primary-glass-btn rounded-full px-5 py-2 text-[13px] font-semibold cursor-pointer">
            Save Client
          </button>
        </div>
      </form>
    </div>
  );
}
