import Interpreter from "js-interpreter";
import { StationData } from "../deformation";
import { IBlocklyWorkspace } from "../interfaces";
import { maxFlags } from "../simulations/lava-coder/lava-constants";
import { Datasets, Dataset, Filter, ProtoTimeRange, TimeRange, WIND_DATA } from "../stores/data-sets";
import { lavaSimulation } from "../stores/lava-simulation-store";
import { ColorMethod } from "../stores/seismic-simulation-store";
import { IStore } from "../stores/stores";
import { ITephraModelParams } from "../stores/tephra-simulation-store";
import { uiStore } from "../stores/ui-store";
import { SHOW_WIND_PATTERN } from "../strings/blockly-blocks/lava/simulate-lava";
import { SHOW_GPS_STATIONS } from "../strings/blockly-blocks/seismic/seismic-gps-stations";
import { FlagLocation, WindPattern } from "../types/lava-coder/lava-coder-types";
import { loadGPSStations } from "../utilities/unavco-data";
import { loadWindPatternImage } from "../utilities/wind-pattern-images";
import { BlocklyController } from "./blockly-controller";

// the async function calls the program is waiting on, and what to call when they've all finished
interface IAsyncCalls { pending: number; onReady: Array<() => void>; }

const makeInterpreterFunc = (blocklyController: BlocklyController, store: IStore,
                             workspace: IBlocklyWorkspace, asyncCalls: IAsyncCalls) => {

  const { tephraSimulation, seismicSimulation, chartsStore, samplesCollectionsStore } = store;

  return (interpreter: any, scope: any) => {
    const addVar = (name: string, value: any) => {
      interpreter.setProperty(scope, name, value);
    };

    // the native function wraps arguments to functions as {data: any} or {properties: {data: any}[]}
    const unwrap = (args: any[]) => {
      const unwrapArg = (a: any) => {
        if (a.data !== undefined && a.data !== null) {return a.data; }
        if (a.properties) {
          const returnObject: { [key: string]: any } = {};
          const keys = Object.keys(a.properties);
          keys.forEach( (k) => {
            if (typeof a.properties[k].properties === "object") {
              returnObject[k] = unwrapArg(a.properties[k]); // recurse
            } else {
              returnObject[k] = a.properties[k].data;
            }
          });
          return returnObject;
        }
      };
      const modifiedArgs = args.map(unwrapArg);
      return modifiedArgs;
    };
    // blocks pass their arguments as a single object
    const firstParam = (args: any[]) => unwrap(args)[0] as any;

    const addFunc = (name: string, func: (args: any) => any) => {
      const unwrappingFunction = (...args: any) => func(firstParam(args));
      const wrapped = interpreter.createNativeFunction(unwrappingFunction);
      addVar(name, wrapped);
    };

    // The program waits until `done` is called. js-interpreter calls the function first and pauses only
    // afterwards, so `done` must not be called synchronously: if it were, the program would never resume.
    // Calling it from a promise's `then` is safe, since `then` always calls back asynchronously.
    // `isCurrent` reports whether this program is still the one loaded (see currentInterpreter); a function
    // should not call `done` once it isn't.
    const addAsyncFunc = (name: string,
                          func: (args: any, done: (result?: any) => void, isCurrent: () => boolean) => void) => {
      const unwrappingFunction = (...args: any) => {
        const callback = args.pop();
        const params = firstParam(args);
        asyncCalls.pending++;
        // `result` becomes the call's value in the program, like the value a function added with addFunc returns,
        // so data must be wrapped in `{ data: ret }` the same way
        const done = (result?: any) => {
          asyncCalls.pending--;
          callback(result);
          if (asyncCalls.pending === 0) {
            asyncCalls.onReady.splice(0).forEach(onReady => onReady());
          }
        };
        func(params, done, () => interpreter === currentInterpreter);
      };
      addVar(name, interpreter.createAsyncFunction(unwrappingFunction));
    };

    // stops the program, so it isn't resumed
    const throwDownloadError = (what: string) => {
      blocklyController.throwError(`${what} could not be downloaded.\n` +
                                   "Check your internet connection, or reload the page, and run the program again.");
    };

    /** ==== Molasses simulation functions ==== */

    const checkNumber = (value: number, variableName: string, min: number, max: number) => {
      if (typeof value !== "number" || isNaN(value) || value < min || value > max) {
        const errorPart1 = `The value for ${variableName} is outside of the acceptable range. `;
        const errorPart2 = `You must set a value between ${min} and ${max}.`;
        blocklyController.throwError(`${errorPart1}${errorPart2}`);
        return false;
      }
      return true;
    };

    addFunc("setMolassesEruptionVolume", (volume: number) => {
      if (!checkNumber(volume, "eruption volume", uiStore.minEruptionVolume, uiStore.maxEruptionVolume)) return;
      lavaSimulation.setTotalVolume(volume);
    });
    addFunc("setMolassesLavaThickness", (height: number) => {
      if (!checkNumber(height, "lava thickness", uiStore.minLavaThickness, uiStore.maxLavaThickness)) return;
      lavaSimulation.setResidual(height);
    });
    addFunc("setMolassesVentLocation", (params: {lat: number, long: number}) => {
      const { lat, long } = params;
      if (lat == null || typeof lat !== "number" || long == null || typeof long !== "number") {
        blocklyController.throwError("You must set a latitude and longitude for the vent location.");
        return;
      }
      if (!lavaSimulation.isPointInHazardZone(lat, long)) {
        const error1 = "The vent location must be in a hazard zone.";
        const error2 = "Use the Lat/Long tool to select a location in a yellow or green hazard zone.";
        blocklyController.throwError(`${error1} ${error2}`);
        return;
      }
      lavaSimulation.setVentLocation(lat, long);
    });
    addFunc("setWindPattern", (pattern: WindPattern) => {
      lavaSimulation.setWindPattern(pattern);
    });
    // The pattern's image is downloaded the first time a program shows it.
    addAsyncFunc("showWindPattern", (_params, done, isCurrent) => {
      const { windPattern } = lavaSimulation;
      if (windPattern == null) {
        blocklyController.throwError(`You must set the wind pattern before the "${SHOW_WIND_PATTERN}" block.`);
        return;
      }
      loadWindPatternImage(windPattern).then(
        () => {
          if (!isCurrent()) return;
          lavaSimulation.setShowWindPattern(true);
          done();
        },
        () => {
          if (isCurrent()) throwDownloadError("The wind pattern image");
        });
    });

    addFunc("checkDefaultParameters", () => {
      if (!lavaSimulation.parameterSet) {
        const error = "You must set at least one lava simulation parameter before computing and visualizing lava flow.";
        blocklyController.throwError(error);
      }
    });

    addFunc("checkWindPattern", () => {
      if (lavaSimulation.windPattern == null) {
        const error = "You must set the wind pattern before computing and visualizing vog.";
        blocklyController.throwError(error);
      }
    });

    // the program waits for each simulation to complete before continuing
    const runSimulation = (sim: "lava" | "vog" | "both") =>
      (_args: any, done: () => void, isCurrent: () => boolean) => {
        if (!lavaSimulation.raster) {
          // the simulation can't start, and so would never finish
          blocklyController.throwError("The map's elevation data hasn't finished loading. " +
                                       "Wait a moment and run the program again.");
          return;
        }
        lavaSimulation.runSimulation(sim, () => { if (isCurrent()) done(); });
      };
    addAsyncFunc("runMolassesSimulation", runSimulation("lava"));
    addAsyncFunc("runVogSimulation", runSimulation("vog"));
    addAsyncFunc("runMolassesVogSimulation", runSimulation("both"));

    addFunc("addFlagLocation", (args) => {
      if (lavaSimulation.flagLocations.length >= maxFlags) {
        blocklyController.throwError(`You cannot add more than ${maxFlags} flag locations.`);
        return;
      }

      const { location, color, name } = args;
      const { lat: latitude, long: longitude } = location;
      if (latitude == null || longitude == null) {
        blocklyController.throwError("You must set a latitude and longitude for the flag location.");
        return;
      }
      if (!lavaSimulation.isPointOnIsland(latitude, longitude)) {
        blocklyController.throwError("The flag location must be on the island.");
        return;
      }

      lavaSimulation.addFlagLocation({ color, name, latitude, longitude });
    });

    addFunc("createTable", () => {
      if (lavaSimulation.dataTable) {
        blocklyController.throwError("There cannot be more than one data table in the LavaCoder.");
        return;
      }

      lavaSimulation.newDataTable();
    });

    addFunc("createMultirunTable", () => {
      if (lavaSimulation.hasMultirunTable) {
        blocklyController.throwError("There cannot be more than one multirun data table in the LavaCoder.");
        return;
      }

      lavaSimulation.newMultirunTable();
      uiStore.displayTable();
    });

    function checkFlag(flagName: string) {
      if (!flagName) blocklyController.throwError("You must select a flag.");

      return !!flagName;
    }

    function getFlag(flagName: string) {
      if (!checkFlag(flagName)) return;

      const flag = lavaSimulation.flagLocations.find(f => f.name === flagName);
      if (!flag) blocklyController.throwError(`Flag "${flagName}" not found.`);

      return flag;
    }

    function getRow(flagName: string, errorMessage: string) {
      const row = lavaSimulation.dataTable?.rows.find(r => r.name === flagName);

      if (!row) blocklyController.throwError(errorMessage);

      return row;
    }

    function checkVogConcentration(flag: FlagLocation) {
      if (flag.vogConcentration == null) {
        blocklyController.throwError(`You must add a flag before running the simulation to compute its vog impact.`);
      }

      return flag.vogConcentration != null;
    }

    addFunc("addRowToTable", (flagName: string) => {
      if (!lavaSimulation.dataTable) {
        blocklyController.throwError("You must create a data table before adding rows.");
        return;
      }

      const flag = getFlag(flagName);
      if (!flag) return;

      lavaSimulation.addRowToTable(flag);
    });

    addFunc("computeLava", (flagName: string) => {
      if (!checkFlag(flagName)) return;

      const row = getRow(flagName, `You must add a row for "${flagName}" before you can compute its lava flow.`);
      if (!row) return;

      row.setLavaDepth(lavaSimulation.lavaDepthAtPoint(row.latitude, row.longitude));
    });

    addFunc("computeVog", (flagName: string) => {
      const flag = getFlag(flagName);
      if (!flag) return;

      if (!checkVogConcentration(flag)) return;

      const row = getRow(flagName, `You must add a row for "${flagName}" before you can compute its vog impact.`);
      if (!row) return;

      if (flag.vogConcentration != null) row.setVogConcentration(flag.vogConcentration);
    });

    addFunc("lavaImpact", (flagName: string) => {
      const flag = getFlag(flagName);
      if (!flag) return;

      return { toBoolean: () => lavaSimulation.lavaDepthAtPoint(flag.latitude, flag.longitude) > 0 };
    });

    addFunc("vogImpact", (flagName: string) => {
      const flag = getFlag(flagName);
      if (!flag) return;

      if (!checkVogConcentration(flag)) return;

      return { toBoolean: () => flag.vogConcentration != null ? flag.vogConcentration > 0 : false };
    });

    addFunc("addData", (flagName: string) => {
      if (!checkFlag(flagName)) return;

      const row = getRow(flagName, `You must add a row for "${flagName}" before you can display its lava impact.`);
      if (!row) return;

      row.setDisplayData(true);
    });

    /** ==== Tephra simulation model setters ==== */

    addFunc("setModelParams", (params: ITephraModelParams) => {
      tephraSimulation.setModelParams(params);
    });
    addFunc("setWindDirection", (direction: number) => {
      if (direction === undefined) {
        blocklyController.throwError("You must set a value for the wind direction.");
        return;
      }
      tephraSimulation.setWindDirection(direction);
    });

    addFunc("setWindspeed", (speed: number) => {
      if (speed === undefined) {
        blocklyController.throwError("You must set a value for the wind speed.");
        return;
      }
      tephraSimulation.setWindSpeed(speed);
    });

    addFunc("setWindspeedAndDirection", (windSample?: any) => {
      if (windSample) {
        tephraSimulation.setWindSpeed(windSample.speed);
        tephraSimulation.setWindDirection(windSample.direction);
      } else {
        blocklyController.throwError("You must add a dataset for the wind sample.");
      }
    });

    addFunc("setMass", (mass: number) => {
      if (mass === undefined) {
        blocklyController.throwError("You must set a value for the eruption mass.");
        return;
      }
      tephraSimulation.setMass(mass);
    });

    addFunc("setVolume", (volume: number) => {
      if (volume === undefined) {
        blocklyController.throwError("You must set a value for the eruption volume.");
        return;
      }
      // +9 km^3 to m^3, +3 m^3 to kg
      const massInKilograms = volume * Math.pow(10, 9 + 3);
      tephraSimulation.setMass(massInKilograms);
    });

    addFunc("setVEI", (vei: number) => {
      if (vei === undefined) {
        blocklyController.throwError("You must set a value for the eruption VEI.");
        return;
      }
      tephraSimulation.setVEI(vei);
    });

    addFunc("setColumnHeight", (height: number) => {
      if (height === undefined) {
        blocklyController.throwError("You must set a value for the eruption column height.");
        return;
      }
      tephraSimulation.setColumnHeight(height);
    });

    addFunc("setVolcano", (params: {x: number, y: number}) => {
      tephraSimulation.setVolcano(params.x, params.y);
    });

    /** ==== Run tephra simulation model ==== */

    addFunc("erupt", () => {
      tephraSimulation.erupt();
    });

    interface WindDataCase {speed: number; direction: number; }

    // Returns tephra thickness at a specific location, given by a samples collection, with various inputs
    addFunc("computeTephra", (params: {location: string, windSamples?: Dataset, vei?: number, collection: string}) => {

      const { location, windSamples, vei } = params;
      if (vei === undefined) {
        blocklyController.throwError("You must set a value for the eruption VEI.");
        return;
      }
      if (!windSamples) {
        blocklyController.throwError("You must add a dataset for the wind sample.");
        return;
      }

      const samplesLocation = samplesCollectionsStore.samplesLocation(location);
      if (!samplesLocation) {
        blocklyController.throwError("The samples location selected is not valid. Make sure you create it first.");
        return;
      }

      const samplesCollection = samplesCollectionsStore.samplesCollection(params.collection);
      if (!samplesCollection) {
        blocklyController.throwError("The data collection selected is not valid. Make sure you create it first.");
        return;
      }

      const VEI = vei;
      let windSpeed = 0;
      let windDirection = 0;
      if (windSamples && windSamples.length > 0) {
        const windSample = (Datasets.getRandomSampleWithReplacement(windSamples, 1)[0] as any) as WindDataCase;
        windSpeed = windSample.speed;
        // Wind data is stored using direction to, but we use direction from. Need to convert.
        windDirection = windSample.direction < 180 ? windSample.direction + 180 : windSample.direction - 180;
      }
      tephraSimulation.setWindSpeed(windSpeed);
      tephraSimulation.setWindDirection(windDirection);
      tephraSimulation.setVEI(VEI);

      const thickness = tephraSimulation.calculateTephraAtLocation(samplesLocation.x, samplesLocation.y);

      samplesCollection.addSample(thickness);
      chartsStore.addHistogram(samplesCollection, samplesCollection.threshold, `Tephra Thickness for ${name} (mm)`);
    });

    /** ==== Draw on tephra map ==== */

    addFunc("paintMap", () => {
      tephraSimulation.paintMap();
    });

    addFunc("addCity", (params: {x: number, y: number, name: string}) => {
      tephraSimulation.addCity(params.x, params.y, params.name);
    });

    /** ==== Data and graphing ==== */

    addAsyncFunc("getAllWindData", (_params, done, isCurrent) => {
      Datasets.loadAllData(WIND_DATA).then(
        dataset => {
          if (isCurrent()) done({ data: dataset });
        },
        () => {
          if (isCurrent()) throwDownloadError("The wind data");
        });
    });

    addFunc("sampleDataset", (params: {dataset: Dataset, sampleSize: number}) => {
      if (!params.dataset) {
        blocklyController.throwError("You must add a dataset for the wind sample.");
        return;
      }
      return {
        data: Datasets.getRandomSampleWithReplacement(params.dataset, params.sampleSize)
      };
    });

    addFunc("getSingleSample", (dataset: Dataset) => {
      if (!dataset) {
        blocklyController.throwError("You must add a dataset for the wind sample.");
        return;
      }
      // Wind data is stored using direction to, but we use direction from. Need to convert.
      const sampleData = (Datasets.getRandomSampleWithReplacement(dataset, 1)[0] as any) as WindDataCase;
      const sampleDataClone = {...sampleData};
      sampleDataClone.direction = sampleData.direction < 180 ? sampleData.direction + 180 : sampleData.direction - 180;
      return {
        data: sampleDataClone
      };
    });

    addFunc("filter", (params: {dataset: Dataset, filter: Filter, useDirectionTo?: boolean}) => {
      if (!params.dataset) {
        blocklyController.throwError("You must include a dataset to filter.");
        return;
      }
      if (params.filter) {
        for (const key in params.filter) {
          if ((params.filter[key] as any) === "ERROR") {
            // hard-code for seismic stations
            if (key === "longitude" || key === "latitude") {
              blocklyController.throwError("You can't filter on only one corner for latitude or longitude.\nPlease provide both corners, or leave them empty.");
            } else {
              blocklyController.throwError(`There is an error on the filter key "${key}"`);
            }
            return;
          } else if (key === "direction") {
            if (!params.useDirectionTo) {
              // Wind data is stored using direction to, but we use direction from. Need to convert.
              const rotate = (dir: number) => dir < 180 ? dir + 180 : dir - 180;
              if (typeof params.filter.direction === "number") {
                params.filter.direction = rotate(params.filter.direction);
              } else {
                params.filter.direction.min = rotate(params.filter.direction.min as number);
                params.filter.direction.max = rotate(params.filter.direction.max as number);
              }
            }
          }
        }
      }
      return {
        data: Datasets.filter(params.dataset, params.filter)
      };
    });

    addFunc("graphSpeedDateScatterPlot", (dataset: Dataset) => {
      if (!dataset) {
        blocklyController.throwError("You must add a dataset for the wind sample.");
        return;
      }
      chartsStore.addDateScatterChart(dataset, "speed", "Wind speed (m/s)");
    });

    addFunc("graphSpeedDirectionRadialPlot", (dataset: Dataset) => {
      if (!dataset) {
        blocklyController.throwError("You must add a dataset for the wind sample.");
        return;
      }
      chartsStore.addDirectionRadialChart(dataset, "speed", "Wind speed (m/s)");
    });

    addFunc("graphArbitraryPlot", (params: {dataset: Dataset, xAxis: string, yAxis: string}) => {
      if (!params.dataset) {
        blocklyController.throwError("You must add a dataset for the wind sample.");
        return;
      }
      chartsStore.addArbitraryChart(params.dataset, params.xAxis, params.yAxis);
    });

    /** ==== Risk level ==== */

    // addFunc("showRisk", (params: {collection: string, threshold: number}) => {
    //   samplesCollectionsStore.setSamplesCollectionRiskLevel(params.collection, params.threshold);
    // });

    /** ==== Sample Collections ==== */

    addFunc("createSampleLocation", (params: {name: string, x: number, y: number}) => {
      samplesCollectionsStore.createSamplesLocation(params);
    });

    addFunc("createSampleCollection", (params: {name: string, threshold: number}) => {
      const {name, threshold} = params;

      const oldCollection = samplesCollectionsStore.samplesCollection(name);
      if (oldCollection) {
        blocklyController.throwError("A data collection has already been created with this name.");
        return;
      }

      const collection = samplesCollectionsStore.createSamplesCollection({name, threshold});
      chartsStore.addHistogram(collection, threshold, `Tephra Thickness for ${name} (mm)`);
    });

    /** ==== Seismic methods ==== */

    // The stations are downloaded the first time a program uses them.
    addAsyncFunc("getAllGPSStations", (_params, done, isCurrent) => {
      loadGPSStations().then(
        () => {
          if (isCurrent()) done({ data: seismicSimulation.allGPSStations });
        },
        () => {
          if (isCurrent()) throwDownloadError("The GPS station data");
        });
    });

    // A program can name a station by its id, so this needs the stations too.
    addAsyncFunc("showGPSStations", (stations: StationData[] | string | undefined, done, isCurrent) => {
      // the block's input is empty, or holds something other than stations
      if (typeof stations !== "string" && !Array.isArray(stations)) {
        blocklyController.throwError(`You must connect GPS stations to the "${SHOW_GPS_STATIONS}" block.`);
        return;
      }
      loadGPSStations().then(
        () => {
          if (!isCurrent()) return;
          seismicSimulation.showGPSStations(stations);
          done();
        },
        () => {
          if (isCurrent()) throwDownloadError("The GPS station data");
        });
    });

    addFunc("showGPSStationVelocities", (show: boolean) => {
      seismicSimulation.setShowVelocityArrows(show);
    });

    addAsyncFunc("graphGPSPositions", (params: {station: string, timeRange: ProtoTimeRange},
                                       done, isCurrent) => {
      const { station, timeRange } = params;
      const fromDate = timeRange.from ? new Date(timeRange.from) : undefined;
      const toDate = timeRange.to ? new Date(timeRange.to) : undefined;

      if (timeRange.from && isNaN(fromDate as any)) {
        blocklyController.throwError("The date in the 'Start' field could not be parsed.\nPlease enter a valid date or a year.");
        return;
      }
      if (timeRange.to && isNaN(toDate as any)) {
        blocklyController.throwError("The date in the 'End' field could not be parsed.\nPlease enter a valid date or a year.");
        return;
      }
      if (fromDate && toDate && timeRange.duration && timeRange.duration > 0) {
        blocklyController.throwError(`You can't include Start and End dates as well as a Duration.\nPlease use at most two fields.`);
        return;
      }

      const validTimeRange: TimeRange = {
        from: fromDate,
        to: toDate,
        duration: timeRange.duration ? timeRange.duration : undefined,
      };
      Datasets.loadGPSPositionTimeData(station).then(
        () => {
          if (!isCurrent()) return;
          try {
            const dataset = Datasets.getGPSPositionTimeData(station, validTimeRange);
            if (!dataset.data) throw new Error(`Station ${station} has no data after downloading it.`);
            chartsStore.addArbitraryChart(dataset.data, "East (mm)", "North (mm)",
                                          `${params.station} Position over Time`, true, true, true,
                                          dataset.dataOffset, "West (mm)", "South (mm)");
          } catch (error) {
            // without this, the error would be an unhandled rejection and the program would wait forever
            console.warn(`The GPS data for station ${station} could not be graphed.`, error);
            blocklyController.throwError(`The GPS data for station ${station} could not be graphed.`);
            return;
          }
          done();
        },
        () => {
          if (isCurrent()) throwDownloadError(`The GPS data for station ${station}`);
        });
    });

    addFunc("computeDeformationBuildup", (stations: StationData[]) => {
      if (!stations || stations.length < 3) {
        blocklyController.throwError(`You must provide at least three GPS stations to compute deformation build-up.`);
      }
      seismicSimulation.setDeformationMapBounds(stations);
    });

    addFunc("renderDeformationBuildup", (method: ColorMethod) => {
      seismicSimulation.setRenderDeformationMap("logarithmic");
    });

    addFunc("renderDeformationBuildupLabels", () => {
      seismicSimulation.renderDeformationBuildupLabels();
    });

    addFunc("runDeformationModel", () => {
      seismicSimulation.startDeformationModel();
    });

    addFunc("createDeformationGraph", () => {
      seismicSimulation.reset();
      seismicSimulation.setShowDeformationGraph();
    });

    addFunc("createNewRun", () => {
        seismicSimulation.createNewRun();
    });

    addFunc("setPlateVelocity", (params: { plate: number, speed: number, direction: number | string }) => {
      if (params.speed < 0 || params.speed > seismicSimulation.deformMaxSpeed) {
        return blocklyController.throwError(`Plate speed must be between 0 and ${seismicSimulation.deformMaxSpeed} mm/year`);
      }
      // handle string input, user can enter north or south as valid direction input
      let direction = 0;
      if (typeof params.direction === "string") {
        if (params.direction.toLowerCase() === "north") {
          direction = 0;
        } else if (params.direction.toLowerCase() === "south") {
          direction = 180;
        } else {
          return blocklyController.throwError(`Plate direction must be North, South or a valid number`);
        }
      } else {
        direction = params.direction;
      }
      if (direction < 0 || direction > 360) {
        return blocklyController.throwError(`Plate direction must be between 0 and 360 degrees`);
      }
      seismicSimulation.setPlateVelocity(params.plate, params.speed, direction);
    });

    addFunc("stepDeformationModel", (params: { year: number, plate_1_speed: number, plate_2_speed: number }) => {
      if (params.plate_1_speed < 0 || params.plate_1_speed > seismicSimulation.deformMaxSpeed ||
          params.plate_2_speed < 0 || params.plate_2_speed > seismicSimulation.deformMaxSpeed) {
        return blocklyController.throwError(`Plate speed must be between 0 and ${seismicSimulation.deformMaxSpeed} mm/year`);
      }
      seismicSimulation.setPlateVelocity(1, params.plate_1_speed, 0);
      seismicSimulation.setPlateVelocity(2, params.plate_2_speed, 180);
      seismicSimulation.setApparentYear(params.year);
      seismicSimulation.saveDeformationData(params.year, params.plate_1_speed, params.plate_2_speed);
    });

    addFunc("triggerEarthquake", () => {
      seismicSimulation.triggerEarthquake();
    });

    addFunc("getDeformation", () => {
      const year = seismicSimulation.deformationModelStep - seismicSimulation.deformationModelUserEarthquakeLatestStep;
      return {data: Math.abs(year * seismicSimulation.relativeVerticalSpeed) / 1e6};
    });

    addFunc("getMaxDeformation", (friction: "low" | "medium" | "high") => {
      seismicSimulation.setDeformationCurrentFriction(friction);
      return {data: seismicSimulation.getDeformationModelMaxDisplacementBeforeEarthquakeGivenFriction(friction)};
    });

    addFunc("plotDeformationData", () => {
      seismicSimulation.setPlotOnGraph();
    });

    addFunc("setBoundaryOrientation", (angle: number) => {
      if (angle < -90 || angle > 90) {
        return blocklyController.throwError(`Boundary orientaion must be between -90º and 90º`);
      }
      seismicSimulation.setDeformationModelFaultAngle(angle);
    });

    /** ==== Utility methods ==== */

    addFunc("log", (params) => {
      // eslint-disable-next-line no-console
      console.log(params);
    });

    addFunc("logInfo", (params: any) => {
      if (params) {
        tephraSimulation.logInfo(params);
      }
    });

    addFunc("stringConcat", (params: {lv: any, rv: any}) => {
      return tephraSimulation.stringConcat(params.lv, params.rv);
    });

    /** ==== value-equals allows us to feed in blocks with wrapped data outputs ==== */

    addFunc("equals", (params: {left: any, right: any}) => {
      return {toBoolean: () => params.left === params.right};
    });

    addFunc("notEquals", (params: {left: any, right: any}) => {
      return {toBoolean: () => params.left !== params.right};
    });

    addFunc("greaterThan", (params: {left: any, right: any}) => {
      return {toBoolean: () => params.left > params.right};
    });

    addFunc("greaterThanOrEqual", (params: {left: any, right: any}) => {
      return {toBoolean: () => params.left >= params.right};
    });

    addFunc("lessThan", (params: {left: any, right: any}) => {
      return {toBoolean: () => params.left < params.right};
    });

    addFunc("lessThanOrEqual", (params: {left: any, right: any}) => {
      return {toBoolean: () => params.left <= params.right};
    });

    /** ==== Used under the hood to control highlighting and stepping ==== */

    addFunc("startStep", (blockId: number) => {
      if (workspace) {
        workspace.highlightBlock(blockId);
      }
      blocklyController.startStep();
    });

    addFunc("endStep", () => {
      blocklyController.endStep();
    });
  };
};

let lastRunID: number | null  = null;
let paused = false;
// The interpreter running the loaded program. Loading a program, which happens on a reset, an edit or when a
// run completes, replaces it.
let currentInterpreter: unknown = null;

export interface IInterpreterController {
  step: () => void;
  run: (complete: () => void) => void;
  stop: () => void;
  pause: () => void;
  // whether the program is waiting for an async function, such as a download or a simulation, to finish
  isWaiting: () => boolean;
  // calls `onReady` once the program is no longer waiting. It isn't called if the program fails or is replaced.
  whenReady: (onReady: () => void) => void;
}

export const makeInterpreterController = (code: string, blocklyController: BlocklyController,
                                          store: IStore, workspace: any) => {
  if (lastRunID) {
    window.clearTimeout(lastRunID);
  }
  const asyncCalls: IAsyncCalls = { pending: 0, onReady: [] };
  const interpreter = new Interpreter(code, makeInterpreterFunc(blocklyController, store, workspace, asyncCalls));
  currentInterpreter = interpreter;
  const step = () => {
    interpreter.step();
  };

  const run = (complete: () => void) => {
    if (lastRunID) return;

    // If we're running at slow speed (ui.speed === 0), we will call interpreter.step() with a
    // 10ms setTimeout.
    // If we're running at fast speed (ui.speed > 0), we will call interpreter.step() numerous
    // times synchronously, but we must still occasionally call it asynchronously with 0ms setTimeout,
    // or (1) the blocks won't flash, as control will never pass to the renderer, and (2) the React
    // views won't update.

    const timeout = store.uiStore.speed > 0 ? 0 : 10;
    const skip = store.uiStore.speed === 0 ? 1 :
                  store.uiStore.speed === 1 ? 2 :
                  store.uiStore.speed === 2 ? 6 : 20;
    let stepCount = 0;
    paused = false;

    function runLoop() {
      if (paused) {
        lastRunID = null;
        return;
      }
      stepCount++;
      if (interpreter.step()) {
        if (stepCount % skip === 0) {
          lastRunID = window.setTimeout(() => runLoop(), timeout);
        } else {
          runLoop();
        }
      }
      else {
        lastRunID = null;
        complete();
      }
    }
    runLoop();
  };

  const stop = () => {
    if (lastRunID) {
      window.clearTimeout(lastRunID);
      lastRunID = null;
    }
  };

  const pause = () => {
    paused = true;
  };

  const intepreterController: IInterpreterController = {
    step,
    run,
    stop,
    pause,
    isWaiting: () => asyncCalls.pending > 0,
    whenReady: (onReady: () => void) => {
      if (asyncCalls.pending > 0) {
        asyncCalls.onReady.push(onReady);
      } else {
        onReady();
      }
    }
  };

  return intepreterController;
};
