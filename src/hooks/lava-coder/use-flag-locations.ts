import { Cartesian2, Cartesian3, Color } from "@cesium/core";
import { CesiumWidget, HeightReference, VerticalOrigin } from "@cesium/engine";
import { autorun } from "mobx";
import { useEffect } from "react";
import { getLocationMarkerSvg } from "../../components/lava-coder/location-markers";
import { flagColorInfo, flagLabelInfo, flagLabels } from "../../simulations/lava-coder/lava-constants";
import { lavaSimulation } from "../../stores/lava-simulation-store";

function flagId(label: string) {
  return `flag-${label}`;
}

interface IUseFlagLocationsProps {
  viewer: CesiumWidget | null;
}
export function useFlagLocations({ viewer }: IUseFlagLocationsProps) {

  useEffect(() => {
    const dispose = autorun(() => {
      if (!viewer) return;

      const { flagLocations } = lavaSimulation;

      // Remove existing flags from the map
      flagLabels.forEach(label => {
        const existingFlag = viewer.entities.getById(flagId(label));
        if (existingFlag) {
          viewer.entities.remove(existingFlag);
        }
      });

      // Add flags to the map. Cesium places each flag on the drawn terrain (including its vertical
      // exaggeration), so it sits on the visible ground and lines up with the lava overlay.
      flagLocations.forEach(flag => {
        const { color, label = flagLabels[0], latitude, longitude } = flag;
        const { xOffset, yOffset } = flagLabelInfo[label] || { xOffset: 0, yOffset: 0 };
        viewer.entities.add({
          id: flagId(label),
          position: Cartesian3.fromDegrees(longitude, latitude),
          billboard: {
            image: getLocationMarkerSvg(flagColorInfo[color].color ?? "#000"),
            scale: 1.0,
            verticalOrigin: VerticalOrigin.BOTTOM,
            heightReference: HeightReference.CLAMP_TO_GROUND
          },
          label: {
            eyeOffset: new Cartesian3(0, 0, -1),
            fillColor: Color.BLACK,
            font: "14px Lato-Bold, Lato, sans-serif",
            heightReference: HeightReference.CLAMP_TO_GROUND,
            pixelOffset: new Cartesian2(xOffset, yOffset),
            text: label,
          }
        });
      });
    });

    return () => dispose();
  }, [viewer]);
}
