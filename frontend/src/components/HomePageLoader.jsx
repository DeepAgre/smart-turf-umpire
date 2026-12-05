import { useEffect, useRef, useState } from "react";

const VIDEO_SOURCE = "/loader/smart-turf-home-loader.mp4";
const LOGO_SOURCE = "/loader/vasinfotec_watermark_true_transparent.png";
const LIFT_AT_SECONDS = 0.43;
const LIFT_MS = 460;

export default function HomePageLoader({ onFinish, onStartMotion, onReveal }) {
  const videoRef = useRef(null);
  const finishRef = useRef(() => {});
  const [isLifting, setIsLifting] = useState(false);
  const [isSkipping, setIsSkipping] = useState(false);
  const [progress, setProgress] = useState(1);

  useEffect(() => {
    const video = videoRef.current;
    let disposed = false;
    let completed = false;
    let liftTimer = 0;
    let safetyTimer = 0;
    let frameId = 0;
    let frameScheduler = "";
    const reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const finish = (quick = false) => {
      if (disposed || completed) return;
      completed = true;
      window.clearTimeout(safetyTimer);
      video?.pause();
      setProgress(100);
      onReveal?.();
      setIsSkipping(quick);
      setIsLifting(true);
      liftTimer = window.setTimeout(() => {
        if (!disposed) onFinish?.();
      }, quick || reducedMotion ? 140 : LIFT_MS);
    };
    finishRef.current = finish;

    const checkPlaybackTime = () => {
      if (disposed || completed) return;
      const currentTime = video?.currentTime || 0;
      setProgress(Math.max(1, Math.min(100, Math.round(currentTime / LIFT_AT_SECONDS * 100))));
      if (currentTime >= LIFT_AT_SECONDS) {
        finish(false);
        return;
      }
      if (video?.requestVideoFrameCallback) {
        frameScheduler = "video";
        frameId = video.requestVideoFrameCallback(checkPlaybackTime);
      } else {
        frameScheduler = "animation";
        frameId = window.requestAnimationFrame(checkPlaybackTime);
      }
    };

    const handleKeyDown = (event) => {
      if (event.key === "Escape") {
        event.preventDefault();
        finish(true);
      }
    };

    onStartMotion?.();
    window.addEventListener("keydown", handleKeyDown);

    if (!video) {
      finish(true);
    } else {
      safetyTimer = window.setTimeout(() => finish(true), 850);
      video.muted = true;
      video.playsInline = true;
      video.play().then(checkPlaybackTime).catch(() => finish(true));
    }

    return () => {
      disposed = true;
      window.clearTimeout(safetyTimer);
      window.clearTimeout(liftTimer);
      window.removeEventListener("keydown", handleKeyDown);
      if (frameId) {
        if (frameScheduler === "video") video?.cancelVideoFrameCallback?.(frameId);
        else window.cancelAnimationFrame(frameId);
      }
      video?.pause();
      finishRef.current = () => {};
    };
  }, [onFinish, onReveal, onStartMotion]);

  const className = `home-video-loader${isLifting ? " is-lifting" : ""}${isSkipping ? " is-skipping" : ""}`;

  return <div className={className} aria-label="Loading Smart Turf Umpire home page">
    <div className="home-video-loader-content">
      <video
        ref={videoRef}
        className="home-video-loader-media"
        src={VIDEO_SOURCE}
        muted
        playsInline
        preload="auto"
        aria-hidden="true"
        onEnded={() => finishRef.current(true)}
        onError={() => finishRef.current(true)}
      />
      <div className="home-video-loader-brand">
        <img src={LOGO_SOURCE} alt="Vasinfotec watermark" />
      </div>
      <p className="home-video-loader-status" aria-live="polite">{progress >= 100 ? "READY" : "LOADING"}</p>
      <div className="home-video-loader-count">
        <strong>{progress}</strong><span>%</span>
      </div>
      <div className="home-video-loader-track" role="progressbar" aria-label="Home page loading progress" aria-valuemin="0" aria-valuemax="100" aria-valuenow={progress}>
        <span style={{ width: `${progress}%` }} />
      </div>
      <button type="button" className="home-video-loader-skip" onClick={() => finishRef.current(true)}>
        SKIP <span>ESC</span>
      </button>
    </div>
  </div>;
}
