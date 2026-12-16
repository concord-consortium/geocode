import { Cartesian3, Ellipsoid, Math as CSMath } from "@cesium/core";

// Heading, pitch and range in the convention of Cesium's HeadingPitchRange for camera.lookAt: heading 0
// is looking north and π/2 looking east; a negative pitch is looking down. Radians and meters.
export interface IOrbitAngles {
  heading: number;
  pitch: number;
  range: number;
}

export interface ICameraPose {
  position: Cartesian3;
  direction: Cartesian3;
  up: Cartesian3;
}

// The heading, pitch and range at which camera.lookAt(target, ...) would put the camera at
// `cameraPosition`, measured in the east/north/up frame at the target.
export function getOrbitAngles(target: Cartesian3, cameraPosition: Cartesian3, ellipsoid = Ellipsoid.WGS84): IOrbitAngles {
  const up = ellipsoid.geodeticSurfaceNormal(target, new Cartesian3());
  const east = Cartesian3.normalize(Cartesian3.cross(Cartesian3.UNIT_Z, up, new Cartesian3()), new Cartesian3());
  const north = Cartesian3.cross(up, east, new Cartesian3());

  const toTarget = Cartesian3.subtract(target, cameraPosition, new Cartesian3());
  const range = Cartesian3.magnitude(toTarget);
  const d = Cartesian3.divideByScalar(toTarget, range, new Cartesian3());

  const heading = CSMath.zeroToTwoPi(Math.atan2(Cartesian3.dot(d, east), Cartesian3.dot(d, north)));
  const pitch = Math.asin(CSMath.clamp(Cartesian3.dot(d, up), -1, 1));
  return { heading, pitch, range };
}

interface IRaiseOrbitPositionArgs {
  target: Cartesian3;
  position: Cartesian3;
  // height of the ground beneath `position`, or undefined when it isn't known
  groundHeight: number | undefined;
  minClearance: number;
  ellipsoid?: Ellipsoid;
}

// When an orbit position is closer to the ground than `minClearance`, returns a pose raised straight up
// to that clearance and aimed at the target, with no roll. Returns undefined when the position is high
// enough, or when the ground height is unknown.
export function raiseOrbitPosition(args: IRaiseOrbitPositionArgs): ICameraPose | undefined {
  const { target, position, groundHeight, minClearance, ellipsoid = Ellipsoid.WGS84 } = args;
  if (groundHeight === undefined) return;

  const cartographic = ellipsoid.cartesianToCartographic(position);
  if (!cartographic || cartographic.height >= groundHeight + minClearance) return;

  cartographic.height = groundHeight + minClearance;
  const raised = ellipsoid.cartographicToCartesian(cartographic, new Cartesian3());

  const direction = Cartesian3.normalize(Cartesian3.subtract(target, raised, new Cartesian3()), new Cartesian3());
  const normal = ellipsoid.geodeticSurfaceNormal(raised, new Cartesian3());
  const right = Cartesian3.normalize(Cartesian3.cross(direction, normal, new Cartesian3()), new Cartesian3());
  const up = Cartesian3.cross(right, direction, new Cartesian3());
  return { position: raised, direction, up };
}
