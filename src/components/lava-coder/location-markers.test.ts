import { getLocationMarkerSvg } from "./location-markers";

const svgText = (dataUrl: string) => decodeURIComponent(dataUrl.replace(/^data:image\/svg\+xml;utf-8,/, ""));

describe("getLocationMarkerSvg", () => {
  it("draws the marker at its natural size, with no outline stroke, by default", () => {
    const svg = svgText(getLocationMarkerSvg("#80e62e"));
    expect(svg).toContain('<svg width="23" height="33" viewBox="0 0 23 33"');
    expect(svg).not.toContain("stroke");
    expect(svg).toContain('fill="#80e62e"');
  });

  it("widens the white border and grows the image by the outline width on every side", () => {
    const svg = svgText(getLocationMarkerSvg("#e0261b", 1.5));
    expect(svg).toContain('<svg width="26" height="36" viewBox="-1.5 -1.5 26 36"');
    expect(svg).toContain('fill="#FFF" stroke="#FFF" stroke-width="3"');
  });
});
