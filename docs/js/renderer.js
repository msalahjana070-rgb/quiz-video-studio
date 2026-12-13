// High-DPI Canvas 2D Video Frame Renderer
// Faithfully matches ultra_silent_engine.py: RTL Arabic + LTR Chemistry isolation,
// keyword highlight pills, auto-fit scaling, lift & classic modes, 3-card layout,
// timers, patterns, intro/outro splash, watermark, diagrams, and scene transitions.

import { tokenizeRichText } from "./parser.js";

export const SIZE_DIMS = {
  "1280x720": [1280, 720],
  "1920x1080": [1920, 1080],
  "720x1280": [720, 1280],
  "1080x1920": [1080, 1920],
  "1080x1080": [1080, 1080]
};

export const THEMES = {
  navy_gold: {
    bg: "#0F172A", bg2: "#142038", accent: "#E6B84C", text: "#F8FAFC",
    opt_bg: "#1E293B", opt_border: "#334155", correct_bg: "#2E7D4B",
    correct_border: "#5AD47A", exp_bg: "#111B2E", exp_border: "#334155",
    muted: "#94A3B8", badge_text: "#0F172A", is_light: false
  },
  emerald_lab: {
    bg: "#061E1C", bg2: "#0B2E2B", accent: "#34D399", text: "#F0FDFA",
    opt_bg: "#0E3532", opt_border: "#1D5E57", correct_bg: "#059669",
    correct_border: "#6EE7B7", exp_bg: "#082724", exp_border: "#1D5E57",
    muted: "#99F6E4", badge_text: "#04201C", is_light: false
  },
  royal_purple: {
    bg: "#140E26", bg2: "#1F163A", accent: "#C084FC", text: "#FAF5FF",
    opt_bg: "#231942", opt_border: "#44337A", correct_bg: "#15803D",
    correct_border: "#4ADE80", exp_bg: "#1A1233", exp_border: "#44337A",
    muted: "#C4B5FD", badge_text: "#140E26", is_light: false
  },
  obsidian_gold: {
    bg: "#0B0D11", bg2: "#141820", accent: "#F59E0B", text: "#F9FAFB",
    opt_bg: "#191E28", opt_border: "#2E3646", correct_bg: "#166534",
    correct_border: "#4ADE80", exp_bg: "#12161E", exp_border: "#2E3646",
    muted: "#9CA3AF", badge_text: "#0B0D11", is_light: false
  },
  daylight_white: {
    bg: "#F4F7FB", bg2: "#FFFFFF", accent: "#D97706", text: "#0F172A",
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
 * Breaks rich text into wrapped visual lines for RTL Canvas rendering.
 * Optional prefixRun (e.g. "التعليل: ") is prepended to the first paragraph.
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
  const spaceW = (() => {
    ctx.font = fontStr(fontWeight, fontSize, fontFamily);
    return ctx.measureText(" ").width;
  })();

  const kwPadX = Math.max(5, Math.round(fontSize * 0.24));
  const chemPadX = Math.max(2, Math.round(fontSize * 0.10));

  for (let pIdx = 0; pIdx < paragraphs.length; pIdx++) {
    const runs = paragraphs[pIdx];
    const atoms = [];

    if (pIdx === 0 && prefixLabel) {
      ctx.font = fontStr(900, fontSize, fontFamily);
      atoms.push({
        kind: "label",
        text: prefixLabel,
        width: ctx.measureText(prefixLabel).width + spaceW * 0.6,
        weight: 900
      });
    }

    for (const run of runs) {
      if (run.kind === "chem") {
        ctx.font = fontStr(800, fontSize, fontFamily);
        const rawW = ctx.measureText(run.text).width;
        if (rawW + chemPadX * 2 > maxWidth && run.text.includes(" ")) {
          const parts = run.text.split(/(\s+)/).filter(Boolean);
          for (const part of parts) {
            if (/^\s+$/.test(part)) {
              atoms.push({ kind: "space", text: " ", width: spaceW });
            } else {
              atoms.push({
                kind: "chem",
                text: part,
                width: ctx.measureText(part).width + chemPadX * 2,
                padX: chemPadX,
                weight: 800
              });
            }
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
        atoms.push({
          kind: "kw",
          text: run.text,
          kwClass: run.kwClass,
          width: rawW + kwPadX * 2,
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
            atoms.push({
              kind: "text",
              text: piece,
              width: ctx.measureText(piece).width,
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
      if (curW + atom.width > maxWidth && curLine.length > 0 && atom.kind !== "space") {
        flushLine();
      }
      if (atom.kind === "space" && curLine.length === 0) continue;
      curLine.push(atom);
      curW += atom.width;
    }
    flushLine();
  }

  return lines;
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
  centerX = 0
}) {
  const kwPalette = isLight ? KW_STYLES_LIGHT : KW_STYLES_DARK;
  ctx.textBaseline = "middle";

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    const cy = yTop + i * lineHeightPx + lineHeightPx * 0.5;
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
  }
}

function drawBackground(ctx, width, height, colors, pattern, phase = 0) {
  const grad = ctx.createLinearGradient(0, 0, width * 0.26, height);
  grad.addColorStop(0, colors.bg2);
  grad.addColorStop(0.55, colors.bg);
  grad.addColorStop(1, colors.bg);
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, width, height);

  if (!pattern || pattern === "none") return;

  const driftX = (phase * 14) % 180;
  const driftY = (phase * 8.4) % 180;

  ctx.save();
  if (pattern === "grid") {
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
    ctx.globalAlpha = 0.15;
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
  const scale = width >= 1920 || height >= 1920 ? 1.3 : 1.0;

  ctx.save();
  ctx.globalAlpha = Math.max(0.05, Math.min(1, opacity));

  let imgW = 0, imgH = 0;
  if (logoImg) {
    const maxH = 68 * scale;
    const maxW = 160 * scale;
    const ratio = Math.min(maxW / logoImg.naturalWidth, maxH / logoImg.naturalHeight, 1);
    imgW = logoImg.naturalWidth * ratio;
    imgH = logoImg.naturalHeight * ratio;
  }

  const txtSize = (pos === "center" ? 60 : 25) * scale;
  ctx.font = fontStr(900, txtSize, cfg.fontFamily || "Cairo");
  const txtW = wmText ? ctx.measureText(wmText).width : 0;
  const gap = logoImg && wmText ? 12 * scale : 0;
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
    let x = 42 * scale;
    let y = height - 68 * scale - totalH;
    if (pos === "top-left") {
      x = 42 * scale;
      y = 84 * scale;
    } else if (pos === "bottom-right") {
      x = width - 42 * scale - totalW;
      y = height - 68 * scale - totalH;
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
  const scale = width >= 1920 || height >= 1920 ? 1.35 : 1.0;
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

  const titleSize = Math.round((isPortrait ? 44 : 56) * scale);
  const subSize = Math.round((isPortrait ? 24 : 30) * scale);
  const pillSize = Math.round((isPortrait ? 20 : 24) * scale);
  const maxW = width * 0.84;

  const titleLines = layoutRichParagraphs(ctx, title, {
    maxWidth: maxW, fontSize: titleSize, fontWeight: 900, fontFamily
  });
  const subLines = layoutRichParagraphs(ctx, sub, {
    maxWidth: maxW * 0.94, fontSize: subSize, fontWeight: 700, fontFamily
  });

  // Compute total stack height for vertical centering
  const gap = Math.round(22 * scale);
  let logoH = 0, logoW = 0;
  if (logoImg) {
    const r = Math.min((260 * scale) / logoImg.naturalWidth, (140 * scale) / logoImg.naturalHeight, 1);
    logoW = logoImg.naturalWidth * r;
    logoH = logoImg.naturalHeight * r;
  }
  const pillH = Math.round(pillSize * 1.9);
  const titleLH = titleSize * 1.35;
  const titleH = titleLines.length * titleLH;
  const barH = Math.round(6 * scale);
  const subLH = subSize * 1.5;
  const subH = subLines.length * subLH;
  let qrBox = 0;
  if (qrImg) qrBox = Math.round((isPortrait ? 180 : 200) * scale);

  const totalH =
    (logoH ? logoH + gap : 0) +
    (pill ? pillH + gap : 0) +
    titleH + gap +
    barH + gap +
    subH +
    (qrBox ? gap + qrBox : 0);

  let y = Math.max(40 * scale, (height - totalH) / 2 - 14 * scale);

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

  drawRichLines(ctx, titleLines, {
    xRight: width / 2,
    yTop: y,
    fontSize: titleSize,
    lineHeightPx: titleLH,
    fontFamily,
    textColor: colors.text,
    accentColor: colors.accent,
    isLight: colors.is_light,
    alignCenter: true,
    centerX: width / 2
  });
  y += titleH + gap;

  const barW = Math.round(220 * scale);
  ctx.fillStyle = colors.accent;
  roundRectPath(ctx, (width - barW) / 2, y, barW, barH, 99);
  ctx.fill();
  y += barH + gap;

  drawRichLines(ctx, subLines, {
    xRight: width / 2,
    yTop: y,
    fontSize: subSize,
    lineHeightPx: subLH,
    fontFamily,
    textColor: colors.muted,
    accentColor: colors.accent,
    isLight: colors.is_light,
    alignCenter: true,
    centerX: width / 2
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
    ctx.font = fontStr(700, Math.round(21 * scale), fontFamily);
    ctx.direction = "rtl";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = colors.muted;
    ctx.fillText(foot, width / 2, height - 38 * scale);
  }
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
  const is1080 = width >= 1920 || height >= 1920;
  const scale = is1080 ? 1.35 : 1.0;
  const fontFamily = cfg.fontFamily || "Cairo";

  drawBackground(ctx, width, height, colors, cfg.pattern, state.phase || 0);

  // Geometry metrics
  const padX = Math.round((isPortrait ? 32 : 44) * scale);
  const topbarPadTop = Math.round((isPortrait ? 28 : 18) * scale);
  const topbarPadBot = Math.round((isPortrait ? 16 : 13) * scale);
  const titleFontSz = Math.round((isPortrait ? 22 : 26) * scale);
  const counterFontSz = Math.round((isPortrait ? 20 : 24) * scale);
  const topbarH = topbarPadTop + Math.round(titleFontSz * 1.35) + topbarPadBot;

  const footerFontSz = Math.round((isPortrait ? 18 : 20) * scale);
  const footerH = Math.round((isPortrait ? 52 : 46) * scale);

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
  const maxTitleW = width - padX * 2 - counterW - 24 * scale;
  ctx.fillText(topTitle, width - padX, topMidY, Math.max(120, maxTitleW));

  // Bottom border line
  ctx.fillStyle = colors.accent;
  ctx.fillRect(0, topbarH - 2.5 * scale, width, 2.5 * scale);

  // Optional progress line
  if (cfg.showProgressLine) {
    const pct = Math.max(0, Math.min(1, (qIndex + 1) / Math.max(1, totalQ)));
    const pw = width * pct;
    ctx.fillStyle = colors.correct_border;
    ctx.fillRect(width - pw, topbarH - 4 * scale, pw, 4 * scale);
  }
  ctx.restore();

  // --- FOOTER ---
  const footY = height - footerH;
  ctx.save();
  ctx.fillStyle = "rgba(148, 163, 184, 0.20)";
  ctx.fillRect(0, footY, width, 1.5 * scale);

  const footMidY = footY + footerH / 2;
  ctx.font = fontStr(700, footerFontSz, fontFamily);
  ctx.fillStyle = colors.muted;
  ctx.textBaseline = "middle";
  ctx.direction = "rtl";

  if (cfg.footRight && cfg.footRight.trim()) {
    ctx.textAlign = "right";
    ctx.fillText(cfg.footRight.trim(), width - padX, footMidY);
  }
  if (cfg.footCenter && cfg.footCenter.trim()) {
    ctx.textAlign = isPortrait ? "left" : "center";
    ctx.fillText(cfg.footCenter.trim(), isPortrait ? padX : width / 2, footMidY);
  }
  ctx.restore();

  // --- CONTENT AREA ---
  const contentTop = topbarH + Math.round((isPortrait ? 20 : 16) * scale);
  const contentBot = footY - Math.round(12 * scale);
  const contentW = width - padX * 2;
  const contentRight = width - padX;
  let curY = contentTop;

  // Row 1: Q badge + Topic tag + Countdown Timer
  const badgeFontSz = Math.round(25 * scale);
  const badgeH = Math.round(42 * scale);
  const row1H = Math.max(badgeH, Math.round(52 * scale));

  // Q Badge (Right side)
  ctx.save();
  ctx.font = fontStr(900, badgeFontSz, fontFamily);
  const badgeTxt = `س ${q.num}`;
  const badgeW = Math.max(82 * scale, ctx.measureText(badgeTxt).width + 40 * scale);
  const badgeX = contentRight - badgeW;
  const badgeY = curY + (row1H - badgeH) / 2;

  ctx.shadowColor = "rgba(0,0,0,0.22)";
  ctx.shadowBlur = 12;
  ctx.shadowOffsetY = 4;
  ctx.fillStyle = colors.accent;
  roundRectPath(ctx, badgeX, badgeY, badgeW, badgeH, 13 * scale);
  ctx.fill();
  ctx.restore();

  ctx.save();
  ctx.font = fontStr(900, badgeFontSz, fontFamily);
  ctx.fillStyle = colors.badge_text;
  ctx.direction = "rtl";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(badgeTxt, badgeX + badgeW / 2, badgeY + badgeH / 2 + 1);

  // Optional Topic tag to the left of badge
  if (q.topic) {
    const tFont = Math.round(19 * scale);
    ctx.font = fontStr(800, tFont, fontFamily);
    const tw = ctx.measureText(q.topic).width + 28 * scale;
    const th = Math.round(34 * scale);
    const tx = badgeX - 14 * scale - tw;
    const ty = curY + (row1H - th) / 2;
    ctx.fillStyle = "rgba(148, 163, 184, 0.14)";
    roundRectPath(ctx, tx, ty, tw, th, 10 * scale);
    ctx.fill();
    ctx.fillStyle = colors.accent;
    ctx.fillText(q.topic, tx + tw / 2, ty + th / 2 + 1);
  }

  // Countdown Timer (Left side)
  if (state.timerNum > 0) {
    const tStyle = cfg.timerStyle || "ring";
    const frac = Math.max(0, Math.min(1, state.timerFrac !== undefined ? state.timerFrac : 1));
    if (tStyle === "pill") {
      const pw = Math.round(92 * scale);
      const ph = Math.round(40 * scale);
      const px = padX;
      const py = curY + (row1H - ph) / 2;
      ctx.fillStyle = colors.opt_bg;
      ctx.strokeStyle = colors.accent;
      ctx.lineWidth = 2 * scale;
      roundRectPath(ctx, px, py, pw, ph, 99);
      ctx.fill();
      ctx.stroke();
      ctx.font = fontStr(900, Math.round(22 * scale), fontFamily);
      ctx.fillStyle = colors.accent;
      ctx.textAlign = "center";
      ctx.fillText(`⏳ ${state.timerNum}`, px + pw / 2, py + ph / 2 + 1);
    } else if (tStyle === "bar") {
      const bw = Math.round(210 * scale);
      const bh = Math.round(15 * scale);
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
      // Ring timer
      const r = Math.round(23 * scale);
      const cx = padX + r + 4 * scale;
      const cy = curY + row1H / 2;
      ctx.lineWidth = 5 * scale;
      ctx.strokeStyle = "rgba(148,163,184,0.25)";
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();

      ctx.strokeStyle = colors.accent;
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.arc(cx, cy, r, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * frac);
      ctx.stroke();

      ctx.font = fontStr(900, Math.round(21 * scale), fontFamily);
      ctx.fillStyle = colors.accent;
      ctx.textAlign = "center";
      ctx.fillText(String(state.timerNum), cx, cy + 1);
    }
  }
  ctx.restore();

  curY += row1H + Math.round(10 * scale);

  // --- AUTO-FIT MEASUREMENT + LAYOUT ---
  const diagramImg = assets?.diagramMap?.get(q.num) || null;
  const lineHeightFactor = cfg.lineHeight || 1.52;
  const baseQSize = Math.round((cfg.qSize || 36) * scale * (q.questionRaw.length > 125 ? 0.84 : 1.0));
  const baseOptSize = Math.round((cfg.optSize || 27) * scale);
  const baseExpSize = Math.round((cfg.expSize || 24) * scale);
  const hlKw = !!cfg.highlightKw;
  const liftMode = !!state.liftedStage;
  const showExp = !!state.showExp && !!q.expRaw;
  const expLayout = cfg.expLayout || "box";

  // Diagram geometry
  let diagBoxW = 0, diagBoxH = 0;
  if (diagramImg) {
    const maxDW = Math.round((isPortrait ? Math.min(contentW * 0.72, 420) : 270) * scale);
    const maxDH = Math.round((isPortrait ? 210 : 185) * scale);
    const dr = Math.min(maxDW / diagramImg.naturalWidth, maxDH / diagramImg.naturalHeight, 1);
    diagBoxW = Math.round(diagramImg.naturalWidth * dr + 16 * scale);
    diagBoxH = Math.round(diagramImg.naturalHeight * dr + 16 * scale);
  }

  const qMaxW = (!isPortrait && diagramImg) ? (contentW - diagBoxW - 22 * scale) : contentW;
  const availAfterHeader = contentBot - curY;

  // Helper to measure full layout for given font sizes
  const computeLayout = (qFs, optFs, expFs) => {
    const qLH = qFs * (q.questionRaw.length > 125 ? Math.min(lineHeightFactor, 1.42) : lineHeightFactor);
    const qLines = layoutRichParagraphs(ctx, q.questionRaw, {
      maxWidth: qMaxW, fontSize: qFs, fontWeight: 800, fontFamily
    });
    let qBlockH = qLines.length * qLH;
    if (diagramImg) {
      if (isPortrait) qBlockH += 12 * scale + diagBoxH;
      else qBlockH = Math.max(qBlockH, diagBoxH);
    }

    const optGap = Math.round((isPortrait ? 13 : 10) * scale);
    const optPadX = Math.round((isPortrait ? 18 : 22) * scale);
    const optPadY = Math.round((isPortrait ? 12 : 9) * scale);
    const letterColW = Math.round(optFs * 1.45);
    const checkColW = liftMode ? Math.round(44 * scale) : 0;

    const optsToMeasure = liftMode ? [q.options[q.correctIndex]] : q.options;
    const effOptFs = liftMode ? Math.round(optFs * 1.12) : optFs;
    const optLH = effOptFs * 1.36;
    const optTextMaxW = contentW - optPadX * 2 - letterColW - checkColW - 18 * scale;

    const optLayouts = optsToMeasure.map((opt) => {
      const oLines = layoutRichParagraphs(ctx, opt.raw, {
        maxWidth: Math.max(120, optTextMaxW),
        fontSize: effOptFs,
        fontWeight: liftMode ? 900 : 700,
        fontFamily
      });
      const minH = Math.round((liftMode ? 72 : (isPortrait ? 66 : 54)) * scale);
      const h = Math.max(minH, oLines.length * optLH + optPadY * 2);
      return { opt, lines: oLines, h, optLH, effOptFs };
    });

    const optsTotalH = optLayouts.reduce((s, o) => s + o.h, 0) + Math.max(0, optLayouts.length - 1) * optGap;

    // Explanation measurement
    let expH = 0;
    let expBoxLines = null;
    let expLH = 0;
    let expCardLayouts = null;
    let cardGap = Math.round(10 * scale);
    const expPadX = Math.round((liftMode ? 24 : 20) * scale);
    const expPadY = Math.round((liftMode ? 16 : 12) * scale);

    if (showExp) {
      if (expLayout === "cards" && q.cards && q.cards.length > 0) {
        const verticalCards = liftMode || isPortrait;
        const cPadX = Math.round((verticalCards ? 18 : 14) * scale);
        const cPadY = Math.round((verticalCards ? 12 : 10) * scale);
        const headFs = Math.round(expFs * (verticalCards ? 0.88 : 0.78));
        const bodyFs = Math.round(expFs * (verticalCards ? 0.96 : 0.86));
        const bodyLH = bodyFs * 1.48;
        const cardW = verticalCards
          ? contentW
          : (contentW - cardGap * (q.cards.length - 1)) / q.cards.length;

        expCardLayouts = q.cards.map((c) => {
          const cLines = layoutRichParagraphs(ctx, c.raw, {
            maxWidth: Math.max(100, cardW - cPadX * 2 - 8 * scale),
            fontSize: bodyFs,
            fontWeight: 700,
            fontFamily,
            highlightKw: hlKw
          });
          const h = cPadY * 2 + headFs * 1.35 + 6 * scale + cLines.length * bodyLH;
          return { card: c, lines: cLines, h, headFs, bodyFs, bodyLH, cardW, cPadX, cPadY };
        });

        if (verticalCards) {
          expH = expCardLayouts.reduce((s, c) => s + c.h, 0) + cardGap * (expCardLayouts.length - 1);
        } else {
          const maxCardH = Math.max(...expCardLayouts.map((c) => c.h));
          expCardLayouts.forEach((c) => { c.h = maxCardH; });
          expH = maxCardH;
        }
      } else {
        const effExpFs = liftMode ? Math.round(expFs * 1.06) : expFs;
        expLH = effExpFs * (liftMode ? 1.62 : 1.54);
        expBoxLines = layoutRichParagraphs(ctx, q.expRaw, {
          maxWidth: Math.max(120, contentW - expPadX * 2 - 6 * scale),
          fontSize: effExpFs,
          fontWeight: 700,
          fontFamily,
          highlightKw: hlKw,
          prefixLabel: "التعليل:"
        });
        expH = expBoxLines.length * expLH + expPadY * 2;
      }
    }

    const qGap = Math.round(14 * scale);
    const expGap = showExp ? Math.round(12 * scale) : 0;
    const totalNeeded = qBlockH + qGap + optsTotalH + expGap + expH;

    return {
      qFs, optFs, expFs, qLH, qLines, qBlockH, qGap,
      optGap, optPadX, optPadY, letterColW, checkColW, optLayouts, optsTotalH,
      expGap, expH, expBoxLines, expLH, expPadX, expPadY, expCardLayouts, cardGap,
      totalNeeded
    };
  };

  // Auto-fit loop: first shrink explanation, then question & options if still overflowing
  let qFs = baseQSize;
  let optFs = baseOptSize;
  let expFs = baseExpSize;
  let L = computeLayout(qFs, optFs, expFs);

  if (L.totalNeeded > availAfterHeader && showExp) {
    for (let step = 1; step <= 14; step++) {
      const ratio = Math.max(0.54, 1.0 - step * 0.045);
      expFs = Math.max(Math.round(14 * scale), Math.round(baseExpSize * ratio));
      L = computeLayout(qFs, optFs, expFs);
      if (L.totalNeeded <= availAfterHeader) break;
    }
  }
  if (L.totalNeeded > availAfterHeader) {
    for (let step = 1; step <= 8; step++) {
      const ratio = Math.max(0.66, 1.0 - step * 0.05);
      qFs = Math.max(Math.round(18 * scale), Math.round(baseQSize * ratio));
      optFs = Math.max(Math.round(16 * scale), Math.round(baseOptSize * Math.max(0.75, ratio)));
      L = computeLayout(qFs, optFs, expFs);
      if (L.totalNeeded <= availAfterHeader) break;
    }
  }

  // --- DRAW QUESTION + DIAGRAM ---
  drawRichLines(ctx, L.qLines, {
    xRight: contentRight,
    yTop: curY,
    fontSize: L.qFs,
    lineHeightPx: L.qLH,
    fontFamily,
    textColor: colors.text,
    accentColor: colors.accent,
    isLight: colors.is_light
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
    const padD = Math.round(8 * scale);
    ctx.drawImage(diagramImg, dx + padD, dy + padD, diagBoxW - padD * 2, diagBoxH - padD * 2);
    ctx.restore();
  }

  curY += L.qBlockH + L.qGap;

  // --- DRAW OPTIONS ---
  const optAnimIdx = state.optAnimIdx !== undefined ? state.optAnimIdx : -1;
  const optAnimP = state.optAnimP !== undefined ? state.optAnimP : 1.0;
  const popScale = state.popScale !== undefined ? state.popScale : 1.0;
  const liftP = state.liftP !== undefined ? state.liftP : 1.0;
  const visibleOpts = state.visibleOpts !== undefined ? state.visibleOpts : q.options.length;
  const revealAnswer = !!state.revealAnswer;

  let optY = curY;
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
        const startOffset = q.correctIndex * (66 * scale) * (1.0 - liftP);
        ty = startOffset;
        sc = 1.0 + 0.03 * Math.sin(liftP * Math.PI);
      } else {
        if (revealAnswer && !isCorrect) alpha = 0.45;
        if (i === optAnimIdx) {
          alpha *= optAnimP;
          ty = (1.0 - optAnimP) * 20 * scale;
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

      // Box background & border
      const highlighted = liftMode || (revealAnswer && isCorrect);
      if (highlighted) {
        ctx.shadowColor = "rgba(46, 204, 113, 0.36)";
        ctx.shadowBlur = 24 * scale;
        ctx.shadowOffsetY = liftMode ? 6 * scale : 0;
      }
      ctx.fillStyle = highlighted ? colors.correct_bg : colors.opt_bg;
      ctx.strokeStyle = highlighted ? colors.correct_border : colors.opt_border;
      ctx.lineWidth = (highlighted ? 3 : 2) * scale;
      roundRectPath(ctx, padX, optY, contentW, oL.h, 14 * scale);
      ctx.fill();
      ctx.shadowColor = "transparent";
      ctx.stroke();

      // Letter badge (Right side)
      ctx.font = fontStr(900, Math.round(oL.effOptFs * 1.02), fontFamily);
      ctx.direction = "rtl";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillStyle = highlighted ? "#FFFFFF" : colors.accent;
      const letterX = contentRight - L.optPadX - L.letterColW / 2;
      ctx.fillText(oL.opt.letter, letterX, optY + oL.h / 2 + 1);

      // Option text
      const textXRight = contentRight - L.optPadX - L.letterColW - 10 * scale;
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
        forceWhite: highlighted
      });

      // Check circle in Lift mode (Left side)
      if (liftMode) {
        const cr = Math.round(19 * scale);
        const ccx = padX + L.optPadX + cr;
        const ccy = optY + oL.h / 2;
        ctx.fillStyle = "rgba(255,255,255,0.22)";
        ctx.beginPath();
        ctx.arc(ccx, ccy, cr, 0, Math.PI * 2);
        ctx.fill();
        ctx.font = fontStr(900, Math.round(23 * scale), fontFamily);
        ctx.fillStyle = "#FFFFFF";
        ctx.textAlign = "center";
        ctx.fillText("✓", ccx, ccy + 1);
      }

      ctx.restore();
    }

    optY += oL.h + L.optGap;
  }

  // --- DRAW EXPLANATION (Box or 3 Structured Cards) ---
  if (showExp) {
    const ea = state.expAlpha !== undefined ? state.expAlpha : 1.0;
    const expStartY = liftMode
      ? curY + L.optsTotalH + L.expGap
      : Math.max(curY + L.optsTotalH + L.expGap, contentBot - L.expH);

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, ea));
    ctx.translate(0, (1.0 - ea) * 20 * scale);

    if (expLayout === "cards" && L.expCardLayouts && L.expCardLayouts.length > 0) {
      const verticalCards = liftMode || isPortrait;
      const borderColors = { core: "#56B4FF", rule: "#34D399", elim: "#FB7185" };

      if (verticalCards) {
        let cyCard = expStartY;
        // Center cards vertically if extra room in lift mode
        const remSpace = contentBot - expStartY - L.expH;
        if (remSpace > 12 * scale) cyCard += Math.min(remSpace * 0.35, 36 * scale);

        for (const cL of L.expCardLayouts) {
          drawStructuredCard(ctx, padX, cyCard, cL, colors, borderColors[cL.card.kind] || colors.accent, fontFamily, scale);
          cyCard += cL.h + L.cardGap;
        }
      } else {
        // Horizontal row from Right to Left
        let cxRight = contentRight;
        for (const cL of L.expCardLayouts) {
          const cx = cxRight - cL.cardW;
          drawStructuredCard(ctx, cx, expStartY, cL, colors, borderColors[cL.card.kind] || colors.accent, fontFamily, scale);
          cxRight = cx - L.cardGap;
        }
      }
    } else if (L.expBoxLines) {
      const boxH = liftMode ? Math.min(contentBot - expStartY, Math.max(L.expH, (contentBot - expStartY) * 0.72)) : Math.min(contentBot - expStartY, L.expH);
      const effExpFs = liftMode ? Math.round(L.expFs * 1.06) : L.expFs;

      ctx.fillStyle = colors.exp_bg;
      ctx.strokeStyle = liftMode ? colors.accent : colors.exp_border;
      ctx.lineWidth = 2 * scale;
      roundRectPath(ctx, padX, expStartY, contentW, boxH, 15 * scale);
      ctx.fill();
      ctx.stroke();

      if (liftMode) {
        // Right accent strip
        ctx.save();
        roundRectPath(ctx, padX, expStartY, contentW, boxH, 15 * scale);
        ctx.clip();
        ctx.fillStyle = colors.accent;
        ctx.fillRect(contentRight - 6 * scale, expStartY, 6 * scale, boxH);
        ctx.restore();
      }

      drawRichLines(ctx, L.expBoxLines, {
        xRight: contentRight - L.expPadX - (liftMode ? 4 * scale : 0),
        yTop: expStartY + L.expPadY,
        fontSize: effExpFs,
        lineHeightPx: L.expLH,
        fontFamily,
        textColor: colors.text,
        accentColor: colors.accent,
        isLight: colors.is_light
      });
    }

    ctx.restore();
  }

  // --- WATERMARK ---
  drawWatermark(ctx, width, height, cfg, colors, assets);
}

function drawStructuredCard(ctx, x, y, cL, colors, stripColor, fontFamily, scale) {
  ctx.save();
  ctx.fillStyle = colors.exp_bg;
  ctx.strokeStyle = colors.exp_border;
  ctx.lineWidth = 1.5 * scale;
  roundRectPath(ctx, x, y, cL.cardW, cL.h, 14 * scale);
  ctx.fill();
  ctx.stroke();

  // Right colored border strip
  ctx.save();
  roundRectPath(ctx, x, y, cL.cardW, cL.h, 14 * scale);
  ctx.clip();
  ctx.fillStyle = stripColor;
  ctx.fillRect(x + cL.cardW - 5 * scale, y, 5 * scale, cL.h);
  ctx.restore();

  // Card header
  ctx.font = fontStr(900, cL.headFs, fontFamily);
  ctx.direction = "rtl";
  ctx.textAlign = "right";
  ctx.textBaseline = "middle";
  ctx.fillStyle = colors.accent;
  const headY = y + cL.cPadY + (cL.headFs * 1.35) / 2;
  ctx.fillText(`${cL.card.icon} ${cL.card.title}`, x + cL.cardW - cL.cPadX - 4 * scale, headY);

  // Card body
  drawRichLines(ctx, cL.lines, {
    xRight: x + cL.cardW - cL.cPadX - 4 * scale,
    yTop: y + cL.cPadY + cL.headFs * 1.35 + 4 * scale,
    fontSize: cL.bodyFs,
    lineHeightPx: cL.bodyLH,
    fontFamily,
    textColor: colors.text,
    accentColor: colors.accent,
    isLight: colors.is_light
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
    // fade
    ctx.drawImage(canvasA, 0, 0);
    ctx.globalAlpha = e;
    ctx.drawImage(canvasB, 0, 0);
  }
  ctx.restore();
}
