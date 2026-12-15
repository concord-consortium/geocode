import { Cartesian2, Cartesian3, Cartographic, Event as CesiumEvent, Ellipsoid } from "@cesium/core";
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

// A viewer whose screen center picks `ground`, and which records where the app aims the camera. The
// ground beneath the camera has no known height, so the app never raises the camera.
function makeViewer() {
  const position = Cartesian3.fromDegrees(-155.45, 18.9, 60000);
  const lookAtTargets: Cartesian3[] = [];
  const state = { ground: groundA };
  const camera = {
    positionWC: position,
    positionCartographic: Cartographic.fromCartesian(position),
    directionWC: Cartesian3.normalize(Cartesian3.subtract(groundA, position, new Cartesian3()), new Cartesian3()),
    changed: new CesiumEvent(),
    getPickRay: () => ({}),
    lookAt: (target: Cartesian3) => { lookAtTargets.push(target); },
    lookAtTransform: () => undefined,
    setView: () => undefined,
    moveForward: jest.fn(),
    moveBackward: jest.fn(),
    moveRight: () => undefined,
    moveUp: () => undefined
  };
  const scene = {
    canvas: { clientWidth: 600, clientHeight: 800 },
    globe: { pick: () => state.ground, getHeight: () => undefined, ellipsoid: Ellipsoid.WGS84 },
    preUpdate: new CesiumEvent(),
    screenSpaceCameraController: {} as { zoomEventTypes?: CameraEventType[] }
  };
  const viewer = { camera, scene } as unknown as CesiumWidget;
  return { viewer, camera, scene, state, lookAtTargets };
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
    ["a + click", s => act(() => s.controls().zoomIn())],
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
});
