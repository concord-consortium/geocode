import {
  Cartesian2, Cartesian3, Cartographic, Math as CSMath, HeadingPitchRange, PerspectiveFrustum, Rectangle
} from "@cesium/core";
import { Camera, CameraEventType, CesiumWidget, ScreenSpaceEventHandler, ScreenSpaceEventType } from "@cesium/engine";
import { useCallback, useEffect, useRef, useState } from "react";
import { v4 as uuid } from "uuid";
import { LavaCameraView, uiStore } from "../../stores/ui-store";
import { raiseOrbitPosition } from "../../utilities/lava-coder/camera-orbit";
import {
  easedPortion, limitZoomInStep, limitZoomOutStep, lookPointLimit, zoomClickStep
} from "../../utilities/lava-coder/camera-zoom";
import { getCameraState, lookAtAndRelease, pickScreenCenter } from "../../utilities/lava-coder/cesium-utils";
import { IOnDragArgs, useCesiumDragEvents } from "./use-cesium-drag-events";

export type CameraMode = "pitch" | "heading" | "panning";

export const kDefaultCameraMode = "panning";

const kInitialCameraHeading = CSMath.toRadians(0.0); // looking north
export const kMinCameraPitch = CSMath.toRadians(-89.9); // -90 degrees pitch leads to discontinuity in Cesium
const kMaxCameraPitch = CSMath.toRadians(-15); // -15 degrees pitch is a reasonable limit for viewing the terrain
const kMinDistanceAboveTerrain = 1000;
const kMaxDistanceAboveTerrain = 140000;

// The tilted view looks at a point south of the island's center, from the south.
const kTiltedLookAt = Cartesian3.fromDegrees(-155.45, 19.40);
const kTiltedCameraPitch = CSMath.toRadians(-50.0); // pitch down
const kTiltedCameraRange = 130000;

// The top-down view looks straight down at the middle of the island, from the height that fits all of it
// in the map. The rectangle is the island's extent, with a margin.
const kIslandRectangle = Rectangle.fromDegrees(-156.12, 18.86, -154.76, 20.32);
// The island sits a little east and north of the middle of the map, clear of the buttons along the map's left
// and bottom edges. These are shares of half the map's width and half its height. Each is smaller than the
// rectangle's margin on that side as a share of half the rectangle, so the shift never pushes the island off
// the map, whatever the map's shape.
const kTopDownShiftEast = 0.042;
const kTopDownShiftNorth = 0.026;

// The height from which the camera, looking straight down, fits the island in the map at its current shape.
function getTopDownRange(camera: Camera) {
  return Cartographic.fromCartesian(camera.getRectangleCameraCoordinates(kIslandRectangle)).height;
}

// The inputs Cesium zooms on, each with the event that starts it. Cesium gets its zoom inputs from this
// list, and the hook listens for the same starts, so a new input can't skip forgetting the orbit point.
const kCesiumZoomInputs = [
  { input: CameraEventType.RIGHT_DRAG, start: ScreenSpaceEventType.RIGHT_DOWN },
  { input: CameraEventType.WHEEL, start: ScreenSpaceEventType.WHEEL },
  { input: CameraEventType.PINCH, start: ScreenSpaceEventType.PINCH_START }
];

// The longitude and latitude the top-down view looks at: a point south-west of the island's middle, which moves
// the island north-east in the map.
function topDownLookAt(camera: Camera, radius: number): [number, number] {
  const center = Rectangle.center(kIslandRectangle);
  const { frustum } = camera;
  const { fovy, aspectRatio } = frustum instanceof PerspectiveFrustum ? frustum : ({} as Partial<PerspectiveFrustum>);
  if (fovy == null || aspectRatio == null) return [center.longitude, center.latitude];

  // half the height and width of the ground the map shows from the top-down height
  const halfHeight = getTopDownRange(camera) * Math.tan(fovy / 2);
  const halfWidth = halfHeight * aspectRatio;
  return [
    center.longitude - kTopDownShiftEast * halfWidth / (radius * Math.cos(center.latitude)),
    center.latitude - kTopDownShiftNorth * halfHeight / radius
  ];
}

function getAngleFromCenter(pos: Cartesian2, center: Cartesian2) {
  return Math.atan2(pos.y - center.y, pos.x - center.x);
}

type ZoomDirection = "in" | "out";

interface IZoomAnimation {
  direction: ZoomDirection;
  // meters still to travel
  remaining: number;
  lastTime: number;
}

const scratchUnitPosition = new Cartesian3();
const scratchZoomPosition = new Cartesian3();

interface IUseCameraControlsProps {
  // the view the map starts in, and the Home button returns to
  initialCameraView: LavaCameraView;
  verticalExaggeration: number;
  viewer: CesiumWidget | null;
}

export function useCameraControls({ viewer, initialCameraView, verticalExaggeration }: IUseCameraControlsProps) {

  const [cameraMode, setCameraMode] = useState<CameraMode>(kDefaultCameraMode);
  const animationInterval = useRef<number | null>(null);
  // Sets the vertical exaggeration the running pitch animation would end at.
  const settlePitchAnimation = useRef<(() => void) | null>(null);
  const cameraChangeReceivers = useRef<Map<string, () => void>>(new Map());
  // The point tilt and rotate drags turn the camera around. It is kept across those drags, even when
  // the ground hides it, and forgotten when anything else changes the view.
  const orbitPoint = useRef<Cartesian3 | null>(null);
  // How far the camera may zoom out. The top-down view raises it when fitting the island takes more.
  const maxDistance = useRef(kMaxDistanceAboveTerrain);

  const forgetOrbitPoint = useCallback(() => {
    orbitPoint.current = null;
  }, []);

  // The running zoom button animation, and the function that removes its frame listener.
  const zoomAnimation = useRef<IZoomAnimation | null>(null);
  const removeZoomListener = useRef<(() => void) | null>(null);

  const cancelZoom = useCallback(() => {
    zoomAnimation.current = null;
    removeZoomListener.current?.();
    removeZoomListener.current = null;
  }, []);

  // Stops a running pitch animation where it is, leaving the vertical exaggeration at its end value.
  const cancelPitchAnimation = useCallback(() => {
    if (animationInterval.current) {
      window.clearInterval(animationInterval.current);
      animationInterval.current = null;
      settlePitchAnimation.current?.();
    }
  }, []);

  // The user can always zoom back out to the view the Home button gives, so the limit follows the top-down
  // view's height as the map changes shape.
  const updateMaxDistance = useCallback(() => {
    if (!viewer) return;

    const topDownRange = initialCameraView === "topDown" ? getTopDownRange(viewer.camera) : 0;
    maxDistance.current = Math.max(kMaxDistanceAboveTerrain, topDownRange);
    viewer.scene.screenSpaceCameraController.maximumZoomDistance = maxDistance.current;
  }, [initialCameraView, viewer]);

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

  // Why the camera works this way: docs/lavacoder/camera-principles.md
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
    cancelZoom();
    cancelPitchAnimation();
    const { camera, scene } = viewer;
    let target = kTiltedLookAt;
    let pitch = kTiltedCameraPitch;
    let range = kTiltedCameraRange;
    if (initialCameraView === "topDown") {
      target = Cartesian3.fromRadians(...topDownLookAt(camera, scene.globe.ellipsoid.maximumRadius));
      pitch = kMinCameraPitch;
      range = getTopDownRange(camera);
    }
    updateMaxDistance();
    lookAtAndRelease(camera, target, new HeadingPitchRange(kInitialCameraHeading, pitch, range));
    notifyCameraChange();
  }, [cancelPitchAnimation, cancelZoom, forgetOrbitPoint, initialCameraView, notifyCameraChange, updateMaxDistance,
      viewer]);

  const animateToCameraPitch = useCallback((pitch: number, exaggeration: number, isTemporary: boolean) => {
    if (!viewer) return;

    forgetOrbitPoint();
    cancelZoom();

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
    settlePitchAnimation.current = () => uiStore.setTempVerticalExaggeration(isTemporary ? exaggeration : undefined);

    // end after a fixed number of steps, so the exaggeration still animates when the pitch doesn't change
    let step = 0;
    const interval = animationInterval.current = window.setInterval(() => {
      currentPitch += deltaPitch;
      currentExaggeration += deltaExaggeration;
      if (++step >= kAnimationSteps) {
        window.clearInterval(interval);
        animationInterval.current = null;
        currentPitch = pitch;
        settlePitchAnimation.current?.();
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
  }, [cancelZoom, forgetOrbitPoint, notifyCameraChange, orbitCamera, viewer]);

  useEffect(() => {
    return () => {
      if (animationInterval.current) {
        window.clearInterval(animationInterval.current);
        animationInterval.current = null;
      }
    };
  }, []);

  const handlePan = useCallback(({ dx, dy }: IOnDragArgs) => {
    if (!viewer) return;

    const { camera } = viewer;

    // Adjust the sensitivity as needed
    const panFactor = 1 / 1000;

    // Pan the camera: moveRight and moveUp are in meters, so you may want to scale by camera height
    const moveRate = camera.positionCartographic.height * panFactor;
    camera.moveRight(-dx * moveRate);
    camera.moveUp(dy * moveRate);
    notifyCameraChange();
  }, [notifyCameraChange, viewer]);

  const handleRotateHeading = useCallback(({ startPosition, position, initialCameraState }: IOnDragArgs) => {
    if (!viewer) return;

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
  }, [notifyCameraChange, orbitCamera, viewer]);

  const handleRotatePitch = useCallback(({ dyTotal, initialCameraState }: IOnDragArgs) => {
    if (!viewer) return;

    const { target, initialHeading, initialPitch, initialRange } = initialCameraState;

    const pitchFactor = 0.01;

    orbitCamera(target, new HeadingPitchRange(
      initialHeading,
      // -89 to avoid discontinuity at -90 degrees pitch
      CSMath.clamp(initialPitch - dyTotal * pitchFactor, kMinCameraPitch, kMaxCameraPitch),
      initialRange
    ));
    notifyCameraChange();
  }, [notifyCameraChange, orbitCamera, viewer]);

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

    cancelZoom();
    if (cameraMode === "panning") {
      forgetOrbitPoint();
      return getCameraState(viewer);
    }
    const state = getCameraState(viewer, orbitPoint.current ?? undefined);
    if (state) orbitPoint.current = state.target;
    return state;
  }, [cameraMode, cancelZoom, forgetOrbitPoint, viewer]);

  useCesiumDragEvents(viewer, handleDrag, handleDragStart);

  // The remembered point is at the exaggerated ground height, so a new exaggeration invalidates it.
  useEffect(() => {
    forgetOrbitPoint();
  }, [forgetOrbitPoint, verticalExaggeration]);

  // Cesium's own zoom takes over from the app's: it forgets the orbit point and stops a button zoom.
  useEffect(() => {
    if (!viewer) return;

    const handleCesiumZoomStart = () => {
      forgetOrbitPoint();
      cancelZoom();
      updateMaxDistance();
    };
    const handler = new ScreenSpaceEventHandler(viewer.scene.canvas);
    kCesiumZoomInputs.forEach(({ start }) => handler.setInputAction(handleCesiumZoomStart, start));
    return () => {
      handler.destroy();
    };
  }, [cancelZoom, forgetOrbitPoint, updateMaxDistance, viewer]);

  // What the zoom limits are measured against: the distance to the ground at screen center (undefined
  // when the center ray misses the globe), the camera's height, and how close the camera may come to
  // that ground.
  const measureZoom = useCallback((widget: CesiumWidget) => {
    const { camera } = widget;
    const { point } = pickScreenCenter(widget);
    const lookPointDistance = point ? Cartesian3.distance(point, camera.positionWC) : undefined;
    const unitPosition = Cartesian3.normalize(camera.positionWC, scratchUnitPosition);
    const minLookPointDistance =
      lookPointLimit(kMinDistanceAboveTerrain, Cartesian3.dot(unitPosition, camera.directionWC));
    return { lookPointDistance, cameraHeight: camera.positionCartographic.height, minLookPointDistance };
  }, []);

  // Moves the camera for one frame of the zoom animation, checking the limits again for this frame.
  // Only a frame that moves the camera forgets the orbit point.
  const stepZoom = useCallback(() => {
    const animation = zoomAnimation.current;
    if (!viewer || !animation) return;

    const { camera, scene } = viewer;
    const now = performance.now();
    const requested = easedPortion(animation.remaining, now - animation.lastTime);
    if (requested <= 0) return;

    const { lookPointDistance, cameraHeight, minLookPointDistance } = measureZoom(viewer);
    let travel: number;
    if (animation.direction === "in") {
      const { globe } = scene;
      // the camera's height above the ground beneath it after moving `t` forward
      const clearanceAt = (t: number) => {
        const position = Cartesian3.multiplyByScalar(camera.directionWC, t, scratchZoomPosition);
        Cartesian3.add(camera.positionWC, position, position);
        const cartographic = globe.ellipsoid.cartesianToCartographic(position);
        const groundHeight = cartographic && globe.getHeight(cartographic);
        return groundHeight === undefined ? undefined : cartographic.height - groundHeight;
      };
      travel = limitZoomInStep({
        requestedStep: requested, lookPointDistance, minLookPointDistance, clearanceAt,
        minClearance: kMinDistanceAboveTerrain
      });
      if (travel > 0) {
        forgetOrbitPoint();
        camera.moveForward(travel);
      }
    }
    else {
      travel = limitZoomOutStep({
        requestedStep: requested, lookPointDistance, cameraHeight, maxDistance: maxDistance.current
      });
      if (travel > 0) {
        forgetOrbitPoint();
        camera.moveBackward(travel);
      }
    }
    notifyCameraChange();

    animation.remaining -= requested;
    animation.lastTime = now;
    // A shortened step means the camera reached a limit or ground of unknown height.
    if (travel < requested || animation.remaining <= 0) cancelZoom();
  }, [cancelZoom, forgetOrbitPoint, measureZoom, notifyCameraChange, viewer]);

  // A click adds a step to the running animation if it goes the same way, and otherwise starts a new
  // one. Steps count the travel still pending, so fast clicks can't overshoot.
  const zoom = useCallback((direction: ZoomDirection) => {
    if (!viewer) return;

    updateMaxDistance();
    const { lookPointDistance, cameraHeight, minLookPointDistance } = measureZoom(viewer);
    const distance = lookPointDistance ?? cameraHeight;
    const running = zoomAnimation.current?.direction === direction ? zoomAnimation.current : null;
    const pending = running?.remaining ?? 0;
    const step = direction === "in"
      ? zoomClickStep({ available: distance - pending - minLookPointDistance })
      : Math.min(zoomClickStep({ available: distance + pending }),
                 Math.max(0, maxDistance.current - distance - pending));

    if (!running) cancelZoom();
    if (step <= 0) return;
    if (running) {
      running.remaining += step;
      return;
    }
    zoomAnimation.current = { direction, remaining: step, lastTime: performance.now() };
    // preUpdate runs before Cesium checks for camera changes, so each move is drawn in the frame that makes it.
    removeZoomListener.current = viewer.scene.preUpdate.addEventListener(stepZoom);
  }, [cancelZoom, measureZoom, stepZoom, updateMaxDistance, viewer]);

  const zoomIn = useCallback(() => zoom("in"), [zoom]);
  const zoomOut = useCallback(() => zoom("out"), [zoom]);

  // Stop a running zoom when the viewer changes or goes away.
  useEffect(() => {
    return () => cancelZoom();
  }, [cancelZoom, viewer]);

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
      controller.zoomEventTypes = kCesiumZoomInputs.map(({ input }) => input);
      controller.minimumZoomDistance = kMinDistanceAboveTerrain;
    }
  }, [setDefaultCameraView, viewer]);

  return {
    cameraMode, isAnimating: !!animationInterval.current, animateToCameraPitch,
    listenToCameraChange, setCameraMode, setDefaultCameraView, zoomIn, zoomOut
  };
}
