const defaultApiBase = typeof window === "undefined" ? "http://localhost:8000" : window.location.origin;
export const API_BASE = (import.meta.env.VITE_API_BASE || defaultApiBase).replace(/\/$/, "");

export const GROUNDS = Array.from({ length: 26 }, (_, index) => {
  const letter = String.fromCharCode(65 + index);
  return {
    session_code: `TURF-${letter}`,
    venue_name: `Turf ${letter}`,
    match_title: "",
    current_over: "",
    rolling_buffer_sec: 60,
  };
});

export async function validateSessionCode(code) {
  const normalizedCode = code.trim().toUpperCase();
  const match = normalizedCode.match(/(?:TURF[-\s]*)?([A-Z])$/);
  const session = match
    ? GROUNDS.find((ground) => ground.session_code === `TURF-${match[1]}`)
    : null;

  if (!session) {
    throw new Error("Enter a turf name from Turf A to Turf Z, such as turfa.");
  }

  return session;
}

export async function startReviewJob(payload) {
  if (!payload.clipBlob) throw new Error("Record or load a video before creating a review.");
  const formData = new FormData();
  formData.append("session_code", payload.session_code || "TURF-A");
  formData.append("camera_id", payload.camera_id || "cam_1");
  formData.append("camera_label", payload.camera_label || "Camera 1");
  formData.append("review_type", payload.review_type || "WIDE_BALL");
  formData.append("duration_sec", String(payload.duration_sec || 30));
  formData.append("delivery_number", String(payload.delivery_number || 1));
  formData.append("delivery_label", payload.delivery_label || "");
  formData.append("clip_start_sec", String(payload.clip_start_sec || 0));
  formData.append("clip", payload.clipBlob, `clip_${payload.duration_sec || 30}s.webm`);

  const response = await fetch(`${API_BASE}/api/reviews/from-live`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || "The clip could not be processed by the review server.");
  }
  return response.json();
}

export async function startYouTubeReviewJob(payload) {
  const formData = new FormData();
  Object.entries({
    youtube_url: payload.youtube_url,
    start_sec: payload.start_sec || 0,
    end_sec: payload.end_sec,
    session_code: payload.session_code || "TURF-A",
    review_type: payload.review_type || "WIDE_BALL",
    duration_sec: payload.duration_sec ?? 30,
    delivery_number: payload.delivery_number || 1,
    delivery_label: payload.delivery_label || "",
  }).forEach(([key, value]) => formData.append(key, String(value)));

  const response = await fetch(`${API_BASE}/api/reviews/from-youtube`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || "Could not prepare the YouTube clip.");
  }
  return response.json();
}

export async function extractSelectedClip(payload) {
  const file = payload.videoFile || payload.clipBlob;
  if (!file) throw new Error("Load or record a video before extracting a clip.");
  const formData = new FormData();
  formData.append("clip", file, payload.filename || payload.videoFile?.name || "delivery.webm");
  formData.append("session_code", payload.session_code || "TURF-A");
  formData.append("camera_id", payload.camera_id || "upload");
  formData.append("camera_label", payload.camera_label || payload.filename || "Uploaded video");
  formData.append("review_type", payload.review_type || "WIDE_BALL");
  formData.append("delivery_number", String(payload.delivery_number || 1));
  formData.append("delivery_label", payload.delivery_label || "");
  formData.append("start_sec", String(payload.start_sec ?? 0));
  formData.append("end_sec", String(payload.end_sec ?? 10));

  const response = await fetch(`${API_BASE}/api/reviews/from-upload`, {
    method: "POST",
    body: formData,
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || "Could not extract the selected clip.");
  }
  return response.json();
}

export async function saveUmpireDecision(reviewId, payload) {
  // Camera clips are trimmed in-browser and logged in the active session; no server review record exists for these local clip IDs.
  if (reviewId.startsWith("clip_")) return { review_id: reviewId, ...payload };
  const response = await fetch(`${API_BASE}/api/reviews/${reviewId}/decision`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw new Error(error.detail || "Could not save the umpire decision.");
  }
  return response.json();
}
