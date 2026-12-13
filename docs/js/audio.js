// Pure-JS Soundtrack & SFX Synthesizer (matches ultra_silent_engine.py) + Custom Music Mixer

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
      [0.0, 392.0, 0.22],
      [0.10, 493.88, 0.22],
      [0.20, 587.33, 0.24],
      [0.30, 783.99, 0.26]
    ];
    for (const [st, f, amp] of notes) {
      const i0 = Math.floor(st * SAMPLE_RATE);
      for (let i = i0; i < len; i++) {
        const dt = (i - i0) / SAMPLE_RATE;
        const env = Math.min(1.0, dt / 0.015) * Math.exp(-dt * 4.5);
        sig[i] += amp * env * (0.8 * Math.sin(TWO_PI * f * dt) + 0.2 * Math.sin(TWO_PI * f * 2.0 * dt));
      }
    }
    for (let i = 0; i < len; i++) sig[i] *= 0.72;
  } else if (kind === "q_in") {
    const len = Math.floor(SAMPLE_RATE * 0.24);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.015) * Math.exp(-t * 14.0);
      sig[i] = 0.28 * env * (0.7 * Math.sin(TWO_PI * (392.0 + (130.0 * t) / 0.24) * t) + 0.3 * Math.sin(TWO_PI * 587.33 * t));
    }
  } else if (kind === "opt_pop") {
    const len = Math.floor(SAMPLE_RATE * 0.13);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.008) * Math.exp(-t * 32.0);
      const freq = 540.0 + 260.0 * (1.0 - Math.exp(-t * 42.0));
      sig[i] = 0.28 * env * (0.78 * Math.sin(TWO_PI * freq * t) + 0.22 * Math.sin(TWO_PI * freq * 2.0 * t));
    }
  } else if (kind === "tick" || kind === "tock") {
    const baseF = kind === "tick" ? 1040.0 : 790.0;
    const len = Math.floor(SAMPLE_RATE * 0.08);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.003) * Math.exp(-t * 55.0);
      sig[i] = 0.22 * env * (0.75 * Math.sin(TWO_PI * baseF * t) + 0.25 * Math.sin(TWO_PI * baseF * 1.45 * t));
    }
  } else if (kind === "ding") {
    const len = Math.floor(SAMPLE_RATE * 0.65);
    sig = new Float32Array(len);
    const notes = [
      [0.0, 587.33, 0.24],
      [0.045, 739.99, 0.22],
      [0.09, 880.0, 0.26],
      [0.14, 1174.66, 0.18]
    ];
    for (const [st, f, amp] of notes) {
      const i0 = Math.floor(st * SAMPLE_RATE);
      for (let i = i0; i < len; i++) {
        const dt = (i - i0) / SAMPLE_RATE;
        const env = Math.min(1.0, dt / 0.008) * Math.exp(-dt * 7.2);
        sig[i] += amp * env * (0.8 * Math.sin(TWO_PI * f * dt) + 0.2 * Math.sin(TWO_PI * f * 2.0 * dt));
      }
    }
    for (let i = 0; i < len; i++) sig[i] *= 0.72;
  } else if (kind === "lift") {
    const len = Math.floor(SAMPLE_RATE * 0.28);
    sig = new Float32Array(len);
    for (let i = 0; i < len; i++) {
      const t = i / SAMPLE_RATE;
      const env = Math.min(1.0, t / 0.02) * Math.exp(-t * 11.0);
      sig[i] = 0.22 * env * (0.65 * Math.sin(TWO_PI * 523.25 * t) + 0.35 * Math.sin(TWO_PI * 783.99 * t));
    }
  } else if (kind === "outro") {
    const len = Math.floor(SAMPLE_RATE * 0.90);
    sig = new Float32Array(len);
    const notes = [
      [0.0, 523.25, 0.22],
      [0.12, 659.25, 0.22],
      [0.24, 783.99, 0.26]
    ];
    for (const [st, f, amp] of notes) {
      const i0 = Math.floor(st * SAMPLE_RATE);
      for (let i = i0; i < len; i++) {
        const dt = (i - i0) / SAMPLE_RATE;
        const env = Math.min(1.0, dt / 0.015) * Math.exp(-dt * 4.2);
        sig[i] += amp * env * Math.sin(TWO_PI * f * dt);
      }
    }
    for (let i = 0; i < len; i++) sig[i] *= 0.72;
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
        let val = 0.10 * Math.sin(TWO_PI * baseF * t) * Math.min(1.0, t / 0.2) * Math.exp(-t * 0.35);
        for (let step = 0; step < 8; step++) {
          const delay = step * 0.40;
          if (t >= delay) {
            const dt = t - delay;
            if (dt < 1.6) {
              const f = chord[step % chord.length];
              const env = Math.min(1.0, dt / 0.012) * Math.exp(-dt * 4.2);
              val += 0.14 * env * (0.85 * Math.sin(TWO_PI * f * dt) + 0.15 * Math.sin(TWO_PI * f * 2.0 * dt));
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
        const env = Math.min(1.0, t / 0.55) * Math.exp(-t * 0.28);
        let val = 0.11 * env * Math.sin(TWO_PI * baseF * t);
        for (let c = 0; c < chord.length; c++) {
          val += 0.14 * env * lfo * Math.sin(TWO_PI * chord[c] * t);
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
        const env = Math.min(1.0, t / 0.45) * Math.exp(-t * 0.38);
        let val = 0.12 * env * Math.sin(TWO_PI * baseF * t);
        for (let idxN = 0; idxN < chord.length; idxN++) {
          const delay = idxN * 0.14;
          if (t >= delay) {
            const dt = t - delay;
            const freq = chord[idxN];
            const nEnv = Math.min(1.0, dt / 0.08) * Math.exp(-dt * 0.55);
            val += 0.18 * nEnv * (0.85 * Math.sin(TWO_PI * freq * dt) + 0.15 * Math.sin(TWO_PI * freq * 2.0 * dt));
          }
        }
        buf[i] += val;
      }
    }
  }

  const fadeIn = Math.min(nSamples, Math.floor(1.0 * SAMPLE_RATE));
  const fadeOut = Math.min(nSamples, Math.floor(1.6 * SAMPLE_RATE));
  for (let i = 0; i < fadeIn; i++) buf[i] *= i / fadeIn;
  for (let i = 0; i < fadeOut; i++) buf[nSamples - fadeOut + i] *= 1.0 - i / fadeOut;
  return buf;
}

/**
 * Decodes an uploaded Audio File into a mono Float32Array at SAMPLE_RATE (44100 Hz)
 */
export async function decodeCustomMusicFile(file) {
  if (!file) return null;
  const arrBuf = await file.arrayBuffer();
  const offlineCtx = new OfflineAudioContext(1, 1, SAMPLE_RATE);
  const decoded = await offlineCtx.decodeAudioData(arrBuf.slice(0));
  const targetLen = Math.ceil(decoded.duration * SAMPLE_RATE);
  const resampler = new OfflineAudioContext(1, Math.max(1, targetLen), SAMPLE_RATE);
  const src = resampler.createBufferSource();
  src.buffer = decoded;
  src.connect(resampler.destination);
  src.start(0);
  const rendered = await resampler.startRendering();
  return rendered.getChannelData(0);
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
    const duckFloor = 0.22;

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

  if (musicVol > 0.005 && musicStyle !== "none") {
    if (customMusicPcm && customMusicPcm.length > 0) {
      const srcLen = customMusicPcm.length;
      const gain = musicVol * 0.45;
      const fi = Math.min(nSamples, Math.floor(1.0 * SAMPLE_RATE));
      const fo = Math.min(nSamples, Math.floor(1.5 * SAMPLE_RATE));
      for (let i = 0; i < nSamples; i++) {
        let env = 1.0;
        if (i < fi) env *= i / fi;
        if (i >= nSamples - fo) env *= (nSamples - i) / fo;
        if (duckEnv) env *= duckEnv[i];
        mix[i] += customMusicPcm[i % srcLen] * gain * env;
      }
    } else {
      const music = synthMusicTrack(totalSec + 0.15, musicStyle);
      const gain = musicVol * 0.78;
      const take = Math.min(nSamples, music.length);
      for (let i = 0; i < take; i++) {
        const d = duckEnv ? duckEnv[i] : 1.0;
        mix[i] += music[i] * gain * d;
      }
    }
  }

  if (sfxVol > 0.005) {
    for (const [tSec, kind] of sfxEvents) {
      const arr = synthSfx(kind);
      const pos = Math.round(tSec * SAMPLE_RATE);
      if (pos >= 0 && pos < nSamples) {
        const end = Math.min(nSamples, pos + arr.length);
        for (let i = pos; i < end; i++) {
          mix[i] += arr[i - pos] * sfxVol;
        }
      }
    }
  }

  if (voiceEvents && voiceEvents.length > 0 && voiceVol > 0.005) {
    const vGain = voiceVol * 0.96;
    for (const [tSec, pcm] of voiceEvents) {
      if (!pcm || !pcm.length) continue;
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
    const v = Math.tanh(mix[i] * 0.92);
    mix[i] = Math.max(-1.0, Math.min(1.0, v));
  }
  return mix;
}

/**
 * Plays a short audio preview (for testing music styles or playing live animated preview)
 */
let activeAudioCtx = null;
let activeSource = null;

export function stopPreviewAudio() {
  if (activeSource) {
    try { activeSource.stop(); } catch (_) {}
    activeSource = null;
  }
  if (activeAudioCtx) {
    try { activeAudioCtx.close(); } catch (_) {}
    activeAudioCtx = null;
  }
}

export function playPcmBuffer(pcmFloat32, onEnded) {
  stopPreviewAudio();
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) return;
  const ctx = new AudioCtx({ sampleRate: SAMPLE_RATE });
  activeAudioCtx = ctx;
  const audioBuf = ctx.createBuffer(2, pcmFloat32.length, SAMPLE_RATE);
  audioBuf.getChannelData(0).set(pcmFloat32);
  audioBuf.getChannelData(1).set(pcmFloat32);
  const src = ctx.createBufferSource();
  src.buffer = audioBuf;
  src.connect(ctx.destination);
  src.onended = () => {
    if (activeSource === src) {
      activeSource = null;
      if (onEnded) onEnded();
    }
  };
  activeSource = src;
  src.start();
}
