import uuid
import subprocess
import re
import math
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import FileResponse
from starlette.background import BackgroundTask
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles

from schemas import CallLabel, UmpireDecisionInput
from store import DECISIONS_LOG, REVIEWS_DB, now_iso

BASE_DIR = Path(__file__).resolve().parent
CLIPS_DIR = BASE_DIR / "storage" / "clips"
CLIPS_DIR.mkdir(parents=True, exist_ok=True)


def normalize_clip(source_path: Path, output_path: Path, start_sec: float, duration_sec: float) -> None:
    """Remux fragmented MediaRecorder WebM into an indexed, browser-friendly MP4."""
    try:
        import imageio_ffmpeg
    except ImportError as exc:
        raise HTTPException(
            status_code=503,
            detail="Clip conversion is unavailable. Install backend/requirements.txt.",
        ) from exc

    command = [
        imageio_ffmpeg.get_ffmpeg_exe(), "-y", "-v", "error", "-fflags", "+genpts+igndts+discardcorrupt",
        "-i", str(source_path), "-ss", str(max(0, start_sec)), "-t", str(duration_sec),
        "-map", "0:v:0", "-map", "0:a:0?", "-c:v", "libx264", "-preset", "veryfast", "-pix_fmt", "yuv420p",
        "-c:a", "aac", "-b:a", "128k", "-max_interleave_delta", "0",
        "-movflags", "+faststart", str(output_path),
    ]
    result = subprocess.run(command, capture_output=True, text=True, timeout=1800)
    if result.returncode != 0 or not output_path.exists() or output_path.stat().st_size == 0:
        raise HTTPException(status_code=422, detail="The recorded clip could not be repaired for playback.")
    probe = subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-v", "error", "-i", str(output_path), "-f", "null", "-"],
        capture_output=True, text=True, timeout=1800,
    )
    if probe.returncode != 0:
        output_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail="The extracted clip failed its playback integrity check.")
    # Detect short encodes before returning a file that would appear to stop mid playback.
    inspect = subprocess.run(
        [imageio_ffmpeg.get_ffmpeg_exe(), "-i", str(output_path), "-f", "null", "-"],
        capture_output=True, text=True, timeout=1800,
    )
    match = re.search(r"time=(\d+):(\d+):(\d+(?:\.\d+)?)", inspect.stderr)
    if match:
        actual_duration = int(match.group(1)) * 3600 + int(match.group(2)) * 60 + float(match.group(3))
        if actual_duration + 0.25 < duration_sec:
            output_path.unlink(missing_ok=True)
            raise HTTPException(status_code=422, detail=f"The source only contains {actual_duration:.1f} seconds of playable video in the selected range ({duration_sec:.1f} seconds requested). Please choose another range or record again.")


def build_review_record(review_id, clip_path, clip_filename, session_code, camera_id,
                        camera_label, review_type, duration_sec, delivery_number,
                        delivery_label, source_start_sec=0, source_end_sec=None):
    record = {
        "review_id": review_id,
        "session_code": session_code.upper(),
        "camera_id": camera_id,
        "camera_label": camera_label,
        "review_type": review_type,
        "duration_sec": duration_sec,
        "delivery_number": delivery_number,
        "delivery_label": delivery_label.strip(),
        "clip_start_sec": 0,
        "source_start_sec": source_start_sec,
        "source_end_sec": source_end_sec if source_end_sec is not None else source_start_sec + duration_sec,
        "clip_filename": clip_filename,
        "clip_url": f"/media/clips/{clip_filename}",
        "clip_path": str(clip_path),
        "created_at": now_iso(),
    }
    REVIEWS_DB[review_id] = record
    return record

app = FastAPI(title="Smart Turf Umpire API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.mount("/media/clips", StaticFiles(directory=str(CLIPS_DIR)), name="clips")


@app.get("/health")
def health():
    return {"status": "ok"}


@app.post("/api/clips/extract")
async def extract_clip(
    start_sec: float = Form(...),
    end_sec: float = Form(...),
    clip: UploadFile = File(...),
):
    if start_sec < 0 or end_sec <= start_sec:
        raise HTTPException(status_code=400, detail="Choose a valid clip range.")
    content = await clip.read()
    if not content:
        raise HTTPException(status_code=400, detail="The camera recording is empty.")

    clip_id = uuid.uuid4().hex
    source_path = CLIPS_DIR / f"extract_{clip_id}_source.webm"
    output_path = CLIPS_DIR / f"extract_{clip_id}.mp4"
    source_path.write_bytes(content)
    try:
        normalize_clip(source_path, output_path, start_sec, end_sec - start_sec)
    except Exception:
        source_path.unlink(missing_ok=True)
        output_path.unlink(missing_ok=True)
        raise

    def remove_temp_files():
        source_path.unlink(missing_ok=True)
        output_path.unlink(missing_ok=True)

    return FileResponse(
        output_path,
        media_type="video/mp4",
        filename=f"turf-clip-{clip_id}.mp4",
        background=BackgroundTask(remove_temp_files),
    )


@app.post("/api/reviews/from-live")
async def create_review_from_live(
    session_code: str = Form("TURF-A"),
    camera_id: str = Form("cam_1"),
    camera_label: str = Form("Camera 1"),
    review_type: str = Form("WIDE_BALL"),
    duration_sec: int = Form(30),
    delivery_number: int = Form(1),
    delivery_label: str = Form(""),
    clip_start_sec: float = Form(0),
    clip: UploadFile = File(...),
):
    if review_type not in ("WIDE_BALL", "NO_BALL"):
        raise HTTPException(status_code=400, detail="Invalid review_type")
    if duration_sec < 1 or duration_sec > 600:
        raise HTTPException(status_code=400, detail="Clip duration must be between 1 second and 10 minutes.")

    content = await clip.read()
    if not content:
        raise HTTPException(status_code=400, detail="Clip file is empty")

    review_id = f"rev_{uuid.uuid4().hex[:8]}"
    ext = Path(clip.filename or "clip.webm").suffix or ".webm"
    source_path = CLIPS_DIR / f"{review_id}_source{ext}"
    source_path.write_bytes(content)
    clip_filename = f"{review_id}_{duration_sec}s.mp4"
    clip_path = CLIPS_DIR / clip_filename
    normalize_clip(source_path, clip_path, clip_start_sec, duration_sec)
    source_path.unlink(missing_ok=True)

    return build_review_record(
        review_id, clip_path, clip_filename, session_code, camera_id, camera_label,
        review_type, duration_sec, delivery_number, delivery_label,
    )


@app.post("/api/reviews/from-youtube")
def create_review_from_youtube(
    youtube_url: str = Form(...),
    start_sec: float = Form(0),
    end_sec: float = Form(45),
    session_code: str = Form("TURF-A"),
    review_type: str = Form("WIDE_BALL"),
    duration_sec: int = Form(30),
    delivery_number: int = Form(1),
    delivery_label: str = Form(""),
):
    if not re.match(r"^https?://(www\.)?(youtube\.com|youtu\.be)/", youtube_url.strip(), re.I):
        raise HTTPException(status_code=400, detail="Enter a YouTube video or live URL.")
    if review_type not in ("WIDE_BALL", "NO_BALL"):
        raise HTTPException(status_code=400, detail="Choose Wide Ball or No Ball.")
    if start_sec < 0 or end_sec <= start_sec:
        raise HTTPException(status_code=400, detail="Enter an end time greater than the start time.")
    actual_duration = end_sec - start_sec
    if actual_duration < 1 or actual_duration > 600:
        raise HTTPException(status_code=400, detail="Timestamp range must be between 1 second and 10 minutes.")
    if abs(actual_duration - duration_sec) > 0.05:
        raise HTTPException(status_code=400, detail="Clip duration must match the timestamp range.")
    try:
        import imageio_ffmpeg
        import yt_dlp
        from yt_dlp.postprocessor.ffmpeg import FFmpegPostProcessor
        from yt_dlp.utils import download_range_func
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="Install backend/requirements.txt to use YouTube sources.") from exc

    review_id = f"rev_{uuid.uuid4().hex[:8]}"
    source_prefix = CLIPS_DIR / f"{review_id}_youtube"
    source_path = None
    clip_filename = f"{review_id}_{duration_sec}s.mp4"
    clip_path = CLIPS_DIR / clip_filename
    ffmpeg_exe = imageio_ffmpeg.get_ffmpeg_exe()
    options = {
        "format": "bestvideo[ext=mp4]+bestaudio[ext=m4a]/best[ext=mp4]/best",
        "outtmpl": f"{source_prefix}.%(ext)s",
        "merge_output_format": "mp4",
        "download_ranges": download_range_func(None, [(start_sec, end_sec)]),
        "force_keyframes_at_cuts": True,
        "ffmpeg_location": ffmpeg_exe,
        "quiet": True,
        "no_warnings": True,
        "noplaylist": True,
    }
    # yt-dlp's partial-download path checks FFmpeg before it reads the per-downloader
    # ffmpeg_location option, so expose imageio-ffmpeg's bundled executable there too.
    ffmpeg_location_token = FFmpegPostProcessor._ffmpeg_location.set(ffmpeg_exe)
    try:
        with yt_dlp.YoutubeDL(options) as downloader:
            downloader.download([youtube_url.strip()])
        candidates = [path for path in CLIPS_DIR.glob(f"{review_id}_youtube*") if path.is_file() and not path.name.endswith(".part")]
        candidates.sort(key=lambda path: (path.suffix.lower() == ".mp4", path.stat().st_size), reverse=True)
        if not candidates:
            raise RuntimeError("YouTube did not return a downloadable video segment.")
        source_path = candidates[0]
        normalize_clip(source_path, clip_path, 0, duration_sec)
    except Exception as exc:
        for path in CLIPS_DIR.glob(f"{review_id}_youtube*"):
            path.unlink(missing_ok=True)
        clip_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail=f"Could not extract this YouTube segment: {exc}") from exc
    finally:
        FFmpegPostProcessor._ffmpeg_location.reset(ffmpeg_location_token)
        for path in CLIPS_DIR.glob(f"{review_id}_youtube*"):
            path.unlink(missing_ok=True)

    return build_review_record(
        review_id, clip_path, clip_filename, session_code, "youtube",
        "YouTube match video", review_type, duration_sec, delivery_number,
        delivery_label, source_start_sec=start_sec, source_end_sec=end_sec,
    )


@app.post("/api/reviews/from-upload")
async def create_review_from_upload(
    session_code: str = Form("TURF-A"),
    review_type: str = Form("WIDE_BALL"),
    delivery_number: int = Form(1),
    delivery_label: str = Form(""),
    start_sec: float = Form(0),
    end_sec: float = Form(10),
    clip: UploadFile = File(...),
):
    if review_type not in ("WIDE_BALL", "NO_BALL"):
        raise HTTPException(status_code=400, detail="Choose Wide Ball or No Ball.")

    allowed_extensions = {".mp4", ".m4v", ".mov", ".webm", ".mkv", ".avi"}
    extension = Path(clip.filename or "").suffix.lower()
    if extension not in allowed_extensions:
        raise HTTPException(status_code=400, detail="Choose an MP4, MOV, WebM, MKV, or AVI video file.")

    max_upload_bytes = 500 * 1024 * 1024
    content = await clip.read(max_upload_bytes + 1)
    if not content:
        raise HTTPException(status_code=400, detail="The selected video file is empty.")
    if len(content) > max_upload_bytes:
        raise HTTPException(status_code=413, detail="Video uploads must be smaller than 500 MB.")

    try:
        import cv2
    except ImportError as exc:
        raise HTTPException(status_code=503, detail="Install backend/requirements.txt to decode uploaded videos.") from exc

    review_id = f"rev_{uuid.uuid4().hex[:8]}"
    source_path = CLIPS_DIR / f"{review_id}_upload{extension}"
    source_path.write_bytes(content)
    cap = cv2.VideoCapture(str(source_path))
    if not cap.isOpened():
        source_path.unlink(missing_ok=True)
        raise HTTPException(status_code=422, detail="The selected file is not a readable video.")
    fps = cap.get(cv2.CAP_PROP_FPS) or 0
    frame_count = cap.get(cv2.CAP_PROP_FRAME_COUNT) or 0
    cap.release()
    duration_sec = frame_count / fps if fps > 0 else 0
    if duration_sec < 1 or duration_sec > 600:
        source_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="Video duration must be between 1 second and 10 minutes.")
    if start_sec < 0 or end_sec <= start_sec or end_sec > duration_sec + 0.05:
        source_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail=f"Choose a valid timestamp range within the uploaded video's {duration_sec:.1f} seconds.")

    clip_duration_sec = end_sec - start_sec
    if clip_duration_sec < 1 or clip_duration_sec > 600:
        source_path.unlink(missing_ok=True)
        raise HTTPException(status_code=400, detail="The selected clip range must be between 1 second and 10 minutes.")

    clip_filename = f"{review_id}_{math.ceil(clip_duration_sec)}s.mp4"
    clip_path = CLIPS_DIR / clip_filename
    try:
        normalize_clip(source_path, clip_path, start_sec, clip_duration_sec)
        pass
    except HTTPException:
        clip_path.unlink(missing_ok=True)
        raise
    finally:
        source_path.unlink(missing_ok=True)

    return build_review_record(
        review_id, clip_path, clip_filename, session_code, "upload",
        "Uploaded video", review_type, clip_duration_sec, delivery_number,
        delivery_label, source_start_sec=start_sec, source_end_sec=end_sec,
    )


@app.post("/api/reviews/{review_id}/decision")
def save_decision(review_id: str, payload: UmpireDecisionInput):
    review = REVIEWS_DB.get(review_id)
    if not review:
        raise HTTPException(status_code=404, detail="Review not found")

    ai_call: CallLabel = "INCONCLUSIVE"
    if payload.decision_mode == "USE_AI":
        final_call: CallLabel = ai_call
    elif payload.decision_mode == "INCONCLUSIVE":
        final_call = "INCONCLUSIVE"
    else:
        if not payload.final_call:
            raise HTTPException(status_code=400, detail="final_call required for OVERRIDE_AI")
        final_call = payload.final_call

    entry = {
        "review_id": review_id,
        "session_code": review["session_code"],
        "camera_label": review["camera_label"],
        "review_type": review["review_type"],
        "duration_sec": review["duration_sec"],
        "delivery_number": review.get("delivery_number", 1),
        "delivery_label": review.get("delivery_label", ""),
        "clip_filename": review["clip_filename"],
        "clip_url": review["clip_url"],
        "clip_path": review["clip_path"],
        "ai_suggestion": ai_call,
        "decision_mode": payload.decision_mode,
        "final_call": final_call,
        "agreed_with_ai": final_call == ai_call,
        "training_eligible": final_call != "INCONCLUSIVE",
        "notes": payload.notes,
        "decided_at": now_iso(),
    }

    DECISIONS_LOG.insert(0, entry)
    return entry


@app.get("/api/decisions/logs")
def get_logs():
    return {"count": len(DECISIONS_LOG), "logs": DECISIONS_LOG}
