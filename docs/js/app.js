// Quiz Video Studio v2 — Brand-New Unified Studio Controller
// Features:
//  - Smart Max-Fit Typography Engine (always largest safe text size in every video)
//  - Dual Question Authoring (Bulk Text + Interactive Visual Question Card Builder)
//  - Live 5-Phase Stage Inspector, Interactive Scrubber, Filmstrip Deck & Fullscreen Dialog
//  - All 6 Free Natural Arabic Voiceover Engines (Edge Neural, Gemini 3.8, Azure F0, Google Cloud, Mic/MP3, Offline Preview)
//  - Browser-Native MP4 (WebCodecs H.264 + AAC/Opus + FastStart) & Optional Playwright+FFmpeg Server Engine

import { SAMPLES, QUESTION_TEMPLATE } from "./samples.js";
import { parseQuestionsText, serializeQuestionsToText, splitIntoStructuredCards, toEngDigits } from "./parser.js";
import {
  buildFullSoundtrack,
  decodeCustomMusicFile,
  playPcmBuffer,
  stopPreviewAudio,
  unlockAudio
} from "./audio.js";
import {
  SIZE_DIMS,
  THEMES,
  drawBumperFrame,
  drawQuizFrame,
  drawSplashFrame
} from "./renderer.js";
import {
  buildTimeline,
  detectBrowserCapabilities,
  exportVideoInBrowser,
  exportVideoViaServer,
  renderTimelineAt
} from "./exporter.js";
import {
  DEFAULT_PRONUNCIATION_RULES,
  buildColabBatchTtsScript,
  buildQuestionScripts,
  decodeAudioBufferToPcm,
  isNativeAndroidEdgeTtsAvailable,
  prepareVoiceTracksForQuestions,
  speakBrowserPreview,
  stopBrowserPreview,
  synthesizeTextSegment
} from "./tts.js";

const STORAGE_KEY = "quiz_video_studio_v4";
const COLOR_SCHEME_KEY = "studio-color-scheme";
const $ = (id) => document.getElementById(id);

const STATE = {
  editorMode: "bulk", // "bulk" | "visual"
  previewScene: "question", // "question" | "bumper" | "intro" | "outro"
  previewPhase: "final", // "q_only" | "opts" | "timer" | "reveal" | "final"
  answerMode: "classic",
  expLayout: "box",
  theme: "chemistry_dark",
  musicStyle: "calm_piano",
  sizeKey: "1920x1080",
  fontFamily: "Cairo",
  pattern: "hex",
  timerStyle: "ring",
  transition: "fade",
  wmPos: "bottom-left",
  engineMode: "browser",
  voiceProvider: "none",
  voiceScope: "q_ans_exp"
};

let PARSED_QS = [];
let CUR_IDX = 0;
let CUSTOM_MUSIC_PCM = null;
let ASSETS = {
  logoImg: null,
  qrImg: null,
  diagramMap: new Map(), // Map<qNum, HTMLImageElement>
  diagramUrlMap: new Map() // Map<qNum, objectURL for visual editor thumb>
};

const RECORDED_VOICE_MAP = new Map();
const UPLOADED_VOICE_MAP = new Map();

let ACTIVE_RECORDER = null;
let ACTIVE_REC_TARGET = null;

let ANIM_RAF = null;
let IS_PLAYING_PREVIEW = false;
let ANIM_PREVIEW_TOKEN = 0;
let ANIM_ABORT = null;
let IS_TESTING_AUDIO = false;
let IS_SERVER_AVAILABLE = false;
let EXPORT_ABORT = null;
let LAST_VIDEO_URL = null;
let LAST_VIDEO_BLOB = null;
let LAST_VIDEO_NAME = "chemistry_model2.mp4";
let LAST_NATIVE_VIDEO_URI = null;
let SAVE_TIMER = null;
let RENDER_RAF = null;
let BROWSER_CAPS = null;
let CUR_SINGLE_TIMELINE = null;
let SCRUB_TRANS_A = null;
let SCRUB_TRANS_B = null;

const VOICE_LABELS = {
  none: "صامت",
  edge: "Edge Neural",
  gemini: "Gemini 3.8",
  azure: "Azure F0",
  google_cloud: "Google Cloud",
  record_upload: "صوتك / MP3"
};

const LETTERS = ["أ", "ب", "ج", "د", "ه"];

function fmtMMSS(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    t.hidden = true;
  }, 2900);
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => resolve({ img, url });
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("تعذر قراءة الصورة"));
    };
    img.src = url;
  });
}

// =========================================================================
// 1. MODERN WEB PLATFORM ENHANCEMENTS (Dark-Mode Toggle, Dialog, Popover, Tabs)
// =========================================================================

// Two-state comfort theme toggle (follows Modern Web Guidance dark-mode-toggle)
function initStudioThemeToggle() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const sysDark = window.matchMedia("(prefers-color-scheme: dark)");

  const applyMeta = (val) => {
    meta.content = val === "light" || val === "dark" ? val : "light dark";
  };

  $("btnThemeToggle").addEventListener("click", () => {
    let stored = null;
    try { stored = localStorage.getItem(COLOR_SCHEME_KEY); } catch (_) {}
    const sysScheme = sysDark.matches ? "dark" : "light";
    const rendered = stored === "light" || stored === "dark" ? stored : sysScheme;
    const target = rendered === "dark" ? "light" : "dark";

    if (target === sysScheme) {
      try { localStorage.removeItem(COLOR_SCHEME_KEY); } catch (_) {}
      applyMeta("light dark");
    } else {
      try { localStorage.setItem(COLOR_SCHEME_KEY, target); } catch (_) {}
      applyMeta(target);
    }
  });

  window.addEventListener("storage", (e) => {
    if (e.key === COLOR_SCHEME_KEY) applyMeta(e.newValue);
  });
}

// Fallback for <dialog closedby="any"> where unsupported (e.g., Safari)
function initDialogFallbacks() {
  if (!("closedBy" in HTMLDialogElement.prototype)) {
    const isOutside = (e, dialog) => {
      const r = dialog.getBoundingClientRect();
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
    };
    document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
      let pressedOutside = false;
      dialog.addEventListener("pointerdown", (e) => {
        pressedOutside = isOutside(e, dialog);
      });
      dialog.addEventListener("pointerup", (e) => {
        if (pressedOutside && isOutside(e, dialog)) dialog.close();
      });
    });
  }
}

// Popover feature-detection & anchor-positioning fallback for #studioMoreMenu
function initPopoverMenu() {
  if (!Object.hasOwn(HTMLElement.prototype, "popover")) {
    import("https://unpkg.com/@oddbird/popover-polyfill@latest/dist/popover.min.js").catch(() => {});
  }

  const trigger = $("btnMoreMenu");
  const menu = $("studioMoreMenu");
  if (!trigger || !menu) return;

  const positionFallback = () => {
    if (CSS.supports("position-area", "block-end")) return;
    const tr = trigger.getBoundingClientRect();
    const mw = menu.offsetWidth || 225;
    const left = Math.max(8, Math.min(window.innerWidth - mw - 8, tr.left));
    const top = Math.min(window.innerHeight - (menu.offsetHeight || 220) - 8, tr.bottom + 6);
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  };

  menu.addEventListener("toggle", (e) => {
    const opened = e.newState === "open";
    trigger.setAttribute("aria-expanded", String(opened));
    if (opened) positionFallback();
  });

  menu.querySelectorAll("button").forEach((btn) => {
    btn.addEventListener("click", () => {
      if (typeof menu.hidePopover === "function") {
        try { menu.hidePopover(); } catch (_) {}
      }
    });
  });
}

// Accessible 5-Tab Inspector with RTL keyboard navigation, mobile bottom nav sync & find-in-page beforematch
function initInspectorTabs() {
  const tablist = document.querySelector(".inspector-tabs");
  const tabs = Array.from(tablist.querySelectorAll('[role="tab"]'));
  const panels = tabs.map((t) => $(t.dataset.panel));
  const mbnBtns = Array.from(document.querySelectorAll("#mobileBottomNav .mbn-btn"));

  function activateTab(targetTab, { moveFocus = false, scrollToInspector = false } = {}) {
    const targetPanelId = targetTab.dataset.panel;
    tabs.forEach((tab, idx) => {
      const active = tab === targetTab;
      tab.setAttribute("aria-selected", String(active));
      tab.tabIndex = active ? 0 : -1;
      const panel = panels[idx];
      if (panel) {
        if (active) {
          panel.removeAttribute("hidden");
        } else {
          panel.hidden = "until-found";
        }
      }
    });
    mbnBtns.forEach((btn) => {
      const active = btn.dataset.panel === targetPanelId;
      btn.classList.toggle("active", active);
      if (active) btn.setAttribute("aria-current", "page");
      else btn.removeAttribute("aria-current");
    });
    targetTab.scrollIntoView({ block: "nearest", inline: "nearest" });
    if (scrollToInspector && window.innerWidth <= 900) {
      document.querySelector(".inspector-pane")?.scrollIntoView({ behavior: "smooth", block: "start" });
    }
    if (moveFocus) targetTab.focus();
  }

  tabs.forEach((tab) => {
    tab.addEventListener("click", () => activateTab(tab));
  });

  mbnBtns.forEach((btn) => {
    btn.addEventListener("click", () => {
      const t = tabs.find((x) => x.dataset.panel === btn.dataset.panel);
      if (t) activateTab(t, { scrollToInspector: true });
    });
  });

  tablist.addEventListener("keydown", (e) => {
    const idx = tabs.indexOf(document.activeElement);
    if (idx < 0) return;
    // In RTL, ArrowLeft advances forward (next tab), ArrowRight goes back
    let next = -1;
    if (e.key === "ArrowLeft") next = (idx + 1) % tabs.length;
    else if (e.key === "ArrowRight") next = (idx - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next >= 0) {
      e.preventDefault();
      activateTab(tabs[next], { moveFocus: true });
    }
  });

  // Auto-open hidden="until-found" tab panel on browser Find-in-Page
  panels.forEach((panel, idx) => {
    panel?.addEventListener("beforematch", () => activateTab(tabs[idx]));
  });

  window._selectStudioTab = (panelId) => {
    const t = tabs.find((x) => x.dataset.panel === panelId);
    if (t) activateTab(t);
  };
}

// =========================================================================
// 2. CONFIGURATION, QUESTIONS & METRICS
// =========================================================================

function getSelectedQuestions() {
  if (!PARSED_QS.length) return [];
  const startI = Math.max(1, parseInt($("inQFrom").value, 10) || 1);
  const endI = parseInt($("inQTo").value, 10) || PARSED_QS.length;
  let sel = PARSED_QS.filter((q) => q.num >= startI && q.num <= endI);
  if (!sel.length) sel = PARSED_QS.slice(startI - 1, endI);
  if (!sel.length) sel = PARSED_QS;
  return sel;
}

function getVoiceConfig() {
  return {
    provider: STATE.voiceProvider,
    scope: STATE.voiceScope,
    answerPhrase: $("inAnswerPhrase")?.value.trim() || "الإجابة الصح هي {letter}",
    speakQNumPrefix: !!$("chkSpeakQNum")?.checked,
    customPronunciation: $("inPronunciationRules")?.value ?? DEFAULT_PRONUNCIATION_RULES,
    voiceVol: parseFloat($("slVoiceVol").value),
    autoDucking: $("chkAutoDuck").checked,
    edgeVoice: $("selEdgeVoice").value,
    edgeRate: $("selEdgeRate").value,
    serverUrl: $("inEdgeServerUrl").value.trim() || $("inServerUrl").value.trim(),
    geminiKey: $("inGeminiKey").value.trim(),
    geminiVoice: $("selGeminiVoice").value,
    geminiStyle: $("selGeminiStyle").value,
    geminiModel: $("selGeminiModel").value,
    azureKey: $("inAzureKey").value.trim(),
    azureRegion: $("inAzureRegion").value.trim() || "eastus",
    azureVoice: $("selAzureVoice").value,
    gcloudKey: $("inGcloudKey").value.trim(),
    gcloudVoice: $("selGcloudVoice").value
  };
}

function buildConfig() {
  return {
    answerMode: STATE.answerMode,
    expLayout: STATE.expLayout,
    showCheckmark: $("chkShowCheck") ? $("chkShowCheck").checked : true,
    wrongDimOpacity: $("slWrongDim") ? parseFloat($("slWrongDim").value) : 0.42,
    highlightKw: $("chkHlKw").checked,
    enableQuestionBumper: $("chkBumper") ? $("chkBumper").checked : true,
    bumperTitle: $("inBumperTitle")?.value.trim() || "السؤال رقم {n}",
    bumperSec: $("slBumperSec") ? parseFloat($("slBumperSec").value) : 1.0,
    theme: STATE.theme,
    useCustomColors: $("chkCustomColors").checked,
    customBg: $("colBg").value,
    customAccent: $("colAccent").value,
    customText: $("colText").value,
    customCorrectBg: $("colCorrect").value,
    customOptBg: $("colOpt").value,
    musicStyle: STATE.musicStyle,
    musicVol: parseFloat($("slMusicVol").value),
    sfxVol: parseFloat($("slSfxVol").value),
    voiceVol: parseFloat($("slVoiceVol").value),
    autoDucking: $("chkAutoDuck").checked,
    autoTiming: $("chkAutoTiming").checked,
    silentTimer: $("chkSilentTimer") ? $("chkSilentTimer").checked : true,
    qReadSec: parseFloat($("slQRead").value),
    optStepSec: 0.40,
    timerSec: parseInt($("slTimer").value, 10),
    ansHoldSec: parseFloat($("slAnsHold").value),
    expHoldSec: parseFloat($("slExpHold").value),
    postExpPauseSec: $("slPostExpPause") ? parseFloat($("slPostExpPause").value) : 1.0,
    sizeKey: STATE.sizeKey,
    fontFamily: STATE.fontFamily,
    autoMaxText: $("chkAutoMaxText").checked,
    textScale: parseFloat($("slTextScale").value),
    qSize: parseInt($("slQSize").value, 10),
    optSize: parseInt($("slOptSize").value, 10),
    expSize: parseInt($("slExpSize").value, 10),
    lineHeight: 1.46,
    pattern: STATE.pattern,
    timerStyle: STATE.timerStyle,
    transition: STATE.transition,
    totalDisplay: parseInt($("inTotalDisp").value, 10) || 0,
    topTitle: $("inTopTitle").value.trim() || "مراجعة الكيمياء — النموذج الثاني",
    footRight: $("inFootRight").value.trim(),
    footCenter: $("inFootCenter").value.trim(),
    showProgressLine: $("chkProgLine").checked,
    enableIntro: $("chkIntro").checked,
    introTitle: $("inIntroTitle").value.trim() || $("inTopTitle").value.trim() || "مراجعة الكيمياء",
    introSub: $("inIntroSub").value.trim(),
    introSec: $("slIntroSec") ? parseFloat($("slIntroSec").value) : 3.0,
    enableOutro: $("chkOutro").checked,
    outroTitle: $("inOutroTitle").value.trim(),
    outroSub: $("inOutroSub").value.trim(),
    outroSec: $("slOutroSec") ? parseFloat($("slOutroSec").value) : 3.0,
    wmText: $("inWmText").value.trim(),
    wmPos: STATE.wmPos,
    wmOpacity: parseFloat($("slWmOpacity").value),
    outputFilename: $("inOutputFilename")?.value.trim() || "chemistry_model2.mp4"
  };
}

function buildLocalVoiceMap(questions) {
  const map = new Map();
  for (const q of questions) {
    const entry = {};
    const rec = RECORDED_VOICE_MAP.get(q.num);
    const up = UPLOADED_VOICE_MAP.get(q.num);
    if (rec?.q || up?.q) entry.q = rec?.q || up?.q;
    if (up?.ans) entry.ans = up.ans;
    if (rec?.exp || up?.exp) entry.exp = rec?.exp || up?.exp;
    if (up?.full && !entry.q && !entry.exp) entry.exp = up.full;
    if (Object.keys(entry).length) map.set(q.num, entry);
  }
  return map;
}

function updateSummaryMetrics() {
  const sel = getSelectedQuestions();
  const cfg = buildConfig();
  const [w, h] = SIZE_DIMS[cfg.sizeKey] || [1920, 1080];
  const ratioLabel = w > h ? "16:9" : w < h ? "9:16" : "1:1";

  $("topQCount").textContent = String(sel.length);
  $("tabBadgeQ").textContent = String(PARSED_QS.length);
  $("topSizeBadge").textContent = `${w}×${h}`;
  $("canvasDimsReadout").textContent = `${w} × ${h} (${ratioLabel})`;

  let durStr = "00:00";
  if (sel.length) {
    const localVoice = STATE.voiceProvider === "record_upload" ? buildLocalVoiceMap(sel) : null;
    const tl = buildTimeline(cfg, sel, localVoice);
    durStr = fmtMMSS(tl.totalSec);
  }
  $("topDuration").innerHTML = `<strong>${durStr}</strong>`;

  // Export tab summary tiles
  $("sumQCount").textContent = sel.length === 1 ? "سؤال واحد" : `${sel.length} سؤال`;
  $("sumDuration").textContent = durStr;
  $("sumFormat").textContent = `${w}×${h} (${ratioLabel})`;
  const textModeTxt = cfg.autoMaxText ? `تكبير ذكي ${Math.round(cfg.textScale * 100)}%` : "خط يدوي";
  const voiceTxt = VOICE_LABELS[STATE.voiceProvider] || "صامت";
  $("sumMeta").textContent = `${textModeTxt} • ${voiceTxt}`;
}

// =========================================================================
// 3. LIVE STAGE RENDERING, 5-PHASE INSPECTOR, SCRUBBER & FULLSCREEN
// =========================================================================

function getFallbackQuestion() {
  return {
    num: 1,
    topic: "",
    questionRaw: "الصق أسئلتك أو أضف سؤالاً من تبويب «الأسئلة» للمعاينة الفورية...",
    options: [
      { letter: "أ", raw: "الاختيار الأول" },
      { letter: "ب", raw: "الإجابة الصحيحة" },
      { letter: "ج", raw: "الاختيار الثالث" }
    ],
    correctIndex: 1,
    correctLetter: "ب",
    expRaw: "هنا يظهر التعليل والتفسير العلمي بأكبر حجم خط واضح تلقائياً داخل الشاشة.",
    cards: [{ kind: "core", icon: "💡", title: "الفكرة الأساسية", raw: "هنا يظهر التعليل والتفسير العلمي بأكبر حجم خط واضح تلقائياً داخل الشاشة." }]
  };
}

function buildPhaseState(q, cfg, phaseKey) {
  const lifted = cfg.answerMode === "lift";
  if (phaseKey === "q_only") {
    return {
      phase: 0.4,
      visibleOpts: 0,
      revealAnswer: false,
      liftedStage: false,
      showExp: false,
      timerNum: 0
    };
  }
  if (phaseKey === "opts") {
    return {
      phase: 1.0,
      visibleOpts: q.options.length,
      revealAnswer: false,
      liftedStage: false,
      showExp: false,
      timerNum: 0
    };
  }
  if (phaseKey === "timer") {
    return {
      phase: 1.4,
      visibleOpts: q.options.length,
      revealAnswer: false,
      liftedStage: false,
      showExp: false,
      timerNum: Math.max(1, cfg.timerSec || 3),
      timerFrac: 0.66
    };
  }
  if (phaseKey === "reveal") {
    return {
      phase: 1.8,
      visibleOpts: q.options.length,
      revealAnswer: true,
      liftedStage: false,
      showExp: false,
      timerNum: 0
    };
  }
  // Default: "final" (Answer + Explanation)
  return {
    phase: 2.2,
    visibleOpts: q.options.length,
    revealAnswer: true,
    liftedStage: lifted,
    liftP: 1.0,
    showExp: !!q.expRaw,
    expAlpha: 1.0,
    timerNum: 0
  };
}

function scheduleCanvasRender() {
  if (IS_PLAYING_PREVIEW) return;
  if (RENDER_RAF) cancelAnimationFrame(RENDER_RAF);
  RENDER_RAF = requestAnimationFrame(() => {
    RENDER_RAF = null;
    renderStaticPreview();
  });
}

function updateScrubberBoundsForCurrentQ() {
  const q = PARSED_QS[CUR_IDX] || getFallbackQuestion();
  const cfg = buildConfig();
  const singleCfg = { ...cfg, enableIntro: false, enableOutro: false, transition: "none" };
  const localVoice = STATE.voiceProvider === "record_upload" ? buildLocalVoiceMap([q]) : null;
  CUR_SINGLE_TIMELINE = buildTimeline(singleCfg, [q], localVoice);
  const totalSec = Math.max(0.5, CUR_SINGLE_TIMELINE.totalSec);
  $("scrubTotalTime").textContent = fmtMMSS(totalSec);

  const phaseFrac = {
    q_only: 0.14,
    opts: 0.34,
    timer: 0.50,
    reveal: 0.65,
    final: 0.98
  }[STATE.previewPhase] ?? 0.98;

  $("stageScrubber").value = String(Math.round(phaseFrac * 100));
  $("scrubCurTime").textContent = fmtMMSS(totalSec * phaseFrac);
}

function renderStaticPreview() {
  const cfg = buildConfig();
  const [width, height] = SIZE_DIMS[cfg.sizeKey] || [1920, 1080];
  const canvas = $("previewCanvas");
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", { alpha: false });

  if (STATE.previewScene === "bumper") {
    const q = PARSED_QS[CUR_IDX] || getFallbackQuestion();
    const totalQ = PARSED_QS.length || 10;
    drawBumperFrame(ctx, {
      width,
      height,
      cfg,
      qNum: q.num,
      qIndex: Math.min(CUR_IDX, totalQ - 1),
      totalQ,
      progress: 0.52,
      phase: 1.0
    });
    $("maxFitReadout").textContent = `🎬 شاشة انتقال قبل السؤال — «${(cfg.bumperTitle || "السؤال رقم {n}").replace(/\{n\}/g, String(q.num))}» (${cfg.bumperSec} ث)`;
    syncFullscreenCanvasIfOpen();
    updateSummaryMetrics();
    return;
  }

  if (STATE.previewScene === "intro" || STATE.previewScene === "outro") {
    drawSplashFrame(ctx, {
      width,
      height,
      cfg,
      assets: ASSETS,
      kind: STATE.previewScene,
      phase: 1.0
    });
    $("maxFitReadout").textContent = STATE.previewScene === "intro"
      ? `🎬 شاشة المقدمة (${cfg.introSec} ث) — تكبير تلقائي للعنوان والوصف`
      : `🏁 شاشة الختام (${cfg.outroSec} ث) — تكبير تلقائي للرسالة ورمز QR`;
    syncFullscreenCanvasIfOpen();
    updateSummaryMetrics();
    return;
  }

  const q = PARSED_QS[CUR_IDX] || getFallbackQuestion();
  const totalQ = PARSED_QS.length || 1;
  const st = buildPhaseState(q, cfg, STATE.previewPhase);

  const metrics = drawQuizFrame(ctx, {
    width,
    height,
    cfg,
    q,
    qIndex: Math.min(CUR_IDX, totalQ - 1),
    totalQ,
    assets: ASSETS,
    state: st
  });

  if (metrics) {
    const modeLabel = cfg.autoMaxText ? "✨ تكبير ذكي" : "📏 خط يدوي";
    const expPart = st.showExp && q.expRaw ? ` • الشرح ${metrics.expFs}px` : "";
    $("maxFitReadout").textContent = `${modeLabel}: السؤال ${metrics.qFs}px • الاختيارات ${metrics.optFs}px${expPart} (ملء الشاشة ${metrics.fillPct}%)`;
  }

  updateScrubberBoundsForCurrentQ();
  syncFullscreenCanvasIfOpen();
  updateSummaryMetrics();
  updateMicStatusUI();
}

function syncFullscreenCanvasIfOpen() {
  const dlg = $("fullscreenDialog");
  if (!dlg || !dlg.open) return;
  const src = $("previewCanvas");
  const dst = $("fullscreenCanvas");
  if (dst.width !== src.width || dst.height !== src.height) {
    dst.width = src.width;
    dst.height = src.height;
  }
  dst.getContext("2d", { alpha: false }).drawImage(src, 0, 0);
  const q = PARSED_QS[CUR_IDX];
  $("fsMetaText").textContent = q
    ? `سؤال ${q.num} من ${PARSED_QS.length} — ${$("maxFitReadout").textContent}`
    : $("maxFitReadout").textContent;
}

// Live Scrubber Drag
$("stageScrubber").addEventListener("input", () => {
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
  if (STATE.previewScene !== "question") setPreviewScene("question");

  const q = PARSED_QS[CUR_IDX] || getFallbackQuestion();
  const cfg = buildConfig();
  const singleCfg = { ...cfg, enableIntro: false, enableOutro: false, transition: "none" };
  if (!CUR_SINGLE_TIMELINE) {
    const localVoice = STATE.voiceProvider === "record_upload" ? buildLocalVoiceMap([q]) : null;
    CUR_SINGLE_TIMELINE = buildTimeline(singleCfg, [q], localVoice);
  }
  const frac = parseFloat($("stageScrubber").value) / 100;
  const tSec = Math.max(0, Math.min(CUR_SINGLE_TIMELINE.totalSec - 0.01, CUR_SINGLE_TIMELINE.totalSec * frac));
  $("scrubCurTime").textContent = fmtMMSS(tSec);

  const [width, height] = SIZE_DIMS[cfg.sizeKey] || [1280, 720];
  const canvas = $("previewCanvas");
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  if (!SCRUB_TRANS_A || SCRUB_TRANS_A.width !== width || SCRUB_TRANS_A.height !== height) {
    SCRUB_TRANS_A = document.createElement("canvas");
    SCRUB_TRANS_A.width = width; SCRUB_TRANS_A.height = height;
    SCRUB_TRANS_B = document.createElement("canvas");
    SCRUB_TRANS_B.width = width; SCRUB_TRANS_B.height = height;
  }
  const ctx = canvas.getContext("2d", { alpha: false });
  renderTimelineAt(ctx, CUR_SINGLE_TIMELINE, tSec, {
    width, height, cfg: singleCfg, assets: ASSETS, transA: SCRUB_TRANS_A, transB: SCRUB_TRANS_B
  });
  syncFullscreenCanvasIfOpen();
});

// Animated Preview Player
function stopAnimatedPreview({ keepFrame = false } = {}) {
  ANIM_PREVIEW_TOKEN++;
  if (ANIM_ABORT) {
    try { ANIM_ABORT.abort(); } catch (_) {}
    ANIM_ABORT = null;
  }
  if (ANIM_RAF) {
    cancelAnimationFrame(ANIM_RAF);
    ANIM_RAF = null;
  }
  IS_PLAYING_PREVIEW = false;
  stopPreviewAudio();
  stopBrowserPreview();
  $("playPreviewLabel").textContent = "معاينة متحركة";
  $("btnPlayPreview").classList.remove("btn-danger");
  $("btnPlayPreview").classList.add("btn-primary");
  if (!keepFrame) renderStaticPreview();
}

async function toggleAnimatedPreview() {
  if (IS_PLAYING_PREVIEW) {
    stopAnimatedPreview();
    return;
  }
  if (!PARSED_QS.length) {
    showToast("⚠️ أضف سؤالاً واحداً على الأقل للمعاينة");
    return;
  }

  // Unlock browser audio synchronously inside user gesture before any async TTS call
  const vCfg = getVoiceConfig();
  const needsAsyncTts =
    vCfg.provider === "gemini" ||
    vCfg.provider === "azure" ||
    vCfg.provider === "google_cloud" ||
    vCfg.provider === "edge";

  unlockAudio({ primeElement: needsAsyncTts });
  stopAudioTestUI({ stopAudio: true });
  stopBrowserPreview();

  const myToken = ++ANIM_PREVIEW_TOKEN;
  setPreviewScene("question");
  const cfg = buildConfig();
  const q = PARSED_QS[CUR_IDX];
  const singleCfg = { ...cfg, enableIntro: false, enableOutro: false, transition: "none" };

  IS_PLAYING_PREVIEW = true;
  $("btnPlayPreview").classList.remove("btn-primary");
  $("btnPlayPreview").classList.add("btn-danger");

  let voiceMap = null;
  if (vCfg.provider === "record_upload") {
    voiceMap = buildLocalVoiceMap([q]);
  } else if (needsAsyncTts) {
    const canTryEdge = vCfg.provider === "edge" && (!!vCfg.serverUrl || IS_SERVER_AVAILABLE);
    const canTryKeyed =
      (vCfg.provider === "gemini" && !!vCfg.geminiKey) ||
      (vCfg.provider === "azure" && !!vCfg.azureKey) ||
      (vCfg.provider === "google_cloud" && !!vCfg.gcloudKey);

    if (canTryEdge || canTryKeyed) {
      $("playPreviewLabel").textContent = "تجهيز الصوت...";
      ANIM_ABORT = new AbortController();
      try {
        voiceMap = await prepareVoiceTracksForQuestions({
          questions: [q],
          voiceCfg: vCfg,
          recordedVoiceMap: RECORDED_VOICE_MAP,
          uploadedVoiceMap: UPLOADED_VOICE_MAP,
          signal: ANIM_ABORT.signal
        });
      } catch (err) {
        if (err?.name === "AbortError" || myToken !== ANIM_PREVIEW_TOKEN) return;
        showToast(`⚠️ تعذر التعليق الصوتي في المعاينة — سيتم تشغيل الموسيقى والمؤثرات`);
      } finally {
        ANIM_ABORT = null;
      }
      if (myToken !== ANIM_PREVIEW_TOKEN || !IS_PLAYING_PREVIEW) return;
    } else if (vCfg.provider === "edge") {
      showToast("💡 Edge Neural يحتاج رابط سيرفر أو سكربت Colab — جاري تشغيل الموسيقى والمؤثرات");
    } else {
      showToast("💡 أدخل مفتاح API في تبويب «الصوت» لسماع التعليق الصوتي — جاري تشغيل الموسيقى");
    }
  }

  const timeline = buildTimeline(singleCfg, [q], voiceMap);
  CUR_SINGLE_TIMELINE = timeline;
  const totalSec = timeline.totalSec;
  const [width, height] = SIZE_DIMS[cfg.sizeKey] || [1280, 720];
  const canvas = $("previewCanvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });

  const transA = document.createElement("canvas");
  transA.width = width; transA.height = height;
  const transB = document.createElement("canvas");
  transB.width = width; transB.height = height;

  const hasMusic = cfg.musicVol > 0.005 && (cfg.musicStyle !== "none" || !!CUSTOM_MUSIC_PCM);
  const hasSfx = cfg.sfxVol > 0.005;
  const hasVoice = (timeline.voiceEvents?.length || 0) > 0;
  if (!hasMusic && !hasSfx && !hasVoice) {
    showToast("🔇 الصوت مكتوم حالياً — ارفع مستوى الموسيقى أو المؤثرات من تبويب «الصوت»");
  }

  const pcm = buildFullSoundtrack({
    totalSec,
    sfxEvents: timeline.sfxEvents,
    voiceEvents: timeline.voiceEvents,
    musicVol: cfg.musicVol,
    sfxVol: cfg.sfxVol,
    voiceVol: cfg.voiceVol,
    autoDucking: cfg.autoDucking,
    musicStyle: cfg.musicStyle,
    customMusicPcm: CUSTOM_MUSIC_PCM
  });

  $("playPreviewLabel").textContent = "إيقاف";
  $("scrubTotalTime").textContent = fmtMMSS(totalSec);

  playPcmBuffer(pcm);
  const startTime = performance.now();

  const tick = (now) => {
    if (!IS_PLAYING_PREVIEW || myToken !== ANIM_PREVIEW_TOKEN) return;
    const elapsed = (now - startTime) / 1000;
    if (elapsed >= totalSec) {
      stopAnimatedPreview();
      return;
    }
    $("stageScrubber").value = String(Math.round((elapsed / totalSec) * 100));
    $("scrubCurTime").textContent = fmtMMSS(elapsed);
    renderTimelineAt(ctx, timeline, elapsed, {
      width, height, cfg: singleCfg, assets: ASSETS, transA, transB
    });
    syncFullscreenCanvasIfOpen();
    ANIM_RAF = requestAnimationFrame(tick);
  };
  ANIM_RAF = requestAnimationFrame(tick);
}

$("btnPlayPreview").addEventListener("click", toggleAnimatedPreview);

// Scene & Phase Switchers
function setPreviewScene(scene) {
  STATE.previewScene = scene;
  document.querySelectorAll('[data-scene]').forEach((t) => {
    const active = t.dataset.scene === scene;
    t.classList.toggle("active", active);
    t.setAttribute("aria-selected", String(active));
  });
  $("phaseStrip").style.display = scene === "question" ? "flex" : "none";
  scheduleCanvasRender();
}

document.querySelectorAll("[data-scene]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
    setPreviewScene(btn.dataset.scene);
  });
});

document.querySelectorAll("[data-phase]").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
    STATE.previewPhase = btn.dataset.phase;
    document.querySelectorAll("[data-phase]").forEach((p) => {
      p.classList.toggle("active", p.dataset.phase === STATE.previewPhase);
    });
    if (STATE.previewScene !== "question") setPreviewScene("question");
    else scheduleCanvasRender();
  });
});

// PNG Snapshot & Fullscreen Modal & Mobile Pin
function downloadCurrentPng() {
  const canvas = $("previewCanvas");
  const a = document.createElement("a");
  const qNum = PARSED_QS[CUR_IDX]?.num || 1;
  a.href = canvas.toDataURL("image/png");
  a.download = STATE.previewScene === "question" ? `question_${qNum}.png` : `${STATE.previewScene}.png`;
  a.click();
  showToast("📸 تم حفظ الإطار كصورة PNG عالية الدقة");
}

$("btnSavePng").addEventListener("click", downloadCurrentPng);
$("btnFsPng").addEventListener("click", downloadCurrentPng);

$("btnFullscreen").addEventListener("click", () => {
  const dlg = $("fullscreenDialog");
  dlg.showModal();
  syncFullscreenCanvasIfOpen();
});

$("btnOpenGuide").addEventListener("click", () => {
  $("guideDialog").showModal();
});

$("btnPinStage").addEventListener("click", () => {
  const pinned = $("theaterPane").classList.toggle("mobile-pinned");
  $("btnPinStage").classList.toggle("btn-active", pinned);
  $("btnPinStage").setAttribute("aria-pressed", String(pinned));
  $("btnPinStage").textContent = pinned ? "📌 مثبتة" : "📌 تثبيت";
});

// =========================================================================
// 4. FILMSTRIP DECK + DUAL QUESTION AUTHORING (BULK TEXT <-> VISUAL CARDS)
// =========================================================================

function renderFilmstrip() {
  const track = $("filmstripTrack");
  track.innerHTML = "";
  if (!PARSED_QS.length) {
    const empty = document.createElement("span");
    empty.className = "ctrl-hint";
    empty.textContent = "لا توجد أسئلة بعد";
    track.appendChild(empty);
    return;
  }

  PARSED_QS.forEach((q, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "q-pill" + (idx === CUR_IDX ? " active" : "");
    btn.setAttribute("role", "listitem");
    btn.title = q.questionRaw.slice(0, 80);

    const hasDiag = ASSETS.diagramMap.has(q.num);
    const hasVoice = RECORDED_VOICE_MAP.has(q.num) || UPLOADED_VOICE_MAP.has(q.num);
    const icons = (hasDiag ? " 🖼️" : "") + (hasVoice ? " 🎙️" : "");
    btn.innerHTML = `<span>س ${q.num}</span>${icons ? `<span class="q-dot-meta">${icons}</span>` : ""}`;
    btn.addEventListener("click", () => selectQuestionIndex(idx));
    track.appendChild(btn);

    if (idx === CUR_IDX) {
      requestAnimationFrame(() => btn.scrollIntoView({ block: "nearest", inline: "nearest" }));
    }
  });
}

function selectQuestionIndex(idx) {
  if (!PARSED_QS.length) return;
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
  CUR_IDX = ((idx % PARSED_QS.length) + PARSED_QS.length) % PARSED_QS.length;
  if (STATE.previewScene !== "question") setPreviewScene("question");
  renderFilmstrip();
  populateVisualEditor();
  scheduleCanvasRender();
}

$("btnPrevQ").addEventListener("click", () => selectQuestionIndex(CUR_IDX - 1));
$("btnNextQ").addEventListener("click", () => selectQuestionIndex(CUR_IDX + 1));
$("btnFsPrev").addEventListener("click", () => selectQuestionIndex(CUR_IDX - 1));
$("btnFsNext").addEventListener("click", () => selectQuestionIndex(CUR_IDX + 1));

function setEditorMode(mode) {
  STATE.editorMode = mode === "visual" ? "visual" : "bulk";
  const isVisual = STATE.editorMode === "visual";
  $("btnModeBulk").classList.toggle("active", !isVisual);
  $("btnModeBulk").setAttribute("aria-selected", String(!isVisual));
  $("btnModeVisual").classList.toggle("active", isVisual);
  $("btnModeVisual").setAttribute("aria-selected", String(isVisual));
  $("viewBulkEditor").hidden = isVisual;
  $("viewVisualEditor").hidden = !isVisual;
  if (isVisual) populateVisualEditor();
}

$("btnModeBulk").addEventListener("click", () => setEditorMode("bulk"));
$("btnModeVisual").addEventListener("click", () => setEditorMode("visual"));

function populateVisualEditor() {
  if (!PARSED_QS.length) {
    $("veHeading").textContent = "لا يوجد سؤال محدد";
    $("veQuestion").value = "";
    $("veTopic").value = "";
    $("veExplanation").value = "";
    $("veOptList").innerHTML = "";
    $("veDiagThumb").style.display = "none";
    $("btnVeClearDiag").hidden = true;
    return;
  }

  const q = PARSED_QS[CUR_IDX];
  $("veHeading").textContent = `تحرير السؤال ${q.num} (${CUR_IDX + 1} من ${PARSED_QS.length})`;
  $("veQuestion").value = q.questionRaw || "";
  $("veTopic").value = q.topic || "";
  $("veExplanation").value = q.expRaw || "";

  const list = $("veOptList");
  list.innerHTML = "";
  q.options.forEach((opt, oi) => {
    const row = document.createElement("div");
    row.className = "ve-opt-item" + (oi === q.correctIndex ? " is-correct" : "");

    const letBadge = document.createElement("span");
    letBadge.className = "ve-opt-letter";
    letBadge.textContent = opt.letter || LETTERS[oi] || "أ";

    const input = document.createElement("input");
    input.type = "text";
    input.value = opt.raw || "";
    input.placeholder = `نص الاختيار ${letBadge.textContent}`;
    input.setAttribute("aria-label", `الاختيار ${letBadge.textContent}`);
    input.addEventListener("input", () => {
      q.options[oi].raw = input.value;
      commitVisualEdit();
    });

    const corrBtn = document.createElement("button");
    corrBtn.type = "button";
    corrBtn.className = "ve-opt-correct-btn";
    corrBtn.textContent = "✓";
    corrBtn.title = "تحديد كإجابة صحيحة";
    corrBtn.setAttribute("aria-label", `تحديد ${letBadge.textContent} كإجابة صحيحة`);
    corrBtn.setAttribute("aria-pressed", String(oi === q.correctIndex));
    corrBtn.addEventListener("click", () => {
      q.correctIndex = oi;
      q.correctLetter = q.options[oi].letter || LETTERS[oi];
      commitVisualEdit();
      populateVisualEditor();
    });

    row.appendChild(letBadge);
    row.appendChild(input);
    row.appendChild(corrBtn);

    if (q.options.length > 2) {
      const delBtn = document.createElement("button");
      delBtn.type = "button";
      delBtn.className = "btn btn-sm btn-ghost";
      delBtn.textContent = "✕";
      delBtn.title = "حذف هذا الاختيار";
      delBtn.addEventListener("click", () => {
        q.options.splice(oi, 1);
        q.options.forEach((o, k) => { o.letter = LETTERS[k] || "أ"; });
        if (q.correctIndex >= q.options.length) q.correctIndex = q.options.length - 1;
        q.correctLetter = q.options[q.correctIndex].letter;
        commitVisualEdit();
        populateVisualEditor();
      });
      row.appendChild(delBtn);
    }

    list.appendChild(row);
  });

  // Per-question diagram thumbnail
  const diagUrl = ASSETS.diagramUrlMap.get(q.num);
  if (diagUrl && ASSETS.diagramMap.has(q.num)) {
    $("veDiagThumb").src = diagUrl;
    $("veDiagThumb").style.display = "block";
    $("btnVeClearDiag").hidden = false;
  } else {
    $("veDiagThumb").style.display = "none";
    $("btnVeClearDiag").hidden = true;
  }
}

function commitVisualEdit() {
  const q = PARSED_QS[CUR_IDX];
  if (!q) return;
  q.cards = splitIntoStructuredCards(q.expRaw || "");
  $("inQuestions").value = serializeQuestionsToText(PARSED_QS);
  renderFilmstrip();
  scheduleCanvasRender();
}

$("veQuestion").addEventListener("input", () => {
  if (!PARSED_QS[CUR_IDX]) return;
  PARSED_QS[CUR_IDX].questionRaw = $("veQuestion").value;
  commitVisualEdit();
});

$("veTopic").addEventListener("input", () => {
  if (!PARSED_QS[CUR_IDX]) return;
  PARSED_QS[CUR_IDX].topic = $("veTopic").value;
  commitVisualEdit();
});

$("veExplanation").addEventListener("input", () => {
  if (!PARSED_QS[CUR_IDX]) return;
  PARSED_QS[CUR_IDX].expRaw = $("veExplanation").value;
  commitVisualEdit();
});

$("btnVeAddOpt").addEventListener("click", () => {
  const q = PARSED_QS[CUR_IDX];
  if (!q) return;
  if (q.options.length >= LETTERS.length) {
    showToast("الحد الأقصى 5 اختيارات لكل سؤال");
    return;
  }
  const letter = LETTERS[q.options.length];
  q.options.push({ letter, raw: `الاختيار ${q.options.length + 1}` });
  commitVisualEdit();
  populateVisualEditor();
});

function addNewQuestion({ switchToVisual = true } = {}) {
  const nextNum = PARSED_QS.length ? Math.max(...PARSED_QS.map((q) => q.num)) + 1 : 1;
  const newQ = {
    num: nextNum,
    topic: "",
    questionRaw: "اكتب نص السؤال الجديد هنا...",
    options: [
      { letter: "أ", raw: "الاختيار الأول" },
      { letter: "ب", raw: "الإجابة الصحيحة" },
      { letter: "ج", raw: "الاختيار الثالث" },
      { letter: "د", raw: "الاختيار الرابع" }
    ],
    correctIndex: 1,
    correctLetter: "ب",
    expRaw: "اكتب التعليل أو التفسير المختصر هنا.",
    cards: splitIntoStructuredCards("اكتب التعليل أو التفسير المختصر هنا."),
    image: null
  };
  PARSED_QS.push(newQ);
  CUR_IDX = PARSED_QS.length - 1;
  $("inQuestions").value = serializeQuestionsToText(PARSED_QS);
  $("inQTo").value = String(nextNum);
  renderFilmstrip();
  if (switchToVisual) {
    window._selectStudioTab?.("panelQuestions");
    setEditorMode("visual");
  }
  populateVisualEditor();
  scheduleCanvasRender();
  showToast(`✅ تم إضافة السؤال رقم ${nextNum}`);
}

$("btnVeAdd").addEventListener("click", () => addNewQuestion({ switchToVisual: true }));
$("btnQuickAddQ").addEventListener("click", () => addNewQuestion({ switchToVisual: true }));

$("btnVeDup").addEventListener("click", () => {
  const q = PARSED_QS[CUR_IDX];
  if (!q) return;
  const nextNum = Math.max(...PARSED_QS.map((x) => x.num)) + 1;
  const clone = {
    ...q,
    num: nextNum,
    options: q.options.map((o) => ({ ...o })),
    cards: q.cards.map((c) => ({ ...c }))
  };
  PARSED_QS.splice(CUR_IDX + 1, 0, clone);
  CUR_IDX += 1;
  $("inQuestions").value = serializeQuestionsToText(PARSED_QS);
  $("inQTo").value = String(Math.max(parseInt($("inQTo").value, 10) || 1, nextNum));
  renderFilmstrip();
  populateVisualEditor();
  scheduleCanvasRender();
  showToast(`📑 تم تكرار السؤال برقم ${nextNum}`);
});

$("btnVeDel").addEventListener("click", () => {
  if (PARSED_QS.length <= 1) {
    showToast("⚠️ يجب الإبقاء على سؤال واحد على الأقل");
    return;
  }
  PARSED_QS.splice(CUR_IDX, 1);
  if (CUR_IDX >= PARSED_QS.length) CUR_IDX = PARSED_QS.length - 1;
  $("inQuestions").value = serializeQuestionsToText(PARSED_QS);
  renderFilmstrip();
  populateVisualEditor();
  scheduleCanvasRender();
  showToast("🗑️ تم حذف السؤال");
});

$("inVeDiagFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  const q = PARSED_QS[CUR_IDX];
  if (!f || !q) return;
  try {
    const { img, url } = await loadImageFile(f);
    const oldUrl = ASSETS.diagramUrlMap.get(q.num);
    if (oldUrl) URL.revokeObjectURL(oldUrl);
    ASSETS.diagramMap.set(q.num, img);
    ASSETS.diagramUrlMap.set(q.num, url);
    updateDiagInfo();
    populateVisualEditor();
    renderFilmstrip();
    scheduleCanvasRender();
    showToast(`🖼️ تم إرفاق صورة الرسم للسؤال ${q.num}`);
  } catch (_) {
    showToast("❌ تعذر قراءة الصورة");
  }
  e.target.value = "";
});

$("btnVeClearDiag").addEventListener("click", () => {
  const q = PARSED_QS[CUR_IDX];
  if (!q) return;
  const oldUrl = ASSETS.diagramUrlMap.get(q.num);
  if (oldUrl) URL.revokeObjectURL(oldUrl);
  ASSETS.diagramMap.delete(q.num);
  ASSETS.diagramUrlMap.delete(q.num);
  updateDiagInfo();
  populateVisualEditor();
  renderFilmstrip();
  scheduleCanvasRender();
});

function refreshParsed() {
  PARSED_QS = parseQuestionsText($("inQuestions").value);
  if (CUR_IDX >= PARSED_QS.length) CUR_IDX = Math.max(0, PARSED_QS.length - 1);
  renderFilmstrip();
  if (STATE.editorMode === "visual") populateVisualEditor();
  scheduleCanvasRender();
}

$("inQuestions").addEventListener("input", refreshParsed);

// Scientific Symbol Bar
$("symbolBar").querySelectorAll(".sym-key").forEach((btn) => {
  btn.addEventListener("click", () => {
    const ta = $("inQuestions");
    const sym = btn.dataset.sym;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + sym + ta.value.slice(end);
    ta.focus();
    ta.setSelectionRange(start + sym.length, start + sym.length);
    refreshParsed();
  });
});

// Template Preview & Copy
$("templatePreview").textContent = QUESTION_TEMPLATE;

async function copyQuestionTemplate() {
  try {
    await navigator.clipboard.writeText(QUESTION_TEMPLATE);
    showToast("📋 تم نسخ قالب السؤال للحافظة");
  } catch (_) {
    $("inQuestions").value = QUESTION_TEMPLATE;
    refreshParsed();
    showToast("📋 تم إدراج القالب في محرر الأسئلة");
  }
}

$("btnCopyTemplate").addEventListener("click", copyQuestionTemplate);
$("btnGuideCopy").addEventListener("click", copyQuestionTemplate);

// Starter Samples
function loadSample(text, title, qTo, totalDisp, toastMsg) {
  $("inQuestions").value = text;
  $("inQFrom").value = "1";
  $("inQTo").value = String(qTo);
  $("inTotalDisp").value = String(totalDisp);
  $("inTopTitle").value = title;
  CUR_IDX = 0;
  refreshParsed();
  populateVisualEditor();
  showToast(toastMsg);
}

$("btnLoadM2").addEventListener("click", () =>
  loadSample(SAMPLES.model2, "النموذج الاسترشادي | مراجعة الكيمياء", 10, 10, "📘 تم تحميل نموذج الكيمياء (10 أسئلة)")
);
$("btnLoadElec").addEventListener("click", () =>
  loadSample(SAMPLES.electrochem, "ليلة الامتحان | الكيمياء الكهربية", 1, 0, "⚡ تم تحميل مثال الكيمياء الكهربية")
);
$("btnLoadGeneral").addEventListener("click", () =>
  loadSample(SAMPLES.general, "مراجعة عامة | فيزياء وأحياء", 3, 3, "🌍 تم تحميل مثال الفيزياء والأحياء")
);
$("btnLoadMath").addEventListener("click", () =>
  loadSample(SAMPLES.math, "مراجعة الرياضيات | تفاضل وهندسة", 2, 2, "📐 تم تحميل مثال الرياضيات")
);

// =========================================================================
// 5. FILE UPLOADS + DRAG & DROP
// =========================================================================

function handleTxtFile(file) {
  if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    $("inQuestions").value = r.result;
    refreshParsed();
    $("inQFrom").value = "1";
    $("inQTo").value = String(PARSED_QS.length || 10);
    populateVisualEditor();
    showToast(`✅ تم تحميل ${PARSED_QS.length} سؤال من الملف`);
  };
  r.readAsText(file, "utf-8");
}

function updateDiagInfo() {
  const count = ASSETS.diagramMap.size;
  $("diagInfo").textContent = count ? `✅ تم إرفاق ${count} صورة رسم للأسئلة` : "";
  $("btnClearDiag").style.display = count ? "inline" : "none";
}

async function handleDiagramFiles(fileList) {
  const files = Array.from(fileList || []);
  for (const f of files) {
    const nums = toEngDigits(f.name).match(/\d+/);
    if (nums) {
      const qNum = parseInt(nums[0], 10);
      try {
        const { img, url } = await loadImageFile(f);
        const oldUrl = ASSETS.diagramUrlMap.get(qNum);
        if (oldUrl) URL.revokeObjectURL(oldUrl);
        ASSETS.diagramMap.set(qNum, img);
        ASSETS.diagramUrlMap.set(qNum, url);
      } catch (_) {}
    }
  }
  updateDiagInfo();
  renderFilmstrip();
  populateVisualEditor();
  scheduleCanvasRender();
}

async function handleMusicFile(file) {
  if (!file) return;
  $("musicInfo").textContent = "⏳ جاري قراءة ملف الصوت...";
  try {
    CUSTOM_MUSIC_PCM = await decodeCustomMusicFile(file);
    $("musicInfo").textContent = `✅ موسيقى مخصصة: ${file.name}`;
    $("btnClearMusic").style.display = "inline";
    showToast("🎵 تم تجهيز ملف الموسيقى الخاص بك");
  } catch (_) {
    CUSTOM_MUSIC_PCM = null;
    $("musicInfo").textContent = "";
    showToast("❌ تعذر قراءة ملف الصوت، جرب MP3 أو WAV");
  }
}

$("inTxtFile").addEventListener("change", (e) => handleTxtFile(e.target.files[0]));
$("inDiagFiles").addEventListener("change", (e) => handleDiagramFiles(e.target.files));
$("inMusicFile").addEventListener("change", (e) => handleMusicFile(e.target.files[0]));

// Drag-and-Drop Wiring
function bindDropzone(el, onFiles) {
  if (!el) return;
  ["dragenter", "dragover"].forEach((ev) => {
    el.addEventListener(ev, (e) => {
      e.preventDefault();
      el.classList.add("dragover");
    });
  });
  ["dragleave", "drop"].forEach((ev) => {
    el.addEventListener(ev, (e) => {
      e.preventDefault();
      el.classList.remove("dragover");
    });
  });
  el.addEventListener("drop", (e) => {
    if (e.dataTransfer?.files?.length) onFiles(e.dataTransfer.files);
  });
}

bindDropzone($("dropTxtZone"), (files) => handleTxtFile(files[0]));
bindDropzone($("dropDiagZone"), (files) => handleDiagramFiles(files));
bindDropzone($("dropMusicZone"), (files) => handleMusicFile(files[0]));

$("btnClearDiag").addEventListener("click", () => {
  ASSETS.diagramUrlMap.forEach((u) => URL.revokeObjectURL(u));
  ASSETS.diagramUrlMap.clear();
  ASSETS.diagramMap.clear();
  $("inDiagFiles").value = "";
  updateDiagInfo();
  renderFilmstrip();
  populateVisualEditor();
  scheduleCanvasRender();
});

$("btnClearMusic").addEventListener("click", () => {
  CUSTOM_MUSIC_PCM = null;
  $("inMusicFile").value = "";
  $("musicInfo").textContent = "";
  $("btnClearMusic").style.display = "none";
});

function updateBrandInfo() {
  const l = $("inLogoFile").files[0]?.name;
  const q = $("inQrFile").files[0]?.name;
  const info = [l ? `لوجو: ${l}` : "", q ? `QR: ${q}` : ""].filter(Boolean).join(" | ");
  $("brandFilesInfo").textContent = info;
  $("btnClearBrand").style.display = info ? "inline" : "none";
}

$("inLogoFile").addEventListener("change", async (e) => {
  try {
    const loaded = await loadImageFile(e.target.files[0]);
    if (loaded) {
      ASSETS.logoImg = loaded.img;
      URL.revokeObjectURL(loaded.url);
    }
    updateBrandInfo();
    scheduleCanvasRender();
    showToast("✅ تم تحميل اللوجو");
  } catch (_) {
    showToast("❌ تعذر تحميل اللوجو");
  }
});

$("inQrFile").addEventListener("change", async (e) => {
  try {
    const loaded = await loadImageFile(e.target.files[0]);
    if (loaded) {
      ASSETS.qrImg = loaded.img;
      URL.revokeObjectURL(loaded.url);
    }
    updateBrandInfo();
    scheduleCanvasRender();
    showToast("✅ تم تحميل صورة QR");
  } catch (_) {
    showToast("❌ تعذر تحميل صورة QR");
  }
});

$("btnClearBrand").addEventListener("click", () => {
  ASSETS.logoImg = null;
  ASSETS.qrImg = null;
  $("inLogoFile").value = "";
  $("inQrFile").value = "";
  updateBrandInfo();
  scheduleCanvasRender();
});

// =========================================================================
// 6. DESIGN, SMART MAX-FIT, CHIPS, THEMES, SLIDERS
// =========================================================================

function syncMaxFitControlsUI() {
  const autoOn = $("chkAutoMaxText").checked;
  $("maxFitScaleWrap").hidden = !autoOn;
  $("manualFontSizesWrap").hidden = autoOn;
}

$("chkAutoMaxText").addEventListener("change", () => {
  syncMaxFitControlsUI();
  scheduleCanvasRender();
  scheduleAutoSave();
});

function bindChoiceGroup(containerId, stateKey, onPick) {
  const box = $(containerId);
  if (!box) return;
  box.querySelectorAll("[data-val]").forEach((el) => {
    el.addEventListener("click", () => {
      box.querySelectorAll("[data-val]").forEach((c) => c.classList.remove("active"));
      el.classList.add("active");
      STATE[stateKey] = el.dataset.val;
      if (onPick) onPick(STATE[stateKey]);
      scheduleCanvasRender();
      scheduleAutoSave();
    });
  });
}

bindChoiceGroup("chipsSize", "sizeKey");
bindChoiceGroup("chipsAnswerMode", "answerMode");
bindChoiceGroup("chipsExpLayout", "expLayout");
bindChoiceGroup("chipsMusic", "musicStyle");
bindChoiceGroup("chipsFont", "fontFamily");
bindChoiceGroup("chipsPattern", "pattern");
bindChoiceGroup("chipsTimerStyle", "timerStyle");
bindChoiceGroup("chipsTrans", "transition");
bindChoiceGroup("chipsWmPos", "wmPos");
bindChoiceGroup("chipsVoiceScope", "voiceScope");
bindChoiceGroup("chipsEngineMode", "engineMode", (v) => {
  $("serverUrlWrap").hidden = v !== "server";
  updateEngineBadge();
});

$("themeSwatches").querySelectorAll(".theme-card").forEach((sw) => {
  sw.addEventListener("click", () => {
    $("themeSwatches").querySelectorAll(".theme-card").forEach((s) => s.classList.remove("active"));
    sw.classList.add("active");
    STATE.theme = sw.dataset.val;
    $("chkCustomColors").checked = false;
    const th = THEMES[STATE.theme];
    if (th) {
      $("colBg").value = th.bg;
      $("colAccent").value = th.accent;
      $("colText").value = th.text;
      $("colCorrect").value = th.correct_bg;
      $("colOpt").value = th.opt_bg;
    }
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

const SLIDER_MAP = [
  ["slTextScale", "valTextScale", (v) => {
    const pct = Math.round(parseFloat(v) * 100);
    return pct >= 100 ? "100% (أقصى حجم)" : `${pct}%`;
  }],
  ["slWrongDim", "valWrongDim", (v) => `${Math.round(v * 100)}%`],
  ["slBumperSec", "valBumperSec", (v) => `${Number(v).toFixed(1)} ث`],
  ["slMusicVol", "valMusicVol", (v) => `${Math.round(v * 100)}%`],
  ["slSfxVol", "valSfxVol", (v) => `${Math.round(v * 100)}%`],
  ["slVoiceVol", "valVoiceVol", (v) => `${Math.round(v * 100)}%`],
  ["slQRead", "valQRead", (v) => `${v} ث`],
  ["slTimer", "valTimer", (v) => `${v} ث`],
  ["slAnsHold", "valAnsHold", (v) => `${v} ث`],
  ["slExpHold", "valExpHold", (v) => `${v} ث`],
  ["slPostExpPause", "valPostExpPause", (v) => `${Number(v).toFixed(1)} ث`],
  ["slIntroSec", "valIntroSec", (v) => `${Number(v).toFixed(1)} ث`],
  ["slOutroSec", "valOutroSec", (v) => `${Number(v).toFixed(1)} ث`],
  ["slQSize", "valQSize", (v) => `${v}px`],
  ["slOptSize", "valOptSize", (v) => `${v}px`],
  ["slExpSize", "valExpSize", (v) => `${v}px`],
  ["slWmOpacity", "valWmOpacity", (v) => `${Math.round(v * 100)}%`]
];

SLIDER_MAP.forEach(([slId, valId, fmt]) => {
  const el = $(slId);
  if (!el) return;
  el.addEventListener("input", () => {
    $(valId).textContent = fmt(el.value);
    scheduleCanvasRender();
  });
  el.addEventListener("change", scheduleAutoSave);
});

[
  "inQFrom", "inQTo", "inTotalDisp", "chkHlKw", "chkShowCheck", "chkBumper",
  "inBumperTitle", "chkCustomColors", "colBg", "colAccent", "colText",
  "colCorrect", "colOpt", "chkAutoTiming", "chkSilentTimer", "chkAutoDuck",
  "inAnswerPhrase", "chkSpeakQNum", "inPronunciationRules",
  "inTopTitle", "inFootRight", "inFootCenter", "chkProgLine",
  "chkIntro", "inIntroTitle", "inIntroSub",
  "chkOutro", "inOutroTitle", "inOutroSub", "inWmText", "inServerUrl",
  "inOutputFilename",
  "selEdgeVoice", "selEdgeRate", "inEdgeServerUrl",
  "inGeminiKey", "selGeminiVoice", "selGeminiStyle", "selGeminiModel",
  "inAzureKey", "inAzureRegion", "selAzureVoice",
  "inGcloudKey", "selGcloudVoice"
].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener("input", scheduleCanvasRender);
  el.addEventListener("change", () => {
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

// One-Tap Chemistry Model 2 Motion Graphics Preset
$("btnApplyChemPreset")?.addEventListener("click", () => {
  $("inQuestions").value = SAMPLES.model2;
  applySettings({
    state: {
      sizeKey: "1920x1080",
      theme: "chemistry_dark",
      answerMode: "classic",
      expLayout: "box",
      fontFamily: "Cairo",
      pattern: "hex",
      timerStyle: "ring",
      transition: "fade",
      musicStyle: "none",
      voiceProvider: isNativeAndroidEdgeTtsAvailable() ? "edge" : (STATE.voiceProvider === "none" ? "edge" : STATE.voiceProvider),
      voiceScope: "q_ans_exp"
    },
    chkAutoMaxText: true,
    slTextScale: "1.0",
    chkShowCheck: true,
    slWrongDim: "0.42",
    chkHlKw: true,
    chkBumper: true,
    inBumperTitle: "السؤال رقم {n}",
    slBumperSec: "1.0",
    chkCustomColors: false,
    slMusicVol: "0",
    slSfxVol: "0.45",
    slVoiceVol: "1.0",
    chkAutoDuck: true,
    chkAutoTiming: true,
    chkSilentTimer: true,
    slQRead: "3.0",
    slTimer: "3",
    slAnsHold: "1.5",
    slExpHold: "5.5",
    slPostExpPause: "1.0",
    inAnswerPhrase: "الإجابة الصح هي {letter}",
    chkSpeakQNum: false,
    inPronunciationRules: DEFAULT_PRONUNCIATION_RULES,
    selEdgeVoice: "ar-EG-ShakirNeural",
    selEdgeRate: "+5%",
    inTopTitle: "مراجعة الكيمياء — النموذج الثاني",
    inFootRight: "",
    inFootCenter: "",
    chkProgLine: true,
    chkIntro: true,
    inIntroTitle: "مراجعة الكيمياء",
    inIntroSub: "النموذج الثاني (أول 10 أسئلة)",
    slIntroSec: "3.0",
    chkOutro: true,
    inOutroTitle: "انتهت مراجعة أول 10 أسئلة",
    inOutroSub: "مع أطيب التمنيات بالتفوق والنجاح",
    slOutroSec: "3.0",
    inOutputFilename: "chemistry_model2.mp4"
  });
  refreshParsed();
  saveSettingsNow(false);
  showToast("✨ تم تطبيق قالب فيديو الكيمياء (1080p + صوت مصري +5%) بنجاح!");
});

$("btnResetPronunciation")?.addEventListener("click", () => {
  $("inPronunciationRules").value = DEFAULT_PRONUNCIATION_RULES;
  scheduleAutoSave();
  showToast("🔄 تم استعادة قاموس النطق الكيميائي الافتراضي");
});

// Audio Test Buttons (Sidebar + Theater Transport Quick Test)
function stopAudioTestUI({ stopAudio = false } = {}) {
  if (stopAudio) stopPreviewAudio();
  IS_TESTING_AUDIO = false;
  if ($("btnTestAudio")) $("btnTestAudio").textContent = "🔊 تجربة";
  if ($("quickAudioLabel")) $("quickAudioLabel").textContent = "اختبار الصوت";
  if ($("btnQuickAudio")) $("btnQuickAudio").classList.remove("btn-danger");
}

function toggleAudioTest() {
  if (IS_TESTING_AUDIO) {
    stopAudioTestUI({ stopAudio: true });
    return;
  }
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
  stopBrowserPreview();
  // Synchronous gesture unlock without priming silent WAV (real WAV plays immediately below)
  unlockAudio({ primeElement: false });

  const cfg = buildConfig();
  const musicActive = cfg.musicVol > 0.005 && (cfg.musicStyle !== "none" || !!CUSTOM_MUSIC_PCM);
  const sfxActive = cfg.sfxVol > 0.005;
  const mutedNotice = !musicActive && !sfxActive;

  const pcm = buildFullSoundtrack({
    totalSec: 4.5,
    sfxEvents: [[0.15, "q_in"], [1.0, "opt_pop"], [1.85, "tick"], [2.65, "ding"], [3.4, "lift"]],
    musicVol: mutedNotice ? 0.45 : cfg.musicVol,
    sfxVol: mutedNotice ? 0.75 : cfg.sfxVol,
    musicStyle: mutedNotice ? "calm_piano" : cfg.musicStyle,
    customMusicPcm: CUSTOM_MUSIC_PCM
  });

  IS_TESTING_AUDIO = true;
  if ($("btnTestAudio")) $("btnTestAudio").textContent = "⏹️ إيقاف";
  if ($("quickAudioLabel")) $("quickAudioLabel").textContent = "إيقاف الصوت";
  if ($("btnQuickAudio")) $("btnQuickAudio").classList.add("btn-danger");

  if (mutedNotice) {
    showToast("🔊 صوت اختباري — ارفع مستوى الموسيقى أو المؤثرات من تبويب «الصوت»");
  }

  playPcmBuffer(pcm, () => {
    stopAudioTestUI({ stopAudio: false });
  });
}

$("btnTestAudio").addEventListener("click", toggleAudioTest);
$("btnQuickAudio")?.addEventListener("click", toggleAudioTest);

// =========================================================================
// 7. ALL 6 FREE VOICEOVER ENGINES + MIC RECORDER + MP3 UPLOAD
// =========================================================================

function updateEdgeNotice() {
  const nativeHint = $("edgeNativeHint");
  const isNativeEdge = isNativeAndroidEdgeTtsAvailable();
  if (nativeHint) {
    nativeHint.hidden = !isNativeEdge || STATE.voiceProvider !== "edge";
  }
  const notice = $("edgeServerNotice");
  if (!notice) return;
  const hasUrl = !!($("inEdgeServerUrl")?.value.trim() || $("inServerUrl")?.value.trim());
  notice.hidden = STATE.voiceProvider !== "edge" || hasUrl || IS_SERVER_AVAILABLE || isNativeEdge;
}

$("inEdgeServerUrl")?.addEventListener("input", updateEdgeNotice);
$("inServerUrl")?.addEventListener("input", updateEdgeNotice);

function setVoiceProvider(provider) {
  STATE.voiceProvider = provider || "none";
  $("voiceProviderGrid").querySelectorAll(".voice-card").forEach((b) => {
    b.classList.toggle("active", b.dataset.voice === STATE.voiceProvider);
  });
  $("badgeVoice").textContent = VOICE_LABELS[STATE.voiceProvider] || "صامت";

  const isNone = STATE.voiceProvider === "none";
  $("voiceCommonControls").hidden = isNone;
  $("panelVoiceEdge").hidden = STATE.voiceProvider !== "edge";
  $("panelVoiceGemini").hidden = STATE.voiceProvider !== "gemini";
  $("panelVoiceAzure").hidden = STATE.voiceProvider !== "azure";
  $("panelVoiceGcloud").hidden = STATE.voiceProvider !== "google_cloud";
  $("panelVoiceRecord").hidden = STATE.voiceProvider !== "record_upload";

  updateEdgeNotice();
  updateSummaryMetrics();
  scheduleAutoSave();
}

$("voiceProviderGrid").querySelectorAll(".voice-card").forEach((btn) => {
  btn.addEventListener("click", () => setVoiceProvider(btn.dataset.voice));
});

function updateMicStatusUI() {
  const q = PARSED_QS[CUR_IDX];
  const qNum = q?.num || 1;
  $("micCurQLabel").textContent = `س ${qNum}`;
  $("micCurExpLabel").textContent = `س ${qNum}`;

  const rec = RECORDED_VOICE_MAP.get(qNum);
  const up = UPLOADED_VOICE_MAP.get(qNum);
  const qClip = rec?.q || up?.q;
  const expClip = rec?.exp || up?.exp || up?.full;

  $("micQStatus").textContent = qClip ? `✅ جاهز (${qClip.duration.toFixed(1)} ث)` : "لم يتم التسجيل";
  $("btnDelRecQ").hidden = !rec?.q;

  $("micExpStatus").textContent = expClip ? `✅ جاهز (${expClip.duration.toFixed(1)} ث)` : "لم يتم التسجيل";
  $("btnDelRecExp").hidden = !rec?.exp;
}

async function toggleMicRecording(part) {
  unlockAudio({ primeElement: false });
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
  stopAudioTestUI({ stopAudio: true });
  stopBrowserPreview();

  const q = PARSED_QS[CUR_IDX];
  if (!q) {
    showToast("⚠️ أضف سؤالاً أولاً للتسجيل");
    return;
  }
  const btn = part === "q" ? $("btnRecQ") : $("btnRecExp");

  if (ACTIVE_RECORDER && ACTIVE_REC_TARGET?.part === part) {
    ACTIVE_RECORDER.stop();
    return;
  }
  if (ACTIVE_RECORDER) ACTIVE_RECORDER.stop();

  if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
    showToast("❌ المتصفح لا يدعم التسجيل بالميكروفون");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    const recMimes = ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"];
    const pickedMime = typeof MediaRecorder.isTypeSupported === "function"
      ? recMimes.find((m) => MediaRecorder.isTypeSupported(m))
      : null;
    const mr = pickedMime ? new MediaRecorder(stream, { mimeType: pickedMime }) : new MediaRecorder(stream);
    ACTIVE_RECORDER = mr;
    ACTIVE_REC_TARGET = { qNum: q.num, part };

    btn.textContent = "⏹️ إيقاف";
    btn.classList.remove("btn-primary");
    btn.classList.add("btn-danger");

    mr.ondataavailable = (e) => { if (e.data?.size > 0) chunks.push(e.data); };
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      btn.textContent = "⏺️ سجل";
      btn.classList.remove("btn-danger");
      btn.classList.add("btn-primary");
      ACTIVE_RECORDER = null;
      const target = ACTIVE_REC_TARGET;
      ACTIVE_REC_TARGET = null;

      if (!chunks.length || !target) return;
      try {
        const blob = new Blob(chunks, { type: mr.mimeType || pickedMime || "audio/webm" });
        const decoded = await decodeAudioBufferToPcm(await blob.arrayBuffer());
        const existing = RECORDED_VOICE_MAP.get(target.qNum) || {};
        existing[target.part] = decoded;
        RECORDED_VOICE_MAP.set(target.qNum, existing);
        updateMicStatusUI();
        renderFilmstrip();
        updateSummaryMetrics();
        showToast(`✅ تم حفظ التسجيل (${decoded.duration.toFixed(1)} ث)`);
      } catch (_) {
        showToast("❌ تعذر معالجة التسجيل الصوتي");
      }
    };
    mr.start();
    showToast("🎙️ جاري التسجيل... اضغط إيقاف عند الانتهاء");
  } catch (_) {
    showToast("❌ يرجى السماح بالوصول للميكروفون");
  }
}

$("btnRecQ").addEventListener("click", () => toggleMicRecording("q"));
$("btnRecExp").addEventListener("click", () => toggleMicRecording("exp"));

$("btnDelRecQ").addEventListener("click", () => {
  const qNum = PARSED_QS[CUR_IDX]?.num;
  if (qNum && RECORDED_VOICE_MAP.has(qNum)) {
    delete RECORDED_VOICE_MAP.get(qNum).q;
    if (!RECORDED_VOICE_MAP.get(qNum).exp) RECORDED_VOICE_MAP.delete(qNum);
    updateMicStatusUI();
    renderFilmstrip();
    updateSummaryMetrics();
    showToast("🗑️ تم حذف تسجيل السؤال");
  }
});

$("btnDelRecExp").addEventListener("click", () => {
  const qNum = PARSED_QS[CUR_IDX]?.num;
  if (qNum && RECORDED_VOICE_MAP.has(qNum)) {
    delete RECORDED_VOICE_MAP.get(qNum).exp;
    if (!RECORDED_VOICE_MAP.get(qNum).q) RECORDED_VOICE_MAP.delete(qNum);
    updateMicStatusUI();
    renderFilmstrip();
    updateSummaryMetrics();
    showToast("🗑️ تم حذف تسجيل التعليل");
  }
});

$("inVoiceFiles").addEventListener("change", async (e) => {
  const files = Array.from(e.target.files || []);
  if (!files.length) return;
  $("voiceFilesInfo").textContent = "⏳ جاري قراءة الملفات الصوتية...";
  let loaded = 0;

  for (const f of files) {
    const cleanName = toEngDigits(f.name).toLowerCase();
    const numMatch = cleanName.match(/\d+/);
    if (!numMatch) continue;
    const qNum = parseInt(numMatch[0], 10);
    try {
      const decoded = await decodeAudioBufferToPcm(await f.arrayBuffer());
      const entry = UPLOADED_VOICE_MAP.get(qNum) || {};
      if (/_q\b|question|سؤال/.test(cleanName)) entry.q = decoded;
      else if (/_ans\b|answer|اجابة|إجابة/.test(cleanName)) entry.ans = decoded;
      else if (/_exp\b|exp|شرح|تعليل/.test(cleanName)) entry.exp = decoded;
      else entry.full = decoded;
      UPLOADED_VOICE_MAP.set(qNum, entry);
      loaded++;
    } catch (_) {}
  }

  $("voiceFilesInfo").textContent = loaded ? `✅ تم تجهيز ${loaded} ملف صوتي` : "⚠️ لم يتم التعرف على أرقام الأسئلة";
  $("btnClearVoiceFiles").style.display = loaded ? "inline" : "none";
  updateMicStatusUI();
  renderFilmstrip();
  updateSummaryMetrics();
});

$("btnClearVoiceFiles").addEventListener("click", () => {
  UPLOADED_VOICE_MAP.clear();
  $("inVoiceFiles").value = "";
  $("voiceFilesInfo").textContent = "";
  $("btnClearVoiceFiles").style.display = "none";
  updateMicStatusUI();
  renderFilmstrip();
  updateSummaryMetrics();
});

function downloadColabTtsScript() {
  const sel = getSelectedQuestions();
  if (!sel.length) {
    showToast("⚠️ أضف أسئلة أولاً");
    return;
  }
  const vCfg = getVoiceConfig();
  const script = buildColabBatchTtsScript(sel, vCfg.edgeVoice, vCfg.scope, vCfg);
  const blob = new Blob([script], { type: "text/x-python;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "generate_quiz_voices_colab.py";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  showToast(`📥 تم تحميل سكربت Colab لـ ${sel.length} سؤال`);
}

$("btnDownloadColabTts").addEventListener("click", downloadColabTtsScript);
$("btnDownloadColabTts2").addEventListener("click", downloadColabTtsScript);

$("btnTestVoice").addEventListener("click", async () => {
  const q = PARSED_QS[CUR_IDX];
  if (!q) return showToast("⚠️ أضف سؤالاً أولاً");
  const vCfg = getVoiceConfig();
  if (vCfg.provider === "none") return showToast("اختر مصدر صوت أولاً");

  if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
  stopAudioTestUI({ stopAudio: true });
  stopBrowserPreview();

  if (vCfg.provider === "record_upload") {
    unlockAudio({ primeElement: false });
    const localMap = buildLocalVoiceMap([q]);
    const clip = localMap.get(q.num)?.q || localMap.get(q.num)?.exp;
    if (!clip) return showToast("⚠️ سجّل صوتك أو ارفع ملف MP3 لهذا السؤال أولاً");
    playPcmBuffer(clip.pcm);
    showToast("🔊 جاري تشغيل الصوت المسجّل...");
    return;
  }

  // Prime audio synchronously before awaiting remote TTS synthesis so mobile browsers keep playback unlocked
  unlockAudio({ primeElement: true });

  const btn = $("btnTestVoice");
  btn.disabled = true;
  const orig = btn.textContent;
  btn.textContent = "⏳ جاري توليد الصوت...";
  try {
    const scripts = buildQuestionScripts(q, vCfg.scope, vCfg);
    const res = await synthesizeTextSegment(scripts.qScript || scripts.ansScript || scripts.expScript, vCfg);
    if (res?.pcm) {
      playPcmBuffer(res.pcm);
      showToast(`🔊 صوت طبيعي جاهز (${res.duration.toFixed(1)} ث)`);
    }
  } catch (err) {
    alert(`❌ تعذر تجربة الصوت:\n${err?.message || err}`);
  } finally {
    btn.disabled = false;
    btn.textContent = orig;
  }
});

$("btnTestBrowserVoice").addEventListener("click", () => {
  unlockAudio({ primeElement: false });
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview({ keepFrame: true });
  stopAudioTestUI({ stopAudio: true });
  const q = PARSED_QS[CUR_IDX];
  if (!q) return;
  const vCfg = getVoiceConfig();
  const scripts = buildQuestionScripts(q, vCfg.scope, vCfg);
  const ok = speakBrowserPreview(`${scripts.qScript} ${scripts.ansScript} ${scripts.expScript}`, vCfg.customPronunciation);
  showToast(ok ? "🌐 جاري النطق الفوري أوفلاين (للمعاينة فقط)" : "❌ المتصفح لا يدعم النطق الأوفلاين");
});

// =========================================================================
// 8. EXPORT PIPELINE (Browser WebCodecs MP4 OR Server Playwright+FFmpeg)
// =========================================================================

function buildServerFormData() {
  const cfg = buildConfig();
  const vCfg = getVoiceConfig();
  const fd = new FormData();
  const payload = {
    questions_text: $("inQuestions").value,
    q_from: parseInt($("inQFrom").value, 10) || 1,
    q_to: parseInt($("inQTo").value, 10) || 10,
    total_display: cfg.totalDisplay,
    answer_mode: cfg.answerMode,
    exp_layout: cfg.expLayout,
    highlight_kw: cfg.highlightKw,
    theme: cfg.theme,
    use_custom_colors: cfg.useCustomColors,
    custom_bg: cfg.customBg,
    custom_accent: cfg.customAccent,
    custom_text: cfg.customText,
    custom_correct_bg: cfg.customCorrectBg,
    custom_opt_bg: cfg.customOptBg,
    music_style: cfg.musicStyle,
    music_vol: cfg.musicVol,
    sfx_vol: cfg.sfxVol,
    voice_provider: vCfg.provider === "edge" ? "edge" : "none",
    voice_name: vCfg.edgeVoice,
    voice_rate: vCfg.edgeRate,
    voice_scope: vCfg.scope,
    voice_vol: vCfg.voiceVol,
    auto_ducking: vCfg.autoDucking,
    auto_timing: cfg.autoTiming,
    q_read_sec: cfg.qReadSec,
    opt_step_sec: cfg.optStepSec,
    timer_sec: cfg.timerSec,
    ans_hold_sec: cfg.ansHoldSec,
    exp_hold_sec: cfg.expHoldSec,
    size_key: cfg.sizeKey,
    font_family: cfg.fontFamily,
    auto_max_text: cfg.autoMaxText,
    text_scale: cfg.textScale,
    q_size: cfg.qSize,
    opt_size: cfg.optSize,
    exp_size: cfg.expSize,
    line_height: cfg.lineHeight,
    pattern: cfg.pattern,
    timer_style: cfg.timerStyle,
    transition: cfg.transition,
    top_title: cfg.topTitle,
    foot_right: cfg.footRight,
    foot_center: cfg.footCenter,
    show_progress_line: cfg.showProgressLine,
    enable_intro: cfg.enableIntro,
    intro_title: cfg.introTitle,
    intro_sub: cfg.introSub,
    intro_sec: cfg.introSec,
    enable_outro: cfg.enableOutro,
    outro_title: cfg.outroTitle,
    outro_sub: cfg.outroSub,
    outro_sec: cfg.outroSec,
    wm_text: cfg.wmText,
    wm_pos: cfg.wmPos,
    wm_opacity: cfg.wmOpacity
  };
  fd.append("config_json", JSON.stringify(payload));
  if ($("inMusicFile").files[0]) fd.append("custom_music", $("inMusicFile").files[0]);
  if ($("inLogoFile").files[0]) fd.append("logo_file", $("inLogoFile").files[0]);
  if ($("inQrFile").files[0]) fd.append("qr_file", $("inQrFile").files[0]);
  for (const f of $("inDiagFiles").files) fd.append("diag_images", f);
  return fd;
}

$("btnCancelExport").addEventListener("click", () => {
  if (EXPORT_ABORT) EXPORT_ABORT.abort();
});

$("btnCloseResult").addEventListener("click", () => {
  $("exportStageCard").hidden = true;
  $("exportResultView").hidden = true;
});

// Streams a rendered MP4 Blob safely into Android MediaStore (Movies/QuizVideoStudio) in 512KB chunks
async function saveBlobToAndroidGallery(blob, filename) {
  const bridge = window.QuizStudioAndroid;
  if (!bridge || typeof bridge.beginSaveVideo !== "function") return null;
  const uploadId = bridge.beginSaveVideo(filename, blob.type || "video/mp4");
  if (!uploadId) throw new Error("تعذر فتح مسار حفظ الفيديو على الهاتف");

  const buf = new Uint8Array(await blob.arrayBuffer());
  const CHUNK = 512 * 1024;
  for (let offset = 0; offset < buf.length; offset += CHUNK) {
    const slice = buf.subarray(offset, Math.min(buf.length, offset + CHUNK));
    let bin = "";
    for (let i = 0; i < slice.length; i++) bin += String.fromCharCode(slice[i]);
    const ok = bridge.appendVideoChunk(uploadId, btoa(bin));
    if (!ok) throw new Error("تعذر كتابة جزء من الفيديو في ذاكرة الهاتف");
    await new Promise((r) => setTimeout(r, 0));
  }
  const savedUri = bridge.finishSaveVideo(uploadId);
  if (!savedUri) throw new Error("تعذر إنهاء حفظ الفيديو في المعرض");
  return savedUri;
}

async function runExport() {
  unlockAudio({ primeElement: true });
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview();
  stopAudioTestUI({ stopAudio: true });
  stopBrowserPreview();
  const selected = getSelectedQuestions();
  if (!selected.length) {
    showToast("⚠️ من فضلك أضف الأسئلة أولاً");
    return;
  }

  $("btnExport").disabled = true;
  $("btnTopExport").disabled = true;
  $("exportStageCard").hidden = false;
  $("exportProgressView").hidden = false;
  $("exportResultView").hidden = true;
  $("progBar").value = 4;
  $("progText").textContent = "جاري بدء تصدير الفيديو...";
  $("exportStageCard").scrollIntoView({ behavior: "smooth", block: "nearest" });

  try { window.QuizStudioAndroid?.setKeepScreenOn?.(true); } catch (_) {}
  EXPORT_ABORT = new AbortController();

  try {
    const onProgress = (pct, msg) => {
      $("progBar").value = Math.max(4, Math.min(100, pct));
      $("progText").textContent = msg;
    };

    if (STATE.engineMode === "server") {
      const srvRes = await exportVideoViaServer({
        serverBaseUrl: $("inServerUrl").value.trim(),
        formData: buildServerFormData(),
        onProgress,
        signal: EXPORT_ABORT.signal
      });
      $("exportProgressView").hidden = true;
      $("exportResultView").hidden = false;
      const vid = $("resVideo");
      vid.muted = false;
      vid.volume = 1.0;
      vid.src = srvRes.streamUrl;
      $("resDownload").href = srvRes.downloadUrl;
      $("resDownload").download = srvRes.filename;
      $("resMeta").innerHTML = srvRes.metaHtml;
      $("btnOpenNativeVideo").hidden = true;
      $("btnShareVideo").hidden = true;
    } else {
      const voiceCfg = getVoiceConfig();
      const voiceTracksMap = await prepareVoiceTracksForQuestions({
        questions: selected,
        voiceCfg,
        recordedVoiceMap: RECORDED_VOICE_MAP,
        uploadedVoiceMap: UPLOADED_VOICE_MAP,
        onProgress,
        signal: EXPORT_ABORT.signal
      });

      const res = await exportVideoInBrowser({
        cfg: buildConfig(),
        questions: selected,
        assets: ASSETS,
        customMusicPcm: CUSTOM_MUSIC_PCM,
        voiceTracksMap,
        onProgress,
        signal: EXPORT_ABORT.signal
      });

      if (LAST_VIDEO_URL) URL.revokeObjectURL(LAST_VIDEO_URL);
      LAST_VIDEO_BLOB = res.blob;
      LAST_VIDEO_NAME = res.filename;
      LAST_VIDEO_URL = URL.createObjectURL(res.blob);
      LAST_NATIVE_VIDEO_URI = null;

      // Inside Android APK: save directly to Movies/QuizVideoStudio/ automatically
      if (window.QuizStudioAndroid?.beginSaveVideo) {
        onProgress(99, "💾 جاري حفظ الفيديو في معرض الهاتف (Movies/QuizVideoStudio)...");
        LAST_NATIVE_VIDEO_URI = await saveBlobToAndroidGallery(res.blob, res.filename);
      }

      const voiceBadge = voiceTracksMap?.size > 0
        ? ` • 🎙️ ${VOICE_LABELS[voiceCfg.provider] || "تعليق صوتي"}`
        : "";
      const audioBadge = res.hasAudio
        ? " • 🔊 صوت مدمج"
        : " • 🔇 صامت";

      const savedNote = LAST_NATIVE_VIDEO_URI
        ? "✅ تم حفظ الفيديو تلقائياً في معرض الهاتف (Movies/QuizVideoStudio)!"
        : "✅ فيديو MP4 قياسي جاهز لواتساب ويوتيوب!";

      $("exportProgressView").hidden = true;
      $("exportResultView").hidden = false;
      const vid = $("resVideo");
      vid.muted = false;
      vid.volume = 1.0;
      vid.src = LAST_VIDEO_URL;
      $("resDownload").href = LAST_VIDEO_URL;
      $("resDownload").download = res.filename;
      $("resDownload").textContent = LAST_NATIVE_VIDEO_URI ? "💾 حفظ نسخة أخرى" : "⬇️ حفظ الفيديو MP4";
      $("resMeta").innerHTML =
        `${savedNote}<br>` +
        `⏱️ المدة: <b dir="ltr">${fmtMMSS(res.durationSec)}</b> (${res.durationSec.toFixed(1)} ث) • ` +
        `📐 الدقة: <b dir="ltr">${res.width}×${res.height}</b> • ` +
        `💾 الحجم: <b dir="ltr">${res.sizeMb} MB</b> • <span dir="ltr">${res.codecsLabel}</span>${audioBadge}${voiceBadge}`;

      if (LAST_NATIVE_VIDEO_URI) {
        $("btnOpenNativeVideo").hidden = false;
        $("btnShareVideo").hidden = false;
      } else {
        $("btnOpenNativeVideo").hidden = true;
        const testFile = new File([res.blob], res.filename, { type: res.mimeType });
        $("btnShareVideo").hidden = !(navigator.canShare && navigator.canShare({ files: [testFile] }));
      }
    }

    showToast("✅ تم إنتاج الفيديو بنجاح مع الصوت!");
  } catch (err) {
    $("exportProgressView").hidden = true;
    $("exportStageCard").hidden = true;
    if (err?.name === "AbortError") {
      showToast("تم إلغاء التصدير");
    } else {
      alert(`❌ حدث خطأ أثناء التصدير:\n${err?.message || err}`);
    }
  } finally {
    EXPORT_ABORT = null;
    try { window.QuizStudioAndroid?.setKeepScreenOn?.(false); } catch (_) {}
    $("btnExport").disabled = false;
    $("btnTopExport").disabled = false;
  }
}

$("btnExport").addEventListener("click", runExport);
$("btnTopExport").addEventListener("click", runExport);

$("resDownload").addEventListener("click", async (e) => {
  if (window.QuizStudioAndroid?.beginSaveVideo && LAST_VIDEO_BLOB) {
    e.preventDefault();
    try {
      showToast("⏳ جاري حفظ نسخة في معرض الهاتف...");
      LAST_NATIVE_VIDEO_URI = await saveBlobToAndroidGallery(LAST_VIDEO_BLOB, LAST_VIDEO_NAME);
      showToast("✅ تم حفظ الفيديو في Movies/QuizVideoStudio");
    } catch (err) {
      showToast(`❌ ${err?.message || err}`);
    }
  }
});

$("btnOpenNativeVideo")?.addEventListener("click", () => {
  if (LAST_NATIVE_VIDEO_URI && window.QuizStudioAndroid?.openSavedVideo) {
    window.QuizStudioAndroid.openSavedVideo(LAST_NATIVE_VIDEO_URI);
  }
});

$("btnShareVideo").addEventListener("click", async () => {
  if (LAST_NATIVE_VIDEO_URI && window.QuizStudioAndroid?.shareSavedVideo) {
    window.QuizStudioAndroid.shareSavedVideo(LAST_NATIVE_VIDEO_URI, LAST_VIDEO_NAME);
    return;
  }
  if (!LAST_VIDEO_BLOB) return;
  try {
    const file = new File([LAST_VIDEO_BLOB], LAST_VIDEO_NAME, { type: LAST_VIDEO_BLOB.type });
    await navigator.share({ files: [file], title: $("inTopTitle").value || "فيديو مراجعة" });
  } catch (_) {}
});

// =========================================================================
// 9. PERSISTENCE (LocalStorage + JSON Preset Export/Import)
// =========================================================================

function collectSettings() {
  return {
    state: { ...STATE },
    chkAutoMaxText: $("chkAutoMaxText").checked,
    slTextScale: $("slTextScale").value,
    chkShowCheck: $("chkShowCheck")?.checked ?? true,
    slWrongDim: $("slWrongDim")?.value ?? "0.42",
    chkHlKw: $("chkHlKw").checked,
    chkBumper: $("chkBumper")?.checked ?? true,
    inBumperTitle: $("inBumperTitle")?.value ?? "السؤال رقم {n}",
    slBumperSec: $("slBumperSec")?.value ?? "1.0",
    chkCustomColors: $("chkCustomColors").checked,
    colBg: $("colBg").value,
    colAccent: $("colAccent").value,
    colText: $("colText").value,
    colCorrect: $("colCorrect").value,
    colOpt: $("colOpt").value,
    slMusicVol: $("slMusicVol").value,
    slSfxVol: $("slSfxVol").value,
    slVoiceVol: $("slVoiceVol").value,
    chkAutoDuck: $("chkAutoDuck").checked,
    chkAutoTiming: $("chkAutoTiming").checked,
    chkSilentTimer: $("chkSilentTimer")?.checked ?? true,
    slQRead: $("slQRead").value,
    slTimer: $("slTimer").value,
    slAnsHold: $("slAnsHold").value,
    slExpHold: $("slExpHold").value,
    slPostExpPause: $("slPostExpPause")?.value ?? "1.0",
    inAnswerPhrase: $("inAnswerPhrase")?.value ?? "الإجابة الصح هي {letter}",
    chkSpeakQNum: $("chkSpeakQNum")?.checked ?? false,
    inPronunciationRules: $("inPronunciationRules")?.value ?? DEFAULT_PRONUNCIATION_RULES,
    slQSize: $("slQSize").value,
    slOptSize: $("slOptSize").value,
    slExpSize: $("slExpSize").value,
    inTopTitle: $("inTopTitle").value,
    inFootRight: $("inFootRight").value,
    inFootCenter: $("inFootCenter").value,
    chkProgLine: $("chkProgLine").checked,
    chkIntro: $("chkIntro").checked,
    inIntroTitle: $("inIntroTitle").value,
    inIntroSub: $("inIntroSub").value,
    slIntroSec: $("slIntroSec")?.value ?? "3.0",
    chkOutro: $("chkOutro").checked,
    inOutroTitle: $("inOutroTitle").value,
    inOutroSub: $("inOutroSub").value,
    slOutroSec: $("slOutroSec")?.value ?? "3.0",
    inWmText: $("inWmText").value,
    slWmOpacity: $("slWmOpacity").value,
    inOutputFilename: $("inOutputFilename")?.value ?? "chemistry_model2.mp4",
    inServerUrl: $("inServerUrl").value,
    selEdgeVoice: $("selEdgeVoice").value,
    selEdgeRate: $("selEdgeRate").value,
    inEdgeServerUrl: $("inEdgeServerUrl").value,
    inGeminiKey: $("inGeminiKey").value,
    selGeminiVoice: $("selGeminiVoice").value,
    selGeminiStyle: $("selGeminiStyle").value,
    selGeminiModel: $("selGeminiModel").value,
    inAzureKey: $("inAzureKey").value,
    inAzureRegion: $("inAzureRegion").value,
    selAzureVoice: $("selAzureVoice").value,
    inGcloudKey: $("inGcloudKey").value,
    selGcloudVoice: $("selGcloudVoice").value
  };
}

function setGroupActive(containerId, val) {
  const box = $(containerId);
  if (!box || !val) return;
  box.querySelectorAll("[data-val]").forEach((el) => {
    el.classList.toggle("active", el.dataset.val === val);
  });
}

function applySettings(s) {
  if (!s || typeof s !== "object") return;
  if (s.state) {
    Object.assign(STATE, s.state);
    setGroupActive("chipsSize", STATE.sizeKey);
    setGroupActive("chipsAnswerMode", STATE.answerMode);
    setGroupActive("chipsExpLayout", STATE.expLayout);
    setGroupActive("themeSwatches", STATE.theme);
    setGroupActive("chipsMusic", STATE.musicStyle);
    setGroupActive("chipsFont", STATE.fontFamily);
    setGroupActive("chipsPattern", STATE.pattern);
    setGroupActive("chipsTimerStyle", STATE.timerStyle);
    setGroupActive("chipsTrans", STATE.transition);
    setGroupActive("chipsWmPos", STATE.wmPos);
    setGroupActive("chipsVoiceScope", STATE.voiceScope);
    setGroupActive("chipsEngineMode", STATE.engineMode);
    $("serverUrlWrap").hidden = STATE.engineMode !== "server";
    setVoiceProvider(STATE.voiceProvider || "none");
  }

  const setVal = (id, v) => { if (v !== undefined && $(id)) $(id).value = v; };
  const setChk = (id, v) => { if (v !== undefined && $(id)) $(id).checked = !!v; };

  setChk("chkAutoMaxText", s.chkAutoMaxText ?? true);
  setVal("slTextScale", s.slTextScale ?? "1.0");
  setChk("chkShowCheck", s.chkShowCheck ?? true);
  setVal("slWrongDim", s.slWrongDim ?? "0.42");
  setChk("chkHlKw", s.chkHlKw);
  setChk("chkBumper", s.chkBumper ?? true);
  setVal("inBumperTitle", s.inBumperTitle);
  setVal("slBumperSec", s.slBumperSec ?? "1.0");
  setChk("chkCustomColors", s.chkCustomColors);
  setVal("colBg", s.colBg);
  setVal("colAccent", s.colAccent);
  setVal("colText", s.colText);
  setVal("colCorrect", s.colCorrect);
  setVal("colOpt", s.colOpt);
  setVal("slMusicVol", s.slMusicVol);
  setVal("slSfxVol", s.slSfxVol);
  setVal("slVoiceVol", s.slVoiceVol);
  setChk("chkAutoDuck", s.chkAutoDuck);
  setChk("chkAutoTiming", s.chkAutoTiming);
  setChk("chkSilentTimer", s.chkSilentTimer ?? true);
  setVal("slQRead", s.slQRead);
  setVal("slTimer", s.slTimer);
  setVal("slAnsHold", s.slAnsHold);
  setVal("slExpHold", s.slExpHold);
  setVal("slPostExpPause", s.slPostExpPause ?? "1.0");
  setVal("inAnswerPhrase", s.inAnswerPhrase);
  setChk("chkSpeakQNum", s.chkSpeakQNum);
  setVal("inPronunciationRules", s.inPronunciationRules);
  setVal("slQSize", s.slQSize);
  setVal("slOptSize", s.slOptSize);
  setVal("slExpSize", s.slExpSize);
  setVal("inTopTitle", s.inTopTitle);
  setVal("inFootRight", s.inFootRight);
  setVal("inFootCenter", s.inFootCenter);
  setChk("chkProgLine", s.chkProgLine);
  setChk("chkIntro", s.chkIntro);
  setVal("inIntroTitle", s.inIntroTitle);
  setVal("inIntroSub", s.inIntroSub);
  setVal("slIntroSec", s.slIntroSec ?? "3.0");
  setChk("chkOutro", s.chkOutro);
  setVal("inOutroTitle", s.inOutroTitle);
  setVal("inOutroSub", s.inOutroSub);
  setVal("slOutroSec", s.slOutroSec ?? "3.0");
  setVal("inWmText", s.inWmText);
  setVal("slWmOpacity", s.slWmOpacity);
  setVal("inOutputFilename", s.inOutputFilename);
  setVal("inServerUrl", s.inServerUrl);
  setVal("selEdgeVoice", s.selEdgeVoice);
  setVal("selEdgeRate", s.selEdgeRate);
  setVal("inEdgeServerUrl", s.inEdgeServerUrl);
  setVal("inGeminiKey", s.inGeminiKey);
  setVal("selGeminiVoice", s.selGeminiVoice);
  setVal("selGeminiStyle", s.selGeminiStyle);
  setVal("selGeminiModel", s.selGeminiModel);
  setVal("inAzureKey", s.inAzureKey);
  setVal("inAzureRegion", s.inAzureRegion);
  setVal("selAzureVoice", s.selAzureVoice);
  setVal("inGcloudKey", s.inGcloudKey);
  setVal("selGcloudVoice", s.selGcloudVoice);

  SLIDER_MAP.forEach(([slId, valId, fmt]) => {
    if ($(slId) && $(valId)) $(valId).textContent = fmt($(slId).value);
  });

  syncMaxFitControlsUI();
  updateEngineBadge();
  scheduleCanvasRender();
}

function saveSettingsNow(showNotice) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collectSettings()));
    if (showNotice) showToast("✅ تم حفظ إعداداتك بنجاح");
  } catch (_) {
    if (showNotice) showToast("⚠️ تعذر الحفظ في المتصفح");
  }
}

function scheduleAutoSave() {
  clearTimeout(SAVE_TIMER);
  SAVE_TIMER = setTimeout(() => saveSettingsNow(false), 450);
}

function exportPresetJson() {
  const data = collectSettings();
  delete data.inGeminiKey;
  delete data.inAzureKey;
  delete data.inGcloudKey;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "quiz_studio_preset.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  showToast("📤 تم تصدير ملف الإعدادات JSON (بدون المفاتيح السرية)");
}

$("btnSaveSettings").addEventListener("click", () => saveSettingsNow(true));
$("btnExportTabSave").addEventListener("click", () => saveSettingsNow(true));
$("btnExportPreset").addEventListener("click", exportPresetJson);
$("btnExportTabPreset").addEventListener("click", exportPresetJson);

$("btnResetSettings").addEventListener("click", () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
  location.reload();
});

$("inImportPreset").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      applySettings(JSON.parse(r.result));
      saveSettingsNow(false);
      showToast("📥 تم استيراد وتطبيق الإعدادات بنجاح");
    } catch (_) {
      showToast("❌ ملف الإعدادات غير صالح");
    }
  };
  r.readAsText(f, "utf-8");
  e.target.value = "";
});

// =========================================================================
// 10. KEYBOARD SHORTCUTS & BOOT
// =========================================================================

document.addEventListener("keydown", (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
    e.preventDefault();
    saveSettingsNow(true);
    return;
  }

  const tag = (document.activeElement?.tagName || "").toLowerCase();
  if (["input", "textarea", "select"].includes(tag) || document.activeElement?.isContentEditable) return;
  if ($("fullscreenDialog").open || $("guideDialog").open) return;

  if (e.code === "Space") {
    e.preventDefault();
    toggleAnimatedPreview();
  } else if (e.key === "ArrowLeft") {
    e.preventDefault();
    selectQuestionIndex(CUR_IDX + 1);
  } else if (e.key === "ArrowRight") {
    e.preventDefault();
    selectQuestionIndex(CUR_IDX - 1);
  } else if (e.key.toLowerCase() === "f") {
    e.preventDefault();
    $("fullscreenDialog").showModal();
    syncFullscreenCanvasIfOpen();
  }
});

function updateEngineBadge() {
  const badge = $("engineBadge");
  if (isNativeAndroidEdgeTtsAvailable()) {
    badge.textContent = "تطبيق أندرويد • MP4 + Edge TTS مدمج";
  } else if (STATE.engineMode === "server") {
    badge.textContent = "سيرفر FFmpeg + Edge TTS";
  } else if (BROWSER_CAPS?.canWebCodecsMp4 && BROWSER_CAPS.audioMuxCodec === "aac") {
    badge.textContent = "MP4 حقيقي (H.264 + AAC)";
  } else if (BROWSER_CAPS?.mediaRecorderMp4HasAac) {
    badge.textContent = "MP4 قياسي (H.264 + AAC)";
  } else if (BROWSER_CAPS?.canWebCodecsMp4 && BROWSER_CAPS.audioMuxCodec) {
    badge.textContent = `MP4 حقيقي (H.264 + ${BROWSER_CAPS.audioMuxCodec.toUpperCase()})`;
  } else {
    badge.textContent = "محرك المتصفح المباشر";
  }
}

function initGlobalAudioUnlock() {
  const onFirstGesture = () => {
    unlockAudio({ primeElement: true });
    document.removeEventListener("pointerdown", onFirstGesture, true);
    document.removeEventListener("keydown", onFirstGesture, true);
  };
  document.addEventListener("pointerdown", onFirstGesture, { capture: true, passive: true });
  document.addEventListener("keydown", onFirstGesture, { capture: true, passive: true });
}

async function boot() {
  initStudioThemeToggle();
  initDialogFallbacks();
  initPopoverMenu();
  initInspectorTabs();
  initGlobalAudioUnlock();

  $("inQuestions").value = SAMPLES.model2;
  if ($("inPronunciationRules")) {
    $("inPronunciationRules").value = DEFAULT_PRONUNCIATION_RULES;
  }

  // Detect Native Android APK capabilities and surface direct Edge Neural TTS
  const isNativeAndroid = isNativeAndroidEdgeTtsAvailable();
  if (isNativeAndroid) {
    if ($("edgeCardSubtitle")) {
      $("edgeCardSubtitle").textContent = "شاكر / سلمى / حامد — مدمج ومجاني 100% على الهاتف";
    }
    if ($("edgeNativeHint")) {
      $("edgeNativeHint").textContent = "✅ يعمل صوت Microsoft Edge Neural مباشرة من تطبيق الأندرويد مجاناً بالكامل بدون سيرفر أو API!";
    }
    if ($("edgeServerUrlField")) {
      $("edgeServerUrlField").hidden = true;
    }
  }

  let hadSaved = false;
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      applySettings(JSON.parse(saved));
      hadSaved = true;
    }
  } catch (_) {}

  // On first launch inside Android APK, default directly to free native Egyptian Edge TTS (+5%)!
  if (!hadSaved && isNativeAndroid) {
    setVoiceProvider("edge");
    setGroupActive("chipsMusic", "none");
    STATE.musicStyle = "none";
    $("slMusicVol").value = "0";
    $("valMusicVol").textContent = "0%";
  }

  SLIDER_MAP.forEach(([slId, valId, fmt]) => {
    if ($(slId) && $(valId)) $(valId).textContent = fmt($(slId).value);
  });

  syncMaxFitControlsUI();
  updateEdgeNotice();
  refreshParsed();
  populateVisualEditor();
  document.querySelector(".phase-pill.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });

  if (document.fonts?.ready) {
    document.fonts.ready.then(() => scheduleCanvasRender());
  }

  BROWSER_CAPS = await detectBrowserCapabilities(1920, 1080);
  updateEngineBadge();

  // Register Offline PWA Service Worker on web hosts (skip inside Android WebViewAssetLoader)
  if (
    "serviceWorker" in navigator &&
    !isNativeAndroid &&
    location.protocol.startsWith("http") &&
    location.hostname !== "appassets.androidplatform.net"
  ) {
    navigator.serviceWorker.register("./sw.js").catch(() => {});
  }

  if (!isNativeAndroid && !location.hostname.endsWith(".github.io") && location.hostname !== "appassets.androidplatform.net") {
    try {
      const resp = await fetch("/api/health", { method: "GET" });
      if (resp.ok) {
        const data = await resp.json();
        if (data?.ok && data.engine === "playwright-ffmpeg") {
          IS_SERVER_AVAILABLE = true;
          STATE.engineMode = "server";
          setGroupActive("chipsEngineMode", "server");
          $("serverUrlWrap").hidden = false;
          updateEdgeNotice();
          updateEngineBadge();
        }
      }
    } catch (_) {}
  }
}

boot();
