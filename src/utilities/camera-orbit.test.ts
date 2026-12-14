import { Cartesian3, Ellipsoid, Math as CSMath } from "@cesium/core";
import { getOrbitAngles, raiseOrbitPosition } from "./camera-orbit";

const ellipsoid = Ellipsoid.WGS84;
const target = Cartesian3.fromDegrees(-155.3, 19.4, 1000);

// The point `east`, `north` and `up` meters from `point` along its local east/north/up axes.
function offsetFrom(point: Cartesian3, east: number, north: number, up: number) {
  const upAxis = ellipsoid.geodeticSurfaceNormal(point, new Cartesian3());
  const eastAxis = Cartesian3.normalize(Cartesian3.cross(Cartesian3.UNIT_Z, upAxis, new Cartesian3()), new Cartesian3());
  const northAxis = Cartesian3.cross(upAxis, eastAxis, new Cartesian3());
  const result = Cartesian3.clone(point);
  Cartesian3.add(result, Cartesian3.multiplyByScalar(eastAxis, east, new Cartesian3()), result);
  Cartesian3.add(result, Cartesian3.multiplyByScalar(northAxis, north, new Cartesian3()), result);
  Cartesian3.add(result, Cartesian3.multiplyByScalar(upAxis, up, new Cartesian3()), result);
  return result;
}

function heightOf(position: Cartesian3) {
  return ellipsoid.cartesianToCartographic(position).height;
}

describe("getOrbitAngles", () => {
  it("finds a camera south of and above the target looking north and 45° down", () => {
    const a = getOrbitAngles(target, offsetFrom(target, 0, -1000, 1000));
    // a heading just below 2π is also north
    expect(CSMath.zeroToTwoPi(a.heading + 0.5) - 0.5).toBeCloseTo(0, 6);
    expect(a.pitch).toBeCloseTo(-Math.PI / 4, 6);
    expect(a.range).toBeCloseTo(Math.SQRT2 * 1000, 3);
  });

  it("finds a camera west of the target looking east and 30° down", () => {
    const a = getOrbitAngles(target, offsetFrom(target, -1000 * Math.cos(Math.PI / 6), 0, 1000 * Math.sin(Math.PI / 6)));
    expect(a.heading).toBeCloseTo(Math.PI / 2, 6);
    expect(a.pitch).toBeCloseTo(-Math.PI / 6, 6);
    expect(a.range).toBeCloseTo(1000, 3);
  });
});

describe("raiseOrbitPosition", () => {
  // A camera 1000 m south of the target, at 3000 m above the ellipsoid.
  const southOf = (height: number) => {
    const p = offsetFrom(target, 0, -1000, 0);
    const c = ellipsoid.cartesianToCartographic(p);
    return Cartesian3.fromRadians(c.longitude, c.latitude, height);
  };

  it("returns undefined when the camera is above the floor", () => {
    expect(raiseOrbitPosition({ target, position: southOf(3000), groundHeight: 1500, minClearance: 1000 }))
      .toBeUndefined();
  });

  it("returns undefined when the ground height is unknown", () => {
    expect(raiseOrbitPosition({ target, position: southOf(1700), groundHeight: undefined, minClearance: 1000 }))
      .toBeUndefined();
  });

  it("raises the camera to the floor at the same longitude and latitude", () => {
    const position = southOf(1700);
    const pose = raiseOrbitPosition({ target, position, groundHeight: 1500, minClearance: 1000 });
    expect(pose).toBeDefined();
    const before = ellipsoid.cartesianToCartographic(position);
    const after = ellipsoid.cartesianToCartographic(pose!.position);
    expect(after.height).toBeCloseTo(2500, 2);
    expect(after.longitude).toBeCloseTo(before.longitude, 12);
    expect(after.latitude).toBeCloseTo(before.latitude, 12);
  });

  it("aims the camera at the target", () => {
    const pose = raiseOrbitPosition({ target, position: southOf(1700), groundHeight: 1500, minClearance: 1000 })!;
    const toTarget = Cartesian3.normalize(Cartesian3.subtract(target, pose.position, new Cartesian3()), new Cartesian3());
    expect(Cartesian3.dot(pose.direction, toTarget)).toBeCloseTo(1, 9);
  });

  it("keeps the heading and adds no roll", () => {
    // a camera off to the southwest, so the heading isn't a special case
    const p = offsetFrom(target, -700, -1200, 0);
    const c = ellipsoid.cartesianToCartographic(p);
    const position = Cartesian3.fromRadians(c.longitude, c.latitude, 1600);
    const pose = raiseOrbitPosition({ target, position, groundHeight: 1400, minClearance: 1000 })!;
    expect(heightOf(pose.position)).toBeCloseTo(2400, 2);

    // Raising straight up follows the surface normal beneath the camera, which isn't quite parallel to the
    // one at the target, so the heading moves by well under a thousandth of a degree.
    expect(getOrbitAngles(target, pose.position).heading).toBeCloseTo(getOrbitAngles(target, position).heading, 6);

    const normal = ellipsoid.geodeticSurfaceNormal(pose.position, new Cartesian3());
    const right = Cartesian3.cross(pose.direction, normal, new Cartesian3());
    expect(Cartesian3.dot(pose.up, pose.direction)).toBeCloseTo(0, 9);
    expect(Cartesian3.dot(pose.up, right)).toBeCloseTo(0, 9);
    expect(Cartesian3.dot(pose.up, normal)).toBeGreaterThan(0);
    expect(Cartesian3.magnitude(pose.up)).toBeCloseTo(1, 9);
  });

  it("handles a camera almost straight above the target (pitch -89.9°)", () => {
    const pitch = CSMath.toRadians(89.9);
    const position = offsetFrom(target, 0, -2000 * Math.cos(pitch), 2000 * Math.sin(pitch));
    const pose = raiseOrbitPosition({ target, position, groundHeight: heightOf(position) - 500, minClearance: 1000 })!;
    expect(pose).toBeDefined();
    for (const v of [pose.position, pose.direction, pose.up]) {
      expect(Number.isFinite(v.x) && Number.isFinite(v.y) && Number.isFinite(v.z)).toBe(true);
    }
    // still facing north (not flipped) with the up vector pointing away from the ground
    expect(CSMath.zeroToTwoPi(getOrbitAngles(target, pose.position).heading + 0.5) - 0.5).toBeCloseTo(0, 6);
    expect(Cartesian3.dot(pose.up, ellipsoid.geodeticSurfaceNormal(pose.position, new Cartesian3()))).toBeGreaterThan(0);
  });
});
