import os
import re
import sys
import json
import time
import uuid
import shutil
import hashlib
import threading
import subprocess
from pathlib import Path
from typing import List, Optional

from fastapi import FastAPI, Form, File, UploadFile, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import FileResponse, JSONResponse, Response
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

import ultra_silent_engine

APP_DIR = Path(__file__).resolve().parent
ROOT_DIR = APP_DIR.parent
STATIC_DIR = ROOT_DIR / "docs"
DATA_DIR = Path(os.getenv("STUDIO_DATA_DIR", "/tmp/quiz_studio_data"))
UP_DIR = DATA_DIR / "uploads"
OUT_DIR = DATA_DIR / "outputs"
TTS_CACHE_DIR = DATA_DIR / "tts_cache"
UP_DIR.mkdir(parents=True, exist_ok=True)
OUT_DIR.mkdir(parents=True, exist_ok=True)
TTS_CACHE_DIR.mkdir(parents=True, exist_ok=True)

MAX_CONCURRENT_JOBS = max(1, int(os.getenv("MAX_CONCURRENT_JOBS", "2")))
MAX_QUESTIONS = max(1, int(os.getenv("MAX_QUESTIONS", "150")))
MAX_UPLOAD_MB = max(1, int(os.getenv("MAX_UPLOAD_MB", "25")))
JOB_TTL_SECONDS = max(300, int(os.getenv("JOB_TTL_MINUTES", "30")) * 60)

SIZE_DIMS = {
    "1280x720": (1280, 720),
    "1920x1080": (1920, 1080),
    "720x1280": (720, 1280),
    "1080x1920": (1080, 1920),
    "1080x1080": (1080, 1080),
}

app = FastAPI(title="Quiz Video Studio — Multi-User Engine")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

JOBS = {}
JOBS_LOCK = threading.Lock()
RENDER_SEM = threading.Semaphore(MAX_CONCURRENT_JOBS)


def fmt_mmss(sec: float) -> str:
    s = max(0, int(round(sec)))
    return f"{s // 60:02d}:{s % 60:02d}"


def save_upload(uf: Optional[UploadFile], prefix: str) -> str:
    if uf is None or not uf.filename:
        return ""
    safe = re.sub(r"[^A-Za-z0-9._\-\u0600-\u06FF]", "_", os.path.basename(uf.filename))
    dst = UP_DIR / f"{prefix}_{safe}"
    max_bytes = MAX_UPLOAD_MB * 1024 * 1024
    written = 0
    with open(dst, "wb") as f:
        while True:
            chunk = uf.file.read(1024 * 256)
            if not chunk:
                break
            written += len(chunk)
            if written > max_bytes:
                f.close()
                dst.unlink(missing_ok=True)
                raise HTTPException(
                    status_code=413,
                    detail=f"حجم الملف يتجاوز الحد المسموح ({MAX_UPLOAD_MB} MB).",
                )
            f.write(chunk)
    return str(dst)


def build_engine_cfg(
    mode: str,
    payload: dict,
    music_path: str,
    logo_path: str,
    qr_path: str,
    diag_paths: List[str],
):
    q_text = (payload.get("questions_text") or "").strip()
    if not q_text:
        raise HTTPException(status_code=400, detail="من فضلك الصق الأسئلة أو ارفع ملف .txt أولاً.")
    questions = ultra_silent_engine.parse_questions_text(q_text)
    if not questions:
        raise HTTPException(status_code=400, detail="لم يتم التعرف على أسئلة! تأكد من التنسيق.")

    start_i = max(1, int(payload.get("q_from") or 1))
    end_i = int(payload.get("q_to") or len(questions))
    selected = [q for q in questions if start_i <= q["num"] <= end_i]
    if not selected:
        selected = questions[start_i - 1 : end_i]
    if not selected:
        selected = questions

    if len(selected) > MAX_QUESTIONS:
        raise HTTPException(
            status_code=400,
            detail=f"الحد الأقصى للفيديو الواحد هو {MAX_QUESTIONS} سؤال. يمكنك تقسيم الأسئلة إلى أجزاء.",
        )

    if diag_paths:
        img_map = {}
        for p in diag_paths:
            nums = re.findall(r"\d+", ultra_silent_engine.to_eng_digits(os.path.basename(p)))
            if nums:
                img_map[int(nums[0])] = p
        for q in selected:
            if q["num"] in img_map:
                q["image"] = img_map[q["num"]]

    w, h = SIZE_DIMS.get(payload.get("size_key", "1280x720"), (1280, 720))
    total_disp = int(payload.get("total_display") or 0)
    return {
        "mode": mode,
        "preview_target": payload.get("preview_target", "question"),
        "questions": selected,
        "width": w,
        "height": h,
        "total_display": total_disp if total_disp > 0 else len(questions),
        "answer_mode": payload.get("answer_mode", "lift"),
        "exp_layout": payload.get("exp_layout", "box"),
        "highlight_kw": bool(payload.get("highlight_kw", True)),
        "theme": payload.get("theme", "navy_gold"),
        "use_custom_colors": bool(payload.get("use_custom_colors", False)),
        "custom_bg": payload.get("custom_bg", "#0F172A"),
        "custom_accent": payload.get("custom_accent", "#E6B84C"),
        "custom_text": payload.get("custom_text", "#F8FAFC"),
        "custom_correct_bg": payload.get("custom_correct_bg", "#2E7D4B"),
        "custom_opt_bg": payload.get("custom_opt_bg", "#1E293B"),
        "music_style": payload.get("music_style", "calm_piano"),
        "music_vol": float(payload.get("music_vol", 0.35)),
        "sfx_vol": float(payload.get("sfx_vol", 0.65)),
        "voice_provider": payload.get("voice_provider", "none"),
        "voice_name": payload.get("voice_name", "ar-EG-ShakirNeural"),
        "voice_rate": payload.get("voice_rate", "+0%"),
        "voice_scope": payload.get("voice_scope", "q_exp"),
        "voice_vol": float(payload.get("voice_vol", 1.0)),
        "auto_ducking": bool(payload.get("auto_ducking", True)),
        "custom_music_path": music_path,
        "auto_timing": bool(payload.get("auto_timing", True)),
        "q_read_sec": float(payload.get("q_read_sec", 3.0)),
        "opt_step_sec": float(payload.get("opt_step_sec", 0.4)),
        "timer_sec": int(payload.get("timer_sec", 3)),
        "ans_hold_sec": float(payload.get("ans_hold_sec", 1.5)),
        "exp_hold_sec": float(payload.get("exp_hold_sec", 5.5)),
        "font_family": payload.get("font_family", "Cairo"),
        "q_size": int(payload.get("q_size", 42)),
        "opt_size": int(payload.get("opt_size", 32)),
        "exp_size": int(payload.get("exp_size", 28)),
        "auto_max_text": bool(payload.get("auto_max_text", True)),
        "text_scale": float(payload.get("text_scale", 1.0)),
        "line_height": float(payload.get("line_height", 1.46)),
        "pattern": payload.get("pattern", "none"),
        "timer_style": payload.get("timer_style", "ring"),
        "transition": payload.get("transition", "fade"),
        "top_title": (payload.get("top_title") or "").strip() or "مراجعة ليلة الامتحان",
        "foot_right": (payload.get("foot_right") or "").strip(),
        "foot_center": (payload.get("foot_center") or "").strip(),
        "show_progress_line": bool(payload.get("show_progress_line", True)),
        "enable_intro": bool(payload.get("enable_intro", False)),
        "intro_title": (payload.get("intro_title") or "").strip(),
        "intro_sub": (payload.get("intro_sub") or "").strip(),
        "intro_sec": float(payload.get("intro_sec", 3.0)),
        "enable_outro": bool(payload.get("enable_outro", False)),
        "outro_title": (payload.get("outro_title") or "").strip(),
        "outro_sub": (payload.get("outro_sub") or "").strip(),
        "outro_sec": float(payload.get("outro_sec", 3.5)),
        "qr_path": qr_path,
        "logo_path": logo_path,
        "wm_text": (payload.get("wm_text") or "").strip(),
        "wm_pos": payload.get("wm_pos", "bottom-left"),
        "wm_opacity": float(payload.get("wm_opacity", 0.35)),
    }


def _cleanup_loop():
    """Periodically deletes expired jobs and old temporary uploads/outputs."""
    while True:
        time.sleep(300)
        now = time.time()
        with JOBS_LOCK:
            expired = [
                jid
                for jid, info in JOBS.items()
                if info.get("status") in ("done", "error")
                and (now - info.get("updated_at", now)) > JOB_TTL_SECONDS
            ]
            for jid in expired:
                info = JOBS.pop(jid, None)
                if info and info.get("filepath"):
                    Path(info["filepath"]).unlink(missing_ok=True)
        for folder in (UP_DIR, OUT_DIR):
            for entry in folder.iterdir():
                try:
                    if (now - entry.stat().st_mtime) > JOB_TTL_SECONDS:
                        if entry.is_dir():
                            shutil.rmtree(entry, ignore_errors=True)
                        else:
                            entry.unlink(missing_ok=True)
                except Exception:
                    pass


threading.Thread(target=_cleanup_loop, daemon=True).start()


def _cleanup_files(paths: List[str]):
    for p in paths:
        if p:
            try:
                Path(p).unlink(missing_ok=True)
            except Exception:
                pass


def _run_export_job(job_id: str, cfg: dict, temp_uploads: List[str]):
    try:
        with JOBS_LOCK:
            JOBS[job_id]["message"] = "في انتظار دورك بالمعالج..."
            JOBS[job_id]["updated_at"] = time.time()

        with RENDER_SEM:
            with JOBS_LOCK:
                JOBS[job_id]["message"] = f"جاري تجهيز {len(cfg['questions'])} سؤال..."
                JOBS[job_id]["progress"] = 8
                JOBS[job_id]["updated_at"] = time.time()

            cfg_path = OUT_DIR / f"job_{job_id}.json"
            with open(cfg_path, "w", encoding="utf-8") as f:
                json.dump(cfg, f, ensure_ascii=False)

            proc = subprocess.Popen(
                [sys.executable, str(APP_DIR / "ultra_silent_engine.py"), str(cfg_path)],
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                text=True,
                bufsize=1,
            )
            logs = []
            meta_line = ""
            assert proc.stdout is not None
            for line in proc.stdout:
                line = line.strip()
                logs.append(line)
                if line.startswith("PROGRESS:"):
                    parts = line.split(":", 3)
                    if len(parts) == 4:
                        ci, ti, msg = int(parts[1]), int(parts[2]), parts[3]
                        pct = int(min(95, max(10, (ci / max(1, ti)) * 90)))
                        with JOBS_LOCK:
                            JOBS[job_id]["progress"] = pct
                            JOBS[job_id]["message"] = msg
                            JOBS[job_id]["updated_at"] = time.time()
                elif line.startswith("META:"):
                    meta_line = line
            proc.wait()

            shutil.rmtree(cfg["work_dir"], ignore_errors=True)
            cfg_path.unlink(missing_ok=True)
            _cleanup_files(temp_uploads)

            if proc.returncode != 0 or not os.path.exists(cfg["out_video"]):
                with JOBS_LOCK:
                    JOBS[job_id]["status"] = "error"
                    JOBS[job_id]["error"] = "\n".join(logs[-8:]).replace("ERROR_DETAIL:", "").strip()
                    JOBS[job_id]["updated_at"] = time.time()
                return

            meta_html = "✅ تم إنتاج فيديو MP4 قياسي جاهز لواتساب ويوتيوب!"
            if meta_line:
                _, dur_s, mb_s, codecs_s, res_s = meta_line.split(":")
                meta_html = (
                    f"✅ فيديو MP4 حقيقي (Playwright + FFmpeg) جاهز 100% لواتساب ويوتيوب!<br>"
                    f"⏱️ المدة الحقيقية: <b>{fmt_mmss(float(dur_s))}</b> ({dur_s} ثانية) | "
                    f"📐 الدقة: <b>{res_s}</b> | 💾 الحجم: <b>{mb_s} MB</b> | 🎞️ {codecs_s} + FastStart"
                )

            with JOBS_LOCK:
                JOBS[job_id].update(
                    {
                        "status": "done",
                        "progress": 100,
                        "message": "تم التصدير بنجاح!",
                        "filename": os.path.basename(cfg["out_video"]),
                        "filepath": cfg["out_video"],
                        "stream_url": f"/api/stream/{job_id}",
                        "download_url": f"/api/download/{job_id}",
                        "meta_html": meta_html,
                        "updated_at": time.time(),
                    }
                )
    except Exception as e:
        _cleanup_files(temp_uploads)
        with JOBS_LOCK:
            JOBS[job_id]["status"] = "error"
            JOBS[job_id]["error"] = str(e)
            JOBS[job_id]["updated_at"] = time.time()


@app.get("/api/health")
def health():
    return {
        "ok": True,
        "engine": "playwright-ffmpeg",
        "tts": "edge-neural",
        "max_concurrent_jobs": MAX_CONCURRENT_JOBS,
        "max_questions": MAX_QUESTIONS,
    }


ALLOWED_EDGE_VOICES = {
    "ar-EG-ShakirNeural",
    "ar-EG-SalmaNeural",
    "ar-SA-HamedNeural",
    "ar-SA-ZariyahNeural",
    "ar-AE-HamdanNeural",
    "ar-SY-LaithNeural",
}


class TtsRequest(BaseModel):
    text: str
    voice: str = "ar-EG-ShakirNeural"
    rate: str = "+0%"


@app.post("/api/tts")
async def api_tts(req: TtsRequest):
    clean = ultra_silent_engine.normalize_arabic_speech(req.text)
    if not clean:
        raise HTTPException(status_code=400, detail="النص المطلوب نطقه فارغ.")
    if len(clean) > 2500:
        clean = clean[:2500]
    voice = req.voice if req.voice in ALLOWED_EDGE_VOICES else "ar-EG-ShakirNeural"
    rate = req.rate if re.match(r"^[+-]\d{1,2}%$", req.rate or "") else "+0%"

    cache_key = hashlib.sha256(f"{voice}|{rate}|{clean}".encode("utf-8")).hexdigest()[:24]
    cache_file = TTS_CACHE_DIR / f"{cache_key}.mp3"
    if cache_file.exists():
        return Response(content=cache_file.read_bytes(), media_type="audio/mpeg")

    try:
        import edge_tts
    except ImportError:
        raise HTTPException(status_code=501, detail="مكتبة edge-tts غير مثبتة على السيرفر.")

    try:
        comm = edge_tts.Communicate(clean, voice, rate=rate)
        await comm.save(str(cache_file))
        return Response(content=cache_file.read_bytes(), media_type="audio/mpeg")
    except Exception as e:
        cache_file.unlink(missing_ok=True)
        raise HTTPException(status_code=502, detail=f"تعذر توليد الصوت من Edge TTS: {e}")


@app.get("/api/samples")
def get_samples():
    sample_file = APP_DIR / "samples.json"
    if not sample_file.exists():
        return JSONResponse({})
    with open(sample_file, "r", encoding="utf-8") as f:
        return JSONResponse(json.load(f))


@app.post("/api/preview")
def api_preview(
    config_json: str = Form(...),
    custom_music: Optional[UploadFile] = File(None),
    logo_file: Optional[UploadFile] = File(None),
    qr_file: Optional[UploadFile] = File(None),
    diag_images: List[UploadFile] = File(default=[]),
):
    payload = json.loads(config_json)
    tag = uuid.uuid4().hex[:8]
    logo_p = save_upload(logo_file, f"logo_{tag}")
    qr_p = save_upload(qr_file, f"qr_{tag}")
    diag_ps = [save_upload(d, f"diag_{tag}_{i}") for i, d in enumerate(diag_images) if d and d.filename]

    cfg = build_engine_cfg("preview", payload, "", logo_p, qr_p, diag_ps)
    out_png = OUT_DIR / f"prev_{tag}.png"
    cfg_path = OUT_DIR / f"prev_{tag}.json"
    cfg["out_png"] = str(out_png)
    with open(cfg_path, "w", encoding="utf-8") as f:
        json.dump(cfg, f, ensure_ascii=False)

    try:
        with RENDER_SEM:
            res = subprocess.run(
                [sys.executable, str(APP_DIR / "ultra_silent_engine.py"), str(cfg_path)],
                capture_output=True,
                text=True,
            )
    finally:
        cfg_path.unlink(missing_ok=True)
        _cleanup_files([logo_p, qr_p, *diag_ps])

    if res.returncode != 0 or not out_png.exists():
        err = (res.stderr or res.stdout or "خطأ").replace("ERROR_DETAIL:", "").strip()
        raise HTTPException(status_code=500, detail=err)
    return {"image_url": f"/api/preview_img/prev_{tag}.png"}


@app.get("/api/preview_img/{fname}")
def get_preview_img(fname: str):
    fp = OUT_DIR / os.path.basename(fname)
    if not fp.exists():
        raise HTTPException(status_code=404)
    return FileResponse(str(fp), media_type="image/png")


@app.post("/api/export")
def api_export(
    config_json: str = Form(...),
    custom_music: Optional[UploadFile] = File(None),
    logo_file: Optional[UploadFile] = File(None),
    qr_file: Optional[UploadFile] = File(None),
    diag_images: List[UploadFile] = File(default=[]),
):
    payload = json.loads(config_json)
    job_id = uuid.uuid4().hex[:10]
    music_p = save_upload(custom_music, f"music_{job_id}")
    logo_p = save_upload(logo_file, f"logo_{job_id}")
    qr_p = save_upload(qr_file, f"qr_{job_id}")
    diag_ps = [save_upload(d, f"diag_{job_id}_{i}") for i, d in enumerate(diag_images) if d and d.filename]

    cfg = build_engine_cfg("video", payload, music_p, logo_p, qr_p, diag_ps)
    qf, ql = cfg["questions"][0]["num"], cfg["questions"][-1]["num"]
    cfg["work_dir"] = str(OUT_DIR / f"work_{job_id}")
    cfg["out_video"] = str(OUT_DIR / f"quiz_q{qf}_to_{ql}_{job_id}.mp4")

    with JOBS_LOCK:
        JOBS[job_id] = {
            "status": "running",
            "progress": 5,
            "message": f"تم استلام الطلب ({len(cfg['questions'])} سؤال)...",
            "updated_at": time.time(),
        }

    threading.Thread(
        target=_run_export_job,
        args=(job_id, cfg, [music_p, logo_p, qr_p, *diag_ps]),
        daemon=True,
    ).start()
    return {"job_id": job_id}


@app.get("/api/job/{job_id}")
def api_job(job_id: str):
    with JOBS_LOCK:
        j = JOBS.get(job_id)
        if not j:
            raise HTTPException(status_code=404)
        return dict(j)


@app.get("/api/stream/{job_id}")
def api_stream(job_id: str):
    with JOBS_LOCK:
        j = JOBS.get(job_id)
    if not j or not os.path.exists(j.get("filepath", "")):
        raise HTTPException(status_code=404)
    return FileResponse(j["filepath"], media_type="video/mp4")


@app.get("/api/download/{job_id}")
def api_download(job_id: str):
    with JOBS_LOCK:
        j = JOBS.get(job_id)
    if not j or not os.path.exists(j.get("filepath", "")):
        raise HTTPException(status_code=404)
    return FileResponse(j["filepath"], media_type="video/mp4", filename=j["filename"])


# Serve the public Studio frontend directly when running via Docker / Python server
if STATIC_DIR.exists():
    app.mount("/", StaticFiles(directory=str(STATIC_DIR), html=True), name="static")
