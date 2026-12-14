import { Cartesian2, Cartesian3, HeadingPitchRange, Matrix4 } from "@cesium/core";
import { Camera, CesiumWidget } from "@cesium/engine";
import { getOrbitAngles } from "./camera-orbit";

// Why the camera works this way: docs/lavacoder/camera-principles.md
// Points the camera at `target` from `offset`, then clears the look-at transform that `lookAt` leaves
// behind. The camera keeps its position and orientation. While a look-at transform is set, Cesium's
// camera controller ignores the globe: it measures wheel zoom against the target instead of the
// ground, and when it lifts the camera off the ground it re-aims the camera at the target, which can
// change its heading and pitch or roll it upside down.
export function lookAtAndRelease(camera: Camera, target: Cartesian3, offset: HeadingPitchRange) {
  camera.lookAt(target, offset);
  camera.lookAtTransform(Matrix4.IDENTITY);
}

export interface ICameraState {
  center: Cartesian2;
  target: Cartesian3;
  cameraPositionECEF: Cartesian3;
  cameraOffsetECEF: Cartesian3;
  initialHeading: number;
  initialPitch: number;
  initialRange: number;
}

// The center of the canvas and the point on the globe under it, if the ray through it hits the globe.
export function pickScreenCenter(viewer: CesiumWidget): { center: Cartesian2; point: Cartesian3 | undefined } {
  const { camera, scene } = viewer;
  const canvas = scene.canvas;
  const center = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
  const ray = camera.getPickRay(center);
  const point = ray ? scene.globe.pick(ray, scene) : undefined;
  return { center, point };
}

// The camera's position relative to the point it orbits. With no `target`, that is the ground at screen
// center, and the angles are the camera's own heading and pitch. With a `target`, the angles are the
// ones at which camera.lookAt(target, ...) puts the camera where it is now.
export function getCameraState(viewer: CesiumWidget | null, target?: Cartesian3): ICameraState | undefined {
  if (!viewer) return;

  const { camera, scene } = viewer;
  let center: Cartesian2;
  let initialHeading: number;
  let initialPitch: number;
  if (target) {
    center = new Cartesian2(scene.canvas.clientWidth / 2, scene.canvas.clientHeight / 2);
    ({ heading: initialHeading, pitch: initialPitch } = getOrbitAngles(target, camera.positionWC));
  }
  else {
    const picked = pickScreenCenter(viewer);
    center = picked.center;
    target = picked.point;
    if (!target) return; // Can't rotate if we don't have a target
    initialHeading = camera.heading;
    initialPitch = camera.pitch;
  }

  const cameraPositionECEF = camera.positionWC;
  const cameraOffsetECEF = Cartesian3.subtract(camera.positionWC, target, new Cartesian3());
  const initialRange = Cartesian3.magnitude(cameraOffsetECEF);

  return {
    center, target,
    cameraPositionECEF, cameraOffsetECEF,
    initialHeading, initialPitch, initialRange
  };
}
