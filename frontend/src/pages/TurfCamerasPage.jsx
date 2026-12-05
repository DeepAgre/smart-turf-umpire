import { useEffect, useMemo, useRef, useState } from "react";
import { useCameras } from "../hooks/useCamerasRuntime";

export default function TurfCamerasPage({ session, onExit, onOpenReview }) {
  const {
    cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType,
    clipCameraId, setClipCameraId, deliveryNumber, deliveryLabel, setDeliveryLabel,
    clipStartSec, setClipStartSec, clipEndSec, setClipEndSec,
    trimSource,
    videoDevices, liveMap, recMap, bannerMsg, running, cardRefs, videoRefs,
    cleanupAll, startCamera, startRecording, stopCamera, toggleCameraFullscreen,
    handleAddCamera, handleRemoveCamera, handleExtractClip, handleStopRecording, handleStopAndTrim, displayedCameras,
    handleLoadLocalMedia,
  } = useCameras(session, onOpenReview);
  const trimVideoUrl = useMemo(() => trimSource ? URL.createObjectURL(trimSource.blob) : "", [trimSource]);
  const trimVideoRef = useRef(null);
  const [trimPlaying, setTrimPlaying] = useState(false);
  const [trimPlayheadSec, setTrimPlayheadSec] = useState(0);
  useEffect(() => () => { if (trimVideoUrl) URL.revokeObjectURL(trimVideoUrl); }, [trimVideoUrl]);
  return (
    <div className="desk-stage camera-stage">
      <button className="btn exit-session" type="button" onClick={() => { cleanupAll(); onExit(); }}>END SESSION</button>
      <main className="container">
        <div
          className="workspace-heading"
          style={{
            display: "flex",
            justifyContent: "space-between",
            alignItems: "center",
            flexWrap: "wrap",
            gap: 12,
            marginBottom: 16,
          }}
        >
          <div>
            <h1 style={{ fontSize: 26 }}>{session.venue_name}</h1>
            <p style={{ fontSize: 14, color: "var(--text-muted)" }}>
              Live camera setup and delivery review
            </p>
          </div>

          <button
            type="button"
            className="btn"
            onClick={handleAddCamera}
          >
            + Add DroidCam
          </button>
        </div>

        {bannerMsg && (
          <div className="notice" role="alert">
            {bannerMsg}
          </div>
        )}

        <div className="grid-2">
          <section className="card camera-feed-card" data-reveal="rise">
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                flexWrap: "wrap",
                gap: 8,
                marginBottom: 14,
              }}
            >
              <div>
                <h2 style={{ fontSize: 17 }}>Live Camera Feeds</h2>
                <p style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  Watch all cameras together or isolate one camera view.
                </p>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                <button
                  type="button"
                  className={`btn ${viewMode === "ALL" ? "btn-primary" : ""}`}
                  onClick={() => setViewMode("ALL")}
                >
                  All Cameras ({cameras.length})
                </button>
                {cameras.map((cam, idx) => (
                  <button
                    key={cam.camera_id}
                    type="button"
                    className={`btn ${
                      viewMode === cam.camera_id ? "btn-primary" : ""
                    }`}
                    onClick={() => setViewMode(cam.camera_id)}
                  >
                    Cam {idx + 1}
                  </button>
                ))}
              </div>
            </div>

            <div
              className={`camera-feed-grid ${viewMode === "ALL" ? "grid-2" : "selected-camera"}`}
              style={{ gap: 14 }}
            >
              {displayedCameras.map((cam, idx) => {
                const isLive = !!liveMap[cam.camera_id];
                const isRec = !!recMap[cam.camera_id];

                return (
                  <div
                    key={cam.camera_id}
                    className="camera-tile"
                    ref={(el) => {
                      cardRefs.current[cam.camera_id] = el;
                    }}
                    style={{
                      border: "1px solid var(--border-light)",
                      borderRadius: 0,
                      overflow: "hidden",
                      background: "var(--bg-surface)",
                    }}
                  >
                    <div
                      style={{
                        background: "#0b0909",
                        color: "#fff",
                        height: viewMode === "ALL" ? 170 : "auto",
                        aspectRatio: viewMode === "ALL" ? undefined : "16 / 9",
                        maxHeight: viewMode === "ALL" ? undefined : "68vh",
                        position: "relative",
                      }}
                    >
                      <video
                        ref={(el) => { videoRefs.current[cam.camera_id] = el; }}
                        autoPlay
                        playsInline
                        muted
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: viewMode === "ALL" ? "cover" : "contain",
                          display: isLive && trimSource?.cameraId !== cam.camera_id ? "block" : "none",
                        }}
                      />
                      {trimSource?.cameraId === cam.camera_id && (
                        <video
                          key={trimVideoUrl}
                          ref={trimVideoRef}
                          playsInline
                          src={trimVideoUrl}
                          onLoadedMetadata={(event) => {
                            event.currentTarget.currentTime = clipStartSec;
                            setTrimPlayheadSec(clipStartSec);
                          }}
                          onTimeUpdate={(event) => {
                            setTrimPlayheadSec(event.currentTarget.currentTime);
                            if (event.currentTarget.currentTime >= clipEndSec) {
                              event.currentTarget.pause();
                              setTrimPlaying(false);
                            }
                          }}
                          style={{ width: "100%", height: "100%", objectFit: "contain", display: "block" }}
                        />
                      )}
                      {trimSource?.cameraId === cam.camera_id && (
                        <div className="clip-editor-panel">
                          <div className="clip-editor-toolbar">
                            <button type="button" className="clip-editor-play" onClick={() => {
                              const video = trimVideoRef.current;
                              if (!video) return;
                              if (video.paused) {
                                if (video.currentTime < clipStartSec || video.currentTime >= clipEndSec) video.currentTime = clipStartSec;
                                video.play().then(() => setTrimPlaying(true)).catch(() => {});
                              } else { video.pause(); setTrimPlaying(false); }
                            }}>{trimPlaying ? "Ⅱ" : "▶"}</button>
                            <span className="clip-editor-position">{formatFrameTime(trimPlayheadSec)}</span>
                            <span className="clip-editor-in">IN {formatFrameTime(clipStartSec)}</span>
                            <span className="clip-editor-out">OUT {formatFrameTime(clipEndSec)}</span>
                          </div>
                          <ClipTrimLine
                            duration={trimSource.duration}
                            start={clipStartSec}
                            end={clipEndSec}
                            playhead={trimPlayheadSec}
                            onStartChange={(value) => { setClipStartSec(value); if (trimVideoRef.current) trimVideoRef.current.currentTime = value; }}
                            onEndChange={(value) => { setClipEndSec(value); if (trimVideoRef.current && trimVideoRef.current.currentTime > value) trimVideoRef.current.currentTime = value; }}
                            onPlayheadChange={(value) => { setTrimPlayheadSec(value); if (trimVideoRef.current) trimVideoRef.current.currentTime = value; }}
                          />
                        </div>
                      )}

                      {!isLive && trimSource?.cameraId !== cam.camera_id && (
                        <div
                          style={{
                            height: "100%",
                            display: "flex",
                            alignItems: "center",
                            justifyContent: "center",
                            fontSize: 12,
                            opacity: 0.75,
                            padding: 12,
                            textAlign: "center",
                          }}
                        >
                          CAM {String(idx + 1).padStart(2, "0")} IDLE / START LIVE
                        </div>
                      )}

                      <div
                        style={{
                          position: "absolute",
                          top: 8,
                          left: 8,
                          right: 8,
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                        }}
                      >
                        <span className="pill camera-label-pill">
                          {cam.label}
                        </span>

                        <div
                          style={{
                            display: "flex",
                            gap: 6,
                            alignItems: "center",
                          }}
                        >
                          <span
                            className={`pill camera-status-pill ${isRec ? "recording" : isLive ? "live" : "idle"}`}
                          >
                            {isRec ? "Recording" : isLive ? "Live" : "Idle"}
                          </span>

                          <button
                            type="button"
                            className="btn camera-remove"
                            style={{ padding: "3px 8px", fontSize: 10 }}
                            onClick={() => handleRemoveCamera(cam.camera_id)}
                            title="Remove camera"
                          >
                            REMOVE
                          </button>
                        </div>
                      </div>
                    </div>

                    <div style={{ padding: 10 }}>
                      <select
                        className="select"
                        data-lenis-prevent
                        style={{
                          padding: "6px 8px",
                          fontSize: 12,
                          marginBottom: 8,
                        }}
                        value={cam.deviceId}
                        onChange={(e) => {
                          const devId = e.target.value;
                          setCameras((prev) =>
                            prev.map((item) =>
                              item.camera_id === cam.camera_id
                                ? { ...item, deviceId: devId }
                                : item
                            )
                          );
                          if (isLive) startCamera(cam, devId);
                        }}
                      >
                        {videoDevices.length === 0 ? (
                          <option value="">Default DroidCam / Webcam</option>
                        ) : (
                          videoDevices.map((d, dIdx) => (
                            <option key={d.deviceId} value={d.deviceId}>
                              {d.label || `Camera Source ${dIdx + 1}`}
                            </option>
                          ))
                        )}
                      </select>

                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                          gap: 6,
                          flexWrap: "wrap",
                        }}
                      >
                        <div
                          style={{ display: "flex", gap: 6, flexWrap: "wrap" }}
                        >
                          {!isLive ? (
                            <button
                              type="button"
                              className="btn btn-primary"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() => startCamera(cam)}
                            >
                              Start Live
                            </button>
                          ) : (
                            <button
                              type="button"
                              className={`btn ${isRec ? "btn-primary" : ""}`}
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() => isRec ? handleStopAndTrim(cam.camera_id) : stopCamera(cam.camera_id)}
                              disabled={running}
                            >
                              Stop Live
                            </button>
                          )}

                          {!isRec ? (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() => { setTrimPlaying(false); startRecording(cam.camera_id); }}
                              disabled={!isLive}
                            >
                              ● Record
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() => handleStopRecording(cam.camera_id)}
                              disabled={running}
                            >
                              {running ? "Preparing Timeline…" : "■ Stop Recording"}
                            </button>
                          )}

                          <button
                            type="button"
                            className="btn"
                            style={{ padding: "5px 10px", fontSize: 12 }}
                            onClick={() => toggleCameraFullscreen(cam.camera_id)}
                          >
                            Fullscreen
                          </button>
                        </div>

                        <span style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {cam.stream_code} · {isRec ? "Recording live source" : trimSource?.cameraId === cam.camera_id && isLive ? "Recording stopped · live feed active" : isLive ? "Live feed" : "Stream stopped"}
                        </span>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <aside className="card review-setup-card" data-reveal="rise">
            <h2 style={{ fontSize: 17, marginBottom: 4 }}>
              Start Delivery Review
            </h2>
            <p
              style={{
                fontSize: 12,
                color: "var(--text-muted)",
                marginBottom: 14,
              }}
            >
              Select a review type, choose a camera, and extract the exact recorded moment.
            </p>
            <div style={{ marginBottom: 14 }}>
              <label className="btn" style={{ display: "inline-block", marginBottom: 10 }}>
                Load computer video
                <input type="file" accept="video/*" hidden onChange={(e) => { const file = e.target.files?.[0]; handleLoadLocalMedia(file); e.target.value = ""; }} />
              </label>
              <div className="control-label">
                Review type
              </div>
              <div className="grid-2 choice-grid" style={{ gap: 10 }}>
                <button
                  type="button"
                  className={`choice-box ${
                    reviewType === "WIDE_BALL" ? "active" : ""
                  }`}
                  onClick={() => setReviewType("WIDE_BALL")}
                >
                  <strong>Wide Ball</strong>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Off-side wide guideline check
                  </div>
                </button>
                <button
                  type="button"
                  className={`choice-box ${
                    reviewType === "NO_BALL" ? "active" : ""
                  }`}
                  onClick={() => setReviewType("NO_BALL")}
                >
                  <strong>No Ball</strong>
                  <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                    Crease & delivery check
                  </div>
                </button>
              </div>
              <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8 }}>
                Review the extracted clip and record the umpire's call manually.
              </p>
            </div>

            <div style={{ marginBottom: 14 }}>
              <div className="control-label">Camera clip</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                    {cameras.map((cam, idx) => (
                      <button key={cam.camera_id} type="button" className={`btn ${clipCameraId === cam.camera_id ? "btn-primary" : ""}`} onClick={() => setClipCameraId(cam.camera_id)}>
                        Camera {idx + 1}
                  </button>
                ))}
              </div>
              <p style={{ fontSize: 11, color: "var(--text-muted)" }}>Load a local video or record a camera feed, trim the delivery, then extract that exact range.</p>

              <div className="delivery-fields">
                <div className="delivery-serial">Delivery #{deliveryNumber}</div>
              </div>
              <label className="field-label" htmlFor="delivery-label" style={{ marginTop: 10 }}>Your delivery label</label>
              <input
                id="delivery-label"
                className="input"
                value={deliveryLabel}
                onChange={(e) => setDeliveryLabel(e.target.value)}
                placeholder="Add your own label (optional)"
                maxLength={80}
              />

            </div>

            <button
              type="button"
              className="btn btn-primary"
              style={{ width: "100%", padding: 11 }}
              onClick={handleExtractClip}
              disabled={running || !trimSource || trimSource.cameraId !== clipCameraId || clipEndSec - clipStartSec < 1}
            >
              {running ? bannerMsg || "Extracting clip…" : trimSource?.cameraId === clipCameraId ? "Extract Selected Clip →" : "Load video or stop camera to trim"}
            </button>
            {trimSource && clipEndSec - clipStartSec < 1 && (
              <p style={{ fontSize: 11, color: "var(--text-muted)", marginBottom: 0 }}>
                Select at least one second of video to extract a review clip.
              </p>
            )}
          </aside>
        </div>
      </main>
    </div>
  );
}

function ClipTrimLine({ duration, start, end, playhead, onStartChange, onEndChange, onPlayheadChange }) {
  const scale = 1000;
  const safeDuration = Math.max(duration, 0.1);
  const startPoint = Math.round((start / safeDuration) * scale);
  const endPoint = Math.round((end / safeDuration) * scale);
  return (
    <div className="clip-trim-control" aria-label="Choose the clip start and end">
      <div className="clip-trim-track" style={{ "--trim-left": `${(startPoint / scale) * 100}%`, "--trim-right": `${100 - (endPoint / scale) * 100}%` }}>
        <input
          type="range" min="0" max={scale} step="1" value={startPoint}
          aria-label="Clip start point"
          onChange={(event) => onStartChange(Math.max(0, Math.min(Number(event.target.value) / scale * safeDuration, end - 1)))}
        />
        <input
          type="range" min="0" max={scale} step="1" value={endPoint}
          aria-label="Clip end point"
          onChange={(event) => onEndChange(Math.min(safeDuration, Math.max(Number(event.target.value) / scale * safeDuration, start + 1)))}
        />
        <input
          className="clip-playhead-range"
          type="range" min="0" max={scale} step="1"
          value={Math.max(0, Math.min(scale, Math.round((playhead / safeDuration) * scale)))}
          aria-label="Playback position"
          onChange={(event) => onPlayheadChange(Number(event.target.value) / scale * safeDuration)}
        />
      </div>
      <div className="clip-trim-caption"><span>IN FRAME {Math.floor(start * 30)}</span><span>DRAG TO TRIM</span><span>OUT FRAME {Math.floor(end * 30)}</span></div>
    </div>
  );
}

function formatFrameTime(seconds, fps = 30) {
  const frame = Math.floor(Math.max(0, seconds) * fps);
  const totalSeconds = Math.floor(frame / fps);
  const hours = String(Math.floor(totalSeconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((totalSeconds % 3600) / 60)).padStart(2, "0");
  const secs = String(totalSeconds % 60).padStart(2, "0");
  const frames = String(frame % fps).padStart(2, "0");
  return `${hours}:${minutes}:${secs}:${frames}`;
}
