import { Cartesian2, Cartesian3, Color } from "@cesium/core";
import { CesiumWidget, Entity, HeightReference, VerticalOrigin } from "@cesium/engine";
import { autorun } from "mobx";
import { useCallback, useEffect, useRef } from "react";
import { getLocationMarkerSvg } from "../../components/lava-coder/location-markers";
import { EruptionType } from "../../models/eruption";
import { fadedVentMarkerAlpha, ventMarkerColor, ventMarkerOutlineWidth } from "../../simulations/lava-coder/lava-constants";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { getClickedEruptionId, getVentMarkers, IVentMarker } from "../../utilities/lava-coder/vent-markers";

const fadedColor = Color.WHITE.withAlpha(fadedVentMarkerAlpha);
// Shift the image down by the outline width, so the pin's tip sits on the vent (see getLocationMarkerSvg).
const pixelOffset = new Cartesian2(0, ventMarkerOutlineWidth);

interface IUseVentMarkersProps {
  viewer: CesiumWidget | null;
}
/**
 * Marks the vent of each eruption in the eruption history. The foreground eruption's marker is opaque, and the
 * others are faded. The markers go away when the model resets and clears the eruption history.
 * Clicking a marker makes one of its eruptions the selected eruption.
 */
export function useVentMarkers({ viewer }: IUseVentMarkersProps) {
  const markersByEntity = useRef(new Map<Entity, IVentMarker>());
  // the eruptions the markers were made from, so a click is checked against the same eruptions
  const eruptionsById = useRef(new Map<number, EruptionType>());

  useEffect(() => {
    if (!viewer) return;

    const image = getLocationMarkerSvg(ventMarkerColor, ventMarkerOutlineWidth);
    const markerMap = markersByEntity.current;
    const eruptionMap = eruptionsById.current;
    const removeMarkers = () => {
      markerMap.forEach((_marker, entity) => viewer.entities.remove(entity));
      markerMap.clear();
      eruptionMap.clear();
    };

    const dispose = autorun(() => {
      const { eruptionHistory, foregroundEruption } = lavaSimulation;
      const eruptions = eruptionHistory.orderedEruptions;
      const markers = getVentMarkers(eruptions, foregroundEruption?.id);

      removeMarkers();
      eruptions.forEach(eruption => eruptionMap.set(eruption.id, eruption));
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
        markerMap.set(entity, marker);
      });
    });

    return () => {
      dispose();
      if (viewer.isDestroyed()) {
        markerMap.clear();
        eruptionMap.clear();
      } else {
        removeMarkers();
      }
    };
  }, [viewer]);

  // Returns the id of the eruption a click at the given screen position would select, if a click there would change
  // the selection. Like setSelectedEruption, it allows only a complete eruption, and none while one is erupting.
  const getSelectableEruptionAt = useCallback((position: Cartesian2) => {
    const { currentEruption, foregroundEruption } = lavaSimulation;
    if (!viewer || markersByEntity.current.size === 0 || currentEruption) return undefined;
    const picked = viewer.scene.pick(position);
    const marker = picked?.id instanceof Entity ? markersByEntity.current.get(picked.id) : undefined;
    if (!marker) return undefined;
    const id = getClickedEruptionId(marker.eruptionIds, foregroundEruption?.id);
    return id !== foregroundEruption?.id && eruptionsById.current.get(id)?.complete ? id : undefined;
  }, [viewer]);

  const selectVentMarkerAt = useCallback((position: Cartesian2) => {
    const id = getSelectableEruptionAt(position);
    if (id != null) lavaSimulation.setSelectedEruption(id);
  }, [getSelectableEruptionAt]);

  return { getSelectableEruptionAt, selectVentMarkerAt };
}
