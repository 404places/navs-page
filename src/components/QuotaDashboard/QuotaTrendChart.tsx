"use client";

import { useMemo, useState } from "react";
import type { QuotaGroupSnapshot, QuotaHistoryPoint } from "@/lib/quota";

type TimeRangeKey = "24h" | "3d" | "7d";

const RANGE_CONFIG: Record<TimeRangeKey, { label: string; ms: number }> = {
  "24h": { label: "24 小时", ms: 24 * 60 * 60 * 1000 },
  "3d": { label: "3 天", ms: 3 * 24 * 60 * 60 * 1000 },
  "7d": { label: "7 天", ms: 7 * 24 * 60 * 60 * 1000 },
};

interface QuotaTrendChartProps {
  history: QuotaHistoryPoint[];
  groups: QuotaGroupSnapshot[];
  nowMs: number;
}

interface ChartPoint {
  tsMs: number;
  tsIso: string;
  p5h?: number;
  pWeekly?: number;
}

function formatAxisTick(tsMs: number, range: TimeRangeKey): string {
  const d = new Date(tsMs);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  if (range === "24h") return `${hh}:${min}`;
  return `${mm}/${dd}`;
}

function formatFullTime(tsMs: number): string {
  const d = new Date(tsMs);
  const mm = String(d.getMonth() + 1).padStart(2, "0");
  const dd = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const min = String(d.getMinutes()).padStart(2, "0");
  return `${mm}-${dd} ${hh}:${min}`;
}

export default function QuotaTrendChart({
  history,
  groups,
  nowMs,
}: QuotaTrendChartProps) {
  const [range, setRange] = useState<TimeRangeKey>("7d");
  const [selectedGroupId, setSelectedGroupId] = useState<string>("");
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);

  const availableGroups = useMemo(() => {
    const map = new Map<string, string>();
    for (const g of groups) {
      map.set(g.id, g.name);
    }
    for (const pt of history) {
      for (const gid of Object.keys(pt.groups)) {
        if (!map.has(gid)) {
          map.set(gid, gid);
        }
      }
    }
    return Array.from(map.entries()).map(([id, name]) => ({ id, name }));
  }, [groups, history]);

  const activeGroupId =
    selectedGroupId && availableGroups.some((g) => g.id === selectedGroupId)
      ? selectedGroupId
      : (availableGroups[0]?.id ?? "");

  const rangeMs = RANGE_CONFIG[range].ms;
  const startMs = nowMs - rangeMs;

  const seriesPoints = useMemo<ChartPoint[]>(() => {
    if (!activeGroupId) return [];
    const pts: ChartPoint[] = [];
    for (const item of history) {
      const tsMs = Date.parse(item.ts);
      if (!Number.isFinite(tsMs) || tsMs < startMs || tsMs > nowMs + 60_000) continue;
      const groupVal = item.groups[activeGroupId];
      if (!groupVal) continue;
      if (typeof groupVal.p5h !== "number" && typeof groupVal.pWeekly !== "number") continue;
      pts.push({
        tsMs,
        tsIso: item.ts,
        p5h: groupVal.p5h,
        pWeekly: groupVal.pWeekly,
      });
    }
    pts.sort((a, b) => a.tsMs - b.tsMs);
    return pts;
  }, [activeGroupId, history, nowMs, startMs]);

  const width = 760;
  const height = 240;
  const padLeft = 42;
  const padRight = 18;
  const padTop = 18;
  const padBottom = 32;
  const plotW = width - padLeft - padRight;
  const plotH = height - padTop - padBottom;

  const xOf = (tsMs: number): number => {
    const ratio = Math.max(0, Math.min(1, (tsMs - startMs) / Math.max(1, rangeMs)));
    return padLeft + ratio * plotW;
  };

  const yOf = (percent: number): number => {
    const clamped = Math.max(0, Math.min(100, percent));
    return padTop + ((100 - clamped) / 100) * plotH;
  };

  const buildPath = (key: "p5h" | "pWeekly"): string => {
    const valid = seriesPoints.filter((p) => typeof p[key] === "number");
    if (valid.length === 0) return "";
    return valid
      .map((pt, idx) => {
        const x = xOf(pt.tsMs).toFixed(1);
        const y = yOf(pt[key] as number).toFixed(1);
        return `${idx === 0 ? "M" : "L"}${x},${y}`;
      })
      .join(" ");
  };

  const buildAreaPath = (key: "p5h" | "pWeekly"): string => {
    const valid = seriesPoints.filter((p) => typeof p[key] === "number");
    if (valid.length < 2) return "";
    const line = valid
      .map((pt, idx) => {
        const x = xOf(pt.tsMs).toFixed(1);
        const y = yOf(pt[key] as number).toFixed(1);
        return `${idx === 0 ? "M" : "L"}${x},${y}`;
      })
      .join(" ");
    const firstX = xOf(valid[0].tsMs).toFixed(1);
    const lastX = xOf(valid[valid.length - 1].tsMs).toFixed(1);
    const baseY = (padTop + plotH).toFixed(1);
    return `${line} L${lastX},${baseY} L${firstX},${baseY} Z`;
  };

  const path5h = buildPath("p5h");
  const area5h = buildAreaPath("p5h");
  const pathWeekly = buildPath("pWeekly");

  const has5h = seriesPoints.some((p) => typeof p.p5h === "number");
  const hasWeekly = seriesPoints.some((p) => typeof p.pWeekly === "number");

  const xTicks = useMemo(() => {
    const count = 4;
    const ticks: { x: number; label: string }[] = [];
    for (let i = 0; i <= count; i++) {
      const t = startMs + (rangeMs * i) / count;
      ticks.push({
        x: padLeft + (plotW * i) / count,
        label: i === count ? "现在" : formatAxisTick(t, range),
      });
    }
    return ticks;
  }, [plotW, range, rangeMs, startMs]);

  const activePoint =
    hoverIdx !== null && seriesPoints[hoverIdx]
      ? seriesPoints[hoverIdx]
      : seriesPoints[seriesPoints.length - 1] ?? null;

  const handlePointerMove = (clientX: number, rect: DOMRect) => {
    if (seriesPoints.length === 0 || rect.width <= 0) return;
    const relX = ((clientX - rect.left) / rect.width) * width;
    let nearestIndex = 0;
    let nearestDist = Infinity;
    for (let i = 0; i < seriesPoints.length; i++) {
      const dist = Math.abs(xOf(seriesPoints[i].tsMs) - relX);
      if (dist < nearestDist) {
        nearestDist = dist;
        nearestIndex = i;
      }
    }
    setHoverIdx(nearestIndex);
  };

  return (
    <section
      className="rounded-2xl p-5 sm:p-6"
      style={{
        background: "var(--bg-card)",
        border: "1px solid var(--border-card)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      {/* Top controls */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 mb-4" style={{ borderBottom: "1px solid var(--border-color)" }}>
        <div>
          <h2 className="text-base font-semibold tracking-tight" style={{ color: "var(--text-heading)" }}>
            近 7 天消耗趋势
          </h2>
          <p className="text-xs mt-0.5" style={{ color: "var(--text-secondary)" }}>
            仅保留最近 7 天采样，自动丢弃更早记录
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {availableGroups.length > 1 && (
            <div
              className="inline-flex rounded-lg p-0.5"
              style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
            >
              {availableGroups.map((g) => {
                const active = g.id === activeGroupId;
                return (
                  <button
                    key={g.id}
                    type="button"
                    onClick={() => {
                      setSelectedGroupId(g.id);
                      setHoverIdx(null);
                    }}
                    className="px-2.5 py-1 text-xs font-medium rounded-md transition-colors"
                    style={
                      active
                        ? { background: "var(--bg-card-hover)", color: "var(--text-heading)", boxShadow: "var(--shadow-card)" }
                        : { color: "var(--text-secondary)" }
                    }
                  >
                    {g.name}
                  </button>
                );
              })}
            </div>
          )}

          <div
            className="inline-flex rounded-lg p-0.5"
            style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
          >
            {(Object.keys(RANGE_CONFIG) as TimeRangeKey[]).map((key) => {
              const active = range === key;
              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => {
                    setRange(key);
                    setHoverIdx(null);
                  }}
                  className="px-2.5 py-1 text-xs font-medium rounded-md transition-colors"
                  style={
                    active
                      ? { background: "var(--bg-card-hover)", color: "var(--text-heading)", boxShadow: "var(--shadow-card)" }
                      : { color: "var(--text-secondary)" }
                  }
                >
                  {RANGE_CONFIG[key].label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Live readout bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 mb-3 text-xs">
        <div className="flex flex-wrap items-center gap-4">
          {has5h && (
            <div className="flex items-center gap-1.5">
              <span className="inline-block w-3 h-0.5 rounded-full" style={{ background: "var(--quota-ok)" }} />
              <span style={{ color: "var(--text-secondary)" }}>5 小时限额</span>
              {activePoint && typeof activePoint.p5h === "number" && (
                <span className="font-mono font-semibold tabular-nums" style={{ color: "var(--text-heading)" }}>
                  {activePoint.p5h.toFixed(1)}%
                </span>
              )}
            </div>
          )}
          {hasWeekly && (
            <div className="flex items-center gap-1.5">
              <span
                className="inline-block w-3 h-0.5 rounded-full"
                style={{
                  background: "var(--quota-weekly)",
                  borderBottom: "1px dashed var(--quota-weekly)",
                }}
              />
              <span style={{ color: "var(--text-secondary)" }}>周限额</span>
              {activePoint && typeof activePoint.pWeekly === "number" && (
                <span className="font-mono font-semibold tabular-nums" style={{ color: "var(--text-heading)" }}>
                  {activePoint.pWeekly.toFixed(1)}%
                </span>
              )}
            </div>
          )}
        </div>

        <div className="font-mono tabular-nums" style={{ color: "var(--text-tertiary)" }}>
          {activePoint
            ? `${hoverIdx !== null ? "选中" : "最新"} ${formatFullTime(activePoint.tsMs)} · ${seriesPoints.length} 个点`
            : "当前时间范围暂无采样"}
        </div>
      </div>

      {/* SVG Canvas */}
      {seriesPoints.length === 0 ? (
        <div
          className="h-48 rounded-xl flex flex-col items-center justify-center text-center px-4"
          style={{ background: "var(--quota-surface-subtle)", border: "1px dashed var(--border-color)" }}
        >
          <p className="text-sm font-medium" style={{ color: "var(--text-secondary)" }}>
            该时间范围内还没有趋势数据
          </p>
          <p className="text-xs mt-1" style={{ color: "var(--text-tertiary)" }}>
            本机同步超过 2 次后，这里会自动绘出 5 小时波动与周限额斜率
          </p>
        </div>
      ) : (
        <div className="w-full overflow-hidden">
          <svg
            viewBox={`0 0 ${width} ${height}`}
            className="w-full h-auto select-none touch-none"
            role="img"
            aria-label="Antigravity 7天额度趋势图"
            onMouseMove={(e) => handlePointerMove(e.clientX, e.currentTarget.getBoundingClientRect())}
            onMouseLeave={() => setHoverIdx(null)}
            onTouchMove={(e) => {
              const touch = e.touches[0];
              if (touch) handlePointerMove(touch.clientX, e.currentTarget.getBoundingClientRect());
            }}
            onTouchEnd={() => setHoverIdx(null)}
          >
            <defs>
              <linearGradient id="quota5hArea" x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor="var(--quota-ok)" stopOpacity="0.18" />
                <stop offset="100%" stopColor="var(--quota-ok)" stopOpacity="0.01" />
              </linearGradient>
            </defs>

            {/* Horizontal grid lines */}
            {[0, 20, 50, 100].map((val) => {
              const y = yOf(val);
              return (
                <g key={val}>
                  <line
                    x1={padLeft}
                    y1={y}
                    x2={width - padRight}
                    y2={y}
                    stroke={val === 20 ? "var(--quota-danger)" : "var(--border-color)"}
                    strokeOpacity={val === 20 ? 0.35 : 0.7}
                    strokeDasharray={val === 0 ? undefined : "3 4"}
                    strokeWidth={1}
                  />
                  <text
                    x={padLeft - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize="10"
                    fill="var(--text-tertiary)"
                    className="font-mono"
                  >
                    {val}%
                  </text>
                </g>
              );
            })}

            {/* X axis ticks */}
            {xTicks.map((tick, idx) => (
              <text
                key={idx}
                x={tick.x}
                y={height - 10}
                textAnchor={idx === 0 ? "start" : idx === xTicks.length - 1 ? "end" : "middle"}
                fontSize="10"
                fill="var(--text-tertiary)"
                className="font-mono"
              >
                {tick.label}
              </text>
            ))}

            {/* 5h filled area */}
            {area5h && <path d={area5h} fill="url(#quota5hArea)" />}

            {/* Weekly curve */}
            {pathWeekly && (
              <path
                d={pathWeekly}
                fill="none"
                stroke="var(--quota-weekly)"
                strokeWidth="2"
                strokeDasharray="6 3"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* 5h curve */}
            {path5h && (
              <path
                d={path5h}
                fill="none"
                stroke="var(--quota-ok)"
                strokeWidth="2.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            )}

            {/* Single-point markers when only 1 sample exists */}
            {seriesPoints.length === 1 && (
              <>
                {typeof seriesPoints[0].p5h === "number" && (
                  <circle
                    cx={xOf(seriesPoints[0].tsMs)}
                    cy={yOf(seriesPoints[0].p5h)}
                    r="4"
                    fill="var(--quota-ok)"
                  />
                )}
                {typeof seriesPoints[0].pWeekly === "number" && (
                  <circle
                    cx={xOf(seriesPoints[0].tsMs)}
                    cy={yOf(seriesPoints[0].pWeekly)}
                    r="4"
                    fill="var(--quota-weekly)"
                  />
                )}
              </>
            )}

            {/* Hover crosshair and highlighted nodes */}
            {hoverIdx !== null && seriesPoints[hoverIdx] && (
              <g>
                <line
                  x1={xOf(seriesPoints[hoverIdx].tsMs)}
                  y1={padTop}
                  x2={xOf(seriesPoints[hoverIdx].tsMs)}
                  y2={padTop + plotH}
                  stroke="var(--text-tertiary)"
                  strokeOpacity="0.45"
                  strokeDasharray="2 3"
                />
                {typeof seriesPoints[hoverIdx].pWeekly === "number" && (
                  <circle
                    cx={xOf(seriesPoints[hoverIdx].tsMs)}
                    cy={yOf(seriesPoints[hoverIdx].pWeekly as number)}
                    r="4.5"
                    fill="var(--bg-card)"
                    stroke="var(--quota-weekly)"
                    strokeWidth="2.25"
                  />
                )}
                {typeof seriesPoints[hoverIdx].p5h === "number" && (
                  <circle
                    cx={xOf(seriesPoints[hoverIdx].tsMs)}
                    cy={yOf(seriesPoints[hoverIdx].p5h as number)}
                    r="4.5"
                    fill="var(--bg-card)"
                    stroke="var(--quota-ok)"
                    strokeWidth="2.25"
                  />
                )}
              </g>
            )}
          </svg>
        </div>
      )}
    </section>
  );
}
