import { useEffect, useRef, useState } from "react";
import { useCameraSettings } from "./useCameras";

function extractPlayableClip(chunks, durationSec, recordedDurationSec) {
  if (recordedDurationSec < durationSec) throw new Error(`Keep recording until the buffer reaches ${durationSec} seconds.`);
  return new Blob(chunks, { type: chunks[0]?.type || "video/webm" });
}

function parseTimestamp(value) {
  const parts = value.trim().split(":").map(Number);
  if (parts.length < 2 || parts.length > 3 || parts.some((part) => !Number.isFinite(part) || part < 0)) return null;
  if (parts.length === 2) return parts[1] < 60 ? parts[0] * 60 + parts[1] : null;
  if (parts[1] >= 60 || parts[2] >= 60) return null;
  return parts[0] * 3600 + parts[1] * 60 + parts[2];
}

function formatTimestamp(totalSeconds) {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const hours = String(Math.floor(seconds / 3600)).padStart(2, "0");
  const minutes = String(Math.floor((seconds % 3600) / 60)).padStart(2, "0");
  const remainder = String(seconds % 60).padStart(2, "0");
  return `${hours}:${minutes}:${remainder}`;
}

export function useCameras(session, onStartReview, onOpenReview) {
  const { cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType, clipCameraId, setClipCameraId, deliveryNumber, setDeliveryNumber, deliveryLabel, setDeliveryLabel } = useCameraSettings(session.session_code);
  const [videoDevices, setVideoDevices] = useState([]);
  const [liveMap, setLiveMap] = useState({});
  const [recMap, setRecMap] = useState({});
  const [chunksMap, setChunksMap] = useState({});
  const [bannerMsg, setBannerMsg] = useState("");
  const [running, setRunning] = useState(false);
  const [sourceMode, setSourceMode] = useState("CAMERA");
  const [youtubeUrl, setYoutubeUrl] = useState("");
  const [youtubeStartSec, setYoutubeStartSec] = useState("00:00:00");
  const [youtubeEndSec, setYoutubeEndSec] = useState("00:00:10");
  const [selectedVideoFile, setSelectedVideoFile] = useState(null);
  const [uploadStartTime, setUploadStartTime] = useState("0:00");
  const [uploadEndTime, setUploadEndTime] = useState("0:10");

  const cardRefs = useRef({});
  const videoRefs = useRef({});
  const streamsRef = useRef({});
  const recordersRef = useRef({});
  const initChunksRef = useRef({});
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
        "Camera access is blocked because this page is not in a secure context. Open the app at http://localhost:5173 on this computer, or serve it over HTTPS to use cameras from another device."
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

    initChunksRef.current[cameraId] = null;
    setChunksMap((prev) => ({ ...prev, [cameraId]: [] }));

    const mimeType = MediaRecorder.isTypeSupported("video/webm;codecs=vp8")
      ? "video/webm;codecs=vp8"
      : "";

    const recorderOptions = { videoBitsPerSecond: 2_500_000 };
    if (mimeType) recorderOptions.mimeType = mimeType;
    const recorder = new MediaRecorder(stream, recorderOptions);

    recorder.ondataavailable = (e) => {
      if (!e.data || e.data.size === 0) return;
      if (!initChunksRef.current[cameraId]) {
        initChunksRef.current[cameraId] = e.data;
      }
      setChunksMap((prev) => ({
        ...prev,
        [cameraId]: [...(prev[cameraId] || []), e.data],
      }));
    };

    recordersRef.current[cameraId] = recorder;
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
      const existing = chunksMap[cameraId] || [];

      if (!rec || rec.state === "inactive") {
        resolve(existing);
        return;
      }

      const collected = [...existing];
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
        setChunksMap((prev) => ({ ...prev, [cameraId]: collected }));
        resolve(collected);
      };

      rec.stop();
    });
  }

  async function handleRunAnalysis() {
    setRunning(true);
    setBannerMsg("");
    try {
      if (sourceMode === "UPLOAD") {
        if (!selectedVideoFile) throw new Error("Choose a video file from your computer first.");
        const startSec = parseTimestamp(uploadStartTime);
        const endSec = parseTimestamp(uploadEndTime);
        if (startSec == null || endSec == null || endSec <= startSec) throw new Error("Enter upload timestamps as minutes:seconds (for example 1:11), with the end after the start.");
        const review = await onStartReview({
          session_code: session.session_code,
          review_type: reviewType,
          delivery_number: deliveryNumber,
          delivery_label: deliveryLabel.trim(),
          videoFile: selectedVideoFile,
          start_sec: startSec,
          end_sec: endSec,
        });
        setDeliveryNumber((number) => number + 1);
        setDeliveryLabel("");
        onOpenReview?.(review);
        return;
      }

      if (sourceMode === "YOUTUBE") {
        if (!youtubeUrl.trim()) throw new Error("Add a YouTube video link first.");
        const startSec = parseTimestamp(youtubeStartSec);
        const endSec = parseTimestamp(youtubeEndSec);
        if (startSec == null || endSec == null || endSec <= startSec) throw new Error("Enter timestamps as HH:MM:SS, with the end after the start.");
        const rangeDuration = endSec - startSec;
        if (rangeDuration < 1 || rangeDuration > 600) throw new Error("Choose a timestamp range between 1 second and 10 minutes.");
        const review = await onStartReview({
          session_code: session.session_code,
          review_type: reviewType,
          duration_sec: rangeDuration,
          delivery_number: deliveryNumber,
          delivery_label: deliveryLabel.trim(),
          youtube_url: youtubeUrl.trim(),
          start_sec: startSec,
          end_sec: endSec,
        });
        setDeliveryNumber((number) => number + 1);
        setDeliveryLabel("");
        onOpenReview?.(review);
        return;
      }

      const startedAt = recordingStartedAtRef.current[clipCameraId];
      const recordedDurationSec = startedAt
        ? (performance.now() - startedAt) / 1000
        : recordedDurationRef.current[clipCameraId] || (chunksMap[clipCameraId] || []).length;
      const clipDurationSec = Math.floor(recordedDurationSec);
      if (clipDurationSec < 1) throw new Error("Record at least one second before analysis.");

      const selectedCam = cameras.find((c) => c.camera_id === clipCameraId);
      const finalChunks = await finalizeRecorderAndGetChunks(clipCameraId);
      const clipBlob = extractPlayableClip(
        finalChunks,
        clipDurationSec,
        recordedDurationSec
      );

      const review = await onStartReview({
        session_code: session.session_code,
        camera_id: clipCameraId,
        camera_label: selectedCam?.label || clipCameraId,
        review_type: reviewType,
        duration_sec: clipDurationSec,
        delivery_id: `delivery_${deliveryNumber}`,
        delivery_number: deliveryNumber,
        delivery_label: deliveryLabel.trim(),
        clip_start_sec: 0,
        clipBlob,
      });

      setDeliveryNumber((number) => number + 1);
      setDeliveryLabel("");
      cleanupAll();
      onOpenReview?.(review);
    } catch (err) {
      setBannerMsg(err.message || "The clip could not be extracted. Keep recording and try again.");
    } finally {
      setRunning(false);
    }
  }

  const displayedCameras =
    viewMode === "ALL"
      ? cameras
      : cameras.filter((c) => c.camera_id === viewMode);

  const selectedClipCam = cameras.find((c) => c.camera_id === clipCameraId);
  return {
    cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType,
    sourceMode, setSourceMode, youtubeUrl, setYoutubeUrl, youtubeStartSec, setYoutubeStartSec,
    youtubeEndSec, setYoutubeEndSec, selectedVideoFile, setSelectedVideoFile,
    uploadStartTime, setUploadStartTime, uploadEndTime, setUploadEndTime,
    formatTimestamp,
    clipCameraId, setClipCameraId, deliveryNumber, setDeliveryNumber, deliveryLabel, setDeliveryLabel,
    videoDevices, liveMap, recMap, chunksMap, bannerMsg, setBannerMsg, running, cardRefs, videoRefs,
    refreshDevices, stopRecording, stopCamera, cleanupAll, startCamera, startRecording, toggleCameraFullscreen,
    handleAddCamera, handleRemoveCamera, handleRunAnalysis, displayedCameras, selectedClipCam,
  };
}
