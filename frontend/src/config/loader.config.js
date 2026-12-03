export const loaderConfig = {
  mode: "paper", // "paper" | "night"
  timing: {
    clipMotionSeconds: 2.8,
    minimumMs: 2800,
    maximumMs: 6000,
    shortMs: 1000,
    backendTimeoutMs: 1500,
    exitSeconds: 0.9,
    exitStaggerSeconds: 0.08,
    ballFlightSeconds: 1,
    sixDelaySeconds: 0.45,
    impactFlashMs: 60,
  },
  clip: {
    available: false,
    mp4: "/loader/batsman.mp4",
    webm: "/loader/batsman.webm",
    poster: "/loader/batsman-poster.webp",
    // Fill these after inspecting the licensed source clip; times below are relative to the processed clip.
    clipStartSeconds: null,
    hitTimeSeconds: null,
    clipEndSeconds: null,
    contactPoint: { xPercent: null, yPercent: null },
  },
};
