export const motionConfig = {
  loader: {
    minimumMs: 1600,
    targetMs: 2500,
    maximumMs: 5000,
    shortMs: 1000,
    backendTimeoutMs: 1500,
    coverSeconds: 0.9,
    panelStaggerSeconds: 0.08,
    bailSeconds: 0.35,
    holdSeconds: 0.25,
  },
  session: {
    coverSeconds: 0.5,
    coverStaggerSeconds: 0.08,
    revealSeconds: 0.7,
    reverseSeconds: 0.8,
    shortCoverSeconds: 0.32,
  },
};
