import {
  Cartesian2, Cartesian3, Cartographic, Event as CesiumEvent, Ellipsoid, HeadingPitchRange, Math as CSMath, Matrix4,
  PerspectiveFrustum, Rectangle
} from "@cesium/core";
import { CameraEventType, CesiumWidget, ScreenSpaceEventType } from "@cesium/engine";
import { act, render } from "@testing-library/react";
import React from "react";
import { LavaCameraView, uiStore } from "../../stores/ui-store";
import { useCameraControls } from "./use-camera-controls";

jest.mock("../../stores/ui-store", () => ({
  uiStore: { verticalExaggeration: 1, setTempVerticalExaggeration: jest.fn() }
}));

// Jest can't load all of @cesium/engine, so this gives the hooks only what they use from it: the real
// event-type enums, and a ScreenSpaceEventHandler that lets a test send the inputs the hooks listen for.
type InputAction = (event?: unknown) => void;
const mockHandlers = new Set<{ actions: Map<number, InputAction> }>();
jest.mock("@cesium/engine", () => {
  class ScreenSpaceEventHandler {
    actions = new Map<number, InputAction>();
    constructor() { mockHandlers.add(this); }
    setInputAction(action: InputAction, type: number) { this.actions.set(type, action); }
    destroy() { mockHandlers.delete(this); }
  }
  return {
    CameraEventType: jest.requireActual("@cesium/engine/Source/Scene/CameraEventType.js").default,
    ScreenSpaceEventType: jest.requireActual("@cesium/engine/Source/Core/ScreenSpaceEventType.js").default,
    ScreenSpaceEventHandler
  };
});

function fire(type: number, event?: unknown) {
  act(() => {
    mockHandlers.forEach(handler => handler.actions.get(type)?.(event));
  });
}

const groundA = Cartesian3.fromDegrees(-155.45, 19.4, 3000);
const groundB = Cartesian3.fromDegrees(-155.3, 19.5, 2000);

// A viewer whose screen center picks `ground`, and which records where the app aims the camera and
// each look-at call. Unless a test sets `groundHeight`, the ground has no known height, so the app never
// raises the camera. `fitHeight` is the height from which the camera sees all of a rectangle.
function makeViewer() {
  const position = Cartesian3.fromDegrees(-155.45, 18.9, 60000);
  const lookAtTargets: Cartesian3[] = [];
  const lookAtOffsets: HeadingPitchRange[] = [];
  const lookAtCalls: string[] = [];
  const state = {
    ground: groundA,
    groundHeight: (_cartographic: Cartographic): number | undefined => undefined,
    fitHeight: 120000
  };
  const camera = {
    positionWC: position,
    positionCartographic: Cartographic.fromCartesian(position),
    directionWC: Cartesian3.normalize(Cartesian3.subtract(groundA, position, new Cartesian3()), new Cartesian3()),
    changed: new CesiumEvent(),
    // a map 600 wide and 800 high
    frustum: new PerspectiveFrustum({ fov: CSMath.toRadians(60), aspectRatio: 0.75 }),
    getPickRay: () => ({}),
    getRectangleCameraCoordinates: (rectangle: Rectangle) => {
      const center = Rectangle.center(rectangle);
      return Cartesian3.fromRadians(center.longitude, center.latitude, state.fitHeight);
    },
    lookAt: (target: Cartesian3, offset: HeadingPitchRange) => {
      lookAtTargets.push(target);
      lookAtOffsets.push(offset);
      lookAtCalls.push("lookAt");
    },
    lookAtTransform: (transform: Matrix4) => {
      lookAtCalls.push(Matrix4.equals(transform, Matrix4.IDENTITY) ? "release" : "transform");
    },
    setView: () => undefined,
    moveForward: jest.fn(),
    moveBackward: jest.fn(),
    moveRight: () => undefined,
    moveUp: () => undefined
  };
  const scene = {
    canvas: { clientWidth: 600, clientHeight: 800 },
    globe: {
      pick: () => state.ground,
      getHeight: (cartographic: Cartographic) => state.groundHeight(cartographic),
      ellipsoid: Ellipsoid.WGS84
    },
    preUpdate: new CesiumEvent(),
    screenSpaceCameraController: {} as { zoomEventTypes?: CameraEventType[]; maximumZoomDistance?: number }
  };
  const viewer = { camera, scene } as unknown as CesiumWidget;
  return { viewer, camera, scene, state, lookAtTargets, lookAtOffsets, lookAtCalls };
}

type CameraControls = ReturnType<typeof useCameraControls>;

interface ITestProps {
  viewer: CesiumWidget;
  initialCameraView: LavaCameraView;
  verticalExaggeration: number;
  onRender: (controls: CameraControls) => void;
}

function TestCameraControls({ onRender, ...props }: ITestProps) {
  const controls = useCameraControls(props);
  onRender(controls);
  return null;
}

function setup({ initialCameraView = "topDown", fitHeight }: { initialCameraView?: LavaCameraView; fitHeight?: number } = {}) {
  const fake = makeViewer();
  if (fitHeight != null) fake.state.fitHeight = fitHeight;
  let controls!: CameraControls;
  const props: ITestProps = {
    viewer: fake.viewer, initialCameraView, verticalExaggeration: 1, onRender: c => { controls = c; }
  };
  const { rerender } = render(<TestCameraControls {...props} />);
  const update = (changes: Partial<ITestProps>) => {
    Object.assign(props, changes);
    rerender(<TestCameraControls {...props} />);
  };
  const setExaggeration = (verticalExaggeration: number) => update({ verticalExaggeration });
  const setInitialCameraView = (view: LavaCameraView) => update({ initialCameraView: view });
  const lastLookAt = () => ({
    target: Cartographic.fromCartesian(fake.lookAtTargets[fake.lookAtTargets.length - 1]),
    offset: fake.lookAtOffsets[fake.lookAtOffsets.length - 1]
  });
  return { ...fake, controls: () => controls, lastLookAt, setExaggeration, setInitialCameraView };
}

// A short drag from screen center. Returns the point the camera was aimed at, for a tilt drag.
function drag(fake: ReturnType<typeof makeViewer>) {
  const start = new Cartesian2(300, 400);
  fire(ScreenSpaceEventType.LEFT_DOWN, { position: start });
  fire(ScreenSpaceEventType.MOUSE_MOVE, { startPosition: start, endPosition: new Cartesian2(300, 410) });
  fire(ScreenSpaceEventType.LEFT_UP);
  return fake.lookAtTargets[fake.lookAtTargets.length - 1];
}

afterEach(() => {
  jest.restoreAllMocks();
});

// Runs one long frame of a zoom animation, long enough to finish the click's travel.
function runZoom(s: ReturnType<typeof setup>, direction: "in" | "out") {
  const now = jest.spyOn(performance, "now").mockReturnValue(1000);
  act(() => (direction === "in" ? s.controls().zoomIn() : s.controls().zoomOut()));
  now.mockReturnValue(11000);
  act(() => { s.scene.preUpdate.raiseEvent(); });
  now.mockRestore();
}

describe("useCameraControls default view", () => {
  // The island's middle is at (-155.44, 19.59). From the fit height of 120 km, the 600 x 800 map shows ground
  // 51.96 km to each side and 69.28 km up and down, so the view looks 0.042 x 51.96 km west and 0.026 x 69.28 km
  // south of the middle.
  const topDownView = { longitude: -155.4608, latitude: 19.5738, heading: 0, pitch: -89.9, range: 120000 };
  const tiltedView = { longitude: -155.45, latitude: 19.4, heading: 0, pitch: -50, range: 130000 };
  const round = (value: number, places: number) => Number(value.toFixed(places));

  // where the app last aimed the camera, in degrees and meters
  function view(s: ReturnType<typeof setup>) {
    const { target, offset } = s.lastLookAt();
    return {
      longitude: round(CSMath.toDegrees(target.longitude), 4),
      latitude: round(CSMath.toDegrees(target.latitude), 4),
      heading: offset.heading,
      pitch: round(CSMath.toDegrees(offset.pitch), 1),
      range: round(offset.range, 0)
    };
  }

  it("starts looking straight down at the whole island", () => {
    const s = setup();
    expect(view(s)).toEqual(topDownView);
  });

  it("starts tilted when the author chooses the tilted view", () => {
    const s = setup({ initialCameraView: "tilted" });
    expect(view(s)).toEqual(tiltedView);
  });

  it("returns to the chosen view from the Home button", () => {
    const s = setup();
    act(() => s.controls().setCameraMode("pitch"));
    drag(s);
    act(() => s.controls().setDefaultCameraView());
    expect(view(s)).toEqual(topDownView);
  });

  it("moves to the other view when the author changes the setting", () => {
    const s = setup();
    s.setInitialCameraView("tilted");
    expect(view(s)).toEqual(tiltedView);
    s.setInitialCameraView("topDown");
    expect(view(s)).toEqual(topDownView);
  });

  it("shifts the island by a share of the map's width, so a narrow map doesn't cut it off", () => {
    const s = setup({ fitHeight: 400000 });
    s.camera.frustum.aspectRatio = 0.3;
    act(() => s.controls().setDefaultCameraView());
    // The map shows 2 x 400 km x tan(30) x 0.3 = 139 km across, about the width of the island's rectangle.
    // The island's east margin is 0.05 degrees, and the shift is less.
    const shift = -155.44 - CSMath.toDegrees(s.lastLookAt().target.longitude);
    expect(shift).toBeGreaterThan(0.02);
    expect(shift).toBeLessThan(0.05);
  });

  it("measures the shift from the map's height and width when the map is wider than it is high", () => {
    const s = setup();
    // A 1200 x 800 map: the 60 degree field of view is now across its width, so from 120 km it shows ground
    // 69.28 km to each side and 46.19 km up and down.
    s.camera.frustum.aspectRatio = 1.5;
    act(() => s.controls().setDefaultCameraView());
    expect(view(s)).toEqual({ ...topDownView, longitude: -155.4677, latitude: 19.5792 });
  });

  it("looks at the island's middle when the camera has no perspective view to measure", () => {
    const s = setup();
    (s.camera as { frustum: unknown }).frustum = {};
    act(() => s.controls().setDefaultCameraView());
    expect(view(s)).toEqual({ ...topDownView, longitude: -155.44, latitude: 19.59 });
  });

  it("leaves the camera alone when something other than the setting changes", () => {
    const s = setup();
    const looks = s.lookAtTargets.length;
    s.setExaggeration(2);
    s.setExaggeration(1);
    expect(s.lookAtTargets.length).toBe(looks);
  });

  describe("during a Ruler animation", () => {
    const setExaggeration = jest.mocked(uiStore.setTempVerticalExaggeration);
    const store = uiStore as { verticalExaggeration: number };

    // The stored exaggeration is 3 and the Ruler's is 1, so the animation passes through values between them.
    beforeEach(() => {
      jest.useFakeTimers();
      store.verticalExaggeration = 3;
    });
    afterEach(() => {
      jest.useRealTimers();
      store.verticalExaggeration = 1;
    });

    it("stops the animation, which would otherwise move the camera back", () => {
      const s = setup({ initialCameraView: "tilted" });
      act(() => s.controls().animateToCameraPitch(CSMath.toRadians(-89.9), 1, true));
      act(() => { jest.advanceTimersByTime(100); });
      act(() => s.controls().setDefaultCameraView());
      const looks = s.lookAtTargets.length;
      act(() => { jest.advanceTimersByTime(2000); });
      expect(s.lookAtTargets.length).toBe(looks);
      expect(view(s)).toEqual(tiltedView);
    });

    it("leaves the exaggeration flattened when the Ruler was being entered", () => {
      const s = setup();
      act(() => s.controls().animateToCameraPitch(CSMath.toRadians(-89.9), 1, true));
      act(() => { jest.advanceTimersByTime(100); });
      expect(setExaggeration.mock.lastCall?.[0]).toBeGreaterThan(1);
      act(() => s.controls().setDefaultCameraView());
      expect(setExaggeration).toHaveBeenLastCalledWith(1);
    });

    it("restores the stored exaggeration when the Ruler was being left", () => {
      const s = setup();
      store.verticalExaggeration = 1;
      act(() => s.controls().animateToCameraPitch(CSMath.toRadians(-50), 3, false));
      act(() => { jest.advanceTimersByTime(100); });
      expect(setExaggeration.mock.lastCall?.[0]).toBeLessThan(3);
      act(() => s.controls().setDefaultCameraView());
      expect(setExaggeration).toHaveBeenLastCalledWith(undefined);
    });
  });

  it("keeps the zoom-out limit above a camera that is already beyond it", () => {
    const s = setup({ fitHeight: 180000 });
    // The map changes to a shape that needs less height while the camera is still 170 km up.
    s.camera.positionCartographic.height = 170000;
    s.state.fitHeight = 120000;
    fire(ScreenSpaceEventType.WHEEL, -100);
    expect(s.scene.screenSpaceCameraController.maximumZoomDistance).toBe(170000);
  });

  it("recomputes the zoom-out limit when a zoom starts", () => {
    const s = setup();
    expect(s.scene.screenSpaceCameraController.maximumZoomDistance).toBe(140000);
    // a narrower map needs more height to fit the island
    s.state.fitHeight = 180000;
    act(() => s.controls().zoomOut());
    expect(s.scene.screenSpaceCameraController.maximumZoomDistance).toBeCloseTo(180000, 3);
    s.state.fitHeight = 200000;
    fire(ScreenSpaceEventType.WHEEL, -100);
    expect(s.scene.screenSpaceCameraController.maximumZoomDistance).toBeCloseTo(200000, 3);
  });

  it("lets the user zoom back out to a top-down view that is beyond the usual limit", () => {
    const s = setup({ fitHeight: 180000 });
    expect(s.scene.screenSpaceCameraController.maximumZoomDistance).toBeCloseTo(180000, 3);
    // ground at screen center about 131 km away
    const ground = Cartesian3.fromDegrees(-155.45, 19.95, 0);
    s.state.ground = ground;
    runZoom(s, "out");
    const lookPointDistance = Cartesian3.distance(ground, s.camera.positionWC);
    expect(s.camera.moveBackward.mock.calls[0][0]).toBeCloseTo(0.2 * lookPointDistance, 3);

    s.setInitialCameraView("tilted");
    expect(s.scene.screenSpaceCameraController.maximumZoomDistance).toBe(140000);
  });
});

describe("useCameraControls orbit point", () => {
  function tiltSetup() {
    const s = setup();
    act(() => s.controls().setCameraMode("pitch"));
    return s;
  }

  it("turns later tilt drags around the point the first one picked", () => {
    const s = tiltSetup();
    expect(drag(s)).toBe(groundA);
    s.state.ground = groundB;
    expect(drag(s)).toBe(groundA);
  });

  it.each<[string, (s: ReturnType<typeof setup>) => void]>([
    ["a right-drag zoom", () => fire(ScreenSpaceEventType.RIGHT_DOWN)],
    ["a wheel zoom", () => fire(ScreenSpaceEventType.WHEEL, 100)],
    ["a pinch zoom", () => fire(ScreenSpaceEventType.PINCH_START)],
    ["a + click", s => {
      s.state.groundHeight = () => 0;
      runZoom(s, "in");
    }],
    ["the Home button", s => act(() => s.controls().setDefaultCameraView())],
    ["a change of exaggeration", s => s.setExaggeration(2)],
    ["a pan", s => {
      act(() => s.controls().setCameraMode("panning"));
      drag(s);
      act(() => s.controls().setCameraMode("pitch"));
    }]
  ])("picks the ground at screen center again after %s", (_name, trigger) => {
    const s = tiltSetup();
    expect(drag(s)).toBe(groundA);
    s.state.ground = groundB;
    trigger(s);
    expect(drag(s)).toBe(groundB);
  });

  it("keeps the point when a click can't zoom", () => {
    const s = tiltSetup();
    expect(drag(s)).toBe(groundA);
    // ground at screen center beyond the zoom-out limit
    s.state.ground = Cartesian3.fromDegrees(-155.45, 20.4, 0);
    act(() => s.controls().zoomOut());
    expect(s.scene.preUpdate.numberOfListeners).toBe(0);
    expect(drag(s)).toBe(groundA);
  });

  it("keeps the point when a zoom ends without moving", () => {
    const s = tiltSetup();
    expect(drag(s)).toBe(groundA);
    s.state.ground = groundB;
    // the ground ahead has no known height, so the first frame can't move
    runZoom(s, "in");
    expect(s.camera.moveForward).not.toHaveBeenCalled();
    expect(drag(s)).toBe(groundA);
  });

  it("clears the look-at transform after each look-at", () => {
    const s = tiltSetup();
    drag(s);
    act(() => s.controls().setDefaultCameraView());
    expect(s.lookAtCalls.length).toBeGreaterThanOrEqual(4);
    expect(s.lookAtCalls.join(",")).toMatch(/^(lookAt,release,?)+$/);
  });

  it("lets Cesium zoom only on inputs that forget the point", () => {
    const s = setup();
    expect(s.scene.screenSpaceCameraController.zoomEventTypes)
      .toEqual([CameraEventType.RIGHT_DRAG, CameraEventType.WHEEL, CameraEventType.PINCH]);
  });
});

describe("useCameraControls button zoom", () => {
  it.each<[string, () => void]>([
    ["a right-drag zoom", () => fire(ScreenSpaceEventType.RIGHT_DOWN)],
    ["a wheel zoom", () => fire(ScreenSpaceEventType.WHEEL, 100)],
    ["a pinch zoom", () => fire(ScreenSpaceEventType.PINCH_START)],
    ["a drag", () => fire(ScreenSpaceEventType.LEFT_DOWN, { position: new Cartesian2(300, 400) })]
  ])("stops when %s starts", (_name, trigger) => {
    const s = setup();
    act(() => s.controls().zoomIn());
    expect(s.scene.preUpdate.numberOfListeners).toBe(1);
    trigger();
    expect(s.scene.preUpdate.numberOfListeners).toBe(0);
  });

  it("ends without moving when the ground ahead has no known height", () => {
    const now = jest.spyOn(performance, "now").mockReturnValue(1000);
    const s = setup();
    act(() => s.controls().zoomIn());
    now.mockReturnValue(1016);
    act(() => { s.scene.preUpdate.raiseEvent(); });
    expect(s.camera.moveForward).not.toHaveBeenCalled();
    expect(s.scene.preUpdate.numberOfListeners).toBe(0);
  });

  it("stops above the ground where the camera ends up, not the ground it starts over", () => {
    const s = setup();
    // Sea level under the camera; a high plateau a few kilometers ahead, which the step would reach.
    const plateauHeight = 51500;
    s.state.groundHeight = c => c.latitude > CSMath.toRadians(18.93) ? plateauHeight : 0;
    runZoom(s, "in");

    expect(s.camera.moveForward).toHaveBeenCalledTimes(1);
    const travel = s.camera.moveForward.mock.calls[0][0];
    const end = Cartesian3.add(s.camera.positionWC,
      Cartesian3.multiplyByScalar(s.camera.directionWC, travel, new Cartesian3()), new Cartesian3());
    const endCartographic = Cartographic.fromCartesian(end);
    expect(endCartographic.latitude).toBeGreaterThan(CSMath.toRadians(18.93));
    const clearance = endCartographic.height - plateauHeight;
    expect(clearance).toBeGreaterThanOrEqual(1000);
    expect(clearance).toBeLessThan(1010);
  });

  it("stops zooming out at the limit measured along the line of sight", () => {
    const s = setup();
    // ground at screen center 135 km away, while the camera is only 60 km up
    const ground = Cartesian3.fromDegrees(-155.45, 19.95, 0);
    s.state.ground = ground;
    const lookPointDistance = Cartesian3.distance(ground, s.camera.positionWC);
    expect(lookPointDistance).toBeGreaterThan(130000);
    expect(lookPointDistance).toBeLessThan(140000);
    runZoom(s, "out");

    expect(s.camera.moveBackward).toHaveBeenCalledTimes(1);
    expect(s.camera.moveBackward.mock.calls[0][0]).toBeCloseTo(140000 - lookPointDistance, 3);
  });
});
