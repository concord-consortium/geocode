import { Cartesian2, Cartesian3, Color } from "@cesium/core";
import { CesiumWidget, Entity, HeightReference, VerticalOrigin } from "@cesium/engine";
import { autorun } from "mobx";
import { useCallback, useEffect, useRef } from "react";
import { getLocationMarkerSvg } from "../../components/lava-coder/location-markers";
import { fadedVentMarkerAlpha, ventMarkerColor, ventMarkerOutlineWidth } from "../../simulations/lava-coder/lava-constants";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { getClickedEruptionId, getVentMarkers, IVentMarker } from "../../utilities/lava-coder/vent-markers";

const fadedColor = Color.WHITE.withAlpha(fadedVentMarkerAlpha);
// The outline extends the image below the pin's tip, so shift the image down to put the tip on the vent.
const pixelOffset = new Cartesian2(0, ventMarkerOutlineWidth);

interface IUseVentMarkersProps {
  viewer: CesiumWidget | null;
}
/**
 * Marks the vent of each eruption in the eruption history. The foreground eruption's marker is opaque, and the
 * others are faded. The markers go away when the history is cleared, i.e. when a program runs or the model resets.
 * Clicking a marker makes one of its eruptions the selected eruption.
 */
export function useVentMarkers({ viewer }: IUseVentMarkersProps) {
  const markersByEntity = useRef(new Map<Entity, IVentMarker>());

  useEffect(() => {
    if (!viewer) return;

    const image = getLocationMarkerSvg(ventMarkerColor, ventMarkerOutlineWidth);
    const removeMarkers = () => {
      markersByEntity.current.forEach((_marker, entity) => viewer.entities.remove(entity));
      markersByEntity.current.clear();
    };

    const dispose = autorun(() => {
      const { eruptionHistory, foregroundEruption } = lavaSimulation;
      const markers = getVentMarkers(eruptionHistory.orderedEruptions, foregroundEruption?.id);

      removeMarkers();
      // Cesium places each marker on the drawn terrain (including its vertical exaggeration), as it does the flags.
      markers.forEach(marker => {
        const { highlighted, latitude, longitude } = marker;
        const entity = viewer.entities.add({
          position: Cartesian3.fromDegrees(longitude, latitude),
          billboard: {
            color: highlighted ? Color.WHITE : fadedColor,
            heightReference: HeightReference.CLAMP_TO_GROUND,
            image,
            pixelOffset,
            verticalOrigin: VerticalOrigin.BOTTOM
          }
        });
        markersByEntity.current.set(entity, marker);
      });
    });

    return () => {
      dispose();
      if (!viewer.isDestroyed()) removeMarkers();
    };
  }, [viewer]);

  // Returns the vent marker at the given screen position, if there is one
  const getVentMarkerAt = useCallback((position: Cartesian2) => {
    if (!viewer || markersByEntity.current.size === 0) return undefined;
    const picked = viewer.scene.pick(position);
    return picked?.id instanceof Entity ? markersByEntity.current.get(picked.id) : undefined;
  }, [viewer]);

  // Selects an eruption of the vent marker at the given screen position, if there is a marker there
  const selectVentMarkerAt = useCallback((position: Cartesian2) => {
    const marker = getVentMarkerAt(position);
    if (marker) {
      lavaSimulation.setSelectedEruption(getClickedEruptionId(marker.eruptionIds, lavaSimulation.foregroundEruption?.id));
    }
  }, [getVentMarkerAt]);

  return { getVentMarkerAt, selectVentMarkerAt };
}
