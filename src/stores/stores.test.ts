import { deserializeState, getSavableStateAuthor, serializeState, updateStores } from "./stores";
import { uiStore } from "./ui-store";
import { CURRENT_SERIALIZATION_VERSION } from "../utilities/migrate-state";

// The stores import ES-module-only packages, which Jest can't load. Loading saved state needs none of them.
jest.mock("delaunator", () => ({}));
jest.mock("d3", () => ({}));
jest.mock("./data-sets", () => ({}));

describe("loading saved state", () => {
  const savedState = (uiSettings: object) => ({
    version: CURRENT_SERIALIZATION_VERSION,
    state: {
      unit: { name: "LavaCoder" }, blocklyStore: {}, tephraSimulation: {}, seismicSimulation: {}, lavaSimulation: {},
      uiStore: uiSettings
    }
  });
  const load = (state: object) => updateStores(deserializeState(state));

  describe("sets the initial camera view", () => {
    // Each test starts from the other view, to show that loading sets it.
    it("to top-down when there is no saved state", () => {
      load(savedState({ initialCameraView: "tilted" }));
      expect(uiStore.initialCameraView).toBe("tilted");
      load({});
      expect(uiStore.initialCameraView).toBe("topDown");
    });

    it("to top-down for an activity saved before the setting existed", () => {
      load(savedState({ initialCameraView: "tilted" }));
      expect(uiStore.initialCameraView).toBe("tilted");
      load(savedState({ mapType: "street" }));
      expect(uiStore.initialCameraView).toBe("topDown");
      expect(uiStore.mapType).toBe("street");
    });

    it("to the view an author saved", () => {
      load(savedState({}));
      expect(uiStore.initialCameraView).toBe("topDown");
      load(savedState({ initialCameraView: "tilted" }));
      expect(uiStore.initialCameraView).toBe("tilted");
    });
  });

  it("saves the initial camera view, so that it loads again", () => {
    load(savedState({ initialCameraView: "tilted" }));
    const saved = JSON.parse(JSON.stringify(serializeState(getSavableStateAuthor())));
    load({});
    expect(uiStore.initialCameraView).toBe("topDown");
    load(saved);
    expect(uiStore.initialCameraView).toBe("tilted");
  });
});
