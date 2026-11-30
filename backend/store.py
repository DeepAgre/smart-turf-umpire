from datetime import datetime, timezone
from functools import lru_cache
from pathlib import Path
from typing import Any

REVIEWS_DB: dict[str, dict[str, Any]] = {}
DECISIONS_LOG: list[dict[str, Any]] = []


def now_iso() -> str:
    return datetime.now(timezone.utc).isoformat()


def run_cv_model_on_clip(
    clip_path: str,
    review_type: str,
    duration_sec: int,
    annotated_output_path: str,
) -> dict[str, Any]:
    """Run the supplied YOLO ball detector; calibrated decisions need pitch setup."""
    try:
        import cv2
        import numpy as np
        from ultralytics import YOLO
    except ImportError as exc:
        raise RuntimeError(
            "Model dependencies are missing. Install backend/requirements.txt to run analysis."
        ) from exc

    # The project uses best_640 in its experimental Kalman/hybrid trackers.
    model_path = Path(__file__).resolve().parent / "models" / "best_640.pt"
    if not model_path.exists():
        raise RuntimeError(f"Ball model weights were not found: {model_path}")

    cap = cv2.VideoCapture(clip_path)
    if not cap.isOpened():
        raise RuntimeError("The recorded clip could not be decoded for model analysis.")

    model = _load_ball_model(str(model_path))
    fps = cap.get(cv2.CAP_PROP_FPS) or 30.0
    width = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH))
    height = int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    writer = cv2.VideoWriter(
        annotated_output_path,
        cv2.VideoWriter_fourcc(*"MJPG"),
        fps,
        (width, height),
    )
    if not writer.isOpened():
        cap.release()
        raise RuntimeError("Could not create the model annotation video.")

    frame_count = 0
    detected_frames = 0
    low_conf_frames = 0
    predicted_frames = 0
    confidences = []
    frame_idx = 0
    sample_every = max(1, round(fps / 15))
    tracker = cv2.KalmanFilter(4, 2)
    tracker.transitionMatrix = np.array(
        [[1, 0, 1, 0], [0, 1, 0, 1], [0, 0, 1, 0], [0, 0, 0, 1]],
        dtype=np.float32,
    )
    tracker.measurementMatrix = np.array(
        [[1, 0, 0, 0], [0, 1, 0, 0]], dtype=np.float32
    )
    tracker.processNoiseCov = np.eye(4, dtype=np.float32) * 2
    tracker.measurementNoiseCov = np.eye(2, dtype=np.float32) * 10
    tracker.errorCovPost = np.eye(4, dtype=np.float32) * 100
    initialized = False
    missing_frames = 0
    trail = []
    last_box = None
    position = None
    track_status = "NO_DETECTION"
    last_confidence = None
    max_track_gap = 5
    max_association_distance = max(90.0, min(width, height) * 0.18)
    while True:
        ok, frame = cap.read()
        if not ok:
            break
        # The supplied hybrid script uses the larger 960px input and 0.08 threshold.
        # A Kalman gate selects detections near the previous ball position.
        if frame_idx % sample_every == 0:
            frame_count += 1
            result = model.predict(frame, imgsz=960, conf=0.08, iou=0.50, verbose=False)[0]
            candidates = []
            if result.boxes is not None:
                for box in result.boxes:
                    confidence = float(box.conf[0].item())
                    x1, y1, x2, y2 = [int(value) for value in box.xyxy[0].tolist()]
                    center = np.array([(x1 + x2) / 2, (y1 + y2) / 2], dtype=np.float32)
                    candidates.append((confidence, (x1, y1, x2, y2), center))

            selected = None
            predicted = None
            if initialized:
                state = tracker.predict()
                predicted = state[:2, 0].astype(np.float32)
                nearby = [item for item in candidates
                          if float(np.linalg.norm(item[2] - predicted)) <= max_association_distance]
                if nearby:
                    selected = min(nearby, key=lambda item: float(np.linalg.norm(item[2] - predicted)))
                else:
                    missing_frames += 1
                    if missing_frames <= max_track_gap:
                        position = predicted
                        tracker.statePost = tracker.statePre.copy()
                        track_status = "KALMAN_BRIDGE"
                        predicted_frames += 1
                    else:
                        initialized = False
                        trail = []
                        position = None
                        track_status = "NO_DETECTION"
            else:
                credible = [item for item in candidates if item[0] >= 0.12]
                if credible:
                    selected = max(credible, key=lambda item: item[0])
                elif candidates:
                    low_conf_frames += 1
                    confidences.append(max(item[0] for item in candidates))
                    track_status = "LOW_CONF_YOLO"

            last_box = None
            if selected is not None:
                confidence, box_coords, center = selected
                if not initialized:
                    tracker.statePost = np.array(
                        [[center[0]], [center[1]], [0], [0]], dtype=np.float32
                    )
                    tracker.statePre = tracker.statePost.copy()
                    initialized = True
                else:
                    tracker.correct(center.reshape(2, 1))
                position = center
                last_box = (*box_coords, confidence)
                missing_frames = 0
                track_status = "YOLO_DETECTED" if confidence >= 0.12 else "LOW_CONF_YOLO"
                if confidence >= 0.12:
                    detected_frames += 1
                else:
                    low_conf_frames += 1
                confidences.append(confidence)

            if position is not None:
                trail.append(tuple(np.round(position).astype(int)))
                trail = trail[-30:]

        if last_box:
            x1, y1, x2, y2, confidence = last_box
            cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 80), 2)
            cv2.putText(frame, f"YOLO BALL {confidence:.2f}", (x1, max(20, y1 - 8)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 255, 80), 2)
        elif position is not None:
            px, py = np.round(position).astype(int)
            cv2.circle(frame, (px, py), 9, (0, 220, 255), 2)
            cv2.putText(frame, "KALMAN PREDICTION", (max(5, px + 12), max(20, py)),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 220, 255), 2)
        elif track_status == "LOW_CONF_YOLO":
            cv2.putText(frame, "LOW CONFIDENCE BALL CANDIDATE", (18, 32),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 165, 255), 2)
        else:
            cv2.putText(frame, "MODEL RAN / NO BALL OBJECT DETECTED", (18, 32),
                        cv2.FONT_HERSHEY_SIMPLEX, 0.65, (0, 190, 255), 2)
        if len(trail) > 1:
            cv2.polylines(frame, [np.array(trail, dtype="int32")],
                          False, (0, 220, 255), 2)
        cv2.putText(frame, track_status, (18, height - 18),
                    cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        writer.write(frame)
        frame_idx += 1
    cap.release()
    writer.release()
    if frame_count == 0:
        raise RuntimeError("The selected clip contains no decodable video frames.")

    mean_conf = round(sum(confidences) / len(confidences) * 100, 1) if confidences else None
    if detected_frames:
        summary = (
            f"YOLO detected cricket_ball in {detected_frames} of {frame_count} sampled frames; "
            f"Kalman bridged {predicted_frames} missed samples. Pitch calibration and decision logic "
            "are still required for wide or no-ball calls."
        )
    elif low_conf_frames:
        summary = (
            f"The model produced only low-confidence ball candidates in {low_conf_frames} sampled frames. "
            "Review the annotated clip; pitch calibration is still needed for umpire calls."
        )
    else:
        summary = (
            f"The model ran on {frame_count} sampled frames but found no cricket_ball candidate. "
            "Choose a range that includes a delivery; pitch calibration cannot fix a missed detection."
        )
    return {
        "ai_suggestion": "INCONCLUSIVE",
        "confidence": mean_conf,
        "summary_reason": summary,
        "metrics": {
            "model_ran": True,
            "detector_status": "BALL_OBJECT_FOUND" if detected_frames else "LOW_CONF_ONLY" if low_conf_frames else "NO_BALL_OBJECT_FOUND",
            "ball_detections": f"{detected_frames} / {frame_count} sampled frames",
            "low_conf_candidates": low_conf_frames,
            "kalman_bridged_frames": predicted_frames,
            "wide_line_offset": "Requires pitch calibration",
            "no_ball_rule_status": (
                "Needs middle-line, bowler-end, and bounce calibration"
                if review_type == "NO_BALL" else "Not selected"
            ),
            "batter_shift": "Not measured by this model",
            "clip_path": clip_path,
        },
    }


@lru_cache(maxsize=1)
def _load_ball_model(model_path: str):
    from ultralytics import YOLO
    return YOLO(model_path)
