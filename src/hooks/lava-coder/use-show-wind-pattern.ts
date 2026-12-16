import { Cartesian3, Rectangle } from "@cesium/core";
import { CesiumWidget, Entity, ImageMaterialProperty } from "@cesium/engine";
import { reaction } from "mobx";
import { useEffect, useRef } from "react";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { getWindPatternImage } from "../../utilities/wind-pattern-images";

const heightMeters = 14000;

const minLat = 18.38;
const maxLat = 20.78;
const midLat = (minLat + maxLat) / 2;
const minLon = -156.67;
const maxLon = -154.37;
const midLon = (minLon + maxLon) / 2;

export function useShowWindPattern(viewer: CesiumWidget | null) {
  const windPatternVisualizationRef = useRef<Entity | undefined>(undefined);
  useEffect(() => {
    return reaction(() => lavaSimulation.showWindPattern, (show) => {
      if (windPatternVisualizationRef.current) viewer?.entities.remove(windPatternVisualizationRef.current);

      // the program downloads the image before it shows the pattern
      const svgUrl = lavaSimulation.windPattern && getWindPatternImage(lavaSimulation.windPattern);
      if (show && svgUrl) {

        windPatternVisualizationRef.current = viewer?.entities.add({
          position: Cartesian3.fromDegrees(midLon, midLat, heightMeters),
          rectangle: {
            coordinates: Rectangle.fromDegrees(minLon, minLat, maxLon, maxLat),
            material: new ImageMaterialProperty({
              image: svgUrl,
              transparent: true
            }),
            height: heightMeters,
            extrudedHeight: heightMeters, // keep it flat, not extruded
            rotation: 0, // north-up
            stRotation: 0,
          },
        });
      }
    });
  }, [viewer]);
}
