// All Free Natural Arabic Voiceover & TTS Engines
// Supports:
//  1) Microsoft Edge Neural TTS (via free Docker / HF Spaces server /api/tts)
//  2) Gemini 3.8 Flash-Lite / Flash TTS (direct browser REST via user's free AI Studio key)
//  3) Microsoft Azure Speech F0 (free 500K chars/month, direct browser CORS)
//  4) Google Cloud TTS (free 1M chars/month WaveNet/Neural2, direct browser CORS)
//  5) Built-in Microphone Recorder + Numbered Audio File Upload (100% offline/free)
//  6) Browser Web Speech API (instant offline speech preview)
//  + Free Colab Batch Generator (.py) for 500+ questions (Edge-TTS & XTTS-v2 voice cloning)

import { decodeAudioDataSafe } from "./audio.js";

export const EDGE_VOICES = [
  { id: "ar-EG-ShakirNeural", label: "شاكر (مصري — رجل)" },
  { id: "ar-EG-SalmaNeural", label: "سلمى (مصري — سيدة)" },
  { id: "ar-SA-HamedNeural", label: "حامد (فصحى — رجل)" },
  { id: "ar-SA-ZariyahNeural", label: "زارية (فصحى — سيدة)" },
  { id: "ar-AE-HamdanNeural", label: "حمدان (خليجي — رجل)" },
  { id: "ar-SY-LaithNeural", label: "ليث (شامي — رجل)" }
];

export const GEMINI_VOICES = [
  { id: "Kore", label: "Kore (واضح ومتزن)" },
  { id: "Orus", label: "Orus (رجالي رصين)" },
  { id: "Puck", label: "Puck (حيوي للريلز)" },
  { id: "Charon", label: "Charon (عميق وهادئ)" },
  { id: "Fenrir", label: "Fenrir (حماسي)" },
  { id: "Aoede", label: "Aoede (نسائي دافئ)" },
  { id: "Zephyr", label: "Zephyr (ناعم ومريح)" }
];

export const GOOGLE_CLOUD_VOICES = [
  { id: "ar-XA-Wavenet-B", label: "Wavenet-B (رجل فصحى)" },
  { id: "ar-XA-Wavenet-C", label: "Wavenet-C (رجل عميق)" },
  { id: "ar-XA-Wavenet-A", label: "Wavenet-A (سيدة فصحى)" },
  { id: "ar-XA-Wavenet-D", label: "Wavenet-D (سيدة هادئة)" }
];

const CHEM_SPOKEN_MAP = [
  [/KMnO[₄4]/g, "برمنجنات البوتاسيوم"],
  [/CH[₃3]COOH/g, "حمض الأسيتيك"],
  [/CH[₃3]COO[⁻\-]/g, "أيون الأسيتات"],
  [/Fe\(OH\)[₃3]/g, "هيدروكسيد الحديد الثلاثي"],
  [/Al\(OH\)[₃3]/g, "هيدروكسيد الألومنيوم"],
  [/NH[₄4]OH/g, "هيدروكسيد الأمونيوم"],
  [/Fe[₂2]O[₃3]/g, "أكسيد الحديد الثلاثي"],
  [/Fe[₃3]O[₄4]/g, "أكسيد الحديد المغناطيسي"],
  [/FeCl[₃3]/g, "كلوريد الحديد الثلاثي"],
  [/MnO[₂2]/g, "ثاني أكسيد المنجنيز"],
  [/MnCl[₂2]/g, "كلوريد المنجنيز"],
  [/AgNO[₃3]/g, "نترات الفضة"],
  [/AgCl/g, "كلوريد الفضة"],
  [/NaOH/g, "هيدروكسيد الصوديوم"],
  [/NaNO[₃3]/g, "نترات الصوديوم"],
  [/NaCl/g, "كلوريد الصوديوم"],
  [/H[₃3]O[⁺\+]/g, "أيون الهيدرونيوم"],
  [/AlO[₂2][⁻\-]/g, "أيون الألومينات"],
  [/CO[₂2]/g, "ثاني أكسيد الكربون"],
  [/H[₂2]O/g, "الماء"],
  [/HCl/g, "حمض الهيدروكلوريك"],
  [/CH[₄4]/g, "غاز الميثان"],
  [/NH[₃3]/g, "غاز الأمونيا"],
  [/PbS/g, "كبريتيد الرصاص"],
  [/Cl[₂2]/g, "غاز الكلور"],
  [/H[₂2]/g, "غاز الهيدروجين"],
  [/N[₂2]/g, "غاز النيتروجين"],
  [/O[₂2]/g, "غاز الأكسجين"],
  [/Mn[⁴4][⁺\+]/g, "أيون المنجنيز الرباعي"],
  [/Mn[²2][⁺\+]/g, "أيون المنجنيز الثنائي"],
  [/Fe[³3][⁺\+]/g, "أيون الحديد الثلاثي"],
  [/Fe[²2][⁺\+]/g, "أيون الحديد الثنائي"],
  [/Ti[⁴4][⁺\+]/g, "أيون التيتانيوم الرباعي"],
  [/Al[³3][⁺\+]/g, "أيون الألومنيوم"],
  [/Na[⁺\+]/g, "أيون الصوديوم"],
  [/2Cl[⁻\-]/g, "أيونات الكلوريد"],
  [/Cl[⁻\-]/g, "أيون الكلوريد"],
  [/\bCO\b/g, "أول أكسيد الكربون"],
  [/\bATP\b/g, "جزيئات الطاقة إيه تي بي"]
];

const SUB_TO_NORMAL = {
  "₀": "0", "₁": "1", "₂": "2", "₃": "3", "₄": "4",
  "₅": "5", "₆": "6", "₇": "7", "₈": "8", "₉": "9",
  "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4",
  "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9",
  "⁺": " موجب ", "⁻": " سالب "
};

/**
 * Normalizes Arabic scientific text (chemistry/physics/math formulas)
 * into clean, natural spoken Arabic before sending to any TTS engine.
 */
export function normalizeSpeechText(rawText) {
  let t = String(rawText || "").trim();
  if (!t) return "";

  // Remove state markers like (s), (aq), (l), (g)
  t = t.replace(/\(\s*(?:aq|s|l|g)\s*\)/gi, "");

  // Replace known chemical compounds & ions
  for (const [pat, spoken] of CHEM_SPOKEN_MAP) {
    t = t.replace(pat, ` ${spoken} `);
  }

  // Arrows & math operators
  t = t.replace(/⇌/g, " في اتزان مع ");
  t = t.replace(/[→←]/g, " يعطي ");
  t = t.replace(/\s*>\s*/g, " أكبر من ");
  t = t.replace(/\s*<\s*/g, " أصغر من ");
  t = t.replace(/\s*=\s*/g, " يساوي ");
  t = t.replace(/\s*\+\s*/g, " زائد ");
  t = t.replace(/\.{3,}/g, " ... ");
  t = t.replace(/_{2,}/g, " ");

  // Convert remaining subscripts/superscripts
  t = t.replace(/[₀-₉⁰-⁹⁺⁻]/g, (ch) => SUB_TO_NORMAL[ch] || ch);

  // Clean whitespace & punctuation
  t = t.replace(/\s+/g, " ").trim();
  return t;
}

/**
 * Builds natural spoken scripts for a question according to voiceScope:
 * "q_exp" | "q_opts_exp" | "exp_only" | "q_only"
 */
export function buildQuestionScripts(q, scope = "q_exp") {
  const qClean = normalizeSpeechText(q.questionRaw);
  const corrOpt = q.options[q.correctIndex];
  const corrText = corrOpt ? normalizeSpeechText(corrOpt.raw) : "";
  const expClean = normalizeSpeechText(q.expRaw);

  let qScript = "";
  let optsScript = "";
  let expScript = "";

  if (scope === "q_exp" || scope === "q_opts_exp" || scope === "q_only") {
    qScript = `السؤال رقم ${q.num}. ${qClean}`;
  }

  if (scope === "q_opts_exp") {
    const parts = q.options.map((o) => `${o.letter}، ${normalizeSpeechText(o.raw)}`);
    optsScript = parts.join(". ");
  }

  if (scope === "q_exp" || scope === "q_opts_exp" || scope === "exp_only") {
    const pieces = [];
    if (corrOpt) {
      pieces.push(`الإجابة الصحيحة هي ${corrOpt.letter}، ${corrText}.`);
    }
    if (expClean) {
      pieces.push(expClean);
    }
    expScript = pieces.join(" ");
  }

  return { qScript, optsScript, expScript };
}

/**
 * Decodes any audio ArrayBuffer (MP3, WAV, OGG, WebM, M4A) into a mono Float32Array at 44100 Hz.
 */
export async function decodeAudioBufferToPcm(arrayBuffer) {
  return decodeAudioDataSafe(arrayBuffer);
}

function base64ToArrayBuffer(b64) {
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return bytes.buffer;
}

function wrapRawPcm16AsWav(pcmBuffer, sampleRate = 24000, numChannels = 1) {
  const dataBytes = new Uint8Array(pcmBuffer);
  const blockAlign = numChannels * 2;
  const out = new ArrayBuffer(44 + dataBytes.byteLength);
  const view = new DataView(out);
  const writeStr = (off, s) => {
    for (let i = 0; i < s.length; i++) view.setUint8(off + i, s.charCodeAt(i));
  };
  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataBytes.byteLength, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, dataBytes.byteLength, true);
  new Uint8Array(out, 44).set(dataBytes);
  return out;
}

function looksLikeContainerAudio(buf) {
  if (!buf || buf.byteLength < 4) return false;
  const b = new Uint8Array(buf, 0, 4);
  // RIFF (WAV), ID3 (MP3), OggS, fLaC, or MP3 frame sync (0xFF 0xE0+)
  if (b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46) return true;
  if (b[0] === 0x49 && b[1] === 0x44 && b[2] === 0x33) return true;
  if (b[0] === 0x4f && b[1] === 0x67 && b[2] === 0x67 && b[3] === 0x53) return true;
  if (b[0] === 0x66 && b[1] === 0x4c && b[2] === 0x61 && b[3] === 0x43) return true;
  if (b[0] === 0xff && (b[1] & 0xe0) === 0xe0) return true;
  return false;
}

// Session-level TTS cache to avoid regenerating identical text
const TTS_CACHE = new Map();

/**
 * Synthesizes one Arabic text segment using the selected free TTS provider.
 * Returns { pcm: Float32Array, duration: number }
 */
export async function synthesizeTextSegment(text, voiceCfg, signal) {
  const cleanText = (text || "").trim();
  if (!cleanText) return null;

  const provider = voiceCfg.provider || "none";
  const cacheKey = JSON.stringify([
    provider,
    voiceCfg.edgeVoice,
    voiceCfg.edgeRate,
    voiceCfg.geminiVoice,
    voiceCfg.geminiModel,
    voiceCfg.geminiStyle,
    voiceCfg.azureVoice,
    voiceCfg.azureRegion,
    voiceCfg.gcloudVoice,
    cleanText
  ]);
  if (TTS_CACHE.has(cacheKey)) {
    return TTS_CACHE.get(cacheKey);
  }

  let audioBuf;

  if (provider === "edge") {
    const base = (voiceCfg.serverUrl || "").trim().replace(/\/+$/, "");
    const endpoint = base ? `${base}/api/tts` : "/api/tts";
    const resp = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        text: cleanText,
        voice: voiceCfg.edgeVoice || "ar-EG-ShakirNeural",
        rate: voiceCfg.edgeRate || "+0%"
      }),
      signal
    });
    if (!resp.ok) {
      let detail = `تعذر الاتصال بخدمة Edge TTS (${resp.status}).`;
      try {
        const j = await resp.json();
        if (j?.detail) detail = j.detail;
      } catch (_) {}
      throw new Error(
        `${detail}\nتلميح: يعمل Edge TTS تلقائياً عبر سيرفر Docker / Hugging Face Spaces أو عبر سكربت Colab المجاني. للتشغيل المباشر من المتصفح الآن، اختر «Gemini 3.8 TTS» أو «صوتك / MP3».`
      );
    }
    audioBuf = await resp.arrayBuffer();
  } else if (provider === "gemini") {
    const apiKey = (voiceCfg.geminiKey || "").trim();
    if (!apiKey) {
      throw new Error("من فضلك أدخل مفتاح Gemini API المجاني (من Google AI Studio) في إعدادات الصوت.");
    }
    const model = voiceCfg.geminiModel || "gemini-3.8-flash-lite-tts";
    const voice = voiceCfg.geminiVoice || "Kore";
    const styleMap = {
      egyptian: "Natural Egyptian Arabic teacher, warm, clear, friendly, well-paced educational explanation",
      msa: "Clear Modern Standard Arabic educator, calm, articulate, studio quality",
      energetic: "Engaging Arabic short-video educator, clear and energetic pace for Reels"
    };
    const style = styleMap[voiceCfg.geminiStyle] || styleMap.egyptian;

    const resp = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-goog-api-key": apiKey
      },
      body: JSON.stringify({
        model,
        input: [
          {
            type: "user_input",
            content: [
              {
                type: "text",
                text: cleanText,
                annotations: [{ type: "speech_metadata", style }]
              }
            ]
          }
        ],
        response_format: { type: "audio" },
        generation_config: {
          speech_config: [{ voice }]
        }
      }),
      signal
    });

    const data = await resp.json();
    if (!resp.ok) {
      const msg = data?.error?.message || `خطأ من Gemini TTS (${resp.status})`;
      throw new Error(msg);
    }

    let b64 = null;
    let mime = "";
    for (const step of data.steps || []) {
      if (step.type === "model_output") {
        for (const item of step.content || []) {
          if (item.type === "audio" && item.data) {
            b64 = item.data;
            mime = item.mime_type || item.mimeType || "";
          }
        }
      }
    }
    if (!b64 && Array.isArray(data.outputs)) {
      for (const item of data.outputs) {
        if (item.type === "audio" && item.data) {
          b64 = item.data;
          mime = item.mime_type || item.mimeType || "";
        }
      }
    }
    if (!b64) {
      throw new Error("لم يرجع Gemini بيانات صوتية. تأكد من صلاحية المفتاح والنموذج.");
    }
    audioBuf = base64ToArrayBuffer(b64);
    if (!looksLikeContainerAudio(audioBuf) && /l16|pcm/i.test(mime || "audio/l16")) {
      const rateMatch = String(mime).match(/rate=(\d+)/i);
      const rate = rateMatch ? parseInt(rateMatch[1], 10) : 24000;
      audioBuf = wrapRawPcm16AsWav(audioBuf, rate, 1);
    }
  } else if (provider === "azure") {
    const key = (voiceCfg.azureKey || "").trim();
    const region = (voiceCfg.azureRegion || "eastus").trim();
    const voice = voiceCfg.azureVoice || "ar-EG-ShakirNeural";
    const rate = voiceCfg.edgeRate || "+0%";
    if (!key) {
      throw new Error("من فضلك أدخل مفتاح Azure Speech المجاني (F0) والمنطقة.");
    }
    const escXml = (s) =>
      s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    const ssml = `<speak version='1.0' xml:lang='ar-EG'><voice name='${voice}'><prosody rate='${rate}'>${escXml(cleanText)}</prosody></voice></speak>`;

    const resp = await fetch(
      `https://${encodeURIComponent(region)}.tts.speech.microsoft.com/cognitiveservices/v1`,
      {
        method: "POST",
        headers: {
          "Ocp-Apim-Subscription-Key": key,
          "Content-Type": "application/ssml+xml",
          "X-Microsoft-OutputFormat": "audio-24khz-96kbitrate-mono-mp3"
        },
        body: ssml,
        signal
      }
    );
    if (!resp.ok) {
      throw new Error(`فشل Azure Speech (${resp.status}). تأكد من المفتاح والمنطقة (${region}).`);
    }
    audioBuf = await resp.arrayBuffer();
  } else if (provider === "google_cloud") {
    const key = (voiceCfg.gcloudKey || "").trim();
    const voice = voiceCfg.gcloudVoice || "ar-XA-Wavenet-B";
    if (!key) {
      throw new Error("من فضلك أدخل مفتاح Google Cloud TTS المجاني.");
    }
    const resp = await fetch(
      `https://texttospeech.googleapis.com/v1/text:synthesize?key=${encodeURIComponent(key)}`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          input: { text: cleanText },
          voice: { languageCode: "ar-XA", name: voice },
          audioConfig: { audioEncoding: "MP3", speakingRate: 1.0 }
        }),
        signal
      }
    );
    const data = await resp.json();
    if (!resp.ok || !data.audioContent) {
      throw new Error(data?.error?.message || `فشل Google Cloud TTS (${resp.status})`);
    }
    audioBuf = base64ToArrayBuffer(data.audioContent);
  } else {
    return null;
  }

  const decoded = await decodeAudioBufferToPcm(audioBuf);
  TTS_CACHE.set(cacheKey, decoded);
  return decoded;
}

/**
 * Generates or collects voice tracks for all selected questions.
 * Returns Map<qNum, { q?: {pcm, duration}, opts?: {pcm, duration}, exp?: {pcm, duration} }>
 */
export async function prepareVoiceTracksForQuestions({
  questions,
  voiceCfg,
  recordedVoiceMap,
  uploadedVoiceMap,
  onProgress,
  signal
}) {
  const result = new Map();
  const provider = voiceCfg.provider || "none";
  if (provider === "none" || provider === "browser_preview") {
    return result;
  }

  if (provider === "record_upload") {
    for (const q of questions) {
      const entry = {};
      const rec = recordedVoiceMap?.get(q.num);
      const up = uploadedVoiceMap?.get(q.num);
      if (rec?.q || up?.q) entry.q = rec?.q || up?.q;
      if (rec?.exp || up?.exp) entry.exp = rec?.exp || up?.exp;
      if (up?.full && !entry.q && !entry.exp) entry.exp = up.full;
      if (Object.keys(entry).length) result.set(q.num, entry);
    }
    return result;
  }

  const scope = voiceCfg.scope || "q_exp";
  const total = questions.length;

  for (let i = 0; i < total; i++) {
    if (signal?.aborted) throw new DOMException("تم إلغاء التصدير", "AbortError");
    const q = questions[i];
    const pct = Math.round(2 + (i / Math.max(1, total)) * 24);
    onProgress?.(pct, `🎙️ جاري توليد الصوت الطبيعي لسؤال ${q.num} (${i + 1} من ${total})...`);

    const { qScript, optsScript, expScript } = buildQuestionScripts(q, scope);
    const entry = {};

    if (qScript) {
      entry.q = await synthesizeTextSegment(qScript, voiceCfg, signal);
    }
    if (optsScript) {
      entry.opts = await synthesizeTextSegment(optsScript, voiceCfg, signal);
    }
    if (expScript) {
      entry.exp = await synthesizeTextSegment(expScript, voiceCfg, signal);
    }

    if (Object.keys(entry).length) {
      result.set(q.num, entry);
    }

    // Gentle pacing for Edge TTS / Gemini free tier on large batches
    if (i < total - 1 && (provider === "edge" || provider === "gemini")) {
      await new Promise((r) => setTimeout(r, provider === "edge" ? 220 : 350));
    }
  }

  return result;
}

let cachedSpeechVoices = [];
let activeUtter = null;
let speechTimer = null;

if (typeof window !== "undefined" && "speechSynthesis" in window) {
  const refreshVoices = () => {
    try {
      const list = window.speechSynthesis.getVoices();
      if (list && list.length) cachedSpeechVoices = list;
    } catch (_) {}
  };
  refreshVoices();
  try {
    window.speechSynthesis.addEventListener("voiceschanged", refreshVoices);
  } catch (_) {
    window.speechSynthesis.onvoiceschanged = refreshVoices;
  }
}

export function stopBrowserPreview() {
  if (speechTimer) {
    clearTimeout(speechTimer);
    speechTimer = null;
  }
  activeUtter = null;
  if (typeof window !== "undefined" && "speechSynthesis" in window) {
    try { window.speechSynthesis.cancel(); } catch (_) {}
  }
}

/**
 * Instant offline browser speech preview (Web Speech API)
 * Works reliably across Chrome (avoids cancel()+speak() race & paused queue), Safari, and Edge.
 */
export function speakBrowserPreview(text) {
  if (typeof window === "undefined" || !("speechSynthesis" in window)) return false;
  const spoken = normalizeSpeechText(text);
  if (!spoken) return false;

  const synth = window.speechSynthesis;
  const wasBusy = synth.speaking || synth.pending;
  if (speechTimer) {
    clearTimeout(speechTimer);
    speechTimer = null;
  }
  if (wasBusy) {
    try { synth.cancel(); } catch (_) {}
  }

  const doSpeak = () => {
    speechTimer = null;
    try {
      if (synth.paused) synth.resume();
    } catch (_) {}
    const utter = new SpeechSynthesisUtterance(spoken);
    utter.lang = "ar-EG";
    utter.rate = 0.96;
    utter.volume = 1.0;

    const voices = (synth.getVoices && synth.getVoices().length)
      ? synth.getVoices()
      : cachedSpeechVoices;
    const arVoice =
      voices.find((v) => /ar[-_]EG/i.test(v.lang)) ||
      voices.find((v) => /ar[-_]SA/i.test(v.lang)) ||
      voices.find((v) => /^ar\b/i.test(v.lang)) ||
      voices.find((v) => /^ar/i.test(v.lang));
    if (arVoice) {
      utter.voice = arVoice;
      utter.lang = arVoice.lang || "ar-EG";
    }
    utter.onend = () => { if (activeUtter === utter) activeUtter = null; };
    utter.onerror = () => { if (activeUtter === utter) activeUtter = null; };
    activeUtter = utter; // Prevent Chrome GC mid-speech
    synth.speak(utter);
  };

  // Avoid Chromium's bug where speak() on the same tick as cancel() gets silently dropped
  if (wasBusy) {
    speechTimer = setTimeout(doSpeak, 70);
  } else {
    doSpeak();
  }
  return true;
}

/**
 * Generates a ready-to-run free Google Colab Python script that creates
 * 100% natural Arabic MP3 voiceovers for hundreds of questions using Edge-TTS (no API key!)
 * or XTTS-v2, packaged in a ZIP ready to upload right back into the studio.
 */
export function buildColabBatchTtsScript(questions, voiceId = "ar-EG-ShakirNeural", scope = "q_exp") {
  const items = questions.map((q) => {
    const scripts = buildQuestionScripts(q, scope);
    return {
      num: q.num,
      q: scripts.qScript,
      exp: scripts.expScript
    };
  });

  return `# ==============================================================
# 🎙️ مولّد الصوت المجاني للكميات الكبيرة (Microsoft Edge Neural TTS)
# الصق هذا الكود في خلية Google Colab واضغط تشغيل (▶)
# سينتج ملفات MP3 مرقمة جاهزة للرفع مباشرة داخل الاستوديو!
# ==============================================================
!pip install -q edge-tts

import asyncio, os, zipfile, edge_tts

VOICE = "${voiceId}"  # جرب: ar-EG-ShakirNeural أو ar-EG-SalmaNeural أو ar-SA-HamedNeural
RATE = "+0%"
ITEMS = ${JSON.stringify(items, null, 2)}

os.makedirs("quiz_voices", exist_ok=True)

async def main():
    for item in ITEMS:
        n = item["num"]
        if item.get("q"):
            p = f"quiz_voices/{n}_q.mp3"
            await edge_tts.Communicate(item["q"], VOICE, rate=RATE).save(p)
        if item.get("exp"):
            p = f"quiz_voices/{n}_exp.mp3"
            await edge_tts.Communicate(item["exp"], VOICE, rate=RATE).save(p)
        print(f"✅ تم توليد صوت سؤال {n}")
        await asyncio.sleep(0.3)

    with zipfile.ZipFile("quiz_voices.zip", "w") as zf:
        for f in sorted(os.listdir("quiz_voices")):
            zf.write(os.path.join("quiz_voices", f), f)
    print("🎉 جاهز! حمل ملفات quiz_voices أو quiz_voices.zip وارفعها في قسم الصوت بالموقع.")

await main()
try:
    from google.colab import files
    files.download("quiz_voices.zip")
except Exception:
    pass
`;
}
