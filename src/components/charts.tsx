import { regimeName } from '../features/replay/model';
import React, { useEffect, useId, useRef, useState } from 'react';
import { number } from '../lib/format';
import { CHART_COLORS } from '../styles/palette';
export { CHART_COLORS } from '../styles/palette';
import { Empty } from './ui';

export function Sparkline({ values, positive = true, color, height = 35, stretch }: { stretch?:boolean; values: number[]; positive?: boolean; color?: string; height?: number }) {
  const min = Math.min(...values), max = Math.max(...values);
  const points = values.map((v, i) => `${i / Math.max(1, values.length - 1) * 100},${height - 3 - (v - min) / (max - min || 1) * (height - 6)}`).join(' ');
  return <svg preserveAspectRatio={stretch?"none":undefined} className="sparkline" viewBox={`0 0 100 ${height}`} height={height} aria-hidden="true">
    <polyline vectorEffect={stretch?"non-scaling-stroke":undefined} points={points} stroke={color || (positive ? 'var(--positive)' : 'var(--negative)')} fill="none" strokeWidth="1.6" strokeLinejoin="round" strokeLinecap="round"/>
  </svg>;
}

export interface ChartSeries { name: string; values: number[]; color?: string; }

export function TimeChart({ labels, series, height = 248, unit = '%', area = true, zero = false, compact = false, states = [] }: {
  labels: string[]; series: ChartSeries[]; height?: number; unit?: string; area?: boolean; zero?: boolean; compact?: boolean;
  states?: {business_date:string; state_name:string; state_id:number}[];
}) {
  const outer = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(720);
  const [rawHover, setHover] = useState<number | null>(null);
  const hover = rawHover !== null && rawHover < labels.length ? rawHover : null;
  const gid = useId().replace(/:/g, '');
  useEffect(() => {
    const el = outer.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setWidth(Math.max(220, el.clientWidth)));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  const vals = series.flatMap(s => s.values).filter(Number.isFinite);
  if (!labels.length || !vals.length) return <Empty title="所选区间没有数据" description="选择至少包含两个工作日的时间范围。"/>;

  const multi = series.length > 1 && !compact;
  const left = 10;
  const right = multi ? 64 : compact ? 44 : 54;
  const top = 12;
  const bottom = 24;
  const w = Math.max(80, width - left - right);
  const h = Math.max(60, height - top - bottom);
  let min = Math.min(...vals, ...(zero ? [0] : []));
  let max = Math.max(...vals, ...(zero ? [0] : []));
  const pad = (max - min || 2) * 0.14;
  min -= pad;
  max += pad;
  const x = (i: number) => left + i / Math.max(1, labels.length - 1) * w;
  const y = (v: number) => top + (max - v) / (max - min || 1) * h;
  const regimeByDate = new Map(states.map(row => [row.business_date, row]));
  const lines = series.map((s, k) => ({
    ...s,
    color: s.color || CHART_COLORS[k % CHART_COLORS.length],
    path: s.values.map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(2)} ${y(v).toFixed(2)}`).join(' '),
  }));

  const bandCount = Math.min(5, Math.max(2, Math.floor(w / 95)));
  const endTags = multi ? (() => {
    const raw = lines
      .map(s => {
        const lastVal = [...s.values].reverse().find(Number.isFinite);
        return lastVal === undefined ? null : { name: s.name, color: s.color, value: lastVal, y: y(lastVal) };
      })
      .filter((item): item is { name: string; color: string; value: number; y: number } => item !== null)
      .sort((a, b) => a.y - b.y);
    const minGap = 16;
    for (let i = 1; i < raw.length; i++) {
      if (raw[i].y - raw[i - 1].y < minGap) raw[i].y = raw[i - 1].y + minGap;
    }
    const maxY = top + h - 7;
    if (raw.length && raw[raw.length - 1].y > maxY) {
      raw[raw.length - 1].y = maxY;
      for (let i = raw.length - 2; i >= 0; i--) {
        if (raw[i + 1].y - raw[i].y < minGap) raw[i].y = Math.max(top + 7, raw[i + 1].y - minGap);
      }
    }
    return raw;
  })() : [];

  const pointer = (e: React.PointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    setHover(Math.max(0, Math.min(labels.length - 1, Math.round(((e.clientX - rect.left) / rect.width * width - left) / w * (labels.length - 1)))));
  };

  const axisX = left + w;
  return <div ref={outer} className="time-chart" style={{ height }}>
    <svg width="100%" height={height} viewBox={`0 0 ${width} ${height}`} role="img"
      aria-label={`${series.map(s => s.name).join('、')}时间序列图；左右方向键查看数据`} tabIndex={0}
      onKeyDown={e => {
        if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
          e.preventDefault();
          setHover(i => Math.max(0, Math.min(labels.length - 1, (i ?? 0) + (e.key === 'ArrowRight' ? 1 : -1))));
        }
      }}
      onPointerMove={pointer} onPointerLeave={() => setHover(null)}>
      <defs>
        <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor={lines[0]?.color} stopOpacity="0.09"/>
          <stop offset="100%" stopColor={lines[0]?.color} stopOpacity="0"/>
        </linearGradient>
      </defs>
      {states.length === 0 && Array.from({ length: bandCount }, (_, idx) => idx % 2 === 1 ? (
        <rect key={idx} x={left + (w / bandCount) * idx} y={top} width={w / bandCount} height={h} fill="#f6f8fa"/>
      ) : null)}
      {Array.from({ length: 5 }, (_, i) => {
        const v = min + (max - min) * i / 4;
        const py = y(v);
        const collides = endTags.some(tag => Math.abs(tag.y - py) < 12);
        return <g key={i}>
          <line x1={left} y1={py} x2={axisX} y2={py} stroke="var(--grid)" strokeDasharray="2 3"/>
          {!collides && <text x={axisX + 6} y={py + 3.5} textAnchor="start" className="axis-label">
            {unit === '%' && v > 0 ? '+' : ''}{number(v, Math.abs(v) > 100 ? 0 : 1)}{unit === '%' ? '%' : ''}
          </text>}
        </g>;
      })}
      {min <= 0 && max >= 0 && (
        <line x1={left} y1={y(0)} x2={axisX} y2={y(0)} stroke="#7b8798" strokeWidth="1" strokeDasharray="2 2"/>
      )}
      <line x1={axisX} y1={top} x2={axisX} y2={top + h} stroke="#cfd6e0" strokeWidth="1"/>
      <line x1={left} y1={top + h} x2={axisX} y2={top + h} stroke="#cfd6e0" strokeWidth="1"/>
      {states.length > 0 && labels.map((date, i) => {
        const state = regimeByDate.get(date);
        if (!state) return null;
        const step = w / Math.max(1, labels.length - 1);
        const start = Math.max(left, x(i) - step / 2);
        return <rect key={date} x={start} y={top} width={Math.min(axisX, x(i) + step / 2) - start} height={h}
          fill={CHART_COLORS[state.state_id % CHART_COLORS.length]} opacity=".2"><title>{date} · {regimeName(state.state_name)}</title></rect>;
      })}
      {area && lines.length === 1 && lines[0] && (
        <path d={`${lines[0].path} L${x(labels.length - 1)} ${top + h} L${left} ${top + h} Z`} fill={`url(#${gid})`}/>
      )}
      {lines.map(s => (
        <path key={s.name} d={s.path} fill="none" stroke={s.color} strokeWidth={multi ? '1.65' : '1.85'} strokeLinejoin="round" strokeLinecap="round"/>
      ))}
      {endTags.map(tag => {
        const text = `${tag.value > 0 && unit === '%' ? '+' : ''}${number(tag.value, 2)}${unit === '%' ? '%' : ''}`;
        return <g key={tag.name} transform={`translate(${axisX + 3}, ${tag.y - 7.5})`}>
          <rect x="0" y="0" width={right - 6} height="15" rx="2" fill={tag.color}/>
          <text x={(right - 6) / 2} y="10.8" textAnchor="middle" fill="#ffffff" fontSize="9.5" fontWeight="700"
            style={{ fontVariantNumeric: 'tabular-nums' }}>{text}</text>
        </g>;
      })}
      {Array.from({ length: Math.min(width < 430 ? 4 : 6, labels.length) }, (_, i) => i).map((_, i, all) => {
        const j = Math.round(i / Math.max(1, all.length - 1) * (labels.length - 1));
        return <text key={i} x={x(j)} y={height - 5} textAnchor={i === 0 ? 'start' : i === all.length - 1 ? 'end' : 'middle'} className="axis-label">
          {labels[0]?.slice(0, 4) === labels.at(-1)?.slice(0, 4) ? labels[j]?.slice(5) : labels[j]}
        </text>;
      })}
      {hover !== null && <g>
        <line x1={x(hover)} x2={x(hover)} y1={top} y2={top + h} stroke="#64748b" strokeDasharray="3 2"/>
        {lines.map(s => Number.isFinite(s.values[hover]) && (
          <circle key={s.name} cx={x(hover)} cy={y(s.values[hover])} r="3.5" fill={s.color} stroke="white" strokeWidth="1.6"/>
        ))}
      </g>}
    </svg>
    <span className="sr-only" aria-live="polite" aria-atomic="true">
      {hover !== null ? `${labels[hover]}。${series.filter(s => Number.isFinite(s.values[hover])).map(s => `${s.name} ${number(s.values[hover], 2)}${unit}`).join("；")}` : ""}
    </span>
    {hover !== null && <div className="chart-tooltip" style={{ left: Math.min(Math.max(6, x(hover) + 12), width - 186), top: 14 }}>
      <strong>{labels[hover]} {regimeName(regimeByDate.get(labels[hover])?.state_name)}</strong>
      {lines.map(s => <div key={s.name}><span><i style={{ background: s.color }}/>{s.name}</span><b>{Number.isFinite(s.values[hover]) ? number(s.values[hover], 2) + unit : null}</b></div>)}
    </div>}
  </div>;
}
