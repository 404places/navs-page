"use client";

import {
  type QuotaAccountRecord,
  type QuotaGroupSnapshot,
  type QuotaWindowMetric,
  computeResetCountdown,
  formatRelativeTime,
  getLowestRemainingPercent,
} from "@/lib/quota";

export type QuotaDisplayMode = "donut" | "bars";

export function getHealthColor(percent: number, accentOverride?: string): string {
  if (percent < 20) return "var(--quota-danger)";
  if (percent < 50) return "var(--quota-warn)";
  return accentOverride ?? "var(--quota-ok)";
}

export function getAvatarMonogram(label: string, maskedEmail: string | null): string {
  if (maskedEmail && /^[a-z0-9]/i.test(maskedEmail)) {
    return maskedEmail.slice(0, 2).toUpperCase();
  }
  const trimmed = label.trim();
  if (!trimmed) return "AG";
  return trimmed.slice(0, 2).toUpperCase();
}

function formatResetClock(resetAt: string | null | undefined): string {
  if (!resetAt) return "";
  const d = new Date(resetAt);
  if (Number.isNaN(d.getTime())) return "";
  const now = new Date();
  const sameDay =
    d.getFullYear() === now.getFullYear() &&
    d.getMonth() === now.getMonth() &&
    d.getDate() === now.getDate();
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  if (sameDay) return `${hh}:${mm}`;
  const mon = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${mon}/${day} ${hh}:${mm}`;
}

function formatPercentText(val: number): string {
  return val % 1 === 0 ? `${val.toFixed(0)}%` : `${val.toFixed(1)}%`;
}

function CountdownCaption({
  metric,
  updatedAt,
  nowMs,
  centered = false,
}: {
  metric: QuotaWindowMetric;
  updatedAt: string;
  nowMs: number;
  centered?: boolean;
}) {
  const countdown = computeResetCountdown(
    metric.resetAt,
    updatedAt,
    nowMs,
    metric.remainingPercent,
  );
  const clock = formatResetClock(metric.resetAt);

  if (countdown.status === "idle_full") {
    return (
      <div
        className={`flex items-center gap-1.5 text-xs ${centered ? "justify-center" : "justify-between"}`}
        style={{ color: "var(--quota-ok)" }}
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--quota-ok)" }} />
          {countdown.label}
        </span>
      </div>
    );
  }

  if (countdown.status === "likely_reset") {
    return (
      <div
        className={`flex items-center gap-1.5 text-xs ${centered ? "justify-center" : "justify-between"}`}
        style={{ color: "var(--quota-ok)" }}
      >
        <span className="inline-flex items-center gap-1.5 font-medium">
          <span className="w-1.5 h-1.5 rounded-full" style={{ background: "var(--quota-ok)" }} />
          {countdown.label}，待同步确认
        </span>
      </div>
    );
  }

  return (
    <div
      className={`flex items-center gap-2 text-xs ${centered ? "justify-center" : "justify-between"}`}
    >
      <span className="font-mono tabular-nums" style={{ color: "var(--text-secondary)" }}>
        {countdown.label}
      </span>
      {clock && countdown.status === "active" && (
        <span className="font-mono tabular-nums" style={{ color: "var(--text-tertiary)" }}>
          {clock}
        </span>
      )}
    </div>
  );
}

function DonutMeterBlock({
  title,
  metric,
  updatedAt,
  nowMs,
  accentOverride,
}: {
  title: string;
  metric: QuotaWindowMetric | null | undefined;
  updatedAt: string;
  nowMs: number;
  accentOverride?: string;
}) {
  if (!metric) {
    return (
      <div
        className="rounded-xl p-5 flex flex-col items-center justify-center gap-2 text-center"
        style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
      >
        <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
          {title}
        </span>
        <span className="text-sm font-mono" style={{ color: "var(--text-tertiary)" }}>
          未上报
        </span>
      </div>
    );
  }

  const remaining = Math.max(0, Math.min(100, metric.remainingPercent));
  const used = Math.round((100 - remaining) * 10) / 10;
  const color = getHealthColor(remaining, accentOverride);

  const size = 132;
  const strokeWidth = 10;
  const radius = (size - strokeWidth) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - remaining / 100);

  return (
    <div
      className="rounded-xl p-4 sm:p-5 flex flex-col items-center gap-3"
      style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
    >
      <div className="w-full flex items-center justify-between text-xs">
        <span className="font-medium" style={{ color: "var(--text-secondary)" }}>
          {title}
        </span>
        <span className="font-mono tabular-nums" style={{ color: "var(--text-tertiary)" }}>
          已用 {formatPercentText(used)}
        </span>
      </div>

      {/* SVG Radial Donut Gauge */}
      <div className="relative flex items-center justify-center my-0.5">
        <svg
          width={size}
          height={size}
          viewBox={`0 0 ${size} ${size}`}
          role="img"
          aria-label={`${title} 剩余 ${formatPercentText(remaining)}`}
        >
          {/* Base ring */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke="var(--quota-track)"
            strokeWidth={strokeWidth}
          />
          {/* Subtle inner dial ring */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius - 10}
            fill="none"
            stroke="var(--border-color)"
            strokeOpacity="0.45"
            strokeWidth="1"
            strokeDasharray="2 4"
          />
          {/* Remaining arc */}
          <circle
            cx={size / 2}
            cy={size / 2}
            r={radius}
            fill="none"
            stroke={color}
            strokeWidth={strokeWidth}
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={dashOffset}
            transform={`rotate(-90 ${size / 2} ${size / 2})`}
            style={{ transition: "stroke-dashoffset 0.55s cubic-bezier(0.22, 1, 0.36, 1)" }}
          />
        </svg>

        <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none">
          <span
            className="text-2xl font-bold font-mono tabular-nums tracking-tight"
            style={{ color }}
          >
            {formatPercentText(remaining)}
          </span>
          <span className="text-[11px] mt-0.5" style={{ color: "var(--text-tertiary)" }}>
            剩余可用
          </span>
        </div>
      </div>

      <div className="w-full pt-1" style={{ borderTop: "1px solid var(--border-color)" }}>
        <CountdownCaption metric={metric} updatedAt={updatedAt} nowMs={nowMs} centered />
      </div>
    </div>
  );
}

function BarMeterBlock({
  title,
  metric,
  updatedAt,
  nowMs,
  accentOverride,
}: {
  title: string;
  metric: QuotaWindowMetric | null | undefined;
  updatedAt: string;
  nowMs: number;
  accentOverride?: string;
}) {
  if (!metric) {
    return (
      <div
        className="rounded-xl p-4 flex flex-col justify-between"
        style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
      >
        <div className="flex items-center justify-between">
          <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            {title}
          </span>
          <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
            未上报
          </span>
        </div>
        <div className="mt-4 text-sm font-mono" style={{ color: "var(--text-tertiary)" }}>
          --
        </div>
      </div>
    );
  }

  const remaining = Math.max(0, Math.min(100, metric.remainingPercent));
  const used = Math.round((100 - remaining) * 10) / 10;
  const meterColor = getHealthColor(remaining, accentOverride);

  return (
    <div
      className="rounded-xl p-4 flex flex-col justify-between gap-3"
      style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
    >
      <div className="flex items-baseline justify-between gap-2">
        <div className="flex flex-col">
          <span className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
            {title}
          </span>
          <span className="text-[11px] font-mono tabular-nums mt-0.5" style={{ color: "var(--text-tertiary)" }}>
            已消耗 {formatPercentText(used)}
          </span>
        </div>
        <span
          className="text-2xl sm:text-3xl font-bold font-mono tabular-nums tracking-tight"
          style={{ color: meterColor }}
        >
          {formatPercentText(remaining)}
        </span>
      </div>

      {/* Precision progress track with 20% and 50% ticks */}
      <div
        className="relative h-2.5 w-full rounded-full overflow-hidden"
        style={{ background: "var(--quota-track)" }}
        role="progressbar"
        aria-valuenow={remaining}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${title} 剩余额度`}
      >
        <div
          className="h-full rounded-full transition-all duration-500"
          style={{
            width: `${remaining}%`,
            background: meterColor,
          }}
        />
        <span
          className="absolute top-0 bottom-0 w-px opacity-30 pointer-events-none"
          style={{ left: "20%", background: "var(--text-primary)" }}
        />
        <span
          className="absolute top-0 bottom-0 w-px opacity-20 pointer-events-none"
          style={{ left: "50%", background: "var(--text-primary)" }}
        />
      </div>

      <CountdownCaption metric={metric} updatedAt={updatedAt} nowMs={nowMs} />
    </div>
  );
}

export function GroupQuotaCard({
  group,
  updatedAt,
  nowMs,
  mode,
}: {
  group: QuotaGroupSnapshot;
  updatedAt: string;
  nowMs: number;
  mode: QuotaDisplayMode;
}) {
  const has5h = Boolean(group.window5h);
  const hasWeekly = Boolean(group.weekly);
  const weeklyIsBottleneck =
    has5h &&
    hasWeekly &&
    (group.weekly?.remainingPercent ?? 100) < (group.window5h?.remainingPercent ?? 100) &&
    (group.weekly?.remainingPercent ?? 100) < 35;

  const Meter = mode === "donut" ? DonutMeterBlock : BarMeterBlock;

  return (
    <article
      className="rounded-2xl p-5 flex flex-col gap-4"
      style={{
        background: "var(--bg-card)",
        border: "1px solid var(--border-card)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="text-base font-semibold tracking-tight" style={{ color: "var(--text-heading)" }}>
            {group.name}
          </h3>
          {group.models && group.models.length > 0 && (
            <p className="text-xs mt-0.5" style={{ color: "var(--text-tertiary)" }}>
              {group.models.join(" / ")}
            </p>
          )}
        </div>
        {weeklyIsBottleneck && (
          <span
            className="text-xs font-medium px-2.5 py-1 rounded-full shrink-0"
            style={{
              color: "var(--quota-warn)",
              background: "var(--quota-surface-subtle)",
              border: "1px solid var(--border-color)",
            }}
          >
            受周限额约束
          </span>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
        <Meter
          title="5 小时滚动限额"
          metric={group.window5h ?? (!hasWeekly ? group.other : null)}
          updatedAt={updatedAt}
          nowMs={nowMs}
        />
        <Meter
          title="周限额"
          metric={group.weekly}
          updatedAt={updatedAt}
          nowMs={nowMs}
          accentOverride="var(--quota-weekly)"
        />
      </div>
    </article>
  );
}

/**
 * Compact multi-account comparison card rendered in "全部账号" overview mode.
 */
export function AccountOverviewCard({
  record,
  nowMs,
  onSelect,
}: {
  record: QuotaAccountRecord;
  nowMs: number;
  onSelect: () => void;
}) {
  const { latest } = record;
  const lowest = getLowestRemainingPercent(latest);
  const healthColor = lowest !== null ? getHealthColor(lowest) : "var(--text-tertiary)";
  const updatedMs = Date.parse(latest.updatedAt);
  const isFresh = Number.isFinite(updatedMs) && nowMs - updatedMs < 20 * 60_000;
  const monogram = getAvatarMonogram(latest.account.label, latest.account.maskedEmail);

  return (
    <button
      type="button"
      onClick={onSelect}
      className="text-left rounded-2xl p-5 flex flex-col gap-4 transition-all hover:-translate-y-0.5"
      style={{
        background: "var(--bg-card)",
        border: "1px solid var(--border-card)",
        boxShadow: "var(--shadow-card)",
      }}
    >
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center text-xs font-bold font-mono shrink-0"
            style={{
              background: "var(--quota-surface-subtle)",
              border: `2px solid ${healthColor}`,
              color: "var(--text-heading)",
            }}
          >
            {monogram}
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className="text-sm font-semibold truncate" style={{ color: "var(--text-heading)" }}>
                {latest.account.label}
              </span>
              {latest.account.plan && (
                <span
                  className="text-[11px] px-2 py-0.5 rounded-full shrink-0"
                  style={{
                    background: "var(--quota-surface-subtle)",
                    border: "1px solid var(--border-color)",
                    color: "var(--text-secondary)",
                  }}
                >
                  {latest.account.plan}
                </span>
              )}
            </div>
            <div className="text-xs font-mono truncate mt-0.5" style={{ color: "var(--text-tertiary)" }}>
              {latest.account.maskedEmail || latest.source}
            </div>
          </div>
        </div>

        <span className="inline-flex items-center gap-1.5 text-xs shrink-0" style={{ color: "var(--text-secondary)" }}>
          <span
            className="w-1.5 h-1.5 rounded-full"
            style={{ background: isFresh ? "var(--quota-ok)" : "var(--quota-warn)" }}
          />
          {formatRelativeTime(latest.updatedAt, nowMs)}
        </span>
      </div>

      {/* Mini pool summary rows */}
      <div className="flex flex-col gap-2.5">
        {latest.groups.map((g) => (
          <div
            key={g.id}
            className="rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
            style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
          >
            <span className="font-medium truncate" style={{ color: "var(--text-primary)" }}>
              {g.name}
            </span>
            <div className="flex items-center gap-3 font-mono tabular-nums shrink-0">
              {g.window5h && (
                <span>
                  <span style={{ color: "var(--text-tertiary)" }}>5h </span>
                  <span className="font-semibold" style={{ color: getHealthColor(g.window5h.remainingPercent) }}>
                    {formatPercentText(g.window5h.remainingPercent)}
                  </span>
                </span>
              )}
              {g.weekly && (
                <span>
                  <span style={{ color: "var(--text-tertiary)" }}>周 </span>
                  <span
                    className="font-semibold"
                    style={{ color: getHealthColor(g.weekly.remainingPercent, "var(--quota-weekly)") }}
                  >
                    {formatPercentText(g.weekly.remainingPercent)}
                  </span>
                </span>
              )}
            </div>
          </div>
        ))}
      </div>
    </button>
  );
}
