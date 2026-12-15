// Step sizes and limits for the zoom buttons. The limits match what Cesium's ScreenSpaceCameraController
// does for the mouse wheel, and a step is a share of the distance left, as a wheel tick's is. Distances
// are in meters along the camera's view direction.

// The share of the available distance that one button click travels.
export const kZoomStepFraction = 0.2;
// How quickly a click's travel eases out: after one time constant about 63% of it is done.
export const kZoomTimeConstantMs = 80;

// The closest the camera may come, along its line of sight, to the ground at screen center. Cesium
// shrinks its minimum zoom distance when the camera looks at the ground at a slant.
// `positionDotDirection` is dot(normalize(camera.positionWC), camera.directionWC).
export function lookPointLimit(minimumZoomDistance: number, positionDotDirection: number) {
  return minimumZoomDistance * Math.min(Math.max(Math.abs(positionDotDirection), 0.25), 1);
}

// The travel for one click, a fraction of the distance still available.
export function zoomClickStep({ available, fraction = kZoomStepFraction }: { available: number; fraction?: number }) {
  return fraction * Math.max(0, available);
}

// The part of `remaining` to travel in a frame `dtMs` long, easing out. Finishes the travel when less
// than a meter would be left.
export function easedPortion(remaining: number, dtMs: number, timeConstantMs = kZoomTimeConstantMs) {
  if (dtMs <= 0) return 0;
  const portion = remaining * (1 - Math.exp(-dtMs / timeConstantMs));
  return remaining - portion < 1 ? remaining : portion;
}

interface ILimitZoomInStepArgs {
  requestedStep: number;
  // distance to the ground at screen center, or undefined when the center ray misses the globe
  lookPointDistance: number | undefined;
  minLookPointDistance: number;
  // the camera's height above the ground beneath it after traveling `t`, or undefined if unknown
  clearanceAt: (t: number) => number | undefined;
  minClearance: number;
  iterations?: number;
}

// Why the camera works this way: docs/lavacoder/camera-principles.md
// The longest travel in [0, requestedStep] that keeps the camera at least `minLookPointDistance` from
// the ground at screen center and at least `minClearance` above the ground beneath it. Ground of
// unknown height counts as too close.
export function limitZoomInStep(args: ILimitZoomInStepArgs) {
  const {
    requestedStep, lookPointDistance, minLookPointDistance, clearanceAt, minClearance, iterations = 12
  } = args;
  if (requestedStep <= 0) return 0;

  const lookPointRoom = lookPointDistance === undefined
    ? Infinity
    : Math.max(0, lookPointDistance - minLookPointDistance);
  const t = Math.min(requestedStep, lookPointRoom);
  if (t === 0) return 0;

  const isClear = (d: number) => {
    const clearance = clearanceAt(d);
    return clearance !== undefined && clearance >= minClearance;
  };
  if (isClear(t)) return t;
  if (!isClear(0)) return 0;

  // The ground under one frame's travel is close to monotonic, so bisect for where it gets too close.
  let lo = 0;
  let hi = t;
  for (let i = 0; i < iterations; i++) {
    const mid = (lo + hi) / 2;
    if (isClear(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

interface ILimitZoomOutStepArgs {
  requestedStep: number;
  // distance to the ground at screen center, or undefined when the center ray misses the globe
  lookPointDistance: number | undefined;
  cameraHeight: number;
  maxDistance: number;
}

// The travel in [0, requestedStep] that keeps the camera within `maxDistance` of the ground at screen
// center, or of the ellipsoid below it when the center ray misses the globe.
export function limitZoomOutStep({ requestedStep, lookPointDistance, cameraHeight, maxDistance }: ILimitZoomOutStepArgs) {
  const room = Math.max(0, maxDistance - (lookPointDistance ?? cameraHeight));
  return Math.min(Math.max(requestedStep, 0), room);
}
