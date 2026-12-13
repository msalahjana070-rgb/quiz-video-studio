// Pure-JS Soundtrack & SFX Synthesizer (matches ultra_silent_engine.py) + Custom Music Mixer
// Reliable playback on iOS (even with hardware silent switch), Android, and Desktop browsers.

export const SAMPLE_RATE = 44100;
const TWO_PI = Math.PI * 2;

const sfxCache = new Map();

export function synthSfx(kind) {
  if (sfxCache.has(kind)) return sfxCache.get(kind);
  let sig;

  if (kind === "intro") {
    const len = Math.floor(SAMPLE_RATE * 0.85);
    sig = new Float32Array(len);
    const notes = [
      [0.0, 392.0, 0.34],
      [0.10, 493.88, 0.34],
      [0.20, 587.33, 0.36],
      [0.30, 783.99, 0.40]
    ];
    for (const [st, f, amp] of notes) {
      const i0 = Math.floor(st * SAMPLE_RATE);
      for (let i = i0; i < len; i++) {
        const dt = (i - i0) / SAMPLE_RATE;
        const env = Math.min(1.0, dt / 0.012) * Math.exp(-dt * 4.2);
        sig[i] += amp * env * (
          0.72 * Math.sin(TWO_PI * f * dt) +
          0.22 * Math.sin(TWO_PI * f * 2.0 * dt) +
          0.06 * Math.sin(TWO_PI * f * 3.0 * dt)
        );
      }
    }
    for (let i = 0; i < len; i++) sig[i] *= 0.82;
  } else if (kind === "q_in") {
    const len = Math.floor(SAMPLE_RATE * 0.26);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.012) * Math.exp(-t * 13.0);
      const sweep = 420.0 + (170.0 * t) / 0.26;
      sig[i] = 0.56 * env * (
        0.65 * Math.sin(TWO_PI * sweep * t) +
        0.25 * Math.sin(TWO_PI * 659.25 * t) +
        0.10 * Math.sin(TWO_PI * sweep * 2.0 * t)
      );
    }
  } else if (kind === "opt_pop") {
    const len = Math.floor(SAMPLE_RATE * 0.14);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.006) * Math.exp(-t * 28.0);
      const freq = 580.0 + 280.0 * (1.0 - Math.exp(-t * 42.0));
      sig[i] = 0.54 * env * (
        0.72 * Math.sin(TWO_PI * freq * t) +
        0.28 * Math.sin(TWO_PI * freq * 2.0 * t)
      );
    }
  } else if (kind === "tick" || kind === "tock") {
    const baseF = kind === "tick" ? 1120.0 : 840.0;
    const len = Math.floor(SAMPLE_RATE * 0.09);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.0025) * Math.exp(-t * 48.0);
      sig[i] = 0.48 * env * (
        0.70 * Math.sin(TWO_PI * baseF * t) +
        0.30 * Math.sin(TWO_PI * baseF * 1.5 * t)
      );
    }
  } else if (kind === "ding") {
    const len = Math.floor(SAMPLE_RATE * 0.72);
    sig = new Float32Array(len);
    const notes = [
      [0.0, 587.33, 0.36],
      [0.045, 739.99, 0.34],
      [0.09, 880.0, 0.40],
      [0.14, 1174.66, 0.30]
    ];
    for (const [st, f, amp] of notes) {
      const i0 = Math.floor(st * SAMPLE_RATE);
      for (let i = i0; i < len; i++) {
        const dt = (i - i0) / SAMPLE_RATE;
        const env = Math.min(1.0, dt / 0.007) * Math.exp(-dt * 6.5);
        sig[i] += amp * env * (
          0.74 * Math.sin(TWO_PI * f * dt) +
          0.20 * Math.sin(TWO_PI * f * 2.0 * dt) +
          0.06 * Math.sin(TWO_PI * f * 3.0 * dt)
        );
      }
    }
    for (let i = 0; i < len; i++) sig[i] *= 0.84;
  } else if (kind === "lift") {
    const len = Math.floor(SAMPLE_RATE * 0.30);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.015) * Math.exp(-t * 10.0);
      sig[i] = 0.46 * env * (
        0.60 * Math.sin(TWO_PI * 523.25 * t) +
        0.30 * Math.sin(TWO_PI * 783.99 * t) +
        0.10 * Math.sin(TWO_PI * 1046.5 * t)
      );
    }
  } else if (kind === "outro") {
    const len = Math.floor(SAMPLE_RATE * 0.92);
    sig = new Float32Array(len);
    const notes = [
      [0.0, 523.25, 0.34],
      [0.12, 659.25, 0.36],
      [0.24, 783.99, 0.42]
    ];
    for (const [st, f, amp] of notes) {
      const i0 = Math.floor(st * SAMPLE_RATE);
      for (let i = i0; i < len; i++) {
        const dt = (i - i0) / SAMPLE_RATE;
        const env = Math.min(1.0, dt / 0.012) * Math.exp(-dt * 3.9);
        sig[i] += amp * env * (
          0.76 * Math.sin(TWO_PI * f * dt) +
          0.24 * Math.sin(TWO_PI * f * 2.0 * dt)
        );
      }
    }
    for (let i = 0; i < len; i++) sig[i] *= 0.82;
  } else {
    sig = new Float32Array(1);
  }

  sfxCache.set(kind, sig);
  return sig;
}

export function synthMusicTrack(totalSec, style = "calm_piano") {
  const nSamples = Math.ceil(totalSec * SAMPLE_RATE);
  const buf = new Float32Array(nSamples);
  if (style === "none" || nSamples <= 0) return buf;

  if (style === "focus_pulse") {
    const chords = [
      [293.66, 369.99, 440.00, 587.33],
      [246.94, 329.63, 392.00, 493.88],
      [196.00, 246.94, 293.66, 392.00],
      [220.00, 277.18, 329.63, 440.00]
    ];
    const barSec = 3.2;
    const nBars = Math.ceil(totalSec / barSec);
    for (let b = 0; b < nBars; b++) {
      const s0 = Math.floor(b * barSec * SAMPLE_RATE);
      const s1 = Math.min(nSamples, Math.floor((b + 1) * barSec * SAMPLE_RATE));
      if (s0 >= nSamples) break;
      const chord = chords[b % chords.length];
      const baseF = chord[0] * 0.5;
      for (let i = s0; i < s1; i++) {
        const t = (i - s0) / SAMPLE_RATE;
        let val = 0.22 * (
          0.78 * Math.sin(TWO_PI * baseF * t) +
          0.22 * Math.sin(TWO_PI * baseF * 2.0 * t)
        ) * Math.min(1.0, t / 0.14) * Math.exp(-t * 0.32);
        for (let step = 0; step < 8; step++) {
          const delay = step * 0.40;
          if (t >= delay) {
            const dt = t - delay;
            if (dt < 1.6) {
              const f = chord[step % chord.length];
              const env = Math.min(1.0, dt / 0.01) * Math.exp(-dt * 3.8);
              val += 0.30 * env * (
                0.72 * Math.sin(TWO_PI * f * dt) +
                0.22 * Math.sin(TWO_PI * f * 2.0 * dt) +
                0.06 * Math.sin(TWO_PI * f * 3.0 * dt)
              );
            }
          }
        }
        buf[i] += val;
      }
    }
  } else if (style === "study_lofi") {
    const chords = [
      [220.00, 261.63, 329.63, 392.00],
      [174.61, 220.00, 261.63, 329.63],
      [261.63, 329.63, 392.00, 493.88],
      [196.00, 246.94, 293.66, 369.99]
    ];
    const barSec = 4.4;
    const nBars = Math.ceil(totalSec / barSec);
    for (let b = 0; b < nBars; b++) {
      const s0 = Math.floor(b * barSec * SAMPLE_RATE);
      const s1 = Math.min(nSamples, Math.floor((b + 1) * barSec * SAMPLE_RATE));
      if (s0 >= nSamples) break;
      const chord = chords[b % chords.length];
      const baseF = chord[0] * 0.5;
      for (let i = s0; i < s1; i++) {
        const t = (i - s0) / SAMPLE_RATE;
        const lfo = 1.0 + 0.06 * Math.sin(TWO_PI * 1.8 * t);
        const env = Math.min(1.0, t / 0.30) * Math.exp(-t * 0.24);
        let val = 0.22 * env * (
          0.75 * Math.sin(TWO_PI * baseF * t) +
          0.25 * Math.sin(TWO_PI * baseF * 2.0 * t)
        );
        for (let c = 0; c < chord.length; c++) {
          const cf = chord[c];
          val += 0.22 * env * lfo * (
            0.78 * Math.sin(TWO_PI * cf * t) +
            0.22 * Math.sin(TWO_PI * cf * 2.0 * t)
          );
        }
        buf[i] += val;
      }
    }
  } else {
    // calm_piano
    const chords = [
      [261.63, 329.63, 392.00, 493.88],
      [220.00, 261.63, 329.63, 392.00],
      [174.61, 220.00, 261.63, 329.63],
      [196.00, 246.94, 293.66, 329.63]
    ];
    const barSec = 4.0;
    const nBars = Math.ceil(totalSec / barSec);
    for (let b = 0; b < nBars; b++) {
      const s0 = Math.floor(b * barSec * SAMPLE_RATE);
      const s1 = Math.min(nSamples, Math.floor((b + 1) * barSec * SAMPLE_RATE));
      if (s0 >= nSamples) break;
      const chord = chords[b % chords.length];
      const baseF = chord[0] * 0.5;
      for (let i = s0; i < s1; i++) {
        const t = (i - s0) / SAMPLE_RATE;
        const env = Math.min(1.0, t / 0.25) * Math.exp(-t * 0.34);
        let val = 0.24 * env * (
          0.78 * Math.sin(TWO_PI * baseF * t) +
          0.22 * Math.sin(TWO_PI * baseF * 2.0 * t)
        );
        for (let idxN = 0; idxN < chord.length; idxN++) {
          const delay = idxN * 0.14;
          if (t >= delay) {
            const dt = t - delay;
            const freq = chord[idxN];
            const nEnv = Math.min(1.0, dt / 0.045) * Math.exp(-dt * 0.52);
            val += 0.30 * nEnv * (
              0.72 * Math.sin(TWO_PI * freq * dt) +
              0.21 * Math.sin(TWO_PI * freq * 2.0 * dt) +
              0.07 * Math.sin(TWO_PI * freq * 3.0 * dt)
            );
          }
        }
        buf[i] += val;
      }
    }
  }

  // Gentle RMS-targeted warm leveling so music is clearly audible on phone speakers without clipping
  let sumSq = 0;
  for (let i = 0; i < nSamples; i++) sumSq += buf[i] * buf[i];
  const rms = Math.sqrt(sumSq / Math.max(1, nSamples));
  if (rms > 0.005) {
    const targetRms = 0.36;
    const gain = Math.min(3.2, targetRms / rms);
    for (let i = 0; i < nSamples; i++) {
      buf[i] = Math.tanh(buf[i] * gain) * 0.92;
    }
  }

  const fadeIn = Math.min(nSamples, Math.floor(Math.min(0.45, totalSec * 0.12) * SAMPLE_RATE));
  const fadeOut = Math.min(nSamples, Math.floor(Math.min(1.0, totalSec * 0.20) * SAMPLE_RATE));
  for (let i = 0; i < fadeIn; i++) buf[i] *= i / Math.max(1, fadeIn);
  for (let i = 0; i < fadeOut; i++) buf[nSamples - fadeOut + i] *= 1.0 - i / Math.max(1, fadeOut);
  return buf;
}

// =========================================================================
// PERSISTENT AUDIO ENGINE (iOS/Android/Desktop Unlock + WAV Playback + Safe Decode)
// =========================================================================

let sharedAudioCtx = null;
let sharedAudioEl = null;
let activeBlobUrl = null;
let activeSource = null;
let playbackToken = 0;
let audioElUnlocked = false;

// Tiny 48-byte valid silent 8kHz mono WAV (used solely to unlock HTMLAudioElement inside user gesture)
const SILENT_WAV_DATA_URI =
  "data:audio/wav;base64,UklGRigAAABXQVZFZm10IBIAAAABAAEARKwAAIhYAQACABAAAABkYXRhAgAAAAEA";

export function getSharedAudioContext() {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return null;
  if (!sharedAudioCtx || sharedAudioCtx.state === "closed") {
    // Never hardcode sampleRate here — let hardware pick native 48kHz / 44.1kHz
    sharedAudioCtx = new AudioCtx();
  }
  return sharedAudioCtx;
}

function getSharedAudioElement() {
  if (!sharedAudioEl) {
    const el = document.createElement("audio");
    el.setAttribute("playsinline", "");
    el.setAttribute("webkit-playsinline", "");
    el.preload = "auto";
    el.hidden = true;
    el.muted = false;
    el.volume = 1.0;
    if (document.body) document.body.appendChild(el);
    sharedAudioEl = el;
  }
  return sharedAudioEl;
}

/**
 * Call synchronously inside any user click/tap/keydown handler so browsers (especially
 * iOS Safari & mobile Chrome) keep audio unlocked even after async TTS/export awaits.
 */
export function unlockAudio({ primeElement = true } = {}) {
  try {
    const ctx = getSharedAudioContext();
    if (ctx) {
      if (ctx.state === "suspended") {
        ctx.resume().catch(() => {});
      }
      // 1-sample silent WebAudio pulse unlocks iOS Safari WebAudio graph
      const buf = ctx.createBuffer(1, 1, ctx.sampleRate);
      const src = ctx.createBufferSource();
      src.buffer = buf;
      src.connect(ctx.destination);
      src.start(0);
    }
  } catch (_) {}

  if (primeElement && !audioElUnlocked) {
    try {
      const el = getSharedAudioElement();
      if (el.paused && !activeBlobUrl) {
        const prevVol = el.volume;
        el.muted = true;
        el.src = SILENT_WAV_DATA_URI;
        const p = el.play();
        if (p && typeof p.then === "function") {
          p.then(() => {
            audioElUnlocked = true;
            // Only pause/reset if real playback hasn't taken over the element
            if (!activeBlobUrl) {
              el.pause();
              el.muted = false;
              el.volume = prevVol;
            }
          }).catch(() => {
            if (!activeBlobUrl) {
              el.muted = false;
              el.volume = prevVol;
            }
          });
        }
      }
    } catch (_) {}
  }
}

/**
 * Encodes a mono Float32Array PCM buffer into a standard 16-bit Stereo RIFF WAV Blob.
 * Playing via <audio> works through the media channel on iOS (even with hardware ringer muted).
 */
export function pcmToWavBlob(pcmFloat32, sampleRate = SAMPLE_RATE) {
  const numFrames = pcmFloat32?.length || 0;
  const numChannels = 2;
  const bytesPerSample = 2;
  const blockAlign = numChannels * bytesPerSample;
  const dataSize = numFrames * blockAlign;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset, str) => {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  };

  writeStr(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true); // PCM fmt chunk size
  view.setUint16(20, 1, true);  // AudioFormat = 1 (PCM)
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * blockAlign, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, 16, true); // BitsPerSample
  writeStr(36, "data");
  view.setUint32(40, dataSize, true);

  let pos = 44;
  for (let i = 0; i < numFrames; i++) {
    const s = Math.max(-1, Math.min(1, pcmFloat32[i] || 0));
    const sample16 = s < 0 ? Math.round(s * 32768) : Math.round(s * 32767);
    view.setInt16(pos, sample16, true);
    view.setInt16(pos + 2, sample16, true);
    pos += 4;
  }

  return new Blob([buffer], { type: "audio/wav" });
}

function resampleLinearMono(input, fromRate, toRate) {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate;
  const outLen = Math.max(1, Math.ceil(input.length / ratio));
  const out = new Float32Array(outLen);
  for (let i = 0; i < outLen; i++) {
    const idx = i * ratio;
    const i0 = Math.floor(idx);
    const i1 = Math.min(input.length - 1, i0 + 1);
    const frac = idx - i0;
    out[i] = input[i0] * (1 - frac) + input[i1] * frac;
  }
  return out;
}

/**
 * Safari/iOS-safe audio decoder (never creates a 1-sample OfflineAudioContext).
 * Decodes any MP3/WAV/OGG/M4A/WebM ArrayBuffer into mono 44100 Hz Float32Array + duration.
 */
export async function decodeAudioDataSafe(arrayBuffer) {
  if (!arrayBuffer || arrayBuffer.byteLength === 0) {
    throw new Error("ملف الصوت فارغ");
  }

  const copy = arrayBuffer.slice(0);
  const OfflineCtx = window.OfflineAudioContext || window.webkitOfflineAudioContext;
  const decoderCtx =
    getSharedAudioContext() ||
    (OfflineCtx ? new OfflineCtx(1, SAMPLE_RATE, SAMPLE_RATE) : null);

  if (!decoderCtx) {
    throw new Error("المتصفح لا يدعم فك ترميز الصوت");
  }

  const decoded = await new Promise((resolve, reject) => {
    let settled = false;
    const ok = (buf) => { if (!settled) { settled = true; resolve(buf); } };
    const fail = (err) => { if (!settled) { settled = true; reject(err || new Error("تعذر فك ترميز ملف الصوت")); } };
    try {
      const maybePromise = decoderCtx.decodeAudioData(copy, ok, fail);
      if (maybePromise && typeof maybePromise.then === "function") {
        maybePromise.then(ok, fail);
      }
    } catch (err) {
      fail(err);
    }
  });

  const targetLen = Math.max(1, Math.ceil(decoded.duration * SAMPLE_RATE));

  // Preferred high-quality resample via OfflineAudioContext
  if (OfflineCtx) {
    try {
      const resampler = new OfflineCtx(1, targetLen, SAMPLE_RATE);
      const src = resampler.createBufferSource();
      src.buffer = decoded;
      src.connect(resampler.destination);
      src.start(0);
      const rendered = await resampler.startRendering();
      return {
        pcm: new Float32Array(rendered.getChannelData(0)),
        duration: rendered.duration
      };
    } catch (_) {
      // Fall through to pure-JS downmix & linear resample
    }
  }

  // Fallback downmix + linear resample
  const chCount = Math.max(1, decoded.numberOfChannels || 1);
  const mono = new Float32Array(decoded.length);
  for (let c = 0; c < chCount; c++) {
    const ch = decoded.getChannelData(c);
    for (let i = 0; i < decoded.length; i++) mono[i] += ch[i] / chCount;
  }
  const resampled = resampleLinearMono(mono, decoded.sampleRate, SAMPLE_RATE);
  return {
    pcm: resampled,
    duration: resampled.length / SAMPLE_RATE
  };
}

/**
 * Decodes an uploaded Audio File into a mono Float32Array at SAMPLE_RATE (44100 Hz)
 */
export async function decodeCustomMusicFile(file) {
  if (!file) return null;
  const arrBuf = await file.arrayBuffer();
  const { pcm } = await decodeAudioDataSafe(arrBuf);
  return pcm;
}

/**
 * Builds the full mixed mono Float32Array soundtrack (music + SFX + voiceover with smooth auto-ducking)
 */
export function buildFullSoundtrack({
  totalSec,
  sfxEvents = [],
  voiceEvents = [],
  musicVol = 0.35,
  sfxVol = 0.65,
  voiceVol = 1.0,
  autoDucking = true,
  musicStyle = "calm_piano",
  customMusicPcm = null
}) {
  const nSamples = Math.ceil((totalSec + 0.15) * SAMPLE_RATE);
  const mix = new Float32Array(nSamples);

  // Build smooth auto-ducking envelope for background music whenever narrator speaks
  let duckEnv = null;
  if (autoDucking && voiceEvents && voiceEvents.length > 0 && voiceVol > 0.01) {
    duckEnv = new Float32Array(nSamples);
    duckEnv.fill(1.0);
    const rampDown = Math.floor(0.18 * SAMPLE_RATE);
    const rampUp = Math.floor(0.32 * SAMPLE_RATE);
    const duckFloor = 0.20;

    for (const [tSec, pcm] of voiceEvents) {
      if (!pcm || !pcm.length) continue;
      const start = Math.max(0, Math.round(tSec * SAMPLE_RATE));
      const end = Math.min(nSamples, start + pcm.length);

      const preStart = Math.max(0, start - rampDown);
      for (let i = preStart; i < start; i++) {
        const p = (i - preStart) / Math.max(1, start - preStart);
        const g = 1.0 - (1.0 - duckFloor) * p;
        if (g < duckEnv[i]) duckEnv[i] = g;
      }
      for (let i = start; i < end; i++) {
        duckEnv[i] = duckFloor;
      }
      const postEnd = Math.min(nSamples, end + rampUp);
      for (let i = end; i < postEnd; i++) {
        const p = (i - end) / Math.max(1, postEnd - end);
        const g = duckFloor + (1.0 - duckFloor) * p;
        if (g < duckEnv[i]) duckEnv[i] = g;
      }
    }
  }

  if (musicVol > 0.005 && (musicStyle !== "none" || (customMusicPcm && customMusicPcm.length > 0))) {
    if (customMusicPcm && customMusicPcm.length > 0) {
      const srcLen = customMusicPcm.length;
      const gain = musicVol * 0.90;
      const fi = Math.min(nSamples, Math.floor(Math.min(0.6, totalSec * 0.15) * SAMPLE_RATE));
      const fo = Math.min(nSamples, Math.floor(Math.min(1.2, totalSec * 0.22) * SAMPLE_RATE));
      for (let i = 0; i < nSamples; i++) {
        let env = 1.0;
        if (i < fi) env *= i / Math.max(1, fi);
        if (i >= nSamples - fo) env *= (nSamples - i) / Math.max(1, fo);
        if (duckEnv) env *= duckEnv[i];
        mix[i] += customMusicPcm[i % srcLen] * gain * env;
      }
    } else if (musicStyle !== "none") {
      const music = synthMusicTrack(totalSec + 0.15, musicStyle);
      const gain = musicVol * 1.25;
      const take = Math.min(nSamples, music.length);
      for (let i = 0; i < take; i++) {
        const d = duckEnv ? duckEnv[i] : 1.0;
        mix[i] += music[i] * gain * d;
      }
    }
  }

  if (sfxVol > 0.005) {
    const sfxGain = sfxVol * 1.25;
    for (const [tSec, kind] of sfxEvents) {
      const arr = synthSfx(kind);
      const pos = Math.round(tSec * SAMPLE_RATE);
      if (pos >= 0 && pos < nSamples) {
        const end = Math.min(nSamples, pos + arr.length);
        for (let i = pos; i < end; i++) {
          mix[i] += arr[i - pos] * sfxGain;
        }
      }
    }
  }

  if (voiceEvents && voiceEvents.length > 0 && voiceVol > 0.005) {
    for (const [tSec, pcm] of voiceEvents) {
      if (!pcm || !pcm.length) continue;
      // Gently boost quiet mic recordings / TTS clips so voiceover is always crystal clear
      let peak = 0;
      for (let i = 0; i < pcm.length; i++) {
        const a = Math.abs(pcm[i]);
        if (a > peak) peak = a;
      }
      const norm = peak > 0.004 ? Math.min(2.8, 0.88 / peak) : 1.0;
      const vGain = voiceVol * 1.05 * norm;

      const pos = Math.round(tSec * SAMPLE_RATE);
      if (pos >= 0 && pos < nSamples) {
        const end = Math.min(nSamples, pos + pcm.length);
        for (let i = pos; i < end; i++) {
          mix[i] += pcm[i - pos] * vGain;
        }
      }
    }
  }

  for (let i = 0; i < nSamples; i++) {
    const v = Math.tanh(mix[i] * 1.05);
    mix[i] = Math.max(-0.98, Math.min(0.98, v));
  }
  return mix;
}

/**
 * Stops any active preview audio (HTMLAudioElement or WebAudio fallback) without closing the shared AudioContext.
 */
export function stopPreviewAudio() {
  playbackToken++;

  if (activeSource) {
    try { activeSource.onended = null; } catch (_) {}
    try { activeSource.stop(); } catch (_) {}
    try { activeSource.disconnect(); } catch (_) {}
    activeSource = null;
  }

  if (sharedAudioEl) {
    sharedAudioEl.onended = null;
    sharedAudioEl.onerror = null;
    try { sharedAudioEl.pause(); } catch (_) {}
  }

  if (activeBlobUrl) {
    try { URL.revokeObjectURL(activeBlobUrl); } catch (_) {}
    activeBlobUrl = null;
  }
}

async function playViaWebAudio(pcmFloat32, token, onEnded) {
  const ctx = getSharedAudioContext();
  if (!ctx || token !== playbackToken) return false;
  try {
    if (ctx.state === "suspended") {
      await ctx.resume();
    }
    if (token !== playbackToken) return false;
    const audioBuf = ctx.createBuffer(2, pcmFloat32.length, SAMPLE_RATE);
    audioBuf.getChannelData(0).set(pcmFloat32);
    audioBuf.getChannelData(1).set(pcmFloat32);
    const src = ctx.createBufferSource();
    src.buffer = audioBuf;
    src.connect(ctx.destination);
    src.onended = () => {
      if (activeSource === src) {
        activeSource = null;
        if (token === playbackToken && onEnded) onEnded();
      }
    };
    activeSource = src;
    src.start(0);
    return true;
  } catch (_) {
    return false;
  }
}

/**
 * Plays a PCM soundtrack preview cleanly across iOS, Android, and Desktop browsers.
 * Primary path: 16-bit WAV via persistent <audio> element (audible on iPhone even in silent mode).
 * Automatic fallback: persistent resumed AudioContext.
 */
export function playPcmBuffer(pcmFloat32, onEnded) {
  stopPreviewAudio();
  if (!pcmFloat32 || !pcmFloat32.length) {
    if (onEnded) onEnded();
    return Promise.resolve(false);
  }

  const token = playbackToken;

  // Ensure shared AudioContext is also resumed inside this call stack
  try {
    const ctx = getSharedAudioContext();
    if (ctx && ctx.state === "suspended") ctx.resume().catch(() => {});
  } catch (_) {}

  try {
    const wavBlob = pcmToWavBlob(pcmFloat32, SAMPLE_RATE);
    const blobUrl = URL.createObjectURL(wavBlob);
    activeBlobUrl = blobUrl;

    const el = getSharedAudioElement();
    el.muted = false;
    el.volume = 1.0;
    el.src = blobUrl;
    el.currentTime = 0;

    el.onended = () => {
      if (token !== playbackToken) return;
      if (activeBlobUrl === blobUrl) {
        try { URL.revokeObjectURL(blobUrl); } catch (_) {}
        activeBlobUrl = null;
      }
      if (onEnded) onEnded();
    };

    el.onerror = () => {
      if (token !== playbackToken) return;
      playViaWebAudio(pcmFloat32, token, onEnded);
    };

    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === "function") {
      return playPromise.then(() => {
        audioElUnlocked = true;
        return true;
      }).catch(() => {
        if (token !== playbackToken) return false;
        return playViaWebAudio(pcmFloat32, token, onEnded);
      });
    }
    audioElUnlocked = true;
    return Promise.resolve(true);
  } catch (_) {
    return playViaWebAudio(pcmFloat32, token, onEnded);
  }
}
