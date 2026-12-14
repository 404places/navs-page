import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import ts from "typescript";

const quotaSource = readFileSync(
  new URL("../src/lib/quota.ts", import.meta.url),
  "utf8",
);
const { outputText } = ts.transpileModule(quotaSource, {
  compilerOptions: {
    module: ts.ModuleKind.CommonJS,
    target: ts.ScriptTarget.ES2020,
  },
});
const quotaModule = { exports: {} };
new Function("module", "exports", outputText)(quotaModule, quotaModule.exports);

const {
  QUOTA_RETENTION_MS,
  appendHistorySnapshot,
  computeResetCountdown,
  getLowestRemainingPercent,
  maskEmailAddress,
  normalizeQuotaPayload,
  pruneHistory,
} = quotaModule.exports;

const BASE_NOW = Date.parse("2026-11-27T10:00:00.000Z");

test("解析 Antigravity CLI statusLine 原始 payload：邮箱脱敏、剥离路径 PII、处理 1970 哨兵时间", () => {
  const raw = {
    cwd: "/home/secret-user/project",
    email: "private@example.com",
    transcript_path: "/home/secret-user/transcript.jsonl",
    version: "1.4.5",
    model: { display_name: "Gemini 4 Neon (High)" },
    plan_tier: "Google AI Pro",
    accountId: "acc_1234abcd",
    quota: {
      "gemini-5h": {
        remaining_fraction: 0.724,
        reset_time: "2026-11-27T13:30:00Z",
      },
      "gemini-weekly": {
        remaining_fraction: 0.9378,
        reset_time: "2026-12-03T07:50:32Z",
      },
      "3p-5h": {
        remaining_fraction: 1,
        reset_time: "1970-01-01T00:00:00Z",
        reset_in_seconds: 0,
      },
      "3p-weekly": {
        remaining_fraction: 0.25,
        reset_time: "2026-12-03T07:50:32Z",
      },
      "ai-credits": {
        remaining_amount: 88,
      },
    },
  };

  const res = normalizeQuotaPayload(raw, BASE_NOW);
  assert.equal(res.ok, true);

  const { snapshot } = res;
  assert.equal(snapshot.account.id, "acc_1234abcd");
  assert.equal(snapshot.account.maskedEmail, "pr***@example.com");
  assert.equal(snapshot.account.plan, "Google AI Pro");
  assert.equal(snapshot.account.cliVersion, "1.4.5");
  assert.equal(snapshot.account.activeModel, "Gemini 4 Neon (High)");
  assert.equal(snapshot.account.aiCredits, 88);
  assert.equal(JSON.stringify(snapshot).includes("private@example.com"), false);
  assert.equal(JSON.stringify(snapshot).includes("secret-user"), false);

  assert.equal(snapshot.groups.length, 2);
  assert.equal(snapshot.groups[0].id, "gemini");
  assert.equal(snapshot.groups[0].window5h.remainingPercent, 72.4);
  assert.equal(snapshot.groups[0].weekly.remainingPercent, 93.8);

  assert.equal(snapshot.groups[1].id, "partner");
  assert.equal(snapshot.groups[1].window5h.remainingPercent, 100);
  // 1970-01-01 sentinel must normalize to null instead of appearing as expired
  assert.equal(snapshot.groups[1].window5h.resetAt, null);
  assert.equal(snapshot.groups[1].weekly.remainingPercent, 25);

  assert.equal(getLowestRemainingPercent(snapshot), 25);
});

test("邮箱脱敏边界情况正确处理", () => {
  assert.equal(maskEmailAddress("ab@gmail.com"), "a***@gmail.com");
  assert.equal(maskEmailAddress("cookie@google.com"), "co***@google.com");
  assert.equal(maskEmailAddress("co***@google.com"), "co***@google.com");
  assert.equal(maskEmailAddress("not-an-email"), null);
});

test("结构化 payload 校验、百分比边界截断与非法输入拦截", () => {
  const invalid = normalizeQuotaPayload({ foo: "bar" }, BASE_NOW);
  assert.equal(invalid.ok, false);

  const res = normalizeQuotaPayload(
    {
      source: "wsl-ubuntu",
      groups: [
        {
          id: "gemini",
          name: "Gemini",
          window5h: { remainingPercent: 145, resetAt: "2026-11-27T12:00:00Z" },
          weekly: { remainingPercent: -10, resetAt: "2026-12-02T00:00:00Z" },
        },
      ],
    },
    BASE_NOW,
  );
  assert.equal(res.ok, true);
  assert.equal(res.snapshot.groups[0].window5h.remainingPercent, 100);
  assert.equal(res.snapshot.groups[0].weekly.remainingPercent, 0);
});

test("7 天历史记录自动裁剪：丢弃超过 7 天的旧点并保留窗口内记录", () => {
  const oldPoint = {
    ts: new Date(BASE_NOW - QUOTA_RETENTION_MS - 60_000).toISOString(),
    groups: { gemini: { p5h: 90, pWeekly: 95 } },
  };
  const validPoint = {
    ts: new Date(BASE_NOW - QUOTA_RETENTION_MS + 60_000).toISOString(),
    groups: { gemini: { p5h: 80, pWeekly: 85 } },
  };

  const pruned = pruneHistory([oldPoint, validPoint], BASE_NOW);
  assert.equal(pruned.length, 1);
  assert.equal(pruned[0].ts, validPoint.ts);
});

test("历史记录采样节流：15 分钟内小幅波动不重复追加，变化 >=2% 或超过 15 分钟才追加", () => {
  const snap1 = normalizeQuotaPayload(
    {
      updatedAt: new Date(BASE_NOW).toISOString(),
      quota: { "gemini-5h": { remaining_fraction: 0.8 }, "gemini-weekly": { remaining_fraction: 0.7 } },
    },
    BASE_NOW,
  ).snapshot;

  const first = appendHistorySnapshot([], snap1, BASE_NOW);
  assert.equal(first.appended, true);
  assert.equal(first.history.length, 1);

  const t2 = BASE_NOW + 5 * 60 * 1000;
  const snap2 = normalizeQuotaPayload(
    {
      updatedAt: new Date(t2).toISOString(),
      quota: { "gemini-5h": { remaining_fraction: 0.795 }, "gemini-weekly": { remaining_fraction: 0.7 } },
    },
    t2,
  ).snapshot;
  const second = appendHistorySnapshot(first.history, snap2, t2);
  assert.equal(second.appended, false);
  assert.equal(second.history.length, 1);

  const t3 = BASE_NOW + 6 * 60 * 1000;
  const snap3 = normalizeQuotaPayload(
    {
      updatedAt: new Date(t3).toISOString(),
      quota: { "gemini-5h": { remaining_fraction: 0.75 }, "gemini-weekly": { remaining_fraction: 0.7 } },
    },
    t3,
  ).snapshot;
  const third = appendHistorySnapshot(second.history, snap3, t3);
  assert.equal(third.appended, true);
  assert.equal(third.history.length, 2);

  const t4 = t3 + 20 * 60 * 1000;
  const snap4 = normalizeQuotaPayload(
    {
      updatedAt: new Date(t4).toISOString(),
      quota: { "gemini-5h": { remaining_fraction: 0.75 }, "gemini-weekly": { remaining_fraction: 0.7 } },
    },
    t4,
  ).snapshot;
  const fourth = appendHistorySnapshot(third.history, snap4, t4);
  assert.equal(fourth.appended, true);
  assert.equal(fourth.history.length, 3);
});

test("倒计时、满额未计时与离线预计已重置状态判断", () => {
  const active = computeResetCountdown(
    "2026-11-27T12:30:00.000Z",
    "2026-11-27T09:55:00.000Z",
    BASE_NOW,
    80,
  );
  assert.equal(active.status, "active");
  assert.equal(active.label, "2小时 30分后重置");

  const idleFull = computeResetCountdown(null, "2026-11-27T09:55:00.000Z", BASE_NOW, 100);
  assert.equal(idleFull.status, "idle_full");
  assert.equal(idleFull.label, "满额就绪，使用后开始计时");

  const likelyReset = computeResetCountdown(
    "2026-11-27T09:30:00.000Z",
    "2026-11-27T08:00:00.000Z",
    BASE_NOW,
    40,
  );
  assert.equal(likelyReset.status, "likely_reset");
  assert.equal(likelyReset.label, "预计已重置");
});

test("tokenUsage 字段白名单校验：合法解析、过滤非法负数、清理控制字符与截断模型数组", () => {
  const res = normalizeQuotaPayload(
    {
      quota: { "gemini-5h": { remaining_fraction: 0.9 } },
      tokenUsage: {
        computedAt: "2026-11-27T09:50:00.000Z",
        conversationsCount: 12,
        session: {
          inputTokens: 12000,
          outputTokens: 800,
          costUsd: 0.123456,
          estimated: true,
        },
        window5h: { steps: 5, input: 1000, cacheRead: 2000, output: 300, total: 3300, estUsd: 0.05 },
        today: { steps: 5, input: -10, cacheRead: 100, output: 20, total: 110, estUsd: 0.01 },
        last7d: { steps: 20, input: 5000, cacheRead: 8000, output: 1000, total: 14000, estUsd: 0.25 },
        allTime: { steps: 50, input: 10000, cacheRead: 20000, output: 2000, total: 32000, estUsd: 0.5 },
        byModel7d: Array.from({ length: 14 }, (_, idx) => ({
          model: idx === 0 ? "gemini-4-neon\x00\x1f" : `model-${idx}`,
          steps: 1,
          input: 100,
          cacheRead: 200,
          output: 50,
          total: 350,
          estUsd: 0.01,
        })),
      },
    },
    BASE_NOW,
  );
  assert.equal(res.ok, true);
  assert.ok(res.snapshot.tokenUsage);
  assert.equal(res.snapshot.tokenUsage.conversationsCount, 12);
  assert.equal(res.snapshot.tokenUsage.session.costUsd, 0.1235);
  assert.equal(res.snapshot.tokenUsage.window5h.total, 3300);
  // Negative input must cause that invalid bucket to be rejected
  assert.equal(res.snapshot.tokenUsage.today, undefined);
  assert.equal(res.snapshot.tokenUsage.byModel7d.length, 10);
  assert.equal(res.snapshot.tokenUsage.byModel7d[0].model, "gemini-4-neon");

  const withoutToken = normalizeQuotaPayload(
    { quota: { "gemini-5h": { remaining_fraction: 0.9 } } },
    BASE_NOW,
  );
  assert.equal(withoutToken.ok, true);
  assert.equal(withoutToken.snapshot.tokenUsage, undefined);
});
