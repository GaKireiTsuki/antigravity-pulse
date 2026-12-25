import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { normalizeModelKey } from "./pricing.mjs";

const execFileAsync = promisify(execFile);

export const LIVE_ENDPOINTS = {
  antigravityModels: "https://antigravity.google/docs/models.md",
  googlePricing: "https://ai.google.dev/gemini-api/docs/pricing.md.txt",
  claudePricing: "https://platform.claude.com/docs/en/about-claude/pricing.md",
  modelsDev: "https://models.dev/api.json",
};

const CATALOG_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for official pricing & docs
const CLI_MODELS_TTL_MS = 30 * 60 * 1000; // 30 minutes for `agy models`
const CLI_USAGE_TTL_MS = 60 * 1000; // 60 seconds for `agy usage --json`
const FETCH_TIMEOUT_MS = 9000;
const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;

function stripAnsiAndProgress(raw) {
  return String(raw || "")
    .replace(/\x1b\[[0-9;?]*[a-zA-Z]/g, "")
    .split("\n")
    .map((line) => {
      const parts = line.split("\r");
      return parts[parts.length - 1];
    })
    .join("\n");
}

export function resolveAgyBin() {
  const candidates = [
    process.env.AGY_BIN,
    path.join(os.homedir(), ".gemini", "bin", "agy"),
    "/usr/local/bin/agy",
    "/opt/homebrew/bin/agy",
  ].filter(Boolean);
  for (const c of candidates) {
    try {
      if (fs.existsSync(c)) return c;
    } catch {}
  }
  return "agy";
}

function inferFamilyAndPool(key, rawLabel = "") {
  const s = `${key} ${rawLabel}`.toLowerCase();
  if (s.includes("claude") || s.includes("opus") || s.includes("sonnet") || s.includes("haiku") || s.includes("fable")) {
    return { family: "Claude", pool: "claude" };
  }
  if (s.includes("gpt") || s.includes("openai")) {
    return { family: "GPT", pool: "claude" };
  }
  return { family: "Gemini", pool: "gemini" };
}

function cleanDisplayBaseName(displayName) {
  return String(displayName || "")
    .replace(/\s*\((?:Low|Medium|High|XHigh|Extra|Extra High|thinking)\)\s*/gi, "")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Parse output of `agy models` into live available variants and unique reasoning models.
 */
export function parseAgyModelsOutput(rawStdout) {
  const clean = stripAnsiAndProgress(rawStdout);
  const variants = [];
  const orchestrators = [];
  const byCanonical = {};

  for (const line of clean.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = trimmed.match(/^([a-z0-9][a-z0-9._-]+)(?:\t+|\s{2,})(.+)$/i);
    if (!m) continue;
    const rawId = m[1].trim();
    const displayName = m[2].trim();
    const isOrchestrator = rawId.includes("orchestrator") || /^orchestrator\b/i.test(displayName);
    const canonicalKey = normalizeModelKey(rawId);
    const effortMatch =
      rawId.match(/-(xhigh|high|medium|low|max|none)$/i) ||
      displayName.match(/\((XHigh|High|Medium|Low|Extra)\)/i);
    const effort = effortMatch ? effortMatch[1].toLowerCase() : null;

    if (isOrchestrator) {
      orchestrators.push({ rawId, displayName, canonicalKey });
      variants.push({ rawId, displayName, canonicalKey, effort, isOrchestrator: true });
      continue;
    }

    variants.push({ rawId, displayName, canonicalKey, effort, isOrchestrator: false });
    const fp = inferFamilyAndPool(canonicalKey, displayName);
    if (!byCanonical[canonicalKey]) {
      byCanonical[canonicalKey] = {
        key: canonicalKey,
        label: cleanDisplayBaseName(displayName) || canonicalKey,
        family: fp.family,
        pool: fp.pool,
        efforts: [],
        rawIds: [],
      };
    }
    if (effort && !byCanonical[canonicalKey].efforts.includes(effort)) {
      byCanonical[canonicalKey].efforts.push(effort);
    }
    if (!byCanonical[canonicalKey].rawIds.includes(rawId)) {
      byCanonical[canonicalKey].rawIds.push(rawId);
    }
  }

  const canonicalKeys = Object.keys(byCanonical);
  return {
    variants,
    orchestrators,
    byCanonical,
    canonicalKeys,
    reasoningModelCount: canonicalKeys.length,
    orchestratorCount: orchestrators.length,
    variantCount: variants.length,
  };
}

/**
 * Parse output of `agy usage --json` into structured live dual-pool quota buckets.
 */
export function parseAgyUsageOutput(rawStdout, fetchedAtMs = Date.now()) {
  const clean = stripAnsiAndProgress(rawStdout).trim();
  const jsonStart = clean.indexOf("{");
  if (jsonStart < 0) return null;
  let parsed;
  try {
    parsed = JSON.parse(clean.slice(jsonStart));
  } catch {
    return null;
  }

  const data = parsed?.command?.data || parsed?.data || null;
  const rawGroups = Array.isArray(data?.groups) ? data.groups : [];
  if (rawGroups.length === 0) return null;

  const groups = {};
  for (const g of rawGroups) {
    const name = String(g.name || "").trim();
    const desc = String(g.description || "").trim();
    const buckets = Array.isArray(g.buckets) ? g.buckets : [];
    const firstId = String(buckets[0]?.id || "").toLowerCase();
    const pool =
      firstId.startsWith("3p") || /claude|gpt/i.test(name) ? "claude" : "gemini";

    // Extract member model names from "Models within this group: Gemini Neon, Gemini Carbon, ..."
    const mMatch = desc.match(/Models within this group:\s*(.+)$/i);
    const members = mMatch
      ? mMatch[1]
          .split(",")
          .map((x) => x.trim())
          .filter(Boolean)
      : [];

    const entry = {
      pool,
      name,
      description: desc,
      members,
      win5h: null,
      win7d: null,
    };

    for (const b of buckets) {
      const frac = Number(b.remaining_fraction);
      if (!Number.isFinite(frac)) continue;
      const clampedFrac = Math.max(0, Math.min(1, frac));
      const resetMs = b.reset_time ? Date.parse(b.reset_time) : null;
      const winObj = {
        id: b.id || "",
        name: b.name || "",
        window: b.window || "",
        description: b.description || "",
        remainingFraction: clampedFrac,
        remainingPct: Number((clampedFrac * 100).toFixed(1)),
        resetTime: b.reset_time || null,
        resetAtMs: Number.isFinite(resetMs) ? resetMs : null,
      };
      if (b.window === "5h" || String(b.id || "").includes("5h")) {
        entry.win5h = winObj;
      } else if (b.window === "weekly" || String(b.id || "").includes("weekly")) {
        entry.win7d = winObj;
      }
    }

    groups[pool] = entry;
  }

  return {
    fetchedAtMs,
    description: data?.description || "",
    groups,
  };
}

/**
 * Parse Google Gemini Developer API official markdown pricing (`ai.google.dev/gemini-api/docs/pricing.md.txt`).
 */
export function parseGooglePricingMarkdown(md) {
  const models = {};
  if (!md || typeof md !== "string") return models;

  const skipPattern = /(transcribe|tts|imagen|veo|embedding|robotics|computer-use|live|audio|gemma|learnlm)/i;
  const sections = md.split(/\n(?=## )/);

  for (const sec of sections) {
    const hm = sec.match(/^## ([^\n{]+)\s*\{#([^}]+)\}/);
    if (!hm) continue;
    const title = hm[1].trim();
    const rawId = hm[2].trim().toLowerCase();
    if (!rawId.startsWith("gemini-") || skipPattern.test(rawId) || skipPattern.test(title)) {
      continue;
    }

    const stdIdx = sec.search(/\nStandard\b/);
    const startIdx = stdIdx >= 0 ? stdIdx : 0;
    const nextTier = sec.slice(startIdx + 10).search(/\n(?:Batch|Flex|Priority)\b/);
    const block = nextTier >= 0 ? sec.slice(startIdx, startIdx + 10 + nextTier) : sec.slice(startIdx, startIdx + 6000);

    const rows = [...block.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/gi)]
      .map((m) =>
        [...m[1].matchAll(/<t[dh][^>]*>([\s\S]*?)<\/t[dh]>/gi)].map((c) =>
          c[1].replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim()
        )
      )
      .filter((r) => r.length >= 2);

    let input = null;
    let output = null;
    let cache = null;

    for (const r of rows) {
      const label = r[0].toLowerCase();
      const paidCell = r[r.length - 1];
      const pm = paidCell.match(/\$([0-9]+(?:\.[0-9]+)?)/);
      if (!pm) continue;
      const val = Number(pm[1]);
      if (!Number.isFinite(val)) continue;
      if (label.startsWith("input price") && input === null) {
        input = val;
      } else if (label.startsWith("output price") && output === null) {
        output = val;
      } else if (label.startsWith("context caching price") && cache === null) {
        cache = val;
      }
    }

    if (input !== null && output !== null) {
      const key = normalizeModelKey(rawId);
      models[key] = {
        key,
        label: title,
        family: "Gemini",
        pool: "gemini",
        input,
        cache: cache !== null ? cache : Number((input * 0.05).toFixed(4)),
        output,
        source: "ai.google.dev",
      };
    }
  }
  return models;
}

/**
 * Parse Anthropic official pricing markdown (`platform.claude.com/docs/en/about-claude/pricing.md`).
 */
export function parseClaudePricingMarkdown(md) {
  const models = {};
  if (!md || typeof md !== "string") return models;

  const parseUsd = (cell) => {
    const m = String(cell || "").match(/\$([0-9]+(?:\.[0-9]+)?)/);
    return m ? Number(m[1]) : null;
  };

  for (const line of md.split("\n")) {
    if (!line.startsWith("| Claude ")) continue;
    const cols = line
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
    if (cols.length < 6) continue;

    // Skip secondary >100k surcharge tier rows (keep base pricing row)
    if (/prompts?\s+over\s+/i.test(cols[0])) continue;

    // Clean markdown links & parenthetical qualifiers cleanly
    const cleanName = cols[0]
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\([^)]*\)/g, "")
      .replace(/\s+/g, " ")
      .trim();

    const m = cleanName.match(/^Claude\s+(Opus|Sonnet|Haiku|Fable|Mythos)\s+([0-9]+(?:\.[0-9]+)?)/i);
    if (!m) continue;

    const familyWord = m[1].toLowerCase();
    const verSlug = m[2].replace(/\./g, "-");
    const rawKey = `claude-${familyWord}-${verSlug}`;
    const key = normalizeModelKey(rawKey);

    const input = parseUsd(cols[1]);
    const cacheWrite5m = parseUsd(cols[2]);
    const cache = parseUsd(cols[4]);
    const output = parseUsd(cols[5]);

    if (input === null || output === null) continue;
    // Prefer first (primary) row if duplicate model key appears
    if (!models[key]) {
      models[key] = {
        key,
        label: `Claude ${m[1]} ${m[2]}`,
        family: "Claude",
        pool: "claude",
        input,
        cache: cache !== null ? cache : Number((input * 0.1).toFixed(4)),
        cacheWrite5m: cacheWrite5m !== null ? cacheWrite5m : Number((input * 1.25).toFixed(4)),
        output,
        source: "platform.claude.com",
      };
    }
  }
  return models;
}

/**
 * Parse official Antigravity models documentation (`antigravity.google/docs/models.md`)
 * for Antigravity-specific context limits and official model roster.
 */
export function parseAntigravityModelsMarkdown(md) {
  const contextLimits = {};
  const docsModels = [];
  if (!md || typeof md !== "string") return { contextLimits, docsModels };

  // 1. Parse model availability table rows
  for (const line of md.split("\n")) {
    if (!line.startsWith("|")) continue;
    if (!/gemini|claude|gpt|orchestrator/i.test(line)) continue;
    const cols = line
      .split("|")
      .map((c) => c.trim())
      .filter(Boolean);
    if (cols.length < 5) continue;
    if (/^model$/i.test(cols[0]) || /^---/.test(cols[0])) continue;

    const cleanName = cols[0]
      .replace(/!\[[^\]]*\]\([^)]+\)/g, "")
      .replace(/\[([^\]]+)\]\([^)]+\)/g, "$1")
      .replace(/\\?\*/g, "")
      .replace(/\s*\(thinking\)/gi, "")
      .trim();
    if (!cleanName || /^orchestrator$/i.test(cleanName)) continue;

    const key = normalizeModelKey(cleanName.replace(/\s+/g, "-"));
    if (key && key !== "unknown" && !docsModels.some((x) => x.key === key)) {
      docsModels.push({
        key,
        label: cleanName,
        free: cols[1].includes("✅"),
        pro: cols[2].includes("✅"),
        ultra: cols[3].includes("✅"),
        enterprise: cols[4].includes("✅"),
      });
    }
  }

  // 2. Parse ### <Model Name> sections for Antigravity context windows (e.g. "Up to 512K tokens")
  const sections = md.split(/\n(?=### )/);
  for (const sec of sections) {
    const hm = sec.match(/^### ([^\n]+)/);
    if (!hm) continue;
    const title = hm[1].trim();
    if (!/gemini|claude|gpt/i.test(title)) continue;
    const cm = sec.match(/Context window[^:\n]*:\s*[^\n]*?(\d+(?:\.\d+)?)\s*([KM])\s*tokens/i);
    if (!cm) continue;
    const n = Number(cm[1]);
    const mult = cm[2].toUpperCase() === "M" ? 1_000_000 : 1_000;
    const key = normalizeModelKey(title.replace(/\s+/g, "-"));
    if (key && Number.isFinite(n)) {
      contextLimits[key] = Math.round(n * mult);
    }
  }

  return { contextLimits, docsModels };
}

/**
 * Parse fallback structured JSON from `models.dev/api.json`.
 */
export function parseModelsDevJson(obj) {
  const models = {};
  if (!obj || typeof obj !== "object") return models;

  const providers = ["google", "anthropic", "google-vertex", "openai"];
  for (const prov of providers) {
    const pModels = obj[prov]?.models;
    if (!pModels || typeof pModels !== "object") continue;
    for (const [rawId, info] of Object.entries(pModels)) {
      const id = rawId.replace(/@default$/i, "").toLowerCase();
      if (!/^(gemini-|claude-|gpt-oss)/i.test(id)) continue;
      const cost = info?.cost;
      if (!cost || !Number.isFinite(cost.input) || !Number.isFinite(cost.output)) continue;
      const key = normalizeModelKey(id);
      if (models[key]) continue; // First provider wins (google / anthropic before vertex)
      const fp = inferFamilyAndPool(key, info?.name || id);
      models[key] = {
        key,
        label: info?.name || key,
        family: fp.family,
        pool: fp.pool,
        input: Number(cost.input),
        cache: Number.isFinite(cost.cache_read) ? Number(cost.cache_read) : Number((cost.input * 0.05).toFixed(4)),
        output: Number(cost.output),
        contextLimit: Number.isFinite(info?.limit?.context) ? Number(info.limit.context) : null,
        source: "models.dev",
      };
    }
  }
  return models;
}

async function fetchText(url, timeoutMs = FETCH_TIMEOUT_MS) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "antigravity-pulse/1.1.0" },
    });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

export class LiveSyncManager {
  constructor({ dataDir, onUpdate } = {}) {
    this.dataDir = dataDir;
    this.cachePath = path.join(dataDir, "live-catalog.json");
    this.onUpdate = typeof onUpdate === "function" ? onUpdate : () => {};
    this.agyBin = resolveAgyBin();

    this.state = {
      version: 1,
      lastCatalogSyncAt: 0,
      lastCliModelsSyncAt: 0,
      lastUsageSyncAt: 0,
      models: {}, // canonicalKey -> { key, label, family, pool, input, cache, output, contextLimit, source }
      contextLimits: {}, // canonicalKey -> antigravity context limit
      docsModels: [], // official antigravity docs table roster
      cliModels: null, // parsed `agy models`
      liveUsage: null, // parsed `agy usage --json`
      liveDetectedResets: [], // auto-detected bonus resets when `agy usage` remaining jumps up mid-window
      liveCapHistory: [], // persisted live CLI capacity samples across window resets & tier changes
      sources: {}, // { agyModels, agyUsage, googlePricing, claudePricing, antigravityModels, modelsDev }
    };

    this._inFlightCatalog = null;
    this._inFlightModels = null;
    this._inFlightUsage = null;
    this._loadCache();
  }

  _prunePoisonedCapHistory() {
    if (!Array.isArray(this.state.liveCapHistory) || this.state.liveCapHistory.length < 2) return false;
    const before = this.state.liveCapHistory.length;
    const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
    this.state.liveCapHistory = this.state.liveCapHistory.filter((entry) => {
      if (!entry || !Number.isFinite(entry.capUsd) || entry.capUsd <= 0) return false;
      // High-confidence (>=50% used) locally-opened entries are always kept
      if (entry.usedFrac >= 0.5 && entry.windowOpenedLocally !== false) return true;
      // Drop low-confidence (<50% used) downward outliers contradicted by a stronger sample within ±14 days
      const minStrongFrac = entry.kind === "5h" ? 0.12 : 0.05;
      const contradicted = this.state.liveCapHistory.some(
        (other) =>
          other !== entry &&
          other.pool === entry.pool &&
          other.kind === entry.kind &&
          Math.abs((other.observedAtMs || 0) - (entry.observedAtMs || 0)) <= TWO_WEEKS_MS &&
          other.usedFrac >= minStrongFrac &&
          other.capUsd >= entry.capUsd * 1.45 &&
          (other.costUsd || 0) > (entry.costUsd || 0) * 1.5
      );
      return !contradicted;
    });
    return this.state.liveCapHistory.length !== before;
  }

  _loadCache() {
    try {
      if (!fs.existsSync(this.cachePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.cachePath, "utf8"));
      if (parsed && parsed.version === 1) {
        this.state = {
          ...this.state,
          ...parsed,
          models: parsed.models || {},
          contextLimits: parsed.contextLimits || {},
          docsModels: Array.isArray(parsed.docsModels) ? parsed.docsModels : [],
          liveDetectedResets: Array.isArray(parsed.liveDetectedResets) ? parsed.liveDetectedResets : [],
          liveCapHistory: Array.isArray(parsed.liveCapHistory) ? parsed.liveCapHistory : [],
          sources: parsed.sources || {},
        };
        if (this._prunePoisonedCapHistory()) {
          this._persistCache();
        }
      }
    } catch {}
  }

  _persistCache() {
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      const tmp = `${this.cachePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(this.state, null, 2));
      fs.renameSync(tmp, this.cachePath);
    } catch {}
  }

  getState() {
    return this.state;
  }

  async syncCliModels(force = false) {
    const now = Date.now();
    if (!force && this.state.cliModels && now - this.state.lastCliModelsSyncAt < CLI_MODELS_TTL_MS) {
      return { ok: true, cached: true };
    }
    if (this._inFlightModels) return this._inFlightModels;

    this._inFlightModels = (async () => {
      try {
        const { stdout } = await execFileAsync(this.agyBin, ["models"], {
          timeout: 12000,
          maxBuffer: 2 * 1024 * 1024,
        });
        const parsed = parseAgyModelsOutput(stdout);
        if (parsed.variantCount > 0) {
          this.state.cliModels = parsed;
          this.state.lastCliModelsSyncAt = Date.now();
          this.state.sources.agyModels = {
            ok: true,
            at: this.state.lastCliModelsSyncAt,
            count: parsed.reasoningModelCount,
            variants: parsed.variantCount,
          };
          this._persistCache();
          this.onUpdate("cliModels");
          return { ok: true, count: parsed.reasoningModelCount, variants: parsed.variantCount };
        }
        throw new Error("Empty model list");
      } catch (err) {
        this.state.sources.agyModels = { ok: false, at: Date.now(), error: err?.message || String(err) };
        return { ok: false, error: err?.message || String(err) };
      } finally {
        this._inFlightModels = null;
      }
    })();

    return this._inFlightModels;
  }

  async syncCliUsage(force = false) {
    const now = Date.now();
    if (!force && this.state.liveUsage && now - this.state.lastUsageSyncAt < CLI_USAGE_TTL_MS) {
      return { ok: true, cached: true };
    }
    if (this._inFlightUsage) return this._inFlightUsage;

    this._inFlightUsage = (async () => {
      try {
        const { stdout } = await execFileAsync(this.agyBin, ["usage", "--json"], {
          timeout: 12000,
          maxBuffer: 2 * 1024 * 1024,
        });
        const parsed = parseAgyUsageOutput(stdout, Date.now());
        if (parsed && Object.keys(parsed.groups).length > 0) {
          this._detectLiveUsageBonusJump(this.state.liveUsage, parsed);
          this.state.liveUsage = parsed;
          this.state.lastUsageSyncAt = parsed.fetchedAtMs;
          this.state.sources.agyUsage = {
            ok: true,
            at: parsed.fetchedAtMs,
            groups: Object.keys(parsed.groups).length,
          };
          this._persistCache();
          this.onUpdate("cliUsage");
          return { ok: true, groups: Object.keys(parsed.groups).length };
        }
        throw new Error("No usage groups returned");
      } catch (err) {
        this.state.sources.agyUsage = { ok: false, at: Date.now(), error: err?.message || String(err) };
        return { ok: false, error: err?.message || String(err) };
      } finally {
        this._inFlightUsage = null;
      }
    })();

    return this._inFlightUsage;
  }

  recordLiveCapObservation({
    pool,
    kind,
    resetAtMs,
    observedAtMs,
    usedFrac,
    costUsd,
    capUsd,
    windowOpenedLocally = true,
  }) {
    if (!pool || !kind || !Number.isFinite(resetAtMs) || !Number.isFinite(capUsd) || capUsd <= 0) {
      return false;
    }
    const minFrac = kind === "5h" ? 0.04 : 0.025;
    const minCost = pool === "claude" ? (kind === "5h" ? 0.5 : 1.0) : kind === "5h" ? 2.0 : 5.0;
    if (!Number.isFinite(usedFrac) || usedFrac < minFrac || !Number.isFinite(costUsd) || costUsd < minCost) {
      return false;
    }
    if (!Array.isArray(this.state.liveCapHistory)) {
      this.state.liveCapHistory = [];
    }
    const nowObs = observedAtMs || Date.now();
    const winKey = Math.round(resetAtMs / 60000);
    const roundedCap = Number(capUsd.toFixed(2));
    const roundedFrac = Number(usedFrac.toFixed(4));
    const roundedCost = Number(costUsd.toFixed(2));

    // Guard against off-device/cloud-contaminated downward outliers:
    // external spend E >= 0 can ONLY push local_cost/usedFrac DOWN, never UP.
    // Only accept a >=30% drop below a recent verified higher cap when this window was opened locally
    // AND >=50% was actually burned locally on a brand-new window.
    const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
    const minStrongFrac = kind === "5h" ? 0.12 : 0.05;
    const recentStrong = this.state.liveCapHistory
      .filter(
        (e) =>
          e.pool === pool &&
          e.kind === kind &&
          nowObs - (e.observedAtMs || 0) <= TWO_WEEKS_MS &&
          e.usedFrac >= minStrongFrac
      )
      .sort((a, b) => b.capUsd - a.capUsd)[0];
    if (recentStrong && roundedCap < recentStrong.capUsd * 0.7) {
      const sameWindow = Math.round(recentStrong.resetAtMs / 60000) === winKey;
      if (sameWindow || !windowOpenedLocally || roundedFrac < 0.5) {
        return false;
      }
    }

    const existing = this.state.liveCapHistory.find(
      (e) => e.pool === pool && e.kind === kind && Math.round(e.resetAtMs / 60000) === winKey
    );
    let dirty = false;

    if (existing) {
      // Update when more usage accrued OR when server reconciled a temporary reservation dip on the same window
      const fracGrew = roundedFrac >= existing.usedFrac + 0.015;
      const capChanged = Math.abs(roundedCap - existing.capUsd) / Math.max(1, existing.capUsd) >= 0.02;
      const isNewer = nowObs >= existing.observedAtMs;
      const reconciledDip = isNewer && existing.usedFrac - roundedFrac > 0 && existing.usedFrac - roundedFrac <= 0.025 && capChanged;
      if ((roundedFrac >= existing.usedFrac && (fracGrew || capChanged)) || reconciledDip) {
        existing.observedAtMs = nowObs;
        existing.usedFrac = roundedFrac;
        existing.costUsd = roundedCost;
        existing.capUsd = roundedCap;
        existing.windowOpenedLocally = Boolean(windowOpenedLocally);
        dirty = true;
      }
    } else {
      this.state.liveCapHistory.push({
        pool,
        kind,
        resetAtMs,
        observedAtMs: nowObs,
        usedFrac: roundedFrac,
        costUsd: roundedCost,
        capUsd: roundedCap,
        windowOpenedLocally: Boolean(windowOpenedLocally),
      });
      this.state.liveCapHistory.sort((a, b) => a.observedAtMs - b.observedAtMs);
      if (this.state.liveCapHistory.length > 40) {
        this.state.liveCapHistory = this.state.liveCapHistory.slice(-40);
      }
      dirty = true;
    }

    if (this._prunePoisonedCapHistory()) {
      dirty = true;
    }
    if (dirty) {
      this._persistCache();
    }
    return dirty;
  }

  _detectLiveUsageBonusJump(prevUsage, nextUsage) {
    if (!prevUsage?.groups || !nextUsage?.groups) return;
    const nowMs = nextUsage.fetchedAtMs || Date.now();
    for (const pool of ["gemini", "claude"]) {
      const pg = prevUsage.groups[pool];
      const ng = nextUsage.groups[pool];
      if (!pg || !ng) continue;
      for (const winKey of ["win5h", "win7d"]) {
        const pb = pg[winKey];
        const nb = ng[winKey];
        if (!pb || !nb) continue;
        // If remaining fraction jumped upward by >=12% BEFORE the previous reset_time, official extra reset or tier upgrade occurred!
        if (
          pb.resetAtMs &&
          nowMs < pb.resetAtMs - 5 * 60000 &&
          nb.remainingFraction - pb.remainingFraction >= 0.12
        ) {
          const winMs = winKey === "win7d" ? SEVEN_DAYS_MS : FIVE_HOURS_MS;
          const shiftedWindow = Boolean(nb.resetAtMs && Math.abs(nb.resetAtMs - pb.resetAtMs) > 10 * 60000);
          let exactAtMs = nowMs;
          if (shiftedWindow && nb.resetAtMs) {
            const inferredStart = nb.resetAtMs - winMs;
            if (inferredStart <= nowMs && inferredStart >= nowMs - winMs) {
              exactAtMs = inferredStart;
            }
          }
          const already = this.state.liveDetectedResets.some(
            (r) => r.pool === pool && Math.abs(r.atMs - exactAtMs) < 35 * 60000
          );
          if (!already) {
            this.state.liveDetectedResets.push({
              id: `auto-livejump-${pool}-${exactAtMs}`,
              pool,
              scope: winKey === "win7d" ? "both" : "5h",
              atMs: exactAtMs,
              shiftedWindow,
              source: "auto",
              manual: false,
              kind: "live_usage_jump",
              reason: `官方实时配额在重置前由 ${pb.remainingPct}% 回升至 ${nb.remainingPct}%`,
            });
            if (this.state.liveDetectedResets.length > 30) {
              this.state.liveDetectedResets.shift();
            }
          }
        }
      }
    }
  }

  async syncRemoteCatalog(force = false) {
    const now = Date.now();
    if (
      !force &&
      Object.keys(this.state.models).length > 0 &&
      now - this.state.lastCatalogSyncAt < CATALOG_TTL_MS
    ) {
      return { ok: true, cached: true };
    }
    if (this._inFlightCatalog) return this._inFlightCatalog;

    this._inFlightCatalog = (async () => {
      const results = await Promise.allSettled([
        fetchText(LIVE_ENDPOINTS.googlePricing),
        fetchText(LIVE_ENDPOINTS.claudePricing),
        fetchText(LIVE_ENDPOINTS.antigravityModels),
        fetchText(LIVE_ENDPOINTS.modelsDev),
      ]);

      const merged = { ...this.state.models };
      const ctxLimits = { ...this.state.contextLimits };
      let anySuccess = false;

      // Fallback first (lowest priority among live remote sources)
      if (results[3].status === "fulfilled") {
        try {
          const mdModels = parseModelsDevJson(JSON.parse(results[3].value));
          for (const [k, v] of Object.entries(mdModels)) {
            if (!merged[k] || merged[k].source === "models.dev") {
              merged[k] = v;
            }
          }
          this.state.sources.modelsDev = { ok: true, at: Date.now(), count: Object.keys(mdModels).length };
          anySuccess = true;
        } catch (err) {
          this.state.sources.modelsDev = { ok: false, at: Date.now(), error: err?.message || String(err) };
        }
      } else {
        this.state.sources.modelsDev = { ok: false, at: Date.now(), error: results[3].reason?.message || "fetch failed" };
      }

      // First-party Google Gemini API pricing (overrides fallback)
      if (results[0].status === "fulfilled") {
        const gModels = parseGooglePricingMarkdown(results[0].value);
        for (const [k, v] of Object.entries(gModels)) {
          merged[k] = { ...(merged[k] || {}), ...v };
        }
        this.state.sources.googlePricing = { ok: true, at: Date.now(), count: Object.keys(gModels).length };
        if (Object.keys(gModels).length > 0) anySuccess = true;
      } else {
        this.state.sources.googlePricing = { ok: false, at: Date.now(), error: results[0].reason?.message || "fetch failed" };
      }

      // First-party Anthropic Claude API pricing (overrides fallback)
      if (results[1].status === "fulfilled") {
        const cModels = parseClaudePricingMarkdown(results[1].value);
        for (const [k, v] of Object.entries(cModels)) {
          merged[k] = { ...(merged[k] || {}), ...v };
        }
        this.state.sources.claudePricing = { ok: true, at: Date.now(), count: Object.keys(cModels).length };
        if (Object.keys(cModels).length > 0) anySuccess = true;
      } else {
        this.state.sources.claudePricing = { ok: false, at: Date.now(), error: results[1].reason?.message || "fetch failed" };
      }

      // First-party Antigravity Models docs (official context limits + roster)
      if (results[2].status === "fulfilled") {
        const agyDocs = parseAntigravityModelsMarkdown(results[2].value);
        Object.assign(ctxLimits, agyDocs.contextLimits);
        if (agyDocs.docsModels.length > 0) {
          this.state.docsModels = agyDocs.docsModels;
        }
        this.state.sources.antigravityModels = {
          ok: true,
          at: Date.now(),
          count: agyDocs.docsModels.length,
        };
        anySuccess = true;
      } else {
        this.state.sources.antigravityModels = { ok: false, at: Date.now(), error: results[2].reason?.message || "fetch failed" };
      }

      if (anySuccess) {
        this.state.models = merged;
        this.state.contextLimits = ctxLimits;
        this.state.lastCatalogSyncAt = Date.now();
        this._persistCache();
        this.onUpdate("remoteCatalog");
      }

      this._inFlightCatalog = null;
      return {
        ok: anySuccess,
        modelCount: Object.keys(this.state.models).length,
        sources: this.state.sources,
      };
    })();

    return this._inFlightCatalog;
  }

  async syncAll({ forceCatalog = false, forceModels = false, forceUsage = false, allowRemote = true } = {}) {
    const tasks = [
      this.syncCliModels(forceModels),
      this.syncCliUsage(forceUsage),
    ];
    if (allowRemote) {
      tasks.push(this.syncRemoteCatalog(forceCatalog));
    }
    const [cliModels, cliUsage, remoteCatalog] = await Promise.all(tasks);
    return { cliModels, cliUsage, remoteCatalog: remoteCatalog || { skipped: true } };
  }

  maybeBackgroundSync({ hasNewSteps = false, allowRemote = true } = {}) {
    const now = Date.now();
    if (!this.state.cliModels || now - this.state.lastCliModelsSyncAt >= CLI_MODELS_TTL_MS) {
      this.syncCliModels(false).catch(() => {});
    }
    if (
      !this.state.liveUsage ||
      now - this.state.lastUsageSyncAt >= CLI_USAGE_TTL_MS ||
      (hasNewSteps && now - this.state.lastUsageSyncAt >= 20_000)
    ) {
      this.syncCliUsage(hasNewSteps).catch(() => {});
    }
    if (
      allowRemote &&
      (Object.keys(this.state.models).length === 0 || now - this.state.lastCatalogSyncAt >= CATALOG_TTL_MS)
    ) {
      this.syncRemoteCatalog(false).catch(() => {});
    }
  }
}
