interface IVentEruption {
  id: number;
  ventLatitude: number;
  ventLongitude: number;
}

export interface IVentMarker {
  eruptionIds: number[];
  highlighted: boolean;
  latitude: number;
  longitude: number;
}

/**
 * Returns one marker per vent location, combining eruptions at the same location so their markers don't stack.
 * The marker for the foreground eruption is highlighted and comes last, so it draws on top of the others.
 */
export function getVentMarkers(eruptions: IVentEruption[], foregroundEruptionId?: number): IVentMarker[] {
  const markers = new Map<string, IVentMarker>();
  eruptions.forEach(({ id, ventLatitude: latitude, ventLongitude: longitude }) => {
    const key = `${latitude},${longitude}`;
    const marker = markers.get(key) ?? { eruptionIds: [], highlighted: false, latitude, longitude };
    marker.eruptionIds.push(id);
    if (id === foregroundEruptionId) marker.highlighted = true;
    markers.set(key, marker);
  });
  const allMarkers = Array.from(markers.values());
  return [...allMarkers.filter(marker => !marker.highlighted), ...allMarkers.filter(marker => marker.highlighted)];
}

/**
 * Returns the eruption a click on a marker selects: its latest eruption if the foreground eruption isn't one of its
 * eruptions, otherwise the one before the foreground eruption, wrapping around to the latest.
 */
export function getClickedEruptionId(eruptionIds: number[], foregroundEruptionId?: number) {
  const index = foregroundEruptionId != null ? eruptionIds.indexOf(foregroundEruptionId) : -1;
  const clickedIndex = index > 0 ? index - 1 : eruptionIds.length - 1;
  return eruptionIds[clickedIndex];
}
