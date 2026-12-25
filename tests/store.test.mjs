import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { PulseStore } from "../src/store.mjs";
import { computeStepCost, normalizeModelKey, resolveRatesAt } from "../src/pricing.mjs";
import {
  parseAgyModelsOutput,
  parseAgyUsageOutput,
  parseAntigravityModelsMarkdown,
  parseClaudePricingMarkdown,
  parseGooglePricingMarkdown,
} from "../src/live-sync.mjs";

function makeTempEnv() {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "agy-pulse-test-"));
  const agyDir = path.join(tmp, "antigravity");
  const dataDir = path.join(tmp, "plugin_data");
  fs.mkdirSync(path.join(agyDir, "brain"), { recursive: true });
  return { tmp, agyDir, dataDir };
}

function writeTranscript(agyDir, cid, lines, full = false) {
  const logDir = path.join(agyDir, "brain", cid, ".system_generated", "logs");
  fs.mkdirSync(logDir, { recursive: true });
  const file = path.join(logDir, full ? "transcript_full.jsonl" : "transcript.jsonl");
  fs.writeFileSync(file, lines.map((x) => JSON.stringify(x)).join("\n") + "\n", "utf8");
  return file;
}

test("time-phased pricing resolves Nov promo vs Dec standard rates for Gemini 4 Carbon", () => {
  assert.equal(normalizeModelKey("gemini-4-neon-xhigh"), "gemini-4-neon");
  assert.equal(normalizeModelKey("gemini-4-carbon-high"), "gemini-4-carbon");
  assert.equal(normalizeModelKey("claude-opus-5-5-high"), "claude-opus-5-5");

  const nov = resolveRatesAt("gemini-4-carbon-high", Date.parse("2026-11-26T10:00:00Z"));
  assert.equal(nov.effectiveInput, 2.0);
  assert.equal(nov.cacheRate, 0.1);
  assert.equal(nov.outputRate, 10.0);

  const dec = resolveRatesAt("gemini-4-carbon-high", Date.parse("2026-12-02T10:00:00Z"));
  assert.equal(dec.effectiveInput, 4.0);
  assert.equal(dec.cacheRate, 0.2);
  assert.equal(dec.outputRate, 20.0);

  const stepCost = computeStepCost({
    model: "gemini-4-neon-xhigh",
    tsMs: Date.parse("2026-11-26T10:00:00Z"),
    inputTokens: 1_000_000,
    cacheReadTokens: 10_000_000,
    outputTokens: 1_000_000,
  });
  // $3.00 + $1.50 + $15.00 = $19.50
  assert.ok(Math.abs(stepCost.totalCost - 19.5) < 1e-6);
});

test("incremental byte-offset indexer, cache anomaly detection, and unchanged revision fast path", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "11111111-1111-1111-1111-111111111111";
    const t0 = Date.now() - 120_000;
    const tf = writeTranscript(agyDir, cid, [
      { step_index: 0, type: "USER_INPUT", content: "Hello world", created_at: new Date(t0).toISOString() },
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 50000,
        cache_read_tokens: 0,
        output_tokens: 1000,
        created_at: new Date(t0 + 1000).toISOString(),
      },
      {
        step_index: 2,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 5000,
        cache_read_tokens: 50000,
        output_tokens: 1200,
        created_at: new Date(t0 + 20000).toISOString(),
      },
      // Short-interval sudden cache drop (within 4 minutes, prev ctx 55000 -> cr=0, inp=58000)
      {
        step_index: 3,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 58000,
        cache_read_tokens: 0,
        output_tokens: 800,
        created_at: new Date(t0 + 40000).toISOString(),
      },
    ]);

    const store = new PulseStore({ antigravityDir: agyDir, dataDir, enableLiveSync: false });
    const snap1 = store.getOverviewSnapshot({ range: "all" });
    assert.equal(snap1.unchanged, false);
    assert.equal(snap1.kpi.requests, 3);
    assert.equal(snap1.kpi.anomalyCount, 1);
    assert.equal(snap1.kpi.inputTokens, 113000);
    assert.equal(snap1.kpi.cacheReadTokens, 50000);
    assert.equal(snap1.kpi.outputTokens, 3000);
    assert.equal(snap1.heatmap.length >= 365, true);

    // Fast path unchanged check
    const snapUnchanged = store.getOverviewSnapshot({
      range: "all",
      sinceRevision: snap1.revision,
    });
    assert.equal(snapUnchanged.unchanged, true);

    // Append a new step incrementally
    fs.appendFileSync(
      tf,
      JSON.stringify({
        step_index: 4,
        type: "CHECKPOINT",
        status: "DONE",
        input_tokens: 2000,
        cache_read_tokens: 58000,
        output_tokens: 500,
        created_at: new Date(t0 + 60000).toISOString(),
      }) + "\n"
    );

    store.sync(true);
    const snap2 = store.getOverviewSnapshot({ range: "all", sinceRevision: snap1.revision });
    assert.equal(snap2.unchanged, false);
    assert.equal(snap2.kpi.requests, 4);
    assert.equal(snap2.kpi.checkpointCount, 1);

    // Context breakdown aligns exactly to API reported context total (60,000)
    const ctx = store.getContextBreakdown(cid);
    assert.ok(ctx);
    assert.equal(ctx.contextTokens, 60000);
    const sumCats = ctx.categories.reduce((acc, c) => acc + c.tokens, 0);
    assert.equal(sumCats, 60000);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("auto quota inference derives 5h pool from [quota] anchor, resets after boundary, and hides expired alerts", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "22222222-2222-2222-2222-222222222222";
    const now = Date.now();
    // Previous 5h window ended 30 minutes ago; inside it we spent $100 and got a 20% remaining notice => inferred 5h cap = $125
    const resetMs = now - 30 * 60 * 1000;
    const stepBeforeReset = resetMs - 60 * 60 * 1000;
    const anchorTs = resetMs - 10 * 60 * 1000;
    const stepAfterReset = now - 5 * 60 * 1000;

    // Gemini 4 Neon: input $3/M, output $15/M => 20M input ($60) + ~2.667M output ($40) = $100
    writeTranscript(agyDir, cid, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 20_000_000,
        cache_read_tokens: 0,
        output_tokens: 2_666_667,
        created_at: new Date(stepBeforeReset).toISOString(),
      },
      {
        step_index: 2,
        type: "SYSTEM_MESSAGE",
        content: `[quota] model gemini-4-neon-xhigh is low on quota (20% remaining, resets at ${new Date(resetMs).toISOString()})`,
        created_at: new Date(anchorTs).toISOString(),
      },
      // New step AFTER 5h reset: $3 input + $0 output = $3
      {
        step_index: 3,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 1_000_000,
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(stepAfterReset).toISOString(),
      },
    ]);

    const store = new PulseStore({ antigravityDir: agyDir, dataDir, enableLiveSync: false });
    const snap = store.getOverviewSnapshot({ range: "all" });

    // Expired low-quota warning must NOT show in active alerts
    assert.equal(snap.quotaHints.length, 0);
    // 5h pool inferred from $100 / 0.80 = $125
    assert.equal(snap.rollingWindows.gemini5h.source, "anchor");
    assert.equal(snap.rollingWindows.gemini5h.budgetUsd, 125);
    // Only post-reset $3 spend counted in current 5h window (not pre-reset $100!)
    assert.equal(snap.rollingWindows.gemini5h.costUsd, 3);
    assert.equal(snap.rollingWindows.gemini5h.remainingUsd, 122);
    assert.ok(snap.rollingWindows.gemini5h.remainingPct > 97);
    // Cycle quota auto-derived from inferred weekly quota
    assert.equal(snap.subscription.cycleQuotaSource, "anchor");
    assert.ok(snap.subscription.cycleQuotaUsd > 1000);
    // Strict pool isolation: Gemini models stay in gemini pool, Claude/GPT stay in claude pool
    assert.ok(snap.quotaPools.gemini.modelEstimates.every((m) => m.pool === "gemini"));
    assert.ok(snap.quotaPools.claude.modelEstimates.every((m) => m.pool === "claude"));
    // Gemini spend must NOT affect Claude & GPT pool remaining
    assert.equal(snap.quotaPools.claude.win5h.costUsd, 0);
    assert.equal(snap.quotaPools.claude.win5h.remainingPct, 100);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("View Usage manual calibration anchors infer independent Gemini and Claude/GPT pools and deduct post-anchor usage", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "33333333-3333-3333-3333-333333333333";
    const now = Date.now();
    const obsMs = now - 10 * 60 * 1000;
    const beforeObs = obsMs - 30 * 60 * 1000;
    const afterObs = now - 2 * 60 * 1000;

    // Before calibration:
    //   Gemini 4 Neon ($3/M in): 100M input = $300 -> calibrated at 50% left => inferred weekly cap = $600
    //   Claude Opus 5.5 ($4/M * 1.25 cache write = $5/M in): 3M input = $15 -> calibrated at 50% left => inferred weekly cap = $30
    // After calibration:
    //   Claude Opus 5.5: 0.6M input = $3 -> should deduct 10% (50% -> 40%) from Claude pool ONLY, Gemini stays 50%!
    writeTranscript(agyDir, cid, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 100_000_000,
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(beforeObs).toISOString(),
      },
      {
        step_index: 2,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "claude-opus-5-5-high",
        input_tokens: 3_000_000,
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(beforeObs + 1000).toISOString(),
      },
      {
        step_index: 3,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "claude-opus-5-5-high",
        input_tokens: 600_000,
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(afterObs).toISOString(),
      },
    ]);

    const store = new PulseStore({ antigravityDir: agyDir, dataDir, enableLiveSync: false });
    store.saveSettings({
      quotaAnchors: {
        gemini7d: { remainingPct: 50, resetsAtMs: obsMs + 6 * 86400000, observedAtMs: obsMs },
        claude7d: { remainingPct: 50, resetsAtMs: obsMs + 6 * 86400000, observedAtMs: obsMs },
      },
    });

    const snap = store.getOverviewSnapshot({ range: "all" });
    assert.equal(snap.quotaPools.gemini.win7d.source, "calibrated");
    assert.equal(snap.quotaPools.gemini.win7d.budgetUsd, 600);
    assert.equal(snap.quotaPools.gemini.win7d.remainingPct, 50);
    assert.equal(snap.quotaPools.gemini.win7d.remainingUsd, 300);

    assert.equal(snap.quotaPools.claude.win7d.source, "calibrated");
    assert.equal(snap.quotaPools.claude.win7d.budgetUsd, 30);
    assert.equal(snap.quotaPools.claude.win7d.remainingPct, 40);
    assert.equal(snap.quotaPools.claude.win7d.remainingUsd, 12);
    assert.equal(snap.quotaPools.claude.win7d.exceededUsd, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("auto-detects mid-session official extra reset from window restart & excludes normal 5h rollover", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "44444444-4444-4444-4444-444444444444";
    const now = Date.now();
    // Simulate continuous Gemini session starting 12h ago:
    //   t_start = now - 12h
    //   Spent $90 between t_start and t_reset (= t_start + 2h)
    //   Official extra reset hits at t_reset (= now - 10h)
    //   Spent $112 between t_reset and t_hint1 (= t_reset + 3h), triggering 20% remaining, resetsAt = t_reset + 5h
    //   Normal 5h rollover at t_reset + 5h: spent $120, triggering 15% remaining, resetsAt = t_reset + 10h (NOT a second extra reset!)
    const tStart = now - 12 * 3600000;
    const tReset = tStart + 2 * 3600000;
    const tResets1 = tReset + 5 * 3600000;
    const tResets2 = tResets1 + 5 * 3600000;

    // Gemini 4 Neon input $3/M => 30M input = $90
    writeTranscript(agyDir, cid, [
      { step_index: 1, type: "PLANNER_RESPONSE", status: "DONE", model: "gemini-4-neon-xhigh", input_tokens: 15_000_000, cache_read_tokens: 0, output_tokens: 0, created_at: new Date(tStart).toISOString() },
      { step_index: 2, type: "PLANNER_RESPONSE", status: "DONE", model: "gemini-4-neon-xhigh", input_tokens: 15_000_000, cache_read_tokens: 0, output_tokens: 0, created_at: new Date(tReset - 60_000).toISOString() },
      // Post-reset window 1 ($112 spent -> 20% remaining => cap $140)
      { step_index: 3, type: "PLANNER_RESPONSE", status: "DONE", model: "gemini-4-neon-xhigh", input_tokens: 37_333_333, cache_read_tokens: 0, output_tokens: 0, created_at: new Date(tReset + 60 * 60000).toISOString() },
      { step_index: 4, type: "SYSTEM_MESSAGE", content: `[quota] model gemini-4-neon-xhigh is low on quota (20% remaining, resets at ${new Date(tResets1).toISOString()})`, created_at: new Date(tReset + 3 * 3600000).toISOString() },
      // Normal rollover window 2 ($119 spent -> 15% remaining => cap $140, aligned to tResets1!)
      { step_index: 5, type: "PLANNER_RESPONSE", status: "DONE", model: "gemini-4-neon-xhigh", input_tokens: 39_666_667, cache_read_tokens: 0, output_tokens: 0, created_at: new Date(tResets1 + 60 * 60000).toISOString() },
      { step_index: 6, type: "SYSTEM_MESSAGE", content: `[quota] model gemini-4-neon-xhigh is low on quota (15% remaining, resets at ${new Date(tResets2).toISOString()})`, created_at: new Date(tResets1 + 2 * 3600000).toISOString() },
    ]);

    const store = new PulseStore({ antigravityDir: agyDir, dataDir, enableLiveSync: false });
    const snap = store.getOverviewSnapshot({ range: "all" });

    assert.equal(snap.quotaPools.gemini.extraResets.length, 1);
    const ev = snap.quotaPools.gemini.extraResets[0];
    assert.equal(ev.source, "auto");
    assert.equal(ev.kind, "window_restart");
    assert.ok(Math.abs(ev.atMs - tReset) < 2000);
    assert.equal(ev.wiped5hUsd, 90);
    // Cycle bonus quota includes the $90 wiped inside the billing cycle
    assert.ok(snap.quotaPools.gemini.cycle.bonusQuotaUsd >= 89);
    // Claude pool unaffected
    assert.equal(snap.quotaPools.claude.extraResets.length, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("live-sync parsers accurately extract agy models, agy usage, and first-party pricing docs", () => {
  const modelsOut =
    "\r⠋ Fetching available models...\rgemini-4-neon-xhigh\tGemini Neon (XHigh)\n" +
    "gemini-4-neon-high\tGemini Neon (High)\n" +
    "gemini-helium-xhigh           Gemini Helium (XHigh)\n" +
    "gemini-helium-low\tGemini Helium (Low)\n" +
    "gemini-pro-orchestrator-neon\tOrchestrator (Neon)\n" +
    "claude-opus-5-5-high\tClaude Opus 5.5 (High)\n";
  const parsedModels = parseAgyModelsOutput(modelsOut);
  assert.equal(parsedModels.reasoningModelCount, 3);
  assert.equal(parsedModels.orchestratorCount, 1);
  assert.equal(parsedModels.variantCount, 6);
  assert.deepEqual(parsedModels.canonicalKeys, ["gemini-4-neon", "gemini-helium", "claude-opus-5-5"]);
  assert.deepEqual(parsedModels.byCanonical["gemini-helium"].efforts, ["xhigh", "low"]);

  const usageJson = JSON.stringify({
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            description: "Models within this group: Gemini Neon, Gemini Helium",
            buckets: [
              { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.25, reset_time: "2026-12-30T00:00:00Z" },
              { id: "gemini-5h", window: "5h", remaining_fraction: 0.9, reset_time: "2026-12-24T15:00:00Z" },
            ],
          },
          {
            name: "Claude and GPT models",
            description: "Models within this group: Claude Opus 5.5, Claude Sonnet 5.5",
            buckets: [
              { id: "3p-weekly", window: "weekly", remaining_fraction: 0.5, reset_time: "2026-12-29T00:00:00Z" },
              { id: "3p-5h", window: "5h", remaining_fraction: 1 },
            ],
          },
        ],
      },
    },
  });
  const parsedUsage = parseAgyUsageOutput(usageJson, Date.parse("2026-12-24T10:00:00Z"));
  assert.equal(parsedUsage.groups.gemini.win7d.remainingPct, 25);
  assert.equal(parsedUsage.groups.gemini.win5h.remainingPct, 90);
  assert.deepEqual(parsedUsage.groups.gemini.members, ["Gemini Neon", "Gemini Helium"]);
  assert.equal(parsedUsage.groups.claude.win5h.remainingPct, 100);
  assert.equal(parsedUsage.groups.claude.win5h.resetAtMs, null);

  const googleMd = `
## Gemini Helium {#gemini-helium}
Standard
<table><tbody>
<tr><th>Input price</th><th>Free</th><th>$1.50</th></tr>
<tr><td>Output price (including thinking tokens)</td><td>Free</td><td>$7.50</td></tr>
<tr><td>Context caching price</td><td>Free</td><td>$0.075</td></tr>
</tbody></table>
`;
  const gPrices = parseGooglePricingMarkdown(googleMd);
  assert.equal(gPrices["gemini-helium"].input, 1.5);
  assert.equal(gPrices["gemini-helium"].cache, 0.075);
  assert.equal(gPrices["gemini-helium"].output, 7.5);

  const claudeMd = `
| Claude Opus 5.6 | $4 / MTok | $5 / MTok | $8 / MTok | $0.20 / MTok<sup>2</sup> | $20 / MTok |
| Claude Haiku 5.5 (for prompts up to 100,000 tokens) | $0.10 / MTok | $0.125 / MTok | $0.20 / MTok | $0.01 / MTok | $0.50 / MTok |
| Claude Haiku 5.5 (for prompts over 100,000 tokens) | $0.50 / MTok | $0.625 / MTok | $1 / MTok | $0.05 / MTok | $2.50 / MTok |
`;
  const cPrices = parseClaudePricingMarkdown(claudeMd);
  assert.equal(cPrices["claude-opus-5-6"].input, 4);
  assert.equal(cPrices["claude-opus-5-6"].cache, 0.2);
  assert.equal(cPrices["claude-opus-5-6"].output, 20);
  assert.equal(cPrices["claude-haiku-5-5"].input, 0.1);
  assert.equal(cPrices["claude-haiku-5-5"].output, 0.5);

  const agyMd = `
| Model | Free | Pro | Ultra | Enterprise |
| --- | --- | --- | --- | --- |
| ![](/img.png)[Gemini Helium](/blog/helium) | ✅ | ✅ | ✅ | ✅ |
### Gemini Helium
*   **Context window**: Up to 512K tokens.
`;
  const agyParsed = parseAntigravityModelsMarkdown(agyMd);
  assert.equal(agyParsed.contextLimits["gemini-helium"], 512000);
  assert.equal(agyParsed.docsModels[0].key, "gemini-helium");
});

test("PulseStore integrates live CLI quota & dynamic live pricing for newly released models", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "55555555-5555-5555-5555-555555555555";
    const now = Date.now();
    const obs = now - 30_000;
    const stepTs = obs - 10 * 60_000;

    // Newly released model priced dynamically via liveCatalog at $2/M in, $0.10/M cache, $10/M out => 150M input = $300
    writeTranscript(agyDir, cid, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-5-lithium-xhigh",
        input_tokens: 150_000_000,
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(stepTs).toISOString(),
      },
    ]);

    const store = new PulseStore({
      antigravityDir: agyDir,
      dataDir,
      enableLiveSync: false,
      initialLiveState: {
        lastCatalogSyncAt: obs,
        lastCliModelsSyncAt: obs,
        lastUsageSyncAt: obs,
        models: {
          "gemini-5-lithium": {
            key: "gemini-5-lithium",
            label: "Gemini 5 Lithium",
            family: "Gemini",
            pool: "gemini",
            input: 2.0,
            cache: 0.1,
            output: 10.0,
            source: "ai.google.dev",
          },
        },
        contextLimits: { "gemini-5-lithium": 1_000_000 },
        cliModels: {
          canonicalKeys: ["gemini-5-lithium", "claude-opus-5-5"],
          byCanonical: {
            "gemini-5-lithium": { key: "gemini-5-lithium", label: "Gemini 5 Lithium", family: "Gemini", pool: "gemini", efforts: ["high", "xhigh"] },
            "claude-opus-5-5": { key: "claude-opus-5-5", label: "Claude Opus 5.5", family: "Claude", pool: "claude", efforts: ["high"] },
          },
          reasoningModelCount: 2,
          orchestratorCount: 0,
          variantCount: 3,
        },
        liveUsage: {
          fetchedAtMs: obs,
          groups: {
            gemini: {
              pool: "gemini",
              members: ["Gemini 5 Lithium"],
              win7d: { remainingFraction: 0.5, remainingPct: 50, resetAtMs: obs + 5 * 86400000 },
              win5h: { remainingFraction: 0.5, remainingPct: 50, resetAtMs: obs + 4 * 3600000 },
            },
            claude: {
              pool: "claude",
              members: ["Claude Opus 5.5"],
              win7d: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
              win5h: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
            },
          },
        },
      },
    });

    const snap = store.getOverviewSnapshot({ range: "all" });
    assert.equal(snap.kpi.costUsd, 300);
    assert.equal(snap.liveMeta.availableReasoningModels, 2);
    assert.equal(snap.liveMeta.liveUsageActive, true);
    // $300 spent at 50% remaining => live inferred weekly cap = $600!
    assert.equal(snap.quotaPools.gemini.win7d.source, "live_cli");
    assert.equal(snap.quotaPools.gemini.win7d.budgetUsd, 600);
    assert.equal(snap.quotaPools.gemini.win7d.remainingUsd, 300);
    // Dynamic new model appears in pricingCatalog with live price & availableInAccount flag
    const lith = snap.pricingCatalog.find((m) => m.key === "gemini-5-lithium");
    assert.ok(lith);
    assert.equal(lith.availableInAccount, true);
    assert.equal(lith.isLiveSynced, true);
    assert.equal(lith.contextLimit, 1_000_000);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("caps effective 5h remaining quota & per-model 5h tokens by weekly remaining when weekly < 5h", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "66666666-6666-6666-6666-666666666666";
    const now = Date.now();
    const obs = now - 30_000;
    // Weekly spend $594 (99% used => cap $600, remaining $6), 5h just refreshed (98% left => nominal ~$147)
    writeTranscript(agyDir, cid, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 198_000_000, // $594 at $3/M
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(obs - 24 * 3600000).toISOString(),
      },
    ]);

    const store = new PulseStore({
      antigravityDir: agyDir,
      dataDir,
      enableLiveSync: false,
      initialLiveState: {
        lastUsageSyncAt: obs,
        liveUsage: {
          fetchedAtMs: obs,
          groups: {
            gemini: {
              pool: "gemini",
              members: ["Gemini Neon"],
              win7d: { remainingFraction: 0.01, remainingPct: 1, resetAtMs: obs + 2 * 86400000 },
              win5h: { remainingFraction: 0.98, remainingPct: 98, resetAtMs: obs + 4 * 3600000 },
            },
          },
        },
      },
    });

    const snap = store.getOverviewSnapshot({ range: "all" });
    const g5 = snap.quotaPools.gemini.win5h;
    const g7 = snap.quotaPools.gemini.win7d;
    assert.equal(g7.budgetUsd, 600);
    assert.equal(g7.remainingUsd, 6);
    assert.equal(g5.cappedByWeekly, true);
    assert.equal(g5.effectiveRemainingUsd, 6);
    assert.ok(g5.rawRemainingUsd > 100);
    assert.ok(g5.effectiveRemainingPct < 10);
    // Per-model 5h remaining tokens must match weekly remaining tokens (not impossible raw 5h tokens!)
    const neon = snap.quotaPools.gemini.modelEstimates.find((m) => m.key === "gemini-4-neon");
    assert.ok(neon);
    assert.equal(neon.fiveHourRemainingTokens, neon.weeklyRemainingTokens);
    assert.ok(neon.rawFiveHourRemainingTokens > neon.fiveHourRemainingTokens * 10);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("tier upgrade (5x -> 20x) immediately reflects live CLI 4x capacity, ignores stale anchors, and survives next reset", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "77777777-7777-7777-7777-777777777777";
    const now = Date.now();
    // 25 days ago on old 5x plan: spent $120 in 5h (20% left -> cap $150), $540 in 7d (10% left -> cap $600)
    const oldWinEnd = now - 25 * 86400000;
    const old5hReset = oldWinEnd - 2 * 86400000;
    // Today on new 20x plan: window started 25 minutes ago, polling detected jump 4 minutes late
    const newWinStart = now - 25 * 60000;
    const obs = now - 20_000;

    writeTranscript(agyDir, cid, [
      // Old 5x tier steps & hints
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 40_000_000, // $120
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(old5hReset - 2 * 3600000).toISOString(),
      },
      {
        step_index: 2,
        type: "SYSTEM_MESSAGE",
        content: `[quota] model gemini-4-neon-xhigh is low on quota (20% remaining, resets at ${new Date(old5hReset).toISOString()})`,
        created_at: new Date(old5hReset - 30 * 60000).toISOString(),
      },
      {
        step_index: 3,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 140_000_000, // +$420 => $540 total in old 7d
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(oldWinEnd - 26 * 3600000).toISOString(),
      },
      {
        step_index: 4,
        type: "SYSTEM_MESSAGE",
        content: `[quota] model gemini-4-neon-xhigh is low on quota (10% remaining, resets at ${new Date(oldWinEnd).toISOString()})`,
        created_at: new Date(oldWinEnd - 24 * 3600000).toISOString(),
      },
      // Old Claude 5x step: $15 (at $5/M effective input = 3M tokens)
      {
        step_index: 5,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "claude-opus-5-5-high",
        input_tokens: 3_000_000,
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(oldWinEnd - 3 * 86400000).toISOString(),
      },
      // New 20x tier steps: $12 in first 3 min (before polling jump!), + $100 after => $112 total
      {
        step_index: 6,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 4_000_000, // $12
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(newWinStart + 2 * 60000).toISOString(),
      },
      {
        step_index: 7,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 33_333_333, // $100
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(newWinStart + 15 * 60000).toISOString(),
      },
    ]);

    const store = new PulseStore({
      antigravityDir: agyDir,
      dataDir,
      enableLiveSync: false,
      initialLiveState: {
        lastUsageSyncAt: obs,
        liveDetectedResets: [
          {
            id: "auto-livejump-gemini-lag",
            pool: "gemini",
            scope: "both",
            atMs: newWinStart + 4 * 60000, // polling detected 4 min after real window start
            source: "auto",
            manual: false,
            kind: "live_usage_jump",
            reason: "官方实时配额在重置前由 0.2% 回升至 99.3%",
          },
        ],
        liveUsage: {
          fetchedAtMs: obs,
          groups: {
            gemini: {
              pool: "gemini",
              members: ["Gemini Neon"],
              // $112 spent: 19.65% of 5h (~$570), 5.33% of 7d (~$2,100)
              win5h: { remainingFraction: 0.8035, remainingPct: 80.4, resetAtMs: newWinStart + 5 * 3600000 },
              win7d: { remainingFraction: 0.9467, remainingPct: 94.7, resetAtMs: newWinStart + 7 * 86400000 },
            },
            claude: {
              pool: "claude",
              members: ["Claude Opus 5.5"],
              win5h: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
              win7d: { remainingFraction: 1, remainingPct: 100, resetAtMs: newWinStart + 4 * 86400000 },
            },
          },
        },
      },
    });
    // Save stale 25-day-old manual anchors from old 5x plan ($600 Gemini, $30 Claude)
    store.saveSettings({
      quotaAnchors: {
        gemini7d: { remainingPct: 50, resetsAtMs: oldWinEnd, observedAtMs: oldWinEnd - 2 * 86400000 },
        claude7d: { remainingPct: 50, resetsAtMs: oldWinEnd, observedAtMs: oldWinEnd - 2 * 86400000 },
      },
    });

    const snap = store.getOverviewSnapshot({ range: "all" });
    const g5 = snap.quotaPools.gemini.win5h;
    const g7 = snap.quotaPools.gemini.win7d;
    const c7 = snap.quotaPools.claude.win7d;

    // Polling-lag live_usage_jump must NOT chop off the $12 spent in the first 4 minutes!
    assert.equal(g7.costUsd, 112);
    assert.equal(g5.costUsd, 112);
    // Live 20x capacities must NOT be vetoed by old 5x $150/$600 medians or stale anchors!
    assert.equal(g5.capSource, "live_cli");
    assert.equal(g7.capSource, "live_cli");
    assert.ok(g5.budgetUsd >= 550 && g5.budgetUsd <= 590, `expected 5h ~570, got ${g5.budgetUsd}`);
    assert.ok(g7.budgetUsd >= 2050 && g7.budgetUsd <= 2150, `expected 7d ~2100, got ${g7.budgetUsd}`);
    // Claude idle pool should scale transparently via peer tier shift (~3.5x) rather than staying at stale 5x $30
    assert.equal(c7.source, "tier_scaled");
    assert.ok(c7.budgetUsd >= 90 && c7.budgetUsd <= 130, `expected claude 7d ~105, got ${c7.budgetUsd}`);

    // Now simulate next week fresh reset (100% remaining, 0 spend) with persisted liveCapHistory
    store.liveSync.recordLiveCapObservation({
      pool: "gemini",
      kind: "5h",
      resetAtMs: newWinStart + 5 * 3600000,
      observedAtMs: obs,
      usedFrac: 0.1965,
      costUsd: 112,
      capUsd: 570,
    });
    store.liveSync.recordLiveCapObservation({
      pool: "gemini",
      kind: "7d",
      resetAtMs: newWinStart + 7 * 86400000,
      observedAtMs: obs,
      usedFrac: 0.0533,
      costUsd: 112,
      capUsd: 2100,
    });
    store.liveSync.state.liveUsage = {
      fetchedAtMs: now + 1000,
      groups: {
        gemini: {
          pool: "gemini",
          members: ["Gemini Neon"],
          win5h: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
          win7d: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
        },
        claude: {
          pool: "claude",
          members: ["Claude Opus 5.5"],
          win5h: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
          win7d: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
        },
      },
    };
    const snapAfterReset = store.getOverviewSnapshot({ range: "all" });
    assert.equal(snapAfterReset.quotaPools.gemini.win7d.budgetUsd, 2100);
    assert.equal(snapAfterReset.quotaPools.gemini.win5h.budgetUsd, 570);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("multi-device / off-device spend never collapses 20x capacity, cleans poisoned history, and reports externalUsedUsd", () => {
  const { tmp, agyDir, dataDir } = makeTempEnv();
  try {
    const cid = "88888888-8888-8888-8888-888888888888";
    const now = Date.now();
    const obs = now - 15_000;
    const weeklyResetAt = obs + 6 * 86400000;
    const fiveHourStart = obs - 62 * 60000; // opened 62m ago on another device!
    const fiveHourResetAt = fiveHourStart + 5 * 3600000;
    const bonusResetAt = obs - 4 * 3600000;

    // Local Mac only spent $7.50 starting 19 minutes AFTER the 5h window opened on another device
    writeTranscript(agyDir, cid, [
      {
        step_index: 1,
        type: "PLANNER_RESPONSE",
        status: "DONE",
        model: "gemini-4-neon-xhigh",
        input_tokens: 2_500_000, // $7.50
        cache_read_tokens: 0,
        output_tokens: 0,
        created_at: new Date(fiveHourStart + 19 * 60000).toISOString(),
      },
    ]);

    const store = new PulseStore({
      antigravityDir: agyDir,
      dataDir,
      enableLiveSync: false,
      initialLiveState: {
        lastUsageSyncAt: obs,
        liveDetectedResets: [
          {
            id: "auto-livejump-gemini-mid",
            pool: "gemini",
            scope: "both",
            atMs: bonusResetAt,
            shiftedWindow: false,
            source: "auto",
            manual: false,
            kind: "live_usage_jump",
            reason: "官方实时配额在重置前由 83.6% 回升至 100%",
          },
        ],
        // Include BOTH real high-confidence 20x observations AND a poisoned low-spend $106 outlier
        liveCapHistory: [
          {
            pool: "gemini",
            kind: "7d",
            resetAtMs: weeklyResetAt,
            observedAtMs: obs - 5 * 3600000,
            usedFrac: 0.1744,
            costUsd: 347.13,
            capUsd: 1990.9,
            windowOpenedLocally: true,
          },
          {
            pool: "gemini",
            kind: "5h",
            resetAtMs: fiveHourStart - 2 * 3600000,
            observedAtMs: obs - 5 * 3600000,
            usedFrac: 0.6544,
            costUsd: 356.48,
            capUsd: 544.75,
            windowOpenedLocally: true,
          },
          {
            pool: "gemini",
            kind: "5h",
            resetAtMs: fiveHourResetAt,
            observedAtMs: obs - 60_000,
            usedFrac: 0.0693,
            costUsd: 7.35,
            capUsd: 106.02,
          },
        ],
        liveUsage: {
          fetchedAtMs: obs,
          groups: {
            gemini: {
              pool: "gemini",
              members: ["Gemini Neon"],
              // 4.2% weekly used (~$84 account spend), 7.3% 5h used (~$40 account spend), vs $7.50 local!
              win7d: { remainingFraction: 0.958, remainingPct: 95.8, resetAtMs: weeklyResetAt },
              win5h: { remainingFraction: 0.927, remainingPct: 92.7, resetAtMs: fiveHourResetAt },
            },
            claude: {
              pool: "claude",
              members: ["Claude Opus 5.5"],
              win7d: { remainingFraction: 1, remainingPct: 100, resetAtMs: obs + 3 * 86400000 },
              win5h: { remainingFraction: 1, remainingPct: 100, resetAtMs: null },
            },
          },
        },
      },
    });

    const snap = store.getOverviewSnapshot({ range: "all" });
    const g7 = snap.quotaPools.gemini.win7d;
    const g5 = snap.quotaPools.gemini.win5h;
    const c7 = snap.quotaPools.claude.win7d;

    // Must retain verified 20x capacities (~$1,990 / ~$545), NEVER collapse to $180 / $105!
    assert.equal(g7.budgetUsd, 1990);
    assert.equal(g5.budgetUsd, 540);
    assert.ok(g7.remainingUsd > 1900);
    // Must surface external / off-device usage cleanly
    assert.equal(g7.costUsd, 7.5);
    assert.ok(g7.externalUsedUsd > 70, `expected externalUsedUsd > 70, got ${g7.externalUsedUsd}`);
    assert.ok(Math.abs(g7.accountUsedUsd + g7.remainingUsd - g7.budgetUsd) < 0.05);
    // Claude must NOT be shrunk down to $7!
    assert.ok(c7.budgetUsd >= 30, `expected claude 7d >= 30, got ${c7.budgetUsd}`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
