import { shouldFlipPopupDown, shouldFlipPopupLeft } from "./layout-utils";

describe("shouldFlipPopupLeft", () => {
  const containerWidth = 1000;
  const popupWidth = 168;

  it("does not flip when the popup fits to the right of the anchor", () => {
    expect(shouldFlipPopupLeft({ anchorX: 500, popupWidth, containerWidth })).toBe(false);
    expect(shouldFlipPopupLeft({ anchorX: containerWidth - popupWidth, popupWidth, containerWidth })).toBe(false);
  });

  it("flips when the popup would overflow the right edge", () => {
    expect(shouldFlipPopupLeft({ anchorX: containerWidth - popupWidth + 1, popupWidth, containerWidth })).toBe(true);
    expect(shouldFlipPopupLeft({ anchorX: containerWidth - 1, popupWidth, containerWidth })).toBe(true);
  });

  it("does not flip when there is no room on the left either", () => {
    expect(shouldFlipPopupLeft({ anchorX: 100, popupWidth, containerWidth: 200 })).toBe(false);
  });
});

describe("shouldFlipPopupDown", () => {
  const containerHeight = 800;
  const popupHeight = 46;

  it("does not flip when the popup fits above the anchor", () => {
    expect(shouldFlipPopupDown({ anchorY: 400, popupHeight, containerHeight })).toBe(false);
    expect(shouldFlipPopupDown({ anchorY: popupHeight, popupHeight, containerHeight })).toBe(false);
  });

  it("flips when the popup would overflow the top edge", () => {
    expect(shouldFlipPopupDown({ anchorY: popupHeight - 1, popupHeight, containerHeight })).toBe(true);
    expect(shouldFlipPopupDown({ anchorY: 0, popupHeight, containerHeight })).toBe(true);
  });

  it("does not flip when there is no room below either", () => {
    expect(shouldFlipPopupDown({ anchorY: 30, popupHeight, containerHeight: 60 })).toBe(false);
  });
});
