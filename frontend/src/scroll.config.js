export const scrollConfig = {
  lerp: 0.075,
  wheelMultiplier: 0.9,
  syncTouch: false,
  anchorDuration: 1.6,
};

export const expoOut = (value) => (value === 1 ? 1 : 1 - (2 ** (-10 * value)));
