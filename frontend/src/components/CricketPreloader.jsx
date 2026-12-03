import { useEffect, useRef, useState } from "react";
import { API_BASE } from "../services/api";
import { loaderConfig } from "../config/loader.config";

const { timing, clip, mode } = loaderConfig;

function delay(milliseconds) {
  return new Promise((resolve) => window.setTimeout(resolve, milliseconds));
}

function resolveWithin(promise, milliseconds) {
  return Promise.race([Promise.resolve(promise).catch(() => null), delay(milliseconds).then(() => null)]);
}

export default function CricketPreloader({ onFinish, onStartMotion, onReveal }) {
  const rootRef = useRef(null);
  const videoRef = useRef(null);
  const stageRef = useRef(null);
  const ballRef = useRef(null);
  const streakRef = useRef(null);
  const sixRef = useRef(null);
  const modeRef = useRef(null);
  const skipRef = useRef(null);
  const [clipSource, setClipSource] = useState("");
  const [posterFallback, setPosterFallback] = useState(false);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return undefined;

    if (modeRef.current === null) {
      const params = new URLSearchParams(window.location.search);
      let seen = false;
      try { seen = window.sessionStorage.getItem("stu-preloader-seen") === "1"; } catch { /* Session storage is optional. */ }
      modeRef.current = seen && params.get("preload") !== "1";
      if (!modeRef.current) {
        try { window.sessionStorage.setItem("stu-preloader-seen", "1"); } catch { /* Keep the loader usable without storage. */ }
      }
    }

    const short = modeRef.current;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const startedAt = performance.now();
    root.dataset.startedAt = String(startedAt);
    root.dataset.phase = short ? "short" : "fonts";
    root.dataset.mode = mode;

    let disposed = false;
    let gsap;
    let context;
    let counterTween;
    let safetyTimer;
    let hitTimer;
    let sixTimer;
    let frameHandle = 0;
    let flashTimer;
    let exitStarted = false;
    let revealFired = false;
    let finished = false;
    let realReady = false;
    let clipEnded = false;
    let clipFinishedResolver;
    let currentProgress = 0;
    let backendOffline = false;
    let videoListeners = [];
    let activeVideo = null;

    const clipFinishedPromise = new Promise((resolve) => { clipFinishedResolver = resolve; });
    const finishClip = () => {
      if (clipEnded) return;
      clipEnded = true;
      clipFinishedResolver?.();
    };

    onStartMotion?.();

    const setStatus = (message, phase) => {
      if (disposed) return;
      const label = root.querySelector(".loader-status");
      if (label) label.textContent = message;
      if (phase) root.dataset.phase = phase;
    };

    const paintProgress = (value) => {
      if (disposed) return;
      const next = Math.max(currentProgress, Math.min(100, Math.round(value)));
      currentProgress = next;
      const counter = root.querySelector(".loader-counter");
      if (counter) counter.textContent = String(next).padStart(2, "0");
      root.querySelectorAll(".loader-stump-fill").forEach((stump) => {
        stump.style.transform = `scaleY(${next / 100})`;
      });
    };

    const animateProgress = (target, duration = null) => {
      const next = Math.max(currentProgress, Math.min(100, target));
      if (!gsap || reduced || short || next === currentProgress) {
        paintProgress(next);
        return Promise.resolve();
      }
      counterTween?.kill();
      const value = { progress: currentProgress };
      return new Promise((resolve) => {
        context.add(() => {
          counterTween = gsap.to(value, {
            progress: next,
            duration: duration ?? Math.max(.24, Math.min(.56, (next - currentProgress) / 85)),
            ease: "power3.out",
            onUpdate: () => paintProgress(value.progress),
            onComplete: resolve,
          });
        });
      });
    };

    const reveal = () => {
      if (revealFired) return;
      revealFired = true;
      onReveal?.();
    };

    const finish = () => {
      if (finished || disposed) return;
      finished = true;
      reveal();
      window.clearTimeout(safetyTimer);
      root.dataset.finishedAt = String(performance.now());
      root.style.pointerEvents = "none";
      onFinish?.();
    };

    const beginExit = (quick = false) => {
      if (exitStarted || disposed) return;
      exitStarted = true;
      window.clearTimeout(safetyTimer);
      window.clearTimeout(hitTimer);
      window.clearTimeout(sixTimer);
      if (frameHandle && videoRef.current?.cancelVideoFrameCallback) videoRef.current.cancelVideoFrameCallback(frameHandle);
      root.dataset.phase = quick ? "skip" : "exit";
      if (!gsap || reduced || short || quick) {
        reveal();
        root.classList.add("is-simple-exit");
        window.setTimeout(finish, quick ? 180 : reduced ? 420 : 240);
        return;
      }

      const panels = root.querySelectorAll(".loader-panel");
      const content = root.querySelector(".loader-layout");
      context.add(() => {
        const timeline = gsap.timeline({ defaults: { ease: "expo.inOut" }, onComplete: finish });
        timeline.to(content, { yPercent: -14, autoAlpha: 0, duration: timing.exitSeconds * .72 }, 0)
          .fromTo(panels, { yPercent: 0 }, {
            yPercent: -105,
            duration: timing.exitSeconds,
            stagger: timing.exitStaggerSeconds,
            onUpdate() {
              if (!revealFired && this.progress() >= .6) reveal();
            },
          }, 0);
      });
    };

    const triggerContact = () => {
      if (disposed || exitStarted || !videoRef.current || !Number.isFinite(clip.hitTimeSeconds)) return;
      const stage = stageRef.current;
      const media = videoRef.current || stage?.querySelector(".loader-video");
      if (!stage || !media) return;
      const stageBox = stage.getBoundingClientRect();
      const videoBox = media.getBoundingClientRect();
      const xPercent = Number.isFinite(clip.contactPoint?.xPercent) ? clip.contactPoint.xPercent / 100 : .56;
      const yPercent = Number.isFinite(clip.contactPoint?.yPercent) ? clip.contactPoint.yPercent / 100 : .42;
      const videoWidth = media.videoWidth || media.naturalWidth || videoBox.width;
      const videoHeight = media.videoHeight || media.naturalHeight || videoBox.height;
      const scale = Math.min(videoBox.width / videoWidth, videoBox.height / videoHeight);
      const contentWidth = videoWidth * scale;
      const contentHeight = videoHeight * scale;
      const startX = videoBox.left - stageBox.left + (videoBox.width - contentWidth) / 2 + contentWidth * xPercent;
      const startY = videoBox.top - stageBox.top + (videoBox.height - contentHeight) / 2 + contentHeight * yPercent;
      const ball = ballRef.current;
      const streak = streakRef.current;
      const tag = sixRef.current;
      if (!ball || !gsap || !context) return;

      stage.classList.add("is-hit");
      flashTimer = window.setTimeout(() => stage.classList.remove("is-hit"), timing.impactFlashMs);
      if (streak) {
        streak.style.transform = `translate3d(${startX}px,${startY}px,0) rotate(-34deg)`;
        context.add(() => gsap.fromTo(streak, { autoAlpha: 1 }, { autoAlpha: 0, duration: .4, ease: "power1.out" }));
      }
      ball.style.transform = `translate3d(${startX}px,${startY}px,0)`;
      context.add(() => {
        const motion = { progress: 0 };
        gsap.to(motion, {
          progress: 1,
          duration: timing.ballFlightSeconds,
          ease: "power2.out",
          onUpdate() {
            const t = motion.progress;
            const inverse = 1 - t;
            const endX = stageBox.width + 28;
            const endY = -32;
            const controlX = startX + stageBox.width * .16;
            const controlY = startY - stageBox.height * .55;
            const x = inverse * inverse * startX + 2 * inverse * t * controlX + t * t * endX;
            const y = inverse * inverse * startY + 2 * inverse * t * controlY + t * t * endY;
            ball.style.transform = `translate3d(${x}px,${y}px,0)`;
          },
        });
      });

      if (tag) {
        tag.style.left = `${Math.min(84, Math.max(14, (startX / stageBox.width) * 100 + 12))}%`;
        tag.style.top = `${Math.max(6, (startY / stageBox.height) * 100 - 28)}%`;
        window.clearTimeout(sixTimer);
        sixTimer = window.setTimeout(() => {
          if (disposed || exitStarted) return;
          context.add(() => gsap.fromTo(tag,
            { autoAlpha: 0, scale: .8, clipPath: "inset(0 100% 0 0)" },
            { autoAlpha: 1, scale: 1, clipPath: "inset(0 0% 0 0)", duration: .3, ease: "power2.out" }));
        }, timing.sixDelaySeconds * 1000);
      }
    };

    const monitorVideoContact = (video) => {
      const hitTime = clip.hitTimeSeconds;
      if (!Number.isFinite(hitTime)) return;
      let contactStarted = false;
      const checkFrame = (_now, frame) => {
        frameHandle = 0;
        if (disposed || exitStarted || contactStarted) return;
        const mediaTime = frame?.mediaTime ?? video.currentTime;
        if (mediaTime >= hitTime) {
          contactStarted = true;
          triggerContact();
          return;
        }
        if (video.requestVideoFrameCallback) frameHandle = video.requestVideoFrameCallback(checkFrame);
        else frameHandle = window.requestAnimationFrame(() => checkFrame(performance.now()));
      };
      if (video.requestVideoFrameCallback) frameHandle = video.requestVideoFrameCallback(checkFrame);
      else frameHandle = window.requestAnimationFrame(() => checkFrame(performance.now()));
    };

    const runTimerClip = async () => {
      const hitTime = Number.isFinite(clip.hitTimeSeconds) ? clip.hitTimeSeconds : timing.clipMotionSeconds * .42;
      hitTimer = window.setTimeout(triggerContact, Math.max(0, hitTime * 1000));
      await delay(timing.clipMotionSeconds * 1000);
      finishClip();
    };

    const playAvailableClip = async () => {
      if (!clip.available || (!clip.mp4 && !clip.webm)) return false;
      for (const candidate of [clip.mp4, clip.webm]) {
        if (!candidate) continue;
        try {
          const response = await fetch(candidate, { method: "HEAD", cache: "no-store" });
          const type = response.headers.get("content-type") || "";
          if (response.ok && !type.includes("text/html")) {
            setClipSource(candidate);
            await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
            const video = videoRef.current;
            if (!video) continue;
            activeVideo = video;
            video.muted = true;
            video.playsInline = true;
            video.preload = "auto";
            const onEnded = () => finishClip();
            let playbackFailed = false;
            const onError = () => {
              playbackFailed = true;
              setPosterFallback(true);
              finishClip();
            };
            video.addEventListener("ended", onEnded, { once: true });
            video.addEventListener("error", onError, { once: true });
            videoListeners.push([video, "ended", onEnded], [video, "error", onError]);
            try {
              await video.play();
              monitorVideoContact(video);
              await clipFinishedPromise;
              if (playbackFailed) await runTimerClip();
            } catch {
              setPosterFallback(true);
              await runTimerClip();
            }
            return true;
          }
        } catch { /* The stump fallback remains available if the optional asset is missing. */ }
      }
      return false;
    };

    const revealHeroImage = async () => {
      const hero = document.querySelector(".hero-image");
      const imageUrl = hero ? getComputedStyle(hero).backgroundImage.match(/url\(["']?(.*?)["']?\)/)?.[1] : null;
      if (!imageUrl) return;
      const image = new Image();
      image.src = imageUrl;
      await image.decode();
    };

    const loadRealProgress = async () => {
      setStatus("LOADING FONTS", "fonts");
      await resolveWithin(document.fonts?.ready || Promise.resolve(), 1000);
      await animateProgress(27);

      setStatus("LOADING IMAGES", "images");
      try { await resolveWithin(revealHeroImage(), 1200); } catch { /* The CSS background remains a valid fallback. */ }
      await animateProgress(58);

      setStatus("CHECKING BACKEND", "backend");
      const controller = new AbortController();
      const timeout = window.setTimeout(() => controller.abort(), timing.backendTimeoutMs);
      try {
        const response = await fetch(`${API_BASE}/health`, { signal: controller.signal });
        backendOffline = !response.ok;
      } catch { backendOffline = true; }
      finally { window.clearTimeout(timeout); }
      setStatus(backendOffline ? "OFFLINE" : "READY", "ready");
      await animateProgress(99);
      realReady = true;
    };

    const initialize = async () => {
      try {
        const imported = await import("gsap");
        if (disposed) return;
        gsap = imported.gsap || imported.default;
        context = gsap.context(() => {}, root);
      } catch { /* CSS fade fallback keeps the loader usable without GSAP. */ }

      if (short) {
        setPosterFallback(true);
        setStatus("READY", "short");
        await animateProgress(100, .65);
        await delay(Math.max(0, timing.shortMs - (performance.now() - startedAt)));
        beginExit(true);
        return;
      }

      if (reduced && clip.available) {
        setPosterFallback(true);
        try {
          const response = await fetch(clip.poster, { method: "HEAD", cache: "no-store" });
          if (response.ok && !(response.headers.get("content-type") || "").includes("text/html")) setClipSource(clip.poster);
        } catch { /* Stump fallback is used if the poster is not built yet. */ }
      } else if (reduced) setPosterFallback(true);

      safetyTimer = window.setTimeout(() => {
        if (!realReady && currentProgress < 99) setStatus(backendOffline ? "OFFLINE" : root.querySelector(".loader-status")?.textContent || "LOADING", "cap");
        beginExit(false);
      }, Math.max(0, timing.maximumMs - (timing.exitSeconds + timing.exitStaggerSeconds * 2) * 1000));

      const clipTask = reduced ? Promise.resolve(false) : playAvailableClip();
      await loadRealProgress();
      const hasVideo = await clipTask;

      const elapsed = performance.now() - startedAt;
      const minimumWait = Math.max(0, timing.minimumMs - elapsed);
      if (hasVideo) {
        await Promise.race([clipFinishedPromise, delay(Math.max(minimumWait, timing.maximumMs - 1100))]);
      } else {
        await delay(minimumWait);
      }
      if (exitStarted || disposed) return;
      if (realReady && (clipEnded || !hasVideo || reduced)) await animateProgress(100, reduced ? .7 : null);
      beginExit(false);
    };

    initialize().catch(() => {
      backendOffline = true;
      setStatus("OFFLINE", "error");
      animateProgress(99).finally(() => beginExit(true));
    });
    skipRef.current = () => beginExit(true);
    const onKeyDown = (event) => { if (event.key === "Escape") beginExit(true); };
    window.addEventListener("keydown", onKeyDown);

    return () => {
      disposed = true;
      window.clearTimeout(safetyTimer);
      window.clearTimeout(hitTimer);
      window.clearTimeout(sixTimer);
      window.clearTimeout(flashTimer);
      if (frameHandle) {
        if (activeVideo?.cancelVideoFrameCallback) activeVideo.cancelVideoFrameCallback(frameHandle);
        else window.cancelAnimationFrame(frameHandle);
      }
      videoListeners.forEach(([video, event, handler]) => video.removeEventListener(event, handler));
      activeVideo?.pause();
      counterTween?.kill();
      context?.revert();
      window.removeEventListener("keydown", onKeyDown);
      skipRef.current = null;
    };
  }, [onFinish, onStartMotion, onReveal]);

  return <div className="shot-loader" ref={rootRef} data-mode={mode} role="status" aria-live="polite" aria-label="Loading Smart Turf Umpire">
    <div className="loader-panel" /><div className="loader-panel" /><div className="loader-panel" />
    <div className="loader-layout">
      <p className="loader-brand">SMART TURF UMPIRE / REVIEW DESK</p>
      <p className="loader-status">LOADING FONTS</p>
      <div className={`loader-stage${clipSource ? " has-clip" : " is-stumps"}`} ref={stageRef}>
        {clipSource && !posterFallback && <video className="loader-video" ref={videoRef} muted playsInline preload="auto" poster={clip.poster} src={clipSource} />}
        {clipSource && posterFallback && <img className="loader-video loader-poster" src={clip.poster} alt="Hand-drawn cricket batsman follow-through" />}
        {!clipSource && <div className="loader-wicket" aria-hidden="true">
          <i className="loader-stump"><b className="loader-stump-fill" /></i>
          <i className="loader-stump"><b className="loader-stump-fill" /></i>
          <i className="loader-stump"><b className="loader-stump-fill" /></i>
        </div>}
        <div className="loader-ball-streak" ref={streakRef} aria-hidden="true"><i /><i /><i /><i /></div>
        <span className="loader-ball" ref={ballRef} aria-hidden="true" />
        <span className="loader-shot-tag" ref={sixRef} aria-hidden="true">[ SIX ]</span>
      </div>
      <div className="loader-count"><strong className="loader-counter">00</strong><span>%</span></div>
      <button type="button" className="loader-skip" onClick={() => skipRef.current?.()}>SKIP <span>ESC</span></button>
    </div>
  </div>;
}
