import { LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";
import { lavaPixels } from "./lava-pixels";

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");

export function visualizeLava(grid: number[][], residual: number, style: LavaRenderStyle = "foreground") {
  if (!ctx) {
    throw new Error("Failed to get canvas context");
  }

  if (!grid.length || !grid[0].length) {
    throw new Error("Grid is empty or malformed");
  }

  const width = grid[0].length;
  const height = grid.length;
  canvas.width = width;
  canvas.height = height;

  const imageData = ctx.createImageData(width, height);
  imageData.data.set(lavaPixels(grid, residual, style));

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}
