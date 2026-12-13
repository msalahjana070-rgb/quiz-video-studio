import os
import re
import sys
import json
import math
import time
import wave
import base64
import mimetypes
import html as html_lib
import asyncio
import subprocess
import numpy as np
from PIL import Image
from playwright.async_api import async_playwright

ARABIC_DIGITS = str.maketrans("٠١٢٣٤٥٦٧٨٩", "0123456789")

def to_eng_digits(s: str) -> str:
    return (s or "").translate(ARABIC_DIGITS)

def img_file_to_data_uri(path: str) -> str:
    if not path or not os.path.exists(path):
        return ""
    mime, _ = mimetypes.guess_type(path)
    if not mime:
        mime = "image/png"
    with open(path, "rb") as f:
        b64 = base64.b64encode(f.read()).decode("ascii")
    return f"data:{mime};base64,{b64}"

SCRIPTS = r"₀₁₂₃₄₅₆₇₈₉⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻"
CHEM_TOKEN = rf"(?:[0-9]*[A-Za-z][A-Za-z0-9{SCRIPTS}]*(?:\([A-Za-z0-9{SCRIPTS}]+\)[0-9{SCRIPTS}]*)*)"
CHEM_EXPR_PAT = re.compile(rf"{CHEM_TOKEN}(?:\s*(?:[+=<>←→⇌,/])\s*{CHEM_TOKEN})*")

KW_GROUPS = [
    ("kw-precip", [
        "راسب أبيض", "الراسب الأبيض", "راسب أسود", "راسب أصفر", "راسب بني محمر",
        "راسب أبيض جيلاتيني", "راسب", "بيضاء", "صفراء", "الأحمر", "أسود", "البرتقالي", "للأخضر", "أخضر"
    ]),
    ("kw-inc", [
        "بزيادة", "بتزيد", "يزيد", "زيادة", "أكبر", "أعلى", "اتزان", "الاتزان",
        "يتساوى", "اتساوت", "عكسي", "مذبذب", "المذبذب", "موجب", "صحيحة"
    ]),
    ("kw-dec", [
        "بتقل", "بيقل", "يقل", "نقص", "غلط", "خطأ", "مفيش", "مش بتتفاعل", "مش بتذوب",
        "ميديش", "مش مذبذب", "مش بيزيد", "مش هي", "تفاعل تام", "إناء مفتوح", "سالب"
    ]),
    ("kw-proc", [
        "الانحلال الحراري", "بالانحلال الحراري", "انحلال حراري",
        "التحميص", "بتحميص", "تحميص",
        "الاختزال", "بالاختزال", "اختزال", "وتختزل", "العامل المختزل",
        "الأكسدة", "أكسدة", "بتؤكسد", "تؤكسد", "العامل المؤكسد",
        "التكسير", "تلبيد", "بالتعقيد", "تأين جزئي", "تأكسد"
    ]),
]

_ALL_KWS = []
_KW_TO_CLS = {}
for _cls, _words in KW_GROUPS:
    for _w in _words:
        _ALL_KWS.append(_w)
        _KW_TO_CLS[_w] = _cls
_ALL_KWS.sort(key=len, reverse=True)
KW_PAT = re.compile(
    r"(?<![\u0621-\u064A\u066E-\u06D3])(?:" + "|".join(re.escape(w) for w in _ALL_KWS) + r")(?![\u0621-\u064A\u066E-\u06D3])"
)

def highlight_ar_segment(seg: str) -> str:
    esc = html_lib.escape(seg)
    def repl(m):
        w = m.group(0)
        cls = _KW_TO_CLS.get(w, "kw-proc")
        return f'<span class="kw {cls}">{w}</span>'
    return KW_PAT.sub(repl, esc)

def wrap_chem_html(text: str, highlight_kw: bool = False) -> str:
    out_lines = []
    for line in (text or "").splitlines():
        parts = []
        last = 0
        for m in CHEM_EXPR_PAT.finditer(line):
            start, end = m.span()
            if start > last:
                chunk = line[last:start]
                parts.append(highlight_ar_segment(chunk) if highlight_kw else html_lib.escape(chunk))
            val = m.group(0)
            parts.append(f'<span class="chem" dir="ltr">{html_lib.escape(val)}</span>')
            last = end
        if last < len(line):
            chunk = line[last:]
            parts.append(highlight_ar_segment(chunk) if highlight_kw else html_lib.escape(chunk))
        out_lines.append("".join(parts))
    return "<br>".join(out_lines)

def split_into_structured_cards(exp_text: str, correct_letter: str):
    text = (exp_text or "").strip()
    if not text:
        return []
    sents = [s.strip() for s in re.split(r'(?<=[\.؟!])\s+', text) if s.strip()]
    if len(sents) == 1:
        pieces = [sents[0]]
        for pat in (
            r'(?<=،)\s*(?=لكن|أما|يبقى|وبعدين|وبعدها|وأخيرًا|وفي الآخر|والكلور|والأكسجين|والمختزل)',
            r'(?<=:)\s+',
        ):
            nxt = []
            for p in pieces:
                if len(p) > 65:
                    nxt.extend([x.strip() for x in re.split(pat, p) if x.strip()])
                else:
                    nxt.append(p)
            pieces = nxt
        sents = pieces

    refined = []
    for s in sents:
        if ":" in s:
            left, right = s.split(":", 1)
            if len(left.strip()) >= 18 and len(right.strip()) >= 15 and CHEM_EXPR_PAT.search(right):
                refined.append(left.strip() + ".")
                refined.append(right.strip())
                continue
        refined.append(s)
    sents = [x.rstrip("،,").strip() for x in refined if x.strip()]

    elim_markers = ("غلط", "خطأ", "أما ", "مش بتتفاعل", "مش هي", "ميديش", "مش بتذوب", "مش بيأثر", "مش بيزيد", "الاختيار (")
    concl_markers = ("يبقى ", "وأخيرًا", "وفي الآخر", "فتخلصنا", "يعني مش")

    core_parts, rule_parts, elim_parts = [], [], []
    if len(sents) == 1:
        core_parts = sents
    elif len(sents) == 2:
        core_parts = [sents[0]]
        if any(m in sents[1] for m in elim_markers):
            elim_parts = [sents[1]]
        elif CHEM_EXPR_PAT.search(sents[1]) or any(k in sents[1] for k in ("تحميص", "اختزال", "أكسدة", "انحلال", "→", "=", ">")):
            rule_parts = [sents[1]]
        else:
            elim_parts = [sents[1]]
    else:
        core_parts.append(sents[0])
        for idx, s in enumerate(sents[1:], start=1):
            is_last = (idx == len(sents) - 1)
            has_elim = any(m in s for m in elim_markers)
            has_chem = bool(CHEM_EXPR_PAT.search(s))
            if has_elim and (is_last or idx >= len(sents) - 2):
                elim_parts.append(s)
            elif is_last and any(m in s for m in concl_markers) and not elim_parts:
                elim_parts.append(s)
            elif has_chem or not rule_parts:
                rule_parts.append(s)
            else:
                elim_parts.append(s)

    cards = []
    if core_parts:
        cards.append({"kind": "core", "icon": "💡", "title": "الفكرة الأساسية", "raw": " ".join(core_parts)})
    if rule_parts:
        joined_r = " ".join(rule_parts)
        has_eq = any(sym in joined_r for sym in ("→", "=", "+", ">", "/", "Fe", "Mn", "CH", "CO", "Al", "NH", "Cl"))
        cards.append({"kind": "rule", "icon": "⚗️", "title": "المعادلة والقاعدة" if has_eq else "القاعدة والخطوات", "raw": joined_r})
    if elim_parts:
        joined_e = " ".join(elim_parts)
        is_elim = any(m in joined_e for m in elim_markers)
        cards.append({"kind": "elim", "icon": "❌" if is_elim else "🎯", "title": "ليه باقي الاختيارات غلط" if is_elim else "الخلاصة", "raw": joined_e})
    return cards

def parse_questions_text(raw_text: str):
    lines = (raw_text or "").replace("\r\n", "\n").split("\n")
    q_start_pat = re.compile(r'^\s*(?:س\s*)?([٠-٩0-9]+)\s*[-–\.\):]\s*(?:السؤال\s*[:：]?\s*)?(.*)$')
    opt_pat = re.compile(r'^\s*([أبجد])\s*[\)\-\.،:]\s*(.+)$')
    ans_pat = re.compile(r'^\s*(?:الإجابة|الاجابة|الإجابه|الاجابه)\s*(?:الصحيحة)?\s*[:：]\s*(.*)$')
    exp_pat = re.compile(r'^\s*(?:التعليل|التفسير|الشرح)\s*[:：]\s*(.*)$')
    topic_pat = re.compile(r'^\s*(?:الموضوع|العنوان|الدرس)\s*[:：]\s*(.*)$')

    questions = []
    cur = None
    mode = None

    def finalize(item):
        if not item:
            return
        q_text = "\n".join(item["q_lines"]).strip()
        exp_text = " ".join(item["exp_lines"]).strip()
        if not q_text or not item["options"]:
            return
        corr_idx = 0
        corr_letter = item["options"][0]["letter"]
        ans_raw = item["answer_raw"].strip()
        m_let = re.match(r'^[\(\[]?\s*([أبجد])\s*[\)\]\-\.]?', ans_raw)
        if m_let:
            corr_letter = m_let.group(1)
            for idx, o in enumerate(item["options"]):
                if o["letter"] == corr_letter:
                    corr_idx = idx
                    break
        else:
            for idx, o in enumerate(item["options"]):
                if o["raw"] and o["raw"] in ans_raw:
                    corr_idx = idx
                    corr_letter = o["letter"]
                    break

        num_int = int(to_eng_digits(item["num_str"]))
        cards_raw = split_into_structured_cards(exp_text, corr_letter)
        questions.append({
            "num": num_int,
            "topic": item["topic"],
            "question_raw": q_text,
            "question_html": wrap_chem_html(q_text, highlight_kw=False),
            "options": [
                {"letter": o["letter"], "html": wrap_chem_html(o["raw"], highlight_kw=False), "raw": o["raw"]}
                for o in item["options"]
            ],
            "correct_index": corr_idx,
            "correct_letter": corr_letter,
            "exp_raw": exp_text,
            "exp_html_plain": wrap_chem_html(exp_text, highlight_kw=False) if exp_text else "",
            "exp_html_hl": wrap_chem_html(exp_text, highlight_kw=True) if exp_text else "",
            "cards_plain": [
                {"kind": c["kind"], "icon": c["icon"], "title": c["title"], "html": wrap_chem_html(c["raw"], highlight_kw=False)}
                for c in cards_raw
            ],
            "cards_hl": [
                {"kind": c["kind"], "icon": c["icon"], "title": c["title"], "html": wrap_chem_html(c["raw"], highlight_kw=True)}
                for c in cards_raw
            ],
            "image": None,
        })

    for line in lines:
        s = line.strip()
        if not s:
            continue
        m_q = q_start_pat.match(line)
        if m_q and ("السؤال" in line or not cur or len(cur["options"]) >= 2):
            finalize(cur)
            cur = {
                "num_str": m_q.group(1),
                "topic": "",
                "q_lines": [m_q.group(2).strip()] if m_q.group(2).strip() else [],
                "options": [],
                "answer_raw": "",
                "exp_lines": []
            }
            mode = "q"
            continue
        if not cur:
            continue
        m_t = topic_pat.match(line)
        if m_t:
            cur["topic"] = m_t.group(1).strip()
            continue
        m_o = opt_pat.match(line)
        if m_o and mode in ("q", "opt"):
            cur["options"].append({"letter": m_o.group(1), "raw": m_o.group(2).strip()})
            mode = "opt"
            continue
        m_a = ans_pat.match(line)
        if m_a:
            cur["answer_raw"] = m_a.group(1).strip()
            mode = "ans"
            continue
        m_e = exp_pat.match(line)
        if m_e:
            if m_e.group(1).strip():
                cur["exp_lines"].append(m_e.group(1).strip())
            mode = "exp"
            continue
        if mode == "q":
            cur["q_lines"].append(s)
        elif mode == "exp":
            cur["exp_lines"].append(s)
        elif mode == "ans":
            cur["answer_raw"] += " " + s

    finalize(cur)
    return questions

SR = 44100

def _synth_sfx(kind: str) -> np.ndarray:
    if kind == "intro":
        t = np.linspace(0, 0.85, int(SR * 0.85), endpoint=False)
        sig = np.zeros_like(t)
        for st, f, amp in ((0.0, 392.0, 0.22), (0.10, 493.88, 0.22), (0.20, 587.33, 0.24), (0.30, 783.99, 0.26)):
            m = t >= st
            dt = t[m] - st
            env = np.minimum(1.0, dt / 0.015) * np.exp(-dt * 4.5)
            sig[m] += amp * env * (0.8 * np.sin(2 * np.pi * f * dt) + 0.2 * np.sin(2 * np.pi * f * 2.0 * dt))
        return (sig * 0.72).astype(np.float32)
    elif kind == "q_in":
        t = np.linspace(0, 0.24, int(SR * 0.24), endpoint=False)
        env = np.minimum(1.0, t / 0.015) * np.exp(-t * 14.0)
        sig = 0.28 * env * (0.7 * np.sin(2 * np.pi * (392.0 + 130.0 * t / 0.24) * t) + 0.3 * np.sin(2 * np.pi * 587.33 * t))
        return sig.astype(np.float32)
    elif kind == "opt_pop":
        t = np.linspace(0, 0.13, int(SR * 0.13), endpoint=False)
        env = np.minimum(1.0, t / 0.008) * np.exp(-t * 32.0)
        freq = 540.0 + 260.0 * (1.0 - np.exp(-t * 42.0))
        sig = 0.28 * env * (0.78 * np.sin(2 * np.pi * freq * t) + 0.22 * np.sin(2 * np.pi * freq * 2.0 * t))
        return sig.astype(np.float32)
    elif kind in ("tick", "tock"):
        base_f = 1040.0 if kind == "tick" else 790.0
        t = np.linspace(0, 0.08, int(SR * 0.08), endpoint=False)
        env = np.minimum(1.0, t / 0.003) * np.exp(-t * 55.0)
        sig = 0.22 * env * (0.75 * np.sin(2 * np.pi * base_f * t) + 0.25 * np.sin(2 * np.pi * base_f * 1.45 * t))
        return sig.astype(np.float32)
    elif kind == "ding":
        t = np.linspace(0, 0.65, int(SR * 0.65), endpoint=False)
        sig = np.zeros_like(t)
        for st, f, amp in ((0.0, 587.33, 0.24), (0.045, 739.99, 0.22), (0.09, 880.0, 0.26), (0.14, 1174.66, 0.18)):
            m = t >= st
            dt = t[m] - st
            env = np.minimum(1.0, dt / 0.008) * np.exp(-dt * 7.2)
            sig[m] += amp * env * (0.8 * np.sin(2 * np.pi * f * dt) + 0.2 * np.sin(2 * np.pi * f * 2.0 * dt))
        return (sig * 0.72).astype(np.float32)
    elif kind == "lift":
        t = np.linspace(0, 0.28, int(SR * 0.28), endpoint=False)
        env = np.minimum(1.0, t / 0.02) * np.exp(-t * 11.0)
        sig = 0.22 * env * (0.65 * np.sin(2 * np.pi * 523.25 * t) + 0.35 * np.sin(2 * np.pi * 783.99 * t))
        return sig.astype(np.float32)
    elif kind == "outro":
        t = np.linspace(0, 0.90, int(SR * 0.90), endpoint=False)
        sig = np.zeros_like(t)
        for st, f, amp in ((0.0, 523.25, 0.22), (0.12, 659.25, 0.22), (0.24, 783.99, 0.26)):
            m = t >= st
            dt = t[m] - st
            env = np.minimum(1.0, dt / 0.015) * np.exp(-dt * 4.2)
            sig[m] += amp * env * np.sin(2 * np.pi * f * dt)
        return (sig * 0.72).astype(np.float32)
    return np.zeros(1, dtype=np.float32)

def _synth_music_track(total_sec: float, style: str = "calm_piano") -> np.ndarray:
    n_samples = int(math.ceil(total_sec * SR))
    buf = np.zeros(n_samples, dtype=np.float32)
    if style == "none":
        return buf

    if style == "focus_pulse":
        chords = [
            [293.66, 369.99, 440.00, 587.33],
            [246.94, 329.63, 392.00, 493.88],
            [196.00, 246.94, 293.66, 392.00],
            [220.00, 277.18, 329.63, 440.00],
        ]
        bar_sec = 3.2
        n_bars = int(math.ceil(total_sec / bar_sec))
        for b in range(n_bars):
            s0 = int(b * bar_sec * SR)
            s1 = min(n_samples, int((b + 1) * bar_sec * SR))
            if s0 >= n_samples:
                break
            t = np.arange(s1 - s0, dtype=np.float32) / SR
            chord = chords[b % len(chords)]
            sig = 0.10 * np.sin(2 * np.pi * (chord[0] * 0.5) * t) * np.minimum(1.0, t / 0.2) * np.exp(-t * 0.35)
            for step in range(8):
                delay = step * 0.40
                m = t >= delay
                dt = t[m] - delay
                f = chord[step % len(chord)]
                env = np.minimum(1.0, dt / 0.012) * np.exp(-dt * 4.2)
                sig[m] += 0.14 * env * (0.85 * np.sin(2 * np.pi * f * dt) + 0.15 * np.sin(2 * np.pi * f * 2.0 * dt))
            buf[s0:s1] += sig
    elif style == "study_lofi":
        chords = [
            [220.00, 261.63, 329.63, 392.00],
            [174.61, 220.00, 261.63, 329.63],
            [261.63, 329.63, 392.00, 493.88],
            [196.00, 246.94, 293.66, 369.99],
        ]
        bar_sec = 4.4
        n_bars = int(math.ceil(total_sec / bar_sec))
        for b in range(n_bars):
            s0 = int(b * bar_sec * SR)
            s1 = min(n_samples, int((b + 1) * bar_sec * SR))
            if s0 >= n_samples:
                break
            t = np.arange(s1 - s0, dtype=np.float32) / SR
            chord = chords[b % len(chords)]
            lfo = 1.0 + 0.06 * np.sin(2 * np.pi * 1.8 * t)
            env = np.minimum(1.0, t / 0.55) * np.exp(-t * 0.28)
            sig = np.zeros_like(t)
            for f in chord:
                sig += 0.14 * env * lfo * np.sin(2 * np.pi * f * t)
            sig += 0.11 * env * np.sin(2 * np.pi * (chord[0] * 0.5) * t)
            buf[s0:s1] += sig
    else:
        chords = [
            [261.63, 329.63, 392.00, 493.88],
            [220.00, 261.63, 329.63, 392.00],
            [174.61, 220.00, 261.63, 329.63],
            [196.00, 246.94, 293.66, 329.63],
        ]
        bar_sec = 4.0
        n_bars = int(math.ceil(total_sec / bar_sec))
        for b in range(n_bars):
            s0 = int(b * bar_sec * SR)
            s1 = min(n_samples, int((b + 1) * bar_sec * SR))
            if s0 >= n_samples:
                break
            t = np.arange(s1 - s0, dtype=np.float32) / SR
            env = np.minimum(1.0, t / 0.45) * np.exp(-t * 0.38)
            chord = chords[b % len(chords)]
            sig = np.zeros_like(t)
            for idx_n, freq in enumerate(chord):
                delay = idx_n * 0.14
                m = t >= delay
                dt = t[m] - delay
                n_env = np.minimum(1.0, dt / 0.08) * np.exp(-dt * 0.55)
                sig[m] += 0.18 * n_env * (0.85 * np.sin(2 * np.pi * freq * dt) + 0.15 * np.sin(2 * np.pi * freq * 2.0 * dt))
            sig += 0.12 * env * np.sin(2 * np.pi * (chord[0] * 0.5) * t)
            buf[s0:s1] += sig

    fade_in = min(n_samples, int(1.0 * SR))
    fade_out = min(n_samples, int(1.6 * SR))
    if fade_in > 0:
        buf[:fade_in] *= np.linspace(0.0, 1.0, fade_in, dtype=np.float32)
    if fade_out > 0:
        buf[-fade_out:] *= np.linspace(1.0, 0.0, fade_out, dtype=np.float32)
    return buf

CHEM_SPOKEN_RULES = [
    (re.compile(r"KMnO[₄4]"), "برمنجنات البوتاسيوم"),
    (re.compile(r"CH[₃3]COOH"), "حمض الأسيتيك"),
    (re.compile(r"CH[₃3]COO[⁻\-]"), "أيون الأسيتات"),
    (re.compile(r"Fe\(OH\)[₃3]"), "هيدروكسيد الحديد الثلاثي"),
    (re.compile(r"Al\(OH\)[₃3]"), "هيدروكسيد الألومنيوم"),
    (re.compile(r"NH[₄4]OH"), "هيدروكسيد الأمونيوم"),
    (re.compile(r"Fe[₂2]O[₃3]"), "أكسيد الحديد الثلاثي"),
    (re.compile(r"Fe[₃3]O[₄4]"), "أكسيد الحديد المغناطيسي"),
    (re.compile(r"FeCl[₃3]"), "كلوريد الحديد الثلاثي"),
    (re.compile(r"MnO[₂2]"), "ثاني أكسيد المنجنيز"),
    (re.compile(r"MnCl[₂2]"), "كلوريد المنجنيز"),
    (re.compile(r"AgNO[₃3]"), "نترات الفضة"),
    (re.compile(r"AgCl"), "كلوريد الفضة"),
    (re.compile(r"NaOH"), "هيدروكسيد الصوديوم"),
    (re.compile(r"NaNO[₃3]"), "نترات الصوديوم"),
    (re.compile(r"NaCl"), "كلوريد الصوديوم"),
    (re.compile(r"H[₃3]O[⁺\+]"), "أيون الهيدرونيوم"),
    (re.compile(r"AlO[₂2][⁻\-]"), "أيون الألومينات"),
    (re.compile(r"CO[₂2]"), "ثاني أكسيد الكربون"),
    (re.compile(r"H[₂2]O"), "الماء"),
    (re.compile(r"HCl"), "حمض الهيدروكلوريك"),
    (re.compile(r"CH[₄4]"), "غاز الميثان"),
    (re.compile(r"NH[₃3]"), "غاز الأمونيا"),
    (re.compile(r"PbS"), "كبريتيد الرصاص"),
    (re.compile(r"Cl[₂2]"), "غاز الكلور"),
    (re.compile(r"H[₂2]"), "غاز الهيدروجين"),
    (re.compile(r"N[₂2]"), "غاز النيتروجين"),
    (re.compile(r"O[₂2]"), "غاز الأكسجين"),
    (re.compile(r"Mn[⁴4][⁺\+]"), "أيون المنجنيز الرباعي"),
    (re.compile(r"Mn[²2][⁺\+]"), "أيون المنجنيز الثنائي"),
    (re.compile(r"Fe[³3][⁺\+]"), "أيون الحديد الثلاثي"),
    (re.compile(r"Fe[²2][⁺\+]"), "أيون الحديد الثنائي"),
    (re.compile(r"Ti[⁴4][⁺\+]"), "أيون التيتانيوم الرباعي"),
    (re.compile(r"Al[³3][⁺\+]"), "أيون الألومنيوم"),
    (re.compile(r"Na[⁺\+]"), "أيون الصوديوم"),
    (re.compile(r"2Cl[⁻\-]"), "أيونات الكلوريد"),
    (re.compile(r"Cl[⁻\-]"), "أيون الكلوريد"),
]

def normalize_arabic_speech(raw_text: str) -> str:
    t = (raw_text or "").strip()
    if not t:
        return ""
    t = re.sub(r"\(\s*(?:aq|s|l|g)\s*\)", "", t, flags=re.I)
    for pat, spoken in CHEM_SPOKEN_RULES:
        t = pat.sub(f" {spoken} ", t)
    t = t.replace("⇌", " في اتزان مع ").replace("→", " يعطي ").replace("←", " يعطي ")
    t = re.sub(r"\s*>\s*", " أكبر من ", t)
    t = re.sub(r"\s*<\s*", " أصغر من ", t)
    t = re.sub(r"\s*=\s*", " يساوي ", t)
    t = re.sub(r"\s*\+\s*", " زائد ", t)
    t = re.sub(r"\.{3,}", " ", t)
    t = re.sub(r"\s+", " ", t).strip()
    return t

async def _synth_edge_tts_pcm(text: str, voice: str, rate: str, work_dir: str, tag: str):
    clean = normalize_arabic_speech(text)
    if not clean:
        return None
    try:
        import edge_tts
    except ImportError:
        return None
    mp3_path = os.path.join(work_dir, f"tts_{tag}.mp3")
    wav_path = os.path.join(work_dir, f"tts_{tag}.wav")
    comm = edge_tts.Communicate(clean, voice or "ar-EG-ShakirNeural", rate=rate or "+0%")
    await comm.save(mp3_path)
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", mp3_path,
         "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", wav_path],
        check=True
    )
    with wave.open(wav_path, "rb") as wf:
        pcm = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    for fp in (mp3_path, wav_path):
        try:
            os.remove(fp)
        except Exception:
            pass
    return pcm

def build_full_soundtrack(
    total_sec: float,
    sfx_events,
    out_wav: str,
    music_vol: float,
    sfx_vol: float,
    music_style: str = "calm_piano",
    custom_music_path: str = "",
    voice_events=None,
    voice_vol: float = 1.0,
    auto_ducking: bool = True,
):
    n_samples = int(math.ceil((total_sec + 0.2) * SR))
    mix = np.zeros(n_samples, dtype=np.float32)
    voice_events = voice_events or []

    duck_env = None
    if auto_ducking and voice_events and voice_vol > 0.01:
        duck_env = np.ones(n_samples, dtype=np.float32)
        ramp_down = int(0.18 * SR)
        ramp_up = int(0.32 * SR)
        floor = 0.22
        for t_sec, pcm in voice_events:
            if pcm is None or len(pcm) == 0:
                continue
            s0 = max(0, int(round(t_sec * SR)))
            s1 = min(n_samples, s0 + len(pcm))
            p0 = max(0, s0 - ramp_down)
            if s0 > p0:
                duck_env[p0:s0] = np.minimum(duck_env[p0:s0], np.linspace(1.0, floor, s0 - p0, dtype=np.float32))
            duck_env[s0:s1] = floor
            p1 = min(n_samples, s1 + ramp_up)
            if p1 > s1:
                duck_env[s1:p1] = np.minimum(duck_env[s1:p1], np.linspace(floor, 1.0, p1 - s1, dtype=np.float32))

    if music_vol > 0.005 and music_style != "none":
        if custom_music_path and os.path.exists(custom_music_path):
            tmp_raw = out_wav + ".custom.wav"
            subprocess.run(
                ["ffmpeg", "-y", "-loglevel", "error",
                 "-stream_loop", "-1", "-i", custom_music_path,
                 "-t", f"{total_sec + 0.2:.3f}",
                 "-ar", str(SR), "-ac", "1", "-c:a", "pcm_s16le", tmp_raw],
                check=True
            )
            with wave.open(tmp_raw, "rb") as wf:
                raw_data = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
            os.remove(tmp_raw)
            take = min(n_samples, len(raw_data))
            fi = min(take, int(1.0 * SR))
            fo = min(take, int(1.5 * SR))
            raw_data[:fi] *= np.linspace(0.0, 1.0, fi, dtype=np.float32)
            raw_data[take - fo:take] *= np.linspace(1.0, 0.0, fo, dtype=np.float32)
            music_part = raw_data[:take] * (music_vol * 0.45)
            if duck_env is not None:
                music_part *= duck_env[:take]
            mix[:take] += music_part
        else:
            music_part = _synth_music_track(total_sec + 0.2, style=music_style)[:n_samples] * (music_vol * 0.78)
            if duck_env is not None:
                music_part *= duck_env[:len(music_part)]
            mix[:len(music_part)] += music_part

    if sfx_vol > 0.005:
        cache = {}
        for t_sec, kind in sfx_events:
            if kind not in cache:
                cache[kind] = _synth_sfx(kind)
            arr = cache[kind]
            pos = int(round(t_sec * SR))
            if 0 <= pos < n_samples:
                end = min(n_samples, pos + len(arr))
                mix[pos:end] += arr[:end - pos] * sfx_vol

    if voice_events and voice_vol > 0.005:
        v_gain = float(voice_vol) * 0.96
        for t_sec, pcm in voice_events:
            if pcm is None or len(pcm) == 0:
                continue
            pos = int(round(t_sec * SR))
            if 0 <= pos < n_samples:
                end = min(n_samples, pos + len(pcm))
                mix[pos:end] += pcm[:end - pos] * v_gain

    mix = np.tanh(mix * 0.92)
    i16 = (np.clip(mix, -1.0, 1.0) * 32767.0).astype(np.int16)
    stereo = np.column_stack([i16, i16]).ravel()
    with wave.open(out_wav, "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SR)
        wf.writeframes(stereo.tobytes())

def make_transition_frames(png_from: str, png_to: str, kind: str, work_dir: str, prefix: str, steps: int = 6):
    if kind == "none" or not png_from or not os.path.exists(png_from):
        return []
    im_a = Image.open(png_from).convert("RGB")
    im_b = Image.open(png_to).convert("RGB")
    w, h = im_a.size
    out = []
    dur_each = 0.055
    for i in range(1, steps):
        p = i / float(steps)
        e = p * p * (3.0 - 2.0 * p)
        if kind == "slide":
            dx = int(round(w * e))
            canvas = Image.new("RGB", (w, h))
            canvas.paste(im_a, (-dx, 0))
            canvas.paste(im_b, (w - dx, 0))
        elif kind == "zoom":
            scale = 1.0 + 0.05 * (1.0 - e)
            nw, nh = int(round(w * scale)), int(round(h * scale))
            b_scaled = im_b.resize((nw, nh), Image.BILINEAR)
            ox, oy = (nw - w) // 2, (nh - h) // 2
            b_crop = b_scaled.crop((ox, oy, ox + w, oy + h))
            canvas = Image.blend(im_a, b_crop, e)
        else:
            canvas = Image.blend(im_a, im_b, e)
        fp = os.path.join(work_dir, f"{prefix}_tr{i}.png")
        canvas.save(fp, optimize=False)
        out.append((fp, dur_each))
    return out

THEMES = {
    "navy_gold": {
        "bg": "#0F172A", "bg2": "#162440", "accent": "#E6B84C", "text": "#F8FAFC",
        "opt_bg": "#1E293B", "opt_border": "#334155", "correct_bg": "#1E7A48",
        "correct_border": "#5AD47A", "exp_bg": "#111B2E", "exp_border": "#334155",
        "muted": "#94A3B8", "badge_text": "#0F172A", "is_light": False
    },
    "emerald_lab": {
        "bg": "#051B19", "bg2": "#0B2E2B", "accent": "#34D399", "text": "#F0FDFA",
        "opt_bg": "#0E3532", "opt_border": "#1D5E57", "correct_bg": "#059669",
        "correct_border": "#6EE7B7", "exp_bg": "#082724", "exp_border": "#1D5E57",
        "muted": "#99F6E4", "badge_text": "#04201C", "is_light": False
    },
    "cobalt_studio": {
        "bg": "#0A1428", "bg2": "#102347", "accent": "#38BDF8", "text": "#F8FAFC",
        "opt_bg": "#132442", "opt_border": "#25416E", "correct_bg": "#0D8A5A",
        "correct_border": "#4ADE80", "exp_bg": "#0E1C36", "exp_border": "#25416E",
        "muted": "#93C5FD", "badge_text": "#081426", "is_light": False
    },
    "chalkboard_pro": {
        "bg": "#13201B", "bg2": "#1C2E27", "accent": "#F4C452", "text": "#F7FBF8",
        "opt_bg": "#1C3029", "opt_border": "#2E4C41", "correct_bg": "#237A4B",
        "correct_border": "#6EE7B7", "exp_bg": "#162620", "exp_border": "#2E4C41",
        "muted": "#A7C4B8", "badge_text": "#112019", "is_light": False
    },
    "royal_purple": {
        "bg": "#140E26", "bg2": "#1F163A", "accent": "#C084FC", "text": "#FAF5FF",
        "opt_bg": "#231942", "opt_border": "#44337A", "correct_bg": "#15803D",
        "correct_border": "#4ADE80", "exp_bg": "#1A1233", "exp_border": "#44337A",
        "muted": "#C4B5FD", "badge_text": "#140E26", "is_light": False
    },
    "obsidian_gold": {
        "bg": "#0B0D11", "bg2": "#151922", "accent": "#F59E0B", "text": "#F9FAFB",
        "opt_bg": "#191E28", "opt_border": "#2E3646", "correct_bg": "#166534",
        "correct_border": "#4ADE80", "exp_bg": "#12161E", "exp_border": "#2E3646",
        "muted": "#9CA3AF", "badge_text": "#0B0D11", "is_light": False
    },
    "warm_editorial": {
        "bg": "#F7F4EE", "bg2": "#FFFDF9", "accent": "#0F766E", "text": "#14191F",
        "opt_bg": "#FFFFFF", "opt_border": "#DCD5C7", "correct_bg": "#15803D",
        "correct_border": "#22C55E", "exp_bg": "#FFFFFF", "exp_border": "#DCD5C7",
        "muted": "#57606A", "badge_text": "#FFFFFF", "is_light": True
    },
    "daylight_white": {
        "bg": "#F1F5F9", "bg2": "#FFFFFF", "accent": "#D97706", "text": "#0F172A",
        "opt_bg": "#FFFFFF", "opt_border": "#CBD5E1", "correct_bg": "#15803D",
        "correct_border": "#22C55E", "exp_bg": "#FFFFFF", "exp_border": "#CBD5E1",
        "muted": "#475569", "badge_text": "#FFFFFF", "is_light": True
    },
}

HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="ar" dir="rtl">
<head>
<meta charset="UTF-8">
<link href="https://fonts.googleapis.com/css2?family=Almarai:wght@700;800&family=Amiri:wght@700&family=Cairo:wght@600;700;800;900&family=IBM+Plex+Sans+Arabic:wght@500;600;700&family=Tajawal:wght@500;700;800;900&display=swap" rel="stylesheet">
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  :root {
    --bg: #0F172A; --bg2: #162440; --accent: #E6B84C; --text: #F8FAFC;
    --opt-bg: #1E293B; --opt-border: #334155; --correct-bg: #1E7A48;
    --correct-border: #5AD47A; --exp-bg: #111B2E; --exp-border: #334155;
    --muted: #94A3B8; --badge-text: #0F172A;
    --font-family: 'Cairo', 'Noto Sans Arabic', sans-serif;
    --q-size: 42px; --opt-size: 32px; --exp-size: 28px; --line-h: 1.44;
  }
  body {
    width: __WIDTH__px; height: __HEIGHT__px; overflow: hidden;
    font-family: var(--font-family);
    background: linear-gradient(165deg, var(--bg2) 0%, var(--bg) 55%, var(--bg) 100%);
    color: var(--text);
    display: flex; flex-direction: column;
    position: relative;
  }
  .bg-pattern { position: absolute; inset: 0; pointer-events: none; opacity: 0; z-index: 0; }
  body.pat-dots .bg-pattern {
    opacity: 0.12;
    background-image: radial-gradient(var(--accent) 2px, transparent 2px);
    background-size: 48px 48px;
  }
  body.pat-hex .bg-pattern {
    opacity: 0.08;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='120' height='104' viewBox='0 0 120 104'%3E%3Cpolygon points='60,4 114,32 114,72 60,100 6,72 6,32' fill='none' stroke='%23E6B84C' stroke-width='1.6'/%3E%3C/svg%3E");
    background-size: 120px 104px;
  }
  body.pat-grid .bg-pattern {
    opacity: 0.09;
    background-image:
      linear-gradient(to right, var(--accent) 1px, transparent 1px),
      linear-gradient(to bottom, var(--accent) 1px, transparent 1px);
    background-size: 72px 72px;
  }
  body.pat-molecules .bg-pattern {
    opacity: 0.14;
    background-image: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='180' height='180' viewBox='0 0 180 180'%3E%3Ccircle cx='35' cy='40' r='5' fill='%23E6B84C'/%3E%3Ccircle cx='120' cy='70' r='7' fill='%2338BDF8'/%3E%3Ccircle cx='80' cy='145' r='4' fill='%2334D399'/%3E%3Cline x1='35' y1='40' x2='120' y2='70' stroke='%2394A3B8' stroke-width='1.2' stroke-opacity='0.5'/%3E%3Cline x1='120' y1='70' x2='80' y2='145' stroke='%2394A3B8' stroke-width='1.2' stroke-opacity='0.5'/%3E%3C/svg%3E");
    background-size: 180px 180px;
  }

  .watermark-wrap {
    position: absolute; z-index: 20; pointer-events: none;
    display: none; align-items: center; gap: 10px;
  }
  .watermark-wrap.pos-top-left { top: 84px; left: 42px; }
  .watermark-wrap.pos-bottom-left { bottom: 68px; left: 42px; }
  .watermark-wrap.pos-bottom-right { bottom: 68px; right: 42px; }
  .watermark-wrap.pos-center { top: 50%; left: 50%; transform: translate(-50%, -50%) rotate(-18deg); }
  .watermark-img { max-height: 76px; max-width: 180px; object-fit: contain; border-radius: 10px; }
  .watermark-txt { font-size: 26px; font-weight: 900; color: var(--accent); letter-spacing: 0.5px; }
  .watermark-wrap.pos-center .watermark-txt { font-size: 64px; }

  .splash-screen {
    position: absolute; inset: 0; z-index: 30;
    display: none; flex-direction: column; align-items: center; justify-content: center;
    text-align: center; padding: 60px; gap: 22px;
    background: radial-gradient(circle at 50% 42%, var(--bg2) 0%, var(--bg) 78%);
  }
  .splash-logo { max-height: 150px; max-width: 280px; object-fit: contain; border-radius: 18px; display: none; box-shadow: 0 12px 32px rgba(0,0,0,0.35); }
  .splash-pill {
    background: rgba(230, 184, 76, 0.16); border: 2px solid var(--accent);
    color: var(--accent); padding: 8px 34px; border-radius: 99px;
    font-size: 24px; font-weight: 900;
  }
  .splash-title { font-size: 56px; font-weight: 900; color: var(--text); line-height: 1.35; max-width: 86%; }
  .splash-sub { font-size: 30px; font-weight: 700; color: var(--muted); max-width: 80%; line-height: 1.5; }
  .splash-qr { max-height: 210px; max-width: 210px; background: #FFF; padding: 10px; border-radius: 16px; display: none; box-shadow: 0 12px 30px rgba(0,0,0,0.35); }
  .splash-bar { width: 220px; height: 6px; background: var(--accent); border-radius: 99px; }
  .splash-foot { position: absolute; bottom: 38px; font-size: 22px; font-weight: 700; color: var(--muted); }

  .quiz-screen {
    position: relative; z-index: 2; flex: 1;
    display: flex; flex-direction: column; min-height: 0;
  }
  .topbar {
    padding: 20px 44px 14px 44px;
    display: flex; align-items: center; justify-content: space-between;
    border-bottom: 2.5px solid var(--accent);
    position: relative;
  }
  .top-prog-line {
    position: absolute; bottom: -2.5px; right: 0; height: 4px;
    background: var(--correct-border); width: 0%; display: none;
  }
  .title-right {
    font-size: 26px; font-weight: 900; color: var(--text);
    white-space: nowrap; overflow: hidden; text-overflow: ellipsis; max-width: 72%;
  }
  .counter-left { font-size: 24px; font-weight: 800; color: var(--accent); white-space: nowrap; }

  .content {
    flex: 1; padding: 18px 44px 12px 44px;
    display: flex; flex-direction: column; min-height: 0; overflow: hidden;
  }
  .q-top-row { display: flex; align-items: center; justify-content: space-between; margin-bottom: 10px; gap: 14px; }
  .q-left-meta { display: flex; align-items: center; gap: 14px; }
  .q-badge {
    background: var(--accent); color: var(--badge-text);
    font-size: 26px; font-weight: 900; padding: 3px 22px; border-radius: 14px;
    display: inline-flex; align-items: center; justify-content: center;
    box-shadow: 0 5px 14px rgba(0,0,0,0.22);
  }
  .q-topic-tag {
    font-size: 20px; font-weight: 800; color: var(--accent);
    background: rgba(148,163,184,0.12); padding: 4px 16px; border-radius: 10px;
    display: none;
  }

  .timer-pill {
    display: none; align-items: center; gap: 10px;
    background: var(--opt-bg); border: 2px solid var(--accent);
    padding: 4px 18px; border-radius: 99px;
    font-size: 22px; font-weight: 900; color: var(--accent);
  }
  .timer-ring-wrap {
    display: none; position: relative; width: 52px; height: 52px;
    align-items: center; justify-content: center;
  }
  .timer-ring-svg { width: 52px; height: 52px; transform: rotate(-90deg); }
  .timer-ring-bg { fill: none; stroke: rgba(148,163,184,0.25); stroke-width: 5; }
  .timer-ring-fg { fill: none; stroke: var(--accent); stroke-width: 5; stroke-linecap: round; }
  .timer-ring-num { position: absolute; font-size: 22px; font-weight: 900; color: var(--accent); }
  .timer-bar-wrap {
    display: none; width: 220px; height: 14px;
    background: rgba(148,163,184,0.22); border-radius: 99px; overflow: hidden;
    border: 1.5px solid var(--accent); direction: ltr;
  }
  .timer-bar-fill { height: 100%; background: var(--accent); width: 100%; border-radius: 99px; }

  .q-body-grid { display: flex; gap: 22px; align-items: flex-start; margin-bottom: 14px; }
  .q-text {
    flex: 1; font-size: var(--q-size); font-weight: 800; line-height: var(--line-h);
    color: var(--text);
  }
  .q-text.compact { font-size: calc(var(--q-size) * 0.84); line-height: 1.42; }
  .q-diagram-wrap {
    display: none; background: #FFF; padding: 8px; border-radius: 14px;
    border: 2px solid var(--accent); flex-shrink: 0; max-width: 290px;
  }
  .q-diagram-wrap img { max-width: 270px; max-height: 195px; object-fit: contain; display: block; }

  .stage-area { flex: 1; display: flex; flex-direction: column; position: relative; min-height: 0; overflow: hidden; }
  .options-list { display: flex; flex-direction: column; gap: 10px; margin-bottom: 14px; }
  .opt-row {
    display: flex; align-items: center; gap: 14px;
    background: var(--opt-bg); border: 2px solid var(--opt-border);
    border-radius: 14px; padding: 10px 22px; min-height: 56px;
    transform-origin: center center;
  }
  .opt-row.hidden { visibility: hidden; opacity: 0; }
  .opt-row.correct {
    background: var(--correct-bg); border: 3px solid var(--correct-border);
    box-shadow: 0 0 24px rgba(46, 204, 113, 0.35);
  }
  .opt-row.correct .opt-letter,
  .opt-row.correct .opt-val,
  .opt-row.correct .chem { color: #FFFFFF !important; }
  .opt-row.dimmed { opacity: 0.45; }
  .opt-row.lifted {
    background: var(--correct-bg); border: 3px solid var(--correct-border);
    box-shadow: 0 8px 26px rgba(46, 204, 113, 0.38);
    padding: 16px 26px; min-height: 74px;
  }
  .opt-row.lifted .opt-val { font-size: calc(var(--opt-size) * 1.14); font-weight: 900; }
  .opt-letter {
    font-size: calc(var(--opt-size) * 1.02); font-weight: 900; color: var(--accent);
    min-width: 28px; text-align: center; flex-shrink: 0;
  }
  .opt-val { font-size: var(--opt-size); font-weight: 700; color: var(--text); line-height: 1.36; flex: 1; }
  .opt-check {
    display: none; font-size: 26px; font-weight: 900; color: #FFFFFF;
    background: rgba(255,255,255,0.22); width: 38px; height: 38px;
    border-radius: 50%; align-items: center; justify-content: center; flex-shrink: 0;
  }
  .opt-row.lifted .opt-check { display: inline-flex; }

  .exp-box {
    background: var(--exp-bg); border: 2px solid var(--exp-border);
    border-radius: 15px; padding: 14px 22px;
    font-size: var(--exp-size); font-weight: 700; line-height: 1.62;
    color: var(--text); margin-top: auto;
    min-height: 0; max-height: 100%; overflow: hidden;
    word-wrap: break-word; overflow-wrap: break-word;
  }
  .exp-box.hidden { display: none; }
  .exp-box.lifted-exp {
    margin-top: 8px; flex: 1 1 auto; min-height: 0;
    border-color: var(--accent); border-right: 6px solid var(--accent);
    padding: 18px 26px;
    font-size: calc(var(--exp-size) * 1.08); line-height: 1.68;
    display: block; overflow: hidden;
  }
  .exp-label { color: var(--accent); font-weight: 900; margin-left: 8px; }

  .exp-cards-wrap {
    display: none; gap: 10px; margin-top: auto;
    flex-direction: row; align-items: stretch;
  }
  .exp-cards-wrap.vertical { flex-direction: column; margin-top: 8px; flex: 1; justify-content: center; gap: 12px; }
  .exp-card {
    flex: 1; border-radius: 14px; padding: 12px 16px;
    background: var(--exp-bg); border: 1.5px solid var(--exp-border);
    border-right: 5px solid #56B4FF;
    display: flex; flex-direction: column; gap: 5px;
  }
  .exp-card.kind-rule { border-right-color: #34D399; border-style: dashed; border-right-style: solid; }
  .exp-card.kind-elim { border-right-color: #FB7185; }
  .exp-card-head { font-size: calc(var(--exp-size) * 0.80); font-weight: 900; color: var(--accent); display: flex; gap: 6px; align-items: center; }
  .exp-card-body { font-size: calc(var(--exp-size) * 0.88); font-weight: 700; line-height: 1.52; color: var(--text); }
  .exp-cards-wrap.vertical .exp-card { padding: 14px 20px; }
  .exp-cards-wrap.vertical .exp-card-head { font-size: calc(var(--exp-size) * 0.90); }
  .exp-cards-wrap.vertical .exp-card-body { font-size: calc(var(--exp-size) * 0.98); line-height: 1.6; }

  .chem { display: inline-block; direction: ltr; unicode-bidi: isolate; font-weight: 800; padding: 0 3px; }
  .kw { display: inline; padding: 1px 7px; border-radius: 6px; font-weight: 900; }
  .kw-precip { background: rgba(56, 189, 248, 0.20); color: #7DD3FC; }
  .kw-inc { background: rgba(52, 211, 153, 0.20); color: #6EE7B7; }
  .kw-dec { background: rgba(251, 113, 133, 0.20); color: #FDA4AF; }
  .kw-proc { background: rgba(251, 191, 36, 0.20); color: #FDE047; }
  body.is-light .kw-precip { background: #E0F2FE; color: #0369A1; }
  body.is-light .kw-inc { background: #D1FAE5; color: #047857; }
  body.is-light .kw-dec { background: #FFE4E6; color: #BE123C; }
  body.is-light .kw-proc { background: #FEF3C7; color: #B45309; }

  .footer {
    flex-shrink: 0;
    padding: 10px 44px 16px 44px;
    border-top: 1.5px solid rgba(148, 163, 184, 0.20);
    display: flex; align-items: center; justify-content: space-between;
    font-size: 20px; font-weight: 700; color: var(--muted);
  }
  .footer-spacer { width: 100px; }

  body.hd1080 .topbar { padding: 28px 60px 20px 60px; }
  body.hd1080 .title-right { font-size: 34px; }
  body.hd1080 .counter-left { font-size: 32px; }
  body.hd1080 .content { padding: 26px 60px 18px 60px; }
  body.hd1080 .q-badge { font-size: 34px; padding: 5px 30px; }
  body.hd1080 .opt-row { padding: 15px 30px; min-height: 78px; }
  body.hd1080 .options-list { gap: 15px; margin-bottom: 20px; }
  body.hd1080 .exp-box { padding: 22px 30px; }
  body.hd1080 .footer { padding: 14px 60px 24px 60px; font-size: 26px; }
  body.hd1080 .splash-title { font-size: 72px; }
  body.hd1080 .splash-sub { font-size: 38px; }

  body.portrait .topbar { padding: 34px 32px 18px 32px; }
  body.portrait .title-right { font-size: 22px; max-width: 68%; }
  body.portrait .counter-left { font-size: 20px; }
  body.portrait .content { padding: 24px 32px 18px 32px; }
  body.portrait .q-body-grid { flex-direction: column; }
  body.portrait .q-diagram-wrap { max-width: 100%; align-self: center; }
  body.portrait .opt-row { padding: 16px 20px; min-height: 72px; }
  body.portrait .options-list { gap: 14px; margin-bottom: 20px; }
  body.portrait .exp-cards-wrap { flex-direction: column; }
  body.portrait .footer { padding: 14px 32px 26px 32px; font-size: 18px; }
  body.portrait .footer-spacer { display: none; }
  body.portrait .splash-title { font-size: 46px; }
  body.portrait .splash-sub { font-size: 24px; }
</style>
</head>
<body>
  <div class="bg-pattern" id="bgPat"></div>

  <div class="watermark-wrap pos-bottom-left" id="wmWrap">
    <img class="watermark-img" id="wmImg" src="" />
    <span class="watermark-txt" id="wmTxt"></span>
  </div>

  <div class="splash-screen" id="splashScreen">
    <img class="splash-logo" id="splashLogo" src="" />
    <div class="splash-pill" id="splashPill"></div>
    <div class="splash-title" id="splashTitle"></div>
    <div class="splash-bar"></div>
    <div class="splash-sub" id="splashSub"></div>
    <img class="splash-qr" id="splashQr" src="" />
    <div class="splash-foot" id="splashFoot"></div>
  </div>

  <div class="quiz-screen" id="quizScreen">
    <div class="topbar">
      <div class="title-right" id="topTitle"></div>
      <div class="counter-left" id="topCounter"></div>
      <div class="top-prog-line" id="topProgLine"></div>
    </div>
    <div class="content">
      <div class="q-top-row">
        <div class="q-left-meta">
          <div class="q-badge" id="qBadge"></div>
          <div class="q-topic-tag" id="qTopicTag"></div>
        </div>
        <div>
          <div class="timer-pill" id="timerPill">⏳ <span id="timerPillSec">3</span></div>
          <div class="timer-ring-wrap" id="timerRing">
            <svg class="timer-ring-svg" viewBox="0 0 60 60">
              <circle class="timer-ring-bg" cx="30" cy="30" r="24"/>
              <circle class="timer-ring-fg" id="timerRingFg" cx="30" cy="30" r="24" stroke-dasharray="150.8" stroke-dashoffset="0"/>
            </svg>
            <div class="timer-ring-num" id="timerRingNum">3</div>
          </div>
          <div class="timer-bar-wrap" id="timerBar"><div class="timer-bar-fill" id="timerBarFill"></div></div>
        </div>
      </div>

      <div class="q-body-grid">
        <div class="q-text" id="qText"></div>
        <div class="q-diagram-wrap" id="qDiagramWrap"><img id="qDiagramImg" src="" /></div>
      </div>

      <div class="stage-area">
        <div class="options-list" id="optList"></div>
        <div class="exp-box hidden" id="expBox"></div>
        <div class="exp-cards-wrap" id="expCardsWrap"></div>
      </div>
    </div>
    <div class="footer">
      <div id="footRight"></div>
      <div id="footCenter"></div>
      <div class="footer-spacer"></div>
    </div>
  </div>
<script>
window.applyThemeAndStyle = function(st) {
  const r = document.documentElement.style;
  r.setProperty('--bg', st.colors.bg);
  r.setProperty('--bg2', st.colors.bg2);
  r.setProperty('--accent', st.colors.accent);
  r.setProperty('--text', st.colors.text);
  r.setProperty('--opt-bg', st.colors.opt_bg);
  r.setProperty('--opt-border', st.colors.opt_border);
  r.setProperty('--correct-bg', st.colors.correct_bg);
  r.setProperty('--correct-border', st.colors.correct_border);
  r.setProperty('--exp-bg', st.colors.exp_bg);
  r.setProperty('--exp-border', st.colors.exp_border);
  r.setProperty('--muted', st.colors.muted);
  r.setProperty('--badge-text', st.colors.badge_text);
  r.setProperty('--font-family', `'${st.fontFamily}', 'Cairo', 'Noto Sans Arabic', sans-serif`);
  r.setProperty('--line-h', String(st.lineHeight || 1.55));
  const scale = Math.min(window.innerWidth || 1280, window.innerHeight || 720) / 720;
  window._studioScale = scale;
  window._autoMaxText = st.autoMaxText !== false;
  window._textScale = Math.max(0.72, Math.min(1.0, Number(st.textScale ?? 1.0)));
  window._baseQSize = Math.round(st.qSize * scale);
  window._baseOptSize = Math.round(st.optSize * scale);
  window._baseExpSize = Math.round(st.expSize * scale);
  r.setProperty('--q-size', window._baseQSize + 'px');
  r.setProperty('--opt-size', window._baseOptSize + 'px');
  r.setProperty('--exp-size', window._baseExpSize + 'px');

  let cls = 'pat-' + (st.pattern || 'none');
  if (st.isPortrait) cls += ' portrait';
  if (st.is1080) cls += ' hd1080';
  if (st.colors.is_light) cls += ' is-light';
  document.body.className = cls;

  const wm = document.getElementById('wmWrap');
  const wmImg = document.getElementById('wmImg');
  const wmTxt = document.getElementById('wmTxt');
  if (st.logoDataUri || st.wmText) {
    wm.style.display = 'flex';
    wm.className = 'watermark-wrap pos-' + (st.wmPos || 'bottom-left');
    wm.style.opacity = String(st.wmOpacity !== undefined ? st.wmOpacity : 0.35);
    if (st.logoDataUri) {
      wmImg.src = st.logoDataUri;
      wmImg.style.display = 'block';
    } else {
      wmImg.style.display = 'none';
    }
    wmTxt.textContent = st.wmText || '';
    wmTxt.style.display = st.wmText ? 'inline' : 'none';
  } else {
    wm.style.display = 'none';
  }
};

window.renderSplash = function(sp) {
  document.getElementById('quizScreen').style.display = 'none';
  const sc = document.getElementById('splashScreen');
  sc.style.display = 'flex';
  const logo = document.getElementById('splashLogo');
  if (sp.logoDataUri) { logo.src = sp.logoDataUri; logo.style.display = 'block'; }
  else { logo.style.display = 'none'; }
  const qr = document.getElementById('splashQr');
  if (sp.qrDataUri) { qr.src = sp.qrDataUri; qr.style.display = 'block'; }
  else { qr.style.display = 'none'; }
  document.getElementById('splashPill').textContent = sp.pill || '';
  document.getElementById('splashPill').style.display = sp.pill ? 'inline-block' : 'none';
  document.getElementById('splashTitle').textContent = sp.title || '';
  document.getElementById('splashSub').textContent = sp.sub || '';
  document.getElementById('splashFoot').textContent = sp.foot || '';
};

window.renderState = function(st) {
  document.getElementById('splashScreen').style.display = 'none';
  document.getElementById('quizScreen').style.display = 'flex';

  const pat = document.getElementById('bgPat');
  const drift = Math.round((st.phase || 0) * 14);
  pat.style.backgroundPosition = `${drift}px ${Math.round(drift * 0.6)}px`;

  document.getElementById('topTitle').textContent = st.topTitle;
  document.getElementById('topCounter').textContent = `سؤال ${st.totalDisplay} / ${st.qNum}`;
  document.getElementById('qBadge').textContent = `س ${st.qNum}`;
  document.getElementById('footRight').textContent = st.footRight;
  document.getElementById('footCenter').textContent = st.footCenter;

  const progLine = document.getElementById('topProgLine');
  if (st.showProgressLine) {
    progLine.style.display = 'block';
    progLine.style.width = `${st.progressPct || 0}%`;
  } else {
    progLine.style.display = 'none';
  }

  const topicEl = document.getElementById('qTopicTag');
  if (st.topic) {
    topicEl.textContent = st.topic;
    topicEl.style.display = 'inline-block';
  } else {
    topicEl.style.display = 'none';
  }

  const qEl = document.getElementById('qText');
  qEl.innerHTML = st.qHtml;
  qEl.className = st.qRawLen > 125 ? 'q-text compact' : 'q-text';

  const dWrap = document.getElementById('qDiagramWrap');
  const dImg = document.getElementById('qDiagramImg');
  if (st.diagramDataUri) {
    dImg.src = st.diagramDataUri;
    dWrap.style.display = 'block';
  } else {
    dWrap.style.display = 'none';
  }

  const tPill = document.getElementById('timerPill');
  const tRing = document.getElementById('timerRing');
  const tBar = document.getElementById('timerBar');
  tPill.style.display = 'none';
  tRing.style.display = 'none';
  tBar.style.display = 'none';
  if (st.timerNum > 0) {
    const tStyle = st.timerStyle || 'ring';
    const frac = Math.max(0, Math.min(1, st.timerFrac !== undefined ? st.timerFrac : 1));
    if (tStyle === 'pill') {
      tPill.style.display = 'inline-flex';
      document.getElementById('timerPillSec').textContent = st.timerNum;
    } else if (tStyle === 'bar') {
      tBar.style.display = 'block';
      document.getElementById('timerBarFill').style.width = (frac * 100).toFixed(1) + '%';
    } else {
      tRing.style.display = 'flex';
      document.getElementById('timerRingNum').textContent = st.timerNum;
      document.getElementById('timerRingFg').setAttribute('stroke-dashoffset', (150.8 * (1.0 - frac)).toFixed(2));
    }
  }

  const optList = document.getElementById('optList');
  optList.innerHTML = '';
  const optAnimIdx = st.optAnimIdx !== undefined ? st.optAnimIdx : -1;
  const optAnimP = st.optAnimP !== undefined ? st.optAnimP : 1.0;
  const popScale = st.popScale !== undefined ? st.popScale : 1.0;
  const liftMode = !!st.liftedStage;
  const liftP = st.liftP !== undefined ? st.liftP : 1.0;

  if (liftMode) {
    const opt = st.options[st.correctIdx];
    const row = document.createElement('div');
    row.className = 'opt-row correct lifted';
    const startOffset = st.correctIdx * 68 * (1.0 - liftP);
    const sc = 1.0 + 0.03 * Math.sin(liftP * Math.PI);
    row.style.transform = `translateY(${startOffset.toFixed(1)}px) scale(${sc.toFixed(4)})`;
    row.innerHTML = `<div class="opt-letter">${opt.letter}</div><div class="opt-val">${opt.html}</div><div class="opt-check">✓</div>`;
    optList.appendChild(row);
  } else {
    st.options.forEach((opt, idx) => {
      const row = document.createElement('div');
      let cls = 'opt-row';
      if (idx >= st.visibleOpts) cls += ' hidden';
      else if (st.revealAnswer) cls += (idx === st.correctIdx ? ' correct' : ' dimmed');
      row.className = cls;

      if (idx === optAnimIdx && idx < st.visibleOpts) {
        row.style.opacity = optAnimP.toFixed(3);
        row.style.transform = `translateY(${((1.0 - optAnimP) * 20).toFixed(1)}px)`;
      } else if (st.revealAnswer && idx === st.correctIdx && popScale !== 1.0) {
        row.style.transform = `scale(${popScale.toFixed(4)})`;
      }
      row.innerHTML = `<div class="opt-letter">${opt.letter}</div><div class="opt-val">${opt.html}</div>`;
      optList.appendChild(row);
    });
  }

  const expBox = document.getElementById('expBox');
  const expCards = document.getElementById('expCardsWrap');
  expBox.className = 'exp-box hidden';
  expCards.style.display = 'none';

  if (st.showExp && st.expHtml) {
    const ea = st.expAlpha !== undefined ? st.expAlpha : 1.0;
    if (st.expLayout === 'cards' && st.cards && st.cards.length > 0) {
      expCards.style.display = 'flex';
      expCards.className = liftMode ? 'exp-cards-wrap vertical' : 'exp-cards-wrap';
      expCards.style.opacity = ea.toFixed(3);
      expCards.style.transform = `translateY(${((1.0 - ea) * 20).toFixed(1)}px)`;
      expCards.innerHTML = '';
      st.cards.forEach((c) => {
        const d = document.createElement('div');
        d.className = `exp-card kind-${c.kind}`;
        d.innerHTML = `<div class="exp-card-head"><span>${c.icon}</span><span>${c.title}</span></div><div class="exp-card-body">${c.html}</div>`;
        expCards.appendChild(d);
      });
    } else {
      expBox.className = liftMode ? 'exp-box lifted-exp' : 'exp-box';
      expBox.style.opacity = ea.toFixed(3);
      expBox.style.transform = `translateY(${((1.0 - ea) * 22).toFixed(1)}px)`;
      expBox.innerHTML = `<span class="exp-label">التعليل:</span>${st.expHtml}`;
    }
  }

  // ضبط تلقائي ذكي (Smart Max-Fit): يكبّر النصوص لأكبر حجم ممكن ويمنع تماماً أي خروج عن الشاشة
  (function autoFitContent() {
    const content = document.querySelector('.content');
    const stage = document.querySelector('.stage-area');
    const qTextEl = document.getElementById('qText');
    const expEl = document.getElementById('expBox');
    const cardsEl = document.getElementById('expCardsWrap');
    const optsEl = document.getElementById('optList');
    const r = document.documentElement.style;
    const scale = window._studioScale || 1.0;
    const textScale = window._textScale || 1.0;
    const isPortrait = document.body.classList.contains('portrait');
    const hasExpBox = !expEl.classList.contains('hidden');
    const hasCards = cardsEl.style.display === 'flex';
    const hasExp = hasExpBox || hasCards;

    expEl.style.fontSize = '';
    expEl.style.lineHeight = '';
    expEl.style.padding = '';
    cardsEl.style.gap = '';
    qTextEl.style.fontSize = '';
    qTextEl.style.marginBottom = '';
    if (optsEl) optsEl.style.marginBottom = '';
    cardsEl.querySelectorAll('.exp-card-body').forEach(b => { b.style.fontSize = ''; b.style.lineHeight = ''; });
    cardsEl.querySelectorAll('.exp-card').forEach(c => { c.style.padding = ''; });

    const isOverflowing = () => {
      if (content.scrollHeight > content.clientHeight + 2) return true;
      if (content.scrollWidth > content.clientWidth + 2) return true;
      if (stage.scrollHeight > stage.clientHeight + 2) return true;
      if (stage.scrollWidth > stage.clientWidth + 2) return true;
      if (hasExpBox && (expEl.scrollHeight > expEl.clientHeight + 2 || expEl.scrollWidth > expEl.clientWidth + 2)) return true;
      if (hasCards && (cardsEl.scrollHeight > cardsEl.clientHeight + 2 || cardsEl.scrollWidth > cardsEl.clientWidth + 2)) return true;
      return false;
    };

    const setSizes = (qPx, oPx, ePx) => {
      r.setProperty('--q-size', Math.round(qPx) + 'px');
      r.setProperty('--opt-size', Math.round(oPx) + 'px');
      r.setProperty('--exp-size', Math.round(ePx) + 'px');
    };

    if (window._autoMaxText !== false) {
      qTextEl.className = 'q-text';
      const maxQ = Math.round((isPortrait ? 80 : (hasExp ? 66 : 74)) * scale * textScale);
      const maxOpt = Math.round((isPortrait ? 56 : 52) * scale * textScale);
      const maxExp = Math.round((isPortrait ? 64 : 58) * scale * textScale);
      const minF = Math.round(13 * scale);
      const clampVal = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

      let lo = 0.28, hi = 3.0;
      let bestQ = minF, bestOpt = minF, bestExp = minF;
      for (let it = 0; it < 14; it++) {
        const mid = (lo + hi) / 2;
        const tQ = clampVal(Math.round(38 * scale * mid), minF, maxQ);
        const tO = clampVal(Math.round((liftMode ? 34 : 30) * scale * mid), minF, maxOpt);
        const tE = clampVal(Math.round((liftMode ? 34 : 28) * scale * mid), minF, maxExp);
        setSizes(tQ, tO, tE);
        if (!isOverflowing()) {
          bestQ = tQ; bestOpt = tO; bestExp = tE;
          lo = mid;
        } else {
          hi = mid;
        }
      }
      setSizes(bestQ, bestOpt, bestExp);

      // Independent boost for explanation box/cards into freed vertical space
      if (hasExp && bestExp < maxExp) {
        let eLo = bestExp, eHi = maxExp;
        for (let it = 0; it < 9; it++) {
          const mid = Math.round((eLo + eHi) / 2);
          if (mid === eLo) break;
          setSizes(bestQ, bestOpt, mid);
          if (!isOverflowing()) { bestExp = mid; eLo = mid; }
          else { eHi = mid; }
        }
        setSizes(bestQ, bestOpt, bestExp);
      }

      // Independent boost for question if spare space remains
      const qCap = Math.min(maxQ, Math.round((hasExp ? bestExp : bestOpt) * 1.45));
      if (bestQ < qCap) {
        let qLo = bestQ, qHi = qCap;
        for (let it = 0; it < 8; it++) {
          const mid = Math.round((qLo + qHi) / 2);
          if (mid === qLo) break;
          setSizes(mid, bestOpt, bestExp);
          if (!isOverflowing()) { bestQ = mid; qLo = mid; }
          else { qHi = mid; }
        }
        setSizes(bestQ, bestOpt, bestExp);
      }
    } else {
      setSizes(window._baseQSize || 42, window._baseOptSize || 32, window._baseExpSize || 28);
    }

    // Final safety guard against extreme long texts
    if (isOverflowing()) {
      const baseExpPx = parseFloat(getComputedStyle(expEl).fontSize) || 24;
      for (let step = 1; step <= 14; step++) {
        if (!isOverflowing()) return;
        const ratio = Math.max(0.48, 1.0 - step * 0.045);
        if (hasExpBox) {
          expEl.style.fontSize = Math.max(12, Math.round(baseExpPx * ratio)) + 'px';
          expEl.style.lineHeight = ratio < 0.78 ? '1.34' : '1.42';
          expEl.style.padding = ratio < 0.78 ? '9px 14px' : '11px 18px';
        }
        if (hasCards) {
          cardsEl.style.gap = '6px';
          cardsEl.querySelectorAll('.exp-card').forEach(c => { c.style.padding = '7px 11px'; });
          cardsEl.querySelectorAll('.exp-card-body').forEach(b => {
            b.style.fontSize = Math.max(12, Math.round(baseExpPx * 0.85 * ratio)) + 'px';
            b.style.lineHeight = '1.34';
          });
        }
      }
      const baseQPx = parseFloat(getComputedStyle(qTextEl).fontSize) || 34;
      for (let step = 1; step <= 8; step++) {
        if (!isOverflowing()) return;
        const qRatio = Math.max(0.58, 1.0 - step * 0.055);
        qTextEl.style.fontSize = Math.max(14, Math.round(baseQPx * qRatio)) + 'px';
        qTextEl.style.marginBottom = '6px';
        if (optsEl) optsEl.style.marginBottom = '6px';
      }
    }
  })();
};
</script>
</body>
</html>
"""

def probe_video_info(mp4_path: str):
    res = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration,size",
         "-show_entries", "stream=codec_name,width,height",
         "-of", "json", mp4_path],
        capture_output=True, text=True, check=True
    )
    data = json.loads(res.stdout)
    dur = float(data["format"]["duration"])
    size_mb = int(data["format"]["size"]) / (1024 * 1024)
    codecs = [s.get("codec_name", "") for s in data.get("streams", [])]
    w = next((s.get("width") for s in data.get("streams", []) if s.get("width")), 0)
    h = next((s.get("height") for s in data.get("streams", []) if s.get("height")), 0)
    return dur, size_mb, codecs, w, h

def _resolve_colors(cfg):
    theme_colors = dict(THEMES.get(cfg.get("theme", "navy_gold"), THEMES["navy_gold"]))
    if cfg.get("use_custom_colors"):
        for k in ("bg", "accent", "text", "correct_bg", "opt_bg"):
            if cfg.get(f"custom_{k}"):
                theme_colors[k] = cfg[f"custom_{k}"]
        theme_colors["bg2"] = theme_colors["bg"]
        theme_colors["exp_bg"] = theme_colors["opt_bg"]
    return theme_colors

def _style_payload(cfg, width, height):
    return {
        "colors": _resolve_colors(cfg),
        "fontFamily": cfg.get("font_family", "Cairo"),
        "qSize": int(cfg.get("q_size", 42)),
        "optSize": int(cfg.get("opt_size", 32)),
        "expSize": int(cfg.get("exp_size", 28)),
        "autoMaxText": bool(cfg.get("auto_max_text", True)),
        "textScale": float(cfg.get("text_scale", 1.0)),
        "lineHeight": float(cfg.get("line_height", 1.46)),
        "isPortrait": height > width,
        "is1080": (width >= 1920 or height >= 1920),
        "pattern": cfg.get("pattern", "none"),
        "logoDataUri": img_file_to_data_uri(cfg.get("logo_path", "")),
        "wmText": (cfg.get("wm_text") or "").strip(),
        "wmPos": cfg.get("wm_pos", "bottom-left"),
        "wmOpacity": float(cfg.get("wm_opacity", 0.35)),
    }

async def render_preview_png(cfg):
    width, height = int(cfg["width"]), int(cfg["height"])
    html_ready = HTML_TEMPLATE.replace("__WIDTH__", str(width)).replace("__HEIGHT__", str(height))
    style_obj = _style_payload(cfg, width, height)
    target = cfg.get("preview_target", "question")

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = await browser.new_page(viewport={"width": width, "height": height})
        await page.set_content(html_ready, wait_until="networkidle")
        await page.evaluate("document.fonts.ready")
        await page.evaluate("(st) => window.applyThemeAndStyle(st)", style_obj)

        if target == "intro":
            await page.evaluate("(sp) => window.renderSplash(sp)", {
                "logoDataUri": style_obj["logoDataUri"],
                "qrDataUri": "",
                "pill": cfg.get("top_title", "مراجعة ليلة الامتحان"),
                "title": cfg.get("intro_title") or cfg.get("top_title", "مراجعة ليلة الامتحان"),
                "sub": cfg.get("intro_sub", "أسئلة منتقاة بالإجابات والتعليل الكامل"),
                "foot": f"{cfg.get('foot_right', '')}  •  {cfg.get('foot_center', '')}".strip(" •"),
            })
        elif target == "outro":
            await page.evaluate("(sp) => window.renderSplash(sp)", {
                "logoDataUri": style_obj["logoDataUri"],
                "qrDataUri": img_file_to_data_uri(cfg.get("qr_path", "")),
                "pill": "نهاية المراجعة ✨",
                "title": cfg.get("outro_title", "مع أطيب التمنيات بالتفوق والنجاح"),
                "sub": cfg.get("outro_sub", "اشترك في القناة وشارك الفيديو مع زملائك"),
                "foot": f"{cfg.get('foot_right', '')}  •  {cfg.get('foot_center', '')}".strip(" •"),
            })
        else:
            q = cfg["questions"][0]
            hl = bool(cfg.get("highlight_kw", True))
            lifted = (cfg.get("answer_mode", "lift") == "lift")
            await page.evaluate("(st) => window.renderState(st)", {
                "topTitle": cfg.get("top_title", "مراجعة ليلة الامتحان | أسئلة اختيار من متعدد"),
                "totalDisplay": int(cfg.get("total_display") or len(cfg["questions"])),
                "qNum": q["num"],
                "topic": q.get("topic", ""),
                "qHtml": q["question_html"],
                "qRawLen": len(q["question_raw"]),
                "options": q["options"],
                "correctIdx": q["correct_index"],
                "expHtml": q["exp_html_hl"] if hl else q["exp_html_plain"],
                "cards": q["cards_hl"] if hl else q["cards_plain"],
                "expLayout": cfg.get("exp_layout", "box"),
                "diagramDataUri": img_file_to_data_uri(q.get("image") or ""),
                "footRight": cfg.get("foot_right", ""),
                "footCenter": cfg.get("foot_center", ""),
                "showProgressLine": bool(cfg.get("show_progress_line", True)),
                "progressPct": 50,
                "timerNum": 0,
                "timerStyle": cfg.get("timer_style", "ring"),
                "visibleOpts": len(q["options"]),
                "revealAnswer": True,
                "liftedStage": lifted,
                "liftP": 1.0,
                "showExp": bool(q["exp_raw"]),
                "expAlpha": 1.0,
                "phase": 1.0,
            })

        await page.screenshot(path=cfg["out_png"])
        await browser.close()

async def render_ultra_video(cfg):
    questions = cfg["questions"]
    work_dir = cfg["work_dir"]
    out_video = cfg["out_video"]
    os.makedirs(work_dir, exist_ok=True)

    width, height = int(cfg["width"]), int(cfg["height"])
    html_ready = HTML_TEMPLATE.replace("__WIDTH__", str(width)).replace("__HEIGHT__", str(height))
    style_obj = _style_payload(cfg, width, height)

    answer_mode = cfg.get("answer_mode", "lift")
    exp_layout = cfg.get("exp_layout", "box")
    highlight_kw = bool(cfg.get("highlight_kw", True))
    total_display = int(cfg.get("total_display") or len(questions))
    trans_kind = cfg.get("transition", "fade")
    timer_style = cfg.get("timer_style", "ring")
    auto_timing = bool(cfg.get("auto_timing", True))

    q_read_base = float(cfg.get("q_read_sec", 3.0))
    opt_step_sec = float(cfg.get("opt_step_sec", 0.40))
    timer_sec = int(cfg.get("timer_sec", 3))
    ans_hold_sec = float(cfg.get("ans_hold_sec", 1.5))
    exp_hold_base = float(cfg.get("exp_hold_sec", 5.0))

    frames_timeline = []
    sfx_events = []
    cur_t = 0.0
    step_id = 0
    prev_scene_png = None

    def add_frame(png_path, dur):
        nonlocal cur_t
        frames_timeline.append((png_path, dur))
        cur_t += dur

    def add_transition(next_png, tag):
        if prev_scene_png and trans_kind != "none":
            for fp, d in make_transition_frames(prev_scene_png, next_png, trans_kind, work_dir, tag, steps=6):
                add_frame(fp, d)

    async with async_playwright() as p:
        browser = await p.chromium.launch(args=["--no-sandbox", "--disable-dev-shm-usage"])
        page = await browser.new_page(viewport={"width": width, "height": height})
        await page.set_content(html_ready, wait_until="networkidle")
        await page.evaluate("document.fonts.ready")
        await page.evaluate("(st) => window.applyThemeAndStyle(st)", style_obj)

        async def snap_quiz(state_obj, name):
            fp = os.path.join(work_dir, f"{name}.png")
            await page.evaluate("(st) => window.renderState(st)", state_obj)
            await page.screenshot(path=fp)
            return fp

        async def snap_splash(sp_obj, name):
            fp = os.path.join(work_dir, f"{name}.png")
            await page.evaluate("(sp) => window.renderSplash(sp)", sp_obj)
            await page.screenshot(path=fp)
            return fp

        if cfg.get("enable_intro"):
            print("PROGRESS:0:100:جاري تصميم شاشة المقدمة...", flush=True)
            step_id += 1
            fp_intro = await snap_splash({
                "logoDataUri": style_obj["logoDataUri"],
                "qrDataUri": "",
                "pill": cfg.get("top_title", "مراجعة ليلة الامتحان"),
                "title": cfg.get("intro_title") or cfg.get("top_title", "مراجعة ليلة الامتحان"),
                "sub": cfg.get("intro_sub", "أسئلة منتقاة بالإجابات والتعليل الكامل"),
                "foot": f"{cfg.get('foot_right', '')}  •  {cfg.get('foot_center', '')}".strip(" •"),
            }, f"intro_{step_id:04d}")
            sfx_events.append((cur_t, "intro"))
            add_frame(fp_intro, float(cfg.get("intro_sec", 3.0)))
            prev_scene_png = fp_intro

        voice_events = []
        use_edge_voice = cfg.get("voice_provider") == "edge"
        voice_name = cfg.get("voice_name", "ar-EG-ShakirNeural")
        voice_rate = cfg.get("voice_rate", "+0%")
        voice_scope = cfg.get("voice_scope", "q_exp")

        total_q = len(questions)
        for idx, q in enumerate(questions, start=1):
            print(f"PROGRESS:{idx}:{total_q}:جاري تجهيز سؤال {q['num']} ({idx} من {total_q})...", flush=True)
            exp_html = q["exp_html_hl"] if highlight_kw else q["exp_html_plain"]
            cards = q["cards_hl"] if highlight_kw else q["cards_plain"]
            diag_uri = img_file_to_data_uri(q.get("image") or "")

            q_pcm = None
            opts_pcm = None
            exp_pcm = None
            if use_edge_voice:
                if voice_scope in ("q_exp", "q_opts_exp", "q_only"):
                    q_pcm = await _synth_edge_tts_pcm(
                        f"السؤال رقم {q['num']}. {q['question_raw']}",
                        voice_name, voice_rate, work_dir, f"q{idx}"
                    )
                if voice_scope == "q_opts_exp":
                    opts_txt = ". ".join(f"{o['letter']}، {o['raw']}" for o in q["options"])
                    opts_pcm = await _synth_edge_tts_pcm(opts_txt, voice_name, voice_rate, work_dir, f"o{idx}")
                if voice_scope in ("q_exp", "q_opts_exp", "exp_only"):
                    co = q["options"][q["correct_index"]] if q["options"] else None
                    ans_intro = f"الإجابة الصحيحة هي {co['letter']}، {co['raw']}. " if co else ""
                    exp_pcm = await _synth_edge_tts_pcm(
                        ans_intro + (q["exp_raw"] or ""),
                        voice_name, voice_rate, work_dir, f"e{idx}"
                    )

            q_read = q_read_base + (min(2.5, max(0.0, (len(q["question_raw"]) - 90) / 80.0)) if auto_timing else 0.0)
            if q_pcm is not None:
                q_read = max(q_read, len(q_pcm) / float(SR) + 0.45)

            exp_hold = exp_hold_base + (min(4.0, max(0.0, (len(q["exp_raw"]) - 120) / 65.0)) if auto_timing else 0.0)
            if exp_pcm is not None:
                exp_hold = max(exp_hold, len(exp_pcm) / float(SR) + 0.65)

            base = {
                "topTitle": cfg.get("top_title", "مراجعة ليلة الامتحان | أسئلة اختيار من متعدد"),
                "totalDisplay": total_display,
                "qNum": q["num"],
                "topic": q.get("topic", ""),
                "qHtml": q["question_html"],
                "qRawLen": len(q["question_raw"]),
                "options": q["options"],
                "correctIdx": q["correct_index"],
                "expHtml": exp_html,
                "cards": cards,
                "expLayout": exp_layout,
                "diagramDataUri": diag_uri,
                "footRight": cfg.get("foot_right", ""),
                "footCenter": cfg.get("foot_center", ""),
                "showProgressLine": bool(cfg.get("show_progress_line", True)),
                "progressPct": round((idx / float(total_q)) * 100.0, 1),
                "timerNum": 0,
                "timerStyle": timer_style,
                "liftedStage": False,
                "showExp": False,
            }

            step_id += 1
            fp_q = await snap_quiz({**base, "visibleOpts": 0, "revealAnswer": False, "phase": cur_t}, f"f{step_id:05d}")
            add_transition(fp_q, f"tr_q{idx}")
            sfx_events.append((cur_t, "q_in"))
            if q_pcm is not None:
                voice_events.append((cur_t + 0.15, q_pcm))
            add_frame(fp_q, q_read)

            eff_opt_step = opt_step_sec
            if opts_pcm is not None and len(q["options"]) > 0:
                eff_opt_step = max(opt_step_sec, (len(opts_pcm) / float(SR) + 0.35) / len(q["options"]))
                voice_events.append((cur_t + 0.08, opts_pcm))

            for oc in range(1, len(q["options"]) + 1):
                sfx_events.append((cur_t, "opt_pop"))
                hold_o = max(0.15, eff_opt_step - 0.10)
                for fi, ev in enumerate((0.30, 0.70, 1.0)):
                    step_id += 1
                    fp = await snap_quiz({
                        **base, "visibleOpts": oc, "revealAnswer": False,
                        "optAnimIdx": oc - 1, "optAnimP": ev, "phase": cur_t
                    }, f"f{step_id:05d}")
                    add_frame(fp, 0.05 if fi < 2 else hold_o)

            if timer_sec > 0:
                sub_steps = 2 if timer_style in ("ring", "bar") else 1
                for sec_left in range(timer_sec, 0, -1):
                    sfx_events.append((cur_t, "tick" if (sec_left % 2 == 1) else "tock"))
                    for sub in range(sub_steps):
                        frac = (sec_left - (sub / float(sub_steps))) / float(timer_sec)
                        step_id += 1
                        fp = await snap_quiz({
                            **base, "visibleOpts": len(q["options"]), "revealAnswer": False,
                            "timerNum": sec_left, "timerFrac": frac, "phase": cur_t
                        }, f"f{step_id:05d}")
                        add_frame(fp, 1.0 / float(sub_steps))

            sfx_events.append((cur_t, "ding"))
            last_q_png = fp_q
            for fi, (sc, dur_f) in enumerate(((1.036, 0.06), (1.015, 0.06), (1.000, ans_hold_sec))):
                step_id += 1
                fp = await snap_quiz({
                    **base, "visibleOpts": len(q["options"]), "revealAnswer": True,
                    "popScale": sc, "phase": cur_t
                }, f"f{step_id:05d}")
                add_frame(fp, dur_f)
                last_q_png = fp

            if answer_mode == "lift":
                sfx_events.append((cur_t, "lift"))
                if exp_pcm is not None:
                    voice_events.append((cur_t + 0.20, exp_pcm))
                hold_final = exp_hold if (exp_html or exp_pcm is not None) else 2.2
                for fi, (lp, ea, dur_f) in enumerate((
                    (0.18, 0.00, 0.045),
                    (0.42, 0.15, 0.045),
                    (0.66, 0.42, 0.045),
                    (0.86, 0.72, 0.045),
                    (0.96, 0.92, 0.045),
                    (1.00, 1.00, hold_final),
                )):
                    step_id += 1
                    fp = await snap_quiz({
                        **base, "visibleOpts": len(q["options"]), "revealAnswer": True,
                        "liftedStage": True, "liftP": lp,
                        "showExp": bool(exp_html) and (ea > 0.0), "expAlpha": ea, "phase": cur_t
                    }, f"f{step_id:05d}")
                    add_frame(fp, dur_f)
                    last_q_png = fp
            elif exp_html or exp_pcm is not None:
                if exp_pcm is not None:
                    voice_events.append((cur_t + 0.15, exp_pcm))
                for fi, (ea, dur_f) in enumerate(((0.35, 0.06), (0.75, 0.06), (1.00, exp_hold))):
                    step_id += 1
                    fp = await snap_quiz({
                        **base, "visibleOpts": len(q["options"]), "revealAnswer": True,
                        "showExp": bool(exp_html), "expAlpha": ea, "phase": cur_t
                    }, f"f{step_id:05d}")
                    add_frame(fp, dur_f)
                    last_q_png = fp

            prev_scene_png = last_q_png

        if cfg.get("enable_outro"):
            print(f"PROGRESS:{total_q}:{total_q}:جاري تصميم شاشة الختام...", flush=True)
            step_id += 1
            fp_outro = await snap_splash({
                "logoDataUri": style_obj["logoDataUri"],
                "qrDataUri": img_file_to_data_uri(cfg.get("qr_path", "")),
                "pill": "نهاية المراجعة ✨",
                "title": cfg.get("outro_title", "مع أطيب التمنيات بالتفوق والنجاح"),
                "sub": cfg.get("outro_sub", "اشترك في القناة وشارك الفيديو مع زملائك"),
                "foot": f"{cfg.get('foot_right', '')}  •  {cfg.get('foot_center', '')}".strip(" •"),
            }, f"outro_{step_id:04d}")
            add_transition(fp_outro, "tr_outro")
            sfx_events.append((cur_t, "outro"))
            add_frame(fp_outro, float(cfg.get("outro_sec", 3.5)))

        await browser.close()

    print(f"PROGRESS:{total_q}:{total_q}:جاري دمج الصوت والموسيقى وتصدير MP4 قياسي لواتساب ويوتيوب...", flush=True)
    audio_wav = os.path.join(work_dir, "soundtrack.wav")
    build_full_soundtrack(
        total_sec=cur_t,
        sfx_events=sfx_events,
        out_wav=audio_wav,
        music_vol=float(cfg.get("music_vol", 0.35)),
        sfx_vol=float(cfg.get("sfx_vol", 0.65)),
        music_style=cfg.get("music_style", "calm_piano"),
        custom_music_path=cfg.get("custom_music_path", ""),
        voice_events=voice_events,
        voice_vol=float(cfg.get("voice_vol", 1.0)),
        auto_ducking=bool(cfg.get("auto_ducking", True)),
    )

    concat_file = os.path.join(work_dir, "frames.txt")
    with open(concat_file, "w", encoding="utf-8") as f:
        for fp, d in frames_timeline:
            f.write(f"file '{os.path.abspath(fp)}'\n")
            f.write(f"duration {d:.4f}\n")
        f.write(f"file '{os.path.abspath(frames_timeline[-1][0])}'\n")

    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error",
         "-f", "concat", "-safe", "0", "-i", concat_file,
         "-i", audio_wav,
         "-map", "0:v:0", "-map", "1:a:0",
         "-vsync", "cfr", "-r", "30",
         "-c:v", "libx264", "-profile:v", "main", "-level", "4.0",
         "-pix_fmt", "yuv420p", "-preset", "veryfast", "-crf", "21",
         "-c:a", "aac", "-ar", "44100", "-ac", "2", "-b:a", "192k",
         "-movflags", "+faststart",
         "-t", f"{cur_t:.3f}",
         out_video],
        check=True
    )

    dur, size_mb, codecs, w, h = probe_video_info(out_video)
    print(f"META:{dur:.2f}:{size_mb:.2f}:{'+'.join(codecs)}:{w}x{h}", flush=True)
    print(f"DONE:{out_video}", flush=True)

if __name__ == "__main__":
    try:
        with open(sys.argv[1], "r", encoding="utf-8") as f:
            cfg = json.load(f)
        if cfg.get("mode") == "preview":
            asyncio.run(render_preview_png(cfg))
        else:
            asyncio.run(render_ultra_video(cfg))
    except Exception as e:
        print(f"ERROR_DETAIL: {e}", file=sys.stderr, flush=True)
        sys.exit(1)
