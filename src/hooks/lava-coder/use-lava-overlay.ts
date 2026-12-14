import { CesiumWidget, ImageryLayer, Rectangle, SingleTileImageryProvider } from "@cesium/engine";
import { autorun, reaction } from "mobx";
import { useEffect, useRef } from "react";
import {
  eruptionFootprints, gridBounds, lavaElevations, lavaSimulation
} from "../../stores/lava-simulation-store";
import { GridBounds, LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";
import { visualizeLava } from "./visualize-lava";

interface CompletedEruptionLayer {
  layer: ImageryLayer;
  style: LavaRenderStyle;
}

function createLavaLayer(url: string, bounds: GridBounds) {
  return ImageryLayer.fromProviderAsync(
    SingleTileImageryProvider.fromUrl(url, {
      rectangle: Rectangle.fromDegrees(bounds.west, bounds.south, bounds.east, bounds.north)
    })
  );
}

// Layers are removed without being destroyed. Cesium throws while rendering if a layer is destroyed while its imagery
// is still loading, and destroying a layer frees nothing that removing it doesn't.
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

      // Requiring currentEruption keeps a change to the lava thickness between eruptions from redrawing the last grid.
      if (!currentEruption?.coveredCells || !lavaElevations || !gridBounds || !raster || !viewer) return;

      const oldLayer = oldLavaLayerRef.current;
      oldLavaLayerRef.current = lavaLayerRef.current;

      const url = visualizeLava(lavaElevations, currentEruption.residual);
      lavaLayerRef.current = createLavaLayer(url, gridBounds);

      viewer.imageryLayers.add(lavaLayerRef.current);
      removeLavaLayer(viewer, oldLayer);
    });
  }, [viewer]);

  // Keep one layer per completed eruption, in the style its role calls for.
  // This runs when an eruption starts or completes and when the selection changes.
  // It must not read an eruption's coveredCells, or it would run on every simulation frame.
  useEffect(() => {
    if (!viewer) return;

    const completedLayers = completedLayersRef.current;
    const dispose = autorun(() => {
      const { currentEruption, eruptionHistory, foregroundEruption } = lavaSimulation;

      // Determine the style for each completed eruption.
      const styles = new Map<number, LavaRenderStyle>();
      eruptionHistory.completedEruptions.forEach(eruption => {
        styles.set(eruption.id, eruption === foregroundEruption ? "foreground" : "background");
      });

      // Remove old layers with styles that don't match.
      completedLayers.forEach(({ layer, style }, id) => {
        if (styles.get(id) === style) return;
        removeLavaLayer(viewer, layer);
        completedLayers.delete(id);
      });

      // Add layers for completed eruptions not showing a layer with the correct style.
      let newForegroundLayer: ImageryLayer | undefined;
      eruptionHistory.completedEruptions.forEach(eruption => {
        const footprint = eruptionFootprints.get(eruption.id);
        const style = styles.get(eruption.id);
        if (completedLayers.has(eruption.id) || !footprint || !style) return;

        const url = footprint.imageUrls[style] ?? visualizeLava(footprint.grid, eruption.residual, style);
        footprint.imageUrls[style] = url;
        const layer = createLavaLayer(url, footprint.bounds);
        viewer.imageryLayers.add(layer);
        completedLayers.set(eruption.id, { layer, style });
        if (style === "foreground") newForegroundLayer = layer;
      });

      const foregroundLayer = foregroundEruption && completedLayers.get(foregroundEruption.id)?.layer;
      if (foregroundLayer) viewer.imageryLayers.raiseToTop(foregroundLayer);

      if (currentEruption) return;

      // The eruption that just completed now has a foreground layer, so its in-progress layers can go.
      // Wait for the new layer to load so the lava doesn't flicker.
      const inProgressLayers = [lavaLayerRef.current, oldLavaLayerRef.current];
      const removeInProgressLayers = () => {
        inProgressLayers.forEach(layer => removeLavaLayer(viewer, layer));
      };
      if (newForegroundLayer) {
        newForegroundLayer.readyEvent.addEventListener(removeInProgressLayers);
      } else {
        removeInProgressLayers();
      }
    });

    return () => {
      dispose();
      completedLayers.clear();
    };
  }, [viewer]);

  // Remove the in-progress lava layers when a new simulation starts (indicated by a new worker).
  // The effect above may already have removed them. Removing a layer twice is safe.
  useEffect(() => {
    return reaction(
      () => lavaSimulation.lavaWorker,
      () => {
        if (!viewer) return;
        removeLavaLayer(viewer, lavaLayerRef.current);
        removeLavaLayer(viewer, oldLavaLayerRef.current);
      }
    );
  }, [viewer]);
}
