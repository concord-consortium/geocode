import { render } from "@testing-library/react";
import { runInAction } from "mobx";
import React from "react";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import { useVentMarkers } from "./use-vent-markers";

jest.mock("@cesium/core", () => ({
  Cartesian2: class { constructor(public x: number, public y: number) {} },
  Cartesian3: { fromDegrees: (longitude: number, latitude: number) => ({ latitude, longitude }) },
  Color: { WHITE: { alpha: 1, withAlpha: (alpha: number) => ({ alpha }) } }
}));
jest.mock("@cesium/engine", () => ({
  // the hook uses instanceof Entity to recognize picked markers
  Entity: class { constructor(options: object) { Object.assign(this, options); } },
  HeightReference: { CLAMP_TO_GROUND: "clamp" },
  VerticalOrigin: { BOTTOM: "bottom" }
}));
jest.mock("../../stores/lava-simulation-store", () => {
  const { observable } = jest.requireActual("mobx");
  interface IEruption { id: number, complete: boolean, ventLatitude: number, ventLongitude: number }
  const mockStore = observable({
    canSelect: (e?: IEruption) => !!e?.complete && !mockStore.currentEruption,
    setSelectedEruption: jest.fn(),
    eruptions: [] as IEruption[],
    currentEruption: undefined as object | undefined,
    selectedEruptionId: undefined as number | undefined,
    get multirunEruptions() {
      return {
        orderedEruptions: mockStore.eruptions,
        getEruption: (id: number) => mockStore.eruptions.find((e: IEruption) => e.id === id)
      };
    },
    get foregroundEruption() {
      const selected = mockStore.eruptions.find((e: IEruption) => e.id === mockStore.selectedEruptionId);
      return selected ?? mockStore.eruptions[mockStore.eruptions.length - 1];
    }
  }, { canSelect: false, setSelectedEruption: false });
  return { lavaSimulation: mockStore };
});

interface IMockEruption { id: number, complete: boolean, ventLatitude: number, ventLongitude: number }
const store = lavaSimulation as unknown as {
  eruptions: IMockEruption[], currentEruption?: object, selectedEruptionId?: number, setSelectedEruption: jest.Mock
};
const update = (changes: Partial<typeof store>) => runInAction(() => Object.assign(store, changes));
const eruption = (id: number, ventLatitude: number, ventLongitude: number): IMockEruption =>
  ({ id, complete: true, ventLatitude, ventLongitude });

type Hook = ReturnType<typeof useVentMarkers>;
const Probe = ({ viewer, onRender }: { viewer: any, onRender: (hook: Hook) => void }) => {
  onRender(useVentMarkers({ viewer }));
  return null;
};

describe("useVentMarkers", () => {
  // the entities on the map, and the one scene.pick returns
  let entities: any[];
  let picked: any;
  let hook: Hook;
  let destroyed: boolean;
  const position = { x: 10, y: 20 } as any;

  const renderHook = () => {
    const { Entity } = jest.requireMock("@cesium/engine");
    const viewer = {
      entities: {
        add: (options: object) => {
          const entity = new Entity(options);
          entities.push(entity);
          return entity;
        },
        remove: (entity: any) => entities.splice(entities.indexOf(entity), 1)
      },
      scene: { pick: () => picked },
      isDestroyed: () => destroyed
    };
    return render(<Probe viewer={viewer} onRender={h => { hook = h; }} />);
  };
  const markers = () => entities.map(e => ({ ...e.position, alpha: e.billboard.color.alpha }));
  const entityAt = (latitude: number) => entities.find(e => e.position.latitude === latitude);

  beforeEach(() => {
    update({ eruptions: [], currentEruption: undefined, selectedEruptionId: undefined });
    store.setSelectedEruption.mockReset();
    entities = [];
    picked = undefined;
    destroyed = false;
  });

  it("marks each vent, fading all but the foreground eruption's marker", () => {
    renderHook();
    update({ eruptions: [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4), eruption(3, 19.4, -155.3)] });
    expect(markers()).toEqual([
      { latitude: 19.4, longitude: -155.3, alpha: 1 },
      { latitude: 19.5, longitude: -155.4, alpha: 0.4 }
    ]);

    update({ selectedEruptionId: 2 });
    expect(markers()).toEqual([
      { latitude: 19.4, longitude: -155.3, alpha: 0.4 },
      { latitude: 19.5, longitude: -155.4, alpha: 1 }
    ]);
  });

  it("removes the markers when the eruption history is cleared, and on unmount", () => {
    const { unmount } = renderHook();
    update({ eruptions: [eruption(1, 19.4, -155.3)] });
    expect(entities.length).toBe(1);
    update({ eruptions: [] });
    expect(entities.length).toBe(0);

    update({ eruptions: [eruption(1, 19.4, -155.3)] });
    unmount();
    expect(entities.length).toBe(0);
  });

  it("selects the clicked marker's eruption", () => {
    renderHook();
    update({ eruptions: [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4)] });
    picked = { id: entityAt(19.4) };
    expect(hook.getSelectableEruptionAt(position)).toBe(1);
    hook.selectVentMarkerAt(position);
    expect(store.setSelectedEruption).toHaveBeenCalledWith(1);
  });

  it("reports whether another click on the marker would change the selection", () => {
    renderHook();
    store.setSelectedEruption.mockImplementation((id: number) => update({ selectedEruptionId: id }));
    update({ eruptions: [eruption(1, 19.4, -155.3), eruption(2, 19.4, -155.3), eruption(3, 19.5, -155.4)] });

    // Cesium keeps picking the marker it drew before the selection rebuilt the markers
    picked = { id: entityAt(19.4) };
    // a shared vent steps on to its next eruption
    expect(hook.selectVentMarkerAt(position)).toBe(true);
    expect(store.selectedEruptionId).toBe(2);
    // by the next click, Cesium has drawn the rebuilt markers
    picked = { id: entityAt(19.4) };
    expect(hook.selectVentMarkerAt(position)).toBe(true);
    expect(store.selectedEruptionId).toBe(1);

    // a vent with one eruption has nothing more to select
    picked = { id: entityAt(19.5) };
    expect(hook.selectVentMarkerAt(position)).toBe(false);
    expect(store.selectedEruptionId).toBe(3);
  });

  it("ignores clicks that wouldn't change the selection", () => {
    renderHook();
    update({ eruptions: [eruption(1, 19.4, -155.3), eruption(2, 19.5, -155.4)] });

    // the foreground eruption's own marker
    picked = { id: entityAt(19.5) };
    expect(hook.getSelectableEruptionAt(position)).toBeUndefined();

    // an entity that isn't a vent marker, such as a flag
    picked = { id: { name: "flag" } };
    expect(hook.getSelectableEruptionAt(position)).toBeUndefined();

    // while an eruption is in progress
    picked = { id: entityAt(19.4) };
    update({ currentEruption: {} });
    expect(hook.getSelectableEruptionAt(position)).toBeUndefined();
    hook.selectVentMarkerAt(position);
    expect(store.setSelectedEruption).not.toHaveBeenCalled();
  });

  it("forgets its markers when the viewer is destroyed before unmount", () => {
    const { unmount } = renderHook();
    update({ eruptions: [eruption(1, 19.4, -155.3)] });
    destroyed = true;
    unmount();
    // the destroyed viewer's entities are left alone
    expect(entities.length).toBe(1);
  });
});
