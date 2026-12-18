import { getClickedEruptionId, getVentMarkers } from "./vent-markers";

const eruption = (id: number, ventLatitude: number, ventLongitude: number) => ({ id, ventLatitude, ventLongitude });

describe("getVentMarkers", () => {
  it("returns no markers when there are no eruptions", () => {
    expect(getVentMarkers([], undefined)).toEqual([]);
  });

  it("highlights only the foreground eruption's marker", () => {
    const eruptions = [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4)];
    expect(getVentMarkers(eruptions, 2)).toEqual([
      { eruptionIds: [1], highlighted: false, latitude: 19.4, longitude: -155.3 },
      { eruptionIds: [2], highlighted: true, latitude: 19.5, longitude: -155.4 }
    ]);
  });

  it("highlights an earlier eruption when it is the foreground eruption", () => {
    const eruptions = [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4)];
    const highlighted = getVentMarkers(eruptions, 1).filter(marker => marker.highlighted);
    expect(highlighted.map(marker => marker.eruptionIds)).toEqual([[1]]);
  });

  it("combines eruptions at the same location into one marker", () => {
    const eruptions = [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4), eruption(3, 19.4, -155.3)];
    expect(getVentMarkers(eruptions, 2)).toEqual([
      { eruptionIds: [1, 3], highlighted: false, latitude: 19.4, longitude: -155.3 },
      { eruptionIds: [2], highlighted: true, latitude: 19.5, longitude: -155.4 }
    ]);
  });

  it("highlights a combined marker when any of its eruptions is the foreground eruption", () => {
    const eruptions = [eruption(1, 19.4, -155.3), eruption(2, 19.4, -155.3)];
    expect(getVentMarkers(eruptions, 1)).toEqual([
      { eruptionIds: [1, 2], highlighted: true, latitude: 19.4, longitude: -155.3 }
    ]);
  });

  it("keeps eruptions apart when they share only a latitude or only a longitude", () => {
    const eruptions = [eruption(1, 19.4, -155.3), eruption(2, 19.4, -155.4), eruption(3, 19.5, -155.3)];
    expect(getVentMarkers(eruptions, 3).map(marker => marker.eruptionIds)).toEqual([[1], [2], [3]]);
  });

  it("highlights no marker when there is no foreground eruption", () => {
    const eruptions = [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4)];
    expect(getVentMarkers(eruptions, undefined).map(marker => marker.highlighted)).toEqual([false, false]);
  });
});

describe("getClickedEruptionId", () => {
  it("selects the latest eruption at a marker that isn't highlighted", () => {
    expect(getClickedEruptionId([1, 3], 2)).toBe(3);
    expect(getClickedEruptionId([1, 3], undefined)).toBe(3);
  });

  it("keeps the selection when the highlighted marker has one eruption", () => {
    expect(getClickedEruptionId([2], 2)).toBe(2);
  });

  it("steps back through a highlighted marker's eruptions, wrapping around to the latest", () => {
    expect(getClickedEruptionId([1, 3, 5], 5)).toBe(3);
    expect(getClickedEruptionId([1, 3, 5], 3)).toBe(1);
    expect(getClickedEruptionId([1, 3, 5], 1)).toBe(5);
  });
});
