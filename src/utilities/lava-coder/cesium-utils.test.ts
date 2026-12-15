import { Cartesian3, HeadingPitchRange, Matrix4 } from "@cesium/core";
import { Camera, CesiumWidget } from "@cesium/engine";
import { getOrbitAngles } from "./camera-orbit";
import { getCameraState, lookAtAndRelease } from "./cesium-utils";

describe("getCameraState", () => {
  // The start view: a camera far to the south of the ground it looks at, so the camera's own
  // east/north/up frame is tilted from the one at that ground.
  const ground = Cartesian3.fromDegrees(-155.45, 19.4, 3000);
  const position = Cartesian3.fromDegrees(-155.45, 18.66, 100000);

  // A viewer whose camera reports its own heading and pitch, which differ from the angles measured at
  // the ground, and whose screen center picks `ground`.
  const viewer = {
    camera: { positionWC: position, heading: 0.3, pitch: -0.9, getPickRay: () => ({}) },
    scene: { canvas: { clientWidth: 600, clientHeight: 800 }, globe: { pick: () => ground } }
  } as unknown as CesiumWidget;

  it("measures the angles of a freshly picked point from that point", () => {
    const state = getCameraState(viewer)!;
    const expected = getOrbitAngles(ground, position);
    expect(state.target).toBe(ground);
    expect(state.initialHeading).toBeCloseTo(expected.heading, 9);
    expect(state.initialPitch).toBeCloseTo(expected.pitch, 9);
    expect(state.initialRange).toBeCloseTo(expected.range, 3);
  });

  it("measures the angles of a remembered point the same way", () => {
    const remembered = Cartesian3.fromDegrees(-155.4, 19.45, 2000);
    const state = getCameraState(viewer, remembered)!;
    const expected = getOrbitAngles(remembered, position);
    expect(state.target).toBe(remembered);
    expect(state.initialHeading).toBeCloseTo(expected.heading, 9);
    expect(state.initialPitch).toBeCloseTo(expected.pitch, 9);
  });
});

describe("lookAtAndRelease", () => {
  it("aims the camera, then clears the look-at transform", () => {
    const calls: unknown[][] = [];
    const camera = {
      lookAt: (...args: unknown[]) => calls.push(["lookAt", ...args]),
      lookAtTransform: (transform: Matrix4) => calls.push(["lookAtTransform", transform])
    } as unknown as Camera;
    const target = Cartesian3.fromDegrees(-155.45, 19.4, 3000);
    const offset = new HeadingPitchRange(0, -0.5, 10000);
    lookAtAndRelease(camera, target, offset);
    expect(calls).toEqual([["lookAt", target, offset], ["lookAtTransform", Matrix4.IDENTITY]]);
  });
});
