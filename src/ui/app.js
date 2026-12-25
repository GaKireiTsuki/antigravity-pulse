import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from "@modelcontextprotocol/ext-apps";

// ---------------- Crisp Vector Icon Set (Zero Emoji) ----------------

const ICONS = {
  pulse: `<polyline points="2 12 6 12 9 4 13 20 16 10 18 12 22 12"/>`,
  zap: `<polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/>`,
  clock: `<circle cx="12" cy="12" r="9"/><polyline points="12 7 12 12 15.5 14"/>`,
  activity: `<path d="M22 12h-4l-3 9L9 3l-3 9H2"/>`,
  coins: `<circle cx="9" cy="9" r="6"/><path d="M18.09 10.37A6 6 0 1 1 10.34 18"/><path d="M7 6h1v4"/>`,
  arrows: `<path d="m16 3 4 4-4 4"/><path d="M20 7H4"/><path d="m8 21-4-4 4-4"/><path d="M4 17h16"/>`,
  layers: `<polygon points="12 2 2 7 12 12 22 7 12 2"/><polyline points="2 12 12 17 22 12"/><polyline points="2 17 12 22 22 17"/>`,
  receipt: `<path d="M4 2v20l2-1 2 1 2-1 2 1 2-1 2 1 2-1 2 1V2l-2 1-2-1-2 1-2-1-2 1-2-1-2 1Z"/><path d="M8 7h8"/><path d="M8 11h8"/><path d="M8 15h5"/>`,
  sparkles: `<path d="m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3Z"/>`,
  refresh: `<path d="M3 12a9 9 0 0 1 15.5-6.3L21 8"/><path d="M21 3v5h-5"/><path d="M21 12a9 9 0 0 1-15.5 6.3L3 16"/><path d="M8 16H3v5"/>`,
  chevronRight: `<polyline points="9 18 15 12 9 6"/>`,
  chevronDown: `<polyline points="6 9 12 15 18 9"/>`,
  subBranch: `<polyline points="15 10 20 15 15 20"/><path d="M4 4v7a4 4 0 0 0 4 4h12"/>`,
  checkCircle: `<circle cx="12" cy="12" r="9"/><path d="m9 12 2 2 4-4"/>`,
  layoutPanel: `<rect x="3" y="3" width="18" height="18" rx="2"/><line x1="9" y1="3" x2="9" y2="21"/>`,
  gauge: `<path d="m12 14 4-4"/><path d="M3.34 19a10 10 0 1 1 17.32 0"/>`,
  copy: `<rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>`,
  database: `<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>`,
  arrowUp: `<path d="m18 15-6-6-6 6"/>`,
  arrowDown: `<path d="m6 9 6 6 6-6"/>`,
  arrowRight: `<path d="M5 12h14"/><path d="m12 5 7 7-7 7"/>`,
  arrowLeft: `<path d="M19 12H5"/><path d="m12 19-7-7 7-7"/>`,
  shieldCheck: `<path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/>`,
  bookOpen: `<path d="M2 4h7a4 4 0 0 1 3 1.4A4 4 0 0 1 15 4h7v15h-7a3 3 0 0 0-3 3 3 3 0 0 0-3-3H2z"/><line x1="12" y1="5.4" x2="12" y2="22"/>`,
};

function icon(name, cls = "") {
  const body = ICONS[name] || "";
  return `<svg class="ico ${cls}" viewBox="0 0 24 24" aria-hidden="true">${body}</svg>`;
}

// ---------------- Formatters ----------------

function esc(str) {
  return String(str ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function getUnitFormat(settings) {
  return (settings || state.snapshot?.settings)?.unitFormat || "zh";
}

function fmtTokens(n, digits = 2, settings = null) {
  const v = Number(n || 0);
  const unit = getUnitFormat(settings);
  if (unit === "zh") {
    if (v >= 1e8) return `${(v / 1e8).toFixed(digits)}亿`;
    if (v >= 1e4) {
      const w = v / 1e4;
      return w >= 100 ? `${w.toFixed(1)}万` : `${w.toFixed(Math.min(2, digits))}万`;
    }
    return v.toLocaleString("zh-CN");
  }
  if (v >= 1e9) return `${(v / 1e9).toFixed(digits)}B`;
  if (v >= 1e6) return `${(v / 1e6).toFixed(digits)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}K`;
  return v.toLocaleString("en-US");
}

function fmtCharsZh(chars) {
  const c = Math.max(0, Math.round(Number(chars || 0)));
  if (c >= 1e8) return `${(c / 1e8).toFixed(2)} 亿字`;
  if (c >= 1e6) return `${Math.round(c / 1e4).toLocaleString("zh-CN")} 万字`;
  if (c >= 1e4) return `${(c / 1e4).toFixed(1)} 万字`;
  return `${c.toLocaleString("zh-CN")} 字`;
}

// Ascending 20-tier world-civilization literary ladder with fine granularity
// in small/medium ranges so classics from diverse cultures appear naturally
// across sessions, tasks, per-model bars, daily heatmap, and overall totals.
const BOOK_TIERS = [
  { min: 2_500_000_000, culture: "全球", size: 4_500_000_000, unit: "座", name: "《英文维基百科》" },
  { min: 950_000_000, culture: "全球", size: 1_000_000_000, unit: "座", name: "《中文维基百科》" },
  { min: 550_000_000, culture: "中国", size: 800_000_000, unit: "部", name: "《四库全书》" },
  { min: 220_000_000, culture: "中国", size: 370_000_000, unit: "部", name: "《永乐大典》" },
  { min: 55_000_000, culture: "英国", size: 80_000_000, unit: "套", name: "《大英百科全书》" },
  { min: 20_000_000, culture: "法国", size: 24_000_000, unit: "套", name: "《人间喜剧》全集" },
  { min: 8_500_000, culture: "日本", size: 11_000_000, unit: "套", name: "《德川家康》全集" },
  { min: 3_200_000, culture: "印度", size: 4_500_000, unit: "部", name: "《摩诃婆罗多》" },
  { min: 1_800_000, culture: "阿拉伯", size: 1_600_000, unit: "部", name: "《一千零一夜》" },
  { min: 1_050_000, culture: "俄国", size: 1_200_000, unit: "部", name: "《战争与和平》" },
  { min: 650_000, culture: "西班牙", size: 800_000, unit: "部", name: "《堂吉诃德》" },
  { min: 360_000, culture: "古希腊", size: 450_000, unit: "部", name: "《荷马史诗》" },
  { min: 180_000, culture: "拉美", size: 260_000, unit: "本", name: "《百年孤独》" },
  { min: 90_000, culture: "美国", size: 140_000, unit: "本", name: "《瓦尔登湖》" },
  { min: 50_000, culture: "日本", size: 70_000, unit: "本", name: "《雪国》" },
  { min: 28_000, culture: "法国", size: 30_000, unit: "本", name: "《小王子》" },
  { min: 14_000, culture: "捷克", size: 28_000, unit: "本", name: "《变形记》" },
  { min: 4_500, culture: "日本", size: 5_500, unit: "篇", name: "《罗生门》" },
  { min: 1_800, culture: "美国", size: 3_500, unit: "篇", name: "《麦琪的礼物》" },
  { min: 300, culture: "中国", size: 620, unit: "篇", name: "《出师表》" },
];

function fmtBookRatio(chars, book) {
  const ratio = chars / book.size;
  const ratioStr =
    ratio >= 100
      ? Math.round(ratio).toLocaleString("zh-CN")
      : ratio >= 10
        ? ratio.toFixed(0)
        : ratio.toFixed(1);
  return `${ratioStr} ${book.unit}${book.name}`;
}

/**
 * Map token count onto the ascending cross-cultural literary ladder
 * plus estimated equivalent character count (~0.75 mixed chars per token).
 */
function describeTokenScale(tokens, outputTokens = 0) {
  const t = Number(tokens || 0);
  if (t <= 0) return null;
  const chars = Math.round(t * 0.75);
  const charsText = fmtCharsZh(chars);

  const tier = BOOK_TIERS.find((tr) => chars >= tr.min) || null;
  const headline = tier ? fmtBookRatio(chars, tier) : "一篇短评";
  const culture = tier ? tier.culture : "";

  let outputLine = "";
  if (outputTokens > 0) {
    const outChars = Math.round(outputTokens * 0.75);
    const outTier = BOOK_TIERS.find((tr) => outChars >= tr.min);
    if (outTier) {
      outputLine = `<br/>纯模型输出：约 ${fmtCharsZh(outChars)}（相当于 ${outTier.culture} · ${fmtBookRatio(outChars, outTier)}）`;
    }
  }

  // Double-sided A4 print reference (~2,400 chars/sheet, 0.1mm/sheet)
  const sheets = Math.max(1, Math.round(chars / 2400));
  const heightM = sheets * 0.0001;
  const printStr =
    heightM >= 1
      ? `双面 A4 纸约 ${sheets >= 1e4 ? `${(sheets / 1e4).toFixed(1)} 万` : sheets.toLocaleString("zh-CN")} 张，叠高约 ${heightM.toFixed(1)} 米`
      : `双面 A4 纸约 ${sheets.toLocaleString("zh-CN")} 张（厚约 ${(heightM * 100).toFixed(1)} 厘米）`;

  const tip = esc(
    `<strong>体量换算（按 1 Token ≈ 0.75 字）</strong><br/>折合字数：<strong>约 ${charsText}</strong><br/>相当于：${culture ? `${culture} · ` : ""}<strong>${headline}</strong>${outputLine}<br/><span style="color:var(--fg-muted)">${printStr}</span>`
  );

  return { chars, charsText, headline, culture, tip };
}

function fmtCtx(n, settings = null) {
  const v = Number(n || 0);
  const unit = getUnitFormat(settings);
  if (unit === "zh") {
    if (v >= 1e8) return `${(v / 1e8).toFixed(2)}亿`;
    if (v >= 1e4) return `${(v / 1e4).toFixed(1)}万`;
    return v.toLocaleString("zh-CN");
  }
  if (v >= 1e6) return `${(v / 1e6).toFixed(2)}M`;
  if (v >= 1e3) return `${(v / 1e3).toFixed(1)}k`;
  return String(v);
}

function fmtInt(n) {
  return Math.round(Number(n || 0)).toLocaleString("en-US");
}

function fmtUsd(v, digits = 2) {
  const n = Number(v || 0);
  if (n > 0 && n < 0.01 && digits === 2) return `$${n.toFixed(4)}`;
  return `$${n.toFixed(digits)}`;
}

function fmtCny(usd, rate, digits = 0) {
  const n = Number(usd || 0) * Number(rate || 6.67);
  if (n > 0 && n < 1 && digits === 0) return `¥${n.toFixed(2)}`;
  return `¥${n.toLocaleString("zh-CN", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  })}`;
}

function fmtCost(usd, settings, digits = 2) {
  const mode = settings?.currency || "dual";
  const rate = settings?.usdToCny || 6.67;
  if (mode === "cny") return fmtCny(usd, rate, digits === 2 ? 2 : digits);
  return fmtUsd(usd, digits);
}

function fmtCostSub(usd, settings) {
  const mode = settings?.currency || "dual";
  const rate = settings?.usdToCny || 6.67;
  if (mode === "dual") return `≈ ${fmtCny(usd, rate, 0)}`;
  if (mode === "cny") return fmtUsd(usd, 2);
  return "";
}

function fmtDuration(ms) {
  if (!ms || ms <= 0) return "--";
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function fmtResetCountdown(w) {
  if (!w) return "窗口空闲";
  if (w.resetInMs === null || w.resetInMs === undefined) {
    return w.lastResetAt ? `已于 ${fmtTimeShort(w.lastResetAt)} 重置` : "窗口空闲";
  }
  if (w.resetInMs <= 0) return "即将重置";
  const mins = Math.floor(w.resetInMs / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}天 ${h}小时后重置`;
  if (h > 0) return `${h}小时 ${m}分后重置`;
  return `${Math.max(1, m)}分钟后重置`;
}

function quotaSourceTag(src, shiftRatio = null) {
  if (src === "live_cli") return "官方实时";
  if (src === "tier_scaled") return shiftRatio && shiftRatio < 1 ? "调档暂估" : "升档暂估";
  if (src === "bonus_reset") return "额外重置";
  if (src === "calibrated") return "已校准";
  if (src === "anchor") return "锚点反推";
  if (src === "estimated") return "自动推算";
  if (src === "manual") return "手动设定";
  return "默认参考";
}

function fmtResetIn(ms) {
  if (ms === null || ms === undefined) return "窗口空闲";
  if (ms <= 0) return "即将滑出";
  const mins = Math.floor(ms / 60000);
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  const m = mins % 60;
  if (d > 0) return `${d}天 ${h}小时后滑出`;
  if (h > 0) return `${h}小时 ${m}分后滑出`;
  return `${Math.max(1, m)}分钟后滑出`;
}

function fmtTime(tsMs) {
  if (!tsMs) return "--";
  const d = new Date(tsMs);
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  const ss = String(d.getSeconds()).padStart(2, "0");
  return `${mo}-${da} ${hh}:${mm}:${ss}`;
}

function fmtDateShort(tsMs) {
  if (!tsMs) return "--";
  const d = new Date(tsMs);
  return `${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function fmtTimeShort(tsMs) {
  if (!tsMs) return "--";
  const d = new Date(tsMs);
  const mo = String(d.getMonth() + 1).padStart(2, "0");
  const da = String(d.getDate()).padStart(2, "0");
  const hh = String(d.getHours()).padStart(2, "0");
  const mm = String(d.getMinutes()).padStart(2, "0");
  return `${mo}-${da} ${hh}:${mm}`;
}

function hitClass(pct) {
  if (pct >= 85) return "hit-high";
  if (pct >= 50) return "hit-mid";
  return "hit-low";
}

// ---------------- App State ----------------

const state = {
  surface: "dashboard", // "dashboard" | "monitor"
  surfaceLockedByUser: false,
  tab: "overview",
  range: "all",
  modelFilter: "all",
  selectedCid: null,
  quotaScope: "weekly", // "weekly" | "5h" | "cycle"
  heatmapMetric: "tokens",
  heatmapPinnedRight: true,
  heatmapScrollLeft: null,
  modelSort: { key: "tokens", dir: "desc" },
  taskMode: "roots",
  expandedRoots: new Set(),
  reqQuery: { filter: "all", search: "", page: 1 },
  liveEnabled: true,
  pollingInFlight: false,
  pollTimer: null,
  revision: null,
  snapshot: null,
  tasksData: null,
  requestsData: null,
  errorsData: null,
  isNarrow: window.innerWidth < 680,
  lastToastTimer: null,
  connected: false,
  isRefreshing: false,
  hasRenderedOnce: false,
  sliderState: new Map(), // containerKey -> { x, w }
};

const app = new App({ name: "Antigravity Pulse", version: "1.1.0" }, {});

// ---------------- Toast & Tooltip ----------------

function showToast(msg) {
  const el = document.getElementById("toast");
  if (!el) return;
  el.textContent = msg;
  el.classList.add("is-visible");
  clearTimeout(state.lastToastTimer);
  state.lastToastTimer = setTimeout(() => el.classList.remove("is-visible"), 2400);
}

function initTooltip() {
  const tip = document.getElementById("tooltip");
  if (!tip) return;
  document.addEventListener("mousemove", (ev) => {
    const target = ev.target?.closest?.("[data-tip]");
    if (!target) {
      tip.classList.remove("is-visible");
      return;
    }
    const raw = target.getAttribute("data-tip");
    if (!raw) {
      tip.classList.remove("is-visible");
      return;
    }
    if (tip.innerHTML !== raw) tip.innerHTML = raw;
    tip.classList.add("is-visible");
    const pad = 12;
    const rect = tip.getBoundingClientRect();
    let x = ev.clientX + 14;
    let y = ev.clientY + 14;
    if (x + rect.width > window.innerWidth - pad) {
      x = Math.max(pad, ev.clientX - rect.width - 14);
    }
    if (y + rect.height > window.innerHeight - pad) {
      y = Math.max(pad, ev.clientY - rect.height - 14);
    }
    tip.style.left = `${x}px`;
    tip.style.top = `${y}px`;
  });
  document.addEventListener("mouseleave", () => tip.classList.remove("is-visible"));
}

// ---------------- Theme Sync ----------------

function applyHostContext(ctx) {
  if (ctx) {
    if (ctx.theme) {
      applyDocumentTheme(ctx.theme);
      document.documentElement.setAttribute("data-theme", ctx.theme);
    }
    if (ctx.styles?.variables) {
      applyHostStyleVariables(ctx.styles.variables);
    }
  }
  document.documentElement.classList.add("theme-ready");
}

// ---------------- Server Calls (Single-Flight Safe) ----------------

async function callTool(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  return res?.structuredContent ?? null;
}

async function fetchSnapshot(force = false, animate = false) {
  if (state.pollingInFlight) return;
  state.pollingInFlight = true;
  if (force) {
    state.isRefreshing = true;
    document.querySelector('[data-action="refresh"]')?.classList.add("is-spinning");
  }
  try {
    const data = await callTool("pulse_get_snapshot", {
      range: state.range,
      model: state.modelFilter,
      conversationId: state.selectedCid || undefined,
      sinceRevision: force ? undefined : state.revision || undefined,
      forceLive: force || undefined,
    });
    if (!data) return;
    if (data.unchanged) {
      updateLiveBadge(data.inflightCount || 0);
      return;
    }
    const isBackgroundUpdate = !force && state.hasRenderedOnce;
    state.snapshot = data;
    state.revision = data.revision;
    if (!state.selectedCid && data.latestSession?.cid) {
      state.selectedCid = data.latestSession.cid;
    }
    if (!force && (state.tab === "pricing" || state.tab === "settings")) {
      updateLiveBadge(data.inflightCount || 0, true);
      return;
    }
    render({ animate: animate || !state.hasRenderedOnce, flashUpdate: isBackgroundUpdate });
    if (state.tab === "tasks") fetchTasks(false);
    if (state.tab === "requests") fetchRequests(false);
    if (state.tab === "errors") fetchErrors(false);
  } catch (err) {
    if (force) showToast(`刷新失败: ${err?.message || err}`);
  } finally {
    state.pollingInFlight = false;
    state.isRefreshing = false;
    document.querySelector('[data-action="refresh"]')?.classList.remove("is-spinning");
  }
}

async function fetchTasks(animate = true) {
  try {
    const data = await callTool("pulse_get_tasks", { range: state.range });
    if (data) {
      state.tasksData = data;
      if (state.expandedRoots.size === 0 && data.roots?.[0]) {
        state.expandedRoots.add(data.roots[0].rootId);
      }
      render({ animate });
    }
  } catch {}
}

async function fetchRequests(animate = true) {
  try {
    const data = await callTool("pulse_get_requests", {
      range: state.range,
      model: state.modelFilter,
      filter: state.reqQuery.filter,
      search: state.reqQuery.search || undefined,
      page: state.reqQuery.page,
      pageSize: 40,
    });
    if (data) {
      state.requestsData = data;
      render({ animate });
    }
  } catch {}
}

async function fetchErrors(animate = true) {
  try {
    const [errPage, anomPage] = await Promise.all([
      callTool("pulse_get_requests", {
        range: state.range,
        model: state.modelFilter,
        filter: "error",
        page: 1,
        pageSize: 50,
      }),
      callTool("pulse_get_requests", {
        range: state.range,
        model: state.modelFilter,
        filter: "anomaly",
        page: 1,
        pageSize: 50,
      }),
    ]);
    state.errorsData = {
      errors: errPage?.items || [],
      stopErrors: errPage?.stopErrors || [],
      anomalies: anomPage?.items || [],
    };
    render({ animate });
  } catch {}
}

async function saveSettings(patch, toastMsg = "设置已保存并重新计算") {
  try {
    const res = await callTool("pulse_update_settings", { action: "save", settings: patch });
    if (res?.snapshot) {
      state.snapshot = res.snapshot;
      state.revision = res.snapshot.revision;
      restartPollTimer();
      render({ animate: false });
    }
    showToast(toastMsg);
  } catch (err) {
    showToast(`保存失败: ${err?.message || err}`);
  }
}

function updateLiveBadge(inflightCount, flash = false) {
  const dot = document.querySelector(".brand-dot");
  const chip = document.querySelector(".status-chip");
  if (dot) {
    dot.classList.toggle("live", state.liveEnabled);
    dot.classList.toggle("idle", !state.liveEnabled);
  }
  if (chip) {
    chip.classList.toggle("running", inflightCount > 0);
    chip.textContent = inflightCount > 0 ? `${inflightCount} 运行中` : "实时就绪";
    if (flash) {
      chip.classList.remove("just-updated");
      void chip.offsetWidth;
      chip.classList.add("just-updated");
    }
  }
}

function restartPollTimer() {
  if (state.pollTimer) {
    clearInterval(state.pollTimer);
    state.pollTimer = null;
  }
  const interval = Number(state.snapshot?.settings?.pollIntervalMs ?? 2500);
  if (!state.liveEnabled || interval <= 0) return;
  state.pollTimer = setInterval(() => {
    if (document.visibilityState === "visible" && state.connected) {
      fetchSnapshot(false);
    }
  }, Math.max(1500, interval));
}

// ---------------- Pure SVG Chart Renderers ----------------

function renderSparkline(values, color = "var(--accent)") {
  if (!values || values.length < 2) return "";
  const w = 180;
  const h = 28;
  const max = Math.max(...values, 1e-6);
  const step = w / (values.length - 1);
  const pts = values.map((v, i) => {
    const x = i * step;
    const y = h - 3 - (v / max) * (h - 7);
    return [Number(x.toFixed(1)), Number(y.toFixed(1))];
  });
  const lineD = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p[0]},${p[1]}`).join(" ");
  const areaD = `${lineD} L${w},${h} L0,${h} Z`;
  return `
    <svg class="spark-svg" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true">
      <path d="${areaD}" fill="${color}" fill-opacity="0.12"></path>
      <path d="${lineD}" fill="none" stroke="${color}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"></path>
    </svg>
  `;
}

function getHeatmapMetricMeta(days, metric, settings) {
  const palettePrefix = metric === "cost" ? "--heat-cost" : metric === "requests" ? "--heat-req" : "--heat";
  const accentColor =
    metric === "cost" ? "var(--green)" : metric === "requests" ? "var(--purple)" : "var(--accent)";
  const metricLabel = metric === "cost" ? "折合费用" : metric === "requests" ? "请求次数" : "Token 消耗";

  const vals = days.map((d) => (metric === "cost" ? d.cost : metric === "requests" ? d.requests : d.tokens));
  const nonZero = vals.filter((v) => v > 0).sort((a, b) => a - b);
  const n = nonZero.length;
  const q1 = n ? nonZero[Math.floor((n - 1) * 0.25)] : 0;
  const q2 = n ? nonZero[Math.floor((n - 1) * 0.5)] : 0;
  const q3 = n ? nonZero[Math.floor((n - 1) * 0.85)] : 0;

  let sum = 0;
  let peakVal = 0;
  let peakDate = "";
  for (let i = 0; i < days.length; i++) {
    const v = vals[i];
    sum += v;
    if (v > peakVal) {
      peakVal = v;
      peakDate = days[i].date;
    }
  }

  const fmtVal = (v) =>
    metric === "cost"
      ? fmtCost(v, settings)
      : metric === "requests"
        ? `${fmtInt(v)} 次`
        : fmtTokens(v, 2, settings);

  const levelOf = (v) => {
    if (v <= 0) return 0;
    if (n < 4) return v >= peakVal ? 4 : v >= peakVal * 0.5 ? 3 : 2;
    if (v <= q1) return 1;
    if (v <= q2) return 2;
    if (v <= q3) return 3;
    return 4;
  };

  const fillOf = (lvl) => (lvl === 0 ? "var(--heat-0)" : `var(${palettePrefix}-${lvl})`);

  return {
    metricLabel,
    accentColor,
    vals,
    activeDays: n,
    sumStr: fmtVal(sum),
    peakStr: peakVal > 0 ? fmtVal(peakVal) : "--",
    peakDateShort: peakDate ? peakDate.slice(5) : "",
    levelOf,
    fillOf,
    buildTip(d) {
      const tokLine = `Token: ${fmtTokens(d.tokens, 2, settings)}`;
      const reqLine = `请求: ${fmtInt(d.requests)} 次`;
      const costLine = `费用: ${fmtCost(d.cost, settings)}`;
      const dayEq = d.tokens > 0 ? describeTokenScale(d.tokens) : null;
      const eqLine = dayEq ? `<br/><span style="color:var(--fg-secondary)">相当于 ${dayEq.headline}（约 ${dayEq.charsText}）</span>` : "";
      const lines =
        metric === "cost"
          ? [`<strong style="color:var(--green)">${costLine}</strong>`, tokLine, reqLine]
          : metric === "requests"
            ? [`<strong style="color:var(--purple)">${reqLine}</strong>`, tokLine, costLine]
            : [`<strong style="color:var(--accent)">${tokLine}</strong>`, reqLine, costLine];
      return `<strong>${d.date}</strong><br/>${lines.join("<br/>")}<br/>缓存命中: ${d.cacheHitRate}%${eqLine}`;
    },
  };
}

function renderHeatmap(days, metric, settings) {
  if (!days || days.length === 0) return `<div class="empty-state">暂无历史用量数据</div>`;

  const hm = getHeatmapMetricMeta(days, metric, settings);
  const cell = 11;
  const gap = 3;
  const pitch = cell + gap;
  const weeks = Math.ceil(days.length / 7);
  const width = weeks * pitch + 4;
  const height = 7 * pitch + 20;

  let rects = "";
  let monthLabels = "";
  let lastMonth = "";
  const labelPositions = [];

  for (let i = 0; i < days.length; i++) {
    const d = days[i];
    const col = Math.floor(i / 7);
    const row = i % 7;
    const x = col * pitch + 2;
    const y = row * pitch + 2;
    const lvl = hm.levelOf(hm.vals[i]);
    const tip = esc(hm.buildTip(d));

    rects += `<rect class="heat-cell" data-day-idx="${i}" x="${x}" y="${y}" width="${cell}" height="${cell}" rx="2.5" style="fill:${hm.fillOf(lvl)}" data-tip="${tip}"></rect>`;

    if (row === 0) {
      const mKey = d.date.slice(0, 7);
      if (mKey !== lastMonth) {
        lastMonth = mKey;
        const shortM = `${d.date.slice(5, 7)}/${d.date.slice(8, 10)}`;
        if (labelPositions.length === 0 || x - labelPositions[labelPositions.length - 1] >= 44) {
          labelPositions.push(x);
          monthLabels += `<text x="${x}" y="${7 * pitch + 15}" fill="var(--fg-muted)" font-size="10">${shortM}</text>`;
        }
      }
    }
  }

  return `
    <div class="heatmap-wrap" id="heatmap-scroll">
      <svg class="heatmap-svg" viewBox="0 0 ${width} ${height}" role="img" aria-label="53周用量热力图">
        ${rects}
        ${monthLabels}
      </svg>
    </div>
    <div class="heatmap-legend">
      <span class="heatmap-summary num" id="heatmap-summary">
        <span class="heatmap-metric-pill"><i class="model-dot" style="background:${hm.accentColor}"></i>${hm.metricLabel}</span>
        <span>活跃 <strong>${hm.activeDays}</strong> 天</span>
        <span>合计 <strong>${esc(hm.sumStr)}</strong></span>
        ${hm.peakDateShort ? `<span>峰值 <strong>${esc(hm.peakStr)}</strong> (${hm.peakDateShort})</span>` : ""}
      </span>
      <span class="heat-scale num" id="heatmap-scale">
        <span>少</span>
        <i class="heat-swatch" data-swatch="0" style="background:${hm.fillOf(0)}"></i>
        <i class="heat-swatch" data-swatch="1" style="background:${hm.fillOf(1)}"></i>
        <i class="heat-swatch" data-swatch="2" style="background:${hm.fillOf(2)}"></i>
        <i class="heat-swatch" data-swatch="3" style="background:${hm.fillOf(3)}"></i>
        <i class="heat-swatch" data-swatch="4" style="background:${hm.fillOf(4)}"></i>
        <span id="heatmap-scale-max">多${hm.peakDateShort ? ` (${esc(hm.peakStr)})` : ""}</span>
      </span>
    </div>
  `;
}

function updateHeatmapInPlace(metric) {
  const snap = state.snapshot;
  const days = snap?.heatmap;
  const wrap = document.getElementById("heatmap-scroll");
  if (!days || !wrap) {
    render({ animate: false });
    return;
  }
  const hm = getHeatmapMetricMeta(days, metric, snap.settings);

  // 1. Update segmented toggle buttons + glide slider smoothly
  const seg = document.querySelector('[data-slider-key="heatmap-metric"]');
  if (seg) {
    seg.querySelectorAll(".seg-btn").forEach((b) => {
      b.classList.toggle("active", b.getAttribute("data-val") === metric);
    });
    const activeBtn = seg.querySelector(".seg-btn.active");
    const slider = seg.querySelector(".seg-slider");
    if (activeBtn && slider) {
      slider.style.transition = "";
      slider.style.width = `${activeBtn.offsetWidth}px`;
      slider.style.transform = `translateX(${activeBtn.offsetLeft}px)`;
      state.sliderState.set("heatmap-metric", { x: activeBtn.offsetLeft, w: activeBtn.offsetWidth });
    }
  }

  // 2. Smoothly morph every SVG heatmap cell color & tooltip in-place
  wrap.querySelectorAll(".heat-cell").forEach((rect) => {
    const idx = Number(rect.getAttribute("data-day-idx"));
    const d = days[idx];
    if (!d) return;
    const lvl = hm.levelOf(hm.vals[idx]);
    rect.style.fill = hm.fillOf(lvl);
    rect.setAttribute("data-tip", hm.buildTip(d));
  });

  // 3. Update legend summary & swatch palette smoothly in-place
  const sumEl = document.getElementById("heatmap-summary");
  if (sumEl) {
    sumEl.innerHTML = `
      <span class="heatmap-metric-pill"><i class="model-dot" style="background:${hm.accentColor}"></i>${hm.metricLabel}</span>
      <span>活跃 <strong>${hm.activeDays}</strong> 天</span>
      <span>合计 <strong>${esc(hm.sumStr)}</strong></span>
      ${hm.peakDateShort ? `<span>峰值 <strong>${esc(hm.peakStr)}</strong> (${hm.peakDateShort})</span>` : ""}
    `;
  }
  const scaleEl = document.getElementById("heatmap-scale");
  if (scaleEl) {
    scaleEl.querySelectorAll("[data-swatch]").forEach((sw) => {
      const lvl = Number(sw.getAttribute("data-swatch"));
      sw.style.background = hm.fillOf(lvl);
    });
    const maxEl = document.getElementById("heatmap-scale-max");
    if (maxEl) maxEl.textContent = `多${hm.peakDateShort ? ` (${hm.peakStr})` : ""}`;
  }
}

function polar(cx, cy, radius, angle) {
  return [cx + radius * Math.cos(angle), cy + radius * Math.sin(angle)];
}

/**
 * Build a crisp rounded annular sector SVG path (matching the 2.5px rounded-rect
 * aesthetic of the heatmap & health timeline). Narrow slices stay slim radial arcs
 * instead of collapsing into circular beads.
 */
function buildRoundedArcPath(cx, cy, rIn, rOut, a0, a1, gapPx = 2.2) {
  const halfGapOut = (gapPx / 2) / rOut;
  const halfGapIn = (gapPx / 2) / rIn;
  const oa0 = a0 + halfGapOut;
  const oa1 = a1 - halfGapOut;
  const ia0 = a0 + halfGapIn;
  const ia1 = a1 - halfGapIn;

  const outSpan = oa1 - oa0;
  const inSpan = ia1 - ia0;
  if (outSpan <= 0.005 || inSpan <= 0.005) return "";

  const thickness = rOut - rIn;
  const cr = Math.max(
    0.4,
    Math.min(2.6, thickness * 0.32, outSpan * rOut * 0.32, inSpan * rIn * 0.32)
  );
  const crOut = cr / rOut;
  const crIn = cr / rIn;

  const [p1x, p1y] = polar(cx, cy, rOut, oa0 + crOut);
  const [p2x, p2y] = polar(cx, cy, rOut, oa1 - crOut);
  const [cOutEndX, cOutEndY] = polar(cx, cy, rOut, oa1);
  const [p3x, p3y] = polar(cx, cy, rOut - cr, oa1);

  const [p4x, p4y] = polar(cx, cy, rIn + cr, ia1);
  const [cInEndX, cInEndY] = polar(cx, cy, rIn, ia1);
  const [p5x, p5y] = polar(cx, cy, rIn, ia1 - crIn);

  const [p6x, p6y] = polar(cx, cy, rIn, ia0 + crIn);
  const [cInStartX, cInStartY] = polar(cx, cy, rIn, ia0);
  const [p7x, p7y] = polar(cx, cy, rIn + cr, ia0);

  const [p8x, p8y] = polar(cx, cy, rOut - cr, oa0);
  const [cOutStartX, cOutStartY] = polar(cx, cy, rOut, oa0);

  const largeOut = oa1 - oa0 - 2 * crOut > Math.PI ? 1 : 0;
  const largeIn = ia1 - ia0 - 2 * crIn > Math.PI ? 1 : 0;
  const f = (n) => n.toFixed(2);

  return [
    `M ${f(p1x)} ${f(p1y)}`,
    `A ${f(rOut)} ${f(rOut)} 0 ${largeOut} 1 ${f(p2x)} ${f(p2y)}`,
    `Q ${f(cOutEndX)} ${f(cOutEndY)} ${f(p3x)} ${f(p3y)}`,
    `L ${f(p4x)} ${f(p4y)}`,
    `Q ${f(cInEndX)} ${f(cInEndY)} ${f(p5x)} ${f(p5y)}`,
    `A ${f(rIn)} ${f(rIn)} 0 ${largeIn} 0 ${f(p6x)} ${f(p6y)}`,
    `Q ${f(cInStartX)} ${f(cInStartY)} ${f(p7x)} ${f(p7y)}`,
    `L ${f(p8x)} ${f(p8y)}`,
    `Q ${f(cOutStartX)} ${f(cOutStartY)} ${f(p1x)} ${f(p1y)}`,
    "Z",
  ].join(" ");
}

function renderDonut(models, valueKey, centerVal, centerLabel, settings) {
  const size = 138;
  const cx = size / 2;
  const cy = size / 2;
  const rOut = 60.5;
  const rIn = 49.5;
  const rMid = (rOut + rIn) / 2;
  const fullAngle = Math.PI * 2;
  const activeModels = models.filter((m) => Number(m[valueKey] || 0) > 0);
  const total = activeModels.reduce((s, m) => s + Number(m[valueKey] || 0), 0);

  let segs = "";
  if (total > 0 && activeModels.length === 1) {
    const m = activeModels[0];
    const val = Number(m[valueKey] || 0);
    const valStr = valueKey === "costUsd" ? fmtCost(val, settings) : fmtTokens(val, 2, settings);
    const tip = esc(`<strong>${m.label}</strong><br/>${valStr} (100%)`);
    segs = `<circle class="donut-seg" cx="${cx}" cy="${cy}" r="${rMid}" fill="none" stroke="${m.color}" stroke-width="${rOut - rIn}" data-tip="${tip}"></circle>`;
  } else if (total > 0 && activeModels.length > 1) {
    // Keep thin slices as slim radial arcs (min ~4.2px arc including gap), preserving true proportion of main slice
    const gapPx = 2.2;
    const minAngle = (gapPx + 2.4) / rIn;

    const slices = activeModels.map((m) => {
      const val = Number(m[valueKey] || 0);
      const frac = val / total;
      return { m, val, frac, angle: frac * fullAngle, locked: false };
    });

    let deficit = 0;
    let surplus = 0;
    for (const s of slices) {
      if (s.angle < minAngle) {
        deficit += minAngle - s.angle;
        s.angle = minAngle;
        s.locked = true;
      } else {
        surplus += s.angle - minAngle;
      }
    }
    if (deficit > 0 && surplus > 0) {
      for (const s of slices) {
        if (!s.locked) {
          s.angle = Math.max(minAngle, s.angle - deficit * ((s.angle - minAngle) / surplus));
        }
      }
    }

    const angleSum = slices.reduce((acc, s) => acc + s.angle, 0);
    const norm = angleSum > 0 ? fullAngle / angleSum : 1;

    let cursor = -Math.PI / 2;
    for (const s of slices) {
      const span = s.angle * norm;
      const d = buildRoundedArcPath(cx, cy, rIn, rOut, cursor, cursor + span, gapPx);
      if (d) {
        const pct = (s.frac * 100).toFixed(1);
        const valStr = valueKey === "costUsd" ? fmtCost(s.val, settings) : fmtTokens(s.val, 2, settings);
        const tip = esc(`<strong>${s.m.label}</strong><br/>${valStr} (${pct}%)`);
        segs += `<path class="donut-seg" d="${d}" fill="${s.m.color}" data-tip="${tip}"></path>`;
      }
      cursor += span;
    }
  }

  return `
    <div class="donut-box">
      <svg class="donut-svg" viewBox="0 0 ${size} ${size}" role="img" aria-label="${esc(centerLabel)}">
        <circle class="donut-track" cx="${cx}" cy="${cy}" r="${rMid}"></circle>
        <g class="donut-ring">${segs}</g>
        <text x="${cx}" y="${cy - 1}" text-anchor="middle" class="donut-center-val num">${esc(centerVal)}</text>
        <text x="${cx}" y="${cy + 15}" text-anchor="middle" class="donut-center-lbl">${esc(centerLabel)}</text>
      </svg>
    </div>
  `;
}

// ---------------- Section Renderers ----------------

function renderSessionSwitcher(snap, showDashboardSwitch) {
  const ls = snap.latestSession;
  const s = snap.settings;
  const sessionOptions = (snap.recentSessions || [])
    .map((item) => {
      const sel = item.cid === ls?.cid ? "selected" : "";
      const prefix = item.isRunning ? "[运行中] " : item.depth > 0 ? "└ " : "";
      const label = `${prefix}${item.title.slice(0, 26)} (${fmtTokens(item.tokens, 1, s)})`;
      return `<option value="${esc(item.cid)}" ${sel}>${esc(label)}</option>`;
    })
    .join("");

  return `
    <div class="filter-bar">
      <select class="select-pill" data-action="select-session" style="flex:1 1 160px;width:100%">
        ${sessionOptions || `<option value="">暂无会话</option>`}
      </select>
      ${
        showDashboardSwitch
          ? `<button class="btn primary sm" data-action="switch-surface" data-val="dashboard">
              <span>完整看板</span>${icon("arrowRight", "sm")}
            </button>`
          : ""
      }
    </div>
  `;
}

function renderMonitorContent(snap, compactMode) {
  const ls = snap.latestSession;
  const ctx = ls?.context;
  const k = snap.kpi;
  const s = snap.settings;
  const sub = snap.subscription;
  const rw = snap.rollingWindows;

  const latestTpsStr = ls?.lastStepTps ? `${ls.lastStepTps} tok/s` : k.avgTps ? `${k.avgTps} tok/s` : "待采样";
  const latestModelShort = ctx?.modelShort || ls?.cid?.slice(0, 8) || "--";
  const durStr = ls?.lastStepDurationMs ? fmtDuration(ls.lastStepDurationMs) : fmtDuration(k.avgDurationMs);
  const avgDurStr = ls?.avgDurationMs
    ? `均值 ${fmtDuration(ls.avgDurationMs)}`
    : k.timedCount > 0
      ? `全局均值 ${fmtDuration(k.avgDurationMs)}`
      : "由 Hooks 自动采集";
  const avgTpsStr = ls?.avgTps ? `${ls.avgTps} tok/s` : k.avgTps ? `${k.avgTps} tok/s` : "--";
  const avgTpsSub =
    ls?.timedSteps > 0
      ? `有效 ${ls.timedSteps}/${ls.steps} 步`
      : k.timedCount > 0
        ? `全局有效 ${k.timedCount} 步`
        : "等待新调用采样";

  const stepCostStr = ls ? fmtCost(ls.lastStepCostUsd, s, 3) : "--";
  const cumCostSub = ls
    ? `本会话 ${fmtCost(ls.sessionCostUsd, s)} · 总 ${fmtCost(k.allTimeCostUsd, s)}`
    : `总计 ${fmtCost(k.allTimeCostUsd, s)}`;

  const kpiCardsHtml = `
    <div class="monitor-grid">
      <div class="mini-kpi">
        <div class="mini-kpi-top"><span>输出速度</span>${icon("zap", "sm muted")}</div>
        <div class="mini-kpi-val cyan num">${esc(latestTpsStr)}</div>
        <div class="mini-kpi-sub">${esc(latestModelShort)}</div>
      </div>
      <div class="mini-kpi">
        <div class="mini-kpi-top"><span>请求耗时</span>${icon("clock", "sm muted")}</div>
        <div class="mini-kpi-val num">${esc(durStr)}</div>
        <div class="mini-kpi-sub">${esc(avgDurStr)}</div>
      </div>
      <div class="mini-kpi">
        <div class="mini-kpi-top"><span>平均速度</span>${icon("activity", "sm muted")}</div>
        <div class="mini-kpi-val green num">${esc(avgTpsStr)}</div>
        <div class="mini-kpi-sub">${esc(avgTpsSub)}</div>
      </div>
      <div class="mini-kpi">
        <div class="mini-kpi-top"><span>本次费用</span>${icon("coins", "sm muted")}</div>
        <div class="mini-kpi-val num">${esc(stepCostStr)}</div>
        <div class="mini-kpi-sub">${esc(cumCostSub)}</div>
      </div>
    </div>
  `;

  let ctxCardHtml = `<div class="card"><div class="empty-state">暂无可分析的对话上下文</div></div>`;
  if (ctx) {
    const barSegs = ctx.categories
      .filter((c) => c.tokens > 0)
      .map((c) => {
        const wPct = ctx.contextTokens > 0 ? (c.tokens / ctx.contextTokens) * 100 : 0;
        const tip = esc(`<strong>${c.label}</strong><br/>${fmtTokens(c.tokens, 2, s)} (${fmtInt(c.tokens)} tokens · ${c.percent}%)`);
        return `<div class="ctx-seg" style="width:${wPct.toFixed(2)}%;background:${c.color}" data-tip="${tip}"></div>`;
      })
      .join("");

    const catItems = ctx.categories
      .map(
        (c) => `
        <div class="ctx-item">
          <div class="ctx-item-left">
            <span class="ctx-sq" style="background:${c.color}"></span>
            <span>${esc(c.label)}</span>
          </div>
          <span class="ctx-item-val num">${esc(fmtCtx(c.tokens, s))}</span>
        </div>
      `
      )
      .join("");

    const ctxEquiv = describeTokenScale(ctx.contextTokens);
    const pctBadgeCls = ctx.usagePercent >= 85 ? "err" : ctx.usagePercent >= 65 ? "warn" : "info";
    ctxCardHtml = `
      <div class="card">
        <div class="card-head">
          <div class="card-title">
            ${icon("layers", "sm muted")}
            <span>上下文窗口</span>
            <span class="badge ${pctBadgeCls} num">${ctx.usagePercent}%</span>
            <span class="badge ok num">缓存 ${ctx.cacheHitRate}%</span>
            ${ctx.checkpointCount > 0 ? `<span class="badge neutral num">压缩 ${ctx.checkpointCount}次</span>` : ""}
          </div>
          <div class="card-sub num">${fmtCtx(ctx.contextTokens, s)} / ${fmtCtx(ctx.windowLimit, s)}</div>
        </div>
        <div class="ctx-bar">${barSegs}</div>
        <div class="ctx-list">${catItems}</div>
        ${
          ctxEquiv
            ? `<div class="ctx-equiv" data-tip="${ctxEquiv.tip}">
                <span style="display:inline-flex;align-items:center;gap:5px">${icon("bookOpen", "sm muted")}<span>本会话上下文相当于 <strong>${esc(ctxEquiv.headline)}</strong></span></span>
                <span class="num" style="font-size:10.5px;color:var(--fg-muted)">约 ${esc(ctxEquiv.charsText)}</span>
              </div>`
            : ""
        }
        <div class="note-box">
          总上下文 (${fmtInt(ctx.contextTokens)} tokens) 为 API 实测精确值；各分类基于本地 ${ctx.usedFullTranscript ? "完整对话日志" : "精简日志"} 占比归一化拆解。
        </div>
      </div>
    `;
  }

  const renderWindowRow = (title, w, isClaude = false) => {
    const isOver = w.exceededUsd > 0;
    const isCapped = Boolean(w.cappedByWeekly);
    const effUsd = isCapped ? w.effectiveRemainingUsd : w.remainingUsd;
    const effPct = isCapped ? w.effectiveRemainingPct : w.remainingPct;
    const fillCls = isOver
      ? "danger"
      : effPct <= 15
        ? "danger"
        : effPct <= 35
          ? "warn"
          : isClaude
            ? "claude"
            : "roi";
    const fillPct = isOver ? 100 : Math.max(effPct > 0 ? 2 : 0, effPct);
    const ghostBar = isCapped
      ? `<div class="bar-fill-ghost ${isClaude ? "claude" : ""}" style="width:${Math.max(2, w.rawRemainingPct)}%"></div>`
      : "";
    const metricText = isOver
      ? `已用 ${fmtCost(w.costUsd, s)} / 参考 ${fmtCost(w.budgetUsd, s)}`
      : isCapped
        ? `实剩 ${fmtCost(effUsd, s)}（受周限 · 桶 ${w.rawRemainingPct}%）`
        : `剩 ${fmtCost(effUsd, s)} / ${fmtCost(w.budgetUsd, s)}`;
    const rightText = isOver
      ? `超参考 +${fmtCost(w.exceededUsd, s)} · ${fmtResetCountdown(w)}`
      : isCapped
        ? `${fmtResetCountdown(w)} · 实剩 ${effPct}%`
        : `${fmtResetCountdown(w)} · 剩 ${effPct}%`;
    const tip = isCapped
      ? esc(
          `<strong>${title}（受周限剩余封顶）</strong><br/>5h 窗口本身剩余: ${fmtCost(w.rawRemainingUsd, s)} (${w.rawRemainingPct}%)<br/>周限当前仅剩: <strong>${fmtCost(w.weeklyCapRemainingUsd, s)}</strong> (${w.weeklyCapRemainingPct}%)<br/>当前 5h 实际可用上限: <strong>${fmtCost(effUsd, s)}</strong>`
        )
      : "";
    return `
      <div ${tip ? `data-tip="${tip}"` : ""}>
        <div class="window-row-head">
          <div>
            <span class="window-name">${esc(title)}</span>
            <span class="window-metric num">· ${esc(metricText)}</span>
          </div>
          <div class="window-right num">${esc(rightText)}</div>
        </div>
        <div class="bar-track">
          ${ghostBar}
          <div class="bar-fill ${fillCls}" style="width:${fillPct}%"></div>
        </div>
      </div>
    `;
  };

  const cal = snap.quotaCalibration;
  const quotaHintsHtml = (snap.quotaHints || []).length
    ? `<div class="note-box">
        <strong>当前生效的官方低配额提示：</strong>
        ${snap.quotaHints
          .map(
            (q) =>
              `<span class="badge warn" style="margin-left:4px;margin-top:4px">${esc(q.modelLabel)} 剩余 ${q.remainingPct}% (${esc(fmtTimeShort(q.resetsAtMs))} 重置)</span>`
          )
          .join("")}
      </div>`
    : `<div class="note-box">
        双池独立推算：Gemini 周限 ≈ ${fmtCost(cal.gemini7dCapUsd, s, 0)} (5h ≈ ${fmtCost(cal.gemini5hCapUsd, s, 0)}) · Claude &amp; GPT 周限 ≈ ${fmtCost(cal.claude7dCapUsd, s, 0)} (5h ≈ ${fmtCost(cal.claude5hCapUsd, s, 0)})，可在「价格与订阅」同步 View Usage 校准。
      </div>`;

  const roiHtml = sub?.enabled
    ? `
      <div class="roi-banner">
        <div style="min-width:0">
          <div style="font-size:12px;color:var(--fg-secondary);font-weight:500">${esc(sub.planName)} · Gemini 周剩 ${rw.gemini7d.remainingPct}% · Claude/GPT 周剩 ${rw.claude7d.remainingPct}%</div>
          <div style="font-size:11.5px;color:var(--fg-muted);margin-top:2px">
            距续费 ${sub.cycleRemainingDays} 天 · 已回本 ${sub.roiMultiplier}x · 净省 ${fmtCost(Math.max(0, sub.netSavedUsd), s)}
          </div>
        </div>
        <div class="roi-big num">${sub.roiMultiplier}x</div>
      </div>
    `
    : "";

  const quotaCardHtml = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">${icon("gauge", "sm muted")}<span>双池滚动额度 & 订阅回本</span></div>
        <div class="card-sub">${esc(sub?.tierBadge || "Local")}</div>
      </div>
      ${roiHtml}
      <div class="window-list">
        ${renderWindowRow("周限 (Gemini)", rw.gemini7d, false)}
        ${renderWindowRow("5h (Gemini)", rw.gemini5h, false)}
        ${renderWindowRow("周限 (Claude & GPT)", rw.claude7d, true)}
        ${renderWindowRow("5h (Claude & GPT)", rw.claude5h, true)}
      </div>
      ${quotaHintsHtml}
    </div>
  `;

  if (compactMode) {
    return `${kpiCardsHtml}${ctxCardHtml}${quotaCardHtml}`;
  }
  return `
    ${kpiCardsHtml}
    <div class="two-col">
      <div>${ctxCardHtml}</div>
      <div>${quotaCardHtml}</div>
    </div>
  `;
}

function renderOverviewTab(snap) {
  const k = snap.kpi;
  const s = snap.settings;
  const sub = snap.subscription;
  const models = snap.models || [];
  const perUnitLabel = s.unitFormat === "zh" ? "每百万 Token" : "1M Tokens";

  const kpiHtml = `
    <div class="kpi-grid">
      <div class="kpi-card">
        <div>
          <div class="kpi-label"><span>请求次数</span>${icon("arrows", "sm muted")}</div>
          <div class="kpi-value-row">
            <span class="kpi-value num">${fmtInt(k.requests)}</span>
          </div>
          <div class="kpi-meta">
            <span class="kpi-stat-item"><i class="dot ok"></i>${fmtInt(k.successCount)} 成功</span>
            <span class="kpi-stat-item"><i class="dot err"></i>${fmtInt(k.errorCount)} 错误</span>
            ${k.anomalyCount > 0 ? `<span class="kpi-stat-item"><i class="dot warn"></i>${fmtInt(k.anomalyCount)} 掉缓存</span>` : ""}
          </div>
        </div>
        <div class="spark-wrap">${renderSparkline(snap.sparklines.requests, "var(--accent)")}</div>
      </div>

      <div class="kpi-card">
        <div>
          <div class="kpi-label"><span>累计 Token</span>${icon("layers", "sm muted")}</div>
          <div class="kpi-value-row">
            <span class="kpi-value num">${fmtTokens(k.totalTokens, 2, s)}</span>
          </div>
          <div class="kpi-meta">
            <span>${fmtTokens(k.inputTokens + k.cacheReadTokens, 2, s)} 输入 / ${fmtTokens(k.outputTokens, 2, s)} 输出</span>
            <span class="${hitClass(k.cacheHitRate)}">命中 ${k.cacheHitRate}%</span>
          </div>
          ${(() => {
            const eq = describeTokenScale(k.totalTokens, k.outputTokens);
            return eq
              ? `<div class="kpi-equiv" data-tip="${eq.tip}">
                  ${icon("bookOpen", "sm")}
                  <span>相当于 <strong>${esc(eq.headline)}</strong></span>
                  <span class="kpi-equiv-sub num">约 ${esc(eq.charsText)}</span>
                </div>`
              : "";
          })()}
        </div>
        <div class="spark-wrap">${renderSparkline(snap.sparklines.tokens, "var(--cyan)")}</div>
      </div>

      <div class="kpi-card">
        <div>
          <div class="kpi-label"><span>折合 API 费用</span>${icon("receipt", "sm muted")}</div>
          <div class="kpi-value-row">
            <span class="kpi-value num">${esc(fmtCost(k.costUsd, s))}</span>
            ${fmtCostSub(k.costUsd, s) ? `<span class="kpi-sub-val num">${esc(fmtCostSub(k.costUsd, s))}</span>` : ""}
          </div>
          <div class="kpi-meta">
            <span>单次均价 ${esc(fmtCost(k.avgStepCostUsd, s, 3))}</span>
            <span>缓存省 ${esc(fmtCost(k.cacheSavedUsd, s, 0))}</span>
          </div>
        </div>
        <div class="spark-wrap">${renderSparkline(snap.sparklines.cost, "var(--green)")}</div>
      </div>

      <div class="kpi-card">
        <div>
          <div class="kpi-label">
            <span>${esc(sub?.enabled ? `${sub.planName} 回本` : "生成速度")}</span>
            ${icon(sub?.enabled ? "sparkles" : "zap", "sm muted")}
          </div>
          ${
            sub?.enabled
              ? `
                <div class="kpi-value-row">
                  <span class="kpi-value num" style="color:var(--green)">${sub.roiMultiplier}x</span>
                  <span class="kpi-sub-val num">${esc(fmtUsd(sub.monthlyUsd, 0))}/月</span>
                </div>
                <div class="kpi-meta">
                  <span>净省 ${esc(fmtCost(Math.max(0, sub.netSavedUsd), s, 0))}</span>
                  <span>约 ${((sub.effectiveDiscountPct || 0) / 10).toFixed(1)} 折</span>
                </div>
              `
              : `
                <div class="kpi-value-row">
                  <span class="kpi-value num">${k.avgTps ? `${k.avgTps}` : "--"}</span>
                  <span class="kpi-sub-val">tok/s</span>
                </div>
                <div class="kpi-meta"><span>峰值 ${k.peakTps ? `${k.peakTps} tok/s` : "--"} · 采样 ${k.timedCount} 步</span></div>
              `
          }
        </div>
        <div style="margin-top:8px">
          <div class="bar-track">
            <div class="bar-fill roi" style="width:${Math.min(100, Math.round((sub?.roiMultiplier || 0) * 20))}%"></div>
          </div>
          <div style="font-size:11px;color:var(--fg-muted);margin-top:4px">
            折合实际均价 ${fmtUsd(sub?.actualPerMillionUsd || 0, 3)} / ${perUnitLabel}
          </div>
        </div>
      </div>
    </div>
  `;

  // Dual Isolated Quota Pools Card (Gemini Pool vs Claude & GPT Pool)
  const pools = snap.quotaPools;
  const cal = snap.quotaCalibration;
  let subQuotaCard = "";
  if (sub?.enabled && pools) {
    const scope = state.quotaScope || "weekly"; // "weekly" | "5h" | "cycle"
    const scopeLabel = scope === "5h" ? "5h 剩余" : scope === "cycle" ? "本周期推算剩余" : "本周剩余";

    const renderPoolPanel = (poolData, isClaude) => {
      const w5 = poolData.win5h;
      const w7 = poolData.win7d;
      const cyc = poolData.cycle;

      const isCapped5hScope = scope === "5h" && Boolean(w5.cappedByWeekly);
      const focusRemUsd =
        scope === "5h"
          ? (w5.effectiveRemainingUsd ?? w5.remainingUsd)
          : scope === "cycle"
            ? cyc.remainingUsd
            : w7.remainingUsd;
      const focusCapUsd =
        scope === "5h" ? w5.budgetUsd : scope === "cycle" ? cyc.quotaUsd : w7.budgetUsd;
      const focusUsedUsd =
        scope === "5h" ? w5.costUsd : scope === "cycle" ? cyc.usedUsd : w7.costUsd;
      const focusRemPct =
        scope === "5h"
          ? (w5.effectiveRemainingPct ?? w5.remainingPct)
          : scope === "cycle"
            ? cyc.remainingPct
            : w7.remainingPct;
      const focusExcUsd =
        scope === "5h" ? w5.exceededUsd : scope === "cycle" ? cyc.exceededUsd : w7.exceededUsd;
      const focusSource =
        scope === "5h" ? w5.source : scope === "cycle" ? cyc.source : w7.source;

      const tone = focusExcUsd > 0 || focusRemPct <= 15 ? "err" : focusRemPct <= 35 ? "warn" : "ok";

      const renderBar = (label, w) => {
        const isOver = w.exceededUsd > 0;
        const isCapped = Boolean(w.cappedByWeekly);
        const effUsd = isCapped ? w.effectiveRemainingUsd : w.remainingUsd;
        const effPct = isCapped ? w.effectiveRemainingPct : w.remainingPct;
        const barCls = isOver
          ? "danger"
          : effPct <= 15
            ? "danger"
            : effPct <= 35
              ? "warn"
              : isClaude
                ? "claude"
                : "";
        const fillPct = isOver ? 100 : Math.max(effPct > 0 ? 2 : 0, effPct);
        const ghostBar = isCapped
          ? `<div class="bar-fill-ghost ${isClaude ? "claude" : ""}" style="width:${Math.max(2, w.rawRemainingPct)}%"></div>`
          : "";
        const valStr = isOver
          ? `<span style="color:var(--red)">超参考 +${esc(fmtCost(w.exceededUsd, s, 0))}</span>`
          : isCapped
            ? `<span style="color:${effPct <= 15 ? "var(--red)" : "var(--amber)"}">实剩 ${esc(fmtCost(effUsd, s, effUsd < 10 ? 2 : 0))}</span> <span style="color:var(--fg-muted)">(受周限 · 桶 ${w.rawRemainingPct}%)</span>`
            : `剩 ${esc(fmtCost(effUsd, s, effUsd < 10 ? 2 : 0))} <span style="color:var(--fg-muted)">(${effPct}%)</span>`;
        const capTipExtra = isCapped
          ? `<br/><strong style="color:var(--amber)">受周限约束：周限仅剩 ${fmtCost(w.weeklyCapRemainingUsd, s)} (${w.weeklyCapRemainingPct}%)</strong><br/>5h 桶本身剩余: ${fmtCost(w.rawRemainingUsd, s)} (${w.rawRemainingPct}%)<br/>当前 5h 实际可用: <strong>${fmtCost(effUsd, s)}</strong>${w.weeklyResetsEarlier ? `<br/><span style="color:var(--cyan)">提示：周限将早于本 5h 窗口刷新</span>` : ""}`
          : "";
        const tierScaleTip =
          w.capSource === "tier_scaled"
            ? `<br/><span style="color:var(--cyan)">检测到档位变化（约 ${w.tierShiftRatio || ""}x），本池尚无新档位消费，暂按同倍率推算，产生新调用后将自动按官方实时比例精准实测</span>`
            : "";
        const extTip =
          w.externalUsedUsd > 0
            ? `<br/><span style="color:var(--cyan)">账号合计已耗约 ${fmtCost(w.accountUsedUsd, s)}（本机日志 ${fmtCost(w.costUsd, s)} + 其他设备/云端约 ${fmtCost(w.externalUsedUsd, s)}）</span>`
            : "";
        const tip = esc(
          `<strong>${poolData.name} · ${label}</strong><br/>来源: ${quotaSourceTag(w.source, w.tierShiftRatio)}${w.bonusResetAt ? `<br/><strong style="color:var(--cyan)">起于官方额外重置: ${fmtTimeShort(w.bonusResetAt)}</strong>` : ""}${tierScaleTip}<br/>${w.bonusResetAt ? "重置后本机已用" : "本机已用"}: ${fmtCost(w.costUsd, s)} (${fmtTokens(w.tokens, 1, s)})${extTip}<br/>推算满池: ${fmtCost(w.budgetUsd, s)}<br/>${isOver ? `超参考: +${fmtCost(w.exceededUsd, s)}` : `剩余: ${fmtCost(effUsd, s)} (${effPct}%)`}${capTipExtra}<br/>${fmtResetCountdown(w)}`
        );
        const subUsedStr =
          w.externalUsedUsd > 0
            ? `本机 ${fmtTokens(w.tokens, 1, s)} · 实耗 ${esc(fmtCost(w.accountUsedUsd, s, 0))} / ${esc(fmtCost(w.budgetUsd, s, 0))}`
            : `${w.bonusResetAt ? "重置后已用" : "已用"} ${fmtTokens(w.tokens, 1, s)} / ${esc(fmtCost(w.budgetUsd, s, 0))}`;
        return `
          <div data-tip="${tip}">
            <div class="quota-pool-top">
              <span class="quota-pool-label">${label}</span>
              <span class="quota-pool-val num">${valStr}</span>
            </div>
            <div class="bar-track" style="margin:4px 0 3px">
              ${ghostBar}
              <div class="bar-fill ${barCls}" style="width:${fillPct}%"></div>
            </div>
            <div class="quota-pool-sub num">
              <span>${subUsedStr}</span>
              <span>${esc(fmtResetCountdown(w))}</span>
            </div>
          </div>
        `;
      };

      const poolModels = poolData.modelEstimates || [];
      const fullTokList = poolModels.map((me) =>
        me.blendedPerMillionUsd > 0 ? Math.round((focusCapUsd / me.blendedPerMillionUsd) * 1e6) : 0
      );
      const maxFullTok = Math.max(...fullTokList, 1);

      const modelRows = poolModels
        .map((me, idx) => {
          const remTok =
            scope === "5h"
              ? me.fiveHourRemainingTokens
              : scope === "cycle"
                ? me.cycleRemainingTokens
                : me.weeklyRemainingTokens;
          const fullTok = fullTokList[idx];
          const capPct = fullTok > 0 ? Math.max(4, Math.min(100, (fullTok / maxFullTok) * 100)) : 0;
          const remBarPct = remTok > 0 ? Math.max(2.5, Math.min(capPct, (remTok / maxFullTok) * 100)) : 0;
          const noCacheTok =
            scope === "5h"
              ? (me.noCacheFiveHourTokens ?? me.noCacheWeeklyTokens)
              : scope === "cycle"
                ? me.noCacheCycleTokens
                : me.noCacheWeeklyTokens;
          const basisText = me.basis === "observed" ? "按该模型实测均价" : "按全局缓存比例估算";
          const capModelNote = isCapped5hScope
            ? `<br/><span style="color:var(--amber)">已按周限剩余封顶（5h 桶理论可跑 ${fmtTokens(me.rawFiveHourRemainingTokens ?? remTok, 2, s)}）</span>`
            : "";
          const tip = esc(
            `<strong>${me.label}（${poolData.name}）</strong><br/>${scopeLabel}实际约可用: <strong>${fmtTokens(remTok, 2, s)}</strong> / 满池 ${fmtTokens(fullTok, 2, s)} (${focusRemPct}%)${capModelNote}<br/>综合均价: ${fmtUsd(me.blendedPerMillionUsd, 2)} / 百万 (${basisText})<br/>无缓存保底参考: ${fmtTokens(noCacheTok, 2, s)}<br/>本周期该模型已用: ${fmtTokens(me.cycleUsedTokens, 2, s)} (${fmtCost(me.cycleUsedUsd, s)})`
          );
          return `
            <div class="pool-model-row" data-tip="${tip}">
              <div class="pool-model-top">
                <span class="pool-model-left">
                  <span class="model-dot" style="background:${me.color}"></span>
                  <span style="font-weight:500">${esc(me.label)}</span>
                </span>
                <span class="pool-model-right num">
                  <span style="font-weight:700">约 ${fmtTokens(remTok, 1, s)}</span>
                  <span style="font-size:10.5px;color:var(--fg-muted)">${fmtUsd(me.blendedPerMillionUsd, 2)}/M</span>
                </span>
              </div>
              <div class="pool-model-bar-track">
                <div class="pool-model-bar-cap" style="width:${capPct.toFixed(1)}%;background:${me.color}"></div>
                <div class="pool-model-bar-rem" style="width:${remBarPct.toFixed(1)}%;background:${me.color}"></div>
              </div>
            </div>
          `;
        })
        .join("");

      const extraList = poolData.extraResets || [];
      const extraBadge = extraList.length
        ? (() => {
            const tipLines = extraList
              .map(
                (r) =>
                  `<strong>${fmtTimeShort(r.atMs)}</strong> · ${r.source === "auto" ? "自动识别" : "手动记录"}<br/>${r.reason}${r.wiped7dUsd > 0 ? `<br/>周限清零释放: ${fmtCost(r.wiped7dUsd, s)}` : r.wiped5hUsd > 0 ? `<br/>5h 窗口释放: ${fmtCost(r.wiped5hUsd, s)}` : ""}`
              )
              .join("<br/><br/>");
            return `<span class="badge bonus" data-tip="${esc(tipLines)}">额外重置 ×${extraList.length}</span>`;
          })()
        : w5.suspectedBonusReset
          ? `<span class="badge bonus" data-tip="${esc("本轮 5h 实际消耗已明显超过历史满池但未触发低配额告警，疑似发生过官方额外重置或临时放宽。")}">疑似额外重置</span>`
          : "";

      const cycleBonusSub =
        scope === "cycle" && cyc.bonusQuotaUsd > 0
          ? `（含重置赠送 +${esc(fmtCost(cyc.bonusQuotaUsd, s, 0))}）`
          : "";

      const focusWin = scope === "5h" ? w5 : scope === "weekly" ? w7 : null;
      const focusShiftRatio = focusWin?.tierShiftRatio ?? w7.tierShiftRatio ?? null;
      const heroBadgeText =
        focusExcUsd > 0
          ? "超参考"
          : isCapped5hScope
            ? `受周限封顶 · 实剩 ${focusRemPct}%`
            : `${scopeLabel} ${focusRemPct}%`;
      const heroSubText = isCapped5hScope
        ? `5h 桶余 ${esc(fmtCost(w5.rawRemainingUsd, s))} (${w5.rawRemainingPct}%) · 周限仅剩 ${esc(fmtCost(w7.remainingUsd, s))}`
        : focusWin?.externalUsedUsd > 0
          ? `实耗 ${esc(fmtCost(focusWin.accountUsedUsd, s))} (本机 ${esc(fmtCost(focusUsedUsd, s))}) / ${esc(fmtCost(focusCapUsd, s, 0))}`
          : `已用 ${esc(fmtCost(focusUsedUsd, s))} / ${esc(fmtCost(focusCapUsd, s, 0))}${cycleBonusSub}`;

      return `
        <div class="pool-panel">
          <div class="pool-panel-head">
            <div class="pool-panel-title">
              <span class="model-dot" style="background:${poolData.color};width:9px;height:9px"></span>
              <span>${esc(poolData.name)}</span>
              <span class="badge ${focusSource === "live_cli" ? "ok" : focusSource === "tier_scaled" ? "info" : "neutral"}" ${focusSource === "tier_scaled" ? `data-tip="${esc(`剩余比例为官方实时同步，满池额度按同账号档位倍率（约 ${focusShiftRatio || ""}x）暂估，本池产生新调用后自动精准实测`)}"` : ""}>${quotaSourceTag(focusSource, focusShiftRatio)}</span>
              ${extraBadge}
            </div>
            <span class="badge ${tone} num">${heroBadgeText}</span>
          </div>

          <div class="pool-hero-row">
            <div style="display:flex;align-items:baseline;gap:6px;flex-wrap:wrap">
              <span class="pool-hero-val ${tone} num">${focusExcUsd > 0 ? `已超 ${esc(fmtCost(focusExcUsd, s))}` : esc(fmtCost(focusRemUsd, s))}</span>
              ${focusExcUsd <= 0 && fmtCostSub(focusRemUsd, s) ? `<span class="kpi-sub-val num">${esc(fmtCostSub(focusRemUsd, s))}</span>` : ""}
            </div>
            <span class="num" style="font-size:11.5px;color:var(--fg-muted)">${heroSubText}</span>
          </div>

          <div class="pool-bars">
            ${renderBar("周限 (7天)", w7)}
            ${renderBar("5h 限额", w5)}
          </div>

          <div class="pool-models-wrap">
            <div class="pool-models-title">
              <span>${scopeLabel}折合本池各模型可用 Token</span>
              <span>按你的缓存率估算</span>
            </div>
            ${modelRows}
          </div>
        </div>
      `;
    };

    const activeAlerts = (snap.quotaHints || []).length
      ? `<div style="margin-top:10px;display:flex;align-items:center;gap:6px;flex-wrap:wrap;font-size:11.5px;color:var(--fg-muted)">
          <span>当前生效的官方低配额告警：</span>
          ${snap.quotaHints
            .map(
              (q) =>
                `<span class="badge warn">${esc(q.modelLabel)} 剩余 ${q.remainingPct}% (${esc(fmtTimeShort(q.resetsAtMs))} 重置)</span>`
            )
            .join("")}
        </div>`
      : "";

    const extraSummary = (cal?.extraResets || []).length
      ? (() => {
          const latest = cal.extraResets[0];
          const wipedStr = latest.wiped7dUsd > 0 ? `周限清零 ${fmtCost(latest.wiped7dUsd, s)}` : `5h 清零 ${fmtCost(latest.wiped5hUsd, s)}`;
          return ` · 已${latest.source === "auto" ? "自动识别" : "记录"} ${cal.extraResets.length} 次官方额外重置（最近 ${fmtTimeShort(latest.atMs)}，${wipedStr}）`;
        })()
      : "";

    const lm = snap.liveMeta || {};
    const liveNote = lm.liveUsageActive
      ? `已通过 agy usage 自动实时同步官方双池配额（更新于 ${fmtTime(lm.lastUsageSyncAt)}）`
      : `点击右上角「校准」可随时同步 View Usage 或补录额外重置`;

    const calNote = `<div style="margin-top:9px;font-size:11.5px;color:var(--fg-muted)">
      Gemini 池（5h ≈ ${fmtCost(cal.gemini5hCapUsd, s, 0)} · 周限 ≈ ${fmtCost(cal.gemini7dCapUsd, s, 0)}）与 Claude &amp; GPT 池（5h ≈ ${fmtCost(cal.claude5hCapUsd, s, 0)} · 周限 ≈ ${fmtCost(cal.claude7dCapUsd, s, 0)}）独立核算${cal?.totalAnchors > 0 ? ` · 已融合 ${cal.totalAnchors} 条日志官方锚点` : ""}${extraSummary}；${liveNote}。
    </div>`;

    subQuotaCard = `
      <div class="card">
        <div class="card-head">
          <div class="card-title">
            ${icon("gauge", "sm muted")}
            <span>订阅双池剩余额度</span>
            <span class="badge info">${esc(sub.planName)}</span>
            <span class="badge neutral num">${fmtDateShort(sub.cycleStartMs)} ~ ${fmtDateShort(sub.cycleEndMs)} · 剩 ${sub.cycleRemainingDays} 天</span>
          </div>
          <div class="filter-group">
            <div class="seg-switch" data-slider-key="quota-scope">
              <button class="seg-btn ${scope === "weekly" ? "active" : ""}" data-action="quota-scope" data-val="weekly">本周剩余</button>
              <button class="seg-btn ${scope === "5h" ? "active" : ""}" data-action="quota-scope" data-val="5h">5h 剩余</button>
              <button class="seg-btn ${scope === "cycle" ? "active" : ""}" data-action="quota-scope" data-val="cycle">本周期</button>
            </div>
            <button class="btn sm" data-action="set-tab" data-val="pricing">校准</button>
          </div>
        </div>

        <div class="dual-pools-grid">
          ${renderPoolPanel(pools.gemini, false)}
          ${renderPoolPanel(pools.claude, true)}
        </div>
        ${activeAlerts}
        ${calNote}
      </div>
    `;
  }

  const heatmapCard = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">用量热力图</div>
        <div class="seg-switch" data-slider-key="heatmap-metric">
          <button class="seg-btn ${state.heatmapMetric === "tokens" ? "active" : ""}" data-action="heat-metric" data-val="tokens">Token</button>
          <button class="seg-btn ${state.heatmapMetric === "requests" ? "active" : ""}" data-action="heat-metric" data-val="requests">请求</button>
          <button class="seg-btn ${state.heatmapMetric === "cost" ? "active" : ""}" data-action="heat-metric" data-val="cost">费用</button>
        </div>
      </div>
      ${renderHeatmap(snap.heatmap, state.heatmapMetric, s)}
    </div>
  `;

  const healthRows = models
    .slice(0, 8)
    .map((m) => {
      const slotsHtml = (m.healthSlots || [])
        .map((sl) => {
          const tip =
            sl.state === "empty"
              ? "无请求"
              : esc(
                  `<strong>${m.label}</strong><br/>请求: ${sl.count} 次<br/>错误: ${sl.errors} · 掉缓存: ${sl.anomalies}${sl.ts ? `<br/>${fmtTimeShort(sl.ts)}` : ""}`
                );
          return `<div class="health-slot ${sl.state}" data-tip="${tip}"></div>`;
        })
        .join("");
      return `
        <div class="health-row">
          <div class="health-model" title="${esc(m.label)}">
            <span class="model-dot" style="background:${m.color}"></span>
            <span>${esc(m.short)}</span>
          </div>
          <div class="health-slots">${slotsHtml}</div>
          <div class="health-pct num">${m.successRate}%</div>
        </div>
      `;
    })
    .join("");

  const healthCard = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">模型健康时间线</div>
        <div class="card-sub num">${k.successRate}% 成功${k.anomalyCount > 0 ? ` · ${k.anomalyCount} 次掉缓存` : ""}</div>
      </div>
      <div class="health-rows">
        ${healthRows || `<div class="empty-state">当前范围内无请求记录</div>`}
      </div>
    </div>
  `;

  const distItemsHtml = models
    .map((m) => {
      const mEq = describeTokenScale(m.tokens, m.outputTokens);
      return `
      <div class="dist-item" ${mEq ? `data-tip="${mEq.tip}"` : ""}>
        <div class="dist-item-top">
          <span class="dist-item-name">
            <span class="model-dot" style="background:${m.color}"></span>
            <strong>${esc(m.label)}</strong>
            ${mEq ? `<span class="equiv-tag hide-xs">≈ ${esc(mEq.headline)}</span>` : ""}
          </span>
          <span class="dist-item-nums num">
            <span>${fmtTokens(m.tokens, 2, s)}</span>
            <span style="color:var(--fg-muted)">${m.shareTokens}%</span>
            <strong>${esc(fmtCost(m.costUsd, s))}</strong>
            ${s.currency === "dual" ? `<span style="color:var(--fg-muted);font-size:11px">(${fmtCny(m.costUsd, s.usdToCny, 0)})</span>` : ""}
          </span>
        </div>
        <div class="dist-bar-track">
          <div class="dist-bar-fill" style="width:${Math.max(m.tokens > 0 ? 1.5 : 0, m.shareTokens)}%;background:${m.color}"></div>
        </div>
      </div>
    `;
    })
    .join("");

  const lmDist = snap.liveMeta || {};
  const availTip =
    lmDist.availableModels?.length
      ? esc(
          `<strong>当前账号可用推理模型 (${lmDist.availableReasoningModels} 个 · 共 ${lmDist.availableVariants} 个档位)</strong><br/>` +
            lmDist.availableModels
              .map((am) => `${am.label}${am.efforts?.length ? ` (${am.efforts.join("/")})` : ""}`)
              .join("<br/>") +
            (lmDist.availableOrchestrators ? `<br/><span style="color:var(--fg-muted)">另含 ${lmDist.availableOrchestrators} 个 Orchestrator 组合模式</span>` : "")
        )
      : "";
  const distSubText = lmDist.availableReasoningModels
    ? `已用 ${models.length} / 当前可用 ${lmDist.availableReasoningModels} 个模型`
    : `${models.length} 个模型`;

  const donutCard = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">用量分布</div>
        <div class="card-sub" ${availTip ? `data-tip="${availTip}" style="cursor:help"` : ""}>${distSubText}</div>
      </div>
      <div class="dist-layout">
        <div class="donuts-row">
          ${renderDonut(models, "tokens", fmtTokens(k.totalTokens, 2, s), "Token", s)}
          ${renderDonut(models, "costUsd", fmtCost(k.costUsd, s), s.currency === "cny" ? "费用 (CNY)" : "费用 (USD)", s)}
        </div>
        <div class="dist-list">
          ${distItemsHtml || `<div class="empty-state">暂无数据</div>`}
        </div>
      </div>
    </div>
  `;

  const sortKey = state.modelSort.key;
  const sortDir = state.modelSort.dir === "asc" ? 1 : -1;
  const sortedModels = [...models].sort((a, b) => ((a[sortKey] ?? -1) - (b[sortKey] ?? -1)) * sortDir);
  const thArrow = (key) =>
    sortKey === key ? icon(state.modelSort.dir === "asc" ? "arrowUp" : "arrowDown", "sm") : "";

  const modelTableCard = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">模型数据</div>
        <div class="card-sub">点击列头排序 · 速度由 Hooks 采集</div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>模型</th>
              <th class="r sortable" data-action="sort-model" data-val="requests">请求次数 ${thArrow("requests")}</th>
              <th class="r sortable" data-action="sort-model" data-val="tokens">Token ${thArrow("tokens")}</th>
              <th class="r sortable" data-action="sort-model" data-val="inputTokens">新增输入 ${thArrow("inputTokens")}</th>
              <th class="r sortable" data-action="sort-model" data-val="cacheHitRate">缓存命中 ${thArrow("cacheHitRate")}</th>
              <th class="r sortable" data-action="sort-model" data-val="costUsd">费用 ${thArrow("costUsd")}</th>
              <th class="r sortable" data-action="sort-model" data-val="avgTps">平均速度 ${thArrow("avgTps")}</th>
              <th class="r sortable" data-action="sort-model" data-val="peakTps">峰值速度 ${thArrow("peakTps")}</th>
            </tr>
          </thead>
          <tbody>
            ${
              sortedModels
                .map(
                  (m) => `
                <tr>
                  <td>
                    <span class="model-dot" style="background:${m.color};margin-right:6px"></span>
                    <strong>${esc(m.label)}</strong>
                  </td>
                  <td class="r num">${fmtInt(m.requests)}</td>
                  <td class="r num">${fmtTokens(m.tokens, 2, s)}</td>
                  <td class="r num" style="color:var(--fg-secondary)">${fmtTokens(m.inputTokens, 2, s)}</td>
                  <td class="r num ${hitClass(m.cacheHitRate)}">${m.cacheHitRate}%</td>
                  <td class="r num">${esc(fmtCost(m.costUsd, s))}</td>
                  <td class="r num">${m.avgTps ? `${m.avgTps} tok/s` : "--"}</td>
                  <td class="r num">${m.peakTps ? `${m.peakTps} tok/s` : "--"}</td>
                </tr>
              `
                )
                .join("") || `<tr><td colspan="8" class="empty-state">暂无模型调用记录</td></tr>`
            }
          </tbody>
        </table>
      </div>
    </div>
  `;

  return `${kpiHtml}${subQuotaCard}${heatmapCard}${healthCard}${donutCard}${modelTableCard}`;
}

function renderTasksTab(snap) {
  const s = snap.settings;
  const data = state.tasksData;
  if (!data) return `<div class="card"><div class="empty-state">正在加载任务与 Swarm 树...</div></div>`;

  const modeSwitch = `
    <div class="card-head">
      <div class="card-title">任务与 Swarm 消耗归并</div>
      <div class="seg-switch" data-slider-key="task-mode">
        <button class="seg-btn ${state.taskMode === "roots" ? "active" : ""}" data-action="task-mode" data-val="roots">按主任务 (${data.roots.length})</button>
        <button class="seg-btn ${state.taskMode === "sessions" ? "active" : ""}" data-action="task-mode" data-val="sessions">全部会话 (${data.sessions.length})</button>
      </div>
    </div>
  `;

  if (state.taskMode === "roots") {
    const cards = data.roots
      .map((r) => {
        const open = state.expandedRoots.has(r.rootId);
        const childHtml = `
          <div class="task-collapse">
            <div class="task-collapse-inner">
              <div class="task-children">
                ${r.children
                  .map((c) => {
                    const cEq = describeTokenScale(c.tokens);
                    return `
                    <div class="child-row">
                      <div class="task-title-col">
                        <span class="model-dot" style="background:${c.primaryModelColor}"></span>
                        ${c.depth > 0 ? icon("subBranch", "sm muted") : icon("sparkles", "sm muted")}
                        <span style="color:var(--fg-secondary);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:220px" title="${esc(c.displayTitle)}">${esc(c.displayTitle)}</span>
                        <span class="badge neutral">${esc(c.primaryModel)}</span>
                        ${cEq ? `<span class="equiv-tag hide-xs" data-tip="${cEq.tip}">≈ ${esc(cEq.headline)}</span>` : ""}
                        ${c.anomalies > 0 ? `<span class="badge warn">${c.anomalies} 掉缓存</span>` : ""}
                      </div>
                      <div class="task-stats num">
                        <span>${fmtInt(c.steps)} 步</span>
                        <span>${fmtTokens(c.tokens, 2, s)}</span>
                        <span class="${hitClass(c.cacheHitRate)}">${c.cacheHitRate}%</span>
                        <strong>${esc(fmtCost(c.costUsd, s))}</strong>
                        <button class="btn sm" data-action="inspect-context" data-val="${esc(c.cid)}">上下文</button>
                      </div>
                    </div>
                  `;
                  })
                  .join("")}
              </div>
            </div>
          </div>`;

        const rEq = describeTokenScale(r.tokens);
        return `
          <div class="task-card ${open ? "is-open" : ""}" data-root-card="${esc(r.rootId)}">
            <div class="task-header" data-action="toggle-root" data-val="${esc(r.rootId)}">
              <div class="task-title-col">
                ${icon("chevronRight", "sm muted task-chevron")}
                <span class="task-title" title="${esc(r.title)}">${esc(r.title)}</span>
                ${r.sessionCount > 1 ? `<span class="badge info num">${r.sessionCount} 会话</span>` : ""}
                ${rEq ? `<span class="equiv-tag hide-xs" data-tip="${rEq.tip}">≈ ${esc(rEq.headline)}</span>` : ""}
                <span style="font-size:11px;color:var(--fg-muted)">${fmtTimeShort(r.firstTs)} ~ ${fmtTimeShort(r.lastTs)}</span>
              </div>
              <div class="task-stats num">
                <span>${fmtInt(r.steps)} 步</span>
                <span>${fmtTokens(r.tokens, 2, s)}</span>
                <span class="${hitClass(r.cacheHitRate)}">命中 ${r.cacheHitRate}%</span>
                <strong>${esc(fmtCost(r.costUsd, s))}</strong>
              </div>
            </div>
            ${childHtml}
          </div>
        `;
      })
      .join("");
    return `
      <div class="card list-card">
        <div class="list-card-head">${modeSwitch}</div>
        <div class="list-card-body" data-preserve-scroll="tasks">${cards || `<div class="empty-state">暂无任务</div>`}</div>
      </div>
    `;
  }

  const rows = data.sessions
    .map(
      (c) => `
      <tr>
        <td style="max-width:220px;overflow:hidden;text-overflow:ellipsis" title="${esc(c.displayTitle)}">
          ${c.depth > 0 ? `${icon("subBranch", "sm muted")} ` : ""}
          <strong>${esc(c.displayTitle)}</strong>
        </td>
        <td><span class="model-dot" style="background:${c.primaryModelColor};margin-right:6px"></span>${esc(c.primaryModel)}</td>
        <td class="r num">${fmtInt(c.steps)}</td>
        <td class="r num">${fmtTokens(c.tokens, 2, s)}</td>
        <td class="r num ${hitClass(c.cacheHitRate)}">${c.cacheHitRate}%</td>
        <td class="r num">${esc(fmtCost(c.costUsd, s))}</td>
        <td class="r num" style="color:var(--fg-muted)">${fmtTimeShort(c.lastTs)}</td>
        <td class="r"><button class="btn sm" data-action="inspect-context" data-val="${esc(c.cid)}">上下文</button></td>
      </tr>
    `
    )
    .join("");

  return `
    <div class="card list-card">
      <div class="list-card-head">${modeSwitch}</div>
      <div class="list-card-body" data-preserve-scroll="tasks-sessions">
        <table class="data-table">
          <thead>
            <tr>
              <th>会话</th>
              <th>主模型</th>
              <th class="r">步数</th>
              <th class="r">Token</th>
              <th class="r">缓存命中</th>
              <th class="r">费用</th>
              <th class="r">最后活跃</th>
              <th class="r">操作</th>
            </tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="8" class="empty-state">暂无会话</td></tr>`}</tbody>
        </table>
      </div>
    </div>
  `;
}

function renderRequestsTab(snap) {
  const s = snap.settings;
  const data = state.requestsData;
  const q = state.reqQuery;

  const toolbar = `
    <div class="filter-bar" style="margin-bottom:10px">
      <div class="seg-switch" data-slider-key="req-filter">
        <button class="seg-btn ${q.filter === "all" ? "active" : ""}" data-action="req-filter" data-val="all">全部</button>
        <button class="seg-btn ${q.filter === "anomaly" ? "active" : ""}" data-action="req-filter" data-val="anomaly">短间隔掉缓存</button>
        <button class="seg-btn ${q.filter === "checkpoint" ? "active" : ""}" data-action="req-filter" data-val="checkpoint">压缩</button>
        <button class="seg-btn ${q.filter === "error" ? "active" : ""}" data-action="req-filter" data-val="error">错误</button>
      </div>
      <div class="filter-group" style="flex:1 1 180px;justify-content:flex-end">
        <input class="text-input" id="req-search" type="search" placeholder="搜索会话 / 模型..." value="${esc(q.search)}" style="max-width:200px" />
        <button class="btn sm" data-action="req-search-go">筛选</button>
      </div>
    </div>
  `;

  if (!data) return `<div class="card">${toolbar}<div class="empty-state">正在加载请求流水...</div></div>`;

  const rows = data.items
    .map((r) => {
      const tags = [];
      if (r.status !== "DONE") tags.push(`<span class="badge err">${esc(r.status)}</span>`);
      if (r.cacheAnomaly) tags.push(`<span class="badge err" title="短间隔缓存暴跌">掉缓存</span>`);
      if (r.type === "CHECKPOINT") tags.push(`<span class="badge warn">压缩</span>`);
      if (tags.length === 0) tags.push(`<span class="badge ok">正常</span>`);
      return `
        <tr>
          <td class="num" style="color:var(--fg-muted)">${fmtTime(r.tsMs)}</td>
          <td style="max-width:170px;overflow:hidden;text-overflow:ellipsis" title="${esc(r.title)}">${esc(r.title)}</td>
          <td><span class="model-dot" style="background:${r.modelColor};margin-right:6px"></span>${esc(r.modelShort)}</td>
          <td class="r num">${fmtTokens(r.inputTokens, 1, s)}</td>
          <td class="r num" style="color:var(--fg-secondary)">${fmtTokens(r.cacheReadTokens, 1, s)}</td>
          <td class="r num">${fmtTokens(r.outputTokens, 1, s)}</td>
          <td class="r num ${hitClass(r.cacheHitRate)}">${r.cacheHitRate}%</td>
          <td class="r num">${esc(fmtCost(r.costUsd, s, 4))}</td>
          <td class="r num" style="color:var(--fg-secondary)">${r.tps ? `${r.tps} t/s` : r.durationMs ? fmtDuration(r.durationMs) : "--"}</td>
          <td>${tags.join(" ")}</td>
        </tr>
      `;
    })
    .join("");

  return `
    <div class="card list-card">
      <div class="list-card-head">${toolbar}</div>
      <div class="list-card-body" data-preserve-scroll="requests">
        <table class="data-table">
          <thead>
            <tr>
              <th>时间</th>
              <th>会话</th>
              <th>模型</th>
              <th class="r">新增输入</th>
              <th class="r">缓存读</th>
              <th class="r">输出</th>
              <th class="r">命中率</th>
              <th class="r">费用</th>
              <th class="r">速度</th>
              <th>状态</th>
            </tr>
          </thead>
          <tbody>${rows || `<tr><td colspan="10" class="empty-state">没有匹配的请求记录</td></tr>`}</tbody>
        </table>
      </div>
      <div class="list-card-foot">
        <div class="pager" style="margin-top:0">
          <span class="num">共 ${fmtInt(data.total)} 条 · 第 ${data.page} / ${data.totalPages} 页</span>
          <div class="filter-group">
            <button class="btn sm" data-action="req-page" data-val="${Math.max(1, data.page - 1)}" ${data.page <= 1 ? "disabled" : ""}>上一页</button>
            <button class="btn sm" data-action="req-page" data-val="${Math.min(data.totalPages, data.page + 1)}" ${data.page >= data.totalPages ? "disabled" : ""}>下一页</button>
          </div>
        </div>
      </div>
    </div>
  `;
}

function renderErrorsTab(snap) {
  const s = snap.settings;
  const data = state.errorsData;
  if (!data) return `<div class="card"><div class="empty-state">正在加载异常诊断...</div></div>`;

  const errRows = data.errors
    .map(
      (r) => `
      <tr>
        <td class="num" style="color:var(--fg-muted)">${fmtTime(r.tsMs)}</td>
        <td>${esc(r.title)}</td>
        <td>${esc(r.modelLabel)}</td>
        <td><span class="badge err">${esc(r.status)}</span></td>
        <td style="max-width:280px;overflow:hidden;text-overflow:ellipsis;color:var(--fg-secondary)">${esc(r.error || "执行中断或模型返回错误")}</td>
      </tr>
    `
    )
    .join("");

  const anomRows = data.anomalies
    .map(
      (r) => `
      <tr>
        <td class="num" style="color:var(--fg-muted)">${fmtTime(r.tsMs)}</td>
        <td style="max-width:180px;overflow:hidden;text-overflow:ellipsis">${esc(r.title)}</td>
        <td>${esc(r.modelShort)}</td>
        <td class="r num">${fmtTokens(r.prevContextTokens, 1, s)}</td>
        <td class="r num" style="color:var(--red)">${fmtTokens(r.inputTokens, 1, s)}</td>
        <td class="r num">${fmtTokens(r.cacheReadTokens, 1, s)}</td>
        <td class="r num">${esc(fmtCost(r.costUsd, s, 4))}</td>
      </tr>
    `
    )
    .join("");

  return `
    <div class="split-locked-stack two-equal">
      <div class="card list-card">
        <div class="list-card-head">
          <div class="card-head">
            <div class="card-title">错误事件 (${data.errors.length + data.stopErrors.length})</div>
            <button class="btn sm" data-action="copy-diagnostics">${icon("copy", "sm")}<span>复制诊断摘要</span></button>
          </div>
        </div>
        <div class="list-card-body" data-preserve-scroll="err-list">
          <table class="data-table">
            <thead><tr><th>时间</th><th>会话</th><th>模型</th><th>状态</th><th>错误信息</th></tr></thead>
            <tbody>${errRows || `<tr><td colspan="5"><div class="empty-state">${icon("checkCircle", "lg")}<span>当前范围内未发现报错请求</span></div></td></tr>`}</tbody>
          </table>
        </div>
      </div>

      <div class="card list-card">
        <div class="list-card-head">
          <div class="card-head">
            <div class="card-title">短间隔异常掉缓存 (${data.anomalies.length})</div>
            <div class="card-sub">排除冷启动与压缩，捕获 4 分钟内缓存突降 &gt;50% 的调用</div>
          </div>
        </div>
        <div class="list-card-body" data-preserve-scroll="anom-list">
          <table class="data-table">
            <thead>
              <tr>
                <th>时间</th>
                <th>会话</th>
                <th>模型</th>
                <th class="r">上步上下文</th>
                <th class="r">本步重算输入</th>
                <th class="r">本步缓存读</th>
                <th class="r">本步费用</th>
              </tr>
            </thead>
            <tbody>${anomRows || `<tr><td colspan="7"><div class="empty-state">${icon("shieldCheck", "lg")}<span>未检测到异常掉缓存记录</span></div></td></tr>`}</tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

function renderPricingTab(snap) {
  const s = snap.settings;
  const sub = s.subscription || {};
  const catalog = snap.pricingCatalog || [];
  const lm = snap.liveMeta || {};
  const srcs = lm.sources || {};

  const renderSyncPill = (title, srcObj, detailText) => {
    const ok = srcObj?.ok === true;
    const dotCls = ok ? "ok" : srcObj ? "warn" : "muted";
    const tip = srcObj
      ? esc(ok ? `${title} · 已同步 (${fmtTime(srcObj.at)})` : `${title} · 离线/降级使用内置兜底 (${srcObj.error || "不可达"})`)
      : esc(`${title} · 等待同步`);
    return `<span class="sync-pill" data-tip="${tip}"><i class="dot ${dotCls}"></i><strong>${esc(title)}</strong><span>${esc(detailText)}</span></span>`;
  };

  const syncStatusCard = `
    <div class="card">
      <div class="card-head">
        <div class="card-title">
          ${icon("refresh", "sm muted")}
          <span>模型数量与官方计费自动同步</span>
          <span class="badge ${lm.autoLiveSync ? "ok" : "neutral"}">${lm.autoLiveSync ? "自动同步已开启" : "仅手动同步"}</span>
        </div>
        <div class="filter-group">
          <span class="filter-meta num">${lm.lastCatalogSyncAt ? `官价同步于 ${fmtTimeShort(lm.lastCatalogSyncAt)}` : "等待首次同步"}</span>
          <button class="btn solid sm" data-action="sync-live">${icon("refresh", "sm")}<span>立即同步最新模型与定价</span></button>
        </div>
      </div>
      <div class="sync-sources">
        ${renderSyncPill(
          "agy models",
          srcs.agyModels,
          lm.availableReasoningModels ? `${lm.availableReasoningModels} 模型 · ${lm.availableVariants} 档位` : "读取中"
        )}
        ${renderSyncPill(
          "agy usage",
          srcs.agyUsage,
          lm.liveUsageActive ? `双池实时 (${fmtTime(lm.lastUsageSyncAt)})` : "未连接"
        )}
        ${renderSyncPill(
          "ai.google.dev",
          srcs.googlePricing,
          srcs.googlePricing?.ok ? `${srcs.googlePricing.count} 个 Gemini 官价` : "内置兜底"
        )}
        ${renderSyncPill(
          "platform.claude.com",
          srcs.claudePricing,
          srcs.claudePricing?.ok ? `${srcs.claudePricing.count} 个 Claude 官价` : "内置兜底"
        )}
        ${renderSyncPill(
          "antigravity.google",
          srcs.antigravityModels,
          srcs.antigravityModels?.ok ? `${srcs.antigravityModels.count} 个官方目录模型` : "内置兜底"
        )}
      </div>
    </div>
  `;

  const rows = catalog
    .map((m) => {
      const availTag = m.availableInAccount
        ? `<span class="badge ok" style="margin-left:5px">当前可用</span>`
        : "";
      const srcTag = m.isCustom
        ? `<span class="badge warn" style="margin-left:5px">已自定义</span>`
        : m.phases?.length
          ? `<span class="badge info" style="margin-left:5px" data-tip="${esc(m.isLiveSynced ? `历史分段价 + 现价同步自 ${m.priceSource}` : "内置时间分段定价")}">含定时调价</span>`
          : m.isLiveSynced
            ? `<span class="badge bonus" style="margin-left:5px" data-tip="${esc(`自动同步自 ${m.priceSource}`)}">官方同步</span>`
            : "";
      const ctxStr = m.contextLimit >= 1_000_000 ? `${(m.contextLimit / 1_000_000).toFixed(0)}M` : `${Math.round(m.contextLimit / 1000)}K`;
      return `
        <tr data-model-price-row="${esc(m.key)}">
          <td>
            <span class="model-dot" style="background:${m.color};margin-right:6px"></span>
            <strong>${esc(m.label)}</strong>
            ${availTag}${srcTag}
          </td>
          <td style="color:var(--fg-muted)">${esc(m.family)}</td>
          <td class="r num" style="color:var(--fg-muted)">${ctxStr}</td>
          <td class="r"><input class="num-input num" type="number" step="0.01" data-field="input" value="${m.input}" /></td>
          <td class="r"><input class="num-input num" type="number" step="0.005" data-field="cache" value="${m.cache}" /></td>
          <td class="r"><input class="num-input num" type="number" step="0.01" data-field="output" value="${m.output}" /></td>
        </tr>
      `;
    })
    .join("");

  const rw = snap.rollingWindows || {};
  const splitRemaining = (ms) => {
    if (!ms || ms <= 0) return { d: "", h: "", m: "" };
    const totalMin = Math.round(ms / 60000);
    return {
      d: Math.floor(totalMin / 1440),
      h: Math.floor((totalMin % 1440) / 60),
      m: totalMin % 60,
    };
  };
  const g7t = splitRemaining(rw.gemini7d?.resetInMs);
  const g5t = splitRemaining(rw.gemini5h?.resetInMs);
  const c7t = splitRemaining(rw.claude7d?.resetInMs);
  const c5t = splitRemaining(rw.claude5h?.resetInMs);

  const pctVal = (v) => (Number.isFinite(v) ? Math.round(v) : "");

  return `
    ${syncStatusCard}

    <div class="card">
      <div class="card-head">
        <div class="card-title">
          <span>双池配额校准与额外重置</span>
          ${lm.liveUsageActive ? `<span class="badge ok">已自动实时同步 agy usage</span>` : `<span class="badge neutral">可选手动校准</span>`}
        </div>
        <div class="filter-group">
          <button class="btn sm" data-action="clear-anchors">清除手动锚点</button>
          <button class="btn solid sm" data-action="save-anchors">保存手动校准</button>
        </div>
      </div>
      <div class="cal-grid">
        <div class="cal-box">
          <div class="pool-panel-title" style="font-size:12px"><span class="model-dot" style="background:#5B9BFF"></span>Gemini 模型池</div>
          <div class="cal-row">
            <span>周限 (7天)</span>
            <span class="cal-inputs num">
              剩 <input class="cal-num" id="cal-g7-pct" type="number" min="0" max="100" value="${pctVal(rw.gemini7d?.remainingPct)}" />%
              · <input class="cal-num" id="cal-g7-d" type="number" min="0" max="7" value="${g7t.d}" />天
              <input class="cal-num" id="cal-g7-h" type="number" min="0" max="23" value="${g7t.h}" />时后重置
            </span>
          </div>
          <div class="cal-row">
            <span>5h 限额</span>
            <span class="cal-inputs num">
              剩 <input class="cal-num" id="cal-g5-pct" type="number" min="0" max="100" value="${pctVal(rw.gemini5h?.remainingPct)}" />%
              · <input class="cal-num" id="cal-g5-h" type="number" min="0" max="5" value="${g5t.h}" />时
              <input class="cal-num" id="cal-g5-m" type="number" min="0" max="59" value="${g5t.m}" />分后重置
            </span>
          </div>
        </div>

        <div class="cal-box">
          <div class="pool-panel-title" style="font-size:12px"><span class="model-dot" style="background:#A78BFA"></span>Claude &amp; GPT 模型池</div>
          <div class="cal-row">
            <span>周限 (7天)</span>
            <span class="cal-inputs num">
              剩 <input class="cal-num" id="cal-c7-pct" type="number" min="0" max="100" value="${pctVal(rw.claude7d?.remainingPct)}" />%
              · <input class="cal-num" id="cal-c7-d" type="number" min="0" max="7" value="${c7t.d}" />天
              <input class="cal-num" id="cal-c7-h" type="number" min="0" max="23" value="${c7t.h}" />时后重置
            </span>
          </div>
          <div class="cal-row">
            <span>5h 限额</span>
            <span class="cal-inputs num">
              剩 <input class="cal-num" id="cal-c5-pct" type="number" min="0" max="100" value="${pctVal(rw.claude5h?.remainingPct)}" />%
              · <input class="cal-num" id="cal-c5-h" type="number" min="0" max="5" value="${c5t.h}" />时
              <input class="cal-num" id="cal-c5-m" type="number" min="0" max="59" value="${c5t.m}" />分后重置
            </span>
          </div>
        </div>
      </div>
      <div class="bonus-resets-bar">
        <div class="bonus-resets-head">
          <span>官方额外重置记录（系统已自动识别日志中的中途窗口重启，遇静默回满也可手动补录）</span>
          <div class="filter-group">
            <button class="btn sm" data-action="record-bonus-reset" data-val="gemini">+ 记一次 Gemini 额外重置</button>
            <button class="btn sm" data-action="record-bonus-reset" data-val="claude">+ 记一次 Claude/GPT 额外重置</button>
          </div>
        </div>
        ${
          (snap.quotaCalibration?.extraResets || []).length
            ? `<div class="bonus-reset-list">
                ${snap.quotaCalibration.extraResets
                  .map(
                    (r) => `
                  <div class="bonus-reset-item">
                    <span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">
                      <span class="badge ${r.source === "auto" ? "bonus" : "neutral"}">${r.source === "auto" ? "自动识别" : "手动记录"}</span>
                      <strong>${r.pool === "claude" ? "Claude & GPT 池" : "Gemini 池"}</strong>
                      <span class="num" style="color:var(--fg-muted)">${fmtTimeShort(r.atMs)}</span>
                      <span style="color:var(--fg-secondary)">${esc(r.reason)}</span>
                    </span>
                    <span style="display:inline-flex;align-items:center;gap:8px">
                      <span class="num" style="color:var(--green)">${r.wiped7dUsd > 0 ? `周限释放 ${esc(fmtCost(r.wiped7dUsd, s))}` : r.wiped5hUsd > 0 ? `5h 释放 ${esc(fmtCost(r.wiped5hUsd, s))}` : "满血恢复"}</span>
                      ${r.manual ? `<button class="btn sm danger" data-action="delete-bonus-reset" data-val="${esc(r.id)}">撤销</button>` : ""}
                    </span>
                  </div>
                `
                  )
                  .join("")}
              </div>`
            : ""
        }
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">订阅计划 & 汇率设置</div>
        <button class="btn solid sm" data-action="save-sub-pricing">保存并实时重算</button>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>订阅名称</label>
          <input class="text-input" id="sub-plan-name" value="${esc(sub.planName || "Google AI Ultra")}" />
        </div>
        <div class="field">
          <label>档位徽章</label>
          <input class="text-input" id="sub-tier-badge" value="${esc(sub.tierBadge || "Ultra · 5x")}" />
        </div>
        <div class="field">
          <label>月费 (USD)</label>
          <input class="text-input num" id="sub-monthly-usd" type="number" step="1" value="${sub.monthlyUsd ?? 99}" />
        </div>
        <div class="field">
          <label>额度估算模式</label>
          <select class="select-pill" id="sub-auto-quota">
            <option value="true" ${sub.autoQuota !== false ? "selected" : ""}>自动推算（双池锚点 + 校准）</option>
            <option value="false" ${sub.autoQuota === false ? "selected" : ""}>手动固定上限</option>
          </select>
        </div>
        <div class="field">
          <label>手动周期总额度 (USD)</label>
          <input class="text-input num" id="sub-cycle-quota" type="number" step="50" value="${sub.cycleQuotaUsd ?? 1600}" />
        </div>
        <div class="field">
          <label>USD → CNY 参考汇率</label>
          <input class="text-input num" id="cfg-fx" type="number" step="0.01" value="${s.usdToCny ?? 6.67}" />
        </div>
        <div class="field">
          <label>Claude 缓存写倍率</label>
          <select class="select-pill" id="cfg-claude-mult">
            <option value="1.25" ${Number(s.claudeCacheWriteMultiplier) === 1.25 ? "selected" : ""}>1.25x (5分钟缓存写)</option>
            <option value="1" ${Number(s.claudeCacheWriteMultiplier) === 1 ? "selected" : ""}>1.0x (基础输入价)</option>
          </select>
        </div>
        <div class="field">
          <label>每月账单日 (1-28)</label>
          <input class="text-input num" id="sub-billing-day" type="number" min="1" max="28" value="${sub.billingDay ?? 1}" />
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">模型参考单价（美元 / 百万 Tokens · 共 ${catalog.length} 个目录模型）</div>
        <div class="filter-group">
          <button class="btn sm" data-action="reset-pricing">恢复官方价</button>
          <button class="btn solid sm" data-action="save-sub-pricing">保存单价</button>
        </div>
      </div>
      <div class="table-wrap">
        <table class="data-table">
          <thead>
            <tr>
              <th>模型</th>
              <th>系列</th>
              <th class="r">上下文</th>
              <th class="r">输入 ($/1M)</th>
              <th class="r">缓存读 ($/1M)</th>
              <th class="r">输出 ($/1M)</th>
            </tr>
          </thead>
          <tbody>${rows}</tbody>
        </table>
      </div>
      <div class="note-box">
        定价优先级：用户手动自定义 &gt; 官方实时同步（ai.google.dev / platform.claude.com / antigravity.google）&gt; 内置历史分段兜底；Gemini Carbon / Argon 保留 2026-12-01 前推广价（$2/$0.10/$10）以保证历史账单准确。
      </div>
    </div>
  `;
}

function renderSettingsTab(snap) {
  const s = snap.settings;
  const b = s.budgets || {};

  return `
    <div class="card">
      <div class="card-head">
        <div class="card-title">实时刷新与显示偏好</div>
        <button class="btn solid sm" data-action="save-general-settings">保存设置</button>
      </div>
      <div class="form-grid">
        <div class="field">
          <label>Token 计量单位</label>
          <select class="select-pill" id="cfg-unit">
            <option value="zh" ${(s.unitFormat || "zh") === "zh" ? "selected" : ""}>中文单位（万 / 亿）</option>
            <option value="en" ${s.unitFormat === "en" ? "selected" : ""}>英文单位（K / M / B）</option>
          </select>
        </div>
        <div class="field">
          <label>默认币种显示</label>
          <select class="select-pill" id="cfg-currency">
            <option value="dual" ${s.currency === "dual" ? "selected" : ""}>双显（USD + 人民币）</option>
            <option value="usd" ${s.currency === "usd" ? "selected" : ""}>仅美元 (USD)</option>
            <option value="cny" ${s.currency === "cny" ? "selected" : ""}>仅人民币 (CNY)</option>
          </select>
        </div>
        <div class="field">
          <label>实时增量轮询间隔</label>
          <select class="select-pill" id="cfg-poll">
            <option value="2500" ${s.pollIntervalMs === 2500 ? "selected" : ""}>2.5 秒（极速实时）</option>
            <option value="5000" ${s.pollIntervalMs === 5000 ? "selected" : ""}>5 秒（均衡）</option>
            <option value="15000" ${s.pollIntervalMs === 15000 ? "selected" : ""}>15 秒（低频）</option>
            <option value="0" ${s.pollIntervalMs === 0 ? "selected" : ""}>关闭自动刷新</option>
          </select>
        </div>
        <div class="field">
          <label>官方模型与定价自动同步</label>
          <select class="select-pill" id="cfg-auto-live-sync">
            <option value="true" ${s.autoLiveSync !== false ? "selected" : ""}>自动同步（官价 6h / 配额 60s）</option>
            <option value="false" ${s.autoLiveSync === false ? "selected" : ""}>仅使用本地 CLI 与内置单价</option>
          </select>
        </div>
        <div class="field">
          <label>Gemini 5h 手动预算 (USD)</label>
          <input class="text-input num" id="b-g5" type="number" step="5" value="${b.gemini5hUsd ?? 135}" />
        </div>
        <div class="field">
          <label>Gemini 7天 手动预算 (USD)</label>
          <input class="text-input num" id="b-g7" type="number" step="10" value="${b.gemini7dUsd ?? 580}" />
        </div>
        <div class="field">
          <label>Claude &amp; GPT 5h 手动预算 (USD)</label>
          <input class="text-input num" id="b-c5" type="number" step="5" value="${b.claude5hUsd ?? 15}" />
        </div>
        <div class="field">
          <label>Claude &amp; GPT 7天 手动预算 (USD)</label>
          <input class="text-input num" id="b-c7" type="number" step="5" value="${b.claude7dUsd ?? 30}" />
        </div>
      </div>
    </div>

    <div class="card">
      <div class="card-head">
        <div class="card-title">数据索引与报告导出</div>
        <div class="card-sub">Hooks 采样 ${snap.kpi.timedCount} 步</div>
      </div>
      <div class="filter-group">
        <button class="btn" data-action="copy-markdown">${icon("copy", "sm")}<span>复制 Markdown 战报</span></button>
        <button class="btn danger" data-action="rebuild-cache">${icon("database", "sm")}<span>重建本地增量索引</span></button>
      </div>
      <div class="note-box">
        本插件采用字节级增量读取技术，仅扫描发生变化的活跃会话新增字节，零外部网络请求、不修改任何 Antigravity 客户端文件。
      </div>
    </div>
  `;
}

// ---------------- Root Render (Fixed Header + Preserved Scroll) ----------------

function bindHeatmapScrollAndPin() {
  const wrap = document.getElementById("heatmap-scroll");
  if (!wrap) return;
  const applyPos = () => {
    if (state.heatmapPinnedRight || state.heatmapScrollLeft === null) {
      wrap.scrollLeft = wrap.scrollWidth;
    } else {
      wrap.scrollLeft = state.heatmapScrollLeft;
    }
  };
  applyPos();
  requestAnimationFrame(applyPos);
  wrap.addEventListener(
    "scroll",
    () => {
      const distToRight = wrap.scrollWidth - wrap.clientWidth - wrap.scrollLeft;
      state.heatmapPinnedRight = distToRight <= 16;
      state.heatmapScrollLeft = wrap.scrollLeft;
    },
    { passive: true }
  );
}

function animatePillSliders() {
  document.querySelectorAll("[data-slider-key]").forEach((container) => {
    const key = container.getAttribute("data-slider-key");
    const activeEl = container.querySelector(".active");
    if (!activeEl) return;

    const isNav = container.classList.contains("nav-pills");
    const slider = document.createElement("span");
    slider.className = isNav ? "nav-slider" : "seg-slider";
    container.classList.add("has-slider");
    container.prepend(slider);

    const targetX = activeEl.offsetLeft;
    const targetW = activeEl.offsetWidth;
    const prev = state.sliderState.get(key);

    if (prev && (prev.x !== targetX || prev.w !== targetW)) {
      slider.style.transition = "none";
      slider.style.width = `${prev.w}px`;
      slider.style.transform = `translateX(${prev.x}px)`;
      void slider.offsetWidth;
      slider.style.transition = "";
      requestAnimationFrame(() => {
        slider.style.width = `${targetW}px`;
        slider.style.transform = `translateX(${targetX}px)`;
      });
    } else {
      slider.style.transition = "none";
      slider.style.width = `${targetW}px`;
      slider.style.transform = `translateX(${targetX}px)`;
    }
    state.sliderState.set(key, { x: targetX, w: targetW });
  });
}

function render(opts = {}) {
  const { animate = false, flashUpdate = false } = opts;
  const root = document.getElementById("app");
  if (!root) return;
  const snap = state.snapshot;
  if (!snap) return;

  const shouldAnimate = animate || !state.hasRenderedOnce;
  state.hasRenderedOnce = true;

  // Preserve current vertical scroll position of main pane and list containers across live updates
  const prevMain = document.getElementById("main-scroll");
  const prevScrollTop = prevMain ? prevMain.scrollTop : 0;
  const prevNav = document.getElementById("nav-scroll");
  const prevNavLeft = prevNav ? prevNav.scrollLeft : 0;
  const prevListScrolls = new Map();
  document.querySelectorAll("[data-preserve-scroll]").forEach((el) => {
    prevListScrolls.set(el.getAttribute("data-preserve-scroll"), el.scrollTop);
  });

  const compactMode = state.surface === "monitor" || (state.isNarrow && !state.surfaceLockedByUser);
  root.classList.toggle("is-compact", compactMode);
  root.classList.toggle("is-narrow", state.isNarrow);

  const s = snap.settings;
  const inflightCount = snap.inflightCount || 0;
  const unitLabel = getUnitFormat(s) === "zh" ? "万/亿" : "K/M";
  const curLabel = s.currency === "dual" ? "$/¥" : s.currency === "cny" ? "¥" : "$";
  const enterCls = shouldAnimate ? "is-entering" : "";
  const flashCls = flashUpdate ? "just-updated" : "";

  if (compactMode) {
    root.innerHTML = `
      <header class="app-header">
        <div class="app-header-inner">
          <div class="topbar">
            <div class="brand">
              <span class="brand-dot ${state.liveEnabled ? "live" : "idle"}" title="${inflightCount > 0 ? `${inflightCount} 运行中` : "实时就绪"}"></span>
              <span class="brand-title">Pulse</span>
              <span class="status-chip ${inflightCount > 0 ? "running" : ""} ${flashCls}">${inflightCount > 0 ? `${inflightCount} 运行中` : "实时就绪"}</span>
            </div>
            <div class="topbar-actions">
              <button class="icon-btn" data-action="toggle-unit" title="切换中文/英文计量单位">${unitLabel}</button>
              <button class="icon-btn" data-action="cycle-currency" title="切换币种">${curLabel}</button>
              <button class="icon-btn ${state.liveEnabled ? "active" : ""}" data-action="toggle-live" title="切换实时自动刷新">
                <i class="dot ${state.liveEnabled ? "ok" : "muted"}"></i><span class="hide-xs">${state.liveEnabled ? "实时" : "暂停"}</span>
              </button>
              <button class="icon-btn square ${state.isRefreshing ? "is-spinning" : ""}" data-action="refresh" title="立即刷新">${icon("refresh", "sm")}</button>
            </div>
          </div>
          ${renderSessionSwitcher(snap, true)}
        </div>
      </header>
      <div class="app-main" id="main-scroll">
        <div class="app-main-inner ${enterCls}">
          ${renderMonitorContent(snap, true)}
        </div>
      </div>
    `;
    const nextMain = document.getElementById("main-scroll");
    if (nextMain) nextMain.scrollTop = prevScrollTop;
    return;
  }

  // Full Dashboard Mode (Fixed Topbar + Nav + Filter Bar; Scrollable Main or List-Locked)
  const tabs = [
    ["overview", "概览"],
    ["monitor", "实时监控"],
    ["tasks", "任务与 Swarm"],
    ["requests", "请求事件"],
    ["errors", `错误与异常${snap.kpi.errorCount + snap.kpi.anomalyCount > 0 ? ` (${snap.kpi.errorCount + snap.kpi.anomalyCount})` : ""}`],
    ["pricing", "价格与订阅"],
    ["settings", "设置"],
  ];

  const navHtml = tabs
    .map(
      ([id, label]) =>
        `<button class="nav-pill ${state.tab === id ? "active" : ""}" data-action="set-tab" data-val="${id}">${esc(label)}</button>`
    )
    .join("");

  const modelOpts = [
    `<option value="all" ${state.modelFilter === "all" ? "selected" : ""}>全部模型</option>`,
    ...(snap.models || []).map(
      (m) =>
        `<option value="${esc(m.key)}" ${state.modelFilter === m.key ? "selected" : ""}>${esc(m.label)}</option>`
    ),
  ].join("");

  const rangeLabels = {
    all: "全部时间",
    today: "今天",
    "7d": "近 7 天",
    "30d": "近 30 天",
    cycle: "本订阅周期",
  };

  let bodyHtml = "";
  if (state.tab === "overview") bodyHtml = renderOverviewTab(snap);
  else if (state.tab === "monitor") bodyHtml = renderMonitorContent(snap, false);
  else if (state.tab === "tasks") bodyHtml = renderTasksTab(snap);
  else if (state.tab === "requests") bodyHtml = renderRequestsTab(snap);
  else if (state.tab === "errors") bodyHtml = renderErrorsTab(snap);
  else if (state.tab === "pricing") bodyHtml = renderPricingTab(snap);
  else if (state.tab === "settings") bodyHtml = renderSettingsTab(snap);

  const isListLocked = ["tasks", "requests", "errors"].includes(state.tab);

  let subHeaderHtml = "";
  if (state.tab === "monitor") {
    subHeaderHtml = renderSessionSwitcher(snap, false);
  } else if (!["pricing", "settings"].includes(state.tab)) {
    subHeaderHtml = `
      <div class="filter-bar">
        <div class="filter-group">
          <select class="select-pill" data-action="set-range">
            ${Object.entries(rangeLabels)
              .map(([k, l]) => `<option value="${k}" ${state.range === k ? "selected" : ""}>${l}</option>`)
              .join("")}
          </select>
          <select class="select-pill" data-action="set-model">${modelOpts}</select>
        </div>
        <div class="filter-meta num">
          ${fmtInt(snap.kpi.conversationsCount)} 会话 · 更新于 ${fmtTime(snap.generatedAt)}
        </div>
      </div>
    `;
  }

  root.innerHTML = `
    <header class="app-header">
      <div class="app-header-inner">
        <div class="topbar">
          <div class="brand">
            <span class="brand-dot ${state.liveEnabled ? "live" : "idle"}" title="${inflightCount > 0 ? `${inflightCount} 运行中` : "实时就绪"}"></span>
            <span class="brand-title">${state.isNarrow ? "Pulse" : "Antigravity Pulse"}</span>
            <span class="status-chip ${inflightCount > 0 ? "running" : ""} ${flashCls}">${inflightCount > 0 ? `${inflightCount} 运行中` : "实时就绪"}</span>
          </div>
          <div class="topbar-actions">
            ${
              state.isNarrow
                ? `<button class="icon-btn" data-action="switch-surface" data-val="monitor" title="切回紧凑监控面板">${icon("arrowLeft", "sm")}<span class="hide-xs">紧凑</span></button>`
                : ""
            }
            <button class="icon-btn" data-action="toggle-unit" title="切换中文/英文计量单位">${unitLabel}</button>
            <button class="icon-btn" data-action="cycle-currency" title="切换美元/人民币显示">${curLabel}</button>
            <button class="icon-btn ${state.liveEnabled ? "active" : ""}" data-action="toggle-live" title="切换自动增量刷新">
              <i class="dot ${state.liveEnabled ? "ok" : "muted"}"></i><span class="hide-xs">${state.liveEnabled ? "实时" : "暂停"}</span>
            </button>
            <button class="icon-btn square" data-action="copy-markdown" title="复制 Markdown 用量战报">${icon("copy", "sm")}</button>
            <button class="icon-btn square ${state.isRefreshing ? "is-spinning" : ""}" data-action="refresh" title="立即刷新">${icon("refresh", "sm")}</button>
          </div>
        </div>
        <div class="nav-scroll" id="nav-scroll">
          <nav class="nav-pills" data-slider-key="main-nav" aria-label="主导航">${navHtml}</nav>
        </div>
        ${subHeaderHtml}
      </div>
    </header>

    <main class="app-main ${isListLocked ? "is-list-locked" : ""}" id="main-scroll">
      <div class="app-main-inner ${enterCls}">
        ${bodyHtml}
      </div>
    </main>
  `;

  const nextMain = document.getElementById("main-scroll");
  if (nextMain) nextMain.scrollTop = prevScrollTop;
  const nextNav = document.getElementById("nav-scroll");
  if (nextNav) {
    nextNav.scrollLeft = prevNavLeft;
    // Keep active nav pill smoothly visible without edge clipping on narrow viewports
    const activePill = nextNav.querySelector(".nav-pill.active");
    if (activePill && shouldAnimate) {
      activePill.scrollIntoView({ inline: "nearest", block: "nearest", behavior: "smooth" });
    }
  }
  document.querySelectorAll("[data-preserve-scroll]").forEach((el) => {
    const key = el.getAttribute("data-preserve-scroll");
    if (prevListScrolls.has(key)) el.scrollTop = prevListScrolls.get(key);
  });

  animatePillSliders();
  bindHeatmapScrollAndPin();
}

// ---------------- Event Delegation ----------------

function buildMarkdownReport(snap) {
  const k = snap.kpi;
  const s = snap.settings;
  const sub = snap.subscription;
  const tokEq = describeTokenScale(k.totalTokens, k.outputTokens);
  const lines = [
    `# Antigravity Pulse 用量报告 (${snap.range})`,
    ``,
    `- **总 Tokens**: ${fmtInt(k.totalTokens)} (${fmtTokens(k.totalTokens, 2, s)})${tokEq ? ` · 相当于 ${tokEq.headline}（约 ${tokEq.charsText}）` : ""}`,
    `- **新增输入 / 缓存读 / 输出**: ${fmtTokens(k.inputTokens, 2, s)} / ${fmtTokens(k.cacheReadTokens, 2, s)} (命中 ${k.cacheHitRate}%) / ${fmtTokens(k.outputTokens, 2, s)}`,
    `- **折合 API 费用**: ${fmtUsd(k.costUsd, 2)} (≈ ${fmtCny(k.costUsd, s.usdToCny, 0)}) · 缓存节省 ${fmtUsd(k.cacheSavedUsd, 2)}`,
    `- **请求次数**: ${fmtInt(k.requests)} (成功率 ${k.successRate}%)`,
  ];
  if (sub?.enabled) {
    lines.push(
      `- **订阅回本**: ${sub.planName} ($${sub.monthlyUsd}) 已回本 **${sub.roiMultiplier}x** (净省 ${fmtUsd(Math.max(0, sub.netSavedUsd), 2)})`
    );
  }
  lines.push(``, `| 模型 | 请求 | Tokens | 缓存命中 | 折合费用 |`, `| :--- | ---: | ---: | ---: | ---: |`);
  for (const m of snap.models || []) {
    lines.push(`| ${m.label} | ${m.requests} | ${fmtTokens(m.tokens, 2, s)} | ${m.cacheHitRate}% | ${fmtUsd(m.costUsd, 2)} |`);
  }
  return lines.join("\n");
}

function openCopyModal(text, title = "复制内容") {
  const modal = document.getElementById("copy-modal");
  const titleEl = document.getElementById("copy-modal-title");
  const ta = document.getElementById("copy-modal-text");
  if (!modal || !ta) return;
  if (titleEl) titleEl.textContent = title;
  ta.value = text;
  modal.classList.add("is-visible");
  requestAnimationFrame(() => {
    ta.focus();
    ta.select();
  });
}

function closeCopyModal() {
  document.getElementById("copy-modal")?.classList.remove("is-visible");
}

function initCopyModal() {
  const modal = document.getElementById("copy-modal");
  if (!modal) return;
  document.getElementById("copy-modal-close")?.addEventListener("click", closeCopyModal);
  document.getElementById("copy-modal-done")?.addEventListener("click", closeCopyModal);
  document.getElementById("copy-modal-select")?.addEventListener("click", () => {
    const ta = document.getElementById("copy-modal-text");
    if (ta) {
      ta.focus();
      ta.select();
    }
  });
  modal.addEventListener("click", (ev) => {
    if (ev.target === modal) closeCopyModal();
  });
  document.addEventListener("keydown", (ev) => {
    if (ev.key === "Escape") closeCopyModal();
  });
}

function execCommandCopy(text) {
  const ta = document.createElement("textarea");
  ta.value = text;
  ta.setAttribute("readonly", "");
  ta.style.position = "fixed";
  ta.style.top = "-9999px";
  ta.style.left = "-9999px";
  ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.focus();
  ta.select();
  ta.setSelectionRange(0, text.length);
  let ok = false;
  try {
    ok = document.execCommand("copy");
  } catch {
    ok = false;
  }
  document.body.removeChild(ta);
  return ok;
}

async function copyText(text, msg, modalTitle = "复制内容") {
  // Tier 1: Synchronous execCommand inside user gesture (works reliably inside sandboxed Electron iframes)
  if (execCommandCopy(text)) {
    showToast(msg);
    return;
  }
  // Tier 2: Async Clipboard API
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      showToast(msg);
      return;
    }
  } catch {}
  // Tier 3: Interactive auto-selected copy modal fallback
  openCopyModal(text, modalTitle);
}

function initEvents() {
  const root = document.getElementById("app");
  if (!root) return;

  root.addEventListener("click", async (ev) => {
    const el = ev.target.closest("[data-action]");
    if (!el) return;
    const action = el.getAttribute("data-action");
    const val = el.getAttribute("data-val");

    if (action === "set-tab") {
      if (state.tab === val) return;
      state.tab = val;
      const m = document.getElementById("main-scroll");
      if (m) m.scrollTop = 0;
      render({ animate: true });
      if (val === "tasks") fetchTasks(true);
      if (val === "requests") fetchRequests(true);
      if (val === "errors") fetchErrors(true);
    } else if (action === "switch-surface") {
      state.surface = val;
      state.surfaceLockedByUser = true;
      render({ animate: true });
    } else if (action === "refresh") {
      await fetchSnapshot(true, false);
      showToast("已刷新最新用量与官方实时配额");
    } else if (action === "sync-live") {
      el.classList.add("is-spinning");
      el.disabled = true;
      showToast("正在同步最新模型列表、官价与实时配额...");
      try {
        const res = await callTool("pulse_sync_live", {
          forceCatalog: true,
          forceModels: true,
          forceUsage: true,
          range: state.range,
          model: state.modelFilter,
        });
        if (res?.snapshot) {
          state.snapshot = res.snapshot;
          state.revision = res.snapshot.revision;
          render({ animate: false });
          const lm = res.snapshot.liveMeta || {};
          showToast(
            `同步完成：${lm.availableReasoningModels ?? "-"} 个可用模型 · ${res.snapshot.pricingCatalog?.length ?? 0} 条计费目录`
          );
        }
      } catch (err) {
        showToast(`同步失败: ${err?.message || err}`);
      } finally {
        el.classList.remove("is-spinning");
        el.disabled = false;
      }
    } else if (action === "toggle-live") {
      state.liveEnabled = !state.liveEnabled;
      restartPollTimer();
      render({ animate: false });
      showToast(state.liveEnabled ? "已开启实时增量刷新" : "已暂停自动刷新");
    } else if (action === "toggle-unit") {
      const cur = getUnitFormat(state.snapshot?.settings);
      const next = cur === "zh" ? "en" : "zh";
      await saveSettings(
        { unitFormat: next },
        next === "zh" ? "已切换为中文单位（万 / 亿）" : "已切换为英文单位（K / M / B）"
      );
    } else if (action === "cycle-currency") {
      const order = ["dual", "usd", "cny"];
      const cur = state.snapshot?.settings?.currency || "dual";
      const next = order[(order.indexOf(cur) + 1) % order.length];
      const labels = { dual: "双显 ($ / ¥)", usd: "仅美元 (USD)", cny: "仅人民币 (CNY)" };
      await saveSettings({ currency: next }, `币种切换为 ${labels[next]}`);
    } else if (action === "heat-metric") {
      if (state.heatmapMetric === val) return;
      state.heatmapMetric = val;
      updateHeatmapInPlace(val);
    } else if (action === "quota-scope") {
      state.quotaScope = val;
      render({ animate: false });
    } else if (action === "save-anchors") {
      const now = Date.now();
      const buildAnchor = (pctId, dId, hId, mId, fallbackMs) => {
        const rawPct = document.getElementById(pctId)?.value;
        if (rawPct === "" || rawPct === undefined) return null;
        const pct = Number(rawPct);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) return null;
        const d = dId ? Number(document.getElementById(dId)?.value || 0) : 0;
        const h = hId ? Number(document.getElementById(hId)?.value || 0) : 0;
        const m = mId ? Number(document.getElementById(mId)?.value || 0) : 0;
        const ms = ((d * 24 + h) * 60 + m) * 60000;
        const effMs = ms > 0 ? ms : pct >= 100 ? fallbackMs : 0;
        if (effMs <= 0) return null;
        return { remainingPct: pct, resetsAtMs: now + effMs, observedAtMs: now };
      };
      await saveSettings(
        {
          quotaAnchors: {
            gemini7d: buildAnchor("cal-g7-pct", "cal-g7-d", "cal-g7-h", null, 7 * 86400000),
            gemini5h: buildAnchor("cal-g5-pct", null, "cal-g5-h", "cal-g5-m", 5 * 3600000),
            claude7d: buildAnchor("cal-c7-pct", "cal-c7-d", "cal-c7-h", null, 7 * 86400000),
            claude5h: buildAnchor("cal-c5-pct", null, "cal-c5-h", "cal-c5-m", 5 * 3600000),
          },
        },
        "已同步双池官方校准锚点并重新反推额度"
      );
    } else if (action === "clear-anchors") {
      await saveSettings(
        { quotaAnchors: { gemini5h: null, gemini7d: null, claude5h: null, claude7d: null } },
        "已清除手动校准，恢复日志自动推算"
      );
    } else if (action === "record-bonus-reset") {
      const existing = Array.isArray(state.snapshot?.settings?.bonusResets)
        ? state.snapshot.settings.bonusResets
        : [];
      const next = [
        ...existing,
        {
          id: `manual-${val}-${Date.now()}`,
          pool: val === "claude" ? "claude" : "gemini",
          scope: "both",
          atMs: Date.now(),
          note: "手动记录官方额外重置（周限 + 5h 满血恢复）",
        },
      ];
      await saveSettings(
        { bonusResets: next },
        `已记录一次 ${val === "claude" ? "Claude & GPT" : "Gemini"} 官方额外重置`
      );
    } else if (action === "delete-bonus-reset") {
      const existing = Array.isArray(state.snapshot?.settings?.bonusResets)
        ? state.snapshot.settings.bonusResets
        : [];
      const next = existing.filter((r) => r.id !== val);
      await saveSettings({ bonusResets: next }, "已撤销该条额外重置记录");
    } else if (action === "sort-model") {
      if (state.modelSort.key === val) {
        state.modelSort.dir = state.modelSort.dir === "desc" ? "asc" : "desc";
      } else {
        state.modelSort = { key: val, dir: "desc" };
      }
      render({ animate: false });
    } else if (action === "task-mode") {
      state.taskMode = val;
      render({ animate: true });
    } else if (action === "toggle-root") {
      if (state.expandedRoots.has(val)) state.expandedRoots.delete(val);
      else state.expandedRoots.add(val);
      // In-place toggle for butter-smooth CSS grid accordion transition
      const card = el.closest(".task-card");
      if (card) {
        card.classList.toggle("is-open", state.expandedRoots.has(val));
      } else {
        render({ animate: false });
      }
    } else if (action === "inspect-context") {
      state.selectedCid = val;
      state.tab = "monitor";
      const m = document.getElementById("main-scroll");
      if (m) m.scrollTop = 0;
      await fetchSnapshot(true, true);
    } else if (action === "req-filter") {
      state.reqQuery.filter = val;
      state.reqQuery.page = 1;
      fetchRequests(true);
    } else if (action === "req-search-go") {
      const inp = document.getElementById("req-search");
      state.reqQuery.search = inp?.value || "";
      state.reqQuery.page = 1;
      fetchRequests(true);
    } else if (action === "req-page") {
      state.reqQuery.page = Number(val) || 1;
      const m = document.getElementById("main-scroll");
      if (m) m.scrollTop = 0;
      fetchRequests(true);
    } else if (action === "save-sub-pricing") {
      const customPricing = {};
      document.querySelectorAll("[data-model-price-row]").forEach((tr) => {
        const key = tr.getAttribute("data-model-price-row");
        const inp = Number(tr.querySelector('[data-field="input"]')?.value);
        const cache = Number(tr.querySelector('[data-field="cache"]')?.value);
        const out = Number(tr.querySelector('[data-field="output"]')?.value);
        const orig = state.snapshot?.pricingCatalog?.find((x) => x.key === key);
        if (
          orig &&
          Number.isFinite(inp) &&
          Number.isFinite(cache) &&
          Number.isFinite(out) &&
          (inp !== orig.defaultInput || cache !== orig.defaultCache || out !== orig.defaultOutput || orig.isCustom)
        ) {
          customPricing[key] = { input: inp, cache, output: out };
        }
      });
      await saveSettings({
        usdToCny: Number(document.getElementById("cfg-fx")?.value) || 6.67,
        claudeCacheWriteMultiplier: Number(document.getElementById("cfg-claude-mult")?.value) || 1.25,
        subscription: {
          planName: document.getElementById("sub-plan-name")?.value || "Google AI Ultra",
          tierBadge: document.getElementById("sub-tier-badge")?.value || "Ultra · 5x",
          monthlyUsd: Number(document.getElementById("sub-monthly-usd")?.value) || 99,
          autoQuota: document.getElementById("sub-auto-quota")?.value !== "false",
          cycleQuotaUsd: Number(document.getElementById("sub-cycle-quota")?.value) || 1600,
          billingDay: Number(document.getElementById("sub-billing-day")?.value) || 1,
        },
        customPricing,
      });
    } else if (action === "reset-pricing") {
      const res = await callTool("pulse_update_settings", { action: "resetPricing" });
      if (res?.snapshot) {
        state.snapshot = res.snapshot;
        state.revision = res.snapshot.revision;
        render();
      }
      showToast("已恢复官方默认单价");
    } else if (action === "save-general-settings") {
      await saveSettings({
        unitFormat: document.getElementById("cfg-unit")?.value || "zh",
        currency: document.getElementById("cfg-currency")?.value || "dual",
        pollIntervalMs: Number(document.getElementById("cfg-poll")?.value ?? 2500),
        autoLiveSync: document.getElementById("cfg-auto-live-sync")?.value !== "false",
        budgets: {
          gemini5hUsd: Number(document.getElementById("b-g5")?.value) || 135,
          gemini7dUsd: Number(document.getElementById("b-g7")?.value) || 580,
          claude5hUsd: Number(document.getElementById("b-c5")?.value) || 15,
          claude7dUsd: Number(document.getElementById("b-c7")?.value) || 30,
        },
      });
    } else if (action === "rebuild-cache") {
      const res = await callTool("pulse_update_settings", { action: "rebuildCache" });
      if (res?.snapshot) {
        state.snapshot = res.snapshot;
        state.revision = res.snapshot.revision;
        render();
      }
      showToast("本地增量索引已重建完成");
    } else if (action === "copy-markdown") {
      if (state.snapshot) copyText(buildMarkdownReport(state.snapshot), "已复制 Markdown 用量战报");
    } else if (action === "copy-diagnostics") {
      const d = state.errorsData || { errors: [], anomalies: [] };
      const txt = JSON.stringify(
        { generatedAt: new Date().toISOString(), errors: d.errors.slice(0, 20), cacheAnomalies: d.anomalies.slice(0, 20) },
        null,
        2
      );
      copyText(txt, "已复制错误与掉缓存诊断 JSON");
    }
  });

  root.addEventListener("change", async (ev) => {
    const el = ev.target;
    const action = el.getAttribute?.("data-action");
    if (action === "set-range") {
      state.range = el.value;
      state.reqQuery.page = 1;
      await fetchSnapshot(true, true);
    } else if (action === "set-model") {
      state.modelFilter = el.value;
      state.reqQuery.page = 1;
      await fetchSnapshot(true, true);
    } else if (action === "select-session") {
      state.selectedCid = el.value || null;
      await fetchSnapshot(true, true);
    }
  });

  root.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter" && ev.target?.id === "req-search") {
      state.reqQuery.search = ev.target.value || "";
      state.reqQuery.page = 1;
      fetchRequests();
    }
  });

  window.addEventListener("resize", () => {
    const nextNarrow = window.innerWidth < 680;
    if (nextNarrow !== state.isNarrow) {
      state.isNarrow = nextNarrow;
      render();
    } else if (state.heatmapPinnedRight) {
      const wrap = document.getElementById("heatmap-scroll");
      if (wrap) wrap.scrollLeft = wrap.scrollWidth;
    }
  });

  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "visible" && state.liveEnabled && state.connected) {
      fetchSnapshot(false);
    }
  });
}

// ---------------- Bootstrap (MCP Apps Lifecycle) ----------------

initTooltip();
initCopyModal();
initEvents();

app.ontoolinput = () => {};

app.ontoolresult = (result) => {
  const sc = result?.structuredContent;
  if (!sc) return;
  if (sc.surface) {
    state.surface = sc.surface;
  }
  if (sc.snapshot) {
    state.snapshot = sc.snapshot;
    state.revision = sc.snapshot.revision;
    if (!state.selectedCid && sc.snapshot.latestSession?.cid) {
      state.selectedCid = sc.snapshot.latestSession.cid;
    }
    render();
    restartPollTimer();
  }
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
};

async function start() {
  // Safety fallback so UI always reveals even if a host omits theme context
  const themeRevealTimer = setTimeout(() => {
    document.documentElement.classList.add("theme-ready");
  }, 220);

  try {
    await app.connect();
    state.connected = true;
    clearTimeout(themeRevealTimer);
    applyHostContext(app.getHostContext());

    setTimeout(() => {
      if (!state.snapshot) {
        fetchSnapshot(true).then(() => restartPollTimer());
      }
    }, 350);
  } catch (err) {
    clearTimeout(themeRevealTimer);
    document.documentElement.classList.add("theme-ready");
    const root = document.getElementById("app");
    if (root) {
      root.innerHTML = `<div class="empty-state">无法连接到 Antigravity MCP App 宿主：${esc(err?.message || err)}</div>`;
    }
  }
}

start();
