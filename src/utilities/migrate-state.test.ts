import testMigrations from "../assets/test/test-serialization.json";
import { migrate } from "./migrate-state";

describe("stores", () => {
  it("we can migrate old state to the most recent state", () => {
    for (const test of testMigrations.tests) {
      const migratedState = migrate(test.oldState);
      expect(migratedState).toEqual(test.expectedConvertedState);
    }
  });

  describe("the initial camera view", () => {
    const savedState = (version: number, unitName: string, uiStore: object) => ({
      version,
      state: {
        unit: { name: unitName }, blocklyStore: {}, tephraSimulation: {}, seismicSimulation: {}, lavaSimulation: {},
        uiStore
      }
    });

    it("stays tilted for LavaCoder state saved before the setting existed", () => {
      const migrated = migrate(savedState(3, "LavaCoder", { mapType: "street" }));
      expect(migrated.version).toBe(4);
      expect(migrated.state.uiStore).toEqual({ mapType: "street", initialCameraView: "tilted" });
    });

    it("isn't set for the other units", () => {
      expect(migrate(savedState(3, "Tephra", {})).state.uiStore).toEqual({});
    });

    it("keeps the saved view", () => {
      const migrated = migrate(savedState(4, "LavaCoder", { initialCameraView: "topDown" }));
      expect(migrated.state.uiStore.initialCameraView).toBe("topDown");
    });
  });
});
