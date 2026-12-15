import { lavaPixels } from "./lava-pixels";

function pixel(pixels: Uint8ClampedArray, width: number, row: number, column: number) {
  const index = (row * width + column) * 4;
  return Array.from(pixels.slice(index, index + 4));
}

describe("lavaPixels", () => {
  it("returns four channels per cell", () => {
    expect(lavaPixels([[0, 1, 0], [1, 0, 1]], 10).length).toBe(2 * 3 * 4);
  });

  it("makes cells without lava transparent in both styles", () => {
    expect(pixel(lavaPixels([[0, 1]], 10), 2, 0, 0)[3]).toBe(0);
    expect(pixel(lavaPixels([[0, 1]], 10, "background"), 2, 0, 0)[3]).toBe(0);
  });

  describe("foreground", () => {
    const residual = 10;
    const pixels = lavaPixels([[2, 10, 20, 40]], residual);

    it("runs black to red up to the residual", () => {
      expect(pixel(pixels, 4, 0, 0)).toEqual([51, 0, 0, 255]);
      expect(pixel(pixels, 4, 0, 1)).toEqual([255, 0, 0, 255]);
    });

    it("runs red to yellow up to twice the residual and stays there", () => {
      expect(pixel(pixels, 4, 0, 2)).toEqual([255, 255, 0, 255]);
      expect(pixel(pixels, 4, 0, 3)).toEqual([255, 255, 0, 255]);
    });

    it("scales with the residual it is given", () => {
      expect(pixel(lavaPixels([[10]], 20), 1, 0, 0)).toEqual([128, 0, 0, 255]);
    });
  });

  describe("background", () => {
    const size = 7;
    const residual = 10;
    const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => residual));
    const pixels = lavaPixels(grid, residual, "background");

    it("draws an outline two cells deep around the edge of the flow", () => {
      expect(pixel(pixels, size, 0, 0)).toEqual([43, 43, 43, 255]);
      expect(pixel(pixels, size, 1, 1)).toEqual([43, 43, 43, 255]);
      expect(pixel(pixels, size, 5, 3)).toEqual([43, 43, 43, 255]);
    });

    it("draws the interior in a neutral color that tracks depth", () => {
      expect(pixel(pixels, size, 3, 3)).toEqual([145, 145, 145, 255]);

      const deeper = grid.map(row => row.map(() => 2 * residual));
      expect(pixel(lavaPixels(deeper, residual, "background"), size, 3, 3)).toEqual([200, 200, 200, 255]);
    });

    it("treats a hole in the flow as an edge", () => {
      const withHole = grid.map(row => [...row]);
      withHole[3][3] = 0;

      expect(pixel(lavaPixels(withHole, residual, "background"), size, 3, 2)).toEqual([43, 43, 43, 255]);
    });
  });
});
