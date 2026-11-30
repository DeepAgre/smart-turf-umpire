import { useEffect, useState } from "react";

export const INITIAL_CAMERAS = [
  { camera_id: "cam_1", label: "Camera 1 · Batsman Side (DroidCam)", stream_code: "DROIDCAM-1", fps: 30, status: "CONNECTED", deviceId: "" },
  { camera_id: "cam_2", label: "Camera 2 · Bowler Elevated (DroidCam)", stream_code: "DROIDCAM-2", fps: 30, status: "CONNECTED", deviceId: "" },
];

function readSettings(sessionCode) {
  try { return JSON.parse(localStorage.getItem(`turf-settings:${sessionCode}`) || "null"); }
  catch { return null; }
}

export function useCameraSettings(sessionCode) {
  const [savedSettings] = useState(() => readSettings(sessionCode));
  const [cameras, setCameras] = useState(() => savedSettings?.cameras || INITIAL_CAMERAS);
  const [viewMode, setViewMode] = useState(() => savedSettings?.viewMode || "ALL");
  const [reviewType, setReviewType] = useState(() => savedSettings?.reviewType || "WIDE_BALL");
  const [durationSec, setDurationSec] = useState(() => savedSettings?.durationSec || 30);
  const [clipCameraId, setClipCameraId] = useState(() => savedSettings?.clipCameraId || "cam_1");
  const [deliveryNumber, setDeliveryNumber] = useState(() => savedSettings?.deliveryNumber || 1);
  const [deliveryLabel, setDeliveryLabel] = useState(() => savedSettings?.deliveryLabel || "");

  useEffect(() => {
    localStorage.setItem(`turf-settings:${sessionCode}`, JSON.stringify({ cameras, viewMode, reviewType, durationSec, clipCameraId, deliveryNumber, deliveryLabel }));
  }, [sessionCode, cameras, viewMode, reviewType, durationSec, clipCameraId, deliveryNumber, deliveryLabel]);

  return { cameras, setCameras, viewMode, setViewMode, reviewType, setReviewType, durationSec, setDurationSec, clipCameraId, setClipCameraId, deliveryNumber, setDeliveryNumber, deliveryLabel, setDeliveryLabel };
}
