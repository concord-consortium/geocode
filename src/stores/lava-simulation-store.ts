import { Math as CSMath } from "@cesium/core";
import { KmlDataSource } from "@cesium/engine";
import { observable } from "mobx";
import { types } from "mobx-state-tree";
import { DataRow, DataTable, DataTableType } from "../models/data-table";
import { Eruption, EruptionType, kSingleEruptionId, MultirunEruptions } from "../models/eruption";
import {
  defaultEruptionVolume, defaultResidual, defaultShowWindPattern, defaultVentLatitude, defaultVentLongitude,
  flagLabels, kSquareMetersPerAcre, maxFlags
} from "../simulations/lava-coder/lava-constants";
import LavaWorker from "../simulations/lava-coder/lava.worker";
import { AsciiRaster } from "../simulations/lava-coder/parse-ascii-raster";
import VogWorker from "../simulations/lava-coder/vog.worker";
import { EruptionFootprint, FlagLocation, GridBounds, WindPattern } from "../types/lava-coder/lava-coder-types";
import { pointInPolygon } from "../utilities/geometry-utils";
import { isPointOnIsland } from "../utilities/lava-coder/molasses-utils";
import { LavaSimulationAuthorSettings, LavaSimulationAuthorSettingsProps } from "./stores";
import { uiStore } from "./ui-store";

// Saving the lava elevations in the MST model is very slow, so we save it separately.
// But that means that when this is updated, another observable feature (like an eruption's coveredCells or pulseCount)
// needs to be updated to trigger reactions. And if we need to save the lava elevations for save/load or some other
// purpose, this variable should be saved in the MST model.
export let lavaElevations: number[][] | undefined;
// The latitude/longitude bounds of the rectangle containing all lava
export let gridBounds: GridBounds | undefined;

export let vogConcentrations: number[][] | undefined;
export let vogBounds: GridBounds | undefined;

// Kept outside the MST model for the same reason as lavaElevations.
export const eruptionFootprints = new Map<number, EruptionFootprint>();

function countCoveredCells(_lavaElevations: number[][]) {
  let coveredCells = 0;
  _lavaElevations.forEach(row => {
    row.forEach(lavaElevation => {
      if (lavaElevation > 0) {
        coveredCells++;
      }
    });
  });
  return coveredCells;
}

export const LavaSimulationStore = types
  .model("lavaSimulation", {
    residual: defaultResidual,
    ventLatitude: defaultVentLatitude,
    ventLongitude: defaultVentLongitude,
    totalVolume: defaultEruptionVolume
  })
  .volatile((self) => ({
    paused: false,
    parameterSet: false, // At least one parameter must be set before running the simulation
    voggedCells: 0,
    dataTable: undefined as DataTableType | undefined,
    // The latest eruption begun while there was no multirun table. It is dropped when the next eruption begins.
    singleEruption: undefined as EruptionType | undefined,
    hasMultirunTable: false,
    // The eruptions begun since the multirun table was created
    multirunEruptions: MultirunEruptions.create(),
    currentEruption: undefined as EruptionType | undefined,
    selectedEruptionId: undefined as number | undefined,
    showWindPattern: defaultShowWindPattern,
    flagLocations: observable.array<FlagLocation>([]),
    raster: null as AsciiRaster | null, // AsciiRaster
    lavaWorker: null as Worker | null,
    vogWorker: null as Worker | null,
    resetCount: 0, // Used to clear the lat/long overlay when the simulation is reset
    hazardZones: null as KmlDataSource | null,
    windPattern: null as WindPattern | null
  }))
  .views((self) => ({
    canSelect(eruption?: EruptionType) {
      return !!eruption?.complete && !self.currentEruption;
    },
    get cellArea() {
      return (self.raster?.header.cellsize ?? 60) ** 2; // Default cell size is 60 meters
    },
    get eruptions() {
      const single = self.singleEruption ? [self.singleEruption] : [];
      return [...single, ...self.multirunEruptions.orderedEruptions];
    },
    get orderedMultirunEruptions() {
      return self.multirunEruptions.orderedEruptions;
    },
    get selectedEruption() {
      return self.selectedEruptionId != null ? self.multirunEruptions.getEruption(self.selectedEruptionId) : undefined;
    }
  }))
  .views((self) => ({
    // The eruptions whose finished lava is drawn on the map, oldest first
    get completedEruptions() {
      return self.eruptions.filter(eruption => eruption.complete);
    },
    eruptionAcres(eruption?: EruptionType) {
      return (eruption?.coveredCells ?? 0) * self.cellArea / kSquareMetersPerAcre;
    },
    get foregroundEruption() {
      return self.selectedEruption ?? self.multirunEruptions.latestEruption ?? self.singleEruption;
    },
    isPointOnIsland(latitude: number, longitude: number) {
      if (!self.raster) return false;
      return isPointOnIsland(latitude, longitude, self.raster);
    },
    isPointInHazardZone(latitude: number, longitude: number) {
      if (!self.hazardZones) return false;
  
      const latitudeRadians = CSMath.toRadians(latitude);
      const longitudeRadians = CSMath.toRadians(longitude);
      const hazardZoneEntities = self.hazardZones.entities.values;
      for (const entity of hazardZoneEntities) {
        if (entity.polygon?.hierarchy) {
          const hierarchy = entity.polygon.hierarchy.getValue();
          // hierarchy.positions is an array of Cartesian positions
          if (pointInPolygon(latitudeRadians, longitudeRadians, hierarchy.positions)) {
            return true;
          }
        }
      }
      return false;
    },
    lavaDepthAtPoint(latitude: number, longitude: number) {
      if (!lavaElevations || !gridBounds) return 0;

      const { east, north, south, west } = gridBounds;
      const column = Math.floor((longitude - west) / (east - west) * lavaElevations[0].length);
      const row = Math.floor((north - latitude) / (north - south) * lavaElevations.length);
      if (row < 0 || row >= lavaElevations.length || column < 0 || column >= lavaElevations[0].length) {
        return 0;
      }
      return lavaElevations[row][column];
    },
    vogConcentrationAtPoint(latitude: number, longitude: number) {
      if (!vogConcentrations || !vogBounds) return 0;

      const { east, north, south, west } = vogBounds;
      const column = Math.floor((longitude - west) / (east - west) * vogConcentrations[0].length);
      const row = Math.floor((north - latitude) / (north - south) * vogConcentrations.length);
      if (row < 0 || row >= vogConcentrations.length || column < 0 || column >= vogConcentrations[0].length) {
        return 0;
      }
      return vogConcentrations[row][column];
    }
  }))
  .views((self) => ({
    get acresCovered() {
      return self.eruptionAcres(self.foregroundEruption);
    },
    get pulseCount() {
      return self.foregroundEruption?.pulseCount ?? 0;
    },
    // Only saved eruptions are numbered. Their ids count up from 1.
    get runNumber() {
      const eruption = self.foregroundEruption;
      return eruption && eruption !== self.singleEruption ? eruption.id : undefined;
    }
  }))
  .views((self) => ({
    get runLabelPrefix() {
      return self.runNumber != null ? `Run ${self.runNumber} – ` : "";
    }
  }))
  .actions((self) => ({
    addFlagLocation(flag: FlagLocation) {
      if (self.flagLocations.length < maxFlags) {
        self.flagLocations.push({ label: flagLabels[self.flagLocations.length], ...flag });
      }
    },
    addRowToTable(flag: FlagLocation) {
      self.dataTable?.addRow(DataRow.create({ label: "", ...flag }));
    },
    beginEruption() {
      const incompleteEruption = self.currentEruption;
      self.currentEruption = undefined;
      if (incompleteEruption && incompleteEruption !== self.singleEruption) {
        self.multirunEruptions.removeEruption(incompleteEruption.id);
      }
      self.singleEruption = undefined;
      eruptionFootprints.delete(kSingleEruptionId);
      self.selectedEruptionId = undefined;

      const { residual, totalVolume, ventLatitude, ventLongitude } = self;
      const settings = { residual, totalVolume, ventLatitude, ventLongitude };
      if (self.hasMultirunTable) {
        self.currentEruption = self.multirunEruptions.addEruption(settings);
      } else {
        self.singleEruption = Eruption.create({ id: kSingleEruptionId, ...settings });
        self.currentEruption = self.singleEruption;
      }
    },
    clearDataTable() {
      self.dataTable = undefined;
    },
    clearEruptions() {
      self.currentEruption = undefined;
      self.selectedEruptionId = undefined;
      self.singleEruption = undefined;
      self.multirunEruptions.clear();
      eruptionFootprints.clear();
    },
    clearFlagPositions() {
      self.flagLocations.clear();
    },
    clearMultirunTable() {
      self.hasMultirunTable = false;
    },
    completeEruption() {
      const eruption = self.currentEruption;
      if (!eruption) return;

      if (lavaElevations?.length && gridBounds) {
        eruptionFootprints.set(eruption.id, { grid: lavaElevations, bounds: gridBounds, imageUrls: {} });
      }
      eruption.setComplete();
      self.currentEruption = undefined;
    },
    countCoveredCells(grid?: number[][]) {
      if (grid) self.currentEruption?.setCoveredCells(countCoveredCells(grid));
    },
    countVoggedCells(grid: number[][]) {
      self.voggedCells = countCoveredCells(grid);
    },
    newDataTable() {
      self.dataTable = DataTable.create();
    },
    newMultirunTable() {
      self.hasMultirunTable = true;
    },
    pause() {
      self.paused = true;
      self.lavaWorker?.postMessage({ type: "pause" });
      self.vogWorker?.postMessage({ type: "pause" });
    },
    setShowWindPattern(display: boolean) {
      self.showWindPattern = display;
    },
    setRaster(raster: AsciiRaster) {
      self.raster = raster;
    },
    setResidual(residual: number) {
      self.residual = residual;
      self.parameterSet = true;
    },
    setSelectedEruption(id: number | undefined) {
      if (id == null) {
        self.selectedEruptionId = undefined;
        return;
      }

      if (!self.canSelect(self.multirunEruptions.getEruption(id))) return;

      self.selectedEruptionId = id;
    },
    setTotalVolume(totalVolume: number) {
      self.totalVolume = totalVolume;
      self.parameterSet = true;
    },
    setVentLocation(latitude: number, longitude: number) {
      self.ventLatitude = latitude;
      self.ventLongitude = longitude;
      self.parameterSet = true;
    },
    setHazardZones(hazardZones: KmlDataSource) {
      self.hazardZones = hazardZones;
    },
    setWindPattern(pattern: WindPattern | null) {
      self.windPattern = pattern;
    },
    unpause() {
      self.paused = false;
      self.lavaWorker?.postMessage({ type: "unpause" });
      self.vogWorker?.postMessage({ type: "unpause" });
    },
  }))
  .actions((self) => ({
    loadAuthorSettingsData: (data: LavaSimulationAuthorSettings) => {
      Object.keys(data).forEach((key: LavaSimulationAuthorSettingsProps) => {
        // annoying `as any ... as any` is needed because we're mixing bool and non-bool props, which combine to never
        // see https://github.com/microsoft/TypeScript/issues/31663
        (self[key] as any) = data[key] as any;
      });
    },
    resetDefaults: () => {
      self.setShowWindPattern(defaultShowWindPattern);
      self.setResidual(defaultResidual);
      self.setTotalVolume(defaultEruptionVolume);
      self.setVentLocation(defaultVentLatitude, defaultVentLongitude);
      self.setWindPattern(null);
      self.parameterSet = false;
    },
    updateEruption(pulseCount: number, complete?: boolean) {
      self.currentEruption?.setPulseCount(pulseCount);
      self.countCoveredCells(lavaElevations);
      if (complete) self.completeEruption();
    }
  }))
  .actions((self) => ({
    runSimulation(sim: "lava" | "vog" | "both", onFinish?: () => void) {
      if (!self.raster) return;

      let completeSims = 0;
      const completeSim = () => {
        if (++completeSims >= (sim === "both" ? 2 : 1)) {
          onFinish?.();
        }
      };

      const parameters = {
        pulses: uiStore.pulsesPerEruption,
        pulseVolume: self.totalVolume / uiStore.pulsesPerEruption,
        raster: self.raster,
        residual: self.residual,
        totalVolume: self.totalVolume,
        ventLatitude: self.ventLatitude,
        ventLongitude: self.ventLongitude,
        windPattern: self.windPattern
      };

      const runLava = sim === "lava" || sim === "both";
      const runVog = sim === "vog" || sim === "both";
      if (runLava) {
        if (self.lavaWorker) {
          self.lavaWorker.terminate();
        }

        self.beginEruption();

        self.lavaWorker = new LavaWorker();
        let lastStepTime = Date.now();
        self.lavaWorker.onmessage = (e) => {
          try {
            const { complete, status } = e.data;
            if (status === "updatedGrid") {
              lavaElevations = e.data.grid;
              gridBounds = e.data.gridBounds;
              self.updateEruption(e.data.pulseCount, complete);

              if (complete) completeSim();
            } else if (status === "step") {
              const stepDuration = Date.now() - lastStepTime;
              lastStepTime = Date.now();
              if (runVog) {
                self.vogWorker?.postMessage({ type: "step" });
                // The vog simulation has twice as many steps as the lava simulation
                setTimeout(() => self.vogWorker?.postMessage({ type: "step", complete }), stepDuration / 2);
              }
            }
          } catch (error) {
            console.error("Error handling worker message:", error, e);
          }
        };

        self.lavaWorker.postMessage({ type: "run", parameters });
      }

      if (runVog) {
        if (self.vogWorker) {
          self.vogWorker.terminate();
        }

        // Clear flag location vog concentrations
        self.flagLocations.forEach(flag => {
          flag.vogConcentration = 0;
        });

        self.vogWorker = new VogWorker();
        self.vogWorker.onmessage = (e) => {
          try {
            const { complete, status } = e.data;
            if (status === "updatedVog") {
              vogConcentrations = e.data.grid;
              vogBounds = e.data.gridBounds;
              self.countVoggedCells(e.data.grid);

              // Update flag location vog concentrations
              self.flagLocations.forEach(flag => {
                const vogConcentration = self.vogConcentrationAtPoint(flag.latitude, flag.longitude);
                flag.vogConcentration = Math.max(flag.vogConcentration ?? 0, vogConcentration);
              });

              if (complete) completeSim();
            }
          } catch (error) {
            console.error("Error handling vog worker message:", error, e);
          }
        };

        self.vogWorker.postMessage({ type: "setup", parameters });
        // If the lava simulation is also running, it will manage the progress of the vog simulation
        if (!runLava) self.vogWorker.postMessage({ type: "run" });
      }
    },
    reset() {
      // Terminate the active simulation worker if it exists
      if (self.lavaWorker) {
        self.lavaWorker.terminate();
        self.lavaWorker = null;
      }
      if (self.vogWorker) {
        self.vogWorker.terminate();
        self.vogWorker = null;
      }
      lavaElevations = [];
      vogConcentrations = [];
      self.resetDefaults();
      self.clearFlagPositions();
      self.clearDataTable();
      self.clearMultirunTable();
      self.clearEruptions();
      ++self.resetCount;
    }
  }));
export const lavaSimulation = LavaSimulationStore.create({});

export type LavaSimulationModelType = typeof LavaSimulationStore.Type;
