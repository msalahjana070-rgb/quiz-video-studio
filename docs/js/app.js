// Main Application Controller for Quiz Video Studio (Public Browser-Native + Optional Server Engine)

import { SAMPLES, QUESTION_TEMPLATE } from "./samples.js";
import { parseQuestionsText, toEngDigits } from "./parser.js";
import {
  buildFullSoundtrack,
  decodeCustomMusicFile,
  playPcmBuffer,
  stopPreviewAudio
} from "./audio.js";
import {
  SIZE_DIMS,
  THEMES,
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

const STORAGE_KEY = "quiz_video_studio_public_v1";
const $ = (id) => document.getElementById(id);

const STATE = {
  answerMode: "lift",
  expLayout: "box",
  theme: "navy_gold",
  musicStyle: "calm_piano",
  sizeKey: "1280x720",
  fontFamily: "Cairo",
  pattern: "none",
  timerStyle: "ring",
  transition: "fade",
  wmPos: "bottom-left",
  engineMode: "browser",
  previewScene: "question" // "question" | "intro" | "outro"
};

let PARSED_QS = [];
let CUR_IDX = 0;
let CUSTOM_MUSIC_PCM = null;
let ASSETS = {
  logoImg: null,
  qrImg: null,
  diagramMap: new Map()
};

let ANIM_RAF = null;
let IS_PLAYING_PREVIEW = false;
let IS_TESTING_AUDIO = false;
let EXPORT_ABORT = null;
let LAST_VIDEO_URL = null;
let LAST_VIDEO_BLOB = null;
let LAST_VIDEO_NAME = "quiz_video.mp4";
let SAVE_TIMER = null;
let RENDER_RAF = null;

function fmtMMSS(sec) {
  const s = Math.max(0, Math.round(sec || 0));
  const mm = String(Math.floor(s / 60)).padStart(2, "0");
  const ss = String(s % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.style.display = "block";
  clearTimeout(window._toastTimer);
  window._toastTimer = setTimeout(() => {
    t.style.display = "none";
  }, 2700);
}

function loadImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file) return resolve(null);
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("تعذر قراءة الصورة"));
    };
    img.src = url;
  });
}

function getSelectedQuestions() {
  if (!PARSED_QS.length) return [];
  const startI = Math.max(1, parseInt($("inQFrom").value, 10) || 1);
  const endI = parseInt($("inQTo").value, 10) || PARSED_QS.length;
  let sel = PARSED_QS.filter((q) => q.num >= startI && q.num <= endI);
  if (!sel.length) sel = PARSED_QS.slice(startI - 1, endI);
  if (!sel.length) sel = PARSED_QS;
  return sel;
}

function buildConfig() {
  return {
    answerMode: STATE.answerMode,
    expLayout: STATE.expLayout,
    highlightKw: $("chkHlKw").checked,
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
    autoTiming: $("chkAutoTiming").checked,
    qReadSec: parseFloat($("slQRead").value),
    optStepSec: 0.40,
    timerSec: parseInt($("slTimer").value, 10),
    ansHoldSec: parseFloat($("slAnsHold").value),
    expHoldSec: parseFloat($("slExpHold").value),
    sizeKey: STATE.sizeKey,
    fontFamily: STATE.fontFamily,
    qSize: parseInt($("slQSize").value, 10),
    optSize: parseInt($("slOptSize").value, 10),
    expSize: parseInt($("slExpSize").value, 10),
    lineHeight: 1.52,
    pattern: STATE.pattern,
    timerStyle: STATE.timerStyle,
    transition: STATE.transition,
    totalDisplay: parseInt($("inTotalDisp").value, 10) || 0,
    topTitle: $("inTopTitle").value.trim() || "مراجعة ليلة الامتحان",
    footRight: $("inFootRight").value.trim(),
    footCenter: $("inFootCenter").value.trim(),
    showProgressLine: $("chkProgLine").checked,
    enableIntro: $("chkIntro").checked,
    introTitle: $("inIntroTitle").value.trim(),
    introSub: $("inIntroSub").value.trim(),
    introSec: 3.0,
    enableOutro: $("chkOutro").checked,
    outroTitle: $("inOutroTitle").value.trim(),
    outroSub: $("inOutroSub").value.trim(),
    outroSec: 3.5,
    wmText: $("inWmText").value.trim(),
    wmPos: STATE.wmPos,
    wmOpacity: parseFloat($("slWmOpacity").value)
  };
}

function updateEstimatedDuration() {
  const sel = getSelectedQuestions();
  if (!sel.length) {
    $("estDuration").innerHTML = "⏱️ المدة المتوقعة: <b>00:00</b>";
    return;
  }
  const tl = buildTimeline(buildConfig(), sel);
  $("estDuration").innerHTML = `⏱️ المدة المتوقعة (${sel.length} سؤال): <b>${fmtMMSS(tl.totalSec)}</b>`;
}

function scheduleCanvasRender() {
  if (IS_PLAYING_PREVIEW) return;
  if (RENDER_RAF) cancelAnimationFrame(RENDER_RAF);
  RENDER_RAF = requestAnimationFrame(() => {
    RENDER_RAF = null;
    renderStaticPreview();
  });
}

function renderStaticPreview() {
  const cfg = buildConfig();
  const [width, height] = SIZE_DIMS[cfg.sizeKey] || [1280, 720];
  const canvas = $("previewCanvas");
  if (canvas.width !== width || canvas.height !== height) {
    canvas.width = width;
    canvas.height = height;
  }
  const ctx = canvas.getContext("2d", { alpha: false });

  if (STATE.previewScene === "intro" || STATE.previewScene === "outro") {
    drawSplashFrame(ctx, {
      width,
      height,
      cfg,
      assets: ASSETS,
      kind: STATE.previewScene,
      phase: 1.0
    });
    updateEstimatedDuration();
    return;
  }

  const fallbackQ = {
    num: 1,
    topic: "",
    questionRaw: "الصق أسئلتك من القسم 1 أو اختر نموذجاً جاهزاً للمعاينة...",
    options: [
      { letter: "أ", raw: "الاختيار الأول" },
      { letter: "ب", raw: "الإجابة الصحيحة" },
      { letter: "ج", raw: "الاختيار الثالث" }
    ],
    correctIndex: 1,
    correctLetter: "ب",
    expRaw: "هنا يظهر التعليل والتفسير العلمي المنظم بوضوح تام.",
    cards: [{ kind: "core", icon: "💡", title: "الفكرة الأساسية", raw: "هنا يظهر التعليل والتفسير العلمي المنظم بوضوح تام." }]
  };

  const q = PARSED_QS[CUR_IDX] || fallbackQ;
  const totalQ = PARSED_QS.length || 1;
  const lifted = cfg.answerMode === "lift";

  drawQuizFrame(ctx, {
    width,
    height,
    cfg,
    q,
    qIndex: Math.min(CUR_IDX, totalQ - 1),
    totalQ,
    assets: ASSETS,
    state: {
      phase: 1.0,
      visibleOpts: q.options.length,
      revealAnswer: true,
      liftedStage: lifted,
      liftP: 1.0,
      showExp: !!q.expRaw,
      expAlpha: 1.0,
      timerNum: 0
    }
  });
  updateEstimatedDuration();
}

// --- Interactive Animated Preview Player (Current Question with Real Audio) ---
function stopAnimatedPreview() {
  if (ANIM_RAF) {
    cancelAnimationFrame(ANIM_RAF);
    ANIM_RAF = null;
  }
  IS_PLAYING_PREVIEW = false;
  stopPreviewAudio();
  $("btnPlayPreview").textContent = "▶️ معاينة متحركة";
  $("btnPlayPreview").classList.remove("btn-danger");
  $("btnPlayPreview").classList.add("btn-blue");
  renderStaticPreview();
}

function toggleAnimatedPreview() {
  if (IS_PLAYING_PREVIEW) {
    stopAnimatedPreview();
    return;
  }
  if (!PARSED_QS.length) {
    showToast("⚠️ أضف سؤالاً واحداً على الأقل للمعاينة المتحركة");
    return;
  }

  // Switch tab to Question
  setPreviewScene("question");
  const cfg = buildConfig();
  const q = PARSED_QS[CUR_IDX];
  const singleCfg = { ...cfg, enableIntro: false, enableOutro: false, transition: "none" };
  const timeline = buildTimeline(singleCfg, [q]);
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

  // Synthesize audio for this single question
  const pcm = buildFullSoundtrack({
    totalSec,
    sfxEvents: timeline.sfxEvents,
    musicVol: cfg.musicVol,
    sfxVol: cfg.sfxVol,
    musicStyle: cfg.musicStyle,
    customMusicPcm: CUSTOM_MUSIC_PCM
  });

  IS_PLAYING_PREVIEW = true;
  $("btnPlayPreview").textContent = "⏹️ إيقاف المعاينة";
  $("btnPlayPreview").classList.remove("btn-blue");
  $("btnPlayPreview").classList.add("btn-danger");

  playPcmBuffer(pcm);
  const startTime = performance.now();

  const tick = (now) => {
    if (!IS_PLAYING_PREVIEW) return;
    const elapsed = (now - startTime) / 1000;
    if (elapsed >= totalSec) {
      stopAnimatedPreview();
      return;
    }
    renderTimelineAt(ctx, timeline, elapsed, {
      width, height, cfg: singleCfg, assets: ASSETS, transA, transB
    });
    ANIM_RAF = requestAnimationFrame(tick);
  };
  ANIM_RAF = requestAnimationFrame(tick);
}

// --- Accordion Expand/Collapse All ---
function syncToggleAllBtn() {
  const items = Array.from(document.querySelectorAll("#studioAccordion > details.acc"));
  const allOpen = items.every((d) => d.open);
  const btn = $("btnToggleAll");
  btn.setAttribute("aria-expanded", String(allOpen));
  btn.textContent = allOpen ? "📁 إغلاق الكل" : "📂 فتح الكل";
}

$("btnToggleAll").addEventListener("click", () => {
  const items = Array.from(document.querySelectorAll("#studioAccordion > details.acc"));
  const expand = $("btnToggleAll").getAttribute("aria-expanded") !== "true";
  items.forEach((d) => { d.open = expand; });
  syncToggleAllBtn();
});

document.querySelectorAll("#studioAccordion > details.acc").forEach((d) => {
  d.addEventListener("toggle", syncToggleAllBtn);
});

// --- Scene Tabs ---
function setPreviewScene(scene) {
  STATE.previewScene = scene;
  document.querySelectorAll(".scene-tab").forEach((t) => {
    const active = t.dataset.scene === scene;
    t.classList.toggle("active", active);
    t.setAttribute("aria-selected", String(active));
  });
  scheduleCanvasRender();
}

document.querySelectorAll(".scene-tab").forEach((tab) => {
  tab.addEventListener("click", () => {
    if (IS_PLAYING_PREVIEW) stopAnimatedPreview();
    setPreviewScene(tab.dataset.scene);
  });
});

// --- Pin Stage (Mobile) ---
$("btnPin").addEventListener("click", () => {
  const pinned = $("stageShell").classList.toggle("pinned");
  $("btnPin").classList.toggle("active", pinned);
  $("btnPin").textContent = pinned ? "📌 الشاشة مثبتة" : "📌 تثبيت الشاشة";
});

// --- Save PNG Snapshot ---
$("btnSavePng").addEventListener("click", () => {
  const canvas = $("previewCanvas");
  const url = canvas.toDataURL("image/png");
  const a = document.createElement("a");
  const qNum = PARSED_QS[CUR_IDX]?.num || 1;
  a.href = url;
  a.download = STATE.previewScene === "question" ? `question_${qNum}.png` : `${STATE.previewScene}.png`;
  a.click();
  showToast("📸 تم حفظ الإطار كصورة PNG عالية الدقة");
});

// --- Chip Groups ---
const MUSIC_LABELS = {
  calm_piano: "بيانو هادئ",
  focus_pulse: "تركيز علمي",
  study_lofi: "لو-فاي",
  none: "صامت"
};

function bindChips(containerId, stateKey, onPick) {
  const box = $(containerId);
  if (!box) return;
  box.querySelectorAll(".chip").forEach((el) => {
    el.addEventListener("click", () => {
      box.querySelectorAll(".chip").forEach((c) => c.classList.remove("active"));
      el.classList.add("active");
      STATE[stateKey] = el.dataset.val;
      if (onPick) onPick(STATE[stateKey]);
      scheduleCanvasRender();
      scheduleAutoSave();
    });
  });
}

bindChips("chipsAnswerMode", "answerMode", (v) => {
  $("badgeTheme").textContent = v === "lift" ? "صعود الإجابة" : "كلاسيكي";
});
bindChips("chipsExpLayout", "expLayout");
bindChips("chipsMusic", "musicStyle", (v) => {
  $("badgeMusic").textContent = MUSIC_LABELS[v] || v;
});
bindChips("chipsSize", "sizeKey", (v) => {
  $("badgeSize").textContent = v;
});
bindChips("chipsFont", "fontFamily");
bindChips("chipsPattern", "pattern");
bindChips("chipsTimerStyle", "timerStyle");
bindChips("chipsTrans", "transition");
bindChips("chipsWmPos", "wmPos");
bindChips("chipsEngineMode", "engineMode", (v) => {
  $("serverUrlWrap").style.display = v === "server" ? "block" : "none";
  updateEngineBadge();
});

// --- Theme Swatches ---
$("themeSwatches").querySelectorAll(".swatch").forEach((sw) => {
  sw.addEventListener("click", () => {
    $("themeSwatches").querySelectorAll(".swatch").forEach((s) => s.classList.remove("active"));
    sw.classList.add("active");
    STATE.theme = sw.dataset.val;
    $("chkCustomColors").checked = false;
    const th = THEMES[STATE.theme];
    $("colBg").value = th.bg;
    $("colAccent").value = th.accent;
    $("colText").value = th.text;
    $("colCorrect").value = th.correct_bg;
    $("colOpt").value = th.opt_bg;
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

// --- Sliders ---
const SLIDER_MAP = [
  ["slMusicVol", "valMusicVol", (v) => Math.round(v * 100) + "%"],
  ["slSfxVol", "valSfxVol", (v) => Math.round(v * 100) + "%"],
  ["slQRead", "valQRead", (v) => v + " ث"],
  ["slTimer", "valTimer", (v) => v + " ث"],
  ["slAnsHold", "valAnsHold", (v) => v + " ث"],
  ["slExpHold", "valExpHold", (v) => v + " ث"],
  ["slQSize", "valQSize", (v) => v],
  ["slOptSize", "valOptSize", (v) => v],
  ["slExpSize", "valExpSize", (v) => v],
  ["slWmOpacity", "valWmOpacity", (v) => Math.round(v * 100) + "%"]
];

SLIDER_MAP.forEach(([slId, valId, fmt]) => {
  const el = $(slId);
  el.addEventListener("input", () => {
    $(valId).textContent = fmt(el.value);
    scheduleCanvasRender();
  });
  el.addEventListener("change", scheduleAutoSave);
});

// --- Live Reactive Inputs ---
[
  "inQFrom", "inQTo", "inTotalDisp", "chkHlKw", "chkCustomColors",
  "colBg", "colAccent", "colText", "colCorrect", "colOpt",
  "chkAutoTiming", "inTopTitle", "inFootRight", "inFootCenter",
  "chkProgLine", "chkIntro", "inIntroTitle", "inIntroSub",
  "chkOutro", "inOutroTitle", "inOutroSub", "inWmText", "inServerUrl"
].forEach((id) => {
  const el = $(id);
  if (!el) return;
  el.addEventListener("input", scheduleCanvasRender);
  el.addEventListener("change", () => {
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

// --- Questions Parsing & Navigation ---
function refreshParsed() {
  PARSED_QS = parseQuestionsText($("inQuestions").value);
  $("badgeQ").textContent = PARSED_QS.length === 1 ? "سؤال واحد" : `${PARSED_QS.length} سؤال`;
  if (CUR_IDX >= PARSED_QS.length) CUR_IDX = 0;
  scheduleCanvasRender();
}

$("inQuestions").addEventListener("input", refreshParsed);

$("btnPrevQ").addEventListener("click", () => {
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview();
  if (!PARSED_QS.length) return;
  setPreviewScene("question");
  CUR_IDX = (CUR_IDX - 1 + PARSED_QS.length) % PARSED_QS.length;
  scheduleCanvasRender();
});

$("btnNextQ").addEventListener("click", () => {
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview();
  if (!PARSED_QS.length) return;
  setPreviewScene("question");
  CUR_IDX = (CUR_IDX + 1) % PARSED_QS.length;
  scheduleCanvasRender();
});

$("btnPlayPreview").addEventListener("click", toggleAnimatedPreview);

// --- Audio Audition Button ---
$("btnTestAudio").addEventListener("click", () => {
  if (IS_TESTING_AUDIO) {
    stopPreviewAudio();
    IS_TESTING_AUDIO = false;
    $("btnTestAudio").textContent = "🔊 تجربة الصوت";
    return;
  }
  const cfg = buildConfig();
  const pcm = buildFullSoundtrack({
    totalSec: 5.5,
    sfxEvents: [[0.2, "q_in"], [1.2, "opt_pop"], [2.2, "tick"], [3.2, "ding"], [4.0, "lift"]],
    musicVol: cfg.musicVol,
    sfxVol: cfg.sfxVol,
    musicStyle: cfg.musicStyle,
    customMusicPcm: CUSTOM_MUSIC_PCM
  });
  IS_TESTING_AUDIO = true;
  $("btnTestAudio").textContent = "⏹️ إيقاف الصوت";
  playPcmBuffer(pcm, () => {
    IS_TESTING_AUDIO = false;
    $("btnTestAudio").textContent = "🔊 تجربة الصوت";
  });
});

// --- Samples & Template ---
$("templatePreview").textContent = QUESTION_TEMPLATE;

$("btnCopyTemplate").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(QUESTION_TEMPLATE);
    showToast("📋 تم نسخ قالب السؤال للحافظة");
  } catch (_) {
    $("inQuestions").value = QUESTION_TEMPLATE;
    refreshParsed();
    showToast("📋 تم إدراج قالب السؤال في المربع");
  }
});

$("btnLoadM2").addEventListener("click", () => {
  $("inQuestions").value = SAMPLES.model2;
  $("inQFrom").value = 1;
  $("inQTo").value = 10;
  $("inTotalDisp").value = 10;
  $("inTopTitle").value = "النموذج الاسترشادي | مراجعة الكيمياء";
  CUR_IDX = 0;
  refreshParsed();
  showToast("📘 تم تحميل نموذج الكيمياء (10 أسئلة)");
});

$("btnLoadElec").addEventListener("click", () => {
  $("inQuestions").value = SAMPLES.electrochem;
  $("inQFrom").value = 1;
  $("inQTo").value = 1;
  $("inTotalDisp").value = 0;
  $("inTopTitle").value = "ليلة الامتحان | الكيمياء الكهربية";
  CUR_IDX = 0;
  refreshParsed();
  showToast("⚡ تم تحميل مثال الكيمياء الكهربية");
});

$("btnLoadGeneral").addEventListener("click", () => {
  $("inQuestions").value = SAMPLES.general;
  $("inQFrom").value = 1;
  $("inQTo").value = 3;
  $("inTotalDisp").value = 3;
  $("inTopTitle").value = "مراجعة عامة | فيزياء وأحياء";
  CUR_IDX = 0;
  refreshParsed();
  showToast("🌍 تم تحميل مثال عام (فيزياء وأحياء)");
});

// --- File Uploads ---
$("inTxtFile").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    $("inQuestions").value = r.result;
    refreshParsed();
    $("inQFrom").value = 1;
    $("inQTo").value = PARSED_QS.length || 10;
    showToast(`✅ تم تحميل ${PARSED_QS.length} سؤال من الملف`);
  };
  r.readAsText(f, "utf-8");
});

$("inDiagFiles").addEventListener("change", async (e) => {
  ASSETS.diagramMap.clear();
  const files = Array.from(e.target.files || []);
  for (const f of files) {
    const nums = toEngDigits(f.name).match(/\d+/);
    if (nums) {
      try {
        const img = await loadImageFile(f);
        ASSETS.diagramMap.set(parseInt(nums[0], 10), img);
      } catch (_) {}
    }
  }
  $("diagInfo").textContent = files.length ? `✅ تم تحميل ${ASSETS.diagramMap.size} صورة رسم للأسئلة` : "";
  $("btnClearDiag").style.display = files.length ? "inline" : "none";
  scheduleCanvasRender();
});

$("btnClearDiag").addEventListener("click", () => {
  ASSETS.diagramMap.clear();
  $("inDiagFiles").value = "";
  $("diagInfo").textContent = "";
  $("btnClearDiag").style.display = "none";
  scheduleCanvasRender();
});

$("inMusicFile").addEventListener("change", async (e) => {
  const f = e.target.files[0];
  if (!f) return;
  $("musicInfo").textContent = "⏳ جاري قراءة ملف الصوت...";
  try {
    CUSTOM_MUSIC_PCM = await decodeCustomMusicFile(f);
    $("musicInfo").textContent = `✅ موسيقى مخصصة: ${f.name}`;
    $("btnClearMusic").style.display = "inline";
    showToast("🎵 تم تجهيز ملف الموسيقى الخاص بك");
  } catch (err) {
    CUSTOM_MUSIC_PCM = null;
    $("musicInfo").textContent = "";
    showToast("❌ تعذر قراءة ملف الصوت، جرب MP3 أو WAV");
  }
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
    ASSETS.logoImg = await loadImageFile(e.target.files[0]);
    updateBrandInfo();
    scheduleCanvasRender();
  } catch (_) {
    showToast("❌ تعذر تحميل صورة اللوجو");
  }
});

$("inQrFile").addEventListener("change", async (e) => {
  try {
    ASSETS.qrImg = await loadImageFile(e.target.files[0]);
    updateBrandInfo();
    scheduleCanvasRender();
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

// --- Server FormData Builder (when using optional Docker Server Engine) ---
function buildServerFormData() {
  const cfg = buildConfig();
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
    auto_timing: cfg.autoTiming,
    q_read_sec: cfg.qReadSec,
    opt_step_sec: cfg.optStepSec,
    timer_sec: cfg.timerSec,
    ans_hold_sec: cfg.ansHoldSec,
    exp_hold_sec: cfg.expHoldSec,
    size_key: cfg.sizeKey,
    font_family: cfg.fontFamily,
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

// --- Video Export Handler ---
$("btnCancelExport").addEventListener("click", () => {
  if (EXPORT_ABORT) EXPORT_ABORT.abort();
});

$("btnExport").addEventListener("click", async () => {
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview();

  const selected = getSelectedQuestions();
  if (!selected.length) {
    showToast("⚠️ من فضلك أضف الأسئلة أولاً في القسم 1");
    return;
  }

  const btn = $("btnExport");
  btn.disabled = true;
  $("statusPill").textContent = "جاري التصدير...";
  $("statusPill").className = "status-pill busy";
  $("progressBox").style.display = "block";
  $("resultBox").style.display = "none";
  $("progBar").style.width = "4%";
  $("progText").textContent = "⏳ جاري بدء التصدير...";

  EXPORT_ABORT = new AbortController();

  try {
    const onProgress = (pct, msg) => {
      $("progBar").style.width = `${Math.max(4, Math.min(100, pct))}%`;
      $("progText").textContent = `⏳ ${msg}`;
    };

    if (STATE.engineMode === "server") {
      const srvRes = await exportVideoViaServer({
        serverBaseUrl: $("inServerUrl").value.trim(),
        formData: buildServerFormData(),
        onProgress,
        signal: EXPORT_ABORT.signal
      });
      $("progressBox").style.display = "none";
      $("resultBox").style.display = "block";
      $("resVideo").src = srvRes.streamUrl;
      $("resDownload").href = srvRes.downloadUrl;
      $("resDownload").download = srvRes.filename;
      $("resMeta").innerHTML = srvRes.metaHtml;
      $("btnShareVideo").style.display = "none";
    } else {
      const res = await exportVideoInBrowser({
        cfg: buildConfig(),
        questions: selected,
        assets: ASSETS,
        customMusicPcm: CUSTOM_MUSIC_PCM,
        onProgress,
        signal: EXPORT_ABORT.signal
      });

      if (LAST_VIDEO_URL) URL.revokeObjectURL(LAST_VIDEO_URL);
      LAST_VIDEO_BLOB = res.blob;
      LAST_VIDEO_NAME = res.filename;
      LAST_VIDEO_URL = URL.createObjectURL(res.blob);

      $("progressBox").style.display = "none";
      $("resultBox").style.display = "block";
      $("resVideo").src = LAST_VIDEO_URL;
      $("resDownload").href = LAST_VIDEO_URL;
      $("resDownload").download = res.filename;
      $("resMeta").innerHTML =
        `✅ فيديو حقيقي جاهز لواتساب ويوتيوب بدون أي سيرفر!<br>` +
        `⏱️ المدة: <b dir="ltr" style="unicode-bidi:isolate">${fmtMMSS(res.durationSec)}</b> (${res.durationSec.toFixed(1)} ثانية) | ` +
        `📐 الدقة: <b dir="ltr" style="unicode-bidi:isolate">${res.width}×${res.height}</b> | ` +
        `💾 الحجم: <b dir="ltr" style="unicode-bidi:isolate">${res.sizeMb} MB</b> | 🎞️ <span dir="ltr" style="unicode-bidi:isolate">${res.codecsLabel}</span>`;

      // Show native Web Share button if device supports file sharing (great for WhatsApp on mobile!)
      const testFile = new File([res.blob], res.filename, { type: res.mimeType });
      if (navigator.canShare && navigator.canShare({ files: [testFile] })) {
        $("btnShareVideo").style.display = "inline-flex";
      } else {
        $("btnShareVideo").style.display = "none";
      }
    }

    $("statusPill").textContent = "تم التصدير ✓";
    $("statusPill").className = "status-pill";
    showToast("✅ تم إنتاج الفيديو بنجاح!");
  } catch (err) {
    $("progressBox").style.display = "none";
    if (err?.name === "AbortError") {
      $("statusPill").textContent = "تم الإلغاء";
      $("statusPill").className = "status-pill";
      showToast("تم إلغاء التصدير");
    } else {
      $("statusPill").textContent = "خطأ";
      $("statusPill").className = "status-pill error";
      alert(`❌ حدث خطأ أثناء التصدير:\n${err?.message || err}`);
    }
  } finally {
    EXPORT_ABORT = null;
    btn.disabled = false;
  }
});

$("btnShareVideo").addEventListener("click", async () => {
  if (!LAST_VIDEO_BLOB) return;
  try {
    const file = new File([LAST_VIDEO_BLOB], LAST_VIDEO_NAME, { type: LAST_VIDEO_BLOB.type });
    await navigator.share({ files: [file], title: $("inTopTitle").value || "فيديو مراجعة" });
  } catch (_) {}
});

// --- LocalStorage Persistence + Preset JSON Export/Import ---
function collectSettings() {
  return {
    state: { ...STATE },
    chkHlKw: $("chkHlKw").checked,
    chkCustomColors: $("chkCustomColors").checked,
    colBg: $("colBg").value,
    colAccent: $("colAccent").value,
    colText: $("colText").value,
    colCorrect: $("colCorrect").value,
    colOpt: $("colOpt").value,
    slMusicVol: $("slMusicVol").value,
    slSfxVol: $("slSfxVol").value,
    chkAutoTiming: $("chkAutoTiming").checked,
    slQRead: $("slQRead").value,
    slTimer: $("slTimer").value,
    slAnsHold: $("slAnsHold").value,
    slExpHold: $("slExpHold").value,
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
    chkOutro: $("chkOutro").checked,
    inOutroTitle: $("inOutroTitle").value,
    inOutroSub: $("inOutroSub").value,
    inWmText: $("inWmText").value,
    slWmOpacity: $("slWmOpacity").value,
    inServerUrl: $("inServerUrl").value
  };
}

function setChipActive(containerId, val) {
  const box = $(containerId);
  if (!box || !val) return;
  box.querySelectorAll(".chip, .swatch").forEach((el) => {
    el.classList.toggle("active", el.dataset.val === val);
  });
}

function applySettings(s) {
  if (!s || typeof s !== "object") return;
  if (s.state) {
    Object.assign(STATE, s.state);
    setChipActive("chipsAnswerMode", STATE.answerMode);
    $("badgeTheme").textContent = STATE.answerMode === "lift" ? "صعود الإجابة" : "كلاسيكي";
    setChipActive("chipsExpLayout", STATE.expLayout);
    setChipActive("themeSwatches", STATE.theme);
    setChipActive("chipsMusic", STATE.musicStyle);
    $("badgeMusic").textContent = MUSIC_LABELS[STATE.musicStyle] || STATE.musicStyle;
    setChipActive("chipsSize", STATE.sizeKey);
    $("badgeSize").textContent = STATE.sizeKey;
    setChipActive("chipsFont", STATE.fontFamily);
    setChipActive("chipsPattern", STATE.pattern);
    setChipActive("chipsTimerStyle", STATE.timerStyle);
    setChipActive("chipsTrans", STATE.transition);
    setChipActive("chipsWmPos", STATE.wmPos);
    setChipActive("chipsEngineMode", STATE.engineMode);
    $("serverUrlWrap").style.display = STATE.engineMode === "server" ? "block" : "none";
  }
  const setVal = (id, v) => { if (v !== undefined && $(id)) $(id).value = v; };
  const setChk = (id, v) => { if (v !== undefined && $(id)) $(id).checked = !!v; };

  setChk("chkHlKw", s.chkHlKw);
  setChk("chkCustomColors", s.chkCustomColors);
  setVal("colBg", s.colBg);
  setVal("colAccent", s.colAccent);
  setVal("colText", s.colText);
  setVal("colCorrect", s.colCorrect);
  setVal("colOpt", s.colOpt);
  setVal("slMusicVol", s.slMusicVol);
  setVal("slSfxVol", s.slSfxVol);
  setChk("chkAutoTiming", s.chkAutoTiming);
  setVal("slQRead", s.slQRead);
  setVal("slTimer", s.slTimer);
  setVal("slAnsHold", s.slAnsHold);
  setVal("slExpHold", s.slExpHold);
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
  setChk("chkOutro", s.chkOutro);
  setVal("inOutroTitle", s.inOutroTitle);
  setVal("inOutroSub", s.inOutroSub);
  setVal("inWmText", s.inWmText);
  setVal("slWmOpacity", s.slWmOpacity);
  setVal("inServerUrl", s.inServerUrl);

  SLIDER_MAP.forEach(([slId, valId, fmt]) => {
    $(valId).textContent = fmt($(slId).value);
  });
  updateEngineBadge();
  scheduleCanvasRender();
}

function saveSettingsNow(showNotice) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collectSettings()));
    if (showNotice) showToast("✅ تم حفظ إعداداتك على جهازك بنجاح");
  } catch (_) {
    if (showNotice) showToast("⚠️ تعذر الحفظ في المتصفح (وضع التصفح الخاص؟)");
  }
}

function scheduleAutoSave() {
  clearTimeout(SAVE_TIMER);
  SAVE_TIMER = setTimeout(() => saveSettingsNow(false), 450);
}

$("btnSaveSettings").addEventListener("click", () => saveSettingsNow(true));

$("btnResetSettings").addEventListener("click", () => {
  try { localStorage.removeItem(STORAGE_KEY); } catch (_) {}
  location.reload();
});

$("btnExportPreset").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(collectSettings(), null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "studio_settings_preset.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  showToast("📤 تم تنزيل ملف الإعدادات JSON");
});

$("inImportPreset").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const parsed = JSON.parse(r.result);
      applySettings(parsed);
      saveSettingsNow(false);
      showToast("📥 تم استيراد وتطبيق الإعدادات بنجاح");
    } catch (_) {
      showToast("❌ ملف الإعدادات غير صالح");
    }
  };
  r.readAsText(f, "utf-8");
  e.target.value = "";
});

// --- Engine Auto-Detection & Boot ---
let BROWSER_CAPS = null;

function updateEngineBadge() {
  const badge = $("engineBadge");
  if (STATE.engineMode === "server") {
    badge.textContent = "🖥️ محرك السيرفر (FFmpeg)";
  } else if (BROWSER_CAPS?.canWebCodecsMp4) {
    badge.textContent = `⚡ MP4 حقيقي (H.264 + ${(BROWSER_CAPS.audioMuxCodec || "AAC").toUpperCase()})`;
  } else {
    badge.textContent = "🌐 محرك المتصفح";
  }
}

async function boot() {
  $("inQuestions").value = SAMPLES.model2;

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) applySettings(JSON.parse(saved));
  } catch (_) {}

  refreshParsed();
  syncToggleAllBtn();

  // Wait for Google Fonts to load, then re-render crisp Arabic typography
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => scheduleCanvasRender());
  }

  BROWSER_CAPS = await detectBrowserCapabilities(1280, 720);
  updateEngineBadge();

  // Auto-detect if served from our Docker FastAPI server (same origin /api/health)
  if (!location.hostname.endsWith(".github.io")) {
    try {
      const resp = await fetch("/api/health", { method: "GET" });
      if (resp.ok) {
        const data = await resp.json();
        if (data && data.ok && data.engine === "playwright-ffmpeg") {
          STATE.engineMode = "server";
          setChipActive("chipsEngineMode", "server");
          $("serverUrlWrap").style.display = "block";
          updateEngineBadge();
        }
      }
    } catch (_) {
      // Static hosting — stay in fast browser mode!
    }
  }
}

boot();
