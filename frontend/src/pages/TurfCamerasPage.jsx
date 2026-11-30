import { useCameras } from "../hooks/useCamerasRuntime";

function getYouTubeVideoId(value) {
  return value.match(/(?:v=|youtu\.be\/|shorts\/|live\/)([\w-]{11})/)?.[1] || "";
}

function parseTimestamp(value) {
  const parts = value.trim().split(":").map(Number);
  if ((parts.length !== 2 && parts.length !== 3) || parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  if (parts.length === 2) return parts[1] < 60 ? parts[0] * 60 + parts[1] : null;
  return parts[1] < 60 && parts[2] < 60 ? parts[0] * 3600 + parts[1] * 60 + parts[2] : null;
}

export default function TurfCamerasPage({ session, onStartReview, onExit, onOpenReview }) {
  const {
    cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType,
    clipCameraId, setClipCameraId, deliveryNumber, deliveryLabel, setDeliveryLabel,
    sourceMode, setSourceMode, youtubeUrl, setYoutubeUrl, youtubeStartSec, setYoutubeStartSec,
    youtubeEndSec, setYoutubeEndSec, selectedVideoFile, setSelectedVideoFile,
    uploadStartTime, setUploadStartTime, uploadEndTime, setUploadEndTime,
    videoDevices, liveMap, recMap, chunksMap, bannerMsg, running, cardRefs, videoRefs,
    stopRecording, stopCamera, cleanupAll, startCamera, startRecording, toggleCameraFullscreen,
    handleAddCamera, handleRemoveCamera, handleRunAnalysis, displayedCameras, selectedClipCam,
  } = useCameras(session, onStartReview, onOpenReview);
  const youtubeVideoId = getYouTubeVideoId(youtubeUrl);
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
                const bufSec = (chunksMap[cam.camera_id] || []).length;

                return (
                  <div
                    key={cam.camera_id}
                    className="camera-tile"
                    ref={(el) => {
                      cardRefs.current[cam.camera_id] = el;
                    }}
                    style={{
                      border: "1px solid var(--border-light)",
                      borderRadius: 12,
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
                        ref={(el) => {
                          videoRefs.current[cam.camera_id] = el;
                        }}
                        autoPlay
                        playsInline
                        muted
                        style={{
                          width: "100%",
                          height: "100%",
                          objectFit: viewMode === "ALL" ? "cover" : "contain",
                          display: isLive ? "block" : "none",
                        }}
                      />

                      {!isLive && (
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
                            {isRec ? `REC ${bufSec}s` : isLive ? "Live" : "Idle"}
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
                              className="btn"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() => stopCamera(cam.camera_id)}
                            >
                              Stop Live
                            </button>
                          )}

                          {!isRec ? (
                            <button
                              type="button"
                              className="btn"
                              style={{ padding: "5px 10px", fontSize: 12 }}
                              onClick={() => startRecording(cam.camera_id)}
                            >
                              ● Record
                            </button>
                          ) : (
                            <button
                              type="button"
                              className="btn"
                              style={{
                                padding: "5px 10px",
                                fontSize: 12,
                                color: "#9b1c1c",
                                borderColor: "#f5c2c7",
                              }}
                              onClick={() => stopRecording(cam.camera_id)}
                            >
                              ■ Stop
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
                          {cam.stream_code} · {bufSec}s buffered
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
              Choose a video source, then select Wide Ball or No Ball for analysis.
            </p>

            <div style={{ marginBottom: 14 }}>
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
              {reviewType === "NO_BALL" && (
                <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 8 }}>
                  No-ball rule selected: compare the ball’s first bounce with the middle line. Automatic calls need that line, bowler direction, and the bounce point calibrated for this camera; the current model detects the ball only.
                </p>
              )}
            </div>

            <div style={{ marginBottom: 14 }}>
              <div className="control-label">Video source</div>
              <div
                style={{
                  display: "flex",
                  gap: 6,
                  flexWrap: "wrap",
                  margin: "8px 0 12px",
                }}
              >
                {[["CAMERA", "Live Camera"], ["YOUTUBE", "YouTube"], ["UPLOAD", "Computer File"]].map(([mode, label]) => (
                  <button
                    key={mode}
                    type="button"
                    className={`btn ${sourceMode === mode ? "btn-primary" : ""}`}
                    onClick={() => setSourceMode(mode)}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {sourceMode === "YOUTUBE" && (
                <>
                  <label className="field-label" htmlFor="youtube-url">YouTube match video or live link</label>
                  <input id="youtube-url" className="input" type="url" value={youtubeUrl} onChange={(event) => setYoutubeUrl(event.target.value)} placeholder="https://www.youtube.com/watch?v=…" />
                  <div className="grid-2" style={{ gap: 8, marginTop: 8 }}>
                    <div>
                      <label className="field-label" htmlFor="youtube-start">Start timestamp</label>
                      <input id="youtube-start" className="input" type="text" inputMode="numeric" placeholder="HH:MM:SS" value={youtubeStartSec} onChange={(event) => setYoutubeStartSec(event.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="youtube-end">End timestamp</label>
                      <input id="youtube-end" className="input" type="text" inputMode="numeric" placeholder="HH:MM:SS" value={youtubeEndSec} onChange={(event) => setYoutubeEndSec(event.target.value)} />
                    </div>
                  </div>
                  {youtubeVideoId && <iframe title="YouTube cricket match source" src={`https://www.youtube-nocookie.com/embed/${youtubeVideoId}?playsinline=1`} allow="accelerometer; autoplay; encrypted-media; picture-in-picture; web-share" allowFullScreen style={{ width: "100%", aspectRatio: "16 / 9", border: 0, borderRadius: 8, marginTop: 10 }} />}
                  <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>Enter timestamps as HH:MM:SS. The model analyzes that full range.</p>
                </>
              )}

              {sourceMode === "UPLOAD" && (
                <>
                  <label className="field-label" htmlFor="video-file">Select a video from this computer</label>
                  <input id="video-file" className="input" type="file" accept="video/mp4,video/quicktime,video/webm,video/x-matroska,video/x-msvideo,video/*" onChange={(event) => setSelectedVideoFile(event.target.files?.[0] || null)} />
                  <div className="grid-2" style={{ gap: 8, marginTop: 8 }}>
                    <div>
                      <label className="field-label" htmlFor="upload-start">Clip start (minutes:seconds)</label>
                      <input id="upload-start" className="input" type="text" inputMode="numeric" placeholder="0:00" value={uploadStartTime} onChange={(event) => setUploadStartTime(event.target.value)} />
                    </div>
                    <div>
                      <label className="field-label" htmlFor="upload-end">Clip end (minutes:seconds)</label>
                      <input id="upload-end" className="input" type="text" inputMode="numeric" placeholder="1:11" value={uploadEndTime} onChange={(event) => setUploadEndTime(event.target.value)} />
                    </div>
                  </div>
                  <p style={{ fontSize: 11, color: "var(--text-muted)", marginTop: 6 }}>
                    {selectedVideoFile ? `${selectedVideoFile.name} · ${(selectedVideoFile.size / (1024 * 1024)).toFixed(1)} MB` : "The model analyzes only the selected time range. Use m:ss (for example 1:11; seconds must be 00–59). Supported: MP4, MOV, WebM, MKV, AVI. Maximum 500 MB and 10 minutes."}
                  </p>
                </>
              )}

              {sourceMode === "CAMERA" && (
                <>
                  <div className="control-label">Camera clip</div>
                  <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 8 }}>
                    {cameras.map((cam, idx) => (
                      <button key={cam.camera_id} type="button" className={`btn ${clipCameraId === cam.camera_id ? "btn-primary" : ""}`} onClick={() => setClipCameraId(cam.camera_id)}>
                        Cam {idx + 1} Clip ({(chunksMap[cam.camera_id] || []).length}s)
                      </button>
                    ))}
                  </div>
                  <p style={{ fontSize: 11, color: "var(--text-muted)" }}>Record a short clip, then analyze the recording.</p>
                </>
              )}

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
              onClick={handleRunAnalysis}
              disabled={running}
            >
              {running ? "Preparing clip and running model…" : "Run Model & Open Review →"}
            </button>
          </aside>
        </div>
      </main>
    </div>
  );
}
