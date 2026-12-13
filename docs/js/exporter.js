// Timeline Engine + Real MP4 Exporter (WebCodecs H.264 + AAC + FastStart via bundled mp4-muxer)
// Includes automatic MediaRecorder fallback and optional Playwright+FFmpeg Server API mode.

import { Muxer, ArrayBufferTarget } from "../vendor/mp4-muxer.mjs";
import { buildFullSoundtrack, getSharedAudioContext, SAMPLE_RATE } from "./audio.js";
import {
  SIZE_DIMS,
  drawBumperFrame,
  drawQuizFrame,
  drawSplashFrame,
  drawTransitionFrame
} from "./renderer.js";

export const FPS = 30;
const TRANS_DUR = 0.30;
const Q_SLIDE_IN_DUR = 0.38;

/**
 * Computes the complete deterministic timeline of scenes and SFX events.
 * Shared between Live Animated Preview and MP4 Export.
 */
export function buildTimeline(cfg, questions, voiceTracksMap = null) {
  const segments = [];
  const sfxEvents = [];
  const voiceEvents = [];
  let curT = 0;

  const qReadBase = Number(cfg.qReadSec ?? 3.0);
  const optStepSec = Number(cfg.optStepSec ?? 0.40);
  const timerSec = Math.max(0, parseInt(cfg.timerSec ?? 3, 10));
  const ansHoldSec = Number(cfg.ansHoldSec ?? 1.5);
  const expHoldBase = Number(cfg.expHoldSec ?? 5.5);
  const postExpPauseSec = Math.max(0, Number(cfg.postExpPauseSec ?? 1.0));
  const enableBumper = !!cfg.enableQuestionBumper;
  const bumperSec = Math.max(0.5, Number(cfg.bumperSec ?? 1.0));
  const silentTimer = !!cfg.silentTimer;
  const autoTiming = !!cfg.autoTiming;
  const answerMode = cfg.answerMode || "lift";
  const transKind = cfg.transition || "fade";

  let prevStaticDesc = null;

  const pushSeg = (seg) => {
    seg.start = curT;
    seg.end = curT + seg.dur;
    segments.push(seg);
    curT = seg.end;
  };

  const pushTransition = (nextStaticDesc) => {
    if (prevStaticDesc && transKind !== "none") {
      pushSeg({
        type: "transition",
        dur: TRANS_DUR,
        kind: transKind,
        fromDesc: prevStaticDesc,
        toDesc: nextStaticDesc
      });
    }
  };

  // 1. Optional Intro Splash
  if (cfg.enableIntro) {
    const introDur = Math.max(1.5, Number(cfg.introSec ?? 3.0));
    const introDesc = { type: "splash", kind: "intro" };
    sfxEvents.push([curT, "intro"]);
    pushSeg({ ...introDesc, dur: introDur });
    prevStaticDesc = introDesc;
  }

  // 2. Questions
  const totalQ = questions.length;
  for (let idx = 0; idx < totalQ; idx++) {
    const q = questions[idx];
    const hasExp = !!(q.expRaw && q.expRaw.trim());
    const vTrack = voiceTracksMap?.get(q.num) || null;

    let qRead = qReadBase + (autoTiming ? Math.min(2.5, Math.max(0, (q.questionRaw.length - 90) / 80.0)) : 0);
    if (vTrack?.q?.duration) {
      qRead = Math.max(qRead, vTrack.q.duration + 0.45);
    }

    let effAnsHold = Math.max(0.3, ansHoldSec);
    if (vTrack?.ans?.duration) {
      effAnsHold = Math.max(effAnsHold, vTrack.ans.duration + 0.30);
    }

    let expHold = expHoldBase + (autoTiming ? Math.min(4.0, Math.max(0, (q.expRaw.length - 120) / 65.0)) : 0) + postExpPauseSec;
    if (vTrack?.exp?.duration) {
      expHold = Math.max(expHold, vTrack.exp.duration + postExpPauseSec);
    }

    // Optional 1-second question number transition screen ("السؤال رقم X")
    if (enableBumper) {
      sfxEvents.push([curT, "q_in"]);
      pushSeg({
        type: "bumper",
        qNum: q.num,
        qIndex: idx,
        totalQ,
        dur: bumperSec
      });
      prevStaticDesc = null; // Bumper has built-in fade/slide transition
    }

    const qIntroDesc = {
      type: "quiz",
      qIndex: idx,
      q,
      totalQ,
      stage: "q_read",
      visibleOpts: 0,
      revealAnswer: false,
      liftedStage: false,
      showExp: false
    };

    if (!enableBumper) {
      pushTransition(qIntroDesc);
      sfxEvents.push([curT, "q_in"]);
    }
    if (vTrack?.q?.pcm) {
      voiceEvents.push([curT + 0.15, vTrack.q.pcm]);
    }
    const slideDur = Math.min(Q_SLIDE_IN_DUR, qRead * 0.4);
    pushSeg({ ...qIntroDesc, stage: "q_in", dur: slideDur });
    pushSeg({ ...qIntroDesc, stage: "q_read", dur: Math.max(0.1, qRead - slideDur) });

    // Staggered Options Reveal (auto-stretched if options voiceover is present)
    const optsStartT = curT;
    let effOptStep = optStepSec;
    if (vTrack?.opts?.duration && q.options.length > 0) {
      effOptStep = Math.max(optStepSec, (vTrack.opts.duration + 0.35) / q.options.length);
      voiceEvents.push([optsStartT + 0.08, vTrack.opts.pcm]);
    }

    for (let oc = 1; oc <= q.options.length; oc++) {
      if (!silentTimer) sfxEvents.push([curT, "opt_pop"]);
      const animDur = 0.12;
      const holdDur = Math.max(0.08, effOptStep - animDur);
      pushSeg({
        type: "quiz",
        qIndex: idx,
        q,
        totalQ,
        stage: "opt_anim",
        visibleOpts: oc,
        optAnimIdx: oc - 1,
        revealAnswer: false,
        liftedStage: false,
        showExp: false,
        dur: animDur
      });
      pushSeg({
        type: "quiz",
        qIndex: idx,
        q,
        totalQ,
        stage: "opt_hold",
        visibleOpts: oc,
        revealAnswer: false,
        liftedStage: false,
        showExp: false,
        dur: holdDur
      });
    }

    // Countdown Timer (purely silent when silentTimer is enabled)
    if (timerSec > 0) {
      for (let secLeft = timerSec; secLeft >= 1; secLeft--) {
        if (!silentTimer) {
          sfxEvents.push([curT, secLeft % 2 === 1 ? "tick" : "tock"]);
        }
        pushSeg({
          type: "quiz",
          qIndex: idx,
          q,
          totalQ,
          stage: "timer",
          visibleOpts: q.options.length,
          timerSecTotal: timerSec,
          timerNum: secLeft,
          revealAnswer: false,
          liftedStage: false,
          showExp: false,
          dur: 1.0
        });
      }
    }

    // Reveal Answer + Pop (+ synced separate answer voiceover if present)
    sfxEvents.push([curT, "ding"]);
    if (vTrack?.ans?.pcm) {
      voiceEvents.push([curT + 0.05, vTrack.ans.pcm]);
    }
    pushSeg({
      type: "quiz",
      qIndex: idx,
      q,
      totalQ,
      stage: "ans_pop",
      visibleOpts: q.options.length,
      revealAnswer: true,
      liftedStage: false,
      showExp: false,
      dur: 0.16
    });
    const ansHoldSeg = {
      type: "quiz",
      qIndex: idx,
      q,
      totalQ,
      stage: "ans_hold",
      visibleOpts: q.options.length,
      revealAnswer: true,
      liftedStage: false,
      showExp: false,
      dur: Math.max(0.25, effAnsHold - 0.16)
    };
    pushSeg(ansHoldSeg);
    let lastStatic = ansHoldSeg;

    // Lift Mode or Classic Explanation
    if (answerMode === "lift") {
      sfxEvents.push([curT, "lift"]);
      if (vTrack?.exp?.pcm) {
        voiceEvents.push([curT + 0.20, vTrack.exp.pcm]);
      }
      pushSeg({
        type: "quiz",
        qIndex: idx,
        q,
        totalQ,
        stage: "lift_anim",
        visibleOpts: q.options.length,
        revealAnswer: true,
        liftedStage: true,
        showExp: hasExp,
        dur: 0.34
      });
      const liftHold = {
        type: "quiz",
        qIndex: idx,
        q,
        totalQ,
        stage: "lift_hold",
        visibleOpts: q.options.length,
        revealAnswer: true,
        liftedStage: true,
        liftP: 1.0,
        showExp: hasExp,
        expAlpha: 1.0,
        dur: hasExp || vTrack?.exp ? expHold : 2.2
      };
      pushSeg(liftHold);
      lastStatic = liftHold;
    } else if (hasExp || vTrack?.exp) {
      if (vTrack?.exp?.pcm) {
        voiceEvents.push([curT + 0.15, vTrack.exp.pcm]);
      }
      pushSeg({
        type: "quiz",
        qIndex: idx,
        q,
        totalQ,
        stage: "exp_anim",
        visibleOpts: q.options.length,
        revealAnswer: true,
        liftedStage: false,
        showExp: hasExp,
        dur: 0.30
      });
      const expHoldSeg = {
        type: "quiz",
        qIndex: idx,
        q,
        totalQ,
        stage: "exp_hold",
        visibleOpts: q.options.length,
        revealAnswer: true,
        liftedStage: false,
        showExp: hasExp,
        expAlpha: 1.0,
        dur: expHold
      };
      pushSeg(expHoldSeg);
      lastStatic = expHoldSeg;
    }

    prevStaticDesc = lastStatic;
  }

  // 3. Optional Outro Splash
  if (cfg.enableOutro) {
    const outroDur = Math.max(1.5, Number(cfg.outroSec ?? 3.0));
    const outroDesc = { type: "splash", kind: "outro" };
    pushTransition(outroDesc);
    sfxEvents.push([curT, "outro"]);
    pushSeg({ ...outroDesc, dur: outroDur });
  }

  return { segments, sfxEvents, voiceEvents, totalSec: curT };
}

function easeOutCubic(p) {
  const t = Math.max(0, Math.min(1, p));
  return 1 - Math.pow(1 - t, 3);
}

/**
 * Renders any static/animated segment descriptor onto a target 2D context.
 */
function renderDescriptor(ctx, desc, localP, tSec, width, height, cfg, assets) {
  if (desc.type === "splash") {
    drawSplashFrame(ctx, { width, height, cfg, assets, kind: desc.kind, phase: tSec });
    return;
  }

  if (desc.type === "bumper") {
    drawBumperFrame(ctx, {
      width,
      height,
      cfg,
      qNum: desc.qNum,
      qIndex: desc.qIndex,
      totalQ: desc.totalQ,
      progress: localP,
      phase: tSec
    });
    return;
  }

  const state = {
    phase: tSec,
    qSlideP: 1.0,
    visibleOpts: desc.visibleOpts,
    revealAnswer: desc.revealAnswer,
    liftedStage: desc.liftedStage,
    showExp: desc.showExp,
    timerNum: 0,
    timerFrac: 1,
    optAnimIdx: -1,
    optAnimP: 1,
    popScale: 1,
    liftP: desc.liftP ?? 1,
    expAlpha: desc.expAlpha ?? 1
  };

  if (desc.stage === "q_in") {
    state.qSlideP = easeOutCubic(localP);
  } else if (desc.stage === "opt_anim") {
    state.optAnimIdx = desc.optAnimIdx;
    state.optAnimP = easeOutCubic(localP);
  } else if (desc.stage === "timer") {
    state.timerNum = desc.timerNum;
    const rem = Math.max(0, desc.timerNum - localP);
    state.timerFrac = rem / Math.max(1, desc.timerSecTotal);
  } else if (desc.stage === "ans_pop") {
    state.popScale = 1.0 + 0.036 * Math.sin(localP * Math.PI);
  } else if (desc.stage === "lift_anim") {
    const e = easeOutCubic(localP);
    state.liftP = e;
    state.expAlpha = Math.max(0, Math.min(1, (localP - 0.15) / 0.85));
    state.showExp = desc.showExp && state.expAlpha > 0.01;
  } else if (desc.stage === "exp_anim") {
    state.expAlpha = easeOutCubic(localP);
  }

  drawQuizFrame(ctx, {
    width,
    height,
    cfg,
    q: desc.q,
    qIndex: desc.qIndex,
    totalQ: desc.totalQ,
    assets,
    state
  });
}

/**
 * Evaluates and renders timeline at time `tSec` onto `ctx`.
 * Uses optional scratch canvases `transA` and `transB` for transitions.
 */
export function renderTimelineAt(ctx, timeline, tSec, { width, height, cfg, assets, transA, transB }) {
  const segs = timeline.segments;
  if (!segs.length) return null;

  let seg = segs[segs.length - 1];
  for (let i = 0; i < segs.length; i++) {
    if (tSec < segs[i].end || i === segs.length - 1) {
      seg = segs[i];
      break;
    }
  }

  const localP = seg.dur > 0 ? Math.max(0, Math.min(1, (tSec - seg.start) / seg.dur)) : 1;

  if (seg.type === "transition") {
    const ctxA = transA.getContext("2d");
    const ctxB = transB.getContext("2d");
    renderDescriptor(ctxA, seg.fromDesc, 1.0, seg.start, width, height, cfg, assets);
    renderDescriptor(ctxB, seg.toDesc, 0.0, seg.end, width, height, cfg, assets);
    drawTransitionFrame(ctx, transA, transB, seg.kind, localP);
    return { seg, isStatic: false };
  }

  renderDescriptor(ctx, seg, localP, tSec, width, height, cfg, assets);
  const isStaticStage = ["q_read", "opt_hold", "ans_hold", "lift_hold", "exp_hold"].includes(seg.stage) || seg.type === "splash";
  const hasDriftingBg = cfg.pattern && cfg.pattern !== "none";
  return { seg, isStatic: isStaticStage && !hasDriftingBg };
}

/**
 * Probes browser WebCodecs + MediaRecorder support for MP4 encoding with guaranteed compatible audio.
 */
export async function detectBrowserCapabilities(width = 1280, height = 720) {
  const result = {
    canWebCodecsMp4: false,
    videoCodec: null,
    audioCodec: null,
    audioMuxCodec: null,
    audioSampleRate: SAMPLE_RATE,
    audioBitrate: 128_000,
    audioUseAacOption: false,
    canMediaRecorderMp4: false,
    mediaRecorderMp4HasAac: false,
    mediaRecorderMp4Mime: null,
    canMediaRecorderWebm: false,
    mediaRecorderWebmMime: null
  };

  if (typeof VideoEncoder !== "undefined" && typeof VideoFrame !== "undefined") {
    const vCandidates = [
      "avc1.4d002a", // Main L4.2 (supports up to 1080p60)
      "avc1.64002a", // High L4.2
      "avc1.42002a", // Baseline L4.2
      "avc1.4d001f", // Main L3.1 (720p)
      "avc1.42E01E"  // Constrained Baseline
    ];
    for (const codec of vCandidates) {
      try {
        const sup = await VideoEncoder.isConfigSupported({
          codec,
          width,
          height,
          bitrate: 4_000_000,
          framerate: FPS,
          avc: { format: "avc" }
        });
        if (sup && sup.supported) {
          result.videoCodec = codec;
          break;
        }
      } catch (_) {}
    }

    if (result.videoCodec && typeof AudioEncoder !== "undefined" && typeof AudioData !== "undefined") {
      // Prefer AAC-LC (mp4a.40.2) for 100% WhatsApp, iOS, Android Gallery & YouTube audio compatibility.
      // Probe 48000 Hz first (required by many Android MediaCodec / Windows / macOS hardware AAC encoders),
      // then 44100 Hz, both with explicit raw AAC format and default format.
      const aacCandidates = [
        { sampleRate: 48000, bitrate: 128_000, aac: { format: "aac" } },
        { sampleRate: 44100, bitrate: 128_000, aac: { format: "aac" } },
        { sampleRate: 48000, bitrate: 128_000 },
        { sampleRate: 44100, bitrate: 128_000 },
        { sampleRate: 48000, bitrate: 96_000, aac: { format: "aac" } },
        { sampleRate: 44100, bitrate: 96_000, aac: { format: "aac" } },
        { sampleRate: 48000, bitrate: 96_000 },
        { sampleRate: 44100, bitrate: 96_000 }
      ];

      for (const cand of aacCandidates) {
        try {
          const cfgProbe = {
            codec: "mp4a.40.2",
            sampleRate: cand.sampleRate,
            numberOfChannels: 2,
            bitrate: cand.bitrate
          };
          if (cand.aac) cfgProbe.aac = cand.aac;
          const aacSup = await AudioEncoder.isConfigSupported(cfgProbe);
          if (aacSup && aacSup.supported) {
            result.audioCodec = "mp4a.40.2";
            result.audioMuxCodec = "aac";
            result.audioSampleRate = cand.sampleRate;
            result.audioBitrate = cand.bitrate;
            result.audioUseAacOption = !!cand.aac;
            break;
          }
        } catch (_) {}
      }

      // Fallback to Opus in MP4 if browser lacks AAC encoder (e.g. open-source Linux Chromium)
      if (!result.audioCodec) {
        try {
          const opusSup = await AudioEncoder.isConfigSupported({
            codec: "opus",
            sampleRate: 48000,
            numberOfChannels: 2,
            bitrate: 128_000
          });
          if (opusSup && opusSup.supported) {
            result.audioCodec = "opus";
            result.audioMuxCodec = "opus";
            result.audioSampleRate = 48000;
            result.audioBitrate = 128_000;
          }
        } catch (_) {}
      }
    }

    result.canWebCodecsMp4 = !!result.videoCodec;
  }

  if (typeof MediaRecorder !== "undefined" && typeof MediaRecorder.isTypeSupported === "function") {
    const mp4AacMimes = [
      "video/mp4;codecs=avc1.42E01E,mp4a.40.2",
      "video/mp4;codecs=avc1.4d002a,mp4a.40.2",
      "video/mp4;codecs=avc1,mp4a.40.2"
    ];
    for (const m of mp4AacMimes) {
      if (MediaRecorder.isTypeSupported(m)) {
        result.canMediaRecorderMp4 = true;
        result.mediaRecorderMp4HasAac = true;
        result.mediaRecorderMp4Mime = m;
        break;
      }
    }
    if (!result.canMediaRecorderMp4 && MediaRecorder.isTypeSupported("video/mp4")) {
      result.canMediaRecorderMp4 = true;
      result.mediaRecorderMp4Mime = "video/mp4";
    }

    const webmMimes = [
      "video/webm;codecs=vp9,opus",
      "video/webm;codecs=vp8,opus",
      "video/webm"
    ];
    for (const m of webmMimes) {
      if (MediaRecorder.isTypeSupported(m)) {
        result.canMediaRecorderWebm = true;
        result.mediaRecorderWebmMime = m;
        break;
      }
    }
  }

  return result;
}

function resampleMono(input, fromRate, toRate) {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.ceil(input.length / ratio);
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const srcIdx = i * ratio;
    const i0 = Math.floor(srcIdx);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = srcIdx - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

/**
 * Exports a genuine H.264 + AAC (or Opus) FastStart MP4 completely inside the browser!
 */
export async function exportVideoInBrowser({
  cfg,
  questions,
  assets,
  customMusicPcm = null,
  voiceTracksMap = null,
  onProgress,
  signal
}) {
  const [width, height] = SIZE_DIMS[cfg.sizeKey] || [1280, 720];
  if (document.fonts && document.fonts.ready) {
    await document.fonts.ready;
  }

  const caps = await detectBrowserCapabilities(width, height);
  const timeline = buildTimeline(cfg, questions, voiceTracksMap);
  const totalSec = Math.max(0.5, timeline.totalSec);
  const qf = questions[0]?.num ?? 1;
  const ql = questions[questions.length - 1]?.num ?? questions.length;

  const hasVoice = (timeline.voiceEvents?.length || 0) > 0;
  const hasMusic =
    Number(cfg.musicVol ?? 0.35) > 0.005 &&
    (cfg.musicStyle !== "none" || (customMusicPcm && customMusicPcm.length > 0));
  const hasSfx = Number(cfg.sfxVol ?? 0.65) > 0.005 && (timeline.sfxEvents?.length || 0) > 0;
  const wantsAudio = hasMusic || hasSfx || hasVoice;

  const canRecorderFallback = caps.canMediaRecorderMp4 || caps.canMediaRecorderWebm;

  // Never silently drop audio! If audio is wanted and WebCodecs cannot encode audio at all,
  // OR if WebCodecs only offers Opus while MediaRecorder supports native H.264+AAC MP4
  // (required for WhatsApp/iOS/Android Gallery sound), route cleanly to MediaRecorder.
  const shouldPreferRecorderForAudio =
    wantsAudio &&
    canRecorderFallback &&
    (!caps.audioCodec || (caps.audioMuxCodec === "opus" && caps.mediaRecorderMp4HasAac));

  if (!caps.canWebCodecsMp4 || shouldPreferRecorderForAudio) {
    if (canRecorderFallback) {
      return exportViaMediaRecorder({
        cfg, questions, assets, customMusicPcm, timeline, totalSec, width, height, qf, ql, caps, wantsAudio, onProgress, signal
      });
    }
    if (!caps.canWebCodecsMp4) {
      throw new Error("المتصفح الحالي لا يدعم تصدير الفيديو المباشر. جرب Chrome أو Edge أو Safari الحديث.");
    }
  }

  const basePct = voiceTracksMap && voiceTracksMap.size > 0 ? 28 : 5;
  onProgress?.(basePct, "جاري تجهيز محرك MP4 السريع (H.264 + FastStart)...");

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });

  const transA = document.createElement("canvas");
  transA.width = width;
  transA.height = height;
  const transB = document.createElement("canvas");
  transB.width = width;
  transB.height = height;

  const hasAudio = !!caps.audioCodec && wantsAudio;
  const audioSampleRate = caps.audioSampleRate || (caps.audioMuxCodec === "opus" ? 48000 : SAMPLE_RATE);

  const muxerOptions = {
    target: new ArrayBufferTarget(),
    video: {
      codec: "avc",
      width,
      height,
      frameRate: FPS
    },
    fastStart: "in-memory",
    firstTimestampBehavior: "offset"
  };

  if (hasAudio) {
    muxerOptions.audio = {
      codec: caps.audioMuxCodec,
      numberOfChannels: 2,
      sampleRate: audioSampleRate
    };
  }

  const muxer = new Muxer(muxerOptions);

  let encoderErr = null;
  const videoEncoder = new VideoEncoder({
    output: (chunk, meta) => muxer.addVideoChunk(chunk, meta),
    error: (e) => { encoderErr = e; }
  });

  const bitrate = width * height >= 1920 * 1080 ? 5_500_000 : 3_200_000;
  videoEncoder.configure({
    codec: caps.videoCodec,
    width,
    height,
    bitrate,
    framerate: FPS,
    avc: { format: "avc" },
    latencyMode: "quality"
  });

  // 1. Render & encode video frames
  const totalFrames = Math.ceil(totalSec * FPS);
  const frameDurUs = Math.round(1_000_000 / FPS);
  let lastStaticSeg = null;

  for (let f = 0; f < totalFrames; f++) {
    if (signal?.aborted) {
      try { videoEncoder.close(); } catch (_) {}
      throw new DOMException("تم إلغاء التصدير", "AbortError");
    }
    if (encoderErr) throw encoderErr;

    const tSec = f / FPS;

    // Fast path: skip canvas redraw when holding on an identical static segment
    let needRedraw = true;
    if (lastStaticSeg && tSec >= lastStaticSeg.start && tSec < lastStaticSeg.end) {
      needRedraw = false;
    }

    if (needRedraw) {
      const info = renderTimelineAt(ctx, timeline, tSec, {
        width, height, cfg, assets, transA, transB
      });
      lastStaticSeg = info?.isStatic ? info.seg : null;
    }

    const timestampUs = Math.round((f * 1_000_000) / FPS);
    const vFrame = new VideoFrame(canvas, {
      timestamp: timestampUs,
      duration: frameDurUs
    });

    const isKeyFrame = f % (FPS * 2) === 0;
    videoEncoder.encode(vFrame, { keyFrame: isKeyFrame });
    vFrame.close();

    // Backpressure & UI responsiveness
    if (videoEncoder.encodeQueueSize > 8) {
      await new Promise((r) => setTimeout(r, 8));
    } else if (f % 15 === 0) {
      const pct = Math.min(84, Math.round(basePct + (f / totalFrames) * (84 - basePct)));
      const curQNum = lastStaticSeg?.q?.num;
      const label = curQNum
        ? `جاري تصدير الإطارات — سؤال ${curQNum} (${Math.round((f / totalFrames) * 100)}%)`
        : `جاري تصدير الفيديو (${Math.round((f / totalFrames) * 100)}%)...`;
      onProgress?.(pct, label);
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  onProgress?.(86, "جاري إنهاء ترميز الفيديو (H.264)...");
  await videoEncoder.flush();
  videoEncoder.close();
  if (encoderErr) throw encoderErr;

  // 2. Synthesize & encode audio soundtrack (music + SFX + voiceover + auto-ducking)
  let encodedAudioChunks = 0;
  if (hasAudio) {
    onProgress?.(90, hasVoice ? "جاري دمج التعليق الصوتي والموسيقى (Auto-Ducking)..." : "جاري توليد ودمج الموسيقى والمؤثرات الصوتية...");
    await new Promise((r) => setTimeout(r, 0));

    let pcmMono = buildFullSoundtrack({
      totalSec,
      sfxEvents: timeline.sfxEvents,
      voiceEvents: timeline.voiceEvents,
      musicVol: Number(cfg.musicVol ?? 0.35),
      sfxVol: Number(cfg.sfxVol ?? 0.65),
      voiceVol: Number(cfg.voiceVol ?? 1.0),
      autoDucking: cfg.autoDucking !== false,
      musicStyle: cfg.musicStyle || "calm_piano",
      customMusicPcm
    });

    if (audioSampleRate !== SAMPLE_RATE) {
      pcmMono = resampleMono(pcmMono, SAMPLE_RATE, audioSampleRate);
    }

    try {
      let audioErr = null;
      const audioEncoder = new AudioEncoder({
        output: (chunk, meta) => {
          encodedAudioChunks++;
          // Guard against WebCodecs implementations passing an empty/undefined description
          // which would overwrite mp4-muxer's valid MPEG-4 AudioSpecificConfig (esds).
          if (
            caps.audioMuxCodec === "aac" &&
            meta?.decoderConfig &&
            !(meta.decoderConfig.description && meta.decoderConfig.description.byteLength > 0)
          ) {
            const cleanMeta = { ...meta, decoderConfig: { ...meta.decoderConfig } };
            delete cleanMeta.decoderConfig.description;
            muxer.addAudioChunk(chunk, cleanMeta);
          } else {
            muxer.addAudioChunk(chunk, meta);
          }
        },
        error: (e) => { audioErr = e; }
      });

      const encConfig = {
        codec: caps.audioCodec,
        sampleRate: audioSampleRate,
        numberOfChannels: 2,
        bitrate: caps.audioBitrate || 128_000
      };
      if (caps.audioUseAacOption) {
        encConfig.aac = { format: "aac" };
      }
      audioEncoder.configure(encConfig);

      const chunkFrames = caps.audioMuxCodec === "opus" ? 960 : 1024;
      const totalSamples = Math.min(pcmMono.length, Math.ceil(totalSec * audioSampleRate));

      for (let offset = 0; offset < totalSamples; offset += chunkFrames) {
        if (signal?.aborted) {
          try { audioEncoder.close(); } catch (_) {}
          throw new DOMException("تم إلغاء التصدير", "AbortError");
        }
        if (audioErr) throw audioErr;

        const count = Math.min(chunkFrames, totalSamples - offset);
        const planar = new Float32Array(count * 2);
        const slice = pcmMono.subarray(offset, offset + count);
        planar.set(slice, 0);
        planar.set(slice, count);

        const audioData = new AudioData({
          format: "f32-planar",
          sampleRate: audioSampleRate,
          numberOfChannels: 2,
          numberOfFrames: count,
          timestamp: Math.round((offset * 1_000_000) / audioSampleRate),
          data: planar
        });

        audioEncoder.encode(audioData);
        audioData.close();

        if (audioEncoder.encodeQueueSize > 16) {
          await new Promise((r) => setTimeout(r, 4));
        }
      }

      await audioEncoder.flush();
      audioEncoder.close();
      if (audioErr) throw audioErr;
      if (encodedAudioChunks === 0) {
        throw new Error("لم ينتج محرك الصوت أي إطارات صوتية");
      }
    } catch (audioStageErr) {
      if (audioStageErr?.name === "AbortError") throw audioStageErr;
      // Hardware AudioEncoder failed at runtime — fall back to MediaRecorder so video still has sound!
      if (canRecorderFallback) {
        onProgress?.(20, "جاري إعادة التصدير عبر مسجّل المتصفح لضمان عمل الصوت...");
        return exportViaMediaRecorder({
          cfg, questions, assets, customMusicPcm, timeline, totalSec, width, height, qf, ql, caps, wantsAudio, onProgress, signal
        });
      }
      throw audioStageErr;
    }
  }

  onProgress?.(98, "جاري تغليف ملف MP4 القياسي (FastStart)...");
  muxer.finalize();

  const { buffer } = muxer.target;
  const blob = new Blob([buffer], { type: "video/mp4" });
  const sizeMb = (blob.size / (1024 * 1024)).toFixed(2);
  const actualHasAudio = hasAudio && encodedAudioChunks > 0;
  const codecsLabel = actualHasAudio
    ? `H.264 + ${caps.audioMuxCodec.toUpperCase()} (${Math.round(audioSampleRate / 1000)}kHz) + FastStart`
    : "H.264 + FastStart (صامت)";

  const rawName = (cfg.outputFilename || "").trim().replace(/[^A-Za-z0-9_\-\u0600-\u06FF.]+/g, "_");
  const cleanFile = rawName
    ? (rawName.toLowerCase().endsWith(".mp4") ? rawName : `${rawName}.mp4`)
    : `quiz_q${qf}_to_${ql}.mp4`;

  onProgress?.(100, "تم التصدير بنجاح!");
  return {
    blob,
    mimeType: "video/mp4",
    filename: cleanFile,
    durationSec: totalSec,
    sizeMb,
    codecsLabel,
    hasAudio: actualHasAudio,
    audioCodec: actualHasAudio ? caps.audioMuxCodec : null,
    width,
    height
  };
}

/**
 * Fallback real-time exporter using MediaRecorder (for browsers lacking WebCodecs or AAC AudioEncoder).
 * Explicitly resumes AudioContext before starting so recorded audio is never silent.
 */
async function exportViaMediaRecorder({
  cfg, assets, customMusicPcm, timeline, totalSec, width, height, qf, ql, caps, wantsAudio, onProgress, signal
}) {
  onProgress?.(5, "جاري التصدير عبر مسجّل المتصفح مع الصوت...");

  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false });
  const transA = document.createElement("canvas");
  transA.width = width; transA.height = height;
  const transB = document.createElement("canvas");
  transB.width = width; transB.height = height;

  // Draw initial frame before starting MediaRecorder so frame 0 is never black
  renderTimelineAt(ctx, timeline, 0, {
    width, height, cfg, assets, transA, transB
  });

  const stream = canvas.captureStream(FPS);
  let audioCtx = null;
  let ownsAudioCtx = false;
  let audioSrc = null;
  let audioAdded = false;

  if (wantsAudio) {
    const shared = getSharedAudioContext();
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    audioCtx = shared || (AudioCtx ? new AudioCtx() : null);
    ownsAudioCtx = !shared && !!audioCtx;

    if (audioCtx) {
      // CRITICAL: Resume AudioContext before connecting/starting MediaStreamDestination,
      // otherwise browsers record pure silence!
      try {
        if (audioCtx.state === "suspended") {
          await audioCtx.resume();
        }
      } catch (_) {}

      const pcm = buildFullSoundtrack({
        totalSec,
        sfxEvents: timeline.sfxEvents,
        voiceEvents: timeline.voiceEvents,
        musicVol: Number(cfg.musicVol ?? 0.35),
        sfxVol: Number(cfg.sfxVol ?? 0.65),
        voiceVol: Number(cfg.voiceVol ?? 1.0),
        autoDucking: cfg.autoDucking !== false,
        musicStyle: cfg.musicStyle || "calm_piano",
        customMusicPcm
      });

      const dest = audioCtx.createMediaStreamDestination();
      const buf = audioCtx.createBuffer(2, pcm.length, SAMPLE_RATE);
      buf.getChannelData(0).set(pcm);
      buf.getChannelData(1).set(pcm);
      audioSrc = audioCtx.createBufferSource();
      audioSrc.buffer = buf;
      audioSrc.connect(dest);
      dest.stream.getAudioTracks().forEach((tr) => stream.addTrack(tr));
      audioAdded = dest.stream.getAudioTracks().length > 0;
    }
  }

  const mimeType = caps.canMediaRecorderMp4
    ? (caps.mediaRecorderMp4Mime || "video/mp4")
    : (caps.mediaRecorderWebmMime || "video/webm");

  const ext = mimeType.includes("mp4") ? "mp4" : "webm";
  const chunks = [];
  const recOpts = { videoBitsPerSecond: 3_500_000, audioBitsPerSecond: 128_000 };
  if (mimeType && MediaRecorder.isTypeSupported(mimeType)) {
    recOpts.mimeType = mimeType;
  }
  const rec = new MediaRecorder(stream, recOpts);
  rec.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };

  const donePromise = new Promise((resolve, reject) => {
    rec.onstop = () => resolve();
    rec.onerror = (e) => reject(e.error || new Error("MediaRecorder error"));
  });

  const cleanupAudio = async () => {
    if (audioSrc) {
      try { audioSrc.stop(); } catch (_) {}
      try { audioSrc.disconnect(); } catch (_) {}
      audioSrc = null;
    }
    if (ownsAudioCtx && audioCtx) {
      await audioCtx.close().catch(() => {});
      audioCtx = null;
    }
  };

  rec.start(250);
  if (audioSrc) {
    try {
      if (audioCtx && audioCtx.state === "suspended") await audioCtx.resume();
      audioSrc.start(0);
    } catch (_) {}
  }
  const t0 = performance.now();

  const waitNextFrame = () =>
    new Promise((resolve) => {
      let settled = false;
      const done = () => { if (!settled) { settled = true; resolve(); } };
      requestAnimationFrame(done);
      setTimeout(done, 36);
    });

  while (true) {
    if (signal?.aborted) {
      try { rec.stop(); } catch (_) {}
      await cleanupAudio();
      throw new DOMException("تم إلغاء التصدير", "AbortError");
    }
    const elapsed = (performance.now() - t0) / 1000;
    renderTimelineAt(ctx, timeline, Math.min(elapsed, totalSec), {
      width, height, cfg, assets, transA, transB
    });
    const pct = Math.min(96, Math.round((elapsed / totalSec) * 96));
    onProgress?.(pct, `جاري تسجيل الفيديو والصوت (${pct}%)...`);
    if (elapsed >= totalSec) break;
    await waitNextFrame();
  }

  rec.stop();
  await donePromise;
  await cleanupAudio();

  const finalMime = rec.mimeType || mimeType;
  const blob = new Blob(chunks, { type: finalMime });
  const isAacMime = /mp4a|aac/i.test(finalMime);
  const isOpusMime = /opus/i.test(finalMime);
  const audioCodecName = audioAdded ? (isAacMime ? "aac" : isOpusMime ? "opus" : ext === "mp4" ? "aac" : "opus") : null;
  const codecsLabel = !audioAdded
    ? (ext === "mp4" ? "MP4 (صامت)" : "WebM (صامت)")
    : ext === "mp4"
      ? (isAacMime ? "H.264 + AAC (MP4)" : isOpusMime ? "MP4 + Opus" : "MP4 (صوت مدمج)")
      : "WebM + Opus";

  return {
    blob,
    mimeType: finalMime,
    filename: `quiz_q${qf}_to_${ql}.${ext}`,
    durationSec: totalSec,
    sizeMb: (blob.size / (1024 * 1024)).toFixed(2),
    codecsLabel,
    hasAudio: audioAdded,
    audioCodec: audioCodecName,
    width,
    height
  };
}

/**
 * Optional Server-Side Export via Docker Playwright + FFmpeg FastAPI backend.
 */
export async function exportVideoViaServer({
  serverBaseUrl,
  formData,
  onProgress,
  signal
}) {
  const base = (serverBaseUrl || "").replace(/\/+$/, "");
  onProgress?.(5, "جاري إرسال الأسئلة إلى محرك السيرفر (Playwright + FFmpeg)...");

  const res = await fetch(`${base}/api/export`, {
    method: "POST",
    body: formData,
    signal
  });
  const data = await res.json();
  if (!res.ok) throw new Error(data.detail || "فشل بدء التصدير على السيرفر");
  const jobId = data.job_id;

  while (true) {
    if (signal?.aborted) throw new DOMException("تم إلغاء التصدير", "AbortError");
    await new Promise((r) => setTimeout(r, 1000));
    const jr = await fetch(`${base}/api/job/${jobId}`, { signal });
    const j = await jr.json();
    onProgress?.(Math.max(8, j.progress || 10), j.message || "جاري المعالجة على السيرفر...");
    if (j.status === "done") {
      return {
        streamUrl: `${base}${j.stream_url}`,
        downloadUrl: `${base}${j.download_url}`,
        filename: j.filename,
        metaHtml: j.meta_html
      };
    }
    if (j.status === "error") {
      throw new Error(j.error || "حدث خطأ أثناء المعالجة على السيرفر");
    }
  }
}
