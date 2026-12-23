import { useState } from 'react';
import { CARRIERS, CARRIER_ORDER } from '../data/carriers';
import type { CarrierId } from '../types';

const AXES: Array<{ key: keyof (typeof CARRIERS)[CarrierId]['fitScores']; label: string }> = [
  { key: 'finalExpense', label: 'Final Expense' },
  { key: 'mortgageProtection', label: 'Mortgage Prot.' },
  { key: 'term', label: 'Term' },
  { key: 'iulCashValue', label: 'IUL / Cash Val.' },
  { key: 'noExamSpeed', label: 'No-Exam Speed' },
  { key: 'livingBenefits', label: 'Living Benefits' },
];

export function RadarChart({ initialVisible }: { initialVisible?: CarrierId[] }) {
  const [visible, setVisible] = useState<Set<CarrierId>>(
    () => new Set(initialVisible || CARRIER_ORDER)
  );

  const toggle = (id: CarrierId) => {
    setVisible((prev) => {
      const next = new Set(prev);
      if (next.has(id) && next.size > 1) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const size = 340;
  const cx = size / 2;
  const cy = size / 2;
  const maxR = 112;
  const levels = [1, 2, 3, 4, 5];

  const pointFor = (axisIndex: number, value: number) => {
    const angle = (Math.PI * 2 * axisIndex) / AXES.length - Math.PI / 2;
    const r = (value / 5) * maxR;
    return { x: cx + r * Math.cos(angle), y: cy + r * Math.sin(angle) };
  };

  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex flex-wrap justify-center gap-2">
        {CARRIER_ORDER.map((id) => {
          const c = CARRIERS[id];
          const active = visible.has(id);
          return (
            <button
              key={id}
              type="button"
              onClick={() => toggle(id)}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-semibold transition-all cursor-pointer border ${
                active ? 'opacity-100 shadow-sm' : 'opacity-40'
              }`}
              style={{
                background: active ? c.accentSoft : 'transparent',
                borderColor: active ? `${c.accent}55` : 'var(--divider)',
                color: active ? c.accent : 'var(--text-muted)',
              }}
            >
              <span className="w-2.5 h-2.5 rounded-full" style={{ background: c.accent }} />
              {c.name}
            </button>
          );
        })}
      </div>

      <svg viewBox={`0 0 ${size} ${size}`} className="w-full max-w-[360px] h-auto overflow-visible">
        {levels.map((lvl) => {
          const pts = AXES.map((_, i) => {
            const p = pointFor(i, lvl);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(' ');
          return (
            <polygon
              key={lvl}
              points={pts}
              fill="none"
              stroke="currentColor"
              strokeOpacity={lvl === 5 ? 0.2 : 0.1}
              strokeWidth={1}
            />
          );
        })}

        {AXES.map((axis, i) => {
          const end = pointFor(i, 5);
          const labelPt = pointFor(i, 6.08);
          return (
            <g key={axis.key}>
              <line
                x1={cx}
                y1={cy}
                x2={end.x}
                y2={end.y}
                stroke="currentColor"
                strokeOpacity={0.12}
                strokeWidth={1}
              />
              <text
                x={labelPt.x}
                y={labelPt.y}
                textAnchor="middle"
                dominantBaseline="middle"
                fontSize={10.5}
                fontWeight={600}
                fill="currentColor"
                opacity={0.78}
              >
                {axis.label}
              </text>
            </g>
          );
        })}

        {levels.map((lvl) => (
          <text
            key={`lbl-${lvl}`}
            x={cx + 5}
            y={cy - (lvl / 5) * maxR + 3}
            fontSize={9}
            fill="currentColor"
            opacity={0.45}
          >
            {lvl}
          </text>
        ))}

        {CARRIER_ORDER.filter((id) => visible.has(id)).map((id) => {
          const c = CARRIERS[id];
          const pts = AXES.map((axis, i) => {
            const p = pointFor(i, c.fitScores[axis.key]);
            return `${p.x.toFixed(1)},${p.y.toFixed(1)}`;
          }).join(' ');
          return (
            <g key={id} style={{ transition: 'opacity 0.2s ease' }}>
              <polygon
                points={pts}
                fill={c.accent}
                fillOpacity={0.12}
                stroke={c.accent}
                strokeWidth={2.2}
                strokeLinejoin="round"
              />
              {AXES.map((axis, i) => {
                const p = pointFor(i, c.fitScores[axis.key]);
                return (
                  <circle
                    key={`${id}-${axis.key}`}
                    cx={p.x}
                    cy={p.y}
                    r={3.2}
                    fill={c.accent}
                    stroke="#ffffff"
                    strokeWidth={1.2}
                  />
                );
              })}
            </g>
          );
        })}
      </svg>

      <p className="text-[11px] text-[var(--text-muted)] text-center">
        Agency fit scores, 1 to 5 (Carrier Training Guide). Tap a carrier above to show or hide it.
      </p>
    </div>
  );
}
