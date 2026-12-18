import { Rectangle } from "@cesium/core";
import { CesiumWidget, ImageryLayer, SingleTileImageryProvider } from "@cesium/engine";
import { autorun, reaction } from "mobx";
import { useEffect, useRef } from "react";
import { eruptionFootprints, gridBounds, lavaElevations, lavaSimulation } from "../../stores/lava-simulation-store";
import { GridBounds, LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";
import { visualizeLava } from "../../utilities/lava-coder/visualize-lava";

interface CompletedEruptionLayer {
  layer: ImageryLayer;
  style: LavaRenderStyle;
}

// The provider is created synchronously so the layer is ready when it is added. Cesium only partly removes a layer that
// became ready after it was added, which leaves its image on the terrain.
function createLavaLayer(url: string, grid: number[][], bounds: GridBounds) {
  return new ImageryLayer(new SingleTileImageryProvider({
    url,
    tileWidth: grid[0].length,
    tileHeight: grid.length,
    rectangle: Rectangle.fromDegrees(bounds.west, bounds.south, bounds.east, bounds.north)
  }));
}

// Layers are removed without being destroyed. Cesium throws while rendering if a layer is destroyed while its imagery
// is still loading, and there's no advantage to destroying a layer rather than removing it.
function removeLavaLayer(viewer: CesiumWidget, layer: ImageryLayer | null) {
  if (layer) viewer.imageryLayers.remove(layer, false);
}

export function useLavaOverlay(viewer: CesiumWidget | null) {
  const lavaLayerRef = useRef<ImageryLayer | null>(null);
  // Two layers are displayed to avoid flickering. A layer is only removed when it is the third oldest.
  // This works as long as the lava always expands. If it ever contracts, this will display incorrectly.
  const oldLavaLayerRef = useRef<ImageryLayer | null>(null);
  const completedLayersRef = useRef(new Map<number, CompletedEruptionLayer>());

  // Draw the eruption in progress from the live grid.
  useEffect(() => {
    return autorun(() => {
      const { currentEruption, raster } = lavaSimulation;

      if (!currentEruption?.coveredCells || !lavaElevations || !gridBounds || !raster || !viewer) return;

      const oldLayer = oldLavaLayerRef.current;
      oldLavaLayerRef.current = lavaLayerRef.current;

      const url = visualizeLava(lavaElevations, currentEruption.residual);
      lavaLayerRef.current = createLavaLayer(url, lavaElevations, gridBounds);

      viewer.imageryLayers.add(lavaLayerRef.current);
      removeLavaLayer(viewer, oldLayer);
    });
  }, [viewer]);

  // Keep one layer per completed eruption, in the style its role calls for.
  // This runs when an eruption starts or completes and when the selection changes.
  // It must not read an eruption's coveredCells, or it would run on every simulation frame.
  // Note: If performance suffers with too many background eruptions, try combining them all into one layer.
  useEffect(() => {
    if (!viewer) return;

    const completedLayers = completedLayersRef.current;
    const stopWaitingToRemove = new Set<() => void>();

    // Replaced layers stay until the terrain has loaded their replacements, so the lava doesn't flicker.
    const removeOnceReplacementsLoad = (replacedLayers: (ImageryLayer | null)[]) => {
      const stopWaiting = viewer.scene.globe.tileLoadProgressEvent.addEventListener((loadQueueLength: number) => {
        if (loadQueueLength > 0) return;
        stopWaiting();
        stopWaitingToRemove.delete(stopWaiting);
        replacedLayers.forEach(layer => removeLavaLayer(viewer, layer));
      });
      stopWaitingToRemove.add(stopWaiting);
    };

    const dispose = autorun(() => {
      const { currentEruption, foregroundEruption, multirunEruptions } = lavaSimulation;
      const replacedLayers: (ImageryLayer | null)[] = [];

      // Determine the style for each completed eruption.
      const styles = new Map<number, LavaRenderStyle>();
      multirunEruptions.completedEruptions.forEach(eruption => {
        styles.set(eruption.id, eruption === foregroundEruption ? "foreground" : "background");
      });

      // Stop tracking old layers with styles that don't match. Layers of eruptions that are gone are removed now.
      completedLayers.forEach(({ layer, style }, id) => {
        const newStyle = styles.get(id);
        if (newStyle === style) return;

        completedLayers.delete(id);
        if (newStyle) {
          replacedLayers.push(layer);
        } else {
          removeLavaLayer(viewer, layer);
        }
      });

      // Add layers for completed eruptions not showing a layer with the correct style.
      let layerAdded = false;
      multirunEruptions.completedEruptions.forEach(eruption => {
        const footprint = eruptionFootprints.get(eruption.id);
        const style = styles.get(eruption.id);
        if (completedLayers.has(eruption.id) || !footprint || !style) return;

        const url = footprint.imageUrls[style] ?? visualizeLava(footprint.grid, eruption.residual, style);
        footprint.imageUrls[style] = url;
        const layer = createLavaLayer(url, footprint.grid, footprint.bounds);

        // Insert a background layer below the first eruption with a greater id so they stack properly.
        const newerBackground = style === "background" && multirunEruptions.completedEruptions.find(other => {
          return other.id > eruption.id && completedLayers.get(other.id)?.style === "background";
        });
        const newerLayer = newerBackground && completedLayers.get(newerBackground.id)?.layer;
        viewer.imageryLayers.add(layer, newerLayer ? viewer.imageryLayers.indexOf(newerLayer) : undefined);
        completedLayers.set(eruption.id, { layer, style });
        layerAdded = true;
      });

      const foregroundLayer = foregroundEruption && completedLayers.get(foregroundEruption.id)?.layer;
      if (foregroundLayer) viewer.imageryLayers.raiseToTop(foregroundLayer);

      // The eruption that just completed now has a foreground layer, so its in-progress layers can go.
      if (!currentEruption) {
        replacedLayers.push(lavaLayerRef.current, oldLavaLayerRef.current);
        // Clear the refs so they are not immediately removed if the following useEffect triggers.
        lavaLayerRef.current = null;
        oldLavaLayerRef.current = null;
      }

      if (layerAdded) {
        removeOnceReplacementsLoad(replacedLayers);
      } else {
        replacedLayers.forEach(layer => removeLavaLayer(viewer, layer));
      }
    });

    return () => {
      dispose();
      stopWaitingToRemove.forEach(stopWaiting => stopWaiting());
      completedLayers.clear();
    };
  }, [viewer]);

  // Remove the in-progress lava layers when a new simulation starts (indicated by a new worker).
  useEffect(() => {
    return reaction(
      () => lavaSimulation.lavaWorker,
      () => {
        if (!viewer) return;
        removeLavaLayer(viewer, lavaLayerRef.current);
        removeLavaLayer(viewer, oldLavaLayerRef.current);
        lavaLayerRef.current = null;
        oldLavaLayerRef.current = null;
      }
    );
  }, [viewer]);
}
