// Arabic MCQ parser, chemical/math expression detector, keyword highlighter, and 3-card splitter

const ARABIC_DIGITS = {
  "٠": "0", "١": "1", "٢": "2", "٣": "3", "٤": "4",
  "٥": "5", "٦": "6", "٧": "7", "٨": "8", "٩": "9"
};

export function toEngDigits(s) {
  return String(s || "").replace(/[٠-٩]/g, (d) => ARABIC_DIGITS[d] || d);
}

const SCRIPTS = "₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻";
const CHEM_TOKEN = `(?:[0-9]*[A-Za-zρ][A-Za-z0-9_${SCRIPTS}]*(?:\\([A-Za-z0-9_${SCRIPTS}]+\\)[0-9${SCRIPTS}]*)*)`;
export const CHEM_EXPR_PAT = new RegExp(
  `${CHEM_TOKEN}(?:\\s*(?:[+=<>←→⇌,/\\-])\\s*${CHEM_TOKEN})*`,
  "g"
);

const KW_GROUPS = [
  ["kw-precip", [
    "راسب أبيض جيلاتيني", "الراسب الأبيض", "راسب أبيض", "راسب أسود", "راسب أصفر",
    "راسب بني محمر", "راسب", "بيضاء", "صفراء", "الأحمر", "أسود", "البرتقالي", "للأخضر", "أخضر"
  ]],
  ["kw-inc", [
    "تزداد إلى الضعف", "بزيادة", "بتزيد", "تزداد", "يزيد", "زيادة", "أكبر", "أعلى",
    "اتزان", "الاتزان", "يتساوى", "اتساوت", "عكسي", "مذبذب", "المذبذب", "موجب", "صحيحة", "طردياً"
  ]],
  ["kw-dec", [
    "مش بتتفاعل", "مش بتذوب", "مش مذبذب", "مش بيزيد", "مش بيأثر", "مش هي",
    "تفاعل تام", "إناء مفتوح", "بتقل", "بيقل", "تقل", "يقل", "نقص", "أصغر",
    "غلط", "خطأ", "مفيش", "ميديش", "سالب"
  ]],
  ["kw-proc", [
    "الانحلال الحراري", "بالانحلال الحراري", "انحلال حراري",
    "التحميص", "بتحميص", "تحميص",
    "العامل المختزل", "بالاختزال", "الاختزال", "اختزال", "وتختزل",
    "العامل المؤكسد", "الأكسدة", "أكسدة", "بتؤكسد", "تؤكسد", "تأكسد",
    "التكسير", "تلبيد", "بالتعقيد", "تأين جزئي", "التوازي", "التوالي"
  ]]
];

const KW_TO_CLS = new Map();
const ALL_KWS = [];
for (const [cls, words] of KW_GROUPS) {
  for (const w of words) {
    if (!KW_TO_CLS.has(w)) {
      KW_TO_CLS.set(w, cls);
      ALL_KWS.push(w);
    }
  }
}
ALL_KWS.sort((a, b) => b.length - a.length);

function escapeRegex(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const KW_PAT = new RegExp(
  `(?<![\\u0621-\\u064A\\u066E-\\u06D3])(?:${ALL_KWS.map(escapeRegex).join("|")})(?![\\u0621-\\u064A\\u066E-\\u06D3])`,
  "g"
);

/**
 * Splits a text into lines, each line being an array of rich runs:
 * { kind: "text" | "chem" | "kw", text: string, kwClass?: string }
 */
export function tokenizeRichText(text, highlightKw = false) {
  const lines = String(text || "").split("\n");
  return lines.map((line) => {
    const runs = [];
    CHEM_EXPR_PAT.lastIndex = 0;
    let last = 0;
    let m;
    while ((m = CHEM_EXPR_PAT.exec(line)) !== null) {
      const start = m.index;
      const end = start + m[0].length;
      if (start > last) {
        pushArabicChunk(runs, line.slice(last, start), highlightKw);
      }
      runs.push({ kind: "chem", text: m[0] });
      last = end;
    }
    if (last < line.length) {
      pushArabicChunk(runs, line.slice(last), highlightKw);
    }
    return runs;
  });
}

function pushArabicChunk(runs, chunk, highlightKw) {
  if (!chunk) return;
  if (!highlightKw) {
    runs.push({ kind: "text", text: chunk });
    return;
  }
  KW_PAT.lastIndex = 0;
  let last = 0;
  let m;
  while ((m = KW_PAT.exec(chunk)) !== null) {
    const start = m.index;
    const end = start + m[0].length;
    if (start > last) {
      runs.push({ kind: "text", text: chunk.slice(last, start) });
    }
    runs.push({
      kind: "kw",
      text: m[0],
      kwClass: KW_TO_CLS.get(m[0]) || "kw-proc"
    });
    last = end;
  }
  if (last < chunk.length) {
    runs.push({ kind: "text", text: chunk.slice(last) });
  }
}

function hasChemExpr(text) {
  CHEM_EXPR_PAT.lastIndex = 0;
  return CHEM_EXPR_PAT.test(text || "");
}

export function splitIntoStructuredCards(expText) {
  const text = (expText || "").trim();
  if (!text) return [];

  let sents = text.split(/(?<=[\.؟!])\s+/).map((s) => s.trim()).filter(Boolean);
  if (sents.length === 1) {
    let pieces = [sents[0]];
    const splitters = [
      /(?<=،)\s*(?=لكن|أما|يبقى|وبعدين|وبعدها|وأخيرًا|وفي الآخر|والكلور|والأكسجين|والمختزل|لذلك)/,
      /(?<=:)\s+/
    ];
    for (const pat of splitters) {
      const nxt = [];
      for (const p of pieces) {
        if (p.length > 65) {
          nxt.push(...p.split(pat).map((x) => x.trim()).filter(Boolean));
        } else {
          nxt.push(p);
        }
      }
      pieces = nxt;
    }
    sents = pieces;
  }

  const refined = [];
  for (const s of sents) {
    const colonIdx = s.indexOf(":");
    if (colonIdx !== -1) {
      const left = s.slice(0, colonIdx).trim();
      const right = s.slice(colonIdx + 1).trim();
      if (left.length >= 18 && right.length >= 15 && hasChemExpr(right)) {
        refined.push(left + ".");
        refined.push(right);
        continue;
      }
    }
    refined.push(s);
  }
  sents = refined.map((x) => x.replace(/[،,]+$/, "").trim()).filter(Boolean);

  const elimMarkers = [
    "غلط", "خطأ", "أما ", "مش بتتفاعل", "مش هي", "ميديش",
    "مش بتذوب", "مش بيأثر", "مش بيزيد", "الاختيار ("
  ];
  const conclMarkers = ["يبقى ", "وأخيرًا", "وفي الآخر", "فتخلصنا", "يعني مش", "لذلك "];

  const hasAny = (str, list) => list.some((m) => str.includes(m));
  const coreParts = [];
  const ruleParts = [];
  const elimParts = [];

  if (sents.length === 1) {
    coreParts.push(sents[0]);
  } else if (sents.length === 2) {
    coreParts.push(sents[0]);
    if (hasAny(sents[1], elimMarkers)) {
      elimParts.push(sents[1]);
    } else if (
      hasChemExpr(sents[1]) ||
      ["تحميص", "اختزال", "أكسدة", "انحلال", "→", "=", ">"].some((k) => sents[1].includes(k))
    ) {
      ruleParts.push(sents[1]);
    } else {
      elimParts.push(sents[1]);
    }
  } else {
    coreParts.push(sents[0]);
    for (let idx = 1; idx < sents.length; idx++) {
      const s = sents[idx];
      const isLast = idx === sents.length - 1;
      const isElim = hasAny(s, elimMarkers);
      const isChem = hasChemExpr(s);
      if (isElim && (isLast || idx >= sents.length - 2)) {
        elimParts.push(s);
      } else if (isLast && hasAny(s, conclMarkers) && elimParts.length === 0) {
        elimParts.push(s);
      } else if (isChem || ruleParts.length === 0) {
        ruleParts.push(s);
      } else {
        elimParts.push(s);
      }
    }
  }

  const cards = [];
  if (coreParts.length) {
    cards.push({
      kind: "core",
      icon: "💡",
      title: "الفكرة الأساسية",
      raw: coreParts.join(" ")
    });
  }
  if (ruleParts.length) {
    const joinedR = ruleParts.join(" ");
    const hasEq = ["→", "=", "+", ">", "/", "Fe", "Mn", "CH", "CO", "Al", "NH", "Cl"].some((sym) =>
      joinedR.includes(sym)
    );
    cards.push({
      kind: "rule",
      icon: "⚗️",
      title: hasEq ? "المعادلة والقاعدة" : "القاعدة والخطوات",
      raw: joinedR
    });
  }
  if (elimParts.length) {
    const joinedE = elimParts.join(" ");
    const isElim = hasAny(joinedE, elimMarkers);
    cards.push({
      kind: "elim",
      icon: isElim ? "❌" : "🎯",
      title: isElim ? "ليه باقي الاختيارات غلط" : "الخلاصة",
      raw: joinedE
    });
  }
  return cards;
}

export function parseQuestionsText(rawText) {
  const lines = String(rawText || "").replace(/\r\n/g, "\n").split("\n");
  const qStartPat = /^\s*(?:س\s*)?([٠-٩0-9]+)\s*[-–\.\):]\s*(?:السؤال\s*[:：]?\s*)?(.*)$/;
  const optPat = /^\s*([أبجده])\s*[\)\-\.،:]\s*(.+)$/;
  const ansPat = /^\s*(?:الإجابة|الاجابة|الإجابه|الاجابه)\s*(?:الصحيحة)?\s*[:：]\s*(.*)$/;
  const expPat = /^\s*(?:التعليل|التفسير|الشرح)\s*[:：]\s*(.*)$/;
  const topicPat = /^\s*(?:الموضوع|العنوان|الدرس)\s*[:：]\s*(.*)$/;

  const questions = [];
  let cur = null;
  let mode = null;

  const finalize = (item) => {
    if (!item) return;
    const qText = item.qLines.join("\n").trim();
    const expText = item.expLines.join(" ").trim();
    if (!qText || !item.options.length) return;

    let corrIdx = 0;
    let corrLetter = item.options[0].letter;
    const ansRaw = item.answerRaw.trim();
    const mLet = ansRaw.match(/^[\(\[]?\s*([أبجده])\s*[\)\]\-\.]?/);
    if (mLet) {
      corrLetter = mLet[1];
      const found = item.options.findIndex((o) => o.letter === corrLetter);
      if (found >= 0) corrIdx = found;
    } else {
      const found = item.options.findIndex((o) => o.raw && ansRaw.includes(o.raw));
      if (found >= 0) {
        corrIdx = found;
        corrLetter = item.options[found].letter;
      }
    }

    const numInt = parseInt(toEngDigits(item.numStr), 10) || (questions.length + 1);
    const cards = splitIntoStructuredCards(expText);
    questions.push({
      num: numInt,
      topic: item.topic,
      questionRaw: qText,
      options: item.options.map((o) => ({ letter: o.letter, raw: o.raw })),
      correctIndex: corrIdx,
      correctLetter: corrLetter,
      expRaw: expText,
      cards,
      image: null
    });
  };

  for (const line of lines) {
    const s = line.trim();
    if (!s) continue;

    const mQ = line.match(qStartPat);
    if (mQ && (line.includes("السؤال") || !cur || cur.options.length >= 2)) {
      finalize(cur);
      cur = {
        numStr: mQ[1],
        topic: "",
        qLines: mQ[2].trim() ? [mQ[2].trim()] : [],
        options: [],
        answerRaw: "",
        expLines: []
      };
      mode = "q";
      continue;
    }
    if (!cur) continue;

    const mT = line.match(topicPat);
    if (mT) {
      cur.topic = mT[1].trim();
      continue;
    }

    const mO = line.match(optPat);
    if (mO && (mode === "q" || mode === "opt")) {
      cur.options.push({ letter: mO[1], raw: mO[2].trim() });
      mode = "opt";
      continue;
    }

    const mA = line.match(ansPat);
    if (mA) {
      cur.answerRaw = mA[1].trim();
      mode = "ans";
      continue;
    }

    const mE = line.match(expPat);
    if (mE) {
      if (mE[1].trim()) cur.expLines.push(mE[1].trim());
      mode = "exp";
      continue;
    }

    if (mode === "q") cur.qLines.push(s);
    else if (mode === "exp") cur.expLines.push(s);
    else if (mode === "ans") cur.answerRaw += " " + s;
  }

  finalize(cur);
  return questions;
}

/**
 * Serializes an array of question objects back into canonical Arabic MCQ text
 * so Visual Card Editor edits stay 100% synced with Bulk Text Editor and Server API.
 */
export function serializeQuestionsToText(questions) {
  const letters = ["أ", "ب", "ج", "د", "ه"];
  return (questions || []).map((q, idx) => {
    const num = Number.isFinite(q.num) && q.num > 0 ? q.num : idx + 1;
    const lines = [`${num} - السؤال: ${(q.questionRaw || "").trim()}`];
    if (q.topic && q.topic.trim()) {
      lines.push(`الموضوع: ${q.topic.trim()}`);
    }
    const opts = (q.options || []).length ? q.options : [
      { letter: "أ", raw: "الاختيار الأول" },
      { letter: "ب", raw: "الاختيار الثاني" }
    ];
    opts.forEach((o, oi) => {
      const letChar = o.letter || letters[oi] || "أ";
      lines.push(`${letChar}) ${(o.raw || "").trim()}`);
    });
    const ci = Math.max(0, Math.min(opts.length - 1, q.correctIndex || 0));
    const corrOpt = opts[ci];
    const corrLet = corrOpt.letter || letters[ci] || "أ";
    lines.push(`الإجابة: ${corrLet}) ${(corrOpt.raw || "").trim()}`);
    if (q.expRaw && q.expRaw.trim()) {
      lines.push(`التعليل: ${q.expRaw.trim()}`);
    }
    return lines.join("\n");
  }).join("\n\n");
}

