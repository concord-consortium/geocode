import { shouldUseAlternatePlacement } from "./layout-utils";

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

  it("keeps the preferred placement when the alternate one doesn't fit either", () => {
    expect(shouldUseAlternatePlacement({ preferred: right(100), alternate: left(100), containerSize: 200 }))
      .toBe(false);
  });

  it("handles a placement that overflows the start of the container", () => {
    // a 46px box above (preferred) or 26px below (alternate) an anchor
    const above = (anchor: number) => ({ start: anchor - 46, end: anchor });
    const below = (anchor: number) => ({ start: anchor + 26, end: anchor + 72 });
    expect(shouldUseAlternatePlacement({ preferred: above(46), alternate: below(46), containerSize })).toBe(false);
    expect(shouldUseAlternatePlacement({ preferred: above(45), alternate: below(45), containerSize })).toBe(true);
    // the alternate would extend past the end of a short container
    expect(shouldUseAlternatePlacement({ preferred: above(35), alternate: below(35), containerSize: 100 }))
      .toBe(false);
  });
});
