import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { DatabaseSync } from "node:sqlite";
import {
  DEFAULT_SETTINGS,
  computeStepCost,
  getCatalogList,
  getModelInfo,
  normalizeModelKey,
  resolveRatesAt,
} from "./pricing.mjs";
import { analyzeConversationContext } from "./context-analyzer.mjs";
import { LiveSyncManager } from "./live-sync.mjs";

const INDEX_VERSION = 2;
const FIVE_HOURS_MS = 5 * 60 * 60 * 1000;
const SEVEN_DAYS_MS = 7 * 24 * 60 * 60 * 1000;
const CACHE_ANOMALY_WINDOW_MS = 4 * 60 * 1000;
const CACHE_ANOMALY_MIN_PREV_CTX = 30000;

function deepMerge(target, patch) {
  if (!patch || typeof patch !== "object") return structuredClone(target);
  const out = structuredClone(target);
  for (const [k, v] of Object.entries(patch)) {
    if (v && typeof v === "object" && !Array.isArray(v) && out[k] && typeof out[k] === "object") {
      out[k] = deepMerge(out[k], v);
    } else if (v !== undefined) {
      out[k] = v;
    }
  }
  return out;
}

function toLocalDayKey(tsMs) {
  const d = new Date(tsMs);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

function startOfLocalDay(tsMs) {
  const d = new Date(tsMs);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function getBillingCycleBounds(nowMs, billingDay = 1) {
  const clamped = Math.max(1, Math.min(28, Number(billingDay) || 1));
  const start = new Date(nowMs);
  if (start.getDate() >= clamped) {
    start.setDate(clamped);
  } else {
    start.setMonth(start.getMonth() - 1);
    start.setDate(clamped);
  }
  start.setHours(0, 0, 0, 0);

  const end = new Date(start.getTime());
  end.setMonth(end.getMonth() + 1);
  end.setDate(clamped);
  end.setHours(0, 0, 0, 0);

  return { startMs: start.getTime(), endMs: end.getTime() };
}

function startOfBillingCycle(nowMs, billingDay = 1) {
  return getBillingCycleBounds(nowMs, billingDay).startMs;
}

function parseQuotaNotice(text, tsMs) {
  if (!text || !text.includes("[quota]")) return null;
  const m = text.match(/model\s+([^\s]+)\s+is\s+low\s+on\s+quota\s*\((\d+)%\s+remaining,\s+resets\s+at\s+([^)]+)\)/i);
  if (!m) return null;
  const resetsAt = m[3].trim();
  const resetsAtMs = Date.parse(resetsAt);
  if (!Number.isFinite(resetsAtMs)) return null;
  const leadMs = resetsAtMs - tsMs;
  const kind = leadMs <= 5.5 * 3600000 ? "5h" : "7d";
  const modelKey = normalizeModelKey(m[1]);
  const pool = modelKey.startsWith("claude") || modelKey.startsWith("gpt") ? "claude" : "gemini";
  return {
    model: m[1],
    modelKey,
    pool,
    kind,
    remainingPct: Number(m[2]),
    resetsAt,
    resetsAtMs,
    tsMs,
  };
}

function median(nums) {
  if (!nums || nums.length === 0) return null;
  const arr = [...nums].sort((a, b) => a - b);
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

/**
 * Compute median of the most recent consistent quota tier/regime from chronological
 * `{ tsMs, cap }` observations. If the latest observation jumped by >=1.55x or <=0.65x
 * relative to older ones (e.g. Ultra 5x -> Ultra 20x upgrade), stops at the tier boundary
 * so stale pre-upgrade windows never drag down the current tier estimate.
 */
function recentRegimeStats(samples, maxRecent = 8) {
  if (!samples || samples.length === 0) return { cap: null, latestTs: 0, count: 0 };
  const sorted = [...samples]
    .filter((s) => Number.isFinite(s?.cap) && s.cap > 0)
    .sort((a, b) => a.tsMs - b.tsMs);
  if (sorted.length === 0) return { cap: null, latestTs: 0, count: 0 };

  const latest = sorted[sorted.length - 1];
  const regime = [latest.cap];
  for (let i = sorted.length - 2; i >= 0 && regime.length < maxRecent; i--) {
    const ratio = latest.cap / sorted[i].cap;
    if (ratio >= 1.55 || ratio <= 0.65) break;
    regime.push(sorted[i].cap);
  }
  return {
    cap: median(regime),
    latestTs: latest.tsMs,
    count: regime.length,
  };
}

function roundNiceUsd(val) {
  if (!Number.isFinite(val) || val <= 0) return 0;
  if (val < 10) return Math.max(1, Math.round(val));
  if (val < 50) return Math.round(val / 2) * 2;
  if (val < 300) return Math.round(val / 5) * 5;
  return Math.round(val / 10) * 10;
}

export class PulseStore {
  constructor(options = {}) {
    this.antigravityDir =
      options.antigravityDir ||
      process.env.PULSE_ANTIGRAVITY_DIR ||
      path.join(os.homedir(), ".gemini", "antigravity");
    this.ideDir =
      options.ideDir ||
      path.join(path.dirname(this.antigravityDir), "antigravity-ide");
    this.dataDir =
      options.dataDir ||
      process.env.PULSE_DATA_DIR ||
      path.join(this.antigravityDir, "plugin_data", "antigravity-pulse");

    this.settingsPath = path.join(this.dataDir, "settings.json");
    this.indexPath = path.join(this.dataDir, "index-v1.json");
    this.timingPath = path.join(this.dataDir, "timing.jsonl");
    this.inflightDir = path.join(this.dataDir, "inflight");

    this.settings = this._loadSettings();
    this.convCache = new Map(); // cid -> { path, mtimeMs, size, byteOffset, lastModel, steps, quotaHints }
    this.metaCache = { sig: "", summaries: new Map(), parents: new Map() };
    this.timingCache = { byteOffset: 0, size: 0, mtimeMs: 0, byKey: new Map(), byCidTs: new Map(), stopErrors: [] };

    this.revision = 0;
    this._dirtyIndex = false;
    this._persistTimer = null;
    this._lastSyncMs = 0;
    this.enableLiveSync = options.enableLiveSync !== false;
    this.liveSync = new LiveSyncManager({
      dataDir: this.dataDir,
      onUpdate: () => {
        this.revision++;
      },
    });
    if (options.initialLiveState) {
      this.liveSync.state = { ...this.liveSync.state, ...options.initialLiveState };
    }

    this._loadDiskIndex();
  }

  getLiveCatalog() {
    return this.liveSync.getState();
  }

  async syncLiveData(opts = {}) {
    if (!this.enableLiveSync) return { skipped: true };
    return this.liveSync.syncAll({
      ...opts,
      allowRemote: opts.allowRemote ?? this.settings.autoLiveSync !== false,
    });
  }

  getBrainDir() {
    return path.join(this.antigravityDir, "brain");
  }

  _ensureDataDir() {
    fs.mkdirSync(this.dataDir, { recursive: true });
  }

  _loadSettings() {
    try {
      if (fs.existsSync(this.settingsPath)) {
        const parsed = JSON.parse(fs.readFileSync(this.settingsPath, "utf8"));
        return deepMerge(DEFAULT_SETTINGS, parsed);
      }
    } catch {}
    return structuredClone(DEFAULT_SETTINGS);
  }

  saveSettings(patch) {
    this.settings = deepMerge(this.settings, patch);
    this._ensureDataDir();
    const tmp = `${this.settingsPath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.settings, null, 2));
    fs.renameSync(tmp, this.settingsPath);
    this.revision++;
    return this.settings;
  }

  resetCache() {
    this.convCache.clear();
    this.metaCache = { sig: "", summaries: new Map(), parents: new Map() };
    this.timingCache = { byteOffset: 0, size: 0, mtimeMs: 0, byKey: new Map(), byCidTs: new Map(), stopErrors: [] };
    try {
      if (fs.existsSync(this.indexPath)) fs.unlinkSync(this.indexPath);
    } catch {}
    this.revision++;
    this.sync(true);
    return { ok: true, revision: this.revision, conversations: this.convCache.size };
  }

  _loadDiskIndex() {
    try {
      if (!fs.existsSync(this.indexPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.indexPath, "utf8"));
      if (parsed?.version !== INDEX_VERSION || !parsed.convs) return;
      for (const [cid, entry] of Object.entries(parsed.convs)) {
        this.convCache.set(cid, entry);
      }
    } catch {
      this.convCache.clear();
    }
  }

  _schedulePersistIndex() {
    this._dirtyIndex = true;
    if (this._persistTimer) return;
    this._persistTimer = setTimeout(() => {
      this._persistTimer = null;
      this.flushIndexNow();
    }, 1200);
    if (typeof this._persistTimer.unref === "function") {
      this._persistTimer.unref();
    }
  }

  flushIndexNow() {
    if (!this._dirtyIndex) return;
    this._dirtyIndex = false;
    try {
      this._ensureDataDir();
      const payload = {
        version: INDEX_VERSION,
        savedAt: Date.now(),
        convs: Object.fromEntries(this.convCache.entries()),
      };
      const tmp = `${this.indexPath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(payload));
      fs.renameSync(tmp, this.indexPath);
    } catch {
      // non-fatal
    }
  }

  _syncMetadataDb() {
    const dbPath = path.join(this.antigravityDir, "conversation_summaries.db");
    if (!fs.existsSync(dbPath)) return false;
    let sig = "";
    try {
      const st = fs.statSync(dbPath);
      sig = `${st.mtimeMs}:${st.size}`;
      const walPath = `${dbPath}-wal`;
      if (fs.existsSync(walPath)) {
        const wst = fs.statSync(walPath);
        sig += `|${wst.mtimeMs}:${wst.size}`;
      }
    } catch {
      return false;
    }
    if (sig === this.metaCache.sig) return false;

    const summaries = new Map();
    const parents = new Map();
    let db = null;
    try {
      try {
        db = new DatabaseSync(dbPath, { readOnly: true });
      } catch {
        db = new DatabaseSync(`file:${dbPath}?mode=ro&immutable=1`, { readOnly: true });
      }
      const rows = db
        .prepare(
          `SELECT conversation_id, title, workspace_uris, parent_conversation_id,
                  nesting_depth, agent_name, step_count, last_modified_time
           FROM conversation_summaries`
        )
        .all();
      for (const r of rows) {
        summaries.set(r.conversation_id, {
          title: r.title || "",
          workspaceUris: r.workspace_uris || "",
          parent: r.parent_conversation_id || "",
          depth: Number(r.nesting_depth || 0),
          agentName: r.agent_name || "",
          stepCount: Number(r.step_count || 0),
          lastModified: r.last_modified_time || "",
        });
      }
      try {
        const pRows = db.prepare(`SELECT conversation_id, parent_id FROM conversation_parents`).all();
        for (const p of pRows) {
          if (p.parent_id) parents.set(p.conversation_id, p.parent_id);
        }
      } catch {}
    } catch {
      return false;
    } finally {
      try {
        db?.close();
      } catch {}
    }

    this.metaCache = { sig, summaries, parents };
    return true;
  }

  _syncTimingLog() {
    if (!fs.existsSync(this.timingPath)) return false;
    let st;
    try {
      st = fs.statSync(this.timingPath);
    } catch {
      return false;
    }
    if (st.size === this.timingCache.size && st.mtimeMs === this.timingCache.mtimeMs) {
      return false;
    }
    if (st.size < this.timingCache.byteOffset) {
      this.timingCache = {
        byteOffset: 0,
        size: 0,
        mtimeMs: 0,
        byKey: new Map(),
        byCidTs: new Map(),
        stopErrors: [],
      };
    }

    const toRead = st.size - this.timingCache.byteOffset;
    if (toRead <= 0) {
      this.timingCache.mtimeMs = st.mtimeMs;
      return false;
    }

    const buf = Buffer.alloc(toRead);
    const fd = fs.openSync(this.timingPath, "r");
    try {
      fs.readSync(fd, buf, 0, toRead, this.timingCache.byteOffset);
    } finally {
      fs.closeSync(fd);
    }

    const lastNl = buf.lastIndexOf(0x0a);
    if (lastNl < 0) return false;

    const text = buf.subarray(0, lastNl).toString("utf8");
    const lines = text.split("\n");
    let changed = false;

    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let rec;
      try {
        rec = JSON.parse(trimmed);
      } catch {
        continue;
      }
      if (rec.event === "invocation") {
        changed = true;
        if (rec.cid && rec.stepIndex !== null && rec.stepIndex !== undefined) {
          this.timingCache.byKey.set(`${rec.cid}:${rec.stepIndex}`, {
            durationMs: rec.durationMs,
            tps: rec.tps,
            ts: rec.ts,
          });
        }
        if (rec.cid) {
          let arr = this.timingCache.byCidTs.get(rec.cid);
          if (!arr) {
            arr = [];
            this.timingCache.byCidTs.set(rec.cid, arr);
          }
          arr.push({ ts: rec.ts, durationMs: rec.durationMs, tps: rec.tps, stepIndex: rec.stepIndex });
        }
      } else if (rec.event === "stop_error") {
        changed = true;
        this.timingCache.stopErrors.push(rec);
        if (this.timingCache.stopErrors.length > 500) {
          this.timingCache.stopErrors.shift();
        }
      }
    }

    this.timingCache.byteOffset += lastNl + 1;
    this.timingCache.size = st.size;
    this.timingCache.mtimeMs = st.mtimeMs;
    return changed;
  }

  _collectBrainTranscripts() {
    const found = new Map(); // cid -> { transcriptPath, source }
    const scanRoot = (rootDir, source) => {
      const bdir = path.join(rootDir, "brain");
      if (!fs.existsSync(bdir)) return;
      let entries;
      try {
        entries = fs.readdirSync(bdir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const ent of entries) {
        if (!ent.isDirectory()) continue;
        const cid = ent.name;
        if (cid === "tempmediaStorage" || cid.startsWith(".")) continue;
        if (found.has(cid)) continue;
        const tf = path.join(bdir, cid, ".system_generated", "logs", "transcript.jsonl");
        if (fs.existsSync(tf)) {
          found.set(cid, { transcriptPath: tf, source });
        }
      }
    };

    scanRoot(this.antigravityDir, "app");
    if (this.settings.includeIdeLogs) {
      scanRoot(this.ideDir, "ide");
    }
    return found;
  }

  _syncOneTranscript(cid, transcriptPath, source) {
    let st;
    try {
      st = fs.statSync(transcriptPath);
    } catch {
      return false;
    }

    let entry = this.convCache.get(cid);
    if (entry && entry.size === st.size && entry.mtimeMs === st.mtimeMs && entry.path === transcriptPath) {
      return false;
    }

    if (!entry || entry.path !== transcriptPath || st.size < entry.byteOffset) {
      entry = {
        path: transcriptPath,
        source,
        mtimeMs: 0,
        size: 0,
        byteOffset: 0,
        lastModel: "gemini-4-neon-xhigh",
        steps: [],
        quotaHints: [],
      };
      this.convCache.set(cid, entry);
    }

    const delta = st.size - entry.byteOffset;
    if (delta <= 0) {
      entry.mtimeMs = st.mtimeMs;
      return false;
    }

    const buf = Buffer.alloc(delta);
    const fd = fs.openSync(transcriptPath, "r");
    try {
      fs.readSync(fd, buf, 0, delta, entry.byteOffset);
    } finally {
      fs.closeSync(fd);
    }

    // Only parse complete newline-terminated lines so concurrent writes never drop partial JSON
    const lastNl = buf.lastIndexOf(0x0a);
    let consumedBytes = 0;
    let text = "";
    if (lastNl >= 0) {
      consumedBytes = lastNl + 1;
      text = buf.subarray(0, lastNl).toString("utf8");
    } else {
      // Single-line file without trailing newline: try parsing if valid JSON
      const maybe = buf.toString("utf8").trim();
      if (maybe.endsWith("}")) {
        consumedBytes = delta;
        text = maybe;
      } else {
        return false;
      }
    }

    let added = false;
    const lines = text.split("\n");
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      let obj;
      try {
        obj = JSON.parse(trimmed);
      } catch {
        continue;
      }

      const tsMs = obj.created_at ? Date.parse(obj.created_at) : st.mtimeMs;
      if (obj.type === "SYSTEM_MESSAGE" && typeof obj.content === "string") {
        const q = parseQuotaNotice(obj.content, tsMs);
        if (q) {
          entry.quotaHints.push(q);
          if (entry.quotaHints.length > 60) entry.quotaHints.shift();
          added = true;
        }
        continue;
      }

      if (
        obj.input_tokens === undefined &&
        obj.output_tokens === undefined &&
        obj.cache_read_tokens === undefined
      ) {
        continue;
      }

      const type = obj.type || "PLANNER_RESPONSE";
      const isCheckpoint = type === "CHECKPOINT" || !obj.model;
      const model = isCheckpoint ? entry.lastModel : obj.model;
      if (!isCheckpoint && obj.model) {
        entry.lastModel = obj.model;
      }

      const inp = Number(obj.input_tokens || 0);
      const cr = Number(obj.cache_read_tokens || 0);
      const out = Number(obj.output_tokens || 0);
      const ctx = inp + cr;
      const status = obj.status || "DONE";

      // Detect short-interval unexpected cache drop relative to immediately preceding step
      const prev = entry.steps.length > 0 ? entry.steps[entry.steps.length - 1] : null;
      let cacheAnomaly = false;
      let prevCtx = 0;
      if (
        prev &&
        !isCheckpoint &&
        prev.type !== "CHECKPOINT" &&
        normalizeModelKey(prev.model) === normalizeModelKey(model) &&
        tsMs >= prev.tsMs &&
        tsMs - prev.tsMs <= CACHE_ANOMALY_WINDOW_MS
      ) {
        prevCtx = prev.inputTokens + prev.cacheReadTokens;
        if (prevCtx >= CACHE_ANOMALY_MIN_PREV_CTX && cr < prevCtx * 0.5 && inp >= prevCtx * 0.4) {
          cacheAnomaly = true;
        }
      }

      entry.steps.push({
        cid,
        stepIndex: Number(obj.step_index ?? entry.steps.length),
        tsMs,
        dayKey: toLocalDayKey(tsMs),
        type,
        status,
        model,
        inputTokens: inp,
        cacheReadTokens: cr,
        outputTokens: out,
        contextTokens: ctx,
        cacheAnomaly,
        prevContextTokens: cacheAnomaly ? prevCtx : 0,
        error: typeof obj.error === "string" ? obj.error.slice(0, 300) : obj.error ? String(obj.error).slice(0, 300) : null,
      });
      added = true;
    }

    entry.byteOffset += consumedBytes;
    entry.size = st.size;
    entry.mtimeMs = st.mtimeMs;
    return added;
  }

  /**
   * Incrementally sync transcripts, SQLite metadata, and telemetry timing log.
   * Typically takes < 3ms on warm calls.
   */
  sync(force = false) {
    const now = Date.now();
    if (!force && now - this._lastSyncMs < 400) {
      return false;
    }
    this._lastSyncMs = now;

    let changed = false;
    if (this._syncMetadataDb()) changed = true;
    if (this._syncTimingLog()) changed = true;

    const currentConvs = this._collectBrainTranscripts();
    for (const [cid, info] of currentConvs.entries()) {
      if (this._syncOneTranscript(cid, info.transcriptPath, info.source)) {
        changed = true;
      }
    }

    // Remove conversations whose files were deleted
    for (const cid of [...this.convCache.keys()]) {
      if (!currentConvs.has(cid)) {
        this.convCache.delete(cid);
        changed = true;
      }
    }

    if (changed) {
      this.revision++;
      this._schedulePersistIndex();
    }
    if (this.enableLiveSync) {
      this.liveSync.maybeBackgroundSync({
        hasNewSteps: changed,
        allowRemote: this.settings.autoLiveSync !== false,
      });
    }
    return changed;
  }

  getRootConversationId(cid) {
    const seen = new Set();
    let cur = cid;
    while (!seen.has(cur)) {
      seen.add(cur);
      const p =
        this.metaCache.parents.get(cur) ||
        this.metaCache.summaries.get(cur)?.parent ||
        "";
      if (!p) return cur;
      cur = p;
    }
    return cur;
  }

  getConversationMeta(cid) {
    const s = this.metaCache.summaries.get(cid);
    const parent = this.metaCache.parents.get(cid) || s?.parent || "";
    return {
      cid,
      title: s?.title || "",
      agentName: s?.agentName || "",
      parent,
      rootId: this.getRootConversationId(cid),
      depth: s?.depth ?? (parent ? 1 : 0),
      workspaceUris: s?.workspaceUris || "",
    };
  }

  getInflightConversations() {
    const active = [];
    const now = Date.now();
    try {
      if (!fs.existsSync(this.inflightDir)) return active;
      for (const f of fs.readdirSync(this.inflightDir)) {
        if (!f.endsWith(".json")) continue;
        const fp = path.join(this.inflightDir, f);
        try {
          const obj = JSON.parse(fs.readFileSync(fp, "utf8"));
          if (obj.ts && now - obj.ts < 10 * 60 * 1000) {
            active.push({
              cid: obj.cid,
              model: obj.model,
              startedAt: obj.ts,
              elapsedMs: now - obj.ts,
            });
          }
        } catch {}
      }
    } catch {}
    return active;
  }

  _lookupTiming(step) {
    const exact = this.timingCache.byKey.get(`${step.cid}:${step.stepIndex}`);
    if (exact) return exact;
    const arr = this.timingCache.byCidTs.get(step.cid);
    if (!arr || arr.length === 0) return null;
    // Match closest timing record within ±15s
    for (let i = arr.length - 1; i >= 0; i--) {
      const rec = arr[i];
      if (Math.abs(rec.ts - step.tsMs) <= 15000) {
        return rec;
      }
    }
    return null;
  }

  _getRangeStartMs(range, nowMs) {
    switch (range) {
      case "today":
        return startOfLocalDay(nowMs);
      case "7d":
        return nowMs - SEVEN_DAYS_MS;
      case "30d":
        return nowMs - 30 * 24 * 60 * 60 * 1000;
      case "cycle":
        return startOfBillingCycle(nowMs, this.settings.subscription?.billingDay || 1);
      case "all":
      default:
        return 0;
    }
  }

  _getAllEnrichedSteps() {
    const all = [];
    const allQuotaHints = [];
    const liveCatalog = this.getLiveCatalog();
    for (const entry of this.convCache.values()) {
      for (const s of entry.steps) {
        const timing = this._lookupTiming(s);
        const costInfo = computeStepCost(s, this.settings, liveCatalog);
        all.push({
          ...s,
          modelKey: costInfo.modelKey,
          pool: costInfo.pool,
          costUsd: costInfo.totalCost,
          inputCostUsd: costInfo.inputCost,
          cacheCostUsd: costInfo.cacheCost,
          outputCostUsd: costInfo.outputCost,
          cacheSavedUsd: costInfo.cacheSaved,
          durationMs: timing?.durationMs ?? null,
          tps: timing?.tps ?? null,
        });
      }
      for (const q of entry.quotaHints || []) {
        allQuotaHints.push(q);
      }
    }
    all.sort((a, b) => a.tsMs - b.tsMs || a.stepIndex - b.stepIndex);
    allQuotaHints.sort((a, b) => b.tsMs - a.tsMs);
    return { all, allQuotaHints };
  }

  /**
   * Automatically infer independent 5h and 7d capacities & active window bounds
   * separately for the Gemini pool and the Claude & GPT pool, combining:
   *   1) User-saved official View Usage calibration anchors (highest priority)
   *   2) Historical official [quota] log notices
   *   3) Observed pool usage bounds
   */
  _inferPoolQuotas(allSteps, rawQuotaHints, nowMs) {
    const hints = [];
    for (const q of rawQuotaHints || []) {
      const rMs = Number.isFinite(q.resetsAtMs) ? q.resetsAtMs : Date.parse(q.resetsAt || "");
      if (!Number.isFinite(rMs)) continue;
      const mk = q.modelKey || normalizeModelKey(q.model);
      const pool = q.pool || (mk.startsWith("claude") || mk.startsWith("gpt") ? "claude" : "gemini");
      const kind = q.kind || (rMs - q.tsMs <= 5.5 * 3600000 ? "5h" : "7d");
      hints.push({ ...q, modelKey: mk, pool, kind, resetsAtMs: rMs });
    }

    const byPoolSteps = {
      gemini: allSteps.filter((s) => s.pool !== "claude"),
      claude: allSteps.filter((s) => s.pool === "claude"),
    };

    const sumPoolBetween = (pool, startMs, endMs) => {
      let cost = 0;
      let tokens = 0;
      let requests = 0;
      let firstTs = null;
      for (const s of byPoolSteps[pool]) {
        if (s.tsMs < startMs) continue;
        if (s.tsMs > endMs) break;
        cost += s.costUsd;
        tokens += s.inputTokens + s.cacheReadTokens + s.outputTokens;
        requests++;
        if (firstTs === null) firstTs = s.tsMs;
      }
      return { cost, tokens, requests, firstTs };
    };

    const peakRollingCost = (pool, winMs) => {
      const list = byPoolSteps[pool];
      let left = 0;
      let cur = 0;
      let peak = 0;
      for (let right = 0; right < list.length; right++) {
        cur += list[right].costUsd;
        while (left < right && list[right].tsMs - list[left].tsMs > winMs) {
          cur -= list[left].costUsd;
          left++;
        }
        if (cur > peak) peak = cur;
      }
      return peak;
    };

    const liveCatalog = this.getLiveCatalog();
    const liveUsage = liveCatalog?.liveUsage || null;
    const liveDetectedResets = Array.isArray(liveCatalog?.liveDetectedResets) ? liveCatalog.liveDetectedResets : [];
    const liveCapHistory = Array.isArray(liveCatalog?.liveCapHistory) ? liveCatalog.liveCapHistory : [];
    const savedAnchors = this.settings.quotaAnchors || {};
    const savedBonusResets = Array.isArray(this.settings.bonusResets) ? this.settings.bonusResets : [];

    // Helper: advance winStart only for true intra-window bonus resets, NOT polling lag on live_usage_jump
    const clampWinStartByReset = (rawWinStart, resetEv, endTs) => {
      if (!resetEv || resetEv.atMs <= rawWinStart || resetEv.atMs > endTs) return rawWinStart;
      if (resetEv.kind === "live_usage_jump" && resetEv.atMs - rawWinStart <= 20 * 60000) {
        return rawWinStart;
      }
      return resetEv.atMs;
    };

    const inferForPool = (pool, peerContext = {}) => {
      const poolSteps = byPoolSteps[pool];
      const poolHints = hints.filter((h) => h.pool === pool);
      const hints5h = poolHints.filter((h) => h.kind === "5h");
      const hints7d = poolHints.filter((h) => h.kind === "7d");

      const manual5hAnchor = savedAnchors[`${pool}5h`] || null;
      const manual7dAnchor = savedAnchors[`${pool}7d`] || null;

      // Live official CLI quota buckets (`agy usage --json`)
      const liveGroup = liveUsage?.groups?.[pool] || null;
      const live5h = liveGroup?.win5h || null;
      const live7d = liveGroup?.win7d || null;
      const liveFetchedAt = liveUsage?.fetchedAtMs || 0;

      // 1. Collect 5h capacity samples per distinct window (deepest usage point per window, chronologically ordered)
      const best5hByWin = new Map();
      for (const h of hints5h) {
        const usedPct = 100 - h.remainingPct;
        if (usedPct < 15) continue;
        const winKey = Math.round(h.resetsAtMs / 120000);
        const prev = best5hByWin.get(winKey);
        if (!prev || usedPct > prev.usedPct || (usedPct === prev.usedPct && h.tsMs > prev.tsMs)) {
          best5hByWin.set(winKey, { h, usedPct });
        }
      }
      const samples5h = [];
      for (const { h, usedPct } of best5hByWin.values()) {
        const agg = sumPoolBetween(pool, h.resetsAtMs - FIVE_HOURS_MS, h.tsMs);
        if (agg.cost >= 0.5) {
          samples5h.push({ tsMs: h.tsMs, cap: agg.cost / (usedPct / 100) });
        }
      }
      const regime5h = recentRegimeStats(samples5h);
      const med5h = regime5h.cap;

      // 1b. Automatically detect official extra/bonus resets + merge user-recorded manual resets
      const detectedResets = [];
      const pushReset = (ev) => {
        // Deduplicate events within 35 minutes on the same pool
        const existing = detectedResets.find((r) => Math.abs(r.atMs - ev.atMs) <= 35 * 60000);
        if (existing) {
          if (ev.scope === "both") existing.scope = "both";
          if (ev.wiped7dUsd > (existing.wiped7dUsd || 0)) existing.wiped7dUsd = ev.wiped7dUsd;
          if (ev.wiped5hUsd > (existing.wiped5hUsd || 0)) existing.wiped5hUsd = ev.wiped5hUsd;
          if (ev.source === "manual") {
            existing.id = ev.id;
            existing.manual = true;
          }
          return;
        }
        detectedResets.push(ev);
      };

      // Merge user-recorded manual extra resets first
      for (const br of savedBonusResets) {
        if (!br || br.pool !== pool || !Number.isFinite(br.atMs)) continue;
        const wiped5h = sumPoolBetween(pool, br.atMs - FIVE_HOURS_MS, br.atMs - 1).cost;
        const wiped7d = sumPoolBetween(pool, br.atMs - SEVEN_DAYS_MS, br.atMs - 1).cost;
        pushReset({
          id: br.id || `manual-${br.atMs}`,
          pool,
          scope: br.scope || "both",
          atMs: br.atMs,
          source: "manual",
          manual: true,
          kind: "manual",
          reason: br.note || "手动记录官方额外重置",
          wiped5hUsd: Number(wiped5h.toFixed(2)),
          wiped7dUsd: Number(wiped7d.toFixed(2)),
        });
      }

      const ref5hCap = med5h || (pool === "claude" ? DEFAULT_SETTINGS.budgets.claude5hUsd : DEFAULT_SETTINGS.budgets.gemini5hUsd);

      // Detector A: Mid-session 5h window restart (active continuous usage right before winStart,
      // not aligned to any prior 5h reset grid, with significant spend wiped right before winStart)
      const distinct5hWindows = [];
      for (const h of [...hints5h].sort((a, b) => a.resetsAtMs - b.resetsAtMs || a.tsMs - b.tsMs)) {
        const prevWin = distinct5hWindows[distinct5hWindows.length - 1];
        if (!prevWin || Math.abs(h.resetsAtMs - prevWin.resetsAtMs) > 2 * 60000) {
          distinct5hWindows.push({ resetsAtMs: h.resetsAtMs, winStart: h.resetsAtMs - FIVE_HOURS_MS, firstHint: h, hints: [h] });
        } else {
          prevWin.hints.push(h);
        }
      }
      for (let wi = 0; wi < distinct5hWindows.length; wi++) {
        const w = distinct5hWindows[wi];
        const alignedToPriorReset = distinct5hWindows
          .slice(0, wi)
          .some((pw) => {
            const diff = w.winStart - pw.resetsAtMs;
            if (diff < -10 * 60000) return false;
            const mod = diff % FIVE_HOURS_MS;
            return mod <= 10 * 60000 || FIVE_HOURS_MS - mod <= 10 * 60000;
          });
        if (alignedToPriorReset) continue;

        // Walk backward from winStart to find contiguous usage block leading right into winStart
        let prevStepIdx = -1;
        for (let i = poolSteps.length - 1; i >= 0; i--) {
          if (poolSteps[i].tsMs < w.winStart) {
            prevStepIdx = i;
            break;
          }
        }
        if (prevStepIdx < 0) continue;
        const lastBeforeGapMs = w.winStart - poolSteps[prevStepIdx].tsMs;
        if (lastBeforeGapMs > 30 * 60000) continue; // Not actively running right before winStart

        let blockStartIdx = prevStepIdx;
        while (blockStartIdx > 0) {
          const gap = poolSteps[blockStartIdx].tsMs - poolSteps[blockStartIdx - 1].tsMs;
          if (gap > 4.5 * 3600000) break;
          if (w.winStart - poolSteps[blockStartIdx - 1].tsMs > FIVE_HOURS_MS) break;
          blockStartIdx--;
        }
        const blockStartMs = poolSteps[blockStartIdx].tsMs;
        if (w.winStart - blockStartMs < 15 * 60000) continue;

        const preWinSpend = sumPoolBetween(pool, Math.max(blockStartMs, w.winStart - FIVE_HOURS_MS), w.winStart - 1).cost;
        const totalBlockSpend = sumPoolBetween(pool, blockStartMs, w.firstHint.tsMs).cost;
        if (preWinSpend >= Math.max(1.5, ref5hCap * 0.2) && totalBlockSpend >= ref5hCap * 1.05) {
          const wiped7d = sumPoolBetween(pool, w.winStart - SEVEN_DAYS_MS, w.winStart - 1).cost;
          // Check if weekly limit also aligned to this reset timestamp (within ±90m due to hour-truncated View Usage UI)
          const manual7dStart =
            manual7dAnchor && Number.isFinite(manual7dAnchor.resetsAtMs)
              ? manual7dAnchor.resetsAtMs - SEVEN_DAYS_MS
              : null;
          const weeklyAligned =
            (manual7dStart !== null && Math.abs(manual7dStart - w.winStart) <= 90 * 60000) ||
            (wiped7d >= ref5hCap * 2 && sumPoolBetween(pool, w.winStart, nowMs).cost >= ref5hCap * 1.5);
          pushReset({
            id: `auto-restart-${pool}-${w.winStart}`,
            pool,
            scope: weeklyAligned ? "both" : "5h",
            atMs: w.winStart,
            source: "auto",
            manual: false,
            kind: "window_restart",
            reason: `连续使用中途 5h 窗口重启（前段已耗 $${preWinSpend.toFixed(2)} 被清空）`,
            wiped5hUsd: Number(preWinSpend.toFixed(2)),
            wiped7dUsd: weeklyAligned ? Number(wiped7d.toFixed(2)) : 0,
          });
        }
      }

      // Detector B: Same-window [quota] remaining percentage jumps upward by >=10% before resetsAt
      const sortedHints = [...poolHints].sort((a, b) => a.tsMs - b.tsMs);
      for (let i = 1; i < sortedHints.length; i++) {
        const prev = sortedHints[i - 1];
        const curr = sortedHints[i];
        if (
          curr.kind === prev.kind &&
          curr.tsMs < prev.resetsAtMs - 5 * 60000 &&
          curr.remainingPct >= prev.remainingPct + 10
        ) {
          const wiped5h = sumPoolBetween(pool, curr.tsMs - FIVE_HOURS_MS, curr.tsMs - 1).cost;
          const wiped7d = sumPoolBetween(pool, curr.tsMs - SEVEN_DAYS_MS, curr.tsMs - 1).cost;
          pushReset({
            id: `auto-jump-${pool}-${curr.tsMs}`,
            pool,
            scope: curr.kind === "7d" ? "both" : "5h",
            atMs: curr.tsMs,
            source: "auto",
            manual: false,
            kind: "quota_jump",
            reason: `重置前配额剩余比例从 ${prev.remainingPct}% 跳升至 ${curr.remainingPct}%`,
            wiped5hUsd: Number(wiped5h.toFixed(2)),
            wiped7dUsd: curr.kind === "7d" ? Number(wiped7d.toFixed(2)) : 0,
          });
        }
      }

      // Detector C: Quota-exhausted error followed by successful recovery well before resetsAt
      const quotaErrRegex = /quota|rate.?limit|exhausted|too many requests|429/i;
      for (let i = 0; i < poolSteps.length; i++) {
        const st = poolSteps[i];
        if (st.status === "DONE" || !st.error || !quotaErrRegex.test(st.error)) continue;
        // Find matching active [quota] hint around this error
        const activeHint = hints5h.find((h) => h.tsMs <= st.tsMs && st.tsMs < h.resetsAtMs - 15 * 60000);
        if (!activeHint) continue;
        const recovery = poolSteps.slice(i + 1).find((ns) => ns.status === "DONE" && ns.tsMs < activeHint.resetsAtMs - 10 * 60000);
        if (recovery) {
          const wiped5h = sumPoolBetween(pool, recovery.tsMs - FIVE_HOURS_MS, recovery.tsMs - 1).cost;
          pushReset({
            id: `auto-recovery-${pool}-${recovery.tsMs}`,
            pool,
            scope: "5h",
            atMs: recovery.tsMs,
            source: "auto",
            manual: false,
            kind: "early_recovery",
            reason: "触顶限流报错后在原重置时间前提前恢复可用",
            wiped5hUsd: Number(wiped5h.toFixed(2)),
            wiped7dUsd: 0,
          });
        }
      }

      // Merge live CLI auto-detected bonus resets (snap polling-lag timestamp to exact live window start when aligned)
      for (const lr of liveDetectedResets) {
        if (!lr || lr.pool !== pool || !Number.isFinite(lr.atMs)) continue;
        let resolvedAtMs = lr.atMs;
        if (lr.kind === "live_usage_jump") {
          const liveWinStart7d = live7d?.resetAtMs ? live7d.resetAtMs - SEVEN_DAYS_MS : null;
          const liveWinStart5h = live5h?.resetAtMs ? live5h.resetAtMs - FIVE_HOURS_MS : null;
          if (liveWinStart7d && resolvedAtMs > liveWinStart7d && resolvedAtMs - liveWinStart7d <= 20 * 60000) {
            resolvedAtMs = liveWinStart7d;
          } else if (liveWinStart5h && resolvedAtMs > liveWinStart5h && resolvedAtMs - liveWinStart5h <= 20 * 60000) {
            resolvedAtMs = liveWinStart5h;
          }
        }
        const wiped5h = sumPoolBetween(pool, resolvedAtMs - FIVE_HOURS_MS, resolvedAtMs - 1).cost;
        const wiped7d = sumPoolBetween(pool, resolvedAtMs - SEVEN_DAYS_MS, resolvedAtMs - 1).cost;
        pushReset({
          ...lr,
          atMs: resolvedAtMs,
          wiped5hUsd: Number(wiped5h.toFixed(2)),
          wiped7dUsd: lr.scope === "both" ? Number(wiped7d.toFixed(2)) : 0,
        });
      }

      detectedResets.sort((a, b) => a.atMs - b.atMs);
      const latestReset5h = [...detectedResets].reverse().find((r) => r.scope === "5h" || r.scope === "both") || null;
      const latestReset7d = [...detectedResets].reverse().find((r) => r.scope === "7d" || r.scope === "both") || null;

      // Persisted live CLI capacity regime (computed first so we can guard against off-device downward drops)
      const cleanLiveHistory = (kind) => {
        const minStrongFrac = kind === "5h" ? 0.12 : 0.05;
        const TWO_WEEKS_MS = 14 * 24 * 60 * 60 * 1000;
        const raw = liveCapHistory.filter(
          (e) => e && e.pool === pool && e.kind === kind && Number.isFinite(e.capUsd) && e.capUsd > 0
        );
        return raw.filter((e) => {
          if (e.usedFrac >= 0.5 && e.windowOpenedLocally !== false) return true;
          const contradicted = raw.some(
            (o) =>
              o !== e &&
              Math.abs((o.observedAtMs || 0) - (e.observedAtMs || 0)) <= TWO_WEEKS_MS &&
              o.usedFrac >= minStrongFrac &&
              o.capUsd >= e.capUsd * 1.45 &&
              (o.costUsd || 0) > (e.costUsd || 0) * 1.5
          );
          return !contradicted;
        });
      };
      const cleanHist5h = cleanLiveHistory("5h");
      const cleanHist7d = cleanLiveHistory("7d");
      const persistedLive5hStats = recentRegimeStats(
        cleanHist5h.map((e) => ({ tsMs: e.observedAtMs, cap: e.capUsd }))
      );
      const persistedLive7dStats = recentRegimeStats(
        cleanHist7d.map((e) => ({ tsMs: e.observedAtMs, cap: e.capUsd }))
      );
      const persistedLive5h = persistedLive5hStats.cap;
      const persistedLive7d = persistedLive7dStats.cap;

      // Live CLI floating-point capacity inference (exact second-level reset_time + float remaining_fraction).
      // Asymmetric lower-bound rule:
      //   - External/off-device/cloud spend E >= 0 can ONLY push local_cost/usedFrac DOWN, never UP.
      //   - Therefore UPWARD jumps (e.g. 5x -> 20x) reflect immediately, while sharp DOWNWARD drops (<0.7x)
      //     require a cleanly locally-opened window (first local step <= 3m after winStart) AND >=50% local usage
      //     on a genuinely newer window (preventing multi-device / cloud usage from collapsing the tier cap!).
      let liveInferred5h = null;
      let live5hUsedPct = 0;
      let live5hHighConfDowngrade = false;
      if (live5h && Number.isFinite(live5h.remainingFraction) && live5h.resetAtMs && liveFetchedAt > 0) {
        const usedFrac = 1 - live5h.remainingFraction;
        live5hUsedPct = usedFrac * 100;
        const minCost5h = pool === "claude" ? 0.5 : 2.0;
        if (usedFrac >= 0.04) {
          const rawWinStart = live5h.resetAtMs - FIVE_HOURS_MS;
          const winStart = clampWinStartByReset(rawWinStart, latestReset5h, liveFetchedAt);
          const agg = sumPoolBetween(pool, winStart, liveFetchedAt);
          const windowOpenedLocally =
            winStart === rawWinStart && agg.firstTs !== null && agg.firstTs - rawWinStart <= 3 * 60000;
          if (agg.cost >= minCost5h) {
            const candidate = agg.cost / usedFrac;
            if (Number.isFinite(candidate) && candidate >= 1 && candidate <= 100000) {
              const refCap5h = persistedLive5h || med5h || null;
              const isSharpDrop = Boolean(refCap5h && candidate < refCap5h * 0.7);
              const sameWinAsHigher = cleanHist5h.some(
                (e) => Math.round(e.resetAtMs / 60000) === Math.round(live5h.resetAtMs / 60000) && e.capUsd > candidate * 1.3
              );
              const allowCandidate = !isSharpDrop || (windowOpenedLocally && usedFrac >= 0.5 && !sameWinAsHigher);
              if (allowCandidate) {
                liveInferred5h = candidate;
                if (isSharpDrop) live5hHighConfDowngrade = true;
                if (this.enableLiveSync) {
                  this.liveSync.recordLiveCapObservation({
                    pool,
                    kind: "5h",
                    resetAtMs: live5h.resetAtMs,
                    observedAtMs: liveFetchedAt,
                    usedFrac,
                    costUsd: agg.cost,
                    capUsd: candidate,
                    windowOpenedLocally,
                  });
                }
              }
            }
          }
        }
      }

      let liveInferred7d = null;
      let live7dUsedPct = 0;
      let live7dHighConfDowngrade = false;
      if (live7d && Number.isFinite(live7d.remainingFraction) && live7d.resetAtMs && liveFetchedAt > 0) {
        const usedFrac = 1 - live7d.remainingFraction;
        live7dUsedPct = usedFrac * 100;
        const minCost7d = pool === "claude" ? 1.0 : 5.0;
        if (usedFrac >= 0.025) {
          const rawWinStart = live7d.resetAtMs - SEVEN_DAYS_MS;
          const winStart = clampWinStartByReset(rawWinStart, latestReset7d, liveFetchedAt);
          const agg = sumPoolBetween(pool, winStart, liveFetchedAt);
          const windowOpenedLocally =
            winStart === rawWinStart && agg.firstTs !== null && agg.firstTs - rawWinStart <= 10 * 60000;
          if (agg.cost >= minCost7d) {
            const candidate = agg.cost / usedFrac;
            if (Number.isFinite(candidate) && candidate >= 2 && candidate <= 500000) {
              const refCap7d =
                persistedLive7d ||
                (persistedLive5h ? persistedLive5h * (pool === "claude" ? 2.2 : 4.0) : null) ||
                (med5h ? med5h * (pool === "claude" ? 2.2 : 4.0) : null);
              const isSharpDrop = Boolean(refCap7d && candidate < refCap7d * 0.7);
              const sameWinAsHigher = cleanHist7d.some(
                (e) => Math.round(e.resetAtMs / 60000) === Math.round(live7d.resetAtMs / 60000) && e.capUsd > candidate * 1.3
              );
              const allowCandidate = !isSharpDrop || (windowOpenedLocally && usedFrac >= 0.5 && !sameWinAsHigher);
              if (allowCandidate) {
                liveInferred7d = candidate;
                if (isSharpDrop) live7dHighConfDowngrade = true;
                if (this.enableLiveSync) {
                  this.liveSync.recordLiveCapObservation({
                    pool,
                    kind: "7d",
                    resetAtMs: live7d.resetAtMs,
                    observedAtMs: liveFetchedAt,
                    usedFrac,
                    costUsd: agg.cost,
                    capUsd: candidate,
                    windowOpenedLocally,
                  });
                }
              }
            }
          }
        }
      }

      // Snap manual 7d anchor's approximate (hour-truncated) start to exact detected reset timestamp if within ±90m
      let effectiveManual7dStart =
        manual7dAnchor && Number.isFinite(manual7dAnchor.resetsAtMs)
          ? manual7dAnchor.resetsAtMs - SEVEN_DAYS_MS
          : null;
      let effectiveManual7dReset =
        manual7dAnchor && Number.isFinite(manual7dAnchor.resetsAtMs) ? manual7dAnchor.resetsAtMs : null;
      if (effectiveManual7dStart !== null && latestReset7d && Math.abs(effectiveManual7dStart - latestReset7d.atMs) <= 90 * 60000) {
        effectiveManual7dStart = latestReset7d.atMs;
        effectiveManual7dReset = latestReset7d.atMs + SEVEN_DAYS_MS;
      }

      const isManual5hStale = Boolean(
        manual5hAnchor &&
        Number.isFinite(manual5hAnchor.resetsAtMs) &&
        nowMs > manual5hAnchor.resetsAtMs + 14 * 86400000
      );
      const isManual7dStale = Boolean(
        manual7dAnchor &&
        Number.isFinite(manual7dAnchor.resetsAtMs) &&
        nowMs > manual7dAnchor.resetsAtMs + 14 * 86400000
      );

      let manualInferred5h = null;
      let manual5hUsedPct = 0;
      if (manual5hAnchor && Number.isFinite(manual5hAnchor.resetsAtMs) && Number.isFinite(manual5hAnchor.remainingPct)) {
        manual5hUsedPct = 100 - manual5hAnchor.remainingPct;
        if (manual5hUsedPct >= 5) {
          const obsMs = manual5hAnchor.observedAtMs || nowMs;
          const winStart = clampWinStartByReset(manual5hAnchor.resetsAtMs - FIVE_HOURS_MS, latestReset5h, obsMs);
          const agg = sumPoolBetween(pool, winStart, obsMs);
          if (agg.cost >= 0.3) {
            const candidate = agg.cost / (manual5hUsedPct / 100);
            if (!med5h || candidate <= med5h * 2.2) {
              manualInferred5h = candidate;
            }
          }
        }
      }

      // 2. Collect 7d capacity samples per distinct weekly window (chronologically ordered)
      const best7dByWin = new Map();
      for (const h of hints7d) {
        const usedPct = 100 - h.remainingPct;
        if (usedPct < 10) continue;
        const winKey = Math.round(h.resetsAtMs / 3600000);
        const prev = best7dByWin.get(winKey);
        if (!prev || usedPct > prev.usedPct || (usedPct === prev.usedPct && h.tsMs > prev.tsMs)) {
          best7dByWin.set(winKey, { h, usedPct });
        }
      }
      const samples7d = [];
      for (const { h, usedPct } of best7dByWin.values()) {
        const winStart = clampWinStartByReset(h.resetsAtMs - SEVEN_DAYS_MS, latestReset7d, h.tsMs);
        const agg = sumPoolBetween(pool, winStart, h.tsMs);
        if (agg.cost >= 1) {
          samples7d.push({ tsMs: h.tsMs, cap: agg.cost / (usedPct / 100) });
        }
      }
      const regime7d = recentRegimeStats(samples7d);
      const med7d = regime7d.cap;

      let manualInferred7d = null;
      if (manual7dAnchor && Number.isFinite(effectiveManual7dStart) && Number.isFinite(manual7dAnchor.remainingPct)) {
        const usedPct = 100 - manual7dAnchor.remainingPct;
        if (usedPct >= 5) {
          const obsMs = manual7dAnchor.observedAtMs || nowMs;
          const winStart = clampWinStartByReset(effectiveManual7dStart, latestReset7d, obsMs);
          const agg = sumPoolBetween(pool, winStart, obsMs);
          if (agg.cost >= 1) {
            const candidate = agg.cost / (usedPct / 100);
            const expected7dMax = (med5h || (pool === "claude" ? 15 : 140)) * (pool === "claude" ? 5 : 8);
            if (candidate <= expected7dMax) {
              manualInferred7d = candidate;
            }
          }
        }
      }

      const peak5h = peakRollingCost(pool, FIVE_HOURS_MS);
      const peak7d = peakRollingCost(pool, SEVEN_DAYS_MS);
      const cfg5h = pool === "claude" ? this.settings.budgets.claude5hUsd : this.settings.budgets.gemini5hUsd;
      const cfg7d = pool === "claude" ? this.settings.budgets.claude7dUsd : this.settings.budgets.gemini7dUsd;
      const def5h = pool === "claude" ? DEFAULT_SETTINGS.budgets.claude5hUsd : DEFAULT_SETTINGS.budgets.gemini5hUsd;
      const def7d = pool === "claude" ? DEFAULT_SETTINGS.budgets.claude7dUsd : DEFAULT_SETTINGS.budgets.gemini7dUsd;
      const autoMode = this.settings.subscription?.autoQuota !== false;
      const defaultWeeklyRatio = pool === "claude" ? 2.2 : 4.0;
      const histWeeklyRatio =
        med7d && med5h && med5h > 0
          ? Math.max(1.8, Math.min(6.0, med7d / med5h))
          : defaultWeeklyRatio;

      // Detect whether live CLI measurements prove a tier regime shift (e.g. Ultra 5x -> Ultra 20x)
      const effLive5h = liveInferred5h || persistedLive5h;
      const effLive7d = liveInferred7d || persistedLive7d;
      const histRef5h = med5h || manualInferred5h || null;
      const histRef7d = med7d || manualInferred7d || null;
      const scale5h = effLive5h && histRef5h ? effLive5h / histRef5h : null;
      const scale7d = effLive7d && histRef7d ? effLive7d / histRef7d : null;
      const tierShiftRatio =
        scale7d && (scale7d >= 1.55 || (scale7d <= 0.65 && live7dHighConfDowngrade))
          ? scale7d
          : scale5h && (scale5h >= 1.55 || (scale5h <= 0.65 && live5hHighConfDowngrade))
            ? scale5h
            : null;
      const hasLiveTierShift = tierShiftRatio !== null;

      // Check if peer pool proved a tier shift while this pool has not yet produced a live post-shift sample
      const peerShift = peerContext.peerTierShiftRatio || null;
      const hasOwnPostShiftLive = Boolean(
        liveInferred5h ||
        liveInferred7d ||
        (persistedLive5hStats.latestTs > (peerContext.peerUpgradeAtMs || 0) && persistedLive5h) ||
        (persistedLive7dStats.latestTs > (peerContext.peerUpgradeAtMs || 0) && persistedLive7d)
      );
      const applyPeerTierScale = Boolean(
        autoMode &&
        peerShift &&
        !hasOwnPostShiftLive &&
        (live5h || live7d) &&
        (!live7d || live7d.remainingFraction >= 0.975) &&
        (!live5h || live5h.remainingFraction >= 0.96)
      );

      // Resolve 5h full pool USD
      const persisted5hContradictsLive7d = Boolean(
        liveInferred7d &&
        persistedLive5h &&
        (liveInferred7d / histWeeklyRatio / persistedLive5h >= 1.55 ||
          liveInferred7d / histWeeklyRatio / persistedLive5h <= 0.65)
      );
      let cap5hUsd = cfg5h;
      let cap5hSource = "manual";
      if (autoMode) {
        if (liveInferred5h && liveInferred5h >= 1) {
          cap5hUsd = roundNiceUsd(liveInferred5h);
          cap5hSource = "live_cli";
        } else if (persistedLive5h && persistedLive5h >= 1 && !persisted5hContradictsLive7d) {
          cap5hUsd = roundNiceUsd(persistedLive5h);
          cap5hSource = "live_cli";
        } else if (hasLiveTierShift && effLive7d && effLive7d >= 5) {
          cap5hUsd = roundNiceUsd(effLive7d / histWeeklyRatio);
          cap5hSource = "live_cli";
        } else if (manualInferred5h && !isManual5hStale && manualInferred5h >= 2 && (manual5hUsedPct >= 25 || !med5h)) {
          cap5hUsd = roundNiceUsd(manualInferred5h);
          cap5hSource = "calibrated";
        } else if (med5h && med5h >= 2) {
          cap5hUsd = roundNiceUsd(med5h);
          cap5hSource = "anchor";
        } else if (manualInferred5h && manualInferred5h >= 2) {
          cap5hUsd = roundNiceUsd(manualInferred5h);
          cap5hSource = isManual5hStale ? "estimated" : "calibrated";
        } else if (effLive7d && effLive7d >= 5) {
          cap5hUsd = roundNiceUsd(effLive7d / histWeeklyRatio);
          cap5hSource = "live_cli";
        } else if (peak5h > 0) {
          cap5hUsd = roundNiceUsd(Math.max(def5h, peak5h / 0.78));
          cap5hSource = "estimated";
        } else {
          cap5hUsd = def5h;
          cap5hSource = "default";
        }
        if (applyPeerTierScale) {
          const clampedScale = Math.max(0.25, Math.min(8, peerShift));
          cap5hUsd = roundNiceUsd(cap5hUsd * clampedScale);
          cap5hSource = "tier_scaled";
        }
      }

      // Resolve 7d full pool USD
      const persisted7dContradictsLive5h = Boolean(
        liveInferred5h &&
        persistedLive7d &&
        ((liveInferred5h * histWeeklyRatio) / persistedLive7d >= 1.55 ||
          (liveInferred5h * histWeeklyRatio) / persistedLive7d <= 0.65)
      );
      let cap7dUsd = cfg7d;
      let cap7dSource = "manual";
      if (autoMode) {
        if (liveInferred7d && liveInferred7d >= 5) {
          cap7dUsd = roundNiceUsd(liveInferred7d);
          cap7dSource = "live_cli";
        } else if (persistedLive7d && persistedLive7d >= 5 && !persisted7dContradictsLive5h) {
          cap7dUsd = roundNiceUsd(persistedLive7d);
          cap7dSource = "live_cli";
        } else if (hasLiveTierShift && effLive5h && effLive5h >= 2) {
          cap7dUsd = roundNiceUsd(effLive5h * histWeeklyRatio);
          cap7dSource = "live_cli";
        } else if (manualInferred7d && !isManual7dStale && manualInferred7d >= 5) {
          cap7dUsd = roundNiceUsd(manualInferred7d);
          cap7dSource = "calibrated";
        } else if (med7d && med7d >= 5) {
          cap7dUsd = roundNiceUsd(med7d);
          cap7dSource = "anchor";
        } else if (manualInferred7d && manualInferred7d >= 5) {
          cap7dUsd = roundNiceUsd(manualInferred7d);
          cap7dSource = isManual7dStale ? "estimated" : "calibrated";
        } else {
          const from5h = (effLive5h || med5h || manualInferred5h)
            ? (effLive5h || med5h || manualInferred5h) * histWeeklyRatio
            : def7d;
          const fromPeak = peak7d > 0 ? peak7d / 0.78 : 0;
          cap7dUsd = roundNiceUsd(Math.max(from5h, fromPeak, def7d));
          cap7dSource = (effLive5h || med5h || manualInferred5h || peak7d > 0) ? "estimated" : "default";
        }
        if (applyPeerTierScale) {
          const clampedScale = Math.max(0.25, Math.min(8, peerShift));
          cap7dUsd = roundNiceUsd(cap7dUsd * clampedScale);
          cap7dSource = "tier_scaled";
        }
        // Weekly full pool should never be smaller than 5h full pool
        if (cap7dUsd < cap5hUsd) {
          cap7dUsd = roundNiceUsd(cap5hUsd * histWeeklyRatio);
        }
      }

      // 3. Determine CURRENT active 5h window (prefer live `agy usage --json`, then newest anchor)
      const latestLog5h = hints5h.length ? hints5h.reduce((a, b) => (b.tsMs > a.tsMs ? b : a)) : null;
      const candidates5h = [];
      if (latestLog5h) candidates5h.push({ tsMs: latestLog5h.tsMs, resetsAtMs: latestLog5h.resetsAtMs, remainingPct: latestLog5h.remainingPct, origin: "log" });
      if (manual5hAnchor && Number.isFinite(manual5hAnchor.resetsAtMs)) {
        candidates5h.push({ tsMs: manual5hAnchor.observedAtMs || nowMs, resetsAtMs: manual5hAnchor.resetsAtMs, remainingPct: manual5hAnchor.remainingPct, origin: "calibrated" });
      }
      if (live5h && liveFetchedAt > 0 && Number.isFinite(live5h.remainingPct)) {
        candidates5h.push({
          tsMs: liveFetchedAt,
          resetsAtMs: live5h.resetAtMs || null,
          remainingPct: live5h.remainingPct,
          origin: "live_cli",
          idleWindow: !live5h.resetAtMs && live5h.remainingPct >= 99.9,
        });
      }
      if (latestReset5h && latestReset5h.manual && nowMs - latestReset5h.atMs < FIVE_HOURS_MS) {
        candidates5h.push({ tsMs: latestReset5h.atMs, resetsAtMs: latestReset5h.atMs + FIVE_HOURS_MS, remainingPct: 100, origin: "bonus_reset" });
      }
      const best5h = candidates5h.sort((a, b) => b.tsMs - a.tsMs)[0] || null;

      let active5hStart = nowMs - FIVE_HOURS_MS;
      let active5hResetAt = null;
      let active5hAnchor = null;
      let lastResetAt = null;

      if (best5h) {
        if (best5h.idleWindow) {
          const afterIdle = sumPoolBetween(pool, best5h.tsMs + 1, nowMs);
          active5hStart = afterIdle.firstTs ?? best5h.tsMs;
          active5hResetAt = afterIdle.firstTs ? afterIdle.firstTs + FIVE_HOURS_MS : null;
          active5hAnchor = best5h;
        } else if (best5h.resetsAtMs && nowMs < best5h.resetsAtMs) {
          active5hStart = best5h.resetsAtMs - FIVE_HOURS_MS;
          active5hResetAt = best5h.resetsAtMs;
          active5hAnchor = best5h;
        } else if (best5h.resetsAtMs) {
          lastResetAt = best5h.resetsAtMs;
          const afterReset = sumPoolBetween(pool, Math.max(lastResetAt, nowMs - FIVE_HOURS_MS), nowMs);
          if (afterReset.firstTs !== null) {
            active5hStart = afterReset.firstTs;
            active5hResetAt = afterReset.firstTs + FIVE_HOURS_MS;
          } else {
            active5hStart = lastResetAt;
            active5hResetAt = null;
          }
        }
      } else {
        const rolling = sumPoolBetween(pool, nowMs - FIVE_HOURS_MS, nowMs);
        if (rolling.firstTs !== null) {
          active5hStart = rolling.firstTs;
          active5hResetAt = rolling.firstTs + FIVE_HOURS_MS;
        }
      }
      active5hStart = clampWinStartByReset(active5hStart, latestReset5h, nowMs);

      const cur5h = sumPoolBetween(pool, active5hStart, nowMs);
      let rem5hPct;
      let rem5hUsd;
      if (active5hAnchor) {
        const deltaSinceAnchor = sumPoolBetween(pool, active5hAnchor.tsMs + 1, nowMs).cost;
        const deltaPct = cap5hUsd > 0 ? (deltaSinceAnchor / cap5hUsd) * 100 : 0;
        rem5hPct = Math.max(0, Number((active5hAnchor.remainingPct - deltaPct).toFixed(1)));
        // Self-consistency guard: if actual window spend significantly exceeds (1-rem)*cap, reconcile cap upward
        const usedFracLive5h = (100 - rem5hPct) / 100;
        if (
          autoMode &&
          active5hAnchor.origin === "live_cli" &&
          usedFracLive5h >= 0.025 &&
          cur5h.cost > cap5hUsd * usedFracLive5h * 1.35
        ) {
          cap5hUsd = roundNiceUsd(cur5h.cost / usedFracLive5h);
          cap5hSource = "live_cli";
        }
        rem5hUsd = Number(((rem5hPct / 100) * cap5hUsd).toFixed(2));
      } else {
        rem5hUsd = Math.max(0, Number((cap5hUsd - cur5h.cost).toFixed(2)));
        rem5hPct = cap5hUsd > 0 ? Math.max(0, Number((100 - (cur5h.cost / cap5hUsd) * 100).toFixed(1))) : 0;
      }

      // 4. Determine CURRENT active 7d window
      const latestLog7d = hints7d.length ? hints7d.reduce((a, b) => (b.tsMs > a.tsMs ? b : a)) : null;
      const candidates7d = [];
      if (latestLog7d) candidates7d.push({ tsMs: latestLog7d.tsMs, resetsAtMs: latestLog7d.resetsAtMs, remainingPct: latestLog7d.remainingPct, origin: "log" });
      if (manual7dAnchor && Number.isFinite(effectiveManual7dReset)) {
        candidates7d.push({ tsMs: manual7dAnchor.observedAtMs || nowMs, resetsAtMs: effectiveManual7dReset, remainingPct: manual7dAnchor.remainingPct, origin: "calibrated" });
      }
      if (live7d && liveFetchedAt > 0 && Number.isFinite(live7d.remainingPct)) {
        candidates7d.push({
          tsMs: liveFetchedAt,
          resetsAtMs: live7d.resetAtMs || null,
          remainingPct: live7d.remainingPct,
          origin: "live_cli",
          idleWindow: !live7d.resetAtMs && live7d.remainingPct >= 99.9,
        });
      }
      if (latestReset7d && latestReset7d.manual && nowMs - latestReset7d.atMs < SEVEN_DAYS_MS) {
        candidates7d.push({ tsMs: latestReset7d.atMs, resetsAtMs: latestReset7d.atMs + SEVEN_DAYS_MS, remainingPct: 100, origin: "bonus_reset" });
      }
      const best7d = candidates7d.sort((a, b) => b.tsMs - a.tsMs)[0] || null;

      let active7dStart = nowMs - SEVEN_DAYS_MS;
      let active7dResetAt = null;
      let active7dAnchor = null;

      if (best7d) {
        if (best7d.idleWindow) {
          const afterIdle = sumPoolBetween(pool, best7d.tsMs + 1, nowMs);
          active7dStart = afterIdle.firstTs ?? best7d.tsMs;
          active7dResetAt = afterIdle.firstTs ? afterIdle.firstTs + SEVEN_DAYS_MS : null;
          active7dAnchor = best7d;
        } else if (best7d.resetsAtMs && nowMs < best7d.resetsAtMs) {
          active7dStart = best7d.resetsAtMs - SEVEN_DAYS_MS;
          active7dResetAt = best7d.resetsAtMs;
          active7dAnchor = best7d;
        } else if (best7d.resetsAtMs) {
          const afterReset = sumPoolBetween(pool, Math.max(best7d.resetsAtMs, nowMs - SEVEN_DAYS_MS), nowMs);
          if (afterReset.firstTs !== null) {
            active7dStart = afterReset.firstTs;
            active7dResetAt = afterReset.firstTs + SEVEN_DAYS_MS;
          } else {
            active7dStart = best7d.resetsAtMs;
            active7dResetAt = null;
          }
        }
      } else if (latestReset7d && nowMs - latestReset7d.atMs < SEVEN_DAYS_MS) {
        active7dStart = latestReset7d.atMs;
        active7dResetAt = latestReset7d.atMs + SEVEN_DAYS_MS;
      } else {
        const rolling7 = sumPoolBetween(pool, nowMs - SEVEN_DAYS_MS, nowMs);
        if (rolling7.firstTs !== null) {
          active7dStart = rolling7.firstTs;
          active7dResetAt = rolling7.firstTs + SEVEN_DAYS_MS;
        }
      }
      active7dStart = clampWinStartByReset(active7dStart, latestReset7d, nowMs);

      const cur7d = sumPoolBetween(pool, active7dStart, nowMs);
      let rem7dPct;
      let rem7dUsd;
      if (active7dAnchor) {
        const deltaSinceAnchor = sumPoolBetween(pool, active7dAnchor.tsMs + 1, nowMs).cost;
        const deltaPct = cap7dUsd > 0 ? (deltaSinceAnchor / cap7dUsd) * 100 : 0;
        rem7dPct = Math.max(0, Number((active7dAnchor.remainingPct - deltaPct).toFixed(1)));
        const usedFracLive7d = (100 - rem7dPct) / 100;
        if (
          autoMode &&
          active7dAnchor.origin === "live_cli" &&
          usedFracLive7d >= 0.02 &&
          cur7d.cost > cap7dUsd * usedFracLive7d * 1.35
        ) {
          cap7dUsd = roundNiceUsd(cur7d.cost / usedFracLive7d);
          cap7dSource = "live_cli";
        }
        rem7dUsd = Number(((rem7dPct / 100) * cap7dUsd).toFixed(2));
      } else {
        rem7dUsd = Math.max(0, Number((cap7dUsd - cur7d.cost).toFixed(2)));
        rem7dPct = cap7dUsd > 0 ? Math.max(0, Number((100 - (cur7d.cost / cap7dUsd) * 100).toFixed(1))) : 0;
      }

      // Detector D: Live overflow without any recent [quota] low-quota notice => suspected live bonus reset
      const recentLowQuota5h = hints5h.some((h) => nowMs - h.tsMs <= 30 * 60000);
      const lastPoolStep = poolSteps.length ? poolSteps[poolSteps.length - 1] : null;
      const suspectedLive5hReset =
        (cap5hSource === "anchor" || cap5hSource === "calibrated") &&
        active5hAnchor?.origin !== "live_cli" &&
        cur5h.cost > cap5hUsd * 1.18 &&
        !recentLowQuota5h &&
        lastPoolStep?.status === "DONE" &&
        nowMs - lastPoolStep.tsMs <= FIVE_HOURS_MS;

      const active5hResetEv =
        latestReset5h && Math.abs(latestReset5h.atMs - active5hStart) <= 10 * 60000 ? latestReset5h : null;
      const active7dResetEv =
        latestReset7d && Math.abs(latestReset7d.atMs - active7dStart) <= 10 * 60000 ? latestReset7d : null;

      const buildWin = (cur, capUsd, remUsd, remPct, resetAt, capSource, anchorCount, lastReset, activeOrigin, bonusEv, suspectedBonus) => {
        const effectiveSource =
          capSource === "tier_scaled"
            ? "tier_scaled"
            : activeOrigin === "live_cli"
              ? "live_cli"
              : activeOrigin === "bonus_reset"
                ? "bonus_reset"
                : activeOrigin === "calibrated"
                  ? "calibrated"
                  : capSource;
        const exceededUsd = remUsd > 0 ? 0 : Math.max(0, Number((cur.cost - capUsd).toFixed(2)));
        const usedPct = Number((100 - remPct).toFixed(1));
        const accountUsedUsd =
          activeOrigin === "live_cli" && capUsd > 0
            ? Math.max(cur.cost, Number((capUsd - remUsd).toFixed(2)))
            : Number(cur.cost.toFixed(2));
        const rawExtUsd = activeOrigin === "live_cli" ? accountUsedUsd - cur.cost : 0;
        const externalUsedUsd =
          rawExtUsd >= Math.max(5, capUsd * 0.015) ? Number(rawExtUsd.toFixed(2)) : 0;
        return {
          tokens: cur.tokens,
          costUsd: Number(cur.cost.toFixed(2)),
          accountUsedUsd: Number(accountUsedUsd.toFixed(2)),
          externalUsedUsd,
          requests: cur.requests,
          budgetUsd: capUsd,
          pct: usedPct,
          remainingUsd: remUsd,
          remainingPct: remPct,
          exceededUsd,
          resetAt,
          resetInMs: resetAt ? Math.max(0, resetAt - nowMs) : null,
          source: effectiveSource,
          capSource,
          tierShiftRatio: tierShiftRatio ? Number(tierShiftRatio.toFixed(2)) : applyPeerTierScale ? Number(peerShift.toFixed(2)) : null,
          anchorCount,
          lastResetAt: lastReset || null,
          bonusResetAt: bonusEv?.atMs || null,
          bonusResetSource: bonusEv?.source || null,
          suspectedBonusReset: Boolean(suspectedBonus),
        };
      };

      const win5h = buildWin(cur5h, cap5hUsd, rem5hUsd, rem5hPct, active5hResetAt, cap5hSource, hints5h.length, lastResetAt, active5hAnchor?.origin, active5hResetEv, suspectedLive5hReset);
      const win7d = buildWin(cur7d, cap7dUsd, rem7dUsd, rem7dPct, active7dResetAt, cap7dSource, hints7d.length, null, active7dAnchor?.origin, active7dResetEv, false);

      // Weekly limit strictly bounds effective 5h usable quota: you cannot spend more in 5h than what remains in the weekly pool
      const raw5hRemUsd = win5h.remainingUsd;
      const raw5hRemPct = win5h.remainingPct;
      const cappedByWeekly = win7d.remainingUsd < raw5hRemUsd - 0.01;
      const effective5hRemUsd = cappedByWeekly ? win7d.remainingUsd : raw5hRemUsd;
      const effective5hRemPct = cappedByWeekly
        ? win5h.budgetUsd > 0
          ? Number(Math.min(raw5hRemPct, (effective5hRemUsd / win5h.budgetUsd) * 100).toFixed(1))
          : 0
        : raw5hRemPct;

      win5h.rawRemainingUsd = raw5hRemUsd;
      win5h.rawRemainingPct = raw5hRemPct;
      win5h.effectiveRemainingUsd = effective5hRemUsd;
      win5h.effectiveRemainingPct = effective5hRemPct;
      win5h.cappedByWeekly = cappedByWeekly;
      win5h.weeklyCapRemainingUsd = win7d.remainingUsd;
      win5h.weeklyCapRemainingPct = win7d.remainingPct;
      win5h.weeklyResetsEarlier = Boolean(
        cappedByWeekly &&
        win7d.resetInMs !== null &&
        win5h.resetInMs !== null &&
        win7d.resetInMs < win5h.resetInMs
      );

      const upgradeAtMs = hasLiveTierShift
        ? (live7d?.resetAtMs ? live7d.resetAtMs - SEVEN_DAYS_MS : live5h?.resetAtMs ? live5h.resetAtMs - FIVE_HOURS_MS : latestReset7d?.atMs || 0)
        : 0;

      return {
        win5h,
        win7d,
        extraResets: detectedResets,
        totalAnchors: poolHints.length,
        lastResetAt,
        tierShiftRatio,
        upgradeAtMs,
      };
    };

    const gemini = inferForPool("gemini");
    const claude = inferForPool("claude", {
      peerTierShiftRatio: gemini.tierShiftRatio,
      peerUpgradeAtMs: gemini.upgradeAtMs,
    });

    const activeHintsMap = new Map();
    for (const h of hints) {
      if (h.resetsAtMs <= nowMs) continue;
      if (!activeHintsMap.has(h.modelKey) || h.tsMs > activeHintsMap.get(h.modelKey).observedAt) {
        const info = getModelInfo(h.model, this.settings, liveCatalog);
        activeHintsMap.set(h.modelKey, {
          modelKey: h.modelKey,
          modelLabel: info.label,
          pool: h.pool,
          kind: h.kind,
          remainingPct: h.remainingPct,
          resetsAt: h.resetsAt,
          resetsAtMs: h.resetsAtMs,
          observedAt: h.tsMs,
        });
      }
    }

    const allExtraResets = [...gemini.extraResets, ...claude.extraResets].sort((a, b) => b.atMs - a.atMs);

    return {
      rollingWindows: {
        gemini5h: gemini.win5h,
        gemini7d: gemini.win7d,
        claude5h: claude.win5h,
        claude7d: claude.win7d,
      },
      extraResetsByPool: {
        gemini: gemini.extraResets,
        claude: claude.extraResets,
      },
      activeQuotaHints: [...activeHintsMap.values()],
      calibration: {
        totalAnchors: gemini.totalAnchors + claude.totalAnchors,
        gemini5hCapUsd: gemini.win5h.budgetUsd,
        gemini5hSource: gemini.win5h.source,
        gemini7dCapUsd: gemini.win7d.budgetUsd,
        gemini7dSource: gemini.win7d.source,
        claude5hCapUsd: claude.win5h.budgetUsd,
        claude5hSource: claude.win5h.source,
        claude7dCapUsd: claude.win7d.budgetUsd,
        claude7dSource: claude.win7d.source,
        lastGeminiResetAt: gemini.lastResetAt,
        extraResets: allExtraResets,
        autoExtraResetCount: allExtraResets.filter((r) => r.source === "auto").length,
      },
    };
  }

  getOverviewSnapshot(params = {}) {
    this.sync();
    const range = params.range || "all";
    const modelFilter = params.model || "all";
    const selectedCid = params.conversationId || null;
    const inflight = this.getInflightConversations();

    const sig = `${this.revision}:${range}:${modelFilter}:${selectedCid || "auto"}:${inflight.length}`;
    if (params.sinceRevision && params.sinceRevision === sig) {
      return {
        unchanged: true,
        revision: sig,
        generatedAt: Date.now(),
        inflightCount: inflight.length,
        inflight,
      };
    }

    const nowMs = Date.now();
    const liveCatalog = this.getLiveCatalog();
    const rangeStartMs = this._getRangeStartMs(range, nowMs);
    const cycleBounds = getBillingCycleBounds(nowMs, this.settings.subscription?.billingDay || 1);
    const cycleStartMs = cycleBounds.startMs;
    const cycleEndMs = cycleBounds.endMs;
    const { all, allQuotaHints } = this._getAllEnrichedSteps();

    // 1. Heatmap (always full 53-week history across all models or selected model)
    const todayStart = startOfLocalDay(nowMs);
    const todayDate = new Date(todayStart);
    const endDow = todayDate.getDay(); // 0 = Sun
    const totalDays = 52 * 7 + endDow + 1;
    const heatmapStart = todayStart - (totalDays - 1) * 86400000;
    const dayMap = new Map();

    // 2. Auto-calibrated rolling 5h / 7d windows (reset-boundary aligned + anchor inferred)
    const quotaInference = this._inferPoolQuotas(all, allQuotaHints, nowMs);

    let cycleCostUsd = 0;
    let cycleTokens = 0;
    let cycleActiveDays = new Set();
    let allTimeCostUsd = 0;
    let allTimeInput = 0;
    let allTimeCache = 0;
    let allTimeOutput = 0;
    const allTimeByModel = new Map();
    const cycleByModel = new Map();
    const convTotals = new Map();

    // 3. Filtered metrics
    const filtered = [];
    for (const s of all) {
      const tok = s.inputTokens + s.cacheReadTokens + s.outputTokens;
      allTimeCostUsd += s.costUsd;
      allTimeInput += s.inputTokens;
      allTimeCache += s.cacheReadTokens;
      allTimeOutput += s.outputTokens;

      let atm = allTimeByModel.get(s.modelKey);
      if (!atm) {
        atm = { tokens: 0, costUsd: 0, steps: 0 };
        allTimeByModel.set(s.modelKey, atm);
      }
      atm.tokens += tok;
      atm.costUsd += s.costUsd;
      atm.steps++;

      if (s.tsMs >= cycleStartMs && s.tsMs < cycleEndMs) {
        cycleCostUsd += s.costUsd;
        cycleTokens += tok;
        cycleActiveDays.add(s.dayKey);
        let cm = cycleByModel.get(s.modelKey);
        if (!cm) {
          cm = { tokens: 0, costUsd: 0, steps: 0 };
          cycleByModel.set(s.modelKey, cm);
        }
        cm.tokens += tok;
        cm.costUsd += s.costUsd;
        cm.steps++;
      }

      // Track per-conversation totals for switcher & latest session detection
      let ct = convTotals.get(s.cid);
      if (!ct) {
        ct = {
          cid: s.cid,
          steps: 0,
          tokens: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          costUsd: 0,
          lastTs: 0,
          firstTs: s.tsMs,
          lastModel: s.model,
          lastModelKey: s.modelKey,
          lastStep: s,
          tpsSum: 0,
          tpsCount: 0,
          durSum: 0,
          durCount: 0,
          errors: 0,
          anomalies: 0,
        };
        convTotals.set(s.cid, ct);
      }
      ct.steps++;
      ct.tokens += tok;
      ct.inputTokens += s.inputTokens;
      ct.cacheReadTokens += s.cacheReadTokens;
      ct.outputTokens += s.outputTokens;
      ct.costUsd += s.costUsd;
      if (s.tsMs >= ct.lastTs) {
        ct.lastTs = s.tsMs;
        ct.lastModel = s.model;
        ct.lastModelKey = s.modelKey;
        ct.lastStep = s;
      }
      if (s.tps) {
        ct.tpsSum += s.tps;
        ct.tpsCount++;
      }
      if (s.durationMs) {
        ct.durSum += s.durationMs;
        ct.durCount++;
      }
      if (s.status !== "DONE") ct.errors++;
      if (s.cacheAnomaly) ct.anomalies++;

      // Heatmap aggregation (honors modelFilter)
      if (modelFilter === "all" || s.modelKey === modelFilter) {
        if (s.tsMs >= heatmapStart) {
          let dm = dayMap.get(s.dayKey);
          if (!dm) {
            dm = { date: s.dayKey, tokens: 0, requests: 0, cost: 0, input: 0, cache: 0 };
            dayMap.set(s.dayKey, dm);
          }
          dm.tokens += tok;
          dm.requests++;
          dm.cost += s.costUsd;
          dm.input += s.inputTokens;
          dm.cache += s.cacheReadTokens;
        }
      }

      if (s.tsMs >= rangeStartMs && (modelFilter === "all" || s.modelKey === modelFilter)) {
        filtered.push(s);
      }
    }

    // Build 53-week dense heatmap array
    const heatmap = [];
    for (let i = 0; i < totalDays; i++) {
      const ts = heatmapStart + i * 86400000;
      const key = toLocalDayKey(ts);
      const dm = dayMap.get(key);
      if (dm) {
        const totIn = dm.input + dm.cache;
        heatmap.push({
          date: key,
          tokens: dm.tokens,
          requests: dm.requests,
          cost: Number(dm.cost.toFixed(4)),
          cacheHitRate: totIn > 0 ? Number(((dm.cache / totIn) * 100).toFixed(1)) : 0,
        });
      } else {
        heatmap.push({ date: key, tokens: 0, requests: 0, cost: 0, cacheHitRate: 0 });
      }
    }

    // Aggregate filtered KPIs, models, sparklines, health timeline
    let totalInput = 0;
    let totalCache = 0;
    let totalOutput = 0;
    let totalCostUsd = 0;
    let totalSavedUsd = 0;
    let errorCount = 0;
    let anomalyCount = 0;
    let checkpointCount = 0;
    let tpsSum = 0;
    let tpsCount = 0;
    let peakTps = 0;
    let durSum = 0;
    let durCount = 0;

    const modelAgg = new Map();

    for (const s of filtered) {
      totalInput += s.inputTokens;
      totalCache += s.cacheReadTokens;
      totalOutput += s.outputTokens;
      totalCostUsd += s.costUsd;
      totalSavedUsd += s.cacheSavedUsd;
      if (s.status !== "DONE") errorCount++;
      if (s.cacheAnomaly) anomalyCount++;
      if (s.type === "CHECKPOINT") checkpointCount++;
      if (s.tps) {
        tpsSum += s.tps;
        tpsCount++;
        if (s.tps > peakTps) peakTps = s.tps;
      }
      if (s.durationMs) {
        durSum += s.durationMs;
        durCount++;
      }

      let ma = modelAgg.get(s.modelKey);
      if (!ma) {
        const info = getModelInfo(s.model, this.settings, liveCatalog);
        ma = {
          key: info.key,
          label: info.label,
          short: info.short,
          family: info.family,
          pool: info.pool,
          color: info.color,
          requests: 0,
          errors: 0,
          anomalies: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          tokens: 0,
          costUsd: 0,
          tpsSum: 0,
          tpsCount: 0,
          peakTps: 0,
          durSum: 0,
          durCount: 0,
          stepsList: [],
        };
        modelAgg.set(s.modelKey, ma);
      }
      ma.requests++;
      if (s.status !== "DONE") ma.errors++;
      if (s.cacheAnomaly) ma.anomalies++;
      ma.inputTokens += s.inputTokens;
      ma.cacheReadTokens += s.cacheReadTokens;
      ma.outputTokens += s.outputTokens;
      ma.tokens += s.inputTokens + s.cacheReadTokens + s.outputTokens;
      ma.costUsd += s.costUsd;
      if (s.tps) {
        ma.tpsSum += s.tps;
        ma.tpsCount++;
        if (s.tps > ma.peakTps) ma.peakTps = s.tps;
      }
      if (s.durationMs) {
        ma.durSum += s.durationMs;
        ma.durCount++;
      }
      ma.stepsList.push(s);
    }

    const totalTokens = totalInput + totalCache + totalOutput;
    const totalPrompt = totalInput + totalCache;
    const cacheHitRate = totalPrompt > 0 ? Number(((totalCache / totalPrompt) * 100).toFixed(1)) : 0;

    // Sparklines (24 buckets across filtered span, or 24 hours for "today")
    const sparkCount = 24;
    const sparkReq = new Array(sparkCount).fill(0);
    const sparkTok = new Array(sparkCount).fill(0);
    const sparkCost = new Array(sparkCount).fill(0);
    const sparkLabels = new Array(sparkCount).fill("");

    if (filtered.length > 0) {
      const spanStart = range === "today" ? todayStart : filtered[0].tsMs;
      const spanEnd = Math.max(spanStart + 60000, range === "today" ? todayStart + 86400000 : filtered[filtered.length - 1].tsMs + 1);
      const bucketMs = (spanEnd - spanStart) / sparkCount;
      for (let i = 0; i < sparkCount; i++) {
        const d = new Date(spanStart + i * bucketMs);
        sparkLabels[i] =
          range === "today"
            ? `${String(d.getHours()).padStart(2, "0")}:00`
            : `${d.getMonth() + 1}/${d.getDate()}`;
      }
      for (const s of filtered) {
        const idx = Math.min(sparkCount - 1, Math.max(0, Math.floor((s.tsMs - spanStart) / bucketMs)));
        sparkReq[idx]++;
        sparkTok[idx] += s.inputTokens + s.cacheReadTokens + s.outputTokens;
        sparkCost[idx] += s.costUsd;
      }
    }

    // Build models table & 40-slot health timeline
    const SLOT_COUNT = 36;
    const models = [...modelAgg.values()]
      .sort((a, b) => b.tokens - a.tokens)
      .map((m) => {
        const mPrompt = m.inputTokens + m.cacheReadTokens;
        const successRate =
          m.requests > 0 ? Number((((m.requests - m.errors) / m.requests) * 100).toFixed(1)) : 100;

        // Build health slots for this model
        const slots = [];
        const list = m.stepsList;
        if (list.length <= SLOT_COUNT) {
          const pad = SLOT_COUNT - list.length;
          for (let i = 0; i < pad; i++) slots.push({ state: "empty", count: 0, errors: 0, anomalies: 0 });
          for (const st of list) {
            slots.push({
              state: st.status !== "DONE" ? "error" : st.cacheAnomaly ? "warn" : "ok",
              count: 1,
              errors: st.status !== "DONE" ? 1 : 0,
              anomalies: st.cacheAnomaly ? 1 : 0,
              ts: st.tsMs,
            });
          }
        } else {
          const chunkSize = list.length / SLOT_COUNT;
          for (let i = 0; i < SLOT_COUNT; i++) {
            const aIdx = Math.floor(i * chunkSize);
            const bIdx = Math.max(aIdx + 1, Math.floor((i + 1) * chunkSize));
            let errs = 0;
            let anoms = 0;
            for (let j = aIdx; j < bIdx && j < list.length; j++) {
              if (list[j].status !== "DONE") errs++;
              if (list[j].cacheAnomaly) anoms++;
            }
            const cnt = Math.min(bIdx, list.length) - aIdx;
            slots.push({
              state: errs > 0 ? "error" : anoms > 0 ? "warn" : "ok",
              count: cnt,
              errors: errs,
              anomalies: anoms,
              ts: list[aIdx]?.tsMs || null,
            });
          }
        }

        return {
          key: m.key,
          label: m.label,
          short: m.short,
          family: m.family,
          pool: m.pool,
          color: m.color,
          requests: m.requests,
          errors: m.errors,
          anomalies: m.anomalies,
          inputTokens: m.inputTokens,
          cacheReadTokens: m.cacheReadTokens,
          outputTokens: m.outputTokens,
          tokens: m.tokens,
          cacheHitRate: mPrompt > 0 ? Number(((m.cacheReadTokens / mPrompt) * 100).toFixed(1)) : 0,
          costUsd: Number(m.costUsd.toFixed(4)),
          shareTokens: totalTokens > 0 ? Number(((m.tokens / totalTokens) * 100).toFixed(1)) : 0,
          shareCost: totalCostUsd > 0 ? Number(((m.costUsd / totalCostUsd) * 100).toFixed(1)) : 0,
          avgTps: m.tpsCount > 0 ? Number((m.tpsSum / m.tpsCount).toFixed(1)) : null,
          peakTps: m.peakTps > 0 ? Number(m.peakTps.toFixed(1)) : null,
          avgDurationMs: m.durCount > 0 ? Math.round(m.durSum / m.durCount) : null,
          timedCount: m.tpsCount,
          successRate,
          healthSlots: slots,
        };
      });

    // Subscription ROI & billing-cycle remaining quota metrics
    const subCfg = this.settings.subscription || DEFAULT_SETTINGS.subscription;
    const refCostUsd = range === "all" ? allTimeCostUsd : range === "cycle" ? cycleCostUsd : totalCostUsd;
    const monthlyUsd = Math.max(0.01, Number(subCfg.monthlyUsd || 99));
    const cycleTotalDays = Math.max(1, Math.round((cycleEndMs - cycleStartMs) / 86400000));
    const autoQuota = subCfg.autoQuota !== false;

    // Auto-derive cycle quota from inferred weekly pools (Gemini 7d + Claude 7d) scaled to billing cycle weeks
    const rw = quotaInference.rollingWindows;
    const inferredWeeklyTotalUsd = rw.gemini7d.budgetUsd + (rw.claude7d.tokens > 0 ? rw.claude7d.budgetUsd : 0);
    const autoCycleQuotaUsd = roundNiceUsd(
      Math.max(inferredWeeklyTotalUsd * (cycleTotalDays / 7), cycleCostUsd / 0.85)
    );
    const cycleQuotaUsd = autoQuota ? autoCycleQuotaUsd : Math.max(1, Number(subCfg.cycleQuotaUsd || 1600));
    const cycleQuotaSource = autoQuota
      ? quotaInference.calibration.totalAnchors > 0
        ? "anchor"
        : "estimated"
      : "manual";

    const roiMultiplier = Number((refCostUsd / monthlyUsd).toFixed(2));
    const netSavedUsd = Number((refCostUsd - monthlyUsd).toFixed(2));
    const effectiveDiscountPct = refCostUsd > 0 ? Number(((monthlyUsd / refCostUsd) * 100).toFixed(1)) : 100;
    const actualPerMillionUsd = totalTokens > 0 ? Number(((monthlyUsd / (totalTokens / 1e6))).toFixed(3)) : 0;

    const cycleRemainingUsd = Math.max(0, Number((cycleQuotaUsd - cycleCostUsd).toFixed(2)));
    const cycleExceededUsd = Math.max(0, Number((cycleCostUsd - cycleQuotaUsd).toFixed(2)));
    const cycleUsedPct = Math.min(100, Number(((cycleCostUsd / cycleQuotaUsd) * 100).toFixed(1)));
    const cycleRemainingPct = Math.max(0, Number((100 - (cycleCostUsd / cycleQuotaUsd) * 100).toFixed(1)));
    const cycleElapsedDays = Math.max(1, Math.min(cycleTotalDays, Math.ceil((nowMs - cycleStartMs) / 86400000)));
    const cycleRemainingDays = Math.max(0, Math.ceil((cycleEndMs - nowMs) / 86400000));
    const cycleTimePct = Math.min(100, Number((((nowMs - cycleStartMs) / Math.max(1, cycleEndMs - cycleStartMs)) * 100).toFixed(1)));
    const activeDayDenom = Math.max(1, cycleActiveDays.size);
    const dailyBurnUsd = Number((cycleCostUsd / activeDayDenom).toFixed(2));
    const runwayDays = dailyBurnUsd > 0 ? Number((cycleRemainingUsd / dailyBurnUsd).toFixed(1)) : null;

    // Build strictly isolated per-pool cycle quotas & per-model remaining token estimates
    const allTimeTokTotal = allTimeInput + allTimeCache + allTimeOutput;
    const mixIn = allTimeTokTotal > 0 ? allTimeInput / allTimeTokTotal : 0.05;
    const mixCache = allTimeTokTotal > 0 ? allTimeCache / allTimeTokTotal : 0.94;
    const mixOut = allTimeTokTotal > 0 ? allTimeOutput / allTimeTokTotal : 0.01;
    const noCacheIn = mixIn + mixCache;

    const buildPoolBundle = (poolKey, displayName, accentColor, win5h, win7d, extraResets, featuredKeys) => {
      let poolCycleUsedUsd = 0;
      let poolCycleUsedTokens = 0;
      for (const [mk, cm] of cycleByModel.entries()) {
        const info = getModelInfo(mk, this.settings, liveCatalog);
        if (info.pool === poolKey) {
          poolCycleUsedUsd += cm.costUsd;
          poolCycleUsedTokens += cm.tokens;
        }
      }

      // Compute in-cycle gifted quota from official extra resets (without double-counting overlapping resets)
      const inCycleResets = (extraResets || [])
        .filter((r) => r.atMs >= cycleStartMs && r.atMs <= nowMs)
        .sort((a, b) => a.atMs - b.atMs);
      let bonusQuotaUsd = 0;
      let prevBonusBoundary = cycleStartMs;
      for (const r of inCycleResets) {
        const lookbackMs = r.scope === "5h" ? FIVE_HOURS_MS : SEVEN_DAYS_MS;
        const sliceStart = Math.max(prevBonusBoundary, r.atMs - lookbackMs);
        let sliceCost = 0;
        for (const st of all) {
          if (st.pool !== poolKey) continue;
          if (st.tsMs < sliceStart) continue;
          if (st.tsMs >= r.atMs) break;
          sliceCost += st.costUsd;
        }
        bonusQuotaUsd += sliceCost;
        prevBonusBoundary = r.atMs;
      }
      bonusQuotaUsd = Number(bonusQuotaUsd.toFixed(2));

      const baseCycleQuotaUsd = roundNiceUsd(win7d.budgetUsd * (cycleTotalDays / 7));
      const poolCycleQuotaUsd = Number(
        Math.max(baseCycleQuotaUsd + bonusQuotaUsd, roundNiceUsd(poolCycleUsedUsd / 0.85)).toFixed(2)
      );
      const poolCycleRemUsd = Math.max(0, Number((poolCycleQuotaUsd - poolCycleUsedUsd).toFixed(2)));
      const poolCycleExcUsd = Math.max(0, Number((poolCycleUsedUsd - poolCycleQuotaUsd).toFixed(2)));
      const poolCycleRemPct =
        poolCycleQuotaUsd > 0
          ? Math.max(0, Number((100 - (poolCycleUsedUsd / poolCycleQuotaUsd) * 100).toFixed(1)))
          : 0;

      const cliPoolKeys = (liveCatalog?.cliModels?.canonicalKeys || []).filter(
        (k) => getModelInfo(k, this.settings, liveCatalog).pool === poolKey
      );
      const usedPoolModels = [...allTimeByModel.entries()]
        .filter(([k]) => k !== "unknown" && getModelInfo(k, this.settings, liveCatalog).pool === poolKey)
        .sort((a, b) => b[1].tokens - a[1].tokens)
        .map(([k]) => k);
      const keys = [];
      const maxPoolModels = cliPoolKeys.length > 0 ? cliPoolKeys.length : poolKey === "gemini" ? 4 : 3;
      for (const k of [...cliPoolKeys, ...usedPoolModels, ...featuredKeys]) {
        if (!keys.includes(k)) keys.push(k);
        if (keys.length >= maxPoolModels) break;
      }

      const modelEstimates = keys.map((key) => {
        const r = resolveRatesAt(key, nowMs, this.settings, liveCatalog);
        const obs = allTimeByModel.get(key);
        const cyc = cycleByModel.get(key);
        const useObserved = obs && obs.steps >= 20 && obs.tokens > 0 && obs.costUsd > 0;
        const blendedPerMillionUsd = useObserved
          ? obs.costUsd / (obs.tokens / 1e6)
          : mixIn * r.effectiveInput + mixCache * r.cacheRate + mixOut * r.outputRate;
        const noCachePerMillionUsd = noCacheIn * r.baseInputRate + mixOut * r.outputRate;

        const eff5hRemUsd = win5h.effectiveRemainingUsd ?? win5h.remainingUsd;
        return {
          key: r.key,
          label: r.label,
          short: r.short,
          color: r.color,
          pool: poolKey,
          availableInAccount: r.availableInAccount,
          weeklyRemainingTokens:
            blendedPerMillionUsd > 0 ? Math.round((win7d.remainingUsd / blendedPerMillionUsd) * 1e6) : 0,
          fiveHourRemainingTokens:
            blendedPerMillionUsd > 0 ? Math.round((eff5hRemUsd / blendedPerMillionUsd) * 1e6) : 0,
          rawFiveHourRemainingTokens:
            blendedPerMillionUsd > 0 ? Math.round((win5h.remainingUsd / blendedPerMillionUsd) * 1e6) : 0,
          cycleRemainingTokens:
            blendedPerMillionUsd > 0 ? Math.round((poolCycleRemUsd / blendedPerMillionUsd) * 1e6) : 0,
          noCacheWeeklyTokens:
            noCachePerMillionUsd > 0 ? Math.round((win7d.remainingUsd / noCachePerMillionUsd) * 1e6) : 0,
          noCacheFiveHourTokens:
            noCachePerMillionUsd > 0 ? Math.round((eff5hRemUsd / noCachePerMillionUsd) * 1e6) : 0,
          noCacheCycleTokens:
            noCachePerMillionUsd > 0 ? Math.round((poolCycleRemUsd / noCachePerMillionUsd) * 1e6) : 0,
          cycleUsedTokens: cyc?.tokens || 0,
          cycleUsedUsd: Number((cyc?.costUsd || 0).toFixed(2)),
          blendedPerMillionUsd: Number(blendedPerMillionUsd.toFixed(3)),
          basis: useObserved ? "observed" : "mix",
        };
      });

      return {
        pool: poolKey,
        name: displayName,
        color: accentColor,
        members: liveCatalog?.liveUsage?.groups?.[poolKey]?.members || [],
        win5h,
        win7d,
        extraResets: extraResets || [],
        inCycleResetCount: inCycleResets.length,
        cycle: {
          baseQuotaUsd: baseCycleQuotaUsd,
          bonusQuotaUsd,
          quotaUsd: poolCycleQuotaUsd,
          usedUsd: Number(poolCycleUsedUsd.toFixed(2)),
          usedTokens: poolCycleUsedTokens,
          remainingUsd: poolCycleRemUsd,
          exceededUsd: poolCycleExcUsd,
          remainingPct: poolCycleRemPct,
          source: win7d.source,
        },
        modelEstimates,
      };
    };

    const quotaPools = {
      gemini: buildPoolBundle("gemini", "Gemini 模型池", "#5B9BFF", rw.gemini5h, rw.gemini7d, quotaInference.extraResetsByPool.gemini, [
        "gemini-4-neon",
        "gemini-4-carbon",
        "gemini-helium",
        "gemini-4-hydrogen",
      ]),
      claude: buildPoolBundle("claude", "Claude & GPT 模型池", "#A78BFA", rw.claude5h, rw.claude7d, quotaInference.extraResetsByPool.claude, [
        "claude-opus-5-5",
        "claude-sonnet-5-5",
      ]),
    };

    const modelEstimates = [...quotaPools.gemini.modelEstimates, ...quotaPools.claude.modelEstimates];

    // Recent sessions sorted by last activity
    const recentSessions = [...convTotals.values()]
      .sort((a, b) => b.lastTs - a.lastTs)
      .slice(0, 40)
      .map((c) => {
        const meta = this.getConversationMeta(c.cid);
        const mInfo = getModelInfo(c.lastModel, this.settings, liveCatalog);
        return {
          cid: c.cid,
          title: meta.title || (meta.agentName ? `@${meta.agentName}` : c.cid.slice(0, 8)),
          agentName: meta.agentName,
          depth: meta.depth,
          rootId: meta.rootId,
          steps: c.steps,
          tokens: c.tokens,
          costUsd: Number(c.costUsd.toFixed(4)),
          lastTs: c.lastTs,
          modelLabel: mInfo.label,
          modelShort: mInfo.short,
          modelColor: mInfo.color,
          isRunning: inflight.some((x) => x.cid === c.cid),
        };
      });

    // Selected or latest active session for monitor card & context breakdown
    const targetCid =
      (selectedCid && convTotals.has(selectedCid) ? selectedCid : null) ||
      inflight[0]?.cid ||
      recentSessions[0]?.cid ||
      null;

    let latestSession = null;
    if (targetCid && convTotals.has(targetCid)) {
      const ct = convTotals.get(targetCid);
      const meta = this.getConversationMeta(targetCid);
      const ctxAnalysis = analyzeConversationContext(this.getBrainDir(), targetCid, this.settings, liveCatalog);
      const lastStep = ct.lastStep;
      latestSession = {
        cid: targetCid,
        title: meta.title || (meta.agentName ? `@${meta.agentName}` : targetCid.slice(0, 8)),
        agentName: meta.agentName,
        depth: meta.depth,
        steps: ct.steps,
        tokens: ct.tokens,
        sessionCostUsd: Number(ct.costUsd.toFixed(4)),
        lastStepCostUsd: Number((lastStep?.costUsd || 0).toFixed(4)),
        lastStepTps: lastStep?.tps ?? null,
        lastStepDurationMs: lastStep?.durationMs ?? null,
        avgTps: ct.tpsCount > 0 ? Number((ct.tpsSum / ct.tpsCount).toFixed(1)) : null,
        avgDurationMs: ct.durCount > 0 ? Math.round(ct.durSum / ct.durCount) : null,
        timedSteps: ct.tpsCount,
        cacheHitRate:
          ct.inputTokens + ct.cacheReadTokens > 0
            ? Number(((ct.cacheReadTokens / (ct.inputTokens + ct.cacheReadTokens)) * 100).toFixed(1))
            : 0,
        lastTs: ct.lastTs,
        context: ctxAnalysis,
      };
    }

    return {
      unchanged: false,
      revision: sig,
      generatedAt: nowMs,
      range,
      modelFilter,
      inflightCount: inflight.length,
      inflight,
      kpi: {
        requests: filtered.length,
        successCount: filtered.length - errorCount,
        errorCount,
        successRate:
          filtered.length > 0
            ? Number((((filtered.length - errorCount) / filtered.length) * 100).toFixed(1))
            : 100,
        anomalyCount,
        checkpointCount,
        conversationsCount: new Set(filtered.map((s) => s.cid)).size,
        totalTokens,
        inputTokens: totalInput,
        cacheReadTokens: totalCache,
        outputTokens: totalOutput,
        cacheHitRate,
        costUsd: Number(totalCostUsd.toFixed(4)),
        avgStepCostUsd: filtered.length > 0 ? Number((totalCostUsd / filtered.length).toFixed(4)) : 0,
        cacheSavedUsd: Number(totalSavedUsd.toFixed(2)),
        avgTps: tpsCount > 0 ? Number((tpsSum / tpsCount).toFixed(1)) : null,
        peakTps: peakTps > 0 ? Number(peakTps.toFixed(1)) : null,
        avgDurationMs: durCount > 0 ? Math.round(durSum / durCount) : null,
        timedCount: tpsCount,
        allTimeCostUsd: Number(allTimeCostUsd.toFixed(2)),
        cycleCostUsd: Number(cycleCostUsd.toFixed(2)),
      },
      subscription: {
        ...subCfg,
        autoQuota,
        cycleQuotaUsd,
        cycleQuotaSource,
        cycleStartMs,
        cycleEndMs,
        cycleTotalDays,
        cycleElapsedDays,
        cycleRemainingDays,
        cycleTimePct,
        cycleUsedUsd: Number(cycleCostUsd.toFixed(2)),
        cycleUsedTokens: cycleTokens,
        cycleActiveDays: cycleActiveDays.size,
        cycleRemainingUsd,
        cycleExceededUsd,
        cycleUsedPct,
        cycleRemainingPct,
        dailyBurnUsd,
        runwayDays,
        modelEstimates,
        refCostUsd: Number(refCostUsd.toFixed(2)),
        roiMultiplier,
        netSavedUsd,
        effectiveDiscountPct,
        actualPerMillionUsd,
      },
      sparklines: {
        labels: sparkLabels,
        requests: sparkReq,
        tokens: sparkTok,
        cost: sparkCost.map((v) => Number(v.toFixed(4))),
      },
      heatmap,
      models,
      rollingWindows: quotaInference.rollingWindows,
      quotaPools,
      quotaHints: quotaInference.activeQuotaHints,
      quotaCalibration: quotaInference.calibration,
      latestSession,
      recentSessions,
      settings: this.settings,
      pricingCatalog: getCatalogList(this.settings, liveCatalog, [...allTimeByModel.keys()]),
      liveMeta: {
        autoLiveSync: this.settings.autoLiveSync !== false,
        lastCatalogSyncAt: liveCatalog?.lastCatalogSyncAt || 0,
        lastCliModelsSyncAt: liveCatalog?.lastCliModelsSyncAt || 0,
        lastUsageSyncAt: liveCatalog?.lastUsageSyncAt || 0,
        sources: liveCatalog?.sources || {},
        availableReasoningModels: liveCatalog?.cliModels?.reasoningModelCount ?? null,
        availableVariants: liveCatalog?.cliModels?.variantCount ?? null,
        availableOrchestrators: liveCatalog?.cliModels?.orchestratorCount ?? null,
        availableModels: Object.values(liveCatalog?.cliModels?.byCanonical || {}),
        docsModelCount: (liveCatalog?.docsModels || []).length,
        liveUsageActive: Boolean(
          liveCatalog?.liveUsage?.groups?.gemini || liveCatalog?.liveUsage?.groups?.claude
        ),
        poolMembers: {
          gemini: liveCatalog?.liveUsage?.groups?.gemini?.members || [],
          claude: liveCatalog?.liveUsage?.groups?.claude?.members || [],
        },
      },
      stopErrorCount: this.timingCache.stopErrors.length,
    };
  }

  getContextBreakdown(conversationId) {
    this.sync();
    let cid = conversationId;
    if (!cid || !this.convCache.has(cid)) {
      let latest = null;
      let latestTs = -1;
      for (const [k, v] of this.convCache.entries()) {
        if (v.mtimeMs > latestTs) {
          latestTs = v.mtimeMs;
          latest = k;
        }
      }
      cid = latest;
    }
    if (!cid) return null;
    const analysis = analyzeConversationContext(this.getBrainDir(), cid, this.settings, this.getLiveCatalog());
    if (!analysis) return null;
    const meta = this.getConversationMeta(cid);
    return {
      ...analysis,
      title: meta.title || (meta.agentName ? `@${meta.agentName}` : cid.slice(0, 8)),
      agentName: meta.agentName,
      depth: meta.depth,
    };
  }

  getTasksSnapshot(params = {}) {
    this.sync();
    const range = params.range || "all";
    const nowMs = Date.now();
    const liveCatalog = this.getLiveCatalog();
    const rangeStartMs = this._getRangeStartMs(range, nowMs);
    const { all } = this._getAllEnrichedSteps();

    const byConv = new Map();
    for (const s of all) {
      if (s.tsMs < rangeStartMs) continue;
      let c = byConv.get(s.cid);
      if (!c) {
        const meta = this.getConversationMeta(s.cid);
        c = {
          cid: s.cid,
          rootId: meta.rootId,
          parent: meta.parent,
          depth: meta.depth,
          title: meta.title,
          agentName: meta.agentName,
          steps: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          tokens: 0,
          costUsd: 0,
          errors: 0,
          anomalies: 0,
          firstTs: s.tsMs,
          lastTs: s.tsMs,
          models: {},
        };
        byConv.set(s.cid, c);
      }
      const tok = s.inputTokens + s.cacheReadTokens + s.outputTokens;
      c.steps++;
      c.inputTokens += s.inputTokens;
      c.cacheReadTokens += s.cacheReadTokens;
      c.outputTokens += s.outputTokens;
      c.tokens += tok;
      c.costUsd += s.costUsd;
      if (s.status !== "DONE") c.errors++;
      if (s.cacheAnomaly) c.anomalies++;
      if (s.tsMs < c.firstTs) c.firstTs = s.tsMs;
      if (s.tsMs > c.lastTs) c.lastTs = s.tsMs;
      c.models[s.modelKey] = (c.models[s.modelKey] || 0) + 1;
    }

    // Group into root task trees
    const rootsMap = new Map();
    const sessions = [];

    for (const c of byConv.values()) {
      const prompt = c.inputTokens + c.cacheReadTokens;
      const primaryModelKey =
        Object.entries(c.models).sort((a, b) => b[1] - a[1])[0]?.[0] || "unknown";
      const mInfo = getModelInfo(primaryModelKey, this.settings, this.getLiveCatalog());
      const formatted = {
        ...c,
        displayTitle: c.title || (c.agentName ? `@${c.agentName}` : c.cid.slice(0, 8)),
        costUsd: Number(c.costUsd.toFixed(4)),
        cacheHitRate: prompt > 0 ? Number(((c.cacheReadTokens / prompt) * 100).toFixed(1)) : 0,
        primaryModel: mInfo.label,
        primaryModelColor: mInfo.color,
      };
      sessions.push(formatted);

      let root = rootsMap.get(c.rootId);
      if (!root) {
        const rMeta = this.getConversationMeta(c.rootId);
        root = {
          rootId: c.rootId,
          title: rMeta.title || formatted.displayTitle,
          sessionCount: 0,
          steps: 0,
          inputTokens: 0,
          cacheReadTokens: 0,
          outputTokens: 0,
          tokens: 0,
          costUsd: 0,
          errors: 0,
          anomalies: 0,
          firstTs: c.firstTs,
          lastTs: c.lastTs,
          children: [],
        };
        rootsMap.set(c.rootId, root);
      }
      root.sessionCount++;
      root.steps += c.steps;
      root.inputTokens += c.inputTokens;
      root.cacheReadTokens += c.cacheReadTokens;
      root.outputTokens += c.outputTokens;
      root.tokens += c.tokens;
      root.costUsd += c.costUsd;
      root.errors += c.errors;
      root.anomalies += c.anomalies;
      if (c.firstTs < root.firstTs) root.firstTs = c.firstTs;
      if (c.lastTs > root.lastTs) root.lastTs = c.lastTs;
      root.children.push(formatted);
    }

    const roots = [...rootsMap.values()]
      .map((r) => {
        const prompt = r.inputTokens + r.cacheReadTokens;
        r.children.sort((a, b) => b.tokens - a.tokens);
        return {
          ...r,
          costUsd: Number(r.costUsd.toFixed(4)),
          cacheHitRate: prompt > 0 ? Number(((r.cacheReadTokens / prompt) * 100).toFixed(1)) : 0,
        };
      })
      .sort((a, b) => b.costUsd - a.costUsd);

    sessions.sort((a, b) => b.lastTs - a.lastTs);

    return {
      range,
      roots,
      sessions,
    };
  }

  getRequestsPage(params = {}) {
    this.sync();
    const range = params.range || "all";
    const modelFilter = params.model || "all";
    const cidFilter = params.conversationId || "all";
    const filter = params.filter || "all"; // all | error | anomaly | checkpoint
    const search = (params.search || "").trim().toLowerCase();
    const page = Math.max(1, Number(params.page || 1));
    const pageSize = Math.min(100, Math.max(10, Number(params.pageSize || 50)));

    const nowMs = Date.now();
    const liveCatalog = this.getLiveCatalog();
    const rangeStartMs = this._getRangeStartMs(range, nowMs);
    const { all } = this._getAllEnrichedSteps();

    const matched = [];
    for (let i = all.length - 1; i >= 0; i--) {
      const s = all[i];
      if (s.tsMs < rangeStartMs) continue;
      if (modelFilter !== "all" && s.modelKey !== modelFilter) continue;
      if (cidFilter !== "all" && s.cid !== cidFilter) continue;
      if (filter === "error" && s.status === "DONE") continue;
      if (filter === "anomaly" && !s.cacheAnomaly) continue;
      if (filter === "checkpoint" && s.type !== "CHECKPOINT") continue;

      const meta = this.getConversationMeta(s.cid);
      const title = meta.title || (meta.agentName ? `@${meta.agentName}` : s.cid.slice(0, 8));
      if (search) {
        const hay = `${title} ${s.cid} ${s.model} ${s.modelKey} ${s.error || ""}`.toLowerCase();
        if (!hay.includes(search)) continue;
      }

      const info = getModelInfo(s.model, this.settings, this.getLiveCatalog());
      const prompt = s.inputTokens + s.cacheReadTokens;
      matched.push({
        cid: s.cid,
        title,
        agentName: meta.agentName,
        stepIndex: s.stepIndex,
        tsMs: s.tsMs,
        type: s.type,
        status: s.status,
        modelKey: s.modelKey,
        modelLabel: info.label,
        modelShort: info.short,
        modelColor: info.color,
        inputTokens: s.inputTokens,
        cacheReadTokens: s.cacheReadTokens,
        outputTokens: s.outputTokens,
        tokens: s.inputTokens + s.cacheReadTokens + s.outputTokens,
        cacheHitRate: prompt > 0 ? Number(((s.cacheReadTokens / prompt) * 100).toFixed(1)) : 0,
        costUsd: Number(s.costUsd.toFixed(5)),
        durationMs: s.durationMs,
        tps: s.tps,
        cacheAnomaly: s.cacheAnomaly,
        prevContextTokens: s.prevContextTokens,
        error: s.error,
      });
    }

    const total = matched.length;
    const totalPages = Math.max(1, Math.ceil(total / pageSize));
    const start = (page - 1) * pageSize;
    const items = matched.slice(start, start + pageSize);

    return {
      total,
      page,
      pageSize,
      totalPages,
      items,
      stopErrors: filter === "error" || filter === "all" ? this.timingCache.stopErrors.slice(-50).reverse() : [],
    };
  }
}
