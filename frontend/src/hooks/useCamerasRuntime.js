import { useEffect, useRef, useState } from "react";
import { useCameraSettings } from "./useCameras";

function getVideoDuration(blob, fallbackDuration) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(blob);
    const video = document.createElement("video");
    video.preload = "metadata";
    video.onloadedmetadata = () => {
      const duration = video.duration;
      URL.revokeObjectURL(url);
      video.remove();
      // The recording wall clock can outlast the decodable WebM timeline. Never extend
      // trim handles beyond media the browser can actually seek and play.
      if (Number.isFinite(duration) && duration > 0) resolve(duration);
      else if (Number.isFinite(fallbackDuration) && fallbackDuration > 0) resolve(fallbackDuration);
      else reject(new Error("The camera recording has no playable video."));
    };
    video.onerror = () => {
      URL.revokeObjectURL(url);
      video.remove();
      reject(new Error("The camera recording could not be opened for trimming."));
    };
    video.src = url;
  });
}

export function useCameras(session, onOpenReview) {
  const { cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType, clipCameraId, setClipCameraId, deliveryNumber, setDeliveryNumber, deliveryLabel, setDeliveryLabel } = useCameraSettings(session.session_code);
  const [videoDevices, setVideoDevices] = useState([]);
  const [liveMap, setLiveMap] = useState({});
  const [recMap, setRecMap] = useState({});
  const [bannerMsg, setBannerMsg] = useState("");
  const [running, setRunning] = useState(false);
  const [trimSource, setTrimSource] = useState(null);
  const [localMediaFile, setLocalMediaFile] = useState(null);
  const [clipStartSec, setClipStartSec] = useState(0);
  const [clipEndSec, setClipEndSec] = useState(0);

  const cardRefs = useRef({});
  const videoRefs = useRef({});
  const streamsRef = useRef({});
  const recordersRef = useRef({});
  const chunksRef = useRef({});
  const recordingStartedAtRef = useRef({});
  const recordedDurationRef = useRef({});

  async function refreshDevices() {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const all = await navigator.mediaDevices.enumerateDevices();
      const cams = all.filter((d) => d.kind === "videoinput");
      setVideoDevices(cams);
      if (cams.length > 0) {
        setCameras((prev) =>
          prev.map((c, idx) =>
            c.deviceId
              ? c
              : {
                  ...c,
                  deviceId: cams[Math.min(idx, cams.length - 1)].deviceId,
                }
          )
        );
      }
    } catch {
      // Permission prompt happens when starting a camera
    }
  }

  useEffect(() => {
    const initialScan = window.setTimeout(() => refreshDevices(), 0);
    return () => {
      window.clearTimeout(initialScan);
      cleanupAll();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopRecording(cameraId) {
    const rec = recordersRef.current[cameraId];
    const startedAt = recordingStartedAtRef.current[cameraId];
    if (startedAt) {
      recordedDurationRef.current[cameraId] =
        (performance.now() - startedAt) / 1000;
      delete recordingStartedAtRef.current[cameraId];
    }
    if (rec && rec.state !== "inactive") {
      rec.stop();
    }
    recordersRef.current[cameraId] = null;
    setRecMap((prev) => ({ ...prev, [cameraId]: false }));
  }

  function stopCamera(cameraId) {
    stopRecording(cameraId);
    const stream = streamsRef.current[cameraId];
    if (stream) {
      stream.getTracks().forEach((t) => t.stop());
      delete streamsRef.current[cameraId];
    }
    if (videoRefs.current[cameraId]) {
      videoRefs.current[cameraId].srcObject = null;
    }
    setLiveMap((prev) => ({ ...prev, [cameraId]: false }));
  }

  function cleanupAll() {
    Object.keys(streamsRef.current).forEach((id) => stopCamera(id));
  }

  async function startCamera(cam, overrideDeviceId) {
    setBannerMsg("");
    const targetDevice = overrideDeviceId ?? cam.deviceId;
    const mediaDevices = navigator.mediaDevices;
    if (!window.isSecureContext || !mediaDevices?.getUserMedia) {
      setBannerMsg(
        "Camera access needs a secure page. Open the office HTTPS link and trust the office certificate on this device, or use localhost on the host computer."
      );
      return;
    }

    try {
      stopCamera(cam.camera_id);
      const stream = await mediaDevices.getUserMedia({
        video: targetDevice
          ? {
              deviceId: { exact: targetDevice },
              width: { ideal: 1280, max: 1280 },
              height: { ideal: 720, max: 720 },
              frameRate: { ideal: 30, max: 30 },
            }
          : {
              width: { ideal: 1280, max: 1280 },
              height: { ideal: 720, max: 720 },
              frameRate: { ideal: 30, max: 30 },
            },
        audio: false,
      });

      streamsRef.current[cam.camera_id] = stream;
      chunksRef.current[cam.camera_id] = [];
      if (videoRefs.current[cam.camera_id]) {
        videoRefs.current[cam.camera_id].srcObject = stream;
      }

      setLiveMap((prev) => ({ ...prev, [cam.camera_id]: true }));
      setCameras((prev) =>
        prev.map((item) =>
          item.camera_id === cam.camera_id
            ? { ...item, status: "CONNECTED" }
            : item
        )
      );
      await refreshDevices();
    } catch (err) {
      const reason =
        err.name === "NotAllowedError"
          ? "Camera permission was denied. Allow camera access in your browser settings and try again."
          : err.name === "NotFoundError"
          ? "No camera was found on this device."
          : err.message || "Unknown camera error.";
      setBannerMsg(`Unable to start ${cam.label}: ${reason}`);
    }
  }

  function startRecording(cameraId) {
    const stream = streamsRef.current[cameraId];
    if (!stream) {
      setBannerMsg("Start the live camera feed first before recording.");
      return;
    }
    if (typeof MediaRecorder === "undefined") {
      setBannerMsg("Browser does not support MediaRecorder.");
      return;
    }

    chunksRef.current[cameraId] = [];
    setLocalMediaFile(null);
    setTrimSource(null);
    setClipStartSec(0);
    setClipEndSec(0);

    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "";

    const recorderOptions = { videoBitsPerSecond: 2_500_000 };
    if (mimeType) recorderOptions.mimeType = mimeType;
    const recorder = new MediaRecorder(stream, recorderOptions);

    recorder.ondataavailable = (e) => {
      if (!e.data || e.data.size === 0) return;
      chunksRef.current[cameraId].push(e.data);
    };
    recorder.onstop = () => {
      recordedDurationRef.current[cameraId] = recordingStartedAtRef.current[cameraId]
        ? (performance.now() - recordingStartedAtRef.current[cameraId]) / 1000
        : recordedDurationRef.current[cameraId] || 0;
      delete recordingStartedAtRef.current[cameraId];
      recordersRef.current[cameraId] = null;
      setRecMap((prev) => ({ ...prev, [cameraId]: false }));
    };

    recordersRef.current[cameraId] = recorder;
    // Flush regular WebM clusters while recording so a stopped capture has a complete timeline.
    recorder.start(1000);
    recordingStartedAtRef.current[cameraId] = performance.now();
    recordedDurationRef.current[cameraId] = 0;
    setRecMap((prev) => ({ ...prev, [cameraId]: true }));
  }

  function toggleCameraFullscreen(cameraId) {
    const el = cardRefs.current[cameraId];
    if (!el) return;
    if (document.fullscreenElement) {
      document.exitFullscreen?.().catch(() => {});
    } else {
      el.requestFullscreen?.().catch(() => {});
    }
  }

  function handleAddCamera() {
    const num = cameras.length + 1;
    const newId = `cam_${Date.now()}`;
    const newCam = {
      camera_id: newId,
      label: `Camera ${num} · DroidCam Feed`,
      stream_code: `DROIDCAM-${num}`,
      fps: 30,
      status: "CONNECTED",
      deviceId:
        videoDevices[Math.min(num - 1, Math.max(0, videoDevices.length - 1))]
          ?.deviceId || "",
    };
    setCameras((prev) => [...prev, newCam]);
  }

  function handleRemoveCamera(cameraId) {
    if (cameras.length <= 1) {
      setBannerMsg("Keep at least one camera active in the session.");
      return;
    }
    stopCamera(cameraId);
    const remaining = cameras.filter((c) => c.camera_id !== cameraId);
    setCameras(remaining);

    if (viewMode === cameraId) setViewMode("ALL");
    if (clipCameraId === cameraId) setClipCameraId(remaining[0].camera_id);
  }

  function finalizeRecorderAndGetChunks(cameraId) {
    return new Promise((resolve) => {
      const rec = recordersRef.current[cameraId];
      const existing = [...(chunksRef.current[cameraId] || [])];

      if (!rec || rec.state === "inactive") {
        resolve(existing);
        return;
      }

      const collected = existing;
      const prevDataHandler = rec.ondataavailable;

      rec.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          collected.push(e.data);
        }
        prevDataHandler?.(e);
      };

      rec.onstop = () => {
        const startedAt = recordingStartedAtRef.current[cameraId];
        if (startedAt) {
          recordedDurationRef.current[cameraId] =
            (performance.now() - startedAt) / 1000;
          delete recordingStartedAtRef.current[cameraId];
        }
        recordersRef.current[cameraId] = null;
        setRecMap((prev) => ({ ...prev, [cameraId]: false }));
        chunksRef.current[cameraId] = collected;
        resolve(collected);
      };

      rec.stop();
    });
  }

  async function handleStopRecording(cameraId) {
    if (!recordersRef.current[cameraId]) return;
    setBannerMsg("");
    setRunning(true);
    try {
      const chunks = await finalizeRecorderAndGetChunks(cameraId);
      if (!chunks.length) throw new Error("No camera video was recorded. Start recording and try again.");
      const blob = new Blob(chunks, { type: chunks[0]?.type || "video/webm" });
      const duration = await getVideoDuration(blob, recordedDurationRef.current[cameraId]);
      setClipCameraId(cameraId);
      setTrimSource({ blob, cameraId, duration });
      setClipStartSec(0);
      setClipEndSec(duration);
    } catch (err) {
      setBannerMsg(err.message || "The camera recording could not be stopped.");
    } finally {
      setRunning(false);
    }
  }

  async function handleStopAndTrim(cameraId) {
    setBannerMsg("");
    setRunning(true);
    try {
      const chunks = recordersRef.current[cameraId]
        ? await finalizeRecorderAndGetChunks(cameraId)
        : [...(chunksRef.current[cameraId] || [])];
      if (!chunks.length) throw new Error("Record the camera feed before opening its trim controls.");
      const blob = new Blob(chunks, { type: chunks[0]?.type || "video/webm" });
      stopCamera(cameraId);
      const duration = await getVideoDuration(blob, recordedDurationRef.current[cameraId]);
      setClipCameraId(cameraId);
      setTrimSource({ blob, cameraId, duration });
      setClipStartSec(0);
      setClipEndSec(duration);
    } catch (err) {
      setBannerMsg(err.message || "The live recording could not be prepared for trimming.");
    } finally {
      setRunning(false);
    }
  }

  async function handleRunAnalysis() {
    setRunning(true);
    setBannerMsg("");
    try {
      if (!trimSource || trimSource.cameraId !== clipCameraId) throw new Error("Load media or stop a live camera to open its clip trimming controls.");
      if (clipStartSec < 0 || clipEndSec <= clipStartSec || clipEndSec > trimSource.duration) throw new Error("Drag the trim points to select the clip you want.");
      const selectedCam = cameras.find((c) => c.camera_id === clipCameraId);
      const clipDurationSec = clipEndSec - clipStartSec;
      const review = {
        review_id: `clip_${Date.now()}`,
        session_code: session.session_code,
        camera_id: localMediaFile ? "upload" : clipCameraId,
        camera_label: localMediaFile?.name || selectedCam?.label || clipCameraId,
        review_type: reviewType,
        duration_sec: clipDurationSec,
        delivery_id: `delivery_${deliveryNumber}`,
        delivery_number: deliveryNumber,
        delivery_label: deliveryLabel.trim(),
        clip_start_sec: clipStartSec,
        clip_end_sec: clipEndSec,
        clipBlob: trimSource.blob,
        ai_suggestion: "INCONCLUSIVE",
        confidence: null,
        summary_reason: "Manual clip extracted. Complete the review and final umpire decision.",
        ball_detections: "Not analyzed",
        wide_offset: "Not analyzed",
        batter_shift: "Not analyzed",
      };

      const nextDeliveryNumber = deliveryNumber + 1;
      setDeliveryNumber(nextDeliveryNumber);
      setDeliveryLabel("");
      const settingsKey = `turf-settings:${session.session_code}`;
      let savedSettings = { cameras, viewMode, reviewType, clipCameraId };
      try { savedSettings = JSON.parse(localStorage.getItem(settingsKey) || "{}"); } catch { /* Reset corrupt local settings on the next state save. */ }
      localStorage.setItem(settingsKey, JSON.stringify({ ...savedSettings, deliveryNumber: nextDeliveryNumber, deliveryLabel: "" }));
      cleanupAll();
      onOpenReview?.(review);
    } catch (err) {
      setBannerMsg(err.message || "The clip could not be extracted. Keep recording and try again.");
    } finally {
      setRunning(false);
    }
  }

  async function handleLoadLocalMedia(file) {
    if (!file) return;
    setBannerMsg(""); setRunning(true);
    try {
      const duration = await getVideoDuration(file, 0);
      const targetCamera = cameras[0]?.camera_id || "cam_1";
      setClipCameraId(targetCamera); setLocalMediaFile(file);
      setTrimSource({ blob: file, cameraId: targetCamera, duration });
      setClipStartSec(0); setClipEndSec(duration);
    } catch (err) { setBannerMsg(err.message || "Could not load this video."); }
    finally { setRunning(false); }
  }

  const displayedCameras =
    viewMode === "ALL"
      ? cameras
      : cameras.filter((c) => c.camera_id === viewMode);

  const selectedClipCam = cameras.find((c) => c.camera_id === clipCameraId);
  return {
    cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType,
    clipStartSec, setClipStartSec, clipEndSec, setClipEndSec,
    clipCameraId, setClipCameraId, deliveryNumber, setDeliveryNumber, deliveryLabel, setDeliveryLabel,
    trimSource,
    videoDevices, liveMap, recMap, bannerMsg, setBannerMsg, running, cardRefs, videoRefs,
    refreshDevices, stopRecording, stopCamera, cleanupAll, startCamera, startRecording, toggleCameraFullscreen,
    handleAddCamera, handleRemoveCamera, handleRunAnalysis, handleStopRecording, handleStopAndTrim, displayedCameras, selectedClipCam, handleLoadLocalMedia,
  };
}
