import { LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";

const kBackgroundOutlineCells = 2;
const kBackgroundOutlineLevel = 43;
const kBackgroundMinLevel = 90;
const kBackgroundMaxLevel = 200;

// Returns RGBA values for the grid, row by row.
export function lavaPixels(grid: number[][], residual: number, style: LavaRenderStyle = "foreground") {
  const width = grid[0].length;
  const height = grid.length;
  const data = new Uint8ClampedArray(width * height * 4);

  const hasLava = (y: number, x: number) => y >= 0 && y < height && x >= 0 && x < width && grid[y][x] > 0;
  const isNearEdge = (y: number, x: number) => {
    for (let dy = -kBackgroundOutlineCells; dy <= kBackgroundOutlineCells; dy++) {
      for (let dx = -kBackgroundOutlineCells; dx <= kBackgroundOutlineCells; dx++) {
        if (!hasLava(y + dy, x + dx)) return true;
      }
    }
    return false;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const lavaElevation = grid[y][x];
      const index = (y * width + x) * 4;
      if (lavaElevation > 0) {
        if (style === "background") {
          const depth = Math.min(1, lavaElevation / (2 * residual));
          const level = isNearEdge(y, x)
            ? kBackgroundOutlineLevel
            : kBackgroundMinLevel + (kBackgroundMaxLevel - kBackgroundMinLevel) * depth;
          data[index] = data[index + 1] = data[index + 2] = level;
          data[index + 3] = 255;
        } else {
          // Black -> Red up to residual, Red -> Yellow up to 2 * residual or greater
          data[index] = 255 * lavaElevation / residual;
          data[index + 1] = 255 * Math.max(0, Math.min(1, (lavaElevation - residual) / residual));
          data[index + 2] = 0;
          data[index + 3] = 255;
        }
      } else {
        // Transparent white
        data[index] = data[index + 1] = data[index + 2] = 255;
        data[index + 3] = 0;
      }
    }
  }

  return data;
}
