import { Cartesian2, Cartesian3, HeadingPitchRange, Matrix4 } from "@cesium/core";
import { Camera, CesiumWidget } from "@cesium/engine";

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

export function getCameraState(viewer: CesiumWidget | null): ICameraState | undefined {
  if (!viewer) return;

  const { camera, scene } = viewer;

  // 1. Find the target point at the center of the screen
  const canvas = scene.canvas;
  const center = new Cartesian2(canvas.clientWidth / 2, canvas.clientHeight / 2);
  const ray = camera.getPickRay(center);
  if (!ray) return;
  const target = scene.globe.pick(ray, scene);

  if (!target) return; // Can't rotate if we don't have a target

  const cameraPositionECEF = camera.positionWC;
  const cameraOffsetECEF = Cartesian3.subtract(camera.positionWC, target, new Cartesian3());
  const initialHeading = camera.heading;
  const initialPitch = camera.pitch;
  const initialRange = Cartesian3.magnitude(cameraOffsetECEF);

  return {
    center, target,
    cameraPositionECEF, cameraOffsetECEF,
    initialHeading, initialPitch, initialRange
  };
}
