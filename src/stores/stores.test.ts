import { deserializeState, getSavableStateAuthor, serializeState, updateStores } from "./stores";
import { uiStore } from "./ui-store";

// The stores import ES-module-only packages, which Jest can't load. Loading saved state needs none of them.
jest.mock("delaunator", () => ({}));
jest.mock("d3", () => ({}));
jest.mock("./data-sets", () => ({}));

describe("loading saved state", () => {
  const savedState = (version: number, unitName: string, uiSettings: object) => ({
    version,
    state: {
      unit: { name: unitName }, blocklyStore: {}, tephraSimulation: {}, seismicSimulation: {}, lavaSimulation: {},
      uiStore: uiSettings
    }
  });
  const load = (state: object) => updateStores(deserializeState(state));

  describe("sets the initial camera view", () => {
    // Each test starts from the other view, to show that loading sets it.
    it("to top-down when there is no saved state", () => {
      load(savedState(4, "LavaCoder", { initialCameraView: "tilted" }));
      load({});
      expect(uiStore.initialCameraView).toBe("topDown");
    });

    it("to tilted for a LavaCoder activity saved before the setting existed", () => {
      load({});
      load(savedState(3, "LavaCoder", { mapType: "street" }));
      expect(uiStore.initialCameraView).toBe("tilted");
      expect(uiStore.mapType).toBe("street");
    });

    it("to the view an author saved", () => {
      load(savedState(3, "LavaCoder", {}));
      load(savedState(4, "LavaCoder", { initialCameraView: "topDown" }));
      expect(uiStore.initialCameraView).toBe("topDown");
    });

    it("to top-down for a Tephra activity saved before the setting existed", () => {
      load(savedState(3, "LavaCoder", {}));
      load(savedState(3, "Tephra", {}));
      expect(uiStore.initialCameraView).toBe("topDown");
    });
  });

  it("saves the initial camera view, so that it loads again", () => {
    load(savedState(4, "LavaCoder", { initialCameraView: "tilted" }));
    const saved = JSON.parse(JSON.stringify(serializeState(getSavableStateAuthor())));
    expect(saved.version).toBe(4);
    load({});
    load(saved);
    expect(uiStore.initialCameraView).toBe("tilted");
  });
});
