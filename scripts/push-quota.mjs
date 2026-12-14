#!/usr/bin/env node
/**
 * Antigravity Quota Pusher (zero external dependencies)
 *
 * Usage:
 *   node scripts/push-quota.mjs --test
 *   node scripts/push-quota.mjs --file ~/.cache/antigravity-quota-sync/pending.json
 *   cat quota.json | node scripts/push-quota.mjs
 *
 * Configuration via env vars or ~/.config/antigravity-quota-sync/config.env (chmod 600):
 *   QUOTA_ENDPOINT=https://your-site.pages.dev/api/quota
 *   QUOTA_PUSH_TOKEN=your-long-random-secret
 *   QUOTA_SOURCE=wsl-pc           # optional machine tag
 *   QUOTA_ACCOUNT_ID=main         # optional explicit account id (multi-account)
 *   QUOTA_ACCOUNT_LABEL=主账号     # optional display label (no PII)
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const DEFAULT_CONFIG_PATH = path.join(
  os.homedir(),
  ".config",
  "antigravity-quota-sync",
  "config.env",
);

function loadConfigFile(filePath) {
  const result = {};
  try {
    if (!fs.existsSync(filePath)) return result;
    const raw = fs.readFileSync(filePath, "utf8");
    for (const line of raw.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq <= 0) continue;
      const key = trimmed.slice(0, eq).trim();
      let val = trimmed.slice(eq + 1).trim();
      if (
        (val.startsWith('"') && val.endsWith('"')) ||
        (val.startsWith("'") && val.endsWith("'"))
      ) {
        val = val.slice(1, -1);
      }
      result[key] = val;
    }
  } catch {
    // Ignore unreadable config file
  }
  return result;
}

function getConfig() {
  const fileCfg = loadConfigFile(DEFAULT_CONFIG_PATH);
  return {
    endpoint: process.env.QUOTA_ENDPOINT || fileCfg.QUOTA_ENDPOINT || "",
    token: process.env.QUOTA_PUSH_TOKEN || fileCfg.QUOTA_PUSH_TOKEN || "",
    source:
      process.env.QUOTA_SOURCE ||
      fileCfg.QUOTA_SOURCE ||
      (process.env.WSL_DISTRO_NAME ? `wsl-${process.env.WSL_DISTRO_NAME}` : os.hostname()),
    accountId: process.env.QUOTA_ACCOUNT_ID || fileCfg.QUOTA_ACCOUNT_ID || "",
    label: process.env.QUOTA_ACCOUNT_LABEL || fileCfg.QUOTA_ACCOUNT_LABEL || "主账号",
  };
}

function maskEmailLocally(raw) {
  if (typeof raw !== "string") return null;
  const cleaned = raw.trim();
  const at = cleaned.indexOf("@");
  if (at <= 0 || at === cleaned.length - 1) return null;
  const local = cleaned.slice(0, at);
  const domain = cleaned.slice(at + 1).slice(0, 64);
  if (!domain.includes(".")) return null;
  if (local.includes("***")) return `${local.split("***")[0].slice(0, 2) || "*"}***@${domain}`;
  const prefix = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${prefix}***@${domain}`;
}

function validateEndpoint(endpoint) {
  let parsed;
  try {
    parsed = new URL(endpoint);
  } catch {
    throw new Error("QUOTA_ENDPOINT is not a valid URL");
  }
  const isLocalhost =
    parsed.hostname === "localhost" || parsed.hostname === "127.0.0.1";
  if (parsed.protocol !== "https:" && !(parsed.protocol === "http:" && isLocalhost)) {
    throw new Error("QUOTA_ENDPOINT must use https:// (http:// is only allowed for localhost/127.0.0.1)");
  }
  return parsed.toString();
}

function sanitizeTokenBucket(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const nonNegInt = (v) =>
    typeof v === "number" && Number.isFinite(v) && v >= 0 ? Math.floor(v) : 0;
  const estUsd =
    typeof raw.estUsd === "number" && Number.isFinite(raw.estUsd) && raw.estUsd >= 0
      ? Math.round(raw.estUsd * 10000) / 10000
      : 0;
  const input = nonNegInt(raw.input);
  const cacheRead = nonNegInt(raw.cacheRead);
  const output = nonNegInt(raw.output);
  const total =
    typeof raw.total === "number" && Number.isFinite(raw.total) && raw.total >= 0
      ? Math.floor(raw.total)
      : input + cacheRead + output;
  return {
    steps: nonNegInt(raw.steps),
    input,
    cacheRead,
    output,
    total,
    estUsd,
  };
}

function sanitizeTokenUsageForUpload(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return undefined;
  const computedAt =
    typeof raw.computedAt === "string" && Number.isFinite(Date.parse(raw.computedAt))
      ? raw.computedAt
      : new Date().toISOString();
  const conversationsCount =
    typeof raw.conversationsCount === "number" &&
    Number.isFinite(raw.conversationsCount) &&
    raw.conversationsCount >= 0
      ? Math.floor(raw.conversationsCount)
      : 0;

  const window5h = sanitizeTokenBucket(raw.window5h);
  const today = sanitizeTokenBucket(raw.today);
  const last7d = sanitizeTokenBucket(raw.last7d);
  const allTime = sanitizeTokenBucket(raw.allTime);
  if (!window5h && !today && !last7d && !allTime) return undefined;

  let session;
  if (raw.session && typeof raw.session === "object" && !Array.isArray(raw.session)) {
    const s = raw.session;
    const inputTokens =
      typeof s.inputTokens === "number" && Number.isFinite(s.inputTokens) && s.inputTokens >= 0
        ? Math.floor(s.inputTokens)
        : 0;
    const outputTokens =
      typeof s.outputTokens === "number" && Number.isFinite(s.outputTokens) && s.outputTokens >= 0
        ? Math.floor(s.outputTokens)
        : 0;
    const costUsd =
      typeof s.costUsd === "number" && Number.isFinite(s.costUsd) && s.costUsd >= 0
        ? Math.round(s.costUsd * 10000) / 10000
        : undefined;
    session = {
      inputTokens,
      outputTokens,
      ...(costUsd !== undefined ? { costUsd } : {}),
      ...(typeof s.estimated === "boolean" ? { estimated: s.estimated } : {}),
    };
  }

  const byModel7d = Array.isArray(raw.byModel7d)
    ? raw.byModel7d
        .slice(0, 10)
        .map((row) => {
          if (!row || typeof row !== "object" || Array.isArray(row)) return null;
          const model =
            typeof row.model === "string"
              ? row.model.replace(/[\u0000-\u001F\u007F]/g, "").trim().slice(0, 48)
              : "";
          const bucket = sanitizeTokenBucket(row);
          if (!model || !bucket) return null;
          return { model, ...bucket };
        })
        .filter(Boolean)
    : [];

  return {
    computedAt,
    conversationsCount,
    ...(session ? { session } : {}),
    ...(window5h ? { window5h } : {}),
    ...(today ? { today } : {}),
    ...(last7d ? { last7d } : {}),
    ...(allTime ? { allTime } : {}),
    ...(byModel7d.length > 0 ? { byModel7d } : {}),
  };
}

/**
 * Strip all PII / unrelated CLI metadata before sending over the network.
 */
function sanitizePayloadForUpload(raw, cfg) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    throw new Error("Input payload must be a JSON object");
  }

  const resolvedAccountId =
    cfg.accountId ||
    (typeof raw.accountId === "string" && raw.accountId.trim()) ||
    (raw.account && typeof raw.account.id === "string" && raw.account.id.trim()) ||
    "default";

  const maskedEmail = maskEmailLocally(
    raw.maskedEmail ??
      (raw.account && raw.account.maskedEmail) ??
      raw.email ??
      (raw.account && raw.account.email),
  );

  const out = {
    source: typeof raw.source === "string" && raw.source.trim() ? raw.source.trim() : cfg.source,
    accountId: resolvedAccountId,
    label:
      typeof raw.label === "string" && raw.label.trim()
        ? raw.label.trim()
        : cfg.label,
    ...(maskedEmail ? { maskedEmail } : {}),
    updatedAt:
      typeof raw.updatedAt === "string" && Number.isFinite(Date.parse(raw.updatedAt))
        ? raw.updatedAt
        : new Date().toISOString(),
  };

  if (typeof raw.plan_tier === "string" && raw.plan_tier.trim()) {
    out.plan_tier = raw.plan_tier.trim();
  }
  if (typeof raw.cliVersion === "string" && raw.cliVersion.trim()) {
    out.cliVersion = raw.cliVersion.trim();
  }
  if (typeof raw.activeModel === "string" && raw.activeModel.trim()) {
    out.activeModel = raw.activeModel.trim();
  }

  if (raw.account && typeof raw.account === "object" && !Array.isArray(raw.account)) {
    out.account = {
      id: resolvedAccountId,
      label: typeof raw.account.label === "string" ? raw.account.label : out.label,
      ...(maskedEmail ? { maskedEmail } : {}),
      ...(typeof raw.account.plan === "string" ? { plan: raw.account.plan } : {}),
      ...(typeof raw.account.aiCredits === "number" ? { aiCredits: raw.account.aiCredits } : {}),
      ...(typeof raw.account.cliVersion === "string" ? { cliVersion: raw.account.cliVersion } : {}),
      ...(typeof raw.account.activeModel === "string" ? { activeModel: raw.account.activeModel } : {}),
    };
  }
  if (raw.quota && typeof raw.quota === "object" && !Array.isArray(raw.quota)) {
    out.quota = raw.quota;
  }
  if (Array.isArray(raw.groups)) {
    out.groups = raw.groups;
  }
  const tokenUsage = sanitizeTokenUsageForUpload(raw.tokenUsage);
  if (tokenUsage) {
    out.tokenUsage = tokenUsage;
  }

  return out;
}

function buildTestPayload(cfg) {
  const now = Date.now();
  return {
    source: cfg.source,
    account: {
      id: cfg.accountId || "default",
      label: cfg.label,
      maskedEmail: "de***@gmail.com",
      plan: "Google AI Pro",
      aiCredits: 120,
      cliVersion: "1.4.5",
      activeModel: "Gemini 4 Neon (High)",
    },
    updatedAt: new Date(now).toISOString(),
    groups: [
      {
        id: "gemini",
        name: "Gemini 模型池",
        models: ["Gemini Pro", "Gemini Flash"],
        window5h: {
          remainingPercent: 76.5,
          resetAt: new Date(now + 2.5 * 60 * 60 * 1000).toISOString(),
        },
        weekly: {
          remainingPercent: 62.0,
          resetAt: new Date(now + 4.2 * 24 * 60 * 60 * 1000).toISOString(),
        },
      },
      {
        id: "partner",
        name: "Claude / GPT 合作模型池",
        models: ["Claude Sonnet", "GPT"],
        window5h: {
          remainingPercent: 42.0,
          resetAt: new Date(now + 1.8 * 60 * 60 * 1000).toISOString(),
        },
        weekly: {
          remainingPercent: 28.5,
          resetAt: new Date(now + 4.2 * 24 * 60 * 60 * 1000).toISOString(),
        },
      },
    ],
  };
}

async function readStdin() {
  const chunks = [];
  for await (const chunk of process.stdin) {
    chunks.push(Buffer.from(chunk));
  }
  return Buffer.concat(chunks).toString("utf8").trim();
}

function parseArgs(argv) {
  const args = { test: false, file: "", quiet: false };
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i];
    if (token === "--test") args.test = true;
    else if (token === "--quiet") args.quiet = true;
    else if (token === "--file" && argv[i + 1]) {
      args.file = argv[i + 1];
      i++;
    }
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const cfg = getConfig();

  if (!cfg.endpoint || !cfg.token) {
    if (!args.quiet) {
      console.error(
        `Missing QUOTA_ENDPOINT or QUOTA_PUSH_TOKEN. Set env vars or create ${DEFAULT_CONFIG_PATH}`,
      );
    }
    process.exitCode = 1;
    return;
  }

  const endpoint = validateEndpoint(cfg.endpoint);

  let rawPayload;
  if (args.test) {
    rawPayload = buildTestPayload(cfg);
  } else if (args.file) {
    const resolved = path.resolve(args.file);
    const content = fs.readFileSync(resolved, "utf8");
    rawPayload = JSON.parse(content);
  } else {
    const stdinText = await readStdin();
    if (!stdinText) {
      throw new Error("No input JSON provided on stdin");
    }
    rawPayload = JSON.parse(stdinText);
  }

  const sanitized = sanitizePayloadForUpload(rawPayload, cfg);

  const response = await fetch(endpoint, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${cfg.token}`,
    },
    body: JSON.stringify(sanitized),
    signal: AbortSignal.timeout(10_000),
  });

  if (!response.ok) {
    const errText = await response.text().catch(() => "");
    throw new Error(`Push failed (${response.status}): ${errText.slice(0, 200)}`);
  }

  const result = await response.json().catch(() => ({ ok: true }));
  if (!args.quiet) {
    console.log(
      `Synced quota [${result.accountId ?? sanitized.accountId}] (${result.groupsCount ?? "?"} groups, history=${result.historyCount ?? "?"}) at ${result.updatedAt ?? sanitized.updatedAt}`,
    );
  }
}

main().catch((err) => {
  if (!process.argv.includes("--quiet")) {
    console.error(err instanceof Error ? err.message : "Unexpected error");
  }
  process.exitCode = 1;
});
