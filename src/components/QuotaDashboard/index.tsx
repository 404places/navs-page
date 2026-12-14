"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  type QuotaAccountRecord,
  type QuotaApiPayload,
  formatRelativeTime,
  getLowestRemainingPercent,
} from "@/lib/quota";
import {
  AccountOverviewCard,
  GroupQuotaCard,
  type QuotaDisplayMode,
  getAvatarMonogram,
  getHealthColor,
} from "./QuotaGauges";
import QuotaTrendChart from "./QuotaTrendChart";

const DISPLAY_MODE_KEY = "ag_quota_display_mode";

function formatTokenCount(n: number | undefined): string {
  const num = typeof n === "number" && Number.isFinite(n) ? Math.max(0, n) : 0;
  if (num >= 1_000_000_000) return `${(num / 1_000_000_000).toFixed(2)}B`;
  if (num >= 1_000_000) return `${(num / 1_000_000).toFixed(2)}M`;
  if (num >= 10_000) return `${(num / 1_000).toFixed(1)}k`;
  if (num >= 1_000) return `${(num / 1_000).toFixed(2)}k`;
  return String(Math.round(num));
}

function formatUsd(n: number | undefined): string {
  const val = typeof n === "number" && Number.isFinite(n) ? Math.max(0, n) : 0;
  if (val > 0 && val < 0.01) return "~<$0.01";
  return `~$${val.toFixed(2)}`;
}

export default function QuotaDashboard() {
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [displayMode, setDisplayMode] = useState<QuotaDisplayMode>("donut");
  const [selectedAccountId, setSelectedAccountId] = useState<string>("");

  const [authLoading, setAuthLoading] = useState(true);
  const [authenticated, setAuthenticated] = useState(false);
  const [serverConfigured, setServerConfigured] = useState(true);
  const [csrfToken, setCsrfToken] = useState("");

  const [password, setPassword] = useState("");
  const [authError, setAuthError] = useState("");
  const [submittingAuth, setSubmittingAuth] = useState(false);

  const [data, setData] = useState<QuotaApiPayload | null>(null);
  const [dataLoading, setDataLoading] = useState(false);
  const [dataError, setDataError] = useState("");
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const [showSetupGuide, setShowSetupGuide] = useState(false);

  // Sync theme + display mode preference
  useEffect(() => {
    const savedTheme = localStorage.getItem("nav_theme");
    const mediaQuery = window.matchMedia("(prefers-color-scheme: dark)");
    const apply = (isDark: boolean) => {
      const next = isDark ? "dark" : "light";
      setTheme(next);
      document.documentElement.setAttribute("data-theme", next);
    };
    if (savedTheme === "dark" || savedTheme === "light") {
      apply(savedTheme === "dark");
    } else {
      apply(mediaQuery.matches);
    }
    const onChange = (e: MediaQueryListEvent) => {
      if (!localStorage.getItem("nav_theme")) apply(e.matches);
    };
    mediaQuery.addEventListener("change", onChange);

    const savedMode = localStorage.getItem(DISPLAY_MODE_KEY);
    if (savedMode === "donut" || savedMode === "bars") {
      setDisplayMode(savedMode);
    }

    return () => mediaQuery.removeEventListener("change", onChange);
  }, []);

  // Tick local clock every 30s to keep countdowns & relative times live
  useEffect(() => {
    const timer = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, []);

  const toggleTheme = () => {
    const next = theme === "light" ? "dark" : "light";
    setTheme(next);
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem("nav_theme", next);
  };

  const changeDisplayMode = (mode: QuotaDisplayMode) => {
    setDisplayMode(mode);
    localStorage.setItem(DISPLAY_MODE_KEY, mode);
  };

  const fetchQuota = useCallback(async () => {
    setDataLoading(true);
    setDataError("");
    try {
      const res = await fetch("/api/quota", {
        method: "GET",
        credentials: "same-origin",
        cache: "no-store",
      });
      if (res.status === 401) {
        setAuthenticated(false);
        setData(null);
        return;
      }
      if (!res.ok) {
        setDataError("获取额度快照失败，请稍后重试");
        return;
      }
      const payload = (await res.json()) as QuotaApiPayload;
      setData(payload);
      setNowMs(Date.now());
    } catch {
      setDataError("网络请求失败，请检查连接后重试");
    } finally {
      setDataLoading(false);
    }
  }, []);

  // Check session + obtain CSRF token on mount
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/quota/auth", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        const tokenHeader = res.headers.get("X-CSRF-Token") ?? "";
        const json = (await res.json()) as { authenticated?: boolean; configured?: boolean };
        if (!active) return;
        setCsrfToken(tokenHeader);
        setServerConfigured(json.configured !== false);
        const isAuthed = Boolean(json.authenticated);
        setAuthenticated(isAuthed);
        if (isAuthed) {
          await fetchQuota();
        }
      } catch {
        if (active) setAuthError("无法连接验证服务");
      } finally {
        if (active) setAuthLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [fetchQuota]);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!password.trim()) {
      setAuthError("请输入访问密码");
      return;
    }
    setSubmittingAuth(true);
    setAuthError("");
    try {
      let token = csrfToken;
      if (!token) {
        const initRes = await fetch("/api/quota/auth", {
          method: "GET",
          credentials: "same-origin",
          cache: "no-store",
        });
        token = initRes.headers.get("X-CSRF-Token") ?? "";
        setCsrfToken(token);
      }

      const res = await fetch("/api/quota/auth", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "Content-Type": "application/json",
          "X-CSRF-Token": token,
        },
        body: JSON.stringify({ password }),
      });

      const nextCsrf = res.headers.get("X-CSRF-Token");
      if (nextCsrf) setCsrfToken(nextCsrf);

      if (!res.ok) {
        const errBody = (await res.json().catch(() => ({}))) as { error?: string };
        setAuthError(errBody.error || "验证失败，请检查密码");
        return;
      }

      setPassword("");
      setAuthenticated(true);
      await fetchQuota();
    } catch {
      setAuthError("网络请求失败，请稍后重试");
    } finally {
      setSubmittingAuth(false);
    }
  };

  const handleLogout = async () => {
    try {
      await fetch("/api/quota/logout", {
        method: "POST",
        credentials: "same-origin",
        headers: {
          "X-CSRF-Token": csrfToken,
        },
      });
    } finally {
      setAuthenticated(false);
      setData(null);
      setPassword("");
      window.location.href = "/quota";
    }
  };

  // Normalize accounts list (supports both multi-account and legacy single-account payloads)
  const accounts = useMemo<QuotaAccountRecord[]>(() => {
    if (!data) return [];
    if (Array.isArray(data.accounts) && data.accounts.length > 0) {
      return data.accounts;
    }
    if (data.latest) {
      return [
        {
          accountId: data.latest.account?.id || "default",
          latest: data.latest,
          history: data.history ?? [],
        },
      ];
    }
    return [];
  }, [data]);

  const isMultiAccount = accounts.length > 1;
  const activeSelection =
    selectedAccountId === "__all__" && isMultiAccount
      ? "__all__"
      : accounts.some((a) => a.accountId === selectedAccountId)
        ? selectedAccountId
        : (accounts[0]?.accountId ?? "");

  const activeAccountRecord =
    activeSelection !== "__all__"
      ? (accounts.find((a) => a.accountId === activeSelection) ?? accounts[0] ?? null)
      : null;

  const activeLatest = activeAccountRecord?.latest ?? null;
  const activeHistory = activeAccountRecord?.history ?? [];

  const updatedMs = activeLatest ? Date.parse(activeLatest.updatedAt) : NaN;
  const staleMinutes = Number.isFinite(updatedMs) ? Math.floor((nowMs - updatedMs) / 60_000) : null;
  const isFresh = staleMinutes !== null && staleMinutes < 20;
  const lowestPercent = activeLatest ? getLowestRemainingPercent(activeLatest) : null;

  // Overall average remaining across active account's pools for the summary composition bar
  const overallStats = useMemo(() => {
    if (!activeLatest) return null;
    const values5h: number[] = [];
    const valuesWeekly: number[] = [];
    for (const g of activeLatest.groups) {
      if (g.window5h) values5h.push(g.window5h.remainingPercent);
      if (g.weekly) valuesWeekly.push(g.weekly.remainingPercent);
    }
    const min5h = values5h.length > 0 ? Math.min(...values5h) : null;
    const minWeekly = valuesWeekly.length > 0 ? Math.min(...valuesWeekly) : null;
    return { min5h, minWeekly, poolCount: activeLatest.groups.length };
  }, [activeLatest]);

  return (
    <div className="w-full max-w-5xl mx-auto px-4 sm:px-8 py-6 sm:py-10 relative z-10 flex flex-col gap-5">
      {/* Top Utilitarian Header */}
      <header
        className="flex flex-wrap items-center justify-between gap-3 pb-4"
        style={{ borderBottom: "1px solid var(--border-color)" }}
      >
        <div className="flex items-center gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-colors"
            style={{
              color: "var(--text-secondary)",
              background: "var(--bg-tab)",
              border: "1px solid var(--border-color)",
            }}
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
            </svg>
            导航站
          </Link>
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight" style={{ color: "var(--text-heading)" }}>
            Antigravity 额度
          </h1>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={toggleTheme}
            className="w-9 h-9 rounded-full flex items-center justify-center transition-colors"
            style={{
              color: "var(--text-secondary)",
              background: "var(--bg-tab)",
              border: "1px solid var(--border-color)",
            }}
            title={theme === "light" ? "切换深色模式" : "切换浅色模式"}
            aria-label={theme === "light" ? "切换深色模式" : "切换浅色模式"}
          >
            {theme === "light" ? (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.354 15.354A9 9 0 018.646 3.646 9.003 9.003 0 0012 21a9.003 9.003 0 008.354-5.646z" />
              </svg>
            ) : (
              <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 3v1m0 16v1m9-9h-1M4 12H3m15.364 6.364l-.707-.707M6.343 6.343l-.707-.707m12.728 0l-.707.707M6.343 17.657l-.707.707M16 12a4 4 0 11-8 0 4 4 0 018 0z" />
              </svg>
            )}
          </button>

          {authenticated && (
            <>
              <button
                type="button"
                onClick={fetchQuota}
                disabled={dataLoading}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-medium transition-colors disabled:opacity-50"
                style={{
                  color: "var(--text-primary)",
                  background: "var(--bg-tab)",
                  border: "1px solid var(--border-color)",
                }}
              >
                <svg
                  className={`w-3.5 h-3.5 ${dataLoading ? "animate-spin" : ""}`}
                  fill="none"
                  stroke="currentColor"
                  viewBox="0 0 24 24"
                >
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15" />
                </svg>
                刷新
              </button>
              <button
                type="button"
                onClick={handleLogout}
                className="inline-flex items-center px-3 py-2 rounded-full text-xs font-medium transition-colors"
                style={{
                  color: "var(--text-secondary)",
                  background: "var(--bg-tab)",
                  border: "1px solid var(--border-color)",
                }}
              >
                退出
              </button>
            </>
          )}
        </div>
      </header>

      {/* State 1: Checking session */}
      {authLoading && (
        <div className="py-24 flex items-center justify-center">
          <div className="flex items-center gap-2.5 text-sm" style={{ color: "var(--text-secondary)" }}>
            <svg className="animate-spin w-4 h-4" fill="none" viewBox="0 0 24 24">
              <circle className="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" strokeWidth="4" />
              <path className="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8V0C5.373 0 0 5.373 0 12h4z" />
            </svg>
            正在检查设备会话
          </div>
        </div>
      )}

      {/* State 2: Password Gate */}
      {!authLoading && !authenticated && (
        <div className="py-10 sm:py-16 flex justify-center">
          <form
            onSubmit={handleLogin}
            className="w-full max-w-sm rounded-2xl p-6 sm:p-7 flex flex-col gap-5"
            style={{
              background: "var(--bg-card)",
              border: "1px solid var(--border-card)",
              boxShadow: "var(--shadow-card)",
            }}
          >
            <div>
              <h2 className="text-lg font-semibold" style={{ color: "var(--text-heading)" }}>
                验证查看权限
              </h2>
              <p className="text-xs mt-1 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                当前设备验证通过后将保持登录 30 天，后续打开无需重复输入。
              </p>
            </div>

            {!serverConfigured && (
              <div
                className="rounded-xl p-3 text-xs leading-relaxed"
                style={{
                  background: "var(--quota-surface-subtle)",
                  border: "1px solid var(--border-color)",
                  color: "var(--quota-warn)",
                }}
              >
                服务端尚未配置访问密码，请在 Cloudflare 环境变量中设置 <span className="font-mono">ADMIN_PASSWORD</span> 或 <span className="font-mono">QUOTA_VIEW_PASSWORD</span>。
              </div>
            )}

            <div className="flex flex-col gap-2">
              <label htmlFor="quota-password" className="text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                访问密码
              </label>
              <input
                id="quota-password"
                type="password"
                autoComplete="current-password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="输入查看密码"
                disabled={!serverConfigured || submittingAuth}
                className="w-full px-3.5 py-2.5 rounded-xl text-sm outline-none transition-colors"
                style={{
                  background: "var(--bg-input)",
                  border: "1px solid var(--border-color)",
                  color: "var(--text-primary)",
                }}
                autoFocus
              />
              {authError && (
                <p className="text-xs font-medium" style={{ color: "var(--quota-danger)" }}>
                  {authError}
                </p>
              )}
            </div>

            <button
              type="submit"
              disabled={!serverConfigured || submittingAuth}
              className="w-full py-2.5 px-4 rounded-xl text-sm font-semibold text-white transition-opacity disabled:opacity-50"
              style={{ background: "var(--quota-ok)" }}
            >
              {submittingAuth ? "正在验证..." : "进入额度看板"}
            </button>
          </form>
        </div>
      )}

      {/* State 3: Authenticated Dashboard */}
      {!authLoading && authenticated && (
        <>
          {dataError && (
            <div
              className="rounded-xl px-4 py-3 text-xs font-medium"
              style={{
                background: "var(--bg-card)",
                border: "1px solid var(--quota-danger)",
                color: "var(--quota-danger)",
              }}
            >
              {dataError}
            </div>
          )}

          {accounts.length > 0 ? (
            <>
              {/* Multi-Account Switcher Rail */}
              <nav aria-label="账号切换" className="flex items-center gap-2 overflow-x-auto scrollbar-hide pb-1">
                {isMultiAccount && (
                  <button
                    type="button"
                    onClick={() => setSelectedAccountId("__all__")}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl text-xs font-medium shrink-0 transition-colors"
                    style={
                      activeSelection === "__all__"
                        ? {
                            background: "var(--bg-card-hover)",
                            color: "var(--text-heading)",
                            border: "1px solid var(--quota-ok)",
                            boxShadow: "var(--shadow-card)",
                          }
                        : {
                            background: "var(--bg-card)",
                            color: "var(--text-secondary)",
                            border: "1px solid var(--border-card)",
                          }
                    }
                  >
                    全部账号
                    <span
                      className="font-mono text-[11px] px-1.5 py-0.2 rounded-md"
                      style={{ background: "var(--quota-surface-subtle)" }}
                    >
                      {accounts.length}
                    </span>
                  </button>
                )}

                {accounts.map((acc) => {
                  const selected = activeSelection === acc.accountId;
                  const accLowest = getLowestRemainingPercent(acc.latest);
                  const dotColor =
                    accLowest !== null ? getHealthColor(accLowest) : "var(--text-tertiary)";
                  const monogram = getAvatarMonogram(
                    acc.latest.account.label,
                    acc.latest.account.maskedEmail,
                  );

                  return (
                    <button
                      key={acc.accountId}
                      type="button"
                      onClick={() => setSelectedAccountId(acc.accountId)}
                      className="inline-flex items-center gap-2.5 px-3 py-2 rounded-xl text-xs shrink-0 transition-colors"
                      style={
                        selected
                          ? {
                              background: "var(--bg-card-hover)",
                              color: "var(--text-heading)",
                              border: "1px solid var(--quota-ok)",
                              boxShadow: "var(--shadow-card)",
                            }
                          : {
                              background: "var(--bg-card)",
                              color: "var(--text-secondary)",
                              border: "1px solid var(--border-card)",
                            }
                      }
                    >
                      <span
                        className="w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-bold font-mono"
                        style={{
                          background: "var(--quota-surface-subtle)",
                          border: `1.5px solid ${dotColor}`,
                          color: "var(--text-heading)",
                        }}
                      >
                        {monogram}
                      </span>
                      <span className="font-medium">{acc.latest.account.label}</span>
                      {acc.latest.account.maskedEmail && (
                        <span className="font-mono text-[11px] hidden sm:inline" style={{ color: "var(--text-tertiary)" }}>
                          {acc.latest.account.maskedEmail}
                        </span>
                      )}
                      {accLowest !== null && (
                        <span className="font-mono font-semibold tabular-nums" style={{ color: dotColor }}>
                          {accLowest.toFixed(0)}%
                        </span>
                      )}
                    </button>
                  );
                })}

                <button
                  type="button"
                  onClick={() => setShowSetupGuide((prev) => !prev)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-medium shrink-0 transition-colors border-dashed"
                  style={{
                    color: "var(--text-tertiary)",
                    background: "transparent",
                    border: "1px dashed var(--border-color)",
                  }}
                  title="查看如何接入更多账号"
                >
                  <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
                  </svg>
                  接入账号
                </button>
              </nav>

              {/* Multi-Account Overview Grid */}
              {activeSelection === "__all__" && isMultiAccount ? (
                <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {accounts.map((acc) => (
                    <AccountOverviewCard
                      key={acc.accountId}
                      record={acc}
                      nowMs={nowMs}
                      onSelect={() => setSelectedAccountId(acc.accountId)}
                    />
                  ))}
                </section>
              ) : activeLatest ? (
                <>
                  {/* User / Account Profile Banner */}
                  <section
                    className="rounded-2xl p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4"
                    style={{
                      background: "var(--bg-card)",
                      border: "1px solid var(--border-card)",
                      boxShadow: "var(--shadow-card)",
                    }}
                  >
                    <div className="flex items-start sm:items-center gap-4 min-w-0">
                      <div
                        className="w-12 h-12 rounded-2xl flex items-center justify-center text-sm font-bold font-mono shrink-0"
                        style={{
                          background: "var(--quota-surface-subtle)",
                          border: `2px solid ${lowestPercent !== null ? getHealthColor(lowestPercent) : "var(--border-color)"}`,
                          color: "var(--text-heading)",
                        }}
                      >
                        {getAvatarMonogram(
                          activeLatest.account.label,
                          activeLatest.account.maskedEmail,
                        )}
                      </div>

                      <div className="min-w-0 flex flex-col gap-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-base font-semibold" style={{ color: "var(--text-heading)" }}>
                            {activeLatest.account.label}
                          </span>
                          {activeLatest.account.plan && (
                            <span
                              className="text-xs font-medium px-2.5 py-0.5 rounded-full"
                              style={{
                                background: "var(--quota-surface-subtle)",
                                border: "1px solid var(--border-color)",
                                color: "var(--quota-ok)",
                              }}
                            >
                              {activeLatest.account.plan}
                            </span>
                          )}
                          <span className="inline-flex items-center gap-1.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                            <span
                              className="w-1.5 h-1.5 rounded-full"
                              style={{ background: isFresh ? "var(--quota-ok)" : "var(--quota-warn)" }}
                            />
                            {isFresh ? "实时同步" : "离线快照"} · {formatRelativeTime(activeLatest.updatedAt, nowMs)}
                          </span>
                        </div>

                        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs" style={{ color: "var(--text-tertiary)" }}>
                          {activeLatest.account.maskedEmail && (
                            <span className="font-mono">{activeLatest.account.maskedEmail}</span>
                          )}
                          {activeLatest.account.activeModel && (
                            <span>当前模型：{activeLatest.account.activeModel}</span>
                          )}
                          {activeLatest.account.cliVersion && (
                            <span className="font-mono">CLI v{activeLatest.account.cliVersion}</span>
                          )}
                          <span className="font-mono">设备：{activeLatest.source}</span>
                        </div>
                      </div>
                    </div>

                    {/* Right quick metrics */}
                    <div className="flex flex-wrap items-center gap-2.5 lg:justify-end shrink-0">
                      {overallStats?.min5h !== null && overallStats && (
                        <div
                          className="rounded-xl px-3.5 py-2 flex flex-col"
                          style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
                        >
                          <span className="text-[11px]" style={{ color: "var(--text-tertiary)" }}>
                            最低 5h 余量
                          </span>
                          <span
                            className="text-sm font-bold font-mono tabular-nums"
                            style={{ color: getHealthColor(overallStats.min5h) }}
                          >
                            {overallStats.min5h.toFixed(1)}%
                          </span>
                        </div>
                      )}
                      {overallStats?.minWeekly !== null && overallStats && (
                        <div
                          className="rounded-xl px-3.5 py-2 flex flex-col"
                          style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
                        >
                          <span className="text-[11px]" style={{ color: "var(--text-tertiary)" }}>
                            最低周余量
                          </span>
                          <span
                            className="text-sm font-bold font-mono tabular-nums"
                            style={{ color: getHealthColor(overallStats.minWeekly, "var(--quota-weekly)") }}
                          >
                            {overallStats.minWeekly.toFixed(1)}%
                          </span>
                        </div>
                      )}
                      {activeLatest.account.aiCredits !== null && (
                        <div
                          className="rounded-xl px-3.5 py-2 flex flex-col"
                          style={{ background: "var(--quota-surface-subtle)", border: "1px solid var(--border-color)" }}
                        >
                          <span className="text-[11px]" style={{ color: "var(--text-tertiary)" }}>
                            AI Credits
                          </span>
                          <span className="text-sm font-bold font-mono tabular-nums" style={{ color: "var(--text-heading)" }}>
                            {activeLatest.account.aiCredits}
                          </span>
                        </div>
                      )}
                    </div>
                  </section>

                  {/* Section Header + Donut/Bar Style Switcher */}
                  <div className="flex items-center justify-between gap-3 pt-1">
                    <div className="flex items-baseline gap-2">
                      <h2 className="text-sm font-semibold" style={{ color: "var(--text-heading)" }}>
                        模型池限额
                      </h2>
                      <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                        共 {activeLatest.groups.length} 个分组
                      </span>
                    </div>

                    <div
                      className="inline-flex rounded-xl p-0.5"
                      style={{ background: "var(--bg-card)", border: "1px solid var(--border-color)" }}
                      role="group"
                      aria-label="切换展示样式"
                    >
                      <button
                        type="button"
                        onClick={() => changeDisplayMode("donut")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
                        style={
                          displayMode === "donut"
                            ? { background: "var(--quota-surface-subtle)", color: "var(--text-heading)" }
                            : { color: "var(--text-tertiary)" }
                        }
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 3.055A9.001 9.001 0 1020.945 13H11V3.055z" />
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M20.488 9H15V3.512A9.025 9.025 0 0120.488 9z" />
                        </svg>
                        环形图
                      </button>
                      <button
                        type="button"
                        onClick={() => changeDisplayMode("bars")}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition-colors"
                        style={
                          displayMode === "bars"
                            ? { background: "var(--quota-surface-subtle)", color: "var(--text-heading)" }
                            : { color: "var(--text-tertiary)" }
                        }
                      >
                        <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                          <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M4 6h16M4 12h10M4 18h14" />
                        </svg>
                        进度条
                      </button>
                    </div>
                  </div>

                  {/* Model Pool Cards (2-col on wide desktop when in donut mode or stacked cleanly) */}
                  <section className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                    {activeLatest.groups.map((group) => (
                      <GroupQuotaCard
                        key={group.id}
                        group={group}
                        updatedAt={activeLatest.updatedAt}
                        nowMs={nowMs}
                        mode={displayMode}
                      />
                    ))}
                  </section>

                  {/* Token Usage & API-Equivalent Cost Estimation */}
                  {activeLatest.tokenUsage && (
                    <section
                      className="rounded-2xl p-5 flex flex-col gap-4"
                      style={{
                        background: "var(--bg-card)",
                        border: "1px solid var(--border-card)",
                        boxShadow: "var(--shadow-card)",
                      }}
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-2">
                        <div className="flex items-baseline gap-2">
                          <h2 className="text-sm font-semibold" style={{ color: "var(--text-heading)" }}>
                            Token 消耗与估算成本
                          </h2>
                          <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                            已扫描 {activeLatest.tokenUsage.conversationsCount} 个本地会话
                          </span>
                        </div>
                        {activeLatest.tokenUsage.session && (
                          <span className="text-xs font-mono tabular-nums" style={{ color: "var(--text-secondary)" }}>
                            当前会话:{" "}
                            {formatTokenCount(
                              activeLatest.tokenUsage.session.inputTokens +
                                activeLatest.tokenUsage.session.outputTokens,
                            )}
                            {typeof activeLatest.tokenUsage.session.costUsd === "number"
                              ? ` (${formatUsd(activeLatest.tokenUsage.session.costUsd)})`
                              : ""}
                          </span>
                        )}
                      </div>

                      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                        {[
                          { label: "近 5 小时", bucket: activeLatest.tokenUsage.window5h },
                          { label: "今日", bucket: activeLatest.tokenUsage.today },
                          { label: "近 7 天", bucket: activeLatest.tokenUsage.last7d },
                          { label: "累计", bucket: activeLatest.tokenUsage.allTime },
                        ].map(({ label, bucket }) => (
                          <div
                            key={label}
                            className="rounded-xl p-3.5 flex flex-col gap-1.5"
                            style={{
                              background: "var(--quota-surface-subtle)",
                              border: "1px solid var(--border-color)",
                            }}
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs" style={{ color: "var(--text-tertiary)" }}>
                                {label}
                              </span>
                              <span
                                className="text-xs font-semibold font-mono tabular-nums"
                                style={{ color: "var(--text-heading)" }}
                              >
                                {formatUsd(bucket?.estUsd)}
                              </span>
                            </div>
                            <div
                              className="text-base font-bold font-mono tabular-nums"
                              style={{ color: "var(--text-heading)" }}
                            >
                              {formatTokenCount(bucket?.total)}
                            </div>
                            <div
                              className="text-[11px] font-mono tabular-nums leading-tight"
                              style={{ color: "var(--text-tertiary)" }}
                            >
                              新 {formatTokenCount(bucket?.input)} / 缓 {formatTokenCount(bucket?.cacheRead)} / 出{" "}
                              {formatTokenCount(bucket?.output)}
                            </div>
                          </div>
                        ))}
                      </div>

                      {activeLatest.tokenUsage.byModel7d && activeLatest.tokenUsage.byModel7d.length > 0 && (
                        <div className="flex flex-col gap-2">
                          <div className="text-xs font-medium" style={{ color: "var(--text-secondary)" }}>
                            近 7 天按模型分布
                          </div>
                          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
                            {activeLatest.tokenUsage.byModel7d.map((row) => (
                              <div
                                key={row.model}
                                className="rounded-xl px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                                style={{
                                  background: "var(--quota-surface-subtle)",
                                  border: "1px solid var(--border-color)",
                                }}
                              >
                                <span
                                  className="font-mono truncate"
                                  style={{ color: "var(--text-heading)" }}
                                  title={row.model}
                                >
                                  {row.model}
                                </span>
                                <span
                                  className="font-mono tabular-nums shrink-0"
                                  style={{ color: "var(--text-secondary)" }}
                                >
                                  {formatTokenCount(row.total)} · {formatUsd(row.estUsd)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                      <p className="text-[11px] leading-relaxed" style={{ color: "var(--text-tertiary)" }}>
                        估算成本按 API 公开参考单价折算，仅用于衡量订阅性价比，不代表额外扣费。
                      </p>
                    </section>
                  )}

                  {/* 7-Day Telemetry Chart */}
                  <QuotaTrendChart
                    history={activeHistory}
                    groups={activeLatest.groups}
                    nowMs={nowMs}
                  />
                </>
              ) : null}
            </>
          ) : (
            <section
              className="rounded-2xl p-6 sm:p-8 flex flex-col gap-4"
              style={{
                background: "var(--bg-card)",
                border: "1px dashed var(--border-color)",
              }}
            >
              <h2 className="text-base font-semibold" style={{ color: "var(--text-heading)" }}>
                尚未收到本机同步数据
              </h2>
              <p className="text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                服务端已就绪。在 WSL 中配置好 Antigravity CLI 的 <span className="font-mono">statusLine</span> 钩子，或运行测试脚本即可看到实时看板与 7 天趋势图。
              </p>
            </section>
          )}

          {(showSetupGuide || accounts.length === 0) && (
            <section
              className="rounded-2xl p-5 sm:p-6 flex flex-col gap-3 text-xs leading-relaxed"
              style={{
                background: "var(--bg-card)",
                border: "1px solid var(--border-card)",
              }}
            >
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold" style={{ color: "var(--text-heading)" }}>
                  WSL 本机接入与多账号扩展说明
                </h3>
                {accounts.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowSetupGuide(false)}
                    className="text-xs"
                    style={{ color: "var(--text-tertiary)" }}
                  >
                    收起
                  </button>
                )}
              </div>
              <ol className="list-decimal list-inside space-y-2" style={{ color: "var(--text-secondary)" }}>
                <li>
                  在 Cloudflare Pages 环境变量中配置 <span className="font-mono">QUOTA_PUSH_TOKEN</span>（随机长字符串）。
                </li>
                <li>
                  在对应设备的 <span className="font-mono">~/.config/antigravity-quota-sync/config.env</span> 中填入{" "}
                  <span className="font-mono">QUOTA_ENDPOINT</span>、<span className="font-mono">QUOTA_PUSH_TOKEN</span> 与{" "}
                  <span className="font-mono">QUOTA_ACCOUNT_LABEL</span>（如「主账号」「工作号」）。
                </li>
                <li>
                  在 <span className="font-mono">~/.gemini/antigravity-cli/settings.json</span> 中配置{" "}
                  <span className="font-mono">statusLine</span> 指向 <span className="font-mono">scripts/antigravity-statusline-sync.mjs</span>。
                </li>
                <li>
                  多账号扩展：不同账号在本地自动按脱敏邮箱哈希生成独立 <span className="font-mono">accountId</span>（也可在配置中手动指定{" "}
                  <span className="font-mono">QUOTA_ACCOUNT_ID</span>），上报后顶部会自动出现多账号切换栏与「全部账号」总览视图。
                </li>
              </ol>
            </section>
          )}
        </>
      )}
    </div>
  );
}
