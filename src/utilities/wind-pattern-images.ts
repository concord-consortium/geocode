import konaWindsUrl from "../assets/lava-coder/wind-patterns/kona-winds.asset.svg";
import tradeWindsUrl from "../assets/lava-coder/wind-patterns/trade-winds.asset.svg";
import { WindPattern } from "../types/lava-coder/lava-coder-types";
import { createDataLoader, fetchText } from "./data-loader";

const imageUrls: Record<WindPattern, string> = { kona: konaWindsUrl, trade: tradeWindsUrl };

const patternNames: Record<WindPattern, string> = { kona: "Kona", trade: "trade" };

// Downloads a pattern's image and returns it as a data URL, which the map can use without downloading it again.
async function downloadImage(pattern: string) {
  const url = imageUrls[pattern as WindPattern];
  const svg = await fetchText(url);
  // a server or network can answer with something other than the image, such as an HTML page
  if (!svg.includes("<svg")) throw new Error(`${url} is not an SVG image.`);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}

// The wind pattern images, downloaded the first time a program shows each pattern
const images = createDataLoader(downloadImage,
                                pattern => `The ${patternNames[pattern as WindPattern]} wind pattern image`);

/** Downloads the pattern's image, if it hasn't been downloaded yet. */
export const loadWindPatternImage = (pattern: WindPattern) => images.load(pattern);

/** The pattern's image as a data URL, or undefined if it hasn't been downloaded. */
export const getWindPatternImage = (pattern: WindPattern) => images.get(pattern);
