import { useEffect, useMemo, useRef, useState } from "react";
import { API_BASE, saveUmpireDecision } from "../services/api";

function displayTimestamp(seconds) {
  const wholeSeconds = Math.max(0, Math.floor(seconds || 0));
  const hours = String(Math.floor(wholeSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((wholeSeconds % 3600) / 60)).padStart(2, "0");
  const remainder = String(wholeSeconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

export default function ReviewStudioPage({
  session,
  reviewFallback,
  onDecisionLogged,
  onExit,
  onBackToCameras,
}) {
  const review = reviewFallback;
  const videoSrc = useMemo(() => {
    const clipUrl = review?.clip_url;
    if (clipUrl) return /^(blob:|data:|https?:)/.test(clipUrl) ? clipUrl : new URL(clipUrl, API_BASE).toString();
    return review?.clipBlob ? URL.createObjectURL(review.clipBlob) : null;
  }, [review]);
  const predictedVideoSrc = useMemo(() => {
    const clipUrl = review?.predicted_clip_url;
    return clipUrl ? (/^(blob:|data:|https?:)/.test(clipUrl) ? clipUrl : new URL(clipUrl, API_BASE).toString()) : null;
  }, [review]);
  const [isPlaying, setIsPlaying] = useState(false);
  const [playhead, setPlayhead] = useState(review.clip_start_sec || 0);
  const [clipWindow, setClipWindow] = useState({
    start: review.clip_start_sec || 0,
    end: (review.clip_start_sec || 0) + review.duration_sec,
  });
  const [speed, setSpeed] = useState(1.0);
  const [decisionMode, setDecisionMode] = useState("USE_AI");
  const [overrideCall, setOverrideCall] = useState("FAIR_DELIVERY");
  const [notes, setNotes] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [fullscreenPane, setFullscreenPane] = useState(null);

  const videoElRef = useRef(null);
  const predictedVideoRef = useRef(null);
  const rawPaneRef = useRef(null);
  const predictedPaneRef = useRef(null);

  useEffect(() => {
    const syncFullscreenState = () => {
      if (document.fullscreenElement === rawPaneRef.current) setFullscreenPane("raw");
      else if (document.fullscreenElement === predictedPaneRef.current) setFullscreenPane("predicted");
      else setFullscreenPane(null);
    };
    document.addEventListener("fullscreenchange", syncFullscreenState);
    return () => document.removeEventListener("fullscreenchange", syncFullscreenState);
  }, []);

  useEffect(() => () => {
    if (review?.clipBlob && videoSrc?.startsWith("blob:")) URL.revokeObjectURL(videoSrc);
  }, [review, videoSrc]);

  useEffect(() => {
    if (videoElRef.current) {
      videoElRef.current.playbackRate = speed;
    }
    if (predictedVideoRef.current) predictedVideoRef.current.playbackRate = speed;
  }, [speed, videoSrc, predictedVideoSrc]);

  function handleTogglePlay() {
    const el = videoElRef.current;
    if (!el || !videoSrc) return;
    if (el.paused) {
      el.play().catch(() => {});
      predictedVideoRef.current?.play().catch(() => {});
    } else {
      el.pause();
      predictedVideoRef.current?.pause();
    }
  }

  function handleReplay() {
    const el = videoElRef.current;
    if (!el || !videoSrc) return;
    el.currentTime = clipWindow.start;
    if (predictedVideoRef.current) predictedVideoRef.current.currentTime = clipWindow.start;
    el.playbackRate = speed;
    el.play().catch(() => {});
    predictedVideoRef.current?.play().catch(() => {});
  }

  async function handleFullscreen(paneRef) {
    const target = paneRef.current;
    if (!target) return;
    try {
      if (document.fullscreenElement === target) await document.exitFullscreen?.();
      else {
        if (document.fullscreenElement) await document.exitFullscreen?.();
        await target.requestFullscreen?.();
      }
    } catch {
      // Browser may block fullscreen when it did not start from a direct click.
    }
  }

  const finalCall =
    decisionMode === "USE_AI"
      ? review.ai_suggestion
      : decisionMode === "INCONCLUSIVE"
      ? "INCONCLUSIVE"
      : overrideCall;

  async function handleConfirmDecision(e) {
    e.preventDefault();
    const record = {
      review_id: review.review_id,
      session_code: session.session_code,
      camera_label: review.camera_label || review.camera_id,
      review_type: review.review_type,
      duration_sec: review.duration_sec,
      delivery_number: review.delivery_number,
      delivery_label: review.delivery_label,
      ai_suggestion: review.ai_suggestion,
      decision_mode: decisionMode,
      final_call: finalCall,
      agreed_with_ai: finalCall === review.ai_suggestion,
      training_eligible: finalCall !== "INCONCLUSIVE",
      notes,
      timestamp: new Date().toLocaleTimeString(),
    };

    await saveUmpireDecision(review.review_id, record);
    onDecisionLogged(record);
    setStatusMsg(
      `Saved final decision (${finalCall}) and clip log for training/RL.`
    );
  }

  return (
    <div className="desk-stage review-stage">
      <div className="container" style={{ marginBottom: 0, paddingBottom: 0 }}>
        <button
          type="button"
          className="btn"
          onClick={() => onBackToCameras?.()}
        >
          ← Back to Turf Cameras
        </button>
        <button className="btn exit-session" type="button" onClick={onExit}>END SESSION</button>
      </div>

      <main className="container studio-layout">
        <section className="card review-video-card" data-reveal="rise">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              marginBottom: 12,
            }}
          >
            <strong>
              {review.camera_id === "upload"
                ? `Uploaded video · ${review.duration_sec}s`
                : `${review.camera_label || review.camera_id} · ${review.duration_sec}s Clip`}
            </strong>
            <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
              Review ID: {review.review_id}
            </span>
          </div>
          {(review.delivery_number || review.delivery_label) && (
            <p className="delivery-review-label">
              Delivery #{review.delivery_number || 1}{review.delivery_label ? ` · ${review.delivery_label}` : ""}
            </p>
          )}
          {(review.camera_id === "youtube" || review.camera_id === "upload") && (
            <p className="delivery-review-label" style={{ marginTop: -4 }}>
              Source range: {displayTimestamp(review.source_start_sec)} – {displayTimestamp(review.source_end_sec)}
            </p>
          )}

          <div
            className={`review-video-pair ${predictedVideoSrc ? "has-prediction" : ""}`}
          >
            <div ref={rawPaneRef} className="review-video-pane">
              <div className="review-video-pane-heading">
                <div className="micro">RAW EXTRACTED CLIP</div>
                <button type="button" className="btn" onClick={() => handleFullscreen(rawPaneRef)} disabled={!videoSrc}>
                  {fullscreenPane === "raw" ? "EXIT FULLSCREEN" : "FULLSCREEN RAW"}
                </button>
              </div>
              {videoSrc ? (
              <video
                ref={videoElRef}
                src={videoSrc}
                playsInline
                controls
                controlsList="nodownload nofullscreen"
                onPlay={() => {
                  setIsPlaying(true);
                  if (predictedVideoRef.current?.paused) predictedVideoRef.current.play().catch(() => {});
                }}
                onPause={() => {
                  setIsPlaying(false);
                  if (predictedVideoRef.current && !predictedVideoRef.current.paused) predictedVideoRef.current.pause();
                }}
                onLoadedMetadata={(event) => {
                  const mediaDuration = event.currentTarget.duration;
                  const requestedStart = review.clip_start_sec || 0;
                  // Wall-clock recording time can drift from the encoded media timeline.
                  // Keep the requested review window inside the playable file.
                  const start = Number.isFinite(mediaDuration)
                    ? Math.max(0, Math.min(requestedStart, mediaDuration - review.duration_sec))
                    : requestedStart;
                  const end = Number.isFinite(mediaDuration)
                    ? Math.min(mediaDuration, start + review.duration_sec)
                    : start + review.duration_sec;
                  setClipWindow({ start, end });
                  event.currentTarget.currentTime = start;
                  if (predictedVideoRef.current) predictedVideoRef.current.currentTime = start;
                  setPlayhead(start);
                }}
                onTimeUpdate={(event) => {
                  const { start: startAt, end: endAt } = clipWindow;
                  if (event.currentTarget.currentTime < startAt) {
                    event.currentTarget.currentTime = startAt;
                  }
                  if (predictedVideoRef.current && Math.abs(predictedVideoRef.current.currentTime - event.currentTarget.currentTime) > 0.15) {
                    predictedVideoRef.current.currentTime = event.currentTarget.currentTime;
                  }
                  setPlayhead(Math.min(endAt, event.currentTarget.currentTime));
                  if (event.currentTarget.currentTime >= endAt) {
                    event.currentTarget.pause();
                    predictedVideoRef.current?.pause();
                  }
                }}
                style={{
                  width: "100%",
                  maxHeight: 420,
                  background: "#0e1310",
                  display: "block",
                }}
              />
            ) : (
              <div
                style={{
                  padding: 32,
                  textAlign: "center",
                  fontSize: 13,
                  color: "#cfd8d3",
                }}
              >
                No raw clip is available for this review.
              </div>
            )}
            </div>
            {predictedVideoSrc && (
              <div ref={predictedPaneRef} className="review-video-pane">
                <div className="review-video-pane-heading">
                  <div className="micro">MODEL DETECTIONS / TRACK TRAIL</div>
                  <button type="button" className="btn" onClick={() => handleFullscreen(predictedPaneRef)}>
                    {fullscreenPane === "predicted" ? "EXIT FULLSCREEN" : "FULLSCREEN MODEL"}
                  </button>
                </div>
                <video
                  ref={predictedVideoRef}
                  src={predictedVideoSrc}
                  playsInline
                  muted
                  controls
                  controlsList="nodownload nofullscreen"
                  onPlay={() => {
                    if (videoElRef.current?.paused) videoElRef.current.play().catch(() => {});
                  }}
                  onPause={() => {
                    if (videoElRef.current && !videoElRef.current.paused) videoElRef.current.pause();
                  }}
                  onTimeUpdate={(event) => {
                    const raw = videoElRef.current;
                    if (raw && Math.abs(raw.currentTime - event.currentTarget.currentTime) > 0.15) {
                      raw.currentTime = event.currentTarget.currentTime;
                    }
                  }}
                  onLoadedMetadata={(event) => {
                    if (videoElRef.current) event.currentTarget.currentTime = videoElRef.current.currentTime;
                    event.currentTarget.playbackRate = speed;
                  }}
                  style={{ width: "100%", maxHeight: 420, aspectRatio: "16 / 9", background: "#0e1310", display: "block" }}
                />
              </div>
            )}
          </div>

          {videoSrc && (
            <div className="clip-timeline">
              <input
                aria-label="Seek within selected delivery clip"
                type="range"
                min={clipWindow.start}
                max={clipWindow.end}
                step="0.1"
                value={Math.min(clipWindow.end, Math.max(clipWindow.start, playhead))}
                onChange={(event) => {
                  const time = Number(event.target.value);
                  setPlayhead(time);
                  if (videoElRef.current) videoElRef.current.currentTime = time;
                  if (predictedVideoRef.current) predictedVideoRef.current.currentTime = time;
                }}
              />
              <span>{Math.max(0, Math.floor(playhead - clipWindow.start))}s / {Math.floor(clipWindow.end - clipWindow.start)}s</span>
            </div>
          )}

          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              flexWrap: "wrap",
              gap: 8,
              marginTop: 12,
            }}
          >
            <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
              <button
                type="button"
                className="btn"
                onClick={handleTogglePlay}
                disabled={!videoSrc}
              >
                {isPlaying ? "Pause" : "Play"}
              </button>
              <button
                type="button"
                className="btn"
                onClick={handleReplay}
                disabled={!videoSrc}
              >
                Replay
              </button>
            </div>

            <div style={{ display: "flex", gap: 6 }}>
              {[0.25, 0.5, 1.0].map((rate) => (
                <button
                  key={rate}
                  type="button"
                  className={`btn ${speed === rate ? "btn-primary" : ""}`}
                  onClick={() => setSpeed(rate)}
                  disabled={!videoSrc}
                >
                  {rate}x
                </button>
              ))}
            </div>
          </div>
        </section>

        <aside style={{ display: "flex", flexDirection: "column", gap: 16 }}>
          <div className="card ai-card" data-reveal="rise">
            <div className="ai-heading"
              style={{
                display: "flex",
                justifyContent: "space-between",
                fontSize: 13,
                fontWeight: 600,
              }}
            >
              <span className="ai-eyebrow">AI SUGGESTION <i> / MODEL READ</i></span>
              <span className="ai-confidence">
                {review.metrics?.detector_status === "NO_BALL_OBJECT_FOUND"
                  ? "MODEL RAN / NO BALL OBJECT"
                  : review.metrics?.detector_status === "LOW_CONF_ONLY"
                  ? "WEAK BALL CANDIDATES"
                  : review.confidence == null
                  ? "MODEL OUTPUT / UNAVAILABLE"
                  : `${String(review.confidence).replace(/%$/, "")}% DETECTION CONFIDENCE`}
              </span>
            </div>

            <div className="alert-wide ai-callout">
              <span className="micro">SUGGESTED CALL</span>
              <strong className={`call-tone ${review.ai_suggestion.toLowerCase()}`}>{review.ai_suggestion.replaceAll("_", " ")}</strong>
              <p>
                {review.summary_reason}
              </p>
            </div>

            <div className="metric-row">
              <span>Ball detections</span>
              <strong>{review.ball_detections}</strong>
            </div>
            <div className="metric-row">
              <span>Low confidence candidates</span>
              <strong>{review.metrics?.low_conf_candidates ?? 0}</strong>
            </div>
            <div className="metric-row">
              <span>Kalman bridge samples</span>
              <strong>{review.metrics?.kalman_bridged_frames ?? 0}</strong>
            </div>
            <div className="metric-row">
              <span>Wide line offset</span>
              <strong>{review.wide_offset}</strong>
            </div>
            {review.review_type === "NO_BALL" && (
              <div className="metric-row">
                <span>Middle-line bounce check</span>
                <strong>{review.metrics?.no_ball_rule_status || "Needs camera calibration"}</strong>
              </div>
            )}
            <div className="metric-row" style={{ borderBottom: "none" }}>
              <span>Batter shift</span>
              <strong>{review.batter_shift}</strong>
            </div>
          </div>

          <form className="card decision-card" onSubmit={handleConfirmDecision} data-reveal="rise">
            <h2 style={{ fontSize: 16, marginBottom: 4 }}>
              Final Umpire Decision
            </h2>
            <p
              style={{
                fontSize: 12,
                color: "var(--text-muted)",
                marginBottom: 12,
              }}
            >
              Confirm, override, or mark inconclusive to save decision & clip
              for training.
            </p>

            <button
              type="button"
              className={`choice-box ${
                decisionMode === "USE_AI" ? "active" : ""
              }`}
              style={{ marginBottom: 8 }}
              onClick={() => setDecisionMode("USE_AI")}
            >
              <strong>Use AI Suggestion</strong>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                Call: {review.ai_suggestion}
              </div>
            </button>

            <button
              type="button"
              className={`choice-box ${
                decisionMode === "OVERRIDE_AI" ? "active" : ""
              }`}
              style={{ marginBottom: 8 }}
              onClick={() => setDecisionMode("OVERRIDE_AI")}
            >
              <strong>Override AI Suggestion</strong>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                Choose human call manually
              </div>
            </button>

            {decisionMode === "OVERRIDE_AI" && (
              <div style={{ marginBottom: 10 }}>
                <select
                  className="select"
                  value={overrideCall}
                  onChange={(e) => setOverrideCall(e.target.value)}
                >
                  <option value="FAIR_DELIVERY">Fair Delivery</option>
                  <option value="WIDE_BALL">Wide Ball</option>
                  <option value="NO_BALL">No Ball</option>
                </select>
              </div>
            )}

            <button
              type="button"
              className={`choice-box ${
                decisionMode === "INCONCLUSIVE" ? "active" : ""
              }`}
              style={{ marginBottom: 10 }}
              onClick={() => setDecisionMode("INCONCLUSIVE")}
            >
              <strong>Mark Inconclusive</strong>
              <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                Insufficient evidence (excluded from training set)
              </div>
            </button>

            <input
              className="input"
              style={{ marginBottom: 10 }}
              placeholder="Optional umpire / training note..."
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
            />

            <div className="micro final-call-preview">FINAL CALL / <strong className={`call-tone ${finalCall.toLowerCase()}`}>{finalCall}</strong></div>

            <button
              type="submit"
              className="btn btn-primary"
              style={{ width: "100%", padding: 11 }}
            >
              Confirm & Log Decision
            </button>

            {statusMsg && (
              <p
                style={{
                  marginTop: 10,
                  fontSize: 12,
                  color: "var(--accent-green)",
                  fontWeight: 600,
                }}
              >
                {statusMsg}
              </p>
            )}
          </form>
        </aside>
      </main>
    </div>
  );
}
