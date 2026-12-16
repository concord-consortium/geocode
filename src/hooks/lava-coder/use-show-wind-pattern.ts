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
    // The image to show: the current pattern's, once a program has shown the pattern and its image has downloaded.
    // Following the current pattern means that setting another pattern replaces the one on the map.
    const imageToShow = () => {
      const { showWindPattern, windPattern } = lavaSimulation;
      return showWindPattern && windPattern ? getWindPatternImage(windPattern) : undefined;
    };
    return reaction(imageToShow, (svgUrl) => {
      if (windPatternVisualizationRef.current) viewer?.entities.remove(windPatternVisualizationRef.current);
      windPatternVisualizationRef.current = undefined;

      if (svgUrl) {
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
