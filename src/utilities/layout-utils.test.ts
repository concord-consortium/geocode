import { clamp, shouldUseAlternatePlacement } from "./layout-utils";

describe("shouldUseAlternatePlacement", () => {
  const containerSize = 1000;
  // a 174px box to the right (preferred) or left (alternate) of an anchor
  const right = (anchor: number) => ({ start: anchor, end: anchor + 174 });
  const left = (anchor: number) => ({ start: anchor - 174, end: anchor });

  it("keeps the preferred placement when it fits", () => {
    expect(shouldUseAlternatePlacement({ preferred: right(500), alternate: left(500), containerSize })).toBe(false);
    expect(shouldUseAlternatePlacement({ preferred: right(826), alternate: left(826), containerSize })).toBe(false);
  });

  it("uses the alternate placement when the preferred one overflows and the alternate fits", () => {
    expect(shouldUseAlternatePlacement({ preferred: right(827), alternate: left(827), containerSize })).toBe(true);
    expect(shouldUseAlternatePlacement({ preferred: right(999), alternate: left(999), containerSize })).toBe(true);
  });

  it("uses whichever placement overflows less when neither fits", () => {
    // equal overflow keeps the preferred placement
    expect(shouldUseAlternatePlacement({ preferred: right(100), alternate: left(100), containerSize: 200 }))
      .toBe(false);
    expect(shouldUseAlternatePlacement({ preferred: right(150), alternate: left(150), containerSize: 200 }))
      .toBe(true);
    // an anchor past the end of the container
    expect(shouldUseAlternatePlacement({ preferred: right(1010), alternate: left(1010), containerSize }))
      .toBe(true);
  });

  it("handles a placement that overflows the start of the container", () => {
    // a 46px box above (preferred) or 26px below (alternate) an anchor
    const above = (anchor: number) => ({ start: anchor - 46, end: anchor });
    const below = (anchor: number) => ({ start: anchor + 26, end: anchor + 72 });
    expect(shouldUseAlternatePlacement({ preferred: above(46), alternate: below(46), containerSize })).toBe(false);
    expect(shouldUseAlternatePlacement({ preferred: above(45), alternate: below(45), containerSize })).toBe(true);
    // in a short container, the alternate extends past the end, but by less than the preferred
    // one extends past the start
    expect(shouldUseAlternatePlacement({ preferred: above(35), alternate: below(35), containerSize: 100 }))
      .toBe(true);
    expect(shouldUseAlternatePlacement({ preferred: above(40), alternate: below(40), containerSize: 100 }))
      .toBe(false);
  });
});

describe("clamp", () => {
  it("limits a value to a range", () => {
    expect(clamp(5, 0, 10)).toBe(5);
    expect(clamp(-5, 0, 10)).toBe(0);
    expect(clamp(15, 0, 10)).toBe(10);
  });
});
