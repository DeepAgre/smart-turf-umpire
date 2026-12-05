import { useEffect, useMemo, useRef, useState } from "react";
import { API_BASE, saveUmpireDecision } from "../services/api";

const DEMO_AI_SUGGESTIONS = {
  WIDE_BALL: "WIDE_BALL",
  NO_BALL: "NO_BALL",
};

function callLabel(call) {
  return call.replace(/_/g, " ");
}

function displayTimestamp(seconds) {
  const wholeSeconds = Math.max(0, Math.floor(seconds || 0));
  const hours = String(Math.floor(wholeSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((wholeSeconds % 3600) / 60)).padStart(2, "0");
  const remainder = String(wholeSeconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

function mediaUrl(path) {
  if (!path) return "";
  return /^(blob:|data:|https?:)/.test(path) ? path : new URL(path, API_BASE).toString();
}

export default function ReviewStudioPage({
  session,
  reviewFallback,
  onDecisionLogged,
  onExit,
  onBackToCameras,
}) {
  const review = reviewFallback;
  const [playhead, setPlayhead] = useState(0);
  const [duration, setDuration] = useState(Number(reviewFallback.duration_sec) || 0);
  const [speed, setSpeed] = useState(1);
  const [isPlaying, setIsPlaying] = useState(false);
  const [decisionMode, setDecisionMode] = useState("");
  const [manualCall, setManualCall] = useState("");
  const [notes, setNotes] = useState("");
  const [statusMsg, setStatusMsg] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [isFinalized, setIsFinalized] = useState(false);
  const videoRef = useRef(null);
  const paneRef = useRef(null);
  const aiSuggestion = DEMO_AI_SUGGESTIONS[review.review_type] || "WIDE_BALL";
  const finalCall = decisionMode === "USE_SUGGESTION"
    ? aiSuggestion
    : decisionMode === "OVERRIDE_SUGGESTION"
    ? manualCall
    : "";

  const videoSrc = useMemo(() => {
    if (review?.clip_url) return mediaUrl(review.clip_url);
    return review?.clipBlob ? URL.createObjectURL(review.clipBlob) : "";
  }, [review]);

  useEffect(() => {
    if (!videoSrc.startsWith("blob:")) return undefined;
    return () => URL.revokeObjectURL(videoSrc);
  }, [videoSrc]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.playbackRate = speed;
  }, [speed, videoSrc]);

  function togglePlayback() {
    const video = videoRef.current;
    if (!video) return;
    if (video.paused) {
      if (video.currentTime >= duration) video.currentTime = 0;
      video.play().catch(() => setStatusMsg("The extracted clip could not be played."));
    } else {
      video.pause();
    }
  }

  function replay() {
    const video = videoRef.current;
    if (!video) return;
    video.currentTime = 0;
    video.play().catch(() => setStatusMsg("The extracted clip could not be played."));
  }

  async function toggleFullscreen() {
    const pane = paneRef.current;
    if (!pane) return;
    try {
      if (document.fullscreenElement === pane) await document.exitFullscreen();
      else await pane.requestFullscreen();
    } catch (error) {
      setStatusMsg(error.message || "Fullscreen playback is unavailable.");
    }
  }

  async function handleConfirmDecision(event) {
    event.preventDefault();
    if (!decisionMode) {
      setStatusMsg("Choose whether to use or override the demo suggestion.");
      return;
    }
    if (!finalCall) {
      setStatusMsg("Choose the umpire's final call before saving.");
      return;
    }

    const record = {
      review_id: review.review_id,
      session_code: session.session_code,
      camera_label: review.camera_label || review.camera_id,
      review_type: review.review_type,
      duration_sec: review.duration_sec,
      delivery_number: review.delivery_number,
      delivery_label: review.delivery_label,
      ai_suggestion: aiSuggestion,
      decision_mode: decisionMode,
      final_call: finalCall,
      notes,
    };

    setIsSaving(true);
    setStatusMsg("");
    try {
      const saved = await saveUmpireDecision(review.review_id, record);
      onDecisionLogged(saved);
      setIsFinalized(true);
      setStatusMsg(`Review finalized: ${callLabel(finalCall)} added to this session's log.`);
    } catch (error) {
      setStatusMsg(error.message || "Could not save the umpire's call.");
    } finally {
      setIsSaving(false);
    }
  }

  const sourceRange = Number.isFinite(Number(review.source_start_sec))
    && Number.isFinite(Number(review.source_end_sec))
    && Number(review.source_end_sec) > Number(review.source_start_sec);

  return (
    <div className="desk-stage review-stage">
      <div className="container">
        <button type="button" className="btn" onClick={() => onBackToCameras?.()}>
          ← Back to Turf Cameras
        </button>
        <button type="button" className="btn exit-session" onClick={onExit}>
          END SESSION
        </button>
      </div>

      <main className="container studio-layout">
        <section className="card review-video-card" data-reveal="rise">
          <div className="match-replay-header">
            <div>
              <h2>Delivery replay</h2>
              <span>{review.camera_label || review.camera_id} · {Number(review.duration_sec).toFixed(1)}s</span>
            </div>
            <button type="button" className="btn btn-primary" onClick={replay} disabled={!videoSrc}>
              Replay Clip
            </button>
          </div>

          {(review.delivery_number || review.delivery_label) && (
            <p className="delivery-review-label">
              Delivery #{review.delivery_number || 1}{review.delivery_label ? ` · ${review.delivery_label}` : ""}
            </p>
          )}
          {sourceRange && (
            <p className="delivery-review-label" style={{ marginTop: -4 }}>
              Source range: {displayTimestamp(Number(review.source_start_sec))} – {displayTimestamp(Number(review.source_end_sec))}
            </p>
          )}

          <div ref={paneRef} className="review-video-pane">
            <div className="review-video-pane-heading">
              <span className="micro">EXTRACTED CLIP</span>
              <button type="button" className="btn" onClick={toggleFullscreen} disabled={!videoSrc}>
                Fullscreen
              </button>
            </div>
            {videoSrc ? (
              <>
                <div className="review-video-frame">
                  <video
                    ref={videoRef}
                    src={videoSrc}
                    controls
                    preload="auto"
                    playsInline
                    onPlay={() => setIsPlaying(true)}
                    onPause={() => setIsPlaying(false)}
                    onLoadedMetadata={(event) => {
                      const mediaDuration = event.currentTarget.duration;
                      setDuration(Number.isFinite(mediaDuration) ? mediaDuration : Number(review.duration_sec) || 0);
                    }}
                    onTimeUpdate={(event) => setPlayhead(event.currentTarget.currentTime)}
                    onError={() => setStatusMsg("This extracted clip could not be decoded. Please extract the range again.")}
                    style={{ width: "100%", height: "100%", objectFit: "contain", background: "#0e1310", display: "block" }}
                  />
                </div>
                <div className="clip-timeline">
                  <input
                    aria-label="Seek through extracted clip"
                    type="range"
                    min={0}
                    max={Math.max(0.1, duration)}
                    step={0.05}
                    value={Math.min(duration, playhead)}
                    onChange={(event) => {
                      const time = Number(event.target.value);
                      setPlayhead(time);
                      if (videoRef.current) videoRef.current.currentTime = time;
                    }}
                  />
                  <span>{displayTimestamp(playhead)} / {displayTimestamp(duration)}</span>
                </div>
                <div className="review-playback-controls">
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                    <button type="button" className="btn" onClick={togglePlayback}>
                      {isPlaying ? "Pause" : "Play"}
                    </button>
                    <button type="button" className="btn" onClick={replay}>Replay</button>
                  </div>
                  <div style={{ display: "flex", gap: 6 }}>
                    {[0.25, 0.5, 1].map((rate) => (
                      <button
                        key={rate}
                        type="button"
                        className={`btn ${speed === rate ? "btn-primary" : ""}`}
                        onClick={() => setSpeed(rate)}
                      >
                        {rate}x
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              <p className="review-status">No extracted clip is available for this review.</p>
            )}
          </div>
        </section>

        <aside className="card decision-card manual-decision-card" data-reveal="rise">
          <div className="suggestion-card">
            <div className="suggestion-card-heading">
              <span className="micro">DEMO AI SUGGESTION</span>
              <span className="suggestion-badge">HARDCODED</span>
            </div>
            <strong className={`call-tone ${aiSuggestion.toLowerCase()}`}>{callLabel(aiSuggestion)}</strong>
            <p>This placeholder follows the selected review type. No model is running.</p>
          </div>
          <h2>Finalize umpire review</h2>
          <p>Choose whether to accept the suggestion or make your own call.</p>
          <form onSubmit={handleConfirmDecision}>
            <div className="choice-grid decision-choice-grid" role="group" aria-label="Umpire decision">
              <button
                type="button"
                className={`choice-box ${decisionMode === "USE_SUGGESTION" ? "active" : ""}`}
                aria-pressed={decisionMode === "USE_SUGGESTION"}
                onClick={() => { setDecisionMode("USE_SUGGESTION"); setStatusMsg(""); }}
                disabled={isSaving || isFinalized}
              >
                <strong>Use suggestion</strong>
                <div>Accept {callLabel(aiSuggestion)}</div>
              </button>
              <button
                type="button"
                className={`choice-box ${decisionMode === "OVERRIDE_SUGGESTION" ? "active" : ""}`}
                aria-pressed={decisionMode === "OVERRIDE_SUGGESTION"}
                onClick={() => { setDecisionMode("OVERRIDE_SUGGESTION"); setStatusMsg(""); }}
                disabled={isSaving || isFinalized}
              >
                <strong>Override</strong>
                <div>Enter the umpire's call</div>
              </button>
            </div>

            {decisionMode === "OVERRIDE_SUGGESTION" && (
              <>
                <label className="field-label" htmlFor="final-call">Umpire's final call</label>
                <select
                  id="final-call"
                  className="select"
                  value={manualCall}
                  onChange={(event) => setManualCall(event.target.value)}
                  required
                  disabled={isSaving || isFinalized}
                >
                  <option value="" disabled>Choose a call</option>
                  <option value="FAIR_DELIVERY">Fair delivery</option>
                  <option value="WIDE_BALL">Wide ball</option>
                  <option value="NO_BALL">No ball</option>
                </select>
              </>
            )}

            <label className="field-label" htmlFor="decision-notes" style={{ marginTop: 16 }}>
              Notes (optional)
            </label>
            <textarea
              id="decision-notes"
              className="textarea"
              rows={4}
              maxLength={1000}
              placeholder="Add a note about this call"
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              disabled={isSaving || isFinalized}
            />

            {finalCall && (
              <div className="micro final-call-preview">
                FINAL CALL / <strong className={`call-tone ${finalCall.toLowerCase()}`}>{callLabel(finalCall)}</strong>
              </div>
            )}
            <button type="submit" className="btn btn-primary" style={{ width: "100%", padding: 11 }} disabled={!finalCall || isSaving || isFinalized}>
              {isFinalized ? "Review Finalized" : isSaving ? "Finalizing..." : "Finalize Review"}
            </button>
          </form>
          {statusMsg && <p className="review-status" role="status">{statusMsg}</p>}
        </aside>
      </main>
    </div>
  );
}
