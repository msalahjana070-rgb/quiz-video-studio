// Main Application Controller for Quiz Video Studio
// Supports:
//  - Main Pro Mode (100% preserved) + Separate Easy Mode (3-step, fixed max-text preset)
//  - All Free Natural Arabic Voiceover Options (Edge Neural, Gemini 3.8 TTS, Azure F0, Google Cloud, Mic/MP3, Offline Preview)
//  - Real Browser-Native MP4 (H.264 + AAC + FastStart) + Optional Docker Server Engine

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
import {
  buildColabBatchTtsScript,
  buildQuestionScripts,
  decodeAudioBufferToPcm,
  prepareVoiceTracksForQuestions,
  speakBrowserPreview,
  synthesizeTextSegment
} from "./tts.js";

const STORAGE_KEY = "quiz_video_studio_public_v2";
const $ = (id) => document.getElementById(id);

const EASY_FIXED_PRESET = {
  answerMode: "lift",
  fontFamily: "Cairo",
  pattern: "none",
  timerStyle: "ring",
  transition: "fade",
  qSize: 46,
  optSize: 34,
  expSize: 30,
  highlightKw: true,
  useCustomColors: false,
  autoTiming: true,
  showProgressLine: true
};

const STATE = {
  uiMode: "pro", // "pro" | "easy"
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
  previewScene: "question", // "question" | "intro" | "outro"
  voiceProvider: "none", // "none" | "edge" | "gemini" | "azure" | "google_cloud" | "record_upload"
  voiceScope: "q_exp" // "q_exp" | "q_opts_exp" | "exp_only" | "q_only"
};

let PRO_SNAPSHOT = null;
let PARSED_QS = [];
let CUR_IDX = 0;
let CUSTOM_MUSIC_PCM = null;
let ASSETS = {
  logoImg: null,
  qrImg: null,
  diagramMap: new Map()
};

// Per-question recorded & uploaded audio maps: Map<qNum, { q?: {pcm, duration}, exp?: {pcm, duration}, full?: {pcm, duration} }>
const RECORDED_VOICE_MAP = new Map();
const UPLOADED_VOICE_MAP = new Map();

let ACTIVE_RECORDER = null;
let ACTIVE_REC_TARGET = null; // { qNum, part: "q" | "exp" }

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
  }, 2900);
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

function getVoiceConfig() {
  return {
    provider: STATE.voiceProvider,
    scope: STATE.voiceScope,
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
  const isEasy = STATE.uiMode === "easy";
  return {
    answerMode: isEasy ? EASY_FIXED_PRESET.answerMode : STATE.answerMode,
    expLayout: STATE.expLayout,
    highlightKw: isEasy ? EASY_FIXED_PRESET.highlightKw : $("chkHlKw").checked,
    theme: STATE.theme,
    useCustomColors: isEasy ? false : $("chkCustomColors").checked,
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
    autoTiming: isEasy ? true : $("chkAutoTiming").checked,
    qReadSec: parseFloat($("slQRead").value),
    optStepSec: 0.40,
    timerSec: parseInt($("slTimer").value, 10),
    ansHoldSec: parseFloat($("slAnsHold").value),
    expHoldSec: parseFloat($("slExpHold").value),
    sizeKey: STATE.sizeKey,
    fontFamily: isEasy ? EASY_FIXED_PRESET.fontFamily : STATE.fontFamily,
    qSize: isEasy ? EASY_FIXED_PRESET.qSize : parseInt($("slQSize").value, 10),
    optSize: isEasy ? EASY_FIXED_PRESET.optSize : parseInt($("slOptSize").value, 10),
    expSize: isEasy ? EASY_FIXED_PRESET.expSize : parseInt($("slExpSize").value, 10),
    lineHeight: isEasy ? 1.48 : 1.52,
    pattern: isEasy ? EASY_FIXED_PRESET.pattern : STATE.pattern,
    timerStyle: isEasy ? EASY_FIXED_PRESET.timerStyle : STATE.timerStyle,
    transition: isEasy ? EASY_FIXED_PRESET.transition : STATE.transition,
    totalDisplay: parseInt($("inTotalDisp").value, 10) || 0,
    topTitle: $("inTopTitle").value.trim() || "مراجعة ليلة الامتحان",
    footRight: $("inFootRight").value.trim(),
    footCenter: $("inFootCenter").value.trim(),
    showProgressLine: isEasy ? true : $("chkProgLine").checked,
    enableIntro: $("chkIntro").checked,
    introTitle: $("inIntroTitle").value.trim() || $("inTopTitle").value.trim() || "مراجعة ليلة الامتحان",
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
  const activeVoiceMap = STATE.voiceProvider === "record_upload" ? buildLocalVoiceMap(sel) : null;
  const tl = buildTimeline(buildConfig(), sel, activeVoiceMap);
  $("estDuration").innerHTML = `⏱️ المدة المتوقعة (${sel.length} سؤال): <b dir="ltr" style="unicode-bidi:isolate">${fmtMMSS(tl.totalSec)}</b>`;
}

function buildLocalVoiceMap(questions) {
  const map = new Map();
  for (const q of questions) {
    const entry = {};
    const rec = RECORDED_VOICE_MAP.get(q.num);
    const up = UPLOADED_VOICE_MAP.get(q.num);
    if (rec?.q || up?.q) entry.q = rec?.q || up?.q;
    if (rec?.exp || up?.exp) entry.exp = rec?.exp || up?.exp;
    if (up?.full && !entry.q && !entry.exp) entry.exp = up.full;
    if (Object.keys(entry).length) map.set(q.num, entry);
  }
  return map;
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
    questionRaw: "الصق أسئلتك أو اختر نموذجاً جاهزاً للمعاينة...",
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
  updateMicStatusUI();
}

// =========================================================================
// EASY MODE <-> PRO MODE SWITCHER (Keeps Main Pro UI 100% Intact!)
// =========================================================================

function syncEasyControlsFromMaster() {
  $("easyQuestions").value = $("inQuestions").value;
  $("easyQFrom").value = $("inQFrom").value;
  $("easyQTo").value = $("inQTo").value;
  $("easyTopTitle").value = $("inTopTitle").value;
  $("easyTeacherName").value = $("inFootRight").value;
  $("easyIntroOutro").checked = $("chkIntro").checked || $("chkOutro").checked;
  $("easyBadgeQ").textContent = $("badgeQ").textContent;

  // Format cards
  $("easyFormatGrid").querySelectorAll(".easy-card-btn").forEach((b) => {
    const isMatch =
      b.dataset.size === STATE.sizeKey ||
      (b.dataset.size === "1280x720" && STATE.sizeKey === "1920x1080") ||
      (b.dataset.size === "720x1280" && STATE.sizeKey === "1080x1920");
    b.classList.toggle("active", isMatch);
  });

  // Theme swatches
  $("easyThemeSwatches").querySelectorAll(".swatch").forEach((s) => {
    s.classList.toggle("active", s.dataset.val === STATE.theme);
  });

  // Exp layout chips
  $("easyExpChips").querySelectorAll(".chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.val === STATE.expLayout);
  });

  // Music chips
  $("easyMusicChips").querySelectorAll(".chip").forEach((c) => {
    c.classList.toggle("active", c.dataset.val === STATE.musicStyle);
  });
}

function setUiMode(mode, { announce = false } = {}) {
  const target = mode === "easy" ? "easy" : "pro";
  if (target === "easy" && STATE.uiMode !== "easy") {
    // Snapshot Pro-specific fine controls before switching to Easy Mode
    PRO_SNAPSHOT = {
      qSize: $("slQSize").value,
      optSize: $("slOptSize").value,
      expSize: $("slExpSize").value,
      answerMode: STATE.answerMode,
      fontFamily: STATE.fontFamily,
      pattern: STATE.pattern,
      timerStyle: STATE.timerStyle,
      transition: STATE.transition,
      chkHlKw: $("chkHlKw").checked,
      chkCustomColors: $("chkCustomColors").checked
    };
  } else if (target === "pro" && STATE.uiMode === "easy" && PRO_SNAPSHOT) {
    // Restore Pro fine controls untouched
    $("slQSize").value = PRO_SNAPSHOT.qSize;
    $("slOptSize").value = PRO_SNAPSHOT.optSize;
    $("slExpSize").value = PRO_SNAPSHOT.expSize;
    STATE.answerMode = PRO_SNAPSHOT.answerMode;
    STATE.fontFamily = PRO_SNAPSHOT.fontFamily;
    STATE.pattern = PRO_SNAPSHOT.pattern;
    STATE.timerStyle = PRO_SNAPSHOT.timerStyle;
    STATE.transition = PRO_SNAPSHOT.transition;
    $("chkHlKw").checked = PRO_SNAPSHOT.chkHlKw;
    $("chkCustomColors").checked = PRO_SNAPSHOT.chkCustomColors;
    SLIDER_MAP.forEach(([slId, valId, fmt]) => { $(valId).textContent = fmt($(slId).value); });
    setChipActive("chipsAnswerMode", STATE.answerMode);
    setChipActive("chipsFont", STATE.fontFamily);
    setChipActive("chipsPattern", STATE.pattern);
    setChipActive("chipsTimerStyle", STATE.timerStyle);
    setChipActive("chipsTrans", STATE.transition);
  }

  STATE.uiMode = target;
  const isEasy = target === "easy";

  $("tabModePro").classList.toggle("active", !isEasy);
  $("tabModePro").setAttribute("aria-selected", String(!isEasy));
  $("tabModeEasy").classList.toggle("active", isEasy);
  $("tabModeEasy").setAttribute("aria-selected", String(isEasy));

  $("easyWorkspace").style.display = isEasy ? "block" : "none";
  $("proWorkspace").style.display = isEasy ? "none" : "block";

  // Mount the shared Voiceover panel into the active workspace slot (zero duplicate IDs!)
  const voicePanel = $("sharedVoicePanel");
  if (isEasy) {
    $("easyVoiceSlot").appendChild(voicePanel);
    syncEasyControlsFromMaster();
    $("modeHint").textContent = "الوضع السهل: خط كبير تلقائي (46/34/30) وإعدادات مرتبة جاهزة في 3 خطوات";
    if (announce) showToast("⚡ تم تفعيل الواجهة السهلة بأكبر حجم خط وإعدادات جاهزة");
  } else {
    $("proVoiceSlot").appendChild(voicePanel);
    $("modeHint").textContent = "الواجهة الرئيسية: تحكم كامل في كل تفصيلة من الخطوط والألوان والتوقيت والصوت";
    if (announce) showToast("🎛️ تم الرجوع إلى الواجهة الرئيسية الكاملة");
  }

  scheduleCanvasRender();
  scheduleAutoSave();
}

$("tabModePro").addEventListener("click", () => setUiMode("pro", { announce: true }));
$("tabModeEasy").addEventListener("click", () => setUiMode("easy", { announce: true }));
$("btnEasyGoPro").addEventListener("click", () => setUiMode("pro", { announce: true }));

// Easy Mode Control Bindings (Two-way sync with Master Pro Controls)
$("easyQuestions").addEventListener("input", () => {
  $("inQuestions").value = $("easyQuestions").value;
  refreshParsed();
});

$("easyQFrom").addEventListener("input", () => {
  $("inQFrom").value = $("easyQFrom").value;
  scheduleCanvasRender();
});

$("easyQTo").addEventListener("input", () => {
  $("inQTo").value = $("easyQTo").value;
  scheduleCanvasRender();
});

$("easyTopTitle").addEventListener("input", () => {
  $("inTopTitle").value = $("easyTopTitle").value;
  $("inIntroTitle").value = $("easyTopTitle").value || "مراجعة ليلة الامتحان";
  scheduleCanvasRender();
  scheduleAutoSave();
});

$("easyTeacherName").addEventListener("input", () => {
  $("inFootRight").value = $("easyTeacherName").value;
  scheduleCanvasRender();
  scheduleAutoSave();
});

$("easyIntroOutro").addEventListener("change", () => {
  const on = $("easyIntroOutro").checked;
  $("chkIntro").checked = on;
  $("chkOutro").checked = on;
  scheduleCanvasRender();
  scheduleAutoSave();
});

$("easyFormatGrid").querySelectorAll(".easy-card-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    STATE.sizeKey = btn.dataset.size;
    setChipActive("chipsSize", STATE.sizeKey);
    $("badgeSize").textContent = STATE.sizeKey;
    syncEasyControlsFromMaster();
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

$("easyThemeSwatches").querySelectorAll(".swatch").forEach((sw) => {
  sw.addEventListener("click", () => {
    STATE.theme = sw.dataset.val;
    setChipActive("themeSwatches", STATE.theme);
    $("chkCustomColors").checked = false;
    syncEasyControlsFromMaster();
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

$("easyExpChips").querySelectorAll(".chip").forEach((c) => {
  c.addEventListener("click", () => {
    STATE.expLayout = c.dataset.val;
    setChipActive("chipsExpLayout", STATE.expLayout);
    syncEasyControlsFromMaster();
    scheduleCanvasRender();
    scheduleAutoSave();
  });
});

$("easyMusicChips").querySelectorAll(".chip").forEach((c) => {
  c.addEventListener("click", () => {
    STATE.musicStyle = c.dataset.val;
    setChipActive("chipsMusic", STATE.musicStyle);
    $("badgeMusic").textContent = MUSIC_LABELS[STATE.musicStyle] || STATE.musicStyle;
    syncEasyControlsFromMaster();
    scheduleAutoSave();
  });
});

// Quick Scientific Symbol Bar in Easy Mode
$("easySymbolBar").querySelectorAll(".sym-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const ta = $("easyQuestions");
    const sym = btn.dataset.sym;
    const start = ta.selectionStart ?? ta.value.length;
    const end = ta.selectionEnd ?? ta.value.length;
    ta.value = ta.value.slice(0, start) + sym + ta.value.slice(end);
    ta.focus();
    ta.setSelectionRange(start + sym.length, start + sym.length);
    $("inQuestions").value = ta.value;
    refreshParsed();
  });
});

// Easy Mode Sample & File Buttons
$("easyLoadM2").addEventListener("click", () => { $("btnLoadM2").click(); syncEasyControlsFromMaster(); });
$("easyLoadElec").addEventListener("click", () => { $("btnLoadElec").click(); syncEasyControlsFromMaster(); });
$("easyLoadGeneral").addEventListener("click", () => { $("btnLoadGeneral").click(); syncEasyControlsFromMaster(); });

$("easyTxtFile").addEventListener("change", (e) => {
  const f = e.target.files[0];
  if (!f) return;
  const r = new FileReader();
  r.onload = () => {
    $("inQuestions").value = r.result;
    $("easyQuestions").value = r.result;
    refreshParsed();
    $("inQFrom").value = 1;
    $("inQTo").value = PARSED_QS.length || 10;
    syncEasyControlsFromMaster();
    showToast(`✅ تم تحميل ${PARSED_QS.length} سؤال`);
  };
  r.readAsText(f, "utf-8");
});

$("easyDiagFiles").addEventListener("change", (e) => handleDiagramFiles(e.target.files));
$("easyLogoFile").addEventListener("change", async (e) => {
  try {
    ASSETS.logoImg = await loadImageFile(e.target.files[0]);
    updateBrandInfo();
    scheduleCanvasRender();
    showToast("✅ تم تحميل اللوجو");
  } catch (_) {
    showToast("❌ تعذر تحميل اللوجو");
  }
});

// =========================================================================
// ALL FREE VOICEOVER CONTROLS (Shared Between Easy Mode & Pro Mode)
// =========================================================================

const VOICE_LABELS = {
  none: "صامت",
  edge: "Edge Neural",
  gemini: "Gemini 3.8",
  azure: "Azure F0",
  google_cloud: "Google Cloud",
  record_upload: "صوتك / MP3"
};

function setVoiceProvider(provider) {
  STATE.voiceProvider = provider || "none";
  $("voiceProviderGrid").querySelectorAll(".voice-option").forEach((b) => {
    b.classList.toggle("active", b.dataset.voice === STATE.voiceProvider);
  });

  const label = VOICE_LABELS[STATE.voiceProvider] || "صامت";
  $("badgeVoice").textContent = label;
  $("easyBadgeVoice").textContent = label;

  const isNone = STATE.voiceProvider === "none";
  $("voiceCommonControls").style.display = isNone ? "none" : "block";
  $("panelVoiceEdge").style.display = STATE.voiceProvider === "edge" ? "block" : "none";
  $("panelVoiceGemini").style.display = STATE.voiceProvider === "gemini" ? "block" : "none";
  $("panelVoiceAzure").style.display = STATE.voiceProvider === "azure" ? "block" : "none";
  $("panelVoiceGcloud").style.display = STATE.voiceProvider === "google_cloud" ? "block" : "none";
  $("panelVoiceRecord").style.display = STATE.voiceProvider === "record_upload" ? "block" : "none";

  updateEstimatedDuration();
  scheduleAutoSave();
}

$("voiceProviderGrid").querySelectorAll(".voice-option").forEach((btn) => {
  btn.addEventListener("click", () => setVoiceProvider(btn.dataset.voice));
});

// Mic Recorder per Question (100% offline/free!)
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
  $("btnDelRecQ").style.display = rec?.q ? "inline-flex" : "none";

  $("micExpStatus").textContent = expClip ? `✅ جاهز (${expClip.duration.toFixed(1)} ث)` : "لم يتم التسجيل";
  $("btnDelRecExp").style.display = rec?.exp ? "inline-flex" : "none";
}

async function toggleMicRecording(part) {
  const q = PARSED_QS[CUR_IDX];
  if (!q) {
    showToast("⚠️ أضف سؤالاً أولاً للتسجيل");
    return;
  }

  const btn = part === "q" ? $("btnRecQ") : $("btnRecExp");

  // Stop active recording if clicking same button
  if (ACTIVE_RECORDER && ACTIVE_REC_TARGET?.part === part) {
    ACTIVE_RECORDER.stop();
    return;
  }
  if (ACTIVE_RECORDER) {
    ACTIVE_RECORDER.stop();
  }

  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    showToast("❌ المتصفح لا يدعم التسجيل بالميكروفون");
    return;
  }

  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const chunks = [];
    const mr = new MediaRecorder(stream);
    ACTIVE_RECORDER = mr;
    ACTIVE_REC_TARGET = { qNum: q.num, part };

    btn.textContent = "⏹️ إيقاف وحفظ";
    btn.classList.remove("btn-blue");
    btn.classList.add("btn-danger");

    mr.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
    mr.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      btn.textContent = part === "q" ? "⏺️ سجل السؤال" : "⏺️ سجل التعليل";
      btn.classList.remove("btn-danger");
      btn.classList.add("btn-blue");
      ACTIVE_RECORDER = null;
      const target = ACTIVE_REC_TARGET;
      ACTIVE_REC_TARGET = null;

      if (!chunks.length || !target) return;
      try {
        const blob = new Blob(chunks, { type: mr.mimeType || "audio/webm" });
        const decoded = await decodeAudioBufferToPcm(await blob.arrayBuffer());
        const existing = RECORDED_VOICE_MAP.get(target.qNum) || {};
        existing[target.part] = decoded;
        RECORDED_VOICE_MAP.set(target.qNum, existing);
        updateMicStatusUI();
        updateEstimatedDuration();
        showToast(`✅ تم حفظ التسجيل (${decoded.duration.toFixed(1)} ثانية)`);
      } catch (err) {
        showToast("❌ تعذر معالجة التسجيل الصوتي");
      }
    };

    mr.start();
    showToast("🎙️ جاري التسجيل... اضغط إيقاف عند الانتهاء");
  } catch (err) {
    showToast("❌ يرجى السماح بالوصول للميكروفون");
  }
}

$("btnRecQ").addEventListener("click", () => toggleMicRecording("q"));
$("btnRecExp").addEventListener("click", () => toggleMicRecording("exp"));

$("btnDelRecQ").addEventListener("click", () => {
  const qNum = PARSED_QS[CUR_IDX]?.num;
  if (qNum && RECORDED_VOICE_MAP.has(qNum)) {
    delete RECORDED_VOICE_MAP.get(qNum).q;
    updateMicStatusUI();
    updateEstimatedDuration();
    showToast("🗑️ تم حذف تسجيل السؤال");
  }
});

$("btnDelRecExp").addEventListener("click", () => {
  const qNum = PARSED_QS[CUR_IDX]?.num;
  if (qNum && RECORDED_VOICE_MAP.has(qNum)) {
    delete RECORDED_VOICE_MAP.get(qNum).exp;
    updateMicStatusUI();
    updateEstimatedDuration();
    showToast("🗑️ تم حذف تسجيل التعليل");
  }
});

// Upload Numbered Audio Files (e.g. 1_q.mp3, 1_exp.mp3, 1.mp3)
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
      else if (/_exp\b|exp|شرح|تعليل/.test(cleanName)) entry.exp = decoded;
      else entry.full = decoded;
      UPLOADED_VOICE_MAP.set(qNum, entry);
      loaded++;
    } catch (_) {}
  }

  $("voiceFilesInfo").textContent = loaded ? `✅ تم تجهيز ${loaded} ملف صوتي للأسئلة` : "⚠️ لم يتم التعرف على أرقام الأسئلة في أسماء الملفات";
  $("btnClearVoiceFiles").style.display = loaded ? "inline" : "none";
  updateMicStatusUI();
  updateEstimatedDuration();
});

$("btnClearVoiceFiles").addEventListener("click", () => {
  UPLOADED_VOICE_MAP.clear();
  $("inVoiceFiles").value = "";
  $("voiceFilesInfo").textContent = "";
  $("btnClearVoiceFiles").style.display = "none";
  updateMicStatusUI();
  updateEstimatedDuration();
});

// Download Free Colab Batch Edge-TTS Script for user's current questions
function downloadColabTtsScript() {
  const sel = getSelectedQuestions();
  if (!sel.length) {
    showToast("⚠️ أضف أسئلة أولاً قبل تحميل السكربت");
    return;
  }
  const script = buildColabBatchTtsScript(sel, $("selEdgeVoice").value, STATE.voiceScope);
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

// Test Selected Voice Engine on Current Question
$("btnTestVoice").addEventListener("click", async () => {
  const q = PARSED_QS[CUR_IDX];
  if (!q) {
    showToast("⚠️ أضف سؤالاً أولاً");
    return;
  }
  const vCfg = getVoiceConfig();
  if (vCfg.provider === "none") {
    showToast("اختر مصدر صوت أولاً");
    return;
  }
  if (vCfg.provider === "record_upload") {
    const localMap = buildLocalVoiceMap([q]);
    const clip = localMap.get(q.num)?.q || localMap.get(q.num)?.exp;
    if (!clip) {
      showToast("⚠️ سجّل صوتك أو ارفع ملف MP3 لهذا السؤال أولاً");
      return;
    }
    playPcmBuffer(clip.pcm);
    showToast("🔊 جاري تشغيل الصوت المسجّل...");
    return;
  }

  const btn = $("btnTestVoice");
  btn.disabled = true;
  const origTxt = btn.textContent;
  btn.textContent = "⏳ جاري توليد عينة الصوت...";
  try {
    const scripts = buildQuestionScripts(q, vCfg.scope);
    const sampleText = scripts.qScript || scripts.expScript;
    const res = await synthesizeTextSegment(sampleText, vCfg);
    if (res?.pcm) {
      playPcmBuffer(res.pcm);
      showToast(`🔊 صوت طبيعي جاهز (${res.duration.toFixed(1)} ثانية)`);
    }
  } catch (err) {
    alert(`❌ تعذر تجربة الصوت:\n${err?.message || err}`);
  } finally {
    btn.disabled = false;
    btn.textContent = origTxt;
  }
});

// Instant Offline Browser Web Speech Preview
$("btnTestBrowserVoice").addEventListener("click", () => {
  const q = PARSED_QS[CUR_IDX];
  if (!q) return;
  const scripts = buildQuestionScripts(q, STATE.voiceScope);
  const ok = speakBrowserPreview(`${scripts.qScript} ${scripts.expScript}`);
  showToast(ok ? "🌐 جاري القراءة الفورية بصوت المتصفح (للمعاينة فقط)" : "❌ المتصفح لا يدعم Web Speech");
});

// =========================================================================
// INTERACTIVE ANIMATED PREVIEW PLAYER (Current Question + Audio/Voice)
// =========================================================================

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

  setPreviewScene("question");
  const cfg = buildConfig();
  const q = PARSED_QS[CUR_IDX];
  const singleCfg = { ...cfg, enableIntro: false, enableOutro: false, transition: "none" };
  const localVoice = STATE.voiceProvider === "record_upload" ? buildLocalVoiceMap([q]) : null;
  const timeline = buildTimeline(singleCfg, [q], localVoice);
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

// =========================================================================
// PRO MODE ACCORDIONS, CHIPS, SLIDERS, SAMPLES & UPLOADS
// =========================================================================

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

$("btnPin").addEventListener("click", () => {
  const pinned = $("stageShell").classList.toggle("pinned");
  $("btnPin").classList.toggle("active", pinned);
  $("btnPin").textContent = pinned ? "📌 الشاشة مثبتة" : "📌 تثبيت الشاشة";
});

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
bindChips("chipsVoiceScope", "voiceScope");
bindChips("chipsEngineMode", "engineMode", (v) => {
  $("serverUrlWrap").style.display = v === "server" ? "block" : "none";
  updateEngineBadge();
});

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

const SLIDER_MAP = [
  ["slMusicVol", "valMusicVol", (v) => Math.round(v * 100) + "%"],
  ["slSfxVol", "valSfxVol", (v) => Math.round(v * 100) + "%"],
  ["slVoiceVol", "valVoiceVol", (v) => Math.round(v * 100) + "%"],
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
  if (!el) return;
  el.addEventListener("input", () => {
    $(valId).textContent = fmt(el.value);
    scheduleCanvasRender();
  });
  el.addEventListener("change", scheduleAutoSave);
});

[
  "inQFrom", "inQTo", "inTotalDisp", "chkHlKw", "chkCustomColors",
  "colBg", "colAccent", "colText", "colCorrect", "colOpt",
  "chkAutoTiming", "chkAutoDuck", "inTopTitle", "inFootRight", "inFootCenter",
  "chkProgLine", "chkIntro", "inIntroTitle", "inIntroSub",
  "chkOutro", "inOutroTitle", "inOutroSub", "inWmText", "inServerUrl",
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

function refreshParsed() {
  PARSED_QS = parseQuestionsText($("inQuestions").value);
  const txt = PARSED_QS.length === 1 ? "سؤال واحد" : `${PARSED_QS.length} سؤال`;
  $("badgeQ").textContent = txt;
  $("easyBadgeQ").textContent = txt;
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
  if (STATE.uiMode === "easy") syncEasyControlsFromMaster();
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
  if (STATE.uiMode === "easy") syncEasyControlsFromMaster();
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
  if (STATE.uiMode === "easy") syncEasyControlsFromMaster();
  showToast("🌍 تم تحميل مثال عام (فيزياء وأحياء)");
});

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

async function handleDiagramFiles(fileList) {
  ASSETS.diagramMap.clear();
  const files = Array.from(fileList || []);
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
}

$("inDiagFiles").addEventListener("change", (e) => handleDiagramFiles(e.target.files));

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
  const l = $("inLogoFile").files[0]?.name || $("easyLogoFile").files[0]?.name;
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
  $("easyLogoFile").value = "";
  $("inQrFile").value = "";
  updateBrandInfo();
  scheduleCanvasRender();
});

// =========================================================================
// EXPORT HANDLER (Browser WebCodecs MP4 + Voiceover OR Docker Server Engine)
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
  if ($("inLogoFile").files[0] || $("easyLogoFile").files[0]) {
    fd.append("logo_file", $("inLogoFile").files[0] || $("easyLogoFile").files[0]);
  }
  if ($("inQrFile").files[0]) fd.append("qr_file", $("inQrFile").files[0]);
  const diagFiles = $("inDiagFiles").files.length ? $("inDiagFiles").files : $("easyDiagFiles").files;
  for (const f of diagFiles) fd.append("diag_images", f);
  return fd;
}

$("btnCancelExport").addEventListener("click", () => {
  if (EXPORT_ABORT) EXPORT_ABORT.abort();
});

$("btnExport").addEventListener("click", async () => {
  if (IS_PLAYING_PREVIEW) stopAnimatedPreview();

  const selected = getSelectedQuestions();
  if (!selected.length) {
    showToast("⚠️ من فضلك أضف الأسئلة أولاً");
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

      const voiceBadge = voiceTracksMap && voiceTracksMap.size > 0
        ? ` | 🎙️ مع تعليق صوتي (${VOICE_LABELS[voiceCfg.provider] || "صوت"})`
        : "";

      $("progressBox").style.display = "none";
      $("resultBox").style.display = "block";
      $("resVideo").src = LAST_VIDEO_URL;
      $("resDownload").href = LAST_VIDEO_URL;
      $("resDownload").download = res.filename;
      $("resMeta").innerHTML =
        `✅ فيديو حقيقي جاهز لواتساب ويوتيوب بدون أي سيرفر!<br>` +
        `⏱️ المدة: <b dir="ltr" style="unicode-bidi:isolate">${fmtMMSS(res.durationSec)}</b> (${res.durationSec.toFixed(1)} ثانية) | ` +
        `📐 الدقة: <b dir="ltr" style="unicode-bidi:isolate">${res.width}×${res.height}</b> | ` +
        `💾 الحجم: <b dir="ltr" style="unicode-bidi:isolate">${res.sizeMb} MB</b> | 🎞️ <span dir="ltr" style="unicode-bidi:isolate">${res.codecsLabel}</span>${voiceBadge}`;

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

// =========================================================================
// PERSISTENCE (LocalStorage + Preset Export/Import)
// =========================================================================

function collectSettings() {
  return {
    state: { ...STATE },
    proSnapshot: PRO_SNAPSHOT,
    chkHlKw: $("chkHlKw").checked,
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

function setChipActive(containerId, val) {
  const box = $(containerId);
  if (!box || !val) return;
  box.querySelectorAll(".chip, .swatch").forEach((el) => {
    el.classList.toggle("active", el.dataset.val === val);
  });
}

function applySettings(s) {
  if (!s || typeof s !== "object") return;
  if (s.proSnapshot) PRO_SNAPSHOT = s.proSnapshot;
  if (s.state) {
    const savedUiMode = s.state.uiMode || "pro";
    Object.assign(STATE, s.state);
    STATE.uiMode = "pro"; // Apply controls first, then switch UI mode cleanly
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
    setChipActive("chipsVoiceScope", STATE.voiceScope);
    setChipActive("chipsEngineMode", STATE.engineMode);
    $("serverUrlWrap").style.display = STATE.engineMode === "server" ? "block" : "none";
    setVoiceProvider(STATE.voiceProvider || "none");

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
    setVal("slVoiceVol", s.slVoiceVol);
    setChk("chkAutoDuck", s.chkAutoDuck);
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

    if (savedUiMode === "easy") {
      setUiMode("easy", { announce: false });
    }
  }

  updateEngineBadge();
  scheduleCanvasRender();
}

function saveSettingsNow(showNotice) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(collectSettings()));
    if (showNotice) showToast("✅ تم حفظ إعداداتك على جهازك بنجاح");
  } catch (_) {
    if (showNotice) showToast("⚠️ تعذر الحفظ في المتصفح");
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
  const data = collectSettings();
  // Strip private API keys before exporting shareable preset JSON
  delete data.inGeminiKey;
  delete data.inAzureKey;
  delete data.inGcloudKey;
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = "studio_settings_preset.json";
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  showToast("📤 تم تنزيل ملف الإعدادات JSON (بدون المفاتيح السرية)");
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

// =========================================================================
// BOOT & AUTO-DETECTION
// =========================================================================

let BROWSER_CAPS = null;

function updateEngineBadge() {
  const badge = $("engineBadge");
  if (STATE.engineMode === "server") {
    badge.textContent = "🖥️ محرك السيرفر (FFmpeg + Edge TTS)";
  } else if (BROWSER_CAPS?.canWebCodecsMp4) {
    badge.textContent = `⚡ MP4 حقيقي (H.264 + ${(BROWSER_CAPS.audioMuxCodec || "AAC").toUpperCase()})`;
  } else {
    badge.textContent = "🌐 محرك المتصفح";
  }
}

async function boot() {
  $("inQuestions").value = SAMPLES.model2;
  $("easyQuestions").value = SAMPLES.model2;

  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) applySettings(JSON.parse(saved));
  } catch (_) {}

  refreshParsed();
  syncToggleAllBtn();
  syncEasyControlsFromMaster();

  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(() => scheduleCanvasRender());
  }

  BROWSER_CAPS = await detectBrowserCapabilities(1280, 720);
  updateEngineBadge();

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
    } catch (_) {}
  }
}

boot();
