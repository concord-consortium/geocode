import {
  Cartesian2, Cartesian3, Cartographic, Event as CesiumEvent, Ellipsoid, Math as CSMath, Matrix4
} from "@cesium/core";
import { CameraEventType, CesiumWidget, ScreenSpaceEventType } from "@cesium/engine";
import { act, render } from "@testing-library/react";
import React from "react";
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
// raises the camera.
function makeViewer() {
  const position = Cartesian3.fromDegrees(-155.45, 18.9, 60000);
  const lookAtTargets: Cartesian3[] = [];
  const lookAtCalls: string[] = [];
  const state = {
    ground: groundA,
    groundHeight: (_cartographic: Cartographic): number | undefined => undefined
  };
  const camera = {
    positionWC: position,
    positionCartographic: Cartographic.fromCartesian(position),
    directionWC: Cartesian3.normalize(Cartesian3.subtract(groundA, position, new Cartesian3()), new Cartesian3()),
    changed: new CesiumEvent(),
    getPickRay: () => ({}),
    lookAt: (target: Cartesian3) => { lookAtTargets.push(target); lookAtCalls.push("lookAt"); },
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
    screenSpaceCameraController: {} as { zoomEventTypes?: CameraEventType[] }
  };
  const viewer = { camera, scene } as unknown as CesiumWidget;
  return { viewer, camera, scene, state, lookAtTargets, lookAtCalls };
}

type CameraControls = ReturnType<typeof useCameraControls>;

function TestCameraControls(props: {
  viewer: CesiumWidget; verticalExaggeration: number; onRender: (controls: CameraControls) => void
}) {
  const controls = useCameraControls({ viewer: props.viewer, verticalExaggeration: props.verticalExaggeration, disabled: false });
  props.onRender(controls);
  return null;
}

function setup() {
  const fake = makeViewer();
  let controls!: CameraControls;
  const onRender = (c: CameraControls) => { controls = c; };
  const { rerender } = render(
    <TestCameraControls viewer={fake.viewer} verticalExaggeration={1} onRender={onRender} />
  );
  const setExaggeration = (verticalExaggeration: number) => rerender(
    <TestCameraControls viewer={fake.viewer} verticalExaggeration={verticalExaggeration} onRender={onRender} />
  );
  return { ...fake, controls: () => controls, setExaggeration };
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
