import {
  easedPortion, limitZoomInStep, limitZoomOutStep, lookPointLimit, zoomClickStep
} from "./camera-zoom";

const toRadians = (degrees: number) => degrees * Math.PI / 180;

describe("lookPointLimit", () => {
  it("scales by how steeply the camera looks", () => {
    expect(lookPointLimit(1000, -Math.sin(toRadians(50)))).toBeCloseTo(766, 0);
  });

  it("is the full distance looking straight down", () => {
    expect(lookPointLimit(1000, -1)).toBe(1000);
  });

  it("is at least a quarter", () => {
    expect(lookPointLimit(1000, -0.1)).toBe(250);
  });
});

describe("zoomClickStep", () => {
  it("is a fraction of the distance available", () => {
    expect(zoomClickStep({ available: 10000 })).toBe(2000);
  });

  it("uses the fraction given", () => {
    expect(zoomClickStep({ available: 10000, fraction: 0.5 })).toBe(5000);
  });

  it("is 0 when the pending travel already uses up the distance", () => {
    expect(zoomClickStep({ available: -50 })).toBe(0);
  });
});

describe("easedPortion", () => {
  it("moves nothing in no time", () => {
    expect(easedPortion(1000, 0)).toBe(0);
  });

  it("moves about 95% in three time constants", () => {
    expect(easedPortion(1000, 240, 80)).toBeCloseTo(950.2, 1);
  });

  it("finishes the last meter", () => {
    // 0.9 m would be left after this frame
    expect(easedPortion(1.1, 16, 80)).toBe(1.1);
  });
});

describe("limitZoomInStep", () => {
  const flat = () => 50000; // far above the floor everywhere
  const base = { minLookPointDistance: 766, minClearance: 1000 };

  it("takes the full step over flat ground far below", () => {
    expect(limitZoomInStep({ ...base, requestedStep: 500, lookPointDistance: 20000, clearanceAt: flat })).toBe(500);
  });

  it("stops at the look-point limit", () => {
    expect(limitZoomInStep({ ...base, requestedStep: 500, lookPointDistance: 1000, clearanceAt: flat }))
      .toBeCloseTo(234, 6);
  });

  it("stops 1000 m above rising ground", () => {
    const t = limitZoomInStep({
      ...base, requestedStep: 2000, lookPointDistance: undefined, clearanceAt: (d: number) => 1500 - 0.5 * d
    });
    expect(t).toBeLessThanOrEqual(1000);
    expect(t).toBeGreaterThan(999);
  });

  it("lets the look-point limit stop it first at a cliff", () => {
    expect(limitZoomInStep({
      ...base, requestedStep: 500, lookPointDistance: 1200, minLookPointDistance: 1000, clearanceAt: flat
    })).toBeCloseTo(200, 6);
  });

  it("doesn't move when already below the floor", () => {
    expect(limitZoomInStep({ ...base, requestedStep: 500, lookPointDistance: 20000, clearanceAt: () => 900 })).toBe(0);
  });

  it("doesn't move from below the floor into a dip ahead", () => {
    const dipAhead = (d: number) => d > 200 && d < 300 ? 1200 : 900;
    expect(limitZoomInStep({ ...base, requestedStep: 500, lookPointDistance: 20000, clearanceAt: dipAhead })).toBe(0);
  });

  it("doesn't move when the height is unknown", () => {
    expect(limitZoomInStep({ ...base, requestedStep: 500, lookPointDistance: 20000, clearanceAt: () => undefined }))
      .toBe(0);
  });

  it("doesn't move into ground of unknown height", () => {
    const t = limitZoomInStep({
      ...base, requestedStep: 500, lookPointDistance: undefined, clearanceAt: (d: number) => d > 100 ? undefined : 5000
    });
    expect(t).toBeGreaterThan(99);
    expect(t).toBeLessThanOrEqual(100);
  });

  it("applies only the ground limit when the center ray misses", () => {
    expect(limitZoomInStep({ ...base, requestedStep: 500, lookPointDistance: undefined, clearanceAt: flat })).toBe(500);
  });

  it("returns 0 for a zero or negative step", () => {
    expect(limitZoomInStep({ ...base, requestedStep: 0, lookPointDistance: 20000, clearanceAt: flat })).toBe(0);
    expect(limitZoomInStep({ ...base, requestedStep: -10, lookPointDistance: 20000, clearanceAt: flat })).toBe(0);
  });
});

describe("limitZoomOutStep", () => {
  const base = { cameraHeight: 50000, maxDistance: 140000 };

  it("takes the full step below the ceiling", () => {
    expect(limitZoomOutStep({ ...base, requestedStep: 5000, lookPointDistance: 100000 })).toBe(5000);
  });

  it("stops at the ceiling", () => {
    expect(limitZoomOutStep({ ...base, requestedStep: 5000, lookPointDistance: 138000 })).toBe(2000);
  });

  it("doesn't move when already beyond the ceiling", () => {
    expect(limitZoomOutStep({ ...base, requestedStep: 5000, lookPointDistance: 150000 })).toBe(0);
  });

  it("measures height when the center ray misses", () => {
    expect(limitZoomOutStep({ ...base, requestedStep: 5000, lookPointDistance: undefined, cameraHeight: 139000 }))
      .toBe(1000);
  });
});
