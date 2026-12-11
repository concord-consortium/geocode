import { Cartesian2, Cartesian3, Color } from "@cesium/core";
import { CesiumWidget, VerticalOrigin } from "@cesium/engine";
import { autorun } from "mobx";
import { useEffect } from "react";
import { getLocationMarkerSvg } from "../../components/lava-coder/location-markers";
import { flagColorInfo, flagLabelInfo, flagLabels } from "../../simulations/lava-coder/lava-constants";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { GetElevation } from "./use-terrain-provider";

function flagId(label: string) {
  return `flag-${label}`;
}

interface IUseFlagLocationsProps {
  getElevation: GetElevation;
  verticalExaggeration: number;
  viewer: CesiumWidget | null;
}
export function useFlagLocations({ getElevation, verticalExaggeration, viewer }: IUseFlagLocationsProps) {

  useEffect(() => {
    // Flags are added after an asynchronous elevation lookup, so a run can be superseded (by a later run
    // or by cleanup) before its lookups resolve. Each run takes a new generation, and a lookup only adds
    // its flag if its run is still the latest; otherwise both runs would add the same flag ids.
    let generation = 0;

    const dispose = autorun(() => {
      if (!viewer) return;

      const runGeneration = ++generation;
      const { flagLocations } = lavaSimulation;

      // Remove existing flags from the map
      flagLabels.forEach(label => {
        const existingFlag = viewer.entities.getById(flagId(label));
        if (existingFlag) {
          viewer.entities.remove(existingFlag);
        }
      });

      // Add flags to the map
      flagLocations.forEach(flag => {
        const { color, label = flagLabels[0], latitude, longitude } = flag;
        getElevation(longitude, latitude).then(pinElevation => {
          if (runGeneration !== generation) return;
          if (pinElevation >= 0) {
            const adjustedHeight = pinElevation * verticalExaggeration;
            const adjustedLocation = Cartesian3.fromDegrees(longitude, latitude, adjustedHeight);

            const { xOffset, yOffset } = flagLabelInfo[label] || { xOffset: 0, yOffset: 0 };
            viewer.entities.add({
              id: flagId(label),
              position: adjustedLocation,
              billboard: {
                image: getLocationMarkerSvg(flagColorInfo[color].color ?? "#000"),
                scale: 1.0,
                verticalOrigin: VerticalOrigin.BOTTOM,
              },
              label: {
                eyeOffset: new Cartesian3(0, 0, -1),
                fillColor: Color.BLACK,
                font: "14px Lato-Bold, Lato, sans-serif",
                pixelOffset: new Cartesian2(xOffset, yOffset),
                text: label,
              }
            });
          }
        });
      });
    });

    return () => {
      generation++;
      dispose();
    };
  }, [getElevation, verticalExaggeration, viewer]);
}
