import { UnmigratedSerializedState, SerializedState } from "../stores/stores";

export const CURRENT_SERIALIZATION_VERSION = 4;

type PartialMigration = (oldState: UnmigratedSerializedState) => UnmigratedSerializedState;
type Migration = (oldState: UnmigratedSerializedState) => SerializedState;

/**
 * Version 2 adds the seismic unit, which involves new unit, blocklyStore, and seismicSimulation fields.
 * blocklyStore extracts the common blockly parts out of tephraSimulation.
 */
const migrate01to02: PartialMigration = (oldState) => {
  if (oldState.version === 1 && !oldState.state.unit) {
    // serialization with version = 1 and a unit specified is identical to version 2
    const {simulation, uiStore} = oldState.state;
    const {toolbox, initialCodeTitle, initialXmlCode, ...tephraSimulation} = simulation;
    return {
      version: 2,
      state: {
        unit: { name: "Tephra" },
        blocklyStore: {
          toolbox,
          initialCodeTitle,
          initialXmlCode,
        },
        tephraSimulation,
        seismicSimulation: {},
        uiStore: {
          ...uiStore,
          showDeformation: true,
          showRiskDiamonds: false
        }
      }
    };
  }
  return oldState as SerializedState;
};

/**
 * Version 3 adds `hasRunOnce` to the blocklyStore.
 */
const migrate02to03: PartialMigration = (oldState) => {
  if (oldState.version < 3) {
    const {unit, blocklyStore, tephraSimulation, seismicSimulation, uiStore} = oldState.state;
    return {
      version: 3,
      state: {
        unit,
        blocklyStore: {
          ...blocklyStore,
          hasRunOnce: false
        },
        tephraSimulation,
        seismicSimulation,
        lavaSimulation: {},
        uiStore,
      }
    };
  }
  return oldState as SerializedState;
};

/**
 * Version 4 adds `initialCameraView` to the uiStore. LavaCoder opened in the tilted view before the setting
 * existed, so LavaCoder state saved before version 4 keeps that view.
 */
const migrate03to04: Migration = (oldState) => {
  if (oldState.version < 4) {
    const { uiStore, ...others } = oldState.state;
    const isLavaCoder = others.unit?.name === "LavaCoder";
    return {
      version: 4,
      state: {
        ...others,
        uiStore: isLavaCoder ? { ...uiStore, initialCameraView: "tilted" } : uiStore
      }
    };
  }
  return oldState as SerializedState;
};

// final migration function must be of type Migration to ensure we output SerializedState
const migrations: Array<Migration|PartialMigration> = [
  migrate01to02,
  migrate02to03,
  migrate03to04,
];

export const migrate: Migration = (oldState: UnmigratedSerializedState) => {
  let newState = oldState;
  for (const migration of migrations) {
    newState = migration(newState);
  }
  return newState as SerializedState;
};
