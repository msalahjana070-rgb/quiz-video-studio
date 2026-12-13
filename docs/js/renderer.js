// High-DPI Canvas 2D Video Frame Renderer — Studio v2
// Features:
//  - Smart Max-Fit Binary-Search Typography Engine: ALWAYS renders text at the largest
//    possible legible size for every screen & aspect ratio while guaranteeing zero
//    vertical or horizontal overflow/clipping.
//  - True RTL Arabic + strict LTR Chemistry/Math isolation (with safe LTR multi-line wrapping).
//  - Keyword highlight pills, 8 broadcast-grade themes, Lift & Classic modes, 3-Card layout,
//    timers, animated background patterns, intro/outro splash auto-fit, watermark, diagrams & transitions.

import { tokenizeRichText } from "./parser.js";

export const SIZE_DIMS = {
  "1280x720": [1280, 720],
  "1920x1080": [1920, 1080],
  "720x1280": [720, 1280],
  "1080x1920": [1080, 1920],
  "1080x1080": [1080, 1080]
};

export const THEMES = {
  chemistry_dark: {
    bg: "#040917", bg2: "#0C1D3E", accent: "#38BDF8", text: "#F8FAFC",
    opt_bg: "#0F1F44", opt_border: "#25416E", correct_bg: "#0D7A54",
    correct_border: "#34D399", exp_bg: "#0B1836", exp_border: "#FBBF24",
    muted: "#93C5FD", badge_text: "#040917", is_light: false
  },
  navy_gold: {
    bg: "#0F172A", bg2: "#162440", accent: "#E6B84C", text: "#F8FAFC",
    opt_bg: "#1E293B", opt_border: "#334155", correct_bg: "#1E7A48",
    correct_border: "#5AD47A", exp_bg: "#111B2E", exp_border: "#334155",
    muted: "#94A3B8", badge_text: "#0F172A", is_light: false
  },
  emerald_lab: {
    bg: "#051B19", bg2: "#0B2E2B", accent: "#34D399", text: "#F0FDFA",
    opt_bg: "#0E3532", opt_border: "#1D5E57", correct_bg: "#059669",
    correct_border: "#6EE7B7", exp_bg: "#082724", exp_border: "#1D5E57",
    muted: "#99F6E4", badge_text: "#04201C", is_light: false
  },
  cobalt_studio: {
    bg: "#0A1428", bg2: "#102347", accent: "#38BDF8", text: "#F8FAFC",
    opt_bg: "#132442", opt_border: "#25416E", correct_bg: "#0D8A5A",
    correct_border: "#4ADE80", exp_bg: "#0E1C36", exp_border: "#25416E",
    muted: "#93C5FD", badge_text: "#081426", is_light: false
  },
  chalkboard_pro: {
    bg: "#13201B", bg2: "#1C2E27", accent: "#F4C452", text: "#F7FBF8",
    opt_bg: "#1C3029", opt_border: "#2E4C41", correct_bg: "#237A4B",
    correct_border: "#6EE7B7", exp_bg: "#162620", exp_border: "#2E4C41",
    muted: "#A7C4B8", badge_text: "#112019", is_light: false
  },
  obsidian_gold: {
    bg: "#0B0D11", bg2: "#151922", accent: "#F59E0B", text: "#F9FAFB",
    opt_bg: "#191E28", opt_border: "#2E3646", correct_bg: "#166534",
    correct_border: "#4ADE80", exp_bg: "#12161E", exp_border: "#2E3646",
    muted: "#9CA3AF", badge_text: "#0B0D11", is_light: false
  },
  royal_purple: {
    bg: "#140E26", bg2: "#1F163A", accent: "#C084FC", text: "#FAF5FF",
    opt_bg: "#231942", opt_border: "#44337A", correct_bg: "#15803D",
    correct_border: "#4ADE80", exp_bg: "#1A1233", exp_border: "#44337A",
    muted: "#C4B5FD", badge_text: "#140E26", is_light: false
  },
  warm_editorial: {
    bg: "#F7F4EE", bg2: "#FFFDF9", accent: "#0F766E", text: "#14191F",
    opt_bg: "#FFFFFF", opt_border: "#DCD5C7", correct_bg: "#15803D",
    correct_border: "#22C55E", exp_bg: "#FFFFFF", exp_border: "#DCD5C7",
    muted: "#57606A", badge_text: "#FFFFFF", is_light: true
  },
  daylight_white: {
    bg: "#F1F5F9", bg2: "#FFFFFF", accent: "#D97706", text: "#0F172A",
    opt_bg: "#FFFFFF", opt_border: "#CBD5E1", correct_bg: "#15803D",
    correct_border: "#22C55E", exp_bg: "#FFFFFF", exp_border: "#CBD5E1",
    muted: "#475569", badge_text: "#FFFFFF", is_light: true
  }
};

const KW_STYLES_DARK = {
  "kw-precip": { bg: "rgba(56, 189, 248, 0.22)", fg: "#7DD3FC" },
  "kw-inc": { bg: "rgba(52, 211, 153, 0.22)", fg: "#6EE7B7" },
  "kw-dec": { bg: "rgba(251, 113, 133, 0.22)", fg: "#FDA4AF" },
  "kw-proc": { bg: "rgba(251, 191, 36, 0.22)", fg: "#FDE047" }
};

const KW_STYLES_LIGHT = {
  "kw-precip": { bg: "#E0F2FE", fg: "#0369A1" },
  "kw-inc": { bg: "#D1FAE5", fg: "#047857" },
  "kw-dec": { bg: "#FFE4E6", fg: "#BE123C" },
  "kw-proc": { bg: "#FEF3C7", fg: "#B45309" }
};

export function resolveColors(cfg) {
  const base = { ...(THEMES[cfg.theme] || THEMES.navy_gold) };
  if (cfg.useCustomColors) {
    if (cfg.customBg) base.bg = cfg.customBg;
    if (cfg.customAccent) base.accent = cfg.customAccent;
    if (cfg.customText) base.text = cfg.customText;
    if (cfg.customCorrectBg) base.correct_bg = cfg.customCorrectBg;
    if (cfg.customOptBg) base.opt_bg = cfg.customOptBg;
    base.bg2 = base.bg;
    base.exp_bg = base.opt_bg;
    base.is_light = isLightHex(base.bg);
    base.badge_text = isLightHex(base.accent) ? "#0F172A" : "#FFFFFF";
  }
  return base;
}

function isLightHex(hex) {
  const m = String(hex || "").replace("#", "");
  if (m.length !== 6) return false;
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return (0.299 * r + 0.587 * g + 0.114 * b) > 155;
}

function hexToRgba(hex, alpha) {
  const m = String(hex || "#E6B84C").replace("#", "");
  if (m.length !== 6) return `rgba(230, 184, 76, ${alpha})`;
  const r = parseInt(m.slice(0, 2), 16);
  const g = parseInt(m.slice(2, 4), 16);
  const b = parseInt(m.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function clamp(v, lo, hi) {
  return Math.max(lo, Math.min(hi, v));
}

function roundRectPath(ctx, x, y, w, h, r) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

function fontStr(weight, sizePx, fontFamily) {
  return `${weight} ${Math.round(sizePx)}px '${fontFamily}', 'Cairo', 'Noto Sans Arabic', sans-serif`;
}

/**
 * Splits a long LTR chemistry/math expression into strictly LTR-ordered sub-chunks
 * that each fit within `maxWidth` so wrapping never reverses equation direction.
 */
function splitLongChemLtr(ctx, text, maxWidth, chemPadX) {
  const tokens = text.split(/(\s+)/).filter(Boolean);
  const chunks = [];
  let cur = "";
  let anyOverflow = false;

  for (const tok of tokens) {
    const candidate = cur ? cur + tok : tok.trimStart();
    if (!candidate) continue;
    const candW = ctx.measureText(candidate).width + chemPadX * 2;
    if (candW <= maxWidth || !cur) {
      cur = candidate;
    } else {
      const trimmed = cur.trimEnd();
      if (trimmed) {
        const w = ctx.measureText(trimmed).width + chemPadX * 2;
        if (w > maxWidth) anyOverflow = true;
        chunks.push({ text: trimmed, width: w });
      }
      cur = tok.trimStart();
    }
  }
  const tail = cur.trimEnd();
  if (tail) {
    const w = ctx.measureText(tail).width + chemPadX * 2;
    if (w > maxWidth) anyOverflow = true;
    chunks.push({ text: tail, width: w });
  }
  return { chunks, anyOverflow };
}

/**
 * Breaks rich text into wrapped visual lines for RTL Canvas rendering.
 * Returns { lines, overflowX } where overflowX is true if any unbreakable atom
 * exceeds maxWidth (allowing binary search to guarantee zero horizontal clipping).
 */
function layoutRichParagraphs(ctx, text, {
  maxWidth,
  fontSize,
  fontWeight = 700,
  fontFamily = "Cairo",
  highlightKw = false,
  prefixLabel = ""
}) {
  const paragraphs = tokenizeRichText(text, highlightKw);
  const lines = [];
  let overflowX = false;

  ctx.font = fontStr(fontWeight, fontSize, fontFamily);
  const spaceW = ctx.measureText(" ").width;

  const kwPadX = Math.max(5, Math.round(fontSize * 0.24));
  const chemPadX = Math.max(2, Math.round(fontSize * 0.10));

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const runs = paragraphs[pIdx];
    const atoms = [];

    if (pIdx === 0 && prefixLabel) {
      ctx.font = fontStr(900, fontSize, fontFamily);
      const pw = ctx.measureText(prefixLabel).width + spaceW * 0.65;
      if (pw > maxWidth) overflowX = true;
      atoms.push({
        kind: "label",
        text: prefixLabel,
        width: pw,
        weight: 900
      });
    }

    for (const run of runs) {
      if (run.kind === "chem") {
        ctx.font = fontStr(800, fontSize, fontFamily);
        const rawW = ctx.measureText(run.text).width;
        if (rawW + chemPadX * 2 > maxWidth) {
          if (/\s/.test(run.text)) {
            const { chunks, anyOverflow } = splitLongChemLtr(ctx, run.text, maxWidth, chemPadX);
            if (anyOverflow) overflowX = true;
            chunks.forEach((ch, ci) => {
              atoms.push({
                kind: "chem",
                text: ch.text,
                width: ch.width,
                padX: chemPadX,
                weight: 800,
                forceNewLine: ci > 0
              });
            });
          } else {
            overflowX = true;
            atoms.push({
              kind: "chem",
              text: run.text,
              width: rawW + chemPadX * 2,
              padX: chemPadX,
              weight: 800
            });
          }
        } else {
          atoms.push({
            kind: "chem",
            text: run.text,
            width: rawW + chemPadX * 2,
            padX: chemPadX,
            weight: 800
          });
        }
      } else if (run.kind === "kw") {
        ctx.font = fontStr(900, fontSize, fontFamily);
        const rawW = ctx.measureText(run.text).width;
        const kwW = rawW + kwPadX * 2;
        if (kwW > maxWidth) overflowX = true;
        atoms.push({
          kind: "kw",
          text: run.text,
          kwClass: run.kwClass,
          width: kwW,
          padX: kwPadX,
          weight: 900
        });
      } else {
        ctx.font = fontStr(fontWeight, fontSize, fontFamily);
        const pieces = run.text.split(/(\s+)/);
        for (const piece of pieces) {
          if (!piece) continue;
          if (/^\s+$/.test(piece)) {
            atoms.push({ kind: "space", text: " ", width: spaceW });
          } else {
            const w = ctx.measureText(piece).width;
            if (w > maxWidth) overflowX = true;
            atoms.push({
              kind: "text",
              text: piece,
              width: w,
              weight: fontWeight
            });
          }
        }
      }
    }

    let curLine = [];
    let curW = 0;

    const flushLine = () => {
      while (curLine.length && curLine[curLine.length - 1].kind === "space") {
        curW -= curLine.pop().width;
      }
      if (curLine.length) {
        lines.push({ atoms: curLine, width: curW });
      }
      curLine = [];
      curW = 0;
    };

    for (const atom of atoms) {
      if (atom.kind === "space" && curLine.length === 0) continue;
      if (atom.forceNewLine && curLine.length > 0) {
        flushLine();
      } else if (curW + atom.width > maxWidth && curLine.length > 0 && atom.kind !== "space") {
        flushLine();
      }
      if (atom.kind === "space" && curLine.length === 0) continue;
      curLine.push(atom);
      curW += atom.width;
    }
    flushLine();
  }

  return { lines, overflowX };
}

/**
 * Draws laid-out RTL lines starting at (xRight, yTop).
 */
function drawRichLines(ctx, lines, {
  xRight,
  yTop,
  fontSize,
  lineHeightPx,
  fontFamily,
  textColor,
  accentColor,
  isLight,
  forceWhite = false,
  alignCenter = false,
  centerX = 0,
  maxLineWidth = 0
}) {
  const kwPalette = isLight ? KW_STYLES_LIGHT : KW_STYLES_DARK;
  ctx.textBaseline = "middle";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cy = yTop + i * lineHeightPx + lineHeightPx * 0.5;
    const compress = (maxLineWidth > 0 && line.width > maxLineWidth)
      ? (maxLineWidth / line.width)
      : 1.0;

    ctx.save();
    if (compress < 1.0) {
      const pivotX = alignCenter ? centerX : xRight;
      ctx.translate(pivotX, cy);
      ctx.scale(compress, 1);
      ctx.translate(-pivotX, -cy);
    }

    let cursorX = alignCenter ? centerX + line.width / 2 : xRight;

    for (const atom of line.atoms) {
      if (atom.kind === "space") {
        cursorX -= atom.width;
        continue;
      }

      if (atom.kind === "label") {
        ctx.font = fontStr(900, fontSize, fontFamily);
        ctx.direction = "rtl";
        ctx.textAlign = "right";
        ctx.fillStyle = forceWhite ? "#FFFFFF" : accentColor;
        ctx.fillText(atom.text, cursorX, cy);
        cursorX -= atom.width;
      } else if (atom.kind === "chem") {
        ctx.font = fontStr(800, fontSize, fontFamily);
        ctx.direction = "ltr";
        ctx.textAlign = "left";
        ctx.fillStyle = forceWhite ? "#FFFFFF" : textColor;
        ctx.fillText(atom.text, cursorX - atom.width + (atom.padX || 0), cy);
        cursorX -= atom.width;
      } else if (atom.kind === "kw") {
        const pal = kwPalette[atom.kwClass] || kwPalette["kw-proc"];
        const pillH = fontSize * 1.18;
        const pillX = cursorX - atom.width;
        const pillY = cy - pillH / 2;
        if (!forceWhite) {
          ctx.fillStyle = pal.bg;
          roundRectPath(ctx, pillX, pillY, atom.width, pillH, Math.max(5, fontSize * 0.24));
          ctx.fill();
        }
        ctx.font = fontStr(900, fontSize, fontFamily);
        ctx.direction = "rtl";
        ctx.textAlign = "right";
        ctx.fillStyle = forceWhite ? "#FFFFFF" : pal.fg;
        ctx.fillText(atom.text, cursorX - (atom.padX || 0), cy);
        cursorX -= atom.width;
      } else {
        ctx.font = fontStr(atom.weight || 700, fontSize, fontFamily);
        ctx.direction = "rtl";
        ctx.textAlign = "right";
        ctx.fillStyle = forceWhite ? "#FFFFFF" : textColor;
        ctx.fillText(atom.text, cursorX, cy);
        cursorX -= atom.width;
      }
    }
    ctx.restore();
  }
}

function drawBackground(ctx, width, height, colors, pattern, phase = 0) {
  const grad = ctx.createLinearGradient(0, 0, width * 0.30, height);
  grad.addColorStop(0, colors.bg2);
  grad.addColorStop(0.55, colors.bg);
  grad.addColorStop(1, colors.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  // Subtle ambient studio depth glow at top-right (RTL visual anchor)
  ctx.save();
  const glow = ctx.createRadialGradient(
    width * 0.85, height * 0.12, 10,
    width * 0.85, height * 0.12, Math.max(width, height) * 0.62
  );
  glow.addColorStop(0, hexToRgba(colors.accent, colors.is_light ? 0.065 : 0.075));
  glow.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();

  if (!pattern || pattern === "none") return;

  const driftX = (phase * 14) % 180;
  const driftY = (phase * 8.4) % 180;

  ctx.save();
  if (pattern === "dots") {
    ctx.fillStyle = colors.accent;
    ctx.globalAlpha = colors.is_light ? 0.13 : 0.11;
    const step = 48;
    const ox = driftX % step;
    const oy = driftY % step;
    for (let y = oy - step; y < height + step; y += step) {
      for (let x = ox - step; x < width + step; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, 2.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (pattern === "grid") {
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = 0.085;
    ctx.lineWidth = 1;
    const step = 72;
    const ox = driftX % step;
    const oy = driftY % step;
    ctx.beginPath();
    for (let x = ox - step; x < width + step; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, height);
    }
    for (let y = oy - step; y < height + step; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
    }
    ctx.stroke();
  } else if (pattern === "hex") {
    ctx.strokeStyle = colors.accent;
    ctx.globalAlpha = 0.085;
    ctx.lineWidth = 1.6;
    const wStep = 120;
    const hStep = 104;
    const ox = (driftX % wStep) - wStep;
    const oy = (driftY % hStep) - hStep;
    for (let y = oy; y < height + hStep; y += hStep) {
      for (let x = ox; x < width + wStep; x += wStep) {
        ctx.beginPath();
        ctx.moveTo(x + 60, y + 4);
        ctx.lineTo(x + 114, y + 32);
        ctx.lineTo(x + 114, y + 72);
        ctx.lineTo(x + 60, y + 100);
        ctx.lineTo(x + 6, y + 72);
        ctx.lineTo(x + 6, y + 32);
        ctx.closePath();
        ctx.stroke();
      }
    }
  } else if (pattern === "molecules") {
    ctx.globalAlpha = 0.14;
    const step = 180;
    const ox = (driftX % step) - step;
    const oy = (driftY % step) - step;
    for (let y = oy; y < height + step; y += step) {
      for (let x = ox; x < width + step; x += step) {
        ctx.strokeStyle = "rgba(148,163,184,0.55)";
        ctx.lineWidth = 1.3;
        ctx.beginPath();
        ctx.moveTo(x + 35, y + 40);
        ctx.lineTo(x + 120, y + 70);
        ctx.lineTo(x + 80, y + 145);
        ctx.stroke();

        ctx.fillStyle = colors.accent;
        ctx.beginPath();
        ctx.arc(x + 35, y + 40, 5, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#38BDF8";
        ctx.beginPath();
        ctx.arc(x + 120, y + 70, 7, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = "#34D399";
        ctx.beginPath();
        ctx.arc(x + 80, y + 145, 4, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }
  ctx.restore();
}

function drawWatermark(ctx, width, height, cfg, colors, assets) {
  const logoImg = assets?.logoImg || null;
  const wmText = (cfg.wmText || "").trim();
  if (!logoImg && !wmText) return;

  const pos = cfg.wmPos || "bottom-left";
  const opacity = cfg.wmOpacity !== undefined ? cfg.wmOpacity : 0.35;
  const scale = Math.min(width, height) / 720;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, opacity));

  let imgW = 0, imgH = 0;
  if (logoImg) {
    const maxH = 62 * scale;
    const maxW = 150 * scale;
    const ratio = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight, 1);
    imgW = logoImg.naturalWidth * ratio;
    imgH = logoImg.naturalHeight * ratio;
  }

  const txtSize = (pos === "center" ? 60 : 24) * scale;
  ctx.font = fontStr(900, txtSize, cfg.fontFamily || "Cairo");
  const txtW = wmText ? ctx.measureText(wmText).width : 0;
  const gap = logoImg && wmText ? 10 * scale : 0;
  const totalW = imgW + gap + txtW;
  const totalH = Math.max(imgH, txtSize * 1.1);

  if (pos === "center") {
    ctx.translate(width / 2, height / 2);
    ctx.rotate(-18 * (Math.PI / 180));
    let startX = -totalW / 2;
    if (logoImg) {
      ctx.drawImage(logoImg, startX, -imgH / 2, imgW, imgH);
      startX += imgW + gap;
    }
    if (wmText) {
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = colors.accent;
      ctx.fillText(wmText, startX + txtW, 0);
    }
  } else {
    let x = 36 * scale;
    let y = height - 56 * scale - totalH;
    if (pos === "top-left") {
      x = 36 * scale;
      y = 74 * scale;
    } else if (pos === "bottom-right") {
      x = width - 36 * scale - totalW;
      y = height - 56 * scale - totalH;
    }
    let curX = x;
    if (logoImg) {
      ctx.drawImage(logoImg, curX, y + (totalH - imgH) / 2, imgW, imgH);
      curX += imgW + gap;
    }
    if (wmText) {
      ctx.direction = "rtl";
      ctx.textAlign = "right";
      ctx.textBaseline = "middle";
      ctx.fillStyle = colors.accent;
      ctx.fillText(wmText, curX + txtW, y + totalH / 2);
    }
  }
  ctx.restore();
}

export function drawSplashFrame(ctx, { width, height, cfg, assets, kind = "intro", phase = 0 }) {
  const colors = resolveColors(cfg);
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 720;
  const fontFamily = cfg.fontFamily || "Cairo";

  // Radial background
  const rad = ctx.createRadialGradient(
    width * 0.5, height * 0.42, 20,
    width * 0.5, height * 0.42, Math.max(width, height) * 0.72
  );
  rad.addColorStop(0, colors.bg2);
  rad.addColorStop(1, colors.bg);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  if (cfg.pattern && cfg.pattern !== "none") {
    ctx.save();
    ctx.globalAlpha = 0.65;
    drawBackground(ctx, width, height, { ...colors, bg: "transparent", bg2: "transparent" }, cfg.pattern, phase);
    ctx.restore();
  }

  const isOutro = kind === "outro";
  const logoImg = assets?.logoImg || null;
  const qrImg = isOutro ? (assets?.qrImg || null) : null;
  const pill = isOutro ? "نهاية المراجعة ✨" : (cfg.topTitle || "مراجعة شاملة");
  const title = isOutro
    ? (cfg.outroTitle || "مع أطيب التمنيات بالتفوق والنجاح")
    : (cfg.introTitle || cfg.topTitle || "مراجعة ليلة الامتحان");
  const sub = isOutro
    ? (cfg.outroSub || "شارك الفيديو مع زملائك لتعم الفائدة")
    : (cfg.introSub || "أسئلة منتقاة بالإجابات والتعليل الكامل");
  const foot = [cfg.footRight, cfg.footCenter].filter((x) => x && x.trim()).join("  •  ");

  const maxW = width * 0.86;
  const gap = Math.round(22 * scale);
  let logoH = 0, logoW = 0;
  if (logoImg) {
    const r = Math.min((260 * scale) / logoImg.naturalWidth, (140 * scale) / logoImg.naturalHeight, 1);
    logoW = logoImg.naturalWidth * r;
    logoH = logoImg.naturalHeight * r;
  }
  const pillSize = Math.round((isPortrait ? 22 : 26) * scale);
  const pillH = Math.round(pillSize * 1.9);
  const barH = Math.round(6 * scale);
  const qrBox = qrImg ? Math.round((isPortrait ? 190 : 200) * scale) : 0;
  const footReserve = foot ? Math.round(68 * scale) : Math.round(36 * scale);
  const fixedH =
    (logoH ? logoH + gap : 0) +
    (pill ? pillH + gap : 0) +
    barH + gap * 2 +
    (qrBox ? gap + qrBox : 0);
  const maxTextStackH = Math.max(120 * scale, height - footReserve - Math.round(76 * scale) - fixedH);

  // Auto-maximize title & subtitle size via binary search so splash fills screen cleanly
  let lo = 20 * scale;
  let hi = (isPortrait ? 78 : 88) * scale;
  let bestTitleSz = Math.round((isPortrait ? 48 : 64) * scale);
  let bestSubSz = Math.round(bestTitleSz * 0.54);
  let bestTitleRes = null;
  let bestSubRes = null;

  for (let iter = 0; iter < 12; iter++) {
    const mid = (lo + hi) / 2;
    const tSz = Math.round(mid);
    const sSz = Math.round(clamp(mid * 0.54, 18 * scale, 44 * scale));
    const tRes = layoutRichParagraphs(ctx, title, {
      maxWidth: maxW, fontSize: tSz, fontWeight: 900, fontFamily
    });
    const sRes = layoutRichParagraphs(ctx, sub, {
      maxWidth: maxW * 0.94, fontSize: sSz, fontWeight: 700, fontFamily
    });
    const neededH = tRes.lines.length * (tSz * 1.32) + sRes.lines.length * (sSz * 1.46);
    if (neededH <= maxTextStackH && !tRes.overflowX && !sRes.overflowX) {
      bestTitleSz = tSz;
      bestSubSz = sSz;
      bestTitleRes = tRes;
      bestSubRes = sRes;
      lo = mid;
    } else {
      hi = mid;
    }
  }

  if (!bestTitleRes) {
    bestTitleSz = Math.round(lo);
    bestSubSz = Math.round(clamp(lo * 0.54, 16 * scale, 36 * scale));
    bestTitleRes = layoutRichParagraphs(ctx, title, {
      maxWidth: maxW, fontSize: bestTitleSz, fontWeight: 900, fontFamily
    });
    bestSubRes = layoutRichParagraphs(ctx, sub, {
      maxWidth: maxW * 0.94, fontSize: bestSubSz, fontWeight: 700, fontFamily
    });
  }

  const titleLH = bestTitleSz * 1.32;
  const titleH = bestTitleRes.lines.length * titleLH;
  const subLH = bestSubSz * 1.46;
  const subH = bestSubRes.lines.length * subLH;
  const totalH = fixedH + titleH + subH;

  let y = Math.max(36 * scale, (height - footReserve - totalH) / 2 + 12 * scale);

  if (logoImg) {
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 24;
    ctx.shadowOffsetY = 8;
    roundRectPath(ctx, (width - logoW) / 2, y, logoW, logoH, 16 * scale);
    ctx.clip();
    ctx.drawImage(logoImg, (width - logoW) / 2, y, logoW, logoH);
    ctx.restore();
    y += logoH + gap;
  }

  if (pill) {
    ctx.font = fontStr(900, pillSize, fontFamily);
    const pw = Math.min(maxW, ctx.measureText(pill).width + 64 * scale);
    const px = (width - pw) / 2;
    ctx.fillStyle = hexToRgba(colors.accent, 0.16);
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2 * scale;
    roundRectPath(ctx, px, y, pw, pillH, 999);
    ctx.fill();
    ctx.stroke();

    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = colors.accent;
    ctx.fillText(pill, width / 2, y + pillH / 2, pw - 24 * scale);
    y += pillH + gap;
  }

  drawRichLines(ctx, bestTitleRes.lines, {
    xRight: width / 2,
    yTop: y,
    fontSize: bestTitleSz,
    lineHeightPx: titleLH,
    fontFamily,
    textColor: colors.text,
    accentColor: colors.accent,
    isLight: colors.is_light,
    alignCenter: true,
    centerX: width / 2,
    maxLineWidth: maxW
  });
  y += titleH + gap;

  const barW = Math.round(220 * scale);
  ctx.fillStyle = colors.accent;
  roundRectPath(ctx, (width - barW) / 2, y, barW, barH, 99);
  ctx.fill();
  y += barH + gap;

  drawRichLines(ctx, bestSubRes.lines, {
    xRight: width / 2,
    yTop: y,
    fontSize: bestSubSz,
    lineHeightPx: subLH,
    fontFamily,
    textColor: colors.muted,
    accentColor: colors.accent,
    isLight: colors.is_light,
    alignCenter: true,
    centerX: width / 2,
    maxLineWidth: maxW * 0.94
  });
  y += subH;

  if (qrImg) {
    y += gap;
    const qx = (width - qrBox) / 2;
    ctx.save();
    ctx.shadowColor = "rgba(0,0,0,0.35)";
    ctx.shadowBlur = 24;
    ctx.fillStyle = "#FFFFFF";
    roundRectPath(ctx, qx, y, qrBox, qrBox, 16 * scale);
    ctx.fill();
    ctx.restore();
    const pad = Math.round(10 * scale);
    ctx.drawImage(qrImg, qx + pad, y + pad, qrBox - pad * 2, qrBox - pad * 2);
  }

  if (foot) {
    ctx.font = fontStr(700, Math.round(22 * scale), fontFamily);
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = colors.muted;
    ctx.fillText(foot, width / 2, height - 34 * scale, width - 48 * scale);
  }
}

/**
 * Draws the sleek 1-second question bumper screen ("السؤال رقم X") with expanding
 * geometric ring, progress dots, and smooth entrance/exit animation.
 */
export function drawBumperFrame(ctx, {
  width,
  height,
  cfg,
  qNum = 1,
  qIndex = 0,
  totalQ = 10,
  progress = 0.5,
  phase = 0
}) {
  const colors = resolveColors(cfg);
  const scale = Math.min(width, height) / 720;
  const fontFamily = cfg.fontFamily || "Cairo";
  const p = clamp(progress, 0, 1);

  // Smooth spring-like enter (0..0.32) and quick clean exit (0.78..1.0)
  const enterP = clamp(p / 0.30, 0, 1);
  const enterEase = 1 - Math.pow(1 - enterP, 3);
  const exitP = clamp((p - 0.78) / 0.22, 0, 1);
  const alpha = enterEase * (1 - exitP);

  // Background gradient + optional animated pattern
  const rad = ctx.createRadialGradient(
    width * 0.5, height * 0.48, 20,
    width * 0.5, height * 0.48, Math.max(width, height) * 0.72
  );
  rad.addColorStop(0, colors.bg2);
  rad.addColorStop(1, colors.bg);
  ctx.fillStyle = rad;
  ctx.fillRect(0, 0, width, height);

  if (cfg.pattern && cfg.pattern !== "none") {
    ctx.save();
    ctx.globalAlpha = 0.75;
    drawBackground(ctx, width, height, { ...colors, bg: "transparent", bg2: "transparent" }, cfg.pattern, phase);
    ctx.restore();
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  const slideX = (1 - enterEase) * 65 * scale - exitP * 45 * scale;
  ctx.translate(slideX, 0);

  // Expanding pulse ring
  const ringR = (105 + p * 85) * scale;
  const ringAlpha = Math.sin(p * Math.PI) * 0.34;
  ctx.save();
  ctx.globalAlpha = alpha * ringAlpha;
  ctx.strokeStyle = colors.accent;
  ctx.lineWidth = 3 * scale;
  ctx.beginPath();
  ctx.arc(width / 2, height / 2, ringR, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  // Top title chip
  const chipTxt = (cfg.topTitle || "مراجعة الكيمياء — النموذج الثاني").trim();
  const chipFs = Math.round(21 * scale);
  ctx.font = fontStr(700, chipFs, fontFamily);
  const chipW = Math.min(width * 0.78, ctx.measureText(chipTxt).width + 48 * scale);
  const chipH = Math.round(42 * scale);
  const chipY = height / 2 - 102 * scale;
  ctx.fillStyle = hexToRgba(colors.accent, 0.14);
  ctx.strokeStyle = hexToRgba(colors.accent, 0.48);
  ctx.lineWidth = 1.6 * scale;
  roundRectPath(ctx, (width - chipW) / 2, chipY, chipW, chipH, 999);
  ctx.fill();
  ctx.stroke();
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors.accent;
  ctx.fillText(chipTxt, width / 2, chipY + chipH / 2 + 1, chipW - 20 * scale);

  // Main Headline ("السؤال رقم X")
  const tpl = (cfg.bumperTitle || "السؤال رقم {n}").trim();
  const mainLabel = tpl.replace(/\{n\}/g, String(qNum));
  const headFs = Math.round(76 * scale);
  ctx.font = fontStr(900, headFs, fontFamily);
  ctx.fillStyle = colors.text;
  ctx.shadowColor = hexToRgba(colors.accent, 0.38);
  ctx.shadowBlur = 28 * scale;
  ctx.fillText(mainLabel, width / 2, height / 2 + 4 * scale, width * 0.86);
  ctx.shadowColor = "transparent";

  // Sweeping accent bar
  const barW = Math.round(240 * scale * clamp(p / 0.55, 0.15, 1));
  const barH = Math.round(5.5 * scale);
  const barY = height / 2 + 64 * scale;
  const barGrad = ctx.createLinearGradient((width - barW) / 2, barY, (width + barW) / 2, barY);
  barGrad.addColorStop(0, colors.accent);
  barGrad.addColorStop(1, colors.correct_border || "#34D399");
  ctx.fillStyle = barGrad;
  roundRectPath(ctx, (width - barW) / 2, barY, barW, barH, 999);
  ctx.fill();

  // Progress dots (up to 15 dots cleanly centered)
  const dotCount = Math.min(Math.max(1, totalQ), 15);
  const activeIdx = Math.min(dotCount - 1, Math.floor((qIndex / Math.max(1, totalQ)) * dotCount));
  const dotR = 5 * scale;
  const activeW = 28 * scale;
  const dotGap = 10 * scale;
  const totalDotsW = (dotCount - 1) * (dotR * 2) + activeW + (dotCount - 1) * dotGap;
  let dx = (width + totalDotsW) / 2; // RTL right-to-left progression
  const dy = barY + 34 * scale;
  for (let i = 0; i < dotCount; i++) {
    const isCur = i === activeIdx;
    const isPast = i < activeIdx;
    const w = isCur ? activeW : dotR * 2;
    dx -= w;
    ctx.fillStyle = isCur
      ? colors.accent
      : isPast
        ? (colors.correct_border || "#34D399")
        : hexToRgba(colors.muted, 0.30);
    roundRectPath(ctx, dx, dy - dotR, w, dotR * 2, 999);
    ctx.fill();
    dx -= dotGap;
  }

  ctx.restore();
}

export function drawQuizFrame(ctx, {
  width,
  height,
  cfg,
  q,
  qIndex,
  totalQ,
  assets,
  state
}) {
  const colors = resolveColors(cfg);
  const isPortrait = height > width;
  const scale = Math.min(width, height) / 720;
  const fontFamily = cfg.fontFamily || "Cairo";

  drawBackground(ctx, width, height, colors, cfg.pattern, state.phase || 0);

  // Sleek, compact chrome so maximum pixel height goes to the educational content!
  const padX = Math.round((isPortrait ? 26 : 38) * scale);
  const topbarPadTop = Math.round((isPortrait ? 22 : 14) * scale);
  const topbarPadBot = Math.round((isPortrait ? 12 : 10) * scale);
  const titleFontSz = Math.round((isPortrait ? 21 : 23) * scale);
  const counterFontSz = Math.round((isPortrait ? 20 : 22) * scale);
  const topbarH = topbarPadTop + Math.round(titleFontSz * 1.3) + topbarPadBot;

  const hasFooterText = Boolean((cfg.footRight && cfg.footRight.trim()) || (cfg.footCenter && cfg.footCenter.trim()));
  const footerFontSz = Math.round((isPortrait ? 17 : 18) * scale);
  const footerH = hasFooterText ? Math.round((isPortrait ? 44 : 38) * scale) : Math.round(14 * scale);

  // --- TOPBAR ---
  const topTitle = (cfg.topTitle || "مراجعة ليلة الامتحان").trim();
  const totalDisp = cfg.totalDisplay > 0 ? cfg.totalDisplay : totalQ;
  const counterTxt = `سؤال ${totalDisp} / ${q.num}`;

  ctx.save();
  ctx.textBaseline = "middle";
  const topMidY = topbarPadTop + (topbarH - topbarPadTop - topbarPadBot) / 2;

  ctx.font = fontStr(800, counterFontSz, fontFamily);
  ctx.direction = "rtl";
  ctx.textAlign = "left";
  ctx.fillStyle = colors.accent;
  ctx.fillText(counterTxt, padX, topMidY);
  const counterW = ctx.measureText(counterTxt).width;

  ctx.font = fontStr(900, titleFontSz, fontFamily);
  ctx.textAlign = "right";
  ctx.fillStyle = colors.text;
  const maxTitleW = width - padX * 2 - counterW - 22 * scale;
  ctx.fillText(topTitle, width - padX, topMidY, Math.max(120, maxTitleW));

  // Crisp bottom hairline
  ctx.fillStyle = hexToRgba(colors.accent, 0.55);
  ctx.fillRect(0, topbarH - 2 * scale, width, 2 * scale);

  // Progress bar
  if (cfg.showProgressLine) {
    const pct = Math.max(0, Math.min(1, (qIndex + 1) / Math.max(1, totalQ)));
    const pw = width * pct;
    ctx.fillStyle = colors.correct_border;
    ctx.fillRect(width - pw, topbarH - 3.5 * scale, pw, 3.5 * scale);
  }
  ctx.restore();

  // --- FOOTER ---
  const footY = height - footerH;
  if (hasFooterText) {
    ctx.save();
    ctx.fillStyle = colors.is_light ? "rgba(15, 23, 42, 0.10)" : "rgba(148, 163, 184, 0.16)";
    ctx.fillRect(0, footY, width, 1.5 * scale);

    const footMidY = footY + footerH / 2;
    ctx.font = fontStr(700, footerFontSz, fontFamily);
    ctx.fillStyle = colors.muted;
    ctx.textBaseline = "middle";
    ctx.direction = "rtl";

    if (cfg.footRight && cfg.footRight.trim()) {
      ctx.textAlign = "right";
      ctx.fillText(cfg.footRight.trim(), width - padX, footMidY, width * 0.48);
    }
    if (cfg.footCenter && cfg.footCenter.trim()) {
      ctx.textAlign = isPortrait ? "left" : "center";
      ctx.fillText(cfg.footCenter.trim(), isPortrait ? padX : width / 2, footMidY, width * 0.44);
    }
    ctx.restore();
  }

  // --- CONTENT AREA ---
  const contentTop = topbarH + Math.round((isPortrait ? 16 : 12) * scale);
  const contentBot = footY - Math.round(10 * scale);
  const contentW = width - padX * 2;
  const contentRight = width - padX;
  let curY = contentTop;

  // Row 1: Q badge + Topic tag + Countdown Timer
  const badgeFontSz = Math.round(23 * scale);
  const badgeH = Math.round(38 * scale);
  const row1H = Math.max(badgeH, Math.round(46 * scale));

  // Q Badge (Right side)
  ctx.save();
  ctx.font = fontStr(900, badgeFontSz, fontFamily);
  const badgeTxt = `س ${q.num}`;
  const badgeW = Math.max(76 * scale, ctx.measureText(badgeTxt).width + 34 * scale);
  const badgeX = contentRight - badgeW;
  const badgeY = curY + (row1H - badgeH) / 2;

  ctx.shadowColor = "rgba(0,0,0,0.20)";
  ctx.shadowBlur = 10;
  ctx.shadowOffsetY = 3;
  ctx.fillStyle = colors.accent;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 11 * scale);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.font = fontStr(900, badgeFontSz, fontFamily);
  ctx.fillStyle = colors.badge_text;
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeTxt, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);

  // Optional Topic tag
  if (q.topic) {
    const tFont = Math.round(18 * scale);
    ctx.font = fontStr(800, tFont, fontFamily);
    const maxTopicW = contentW - badgeW - (state.timerNum > 0 ? 150 * scale : 24 * scale);
    const tw = Math.min(Math.max(80 * scale, maxTopicW), ctx.measureText(q.topic).width + 26 * scale);
    const th = Math.round(32 * scale);
    const tx = badgeX - 12 * scale - tw;
    const ty = curY + (row1H - th) / 2;
    ctx.fillStyle = hexToRgba(colors.accent, 0.14);
    roundRectPath(ctx, tx, ty, tw, th, 9 * scale);
    ctx.fill();
    ctx.fillStyle = colors.accent;
    ctx.fillText(q.topic, tx + tw / 2, ty + th / 2 + 1, tw - 16 * scale);
  }

  // Countdown Timer (Left side)
  if (state.timerNum > 0) {
    const tStyle = cfg.timerStyle || "ring";
    const frac = Math.max(0, Math.min(1, state.timerFrac !== undefined ? state.timerFrac : 1));
    if (tStyle === "pill") {
      const pw = Math.round(88 * scale);
      const ph = Math.round(38 * scale);
      const px = padX;
      const py = curY + (row1H - ph) / 2;
      ctx.fillStyle = colors.opt_bg;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2 * scale;
      roundRectPath(ctx, px, py, pw, ph, 99);
      ctx.fill();
      ctx.stroke();
      ctx.font = fontStr(900, Math.round(21 * scale), fontFamily);
      ctx.fillStyle = colors.accent;
      ctx.textAlign = "center";
      ctx.fillText(`⏳ ${state.timerNum}`, px + pw / 2, py + ph / 2 + 1);
    } else if (tStyle === "bar") {
      const bw = Math.round(200 * scale);
      const bh = Math.round(14 * scale);
      const bx = padX;
      const by = curY + (row1H - bh) / 2;
      ctx.fillStyle = "rgba(148,163,184,0.22)";
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 1.5 * scale;
      roundRectPath(ctx, bx, by, bw, bh, 99);
      ctx.fill();
      ctx.stroke();
      const fillW = Math.max(bh, bw * frac);
      ctx.fillStyle = colors.accent;
      roundRectPath(ctx, bx, by, fillW, bh, 99);
      ctx.fill();
    } else {
      const r = Math.round(21 * scale);
      const cx = padX + r + 3 * scale;
      const cy = curY + row1H / 2;
      ctx.lineWidth = 4.5 * scale;
      ctx.strokeStyle = "rgba(148,163,184,0.25)";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = colors.accent;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();

      ctx.font = fontStr(900, Math.round(20 * scale), fontFamily);
      ctx.fillStyle = colors.accent;
      ctx.textAlign = "center";
      ctx.fillText(String(state.timerNum), cx, cy + 1);
    }
  }
  ctx.restore();

  curY += row1H + Math.round(8 * scale);

  // =========================================================================
  // SMART MAX-FIT BINARY-SEARCH TYPOGRAPHY & LAYOUT ENGINE
  // Always maximizes text size safely inside the available screen bounds!
  // =========================================================================
  const diagramImg = assets?.diagramMap?.get(q.num) || null;
  const hlKw = !!cfg.highlightKw;
  const liftMode = !!state.liftedStage;
  const hasExpText = Boolean(q.expRaw && q.expRaw.trim());
  // Reserve explanation layout throughout lift_anim so text never jumps mid-animation
  const layoutIncludesExp = liftMode ? hasExpText : (!!state.showExp && hasExpText);
  const drawExpNow = !!state.showExp && hasExpText;
  const expLayout = cfg.expLayout || "box";

  const autoMaxText = cfg.autoMaxText !== false;
  const textScale = clamp(Number(cfg.textScale ?? 1.0), 0.72, 1.0);
  const availAfterHeader = Math.max(120 * scale, contentBot - curY);

  // Diagram geometry (adaptive to portrait vs landscape)
  let diagBoxW = 0, diagBoxH = 0;
  if (diagramImg) {
    const maxDW = Math.round((isPortrait ? Math.min(contentW * 0.74, 420) : Math.min(contentW * 0.28, 300)) * scale);
    const maxDH = Math.round((isPortrait ? 200 : 185) * scale);
    const dr = Math.min(maxDW / diagramImg.naturalWidth, maxDH / diagramImg.naturalHeight, 1);
    diagBoxW = Math.round(diagramImg.naturalWidth * dr + 14 * scale);
    diagBoxH = Math.round(diagramImg.naturalHeight * dr + 14 * scale);
  }

  const qMaxW = (!isPortrait && diagramImg) ? (contentW - diagBoxW - 20 * scale) : contentW;

  const computeLayout = (qFs, optFs, expFs, tightFactor = 1.0) => {
    let fitsHorizontal = true;

    const qLhFactor = clamp(1.36 + (tightFactor - 0.85) * 0.45, 1.24, 1.46);
    const qLH = qFs * qLhFactor;
    const qRes = layoutRichParagraphs(ctx, q.questionRaw, {
      maxWidth: qMaxW,
      fontSize: qFs,
      fontWeight: 800,
      fontFamily
    });
    if (qRes.overflowX) fitsHorizontal = false;

    let qBlockH = qRes.lines.length * qLH;
    if (diagramImg) {
      if (isPortrait) qBlockH += 10 * scale + diagBoxH;
      else qBlockH = Math.max(qBlockH, diagBoxH);
    }

    // Dynamic spacing proportional to font size & tightness
    const optGap = Math.round(clamp(optFs * 0.30 * tightFactor, 6 * scale, 16 * scale));
    const optPadX = Math.round(clamp((isPortrait ? 16 : 20) * scale, 12 * scale, 24 * scale));
    const optPadY = Math.round(clamp(optFs * 0.28 * tightFactor, 6 * scale, 18 * scale));

    const effOptFs = liftMode ? Math.round(optFs * 1.08) : optFs;
    const letterPillW = Math.round(Math.max(effOptFs * 1.42, 34 * scale));
    const letterPillH = Math.round(Math.max(effOptFs * 1.30, 32 * scale));
    const checkColW = liftMode ? Math.round(Math.max(38 * scale, effOptFs * 1.15)) : 0;

    const optsToMeasure = liftMode ? [q.options[q.correctIndex] || q.options[0]] : q.options;
    const optLhFactor = clamp(1.28 + (tightFactor - 0.85) * 0.35, 1.18, 1.36);
    const optLH = effOptFs * optLhFactor;
    const optTextMaxW = Math.max(100, contentW - optPadX * 2 - letterPillW - checkColW - 18 * scale);

    const optLayouts = optsToMeasure.map((opt) => {
      const oRes = layoutRichParagraphs(ctx, opt.raw, {
        maxWidth: optTextMaxW,
        fontSize: effOptFs,
        fontWeight: liftMode ? 900 : 700,
        fontFamily
      });
      if (oRes.overflowX) fitsHorizontal = false;
      const minH = Math.max(letterPillH + optPadY * 1.4, Math.round((liftMode ? 58 : 46) * scale * tightFactor));
      const h = Math.max(minH, oRes.lines.length * optLH + optPadY * 2);
      return { opt, lines: oRes.lines, h, optLH, effOptFs, optTextMaxW };
    });

    const optsTotalH = optLayouts.reduce((s, o) => s + o.h, 0) + Math.max(0, optLayouts.length - 1) * optGap;

    // Explanation measurement
    let expH = 0;
    let expBoxLines = null;
    let expLH = 0;
    let expCardLayouts = null;
    const cardGap = Math.round(clamp(10 * scale * tightFactor, 6 * scale, 14 * scale));
    const expPadX = Math.round(clamp((liftMode ? 24 : 18) * scale, 14 * scale, 28 * scale));
    const expPadY = Math.round(clamp((liftMode ? 16 : 11) * scale * tightFactor, 8 * scale, 22 * scale));
    const expTextMaxW = Math.max(100, contentW - expPadX * 2 - (liftMode ? 8 * scale : 4 * scale));

    if (layoutIncludesExp) {
      if (expLayout === "cards" && q.cards && q.cards.length > 0) {
        const verticalCards = liftMode || isPortrait;
        const cPadX = Math.round(clamp((verticalCards ? 18 : 13) * scale, 10 * scale, 22 * scale));
        const cPadY = Math.round(clamp((verticalCards ? 11 : 9) * scale * tightFactor, 6 * scale, 16 * scale));
        const headFs = Math.round(expFs * (verticalCards ? 0.84 : 0.78));
        const bodyFs = Math.round(expFs * (verticalCards ? 0.96 : 0.88));
        const bodyLH = bodyFs * clamp(1.38 + (tightFactor - 0.85) * 0.35, 1.24, 1.46);
        const cardW = verticalCards
          ? contentW
          : (contentW - cardGap * (q.cards.length - 1)) / q.cards.length;
        const cardTextW = Math.max(80, cardW - cPadX * 2 - 8 * scale);

        expCardLayouts = q.cards.map((c) => {
          const cRes = layoutRichParagraphs(ctx, c.raw, {
            maxWidth: cardTextW,
            fontSize: bodyFs,
            fontWeight: 700,
            fontFamily,
            highlightKw: hlKw
          });
          if (cRes.overflowX) fitsHorizontal = false;
          const h = cPadY * 2 + headFs * 1.3 + 4 * scale + cRes.lines.length * bodyLH;
          return { card: c, lines: cRes.lines, h, headFs, bodyFs, bodyLH, cardW, cPadX, cPadY, cardTextW };
        });

        if (verticalCards) {
          expH = expCardLayouts.reduce((s, c) => s + c.h, 0) + cardGap * (expCardLayouts.length - 1);
        } else {
          const maxCardH = Math.max(...expCardLayouts.map((c) => c.h));
          expCardLayouts.forEach((c) => { c.h = maxCardH; });
          expH = maxCardH;
        }
      } else {
        const expLhFactor = clamp(1.42 + (tightFactor - 0.85) * 0.40, 1.28, 1.54);
        expLH = expFs * expLhFactor;
        const eRes = layoutRichParagraphs(ctx, q.expRaw, {
          maxWidth: expTextMaxW,
          fontSize: expFs,
          fontWeight: 700,
          fontFamily,
          highlightKw: hlKw,
          prefixLabel: "التعليل:"
        });
        if (eRes.overflowX) fitsHorizontal = false;
        expBoxLines = eRes.lines;
        expH = expBoxLines.length * expLH + expPadY * 2;
      }
    }

    const qGap = Math.round(clamp(qFs * 0.34 * tightFactor, 8 * scale, 22 * scale));
    const expGap = layoutIncludesExp ? Math.round(clamp(12 * scale * tightFactor, 7 * scale, 18 * scale)) : 0;
    const totalNeeded = qBlockH + qGap + optsTotalH + expGap + expH;

    return {
      qFs, optFs, expFs, qLH, qLines: qRes.lines, qBlockH, qGap,
      optGap, optPadX, optPadY, letterPillW, letterPillH, checkColW, optLayouts, optsTotalH,
      expGap, expH, expBoxLines, expLH, expPadX, expPadY, expTextMaxW, expCardLayouts, cardGap,
      totalNeeded, fitsHorizontal
    };
  };

  let qFs, optFs, expFs, L;

  if (autoMaxText) {
    // Target vertical fill: 98.5% of safe available height at textScale=1.0
    const safeBudget = Math.max(100 * scale, availAfterHeader - Math.round(6 * scale));
    const targetH = safeBudget * (0.76 + 0.24 * textScale);

    // Generous broadcast-grade font ceilings (bigger on portrait Reels too!)
    const maxQ = Math.round((isPortrait ? 82 : (layoutIncludesExp ? 68 : 76)) * scale * textScale);
    const maxOpt = Math.round((isPortrait ? 58 : 54) * scale * textScale);
    const maxExp = Math.round((isPortrait ? 66 : 60) * scale * textScale);
    const minFloor = Math.round(13 * scale);

    // Phase-proportional weights
    const wQ = 38 * scale;
    const wOpt = (liftMode ? 34 : 31) * scale;
    const wExp = (liftMode ? 34 : 28) * scale;

    // Pass 1: Synchronized binary search for largest master multiplier k
    let lo = 0.28;
    let hi = 3.2;
    let bestQ = Math.round(clamp(wQ * lo, minFloor, maxQ));
    let bestOpt = Math.round(clamp(wOpt * lo, minFloor, maxOpt));
    let bestExp = Math.round(clamp(wExp * lo, minFloor, maxExp));
    let bestL = null;

    for (let iter = 0; iter < 15; iter++) {
      const mid = (lo + hi) / 2;
      const tQ = Math.round(clamp(wQ * mid, minFloor, maxQ));
      const tOpt = Math.round(clamp(wOpt * mid, minFloor, maxOpt));
      const tExp = Math.round(clamp(wExp * mid, minFloor, maxExp));
      const test = computeLayout(tQ, tOpt, tExp, 1.0);
      if (test.totalNeeded <= targetH && test.fitsHorizontal) {
        bestQ = tQ;
        bestOpt = tOpt;
        bestExp = tExp;
        bestL = test;
        lo = mid;
      } else {
        hi = mid;
      }
    }

    if (!bestL) {
      bestL = computeLayout(bestQ, bestOpt, bestExp, 1.0);
    }

    // Pass 2: Independent Explanation Boost (maximizes explanation text into freed space!)
    if (layoutIncludesExp && bestExp < maxExp && (targetH - bestL.totalNeeded) > 10 * scale) {
      let eLo = bestExp;
      let eHi = maxExp;
      for (let iter = 0; iter < 10; iter++) {
        const mid = Math.round((eLo + eHi) / 2);
        if (mid === eLo) break;
        const test = computeLayout(bestQ, bestOpt, mid, 1.0);
        if (test.totalNeeded <= targetH && test.fitsHorizontal) {
          bestExp = mid;
          bestL = test;
          eLo = mid;
        } else {
          eHi = mid;
        }
      }
      const tryHi = computeLayout(bestQ, bestOpt, eHi, 1.0);
      if (tryHi.totalNeeded <= targetH && tryHi.fitsHorizontal) {
        bestExp = eHi;
        bestL = tryHi;
      }
    }

    // Pass 3: Independent Question Boost (if options/explanation hit cap or stayed compact)
    const qUpperCap = layoutIncludesExp
      ? Math.min(maxQ, Math.round(bestExp * 1.45))
      : Math.min(maxQ, Math.round(bestOpt * 1.50));
    if (bestQ < qUpperCap && (targetH - bestL.totalNeeded) > 12 * scale) {
      let qLo = bestQ;
      let qHi = qUpperCap;
      for (let iter = 0; iter < 9; iter++) {
        const mid = Math.round((qLo + qHi) / 2);
        if (mid === qLo) break;
        const test = computeLayout(mid, bestOpt, bestExp, 1.0);
        if (test.totalNeeded <= targetH && test.fitsHorizontal) {
          bestQ = mid;
          bestL = test;
          qLo = mid;
        } else {
          qHi = mid;
        }
      }
    }

    // Pass 4: Independent Option / Lifted Answer Boost if spare room remains
    const optUpperCap = Math.min(maxOpt, Math.round(bestQ * (liftMode ? 1.02 : 0.92)));
    if (bestOpt < optUpperCap && (targetH - bestL.totalNeeded) > 12 * scale) {
      let oLo = bestOpt;
      let oHi = optUpperCap;
      for (let iter = 0; iter < 9; iter++) {
        const mid = Math.round((oLo + oHi) / 2);
        if (mid === oLo) break;
        const test = computeLayout(bestQ, mid, bestExp, 1.0);
        if (test.totalNeeded <= targetH && test.fitsHorizontal) {
          bestOpt = mid;
          bestL = test;
          oLo = mid;
        } else {
          oHi = mid;
        }
      }
    }

    qFs = bestQ;
    optFs = bestOpt;
    expFs = bestExp;
    L = bestL;
  } else {
    // Manual sizes mode with automatic overflow protection
    const baseQSize = Math.round((cfg.qSize || 42) * scale);
    const baseOptSize = Math.round((cfg.optSize || 32) * scale);
    const baseExpSize = Math.round((cfg.expSize || 28) * scale);
    qFs = baseQSize;
    optFs = baseOptSize;
    expFs = baseExpSize;
    L = computeLayout(qFs, optFs, expFs, 1.0);

    if ((L.totalNeeded > availAfterHeader || !L.fitsHorizontal) && layoutIncludesExp) {
      for (let step = 1; step <= 14; step++) {
        const ratio = Math.max(0.50, 1.0 - step * 0.045);
        expFs = Math.max(Math.round(13 * scale), Math.round(baseExpSize * ratio));
        L = computeLayout(qFs, optFs, expFs, 1.0);
        if (L.totalNeeded <= availAfterHeader && L.fitsHorizontal) break;
      }
    }
    if (L.totalNeeded > availAfterHeader || !L.fitsHorizontal) {
      for (let step = 1; step <= 10; step++) {
        const ratio = Math.max(0.55, 1.0 - step * 0.05);
        qFs = Math.max(Math.round(15 * scale), Math.round(baseQSize * ratio));
        optFs = Math.max(Math.round(14 * scale), Math.round(baseOptSize * Math.max(0.65, ratio)));
        L = computeLayout(qFs, optFs, expFs, 1.0);
        if (L.totalNeeded <= availAfterHeader && L.fitsHorizontal) break;
      }
    }
  }

  // Emergency Zero-Overflow Final Guard (for extreme 500+ word questions/explanations)
  let guardStep = 0;
  while ((L.totalNeeded > availAfterHeader || !L.fitsHorizontal) && guardStep < 14) {
    guardStep++;
    const shrink = Math.pow(0.92, guardStep);
    const tight = Math.max(0.76, 1.0 - guardStep * 0.025);
    qFs = Math.max(Math.round(11 * scale), Math.round(qFs * 0.93));
    optFs = Math.max(Math.round(10 * scale), Math.round(optFs * 0.93));
    expFs = Math.max(Math.round(10 * scale), Math.round(expFs * 0.92));
    L = computeLayout(qFs, optFs, expFs, tight * Math.min(1, shrink + 0.15));
  }

  // Graceful vertical balance when very short content hits its maximum caps
  const spareH = Math.max(0, availAfterHeader - L.totalNeeded);
  const topOffset = (!layoutIncludesExp && spareH > 20 * scale)
    ? Math.min(spareH * 0.24, 42 * scale)
    : 0;
  const extraOptGap = (!layoutIncludesExp && !liftMode && L.optLayouts.length > 1 && spareH > 28 * scale)
    ? Math.min((spareH * 0.35) / (L.optLayouts.length - 1), 16 * scale)
    : 0;

  curY += Math.round(topOffset);

  // --- DRAW QUESTION + DIAGRAM (Smooth slide from right on entry) ---
  const qSlideP = state.qSlideP !== undefined ? clamp(state.qSlideP, 0, 1) : 1.0;
  ctx.save();
  if (qSlideP < 1.0) {
    ctx.globalAlpha = qSlideP;
    ctx.translate((1.0 - qSlideP) * 95 * scale, 0);
  }
  drawRichLines(ctx, L.qLines, {
    xRight: contentRight,
    yTop: curY,
    fontSize: L.qFs,
    lineHeightPx: L.qLH,
    fontFamily,
    textColor: colors.text,
    accentColor: colors.accent,
    isLight: colors.is_light,
    maxLineWidth: qMaxW
  });

  if (diagramImg) {
    const dx = isPortrait ? (width - diagBoxW) / 2 : padX;
    const dy = isPortrait ? curY + L.qLines.length * L.qLH + 10 * scale : curY;
    ctx.save();
    ctx.fillStyle = "#FFFFFF";
    ctx.strokeStyle = colors.accent;
    ctx.lineWidth = 2 * scale;
    roundRectPath(ctx, dx, dy, diagBoxW, diagBoxH, 14 * scale);
    ctx.fill();
    ctx.stroke();
    const padD = Math.round(7 * scale);
    ctx.drawImage(diagramImg, dx + padD, dy + padD, diagBoxW - padD * 2, diagBoxH - padD * 2);
    ctx.restore();
  }
  ctx.restore();

  curY += L.qBlockH + L.qGap;

  // --- DRAW OPTIONS ---
  const optAnimIdx = state.optAnimIdx !== undefined ? state.optAnimIdx : -1;
  const optAnimP = state.optAnimP !== undefined ? state.optAnimP : 1.0;
  const popScale = state.popScale !== undefined ? state.popScale : 1.0;
  const liftP = state.liftP !== undefined ? state.liftP : 1.0;
  const visibleOpts = state.visibleOpts !== undefined ? state.visibleOpts : q.options.length;
  const revealAnswer = !!state.revealAnswer;
  const wrongDim = clamp(Number(cfg.wrongDimOpacity ?? 0.42), 0.15, 0.90);
  const showCheck = cfg.showCheckmark !== false;

  let optY = curY;
  const effOptGap = L.optGap + extraOptGap;

  for (let i = 0; i < L.optLayouts.length; i++) {
    const oL = L.optLayouts[i];
    const isCorrect = liftMode || i === q.correctIndex;
    const isVisible = liftMode || i < visibleOpts;

    if (isVisible) {
      ctx.save();
      let alpha = 1.0;
      let ty = 0;
      let sc = 1.0;

      if (liftMode) {
        const startOffset = q.correctIndex * (60 * scale) * (1.0 - liftP);
        ty = startOffset;
        sc = 1.0 + 0.028 * Math.sin(liftP * Math.PI);
      } else {
        if (revealAnswer && !isCorrect) alpha = wrongDim;
        if (i === optAnimIdx) {
          alpha *= optAnimP;
          ty = (1.0 - optAnimP) * 18 * scale;
        } else if (revealAnswer && isCorrect && popScale !== 1.0) {
          sc = popScale;
        }
      }

      ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
      const cx = padX + contentW / 2;
      const cy = optY + oL.h / 2 + ty;
      ctx.translate(cx, cy);
      ctx.scale(sc, sc);
      ctx.translate(-cx, -(optY + oL.h / 2));

      const highlighted = liftMode || (revealAnswer && isCorrect);
      if (highlighted) {
        ctx.shadowColor = "rgba(34, 197, 94, 0.36)";
        ctx.shadowBlur = 24 * scale;
        ctx.shadowOffsetY = liftMode ? 5 * scale : 0;
      }
      ctx.fillStyle = highlighted ? colors.correct_bg : colors.opt_bg;
      ctx.strokeStyle = highlighted ? colors.correct_border : colors.opt_border;
      ctx.lineWidth = (highlighted ? 2.8 : 1.8) * scale;
      roundRectPath(ctx, padX, optY, contentW, oL.h, 14 * scale);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.stroke();

      // Letter Badge Pill (Right side)
      const pillX = contentRight - L.optPadX - L.letterPillW;
      const pillY = optY + (oL.h - L.letterPillH) / 2;
      ctx.fillStyle = highlighted
        ? "rgba(255, 255, 255, 0.22)"
        : hexToRgba(colors.accent, colors.is_light ? 0.14 : 0.16);
      roundRectPath(ctx, pillX, pillY, L.letterPillW, L.letterPillH, 10 * scale);
      ctx.fill();

      ctx.font = fontStr(900, Math.round(oL.effOptFs * 0.94), fontFamily);
      ctx.direction = "rtl";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = highlighted ? "#FFFFFF" : colors.accent;
      ctx.fillText(oL.opt.letter, pillX + L.letterPillW / 2, optY + oL.h / 2 + 1);

      // Option text
      const textXRight = pillX - 14 * scale;
      const textTotalH = oL.lines.length * oL.optLH;
      const textTopY = optY + (oL.h - textTotalH) / 2;
      drawRichLines(ctx, oL.lines, {
        xRight: textXRight,
        yTop: textTopY,
        fontSize: oL.effOptFs,
        lineHeightPx: oL.optLH,
        fontFamily,
        textColor: colors.text,
        accentColor: colors.accent,
        isLight: colors.is_light,
        forceWhite: highlighted,
        maxLineWidth: oL.optTextMaxW
      });

      // Glowing Check Circle (✓) on Left side of Correct Option (both Lift & Classic modes)
      if (highlighted && showCheck) {
        const cr = Math.round(Math.max(16 * scale, Math.min(24 * scale, oL.effOptFs * 0.52)));
        const ccx = padX + L.optPadX + cr;
        const ccy = optY + oL.h / 2;
        ctx.fillStyle = "#10B981";
        ctx.shadowColor = "rgba(16, 185, 129, 0.65)";
        ctx.shadowBlur = 14 * scale;
        ctx.beginPath();
        ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.shadowColor = "transparent";
        ctx.font = fontStr(900, Math.round(cr * 1.18), fontFamily);
        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.fillText("✓", ccx, ccy + 1);
      }

      ctx.restore();
    }

    optY += oL.h + effOptGap;
  }

  // --- DRAW EXPLANATION (Box or 3 Structured Cards — smooth slide up from bottom) ---
  if (drawExpNow && layoutIncludesExp) {
    const ea = state.expAlpha !== undefined ? state.expAlpha : 1.0;
    const expStartY = curY + L.optsTotalH + L.expGap;
    const availExpH = Math.max(40 * scale, contentBot - expStartY);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, ea));
    ctx.translate(0, (1.0 - ea) * 52 * scale);

    if (expLayout === "cards" && L.expCardLayouts && L.expCardLayouts.length > 0) {
      const verticalCards = liftMode || isPortrait;
      const borderColors = { core: "#38BDF8", rule: "#34D399", elim: "#FB7185" };

      if (verticalCards) {
        let cyCard = expStartY;
        const remSpace = availExpH - L.expH;
        if (remSpace > 10 * scale) cyCard += Math.min(remSpace * 0.36, 34 * scale);

        for (const cL of L.expCardLayouts) {
          drawStructuredCard(ctx, padX, cyCard, cL, colors, borderColors[cL.card.kind] || colors.accent, fontFamily, scale);
          cyCard += cL.h + L.cardGap;
        }
      } else {
        let cxRight = contentRight;
        const startY = Math.max(expStartY, contentBot - L.expH);
        for (const cL of L.expCardLayouts) {
          const cx = cxRight - cL.cardW;
          drawStructuredCard(ctx, cx, startY, cL, colors, borderColors[cL.card.kind] || colors.accent, fontFamily, scale);
          cxRight = cx - L.cardGap;
        }
      }
    } else if (L.expBoxLines) {
      const boxH = liftMode
        ? Math.min(availExpH, Math.max(L.expH, availExpH * 0.94))
        : Math.min(availExpH, L.expH);
      const boxY = liftMode ? expStartY : Math.max(expStartY, contentBot - boxH);

      ctx.fillStyle = colors.exp_bg;
      ctx.strokeStyle = colors.exp_border || colors.accent;
      ctx.lineWidth = 2 * scale;
      roundRectPath(ctx, padX, boxY, contentW, boxH, 15 * scale);
      ctx.fill();
      ctx.stroke();

      // Right accent strip (golden/accent) for broadcast card clarity
      ctx.save();
      roundRectPath(ctx, padX, boxY, contentW, boxH, 15 * scale);
      ctx.clip();
      ctx.fillStyle = colors.exp_border || colors.accent;
      ctx.fillRect(contentRight - 6 * scale, boxY, 6 * scale, boxH);
      ctx.restore();

      const textH = L.expBoxLines.length * L.expLH;
      const textTopY = boxY + Math.max(L.expPadY, (boxH - textH) / 2);

      drawRichLines(ctx, L.expBoxLines, {
        xRight: contentRight - L.expPadX - 6 * scale,
        yTop: textTopY,
        fontSize: L.expFs,
        lineHeightPx: L.expLH,
        fontFamily,
        textColor: colors.text,
        accentColor: colors.accent,
        isLight: colors.is_light,
        maxLineWidth: L.expTextMaxW
      });
    }

    ctx.restore();
  }

  // --- WATERMARK ---
  drawWatermark(ctx, width, height, cfg, colors, assets);

  return {
    qFs: Math.round(L.qFs),
    optFs: Math.round(L.optFs),
    expFs: Math.round(L.expFs),
    fillPct: Math.min(100, Math.round((L.totalNeeded / Math.max(1, availAfterHeader)) * 100)),
    fitsAll: L.totalNeeded <= availAfterHeader + 2 && L.fitsHorizontal
  };
}

function drawStructuredCard(ctx, x, y, cL, colors, stripColor, fontFamily, scale) {
  ctx.save();
  ctx.fillStyle = colors.exp_bg;
  ctx.strokeStyle = colors.exp_border;
  ctx.lineWidth = 1.5 * scale;
  roundRectPath(ctx, x, y, cL.cardW, cL.h, 13 * scale);
  ctx.fill();
  ctx.stroke();

  ctx.save();
  roundRectPath(ctx, x, y, cL.cardW, cL.h, 13 * scale);
  ctx.clip();
  ctx.fillStyle = stripColor;
  ctx.fillRect(x + cL.cardW - 5 * scale, y, 5 * scale, cL.h);
  ctx.restore();

  ctx.font = fontStr(900, cL.headFs, fontFamily);
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors.accent;
  const headY = y + cL.cPadY + (cL.headFs * 1.3) / 2;
  ctx.fillText(`${cL.card.icon} ${cL.card.title}`, x + cL.cardW - cL.cPadX - 4 * scale, headY, cL.cardTextW);

  drawRichLines(ctx, cL.lines, {
    xRight: x + cL.cardW - cL.cPadX - 4 * scale,
    yTop: y + cL.cPadY + cL.headFs * 1.3 + 4 * scale,
    fontSize: cL.bodyFs,
    lineHeightPx: cL.bodyLH,
    fontFamily,
    textColor: colors.text,
    accentColor: colors.accent,
    isLight: colors.is_light,
    maxLineWidth: cL.cardTextW
  });
  ctx.restore();
}

/**
 * Draws a transition frame between canvasA (previous scene) and canvasB (next scene).
 */
export function drawTransitionFrame(ctx, canvasA, canvasB, kind, progress) {
  const w = ctx.canvas.width;
  const h = ctx.canvas.height;
  const p = Math.max(0, Math.min(1, progress));
  const e = p * p * (3.0 - 2.0 * p);

  ctx.save();
  if (kind === "slide") {
    const dx = Math.round(w * e);
    ctx.drawImage(canvasA, -dx, 0);
    ctx.drawImage(canvasB, w - dx, 0);
  } else if (kind === "zoom") {
    ctx.drawImage(canvasA, 0, 0);
    ctx.globalAlpha = e;
    const sc = 1.0 + 0.05 * (1.0 - e);
    const nw = w * sc;
    const nh = h * sc;
    ctx.drawImage(canvasB, (w - nw) / 2, (h - nh) / 2, nw, nh);
  } else {
    ctx.drawImage(canvasA, 0, 0);
    ctx.globalAlpha = e;
    ctx.drawImage(canvasB, 0, 0);
  }
  ctx.restore();
}
