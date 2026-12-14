import { Cartesian2, Cartesian3, Math as CSMath, HeadingPitchRange } from "@cesium/core";
import { CesiumWidget, ScreenSpaceEventHandler, ScreenSpaceEventType } from "@cesium/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuid } from "uuid";
import { uiStore } from "../../stores/ui-store";
import { raiseOrbitPosition } from "../../utilities/camera-orbit";
import { getCameraState, lookAtAndRelease } from "../../utilities/cesium-utils";
import { IOnDragArgs, useCesiumDragEvents } from "./use-cesium-drag-events";
import { GetElevation } from "./use-terrain-provider";

export type CameraMode = "pitch" | "heading" | "panning";

export const kDefaultCameraMode = "panning";

const kInitialLookAtLng = -155.45;
const kInitialLookAtLat = 19.40;
const kInitialCameraHeading = CSMath.toRadians(0.0); // looking north
export const kMinCameraPitch = CSMath.toRadians(-89.9); // -90 degrees pitch leads to discontinuity in Cesium
export const kInitialCameraPitch = CSMath.toRadians(-50.0); // pitch down
const kMaxCameraPitch = CSMath.toRadians(-15); // -15 degrees pitch is a reasonable limit for viewing the terrain
const kMinDistanceAboveTerrain = 1000;
const kInitialCameraRange = 130000;
const kMaxDistanceAboveTerrain = 140000;

function getAngleFromCenter(pos: Cartesian2, center: Cartesian2) {
  return Math.atan2(pos.y - center.y, pos.x - center.x);
}

interface IUseCameraControlsProps {
  disabled: boolean;
  getElevation: GetElevation;
  verticalExaggeration: number;
  viewer: CesiumWidget | null;
}

export function useCameraControls({ viewer, verticalExaggeration, disabled, getElevation }: IUseCameraControlsProps) {

  const [cameraMode, setCameraMode] = useState<CameraMode>(kDefaultCameraMode);
  const animationInterval = useRef<number | null>(null);
  const cameraChangeReceivers = useRef<Map<string, () => void>>(new Map());
  // The point tilt and rotate drags turn the camera around. It is kept across those drags, even when
  // the ground hides it, and forgotten when anything else changes the view.
  const orbitPoint = useRef<Cartesian3 | null>(null);

  const forgetOrbitPoint = useCallback(() => {
    orbitPoint.current = null;
  }, []);

  // Cesium doesn't always send a camera changed event for client-triggered changes,
  // so we provide our own mechanism to listen for camera changes.
  const listenToCameraChange = useCallback((callback: () => void) => {
    const id = uuid();
    cameraChangeReceivers.current.set(id, callback);

    return () => {
      cameraChangeReceivers.current.delete(id);
    };
  }, []);

  const notifyCameraChange = useCallback(() => {
    cameraChangeReceivers.current.forEach(cb => cb());
  }, []);

  useEffect(() => {
    if (!viewer) return;

    function handleCameraChanged() {
      notifyCameraChange();
    }

    const changedEvent = viewer.camera.changed;
    changedEvent.addEventListener(handleCameraChanged);

    return () => {
      changedEvent.removeEventListener(handleCameraChanged);
    };
  }, [notifyCameraChange, viewer]);

  // Moves the camera to `offset` from `target`, as camera.lookAt does. If that is too close to the ground,
  // raises the camera straight up and aims it at the target again, so Cesium doesn't have to lift it.
  const orbitCamera = useCallback((target: Cartesian3, offset: HeadingPitchRange) => {
    if (!viewer) return;

    const { camera, scene } = viewer;
    lookAtAndRelease(camera, target, offset);
    const pose = raiseOrbitPosition({
      target,
      position: camera.positionWC,
      groundHeight: scene.globe.getHeight(camera.positionCartographic),
      minClearance: kMinDistanceAboveTerrain
    });
    if (pose) {
      camera.setView({ destination: pose.position, orientation: { direction: pose.direction, up: pose.up } });
    }
  }, [viewer]);

  const setDefaultCameraView = useCallback(() => {
    if (!viewer) return;

    forgetOrbitPoint();
    const { camera } = viewer;
    lookAtAndRelease(camera,
      Cartesian3.fromDegrees(kInitialLookAtLng, kInitialLookAtLat),
      new HeadingPitchRange(kInitialCameraHeading, kInitialCameraPitch, kInitialCameraRange)
    );
    notifyCameraChange();
  }, [forgetOrbitPoint, notifyCameraChange, viewer]);

  const animateToCameraPitch = useCallback((pitch: number, exaggeration: number, isTemporary: boolean) => {
    if (!viewer) return;

    forgetOrbitPoint();

    const kAnimationSteps = 20;
    const kAnimationFrame = 30; // ms per frame

    const { target, initialHeading, initialPitch, initialRange } = getCameraState(viewer) || {};
    if (target == null || initialHeading == null || initialPitch == null || initialRange == null) return;

    let currentPitch = initialPitch;
    const deltaPitch = (pitch - initialPitch) / kAnimationSteps;

    let currentExaggeration = uiStore.verticalExaggeration;
    const deltaExaggeration = (exaggeration - currentExaggeration) / kAnimationSteps;

    if (animationInterval.current) {
      window.clearInterval(animationInterval.current);
      animationInterval.current = null;
    }

    // end after a fixed number of steps, so the exaggeration still animates when the pitch doesn't change
    let step = 0;
    const interval = animationInterval.current = window.setInterval(() => {
      currentPitch += deltaPitch;
      currentExaggeration += deltaExaggeration;
      if (++step >= kAnimationSteps) {
        window.clearInterval(interval);
        animationInterval.current = null;
        currentPitch = pitch;
        uiStore.setTempVerticalExaggeration(isTemporary ? exaggeration : undefined);
      }
      else {
        uiStore.setTempVerticalExaggeration(currentExaggeration);
      }
      orbitCamera(target, new HeadingPitchRange(
        initialHeading,
        currentPitch,
        initialRange
      ));
      notifyCameraChange();
    }, kAnimationFrame);
  }, [forgetOrbitPoint, notifyCameraChange, orbitCamera, viewer]);

  useEffect(() => {
    return () => {
      if (animationInterval.current) {
        window.clearInterval(animationInterval.current);
        animationInterval.current = null;
      }
    };
  }, []);

  const handlePan = useCallback(({ dx, dy }: IOnDragArgs) => {
    if (!viewer || disabled) return;

    const { camera } = viewer;

    // Adjust the sensitivity as needed
    const panFactor = 1 / 1000;

    // Pan the camera: moveRight and moveUp are in meters, so you may want to scale by camera height
    const moveRate = camera.positionCartographic.height * panFactor;
    camera.moveRight(-dx * moveRate);
    camera.moveUp(dy * moveRate);
    notifyCameraChange();
  }, [notifyCameraChange, disabled, viewer]);

  const handleRotateHeading = useCallback(({ startPosition, position, initialCameraState }: IOnDragArgs) => {
    if (!viewer || disabled) return;

    const { center, target, initialHeading, initialPitch, initialRange } = initialCameraState;

    const prevAngle = getAngleFromCenter(startPosition, center);
    const currAngle = getAngleFromCenter(position, center);
    const deltaTheta = currAngle - prevAngle; // Radians, positive is CCW

    orbitCamera(target, new HeadingPitchRange(
      initialHeading - deltaTheta,
      initialPitch,
      initialRange
    ));
    notifyCameraChange();
  }, [notifyCameraChange, disabled, orbitCamera, viewer]);

  const handleRotatePitch = useCallback(({ dyTotal, initialCameraState }: IOnDragArgs) => {
    if (!viewer || disabled) return;

    const { target, initialHeading, initialPitch, initialRange } = initialCameraState;

    const pitchFactor = 0.01;

    orbitCamera(target, new HeadingPitchRange(
      initialHeading,
      // -89 to avoid discontinuity at -90 degrees pitch
      CSMath.clamp(initialPitch - dyTotal * pitchFactor, kMinCameraPitch, kMaxCameraPitch),
      initialRange
    ));
    notifyCameraChange();
  }, [notifyCameraChange, disabled, orbitCamera, viewer]);

  const dragHandlers: Record<CameraMode, (args: IOnDragArgs) => void> = {
    panning: handlePan,
    heading: handleRotateHeading,
    pitch: handleRotatePitch
  };
  const handleDrag = dragHandlers[cameraMode];

  // A pan forgets the orbit point. Tilt and rotate turn around the remembered point, or pick the ground at
  // screen center and remember it.
  const handleDragStart = useCallback(() => {
    if (!viewer) return;

    if (cameraMode === "panning") {
      forgetOrbitPoint();
      return getCameraState(viewer);
    }
    const state = getCameraState(viewer, orbitPoint.current ?? undefined);
    if (state) orbitPoint.current = state.target;
    return state;
  }, [cameraMode, forgetOrbitPoint, viewer]);

  useCesiumDragEvents(viewer, handleDrag, handleDragStart);

  // The remembered point is at the exaggerated ground height, so a new exaggeration invalidates it.
  useEffect(() => {
    forgetOrbitPoint();
  }, [forgetOrbitPoint, verticalExaggeration]);

  // Wheel and pinch zoom are Cesium's own, so listen for them to forget the orbit point.
  useEffect(() => {
    if (!viewer) return;

    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction(forgetOrbitPoint, ScreenSpaceEventType.WHEEL);
    handler.setInputAction(forgetOrbitPoint, ScreenSpaceEventType.PINCH_START);
    return () => {
      handler.destroy();
    };
  }, [forgetOrbitPoint, viewer]);

  function cameraZoomRate() {
    if (!viewer) return;
    const cameraPos = viewer.camera.positionCartographic;
    return cameraPos.height / 5;
  }

  async function zoomIn() {
    let moveDist = cameraZoomRate();
    if (!viewer || !moveDist || disabled) return;

    // Sample the terrain at the camera's lat/lon
    const terrainProvider = viewer.terrainProvider;
    if (!terrainProvider) return;

    // positionCartographic is in radians, but getElevation expects degrees
    const cameraPos = viewer.camera.positionCartographic;
    const elevation = await getElevation(
      CSMath.toDegrees(cameraPos.longitude),
      CSMath.toDegrees(cameraPos.latitude)
    );
    const terrainHeight = (elevation ?? 0) * verticalExaggeration;

    moveDist = Math.max(0, Math.min(moveDist, cameraPos.height - (terrainHeight + kMinDistanceAboveTerrain)));
    viewer.camera.moveForward(moveDist);
    notifyCameraChange();
  }

  function zoomOut() {
    let moveDist = cameraZoomRate();
    if (!viewer || !moveDist || disabled) return;

    const cameraPos = viewer.camera.positionCartographic;
    moveDist = Math.min(moveDist, kMaxDistanceAboveTerrain - cameraPos.height);
    viewer.camera.moveBackward(moveDist);
    notifyCameraChange();
  }

  useEffect(() => {
    if (viewer) {
      // Set the initial camera view
      setDefaultCameraView();

      const controller = viewer.scene.screenSpaceCameraController;

      // Disable the default camera controls...
      controller.enableLook = false;
      controller.enableRotate = false;
      controller.enableTilt = false;
      controller.enableTranslate = false;
      // ...except for zoom, which we enable and constrain
      controller.enableZoom = true;
      controller.minimumZoomDistance = kMinDistanceAboveTerrain;
      controller.maximumZoomDistance = kMaxDistanceAboveTerrain;
    }
  }, [setDefaultCameraView, viewer]);

  return {
    cameraMode, isAnimating: !!animationInterval.current, animateToCameraPitch,
    listenToCameraChange, setCameraMode, setDefaultCameraView, zoomIn, zoomOut
  };
}
