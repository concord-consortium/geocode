import { Color, Rectangle } from "@cesium/core";
import {
  CesiumWidget,
  ImageryLayer,
  ImageryProvider,
  OpenStreetMapImageryProvider,
  SingleTileImageryProvider,
  UrlTemplateImageryProvider
} from "@cesium/engine";
import { maxLat, maxLong, minLat } from "../../simulations/lava-coder/lava-constants";
import { LavaMapType } from "../../stores/ui-store";

// Self-hosted XYZ WebP pyramid built by scripts/imagery from Maxar Vivid 2020 (0.5 m) imagery provided
// by the Hawaii Statewide GIS Program. See docs/plans/2026-09-16-vivid-imagery-design.md.
// The imagery is licensed for non-commercial use only; see "Satellite imagery" in the README.
const kVividTileUrl = "https://models-resources.concord.org/geocode-imagery/vivid-2020/{z}/{x}/{y}.webp";
// Zoom 17 is ~1.2 m/px, which is sharp at the camera's 1 km minimum eye height. Only the Big Island
// has tiles above zoom 14; Cesium falls back to the zoom 14 tile where a closer one is missing.
const kVividMaximumLevel = 17;
// The Big Island's imagery is the lava simulation's grid plus coastal margins, since land reaches past it
// (Keāhole Point is at -156.06); the other islands extend it west to Niʻihau and north to Kauaʻi.
// Keep in sync with IMAGERY_EXTENT and OTHER_ISLANDS_EXTENT in scripts/imagery/vivid_fetch.py.
const kVividMargin = 0.03;
const kVividRectangle = Rectangle.fromDegrees(
  -160.35, minLat - kVividMargin, maxLong + kVividMargin, 22.30
);
// Wording required by the imagery license for derivative works. The tiles' water is masked out with the
// OpenStreetMap coastline (scripts/imagery/mask_water.py), which the ODbL requires crediting.
const kVividCredit = "Includes copyrighted material of Maxar, Inc., All Rights Reserved. " +
  "Imagery via USDA-FPAC and the Hawaii Statewide GIS Program. Coastline © OpenStreetMap contributors.";
// The Vivid tiles have no water (it is masked out), so this flat color is the sea everywhere.
const kOceanColor = Color.fromBytes(15, 38, 53);

// Transparent place-name tiles from CARTO, drawn over the Vivid imagery for the labeled map type.
// Without a key CARTO still serves the tiles, but stamps "API KEY REQUIRED" across each one.
const kCartoApiKey = process.env.CARTO_API_KEY;
const kCartoLabelsUrl = "https://basemaps.cartocdn.com/dark_only_labels/{z}/{x}/{y}.png" +
  (kCartoApiKey ? `?key=${encodeURIComponent(kCartoApiKey)}` : "");
// TODO: If this is kept at 9, remove it, since 9 is the default.
const kCartoLabelsMinimumLevel = 9;
const kCartoLabelsMaximumLevel = 19;
// Labels are only requested around the Big Island.
const kCartoLabelsRectangle = Rectangle.fromDegrees(
  -156.10, minLat - kVividMargin, maxLong + kVividMargin, maxLat + kVividMargin
);
const kCartoCredit = "Labels © CARTO, © OpenStreetMap contributors";
// The tiles' text is mid-grey on a dark-grey halo. Brightness lifts the text to white and contrast pushes
// the halo darker, so the two stay distinct over both bright vegetation and black lava.
const kCartoLabelsLayerOptions: ImageryLayer.ConstructorOptions = { brightness: 1.75, contrast: 1.4, saturation: 0 };

// The viewer's layer stack is [ocean, ...map, ...overlays].
const kMapLayerIndex = 1;

export function createOceanLayer() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const context = canvas.getContext("2d");
  if (context) {
    context.fillStyle = kOceanColor.toCssColorString();
    context.fillRect(0, 0, 1, 1);
  }
  return new ImageryLayer(new SingleTileImageryProvider({ url: canvas.toDataURL(), tileWidth: 1, tileHeight: 1 }));
}

// The pieces that map types are built from. A piece is created once and shared by every map type using it.
type ImageryKey = "vivid" | "street" | "cartoLabels";

// Each map type's layers, bottom to top.
const kMapLayers: Record<LavaMapType, ImageryKey[]> = {
  terrain: ["vivid"],
  terrainWithLabels: ["vivid", "cartoLabels"],
  street: ["street"]
};

const kLayerOptions: Partial<Record<ImageryKey, ImageryLayer.ConstructorOptions>> = {
  cartoLabels: kCartoLabelsLayerOptions
};

const imageryProviders: Partial<Record<ImageryKey, ImageryProvider>> = {};

function createImageryProvider(key: ImageryKey): ImageryProvider {
  switch (key) {
    case "vivid":
      return new UrlTemplateImageryProvider({
        url: kVividTileUrl,
        // Only request tiles where there is imagery; elsewhere the ocean layer shows through.
        rectangle: kVividRectangle,
        maximumLevel: kVividMaximumLevel,
        credit: kVividCredit
      });
    case "street":
      return new OpenStreetMapImageryProvider({});
    case "cartoLabels":
      return new UrlTemplateImageryProvider({
        url: kCartoLabelsUrl,
        rectangle: kCartoLabelsRectangle,
        minimumLevel: kCartoLabelsMinimumLevel,
        maximumLevel: kCartoLabelsMaximumLevel,
        credit: kCartoCredit
      });
  }
}

function getImageryProvider(key: ImageryKey): ImageryProvider {
  return imageryProviders[key] ??= createImageryProvider(key);
}

// Every map layer made here, so that replacing the map removes those and leaves the ocean and overlays.
const mapLayers = new WeakSet<ImageryLayer>();

// Returns the layers for a map type, bottom to top.
export function createBaseLayers(mapType: LavaMapType) {
  return kMapLayers[mapType].map(key => {
    const layer = new ImageryLayer(getImageryProvider(key), kLayerOptions[key]);
    mapLayers.add(layer);
    return layer;
  });
}

export function replaceBaseLayers(viewer: CesiumWidget | null, mapType: LavaMapType) {
  if (!viewer) return;

  const { imageryLayers } = viewer;
  for (let i = imageryLayers.length - 1; i >= 0; i--) {
    const layer = imageryLayers.get(i);
    if (mapLayers.has(layer)) imageryLayers.remove(layer);
  }
  // Add the new map layers just above the ocean layer
  createBaseLayers(mapType).forEach((layer, index) => imageryLayers.add(layer, kMapLayerIndex + index));
}
