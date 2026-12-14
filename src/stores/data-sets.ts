import { csvParse } from "d3";
import { observable, runInAction } from "mobx";
import WindDataCSV from "../assets/data/winds_Cerro_Negro.csv?raw";
import { filterStationByPositionData, positionDataUrls } from "../assets/data/seismic/position-time-data";

interface DatasetCase {[key: string]: number | Date; }
export type Dataset = DatasetCase[];
interface DatasetLibrary {[name: string]: Dataset; }

type DatasetName = "Wind Data";         // currently only one option
export const WIND_DATA = "Wind Data";

export interface Range {min: number | Date; max: number | Date; }
export interface Filter {[key: string]: number | Range; }
export interface TimeRange {from?: Date; to?: Date; duration?: number; }
export interface ProtoTimeRange {from?: string; to?: string; duration?: number; }

// csvParse gives every value as a string. For now we know they are all numbers, so we can quick-convert
const WindDataSet: Dataset = csvParse(WindDataCSV).map((item: any) => {
  for (const key of Object.keys(item)) {
    item[key] = parseFloat(item[key]);
  }
  return item;
});

const datasets: {[key in DatasetName]: any} = {
  [WIND_DATA]: WindDataSet
};

// We're treating the position data sets separately, instead of trying to shoe-horn into the
// `datasets` object, since we always know if we're trying to get one or the other.
// Each station's data is a separate file, downloaded the first time it's needed.
export type GPSLoadState = "loading" | "loaded" | "failed";
const PositionTimeDataSets: DatasetLibrary = {};
// The pending or completed download for each station. Sharing the promise means that callers
// asking for the same station at once share one download.
const positionDataRequests = new Map<string, Promise<Dataset>>();
const positionDataLoadStates = observable.map<string, GPSLoadState>();

// a download that takes longer than this fails, so that it can be tried again
export const POSITION_DATA_TIMEOUT_MS = 30000;
const POSITION_DATA_COLUMNS = ["Date", "North (mm)", "East (mm)"];

const parsePositionData = (text: string, url: string): Dataset => {
  const rows = csvParse(text);
  // a server or network can answer with something other than the CSV, such as an HTML page
  if (!rows.length || POSITION_DATA_COLUMNS.some(column => !rows.columns.includes(column))) {
    throw new Error(`${url} is not GPS position data.`);
  }
  return rows.map((item: any) => {
    for (const key of Object.keys(item)) {
      if (key === "Date") {
        item[key] = new Date(item[key]);
      } else {
        item[key] = parseFloat(item[key]);
      }
    }
    return item;
  });
};

const fetchPositionData = async (name: string): Promise<Dataset> => {
  const url = (positionDataUrls as Record<string, string>)[name];
  if (!url) throw new Error(`There is no position data for GPS station ${name}.`);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), POSITION_DATA_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Downloading ${url} failed with status ${response.status}.`);
    return parsePositionData(await response.text(), url);
  } finally {
    clearTimeout(timeout);
  }
};

export const Datasets = {

  getAllData(name: DatasetName) {
    return datasets[name];
  },

  getRandomSampleWithReplacement(dataset: Dataset, sampleSize: number): Dataset {
    if (!dataset) return [];
    const samples = [];
    for (let i = 0; i < sampleSize; i++) {
      samples.push(dataset[Math.floor(Math.random() * dataset.length)]);
    }
    return samples;
  },

  getRandomSampleWithoutReplacement(dataset: Dataset, sampleSize: number): Dataset {
    if (!dataset) return [];
    const indices: number[] = [];
    const samples = new Array(sampleSize);
    for (let i = 0; i < sampleSize; i++ ) {
        const j = Math.floor(Math.random() * (dataset.length - i) + i);
        samples[i] = dataset[indices[j] === undefined ? j : indices[j]];
        indices[j] = indices[i] === undefined ? i : indices[i];
    }
    return samples;
  },

  filter(dataset: Dataset, filter: Filter): Dataset {
    if (!dataset) return [];

    return dataset.filter(item => {

      return Object.keys(filter).every(key => {
        const itemValue = item[key];
        const filterValue = filter[key];

        if (key === "only_stations_with_position_history" && filterValue) {
          // special-case
          return filterStationByPositionData(item);
        }

        if (typeof filterValue === "number") {
          return itemValue === filterValue;
        } else {
          return itemValue >= filterValue.min && itemValue <= filterValue.max;
        }
      });
    });
  },

  /**
   * Downloads a GPS station's position data, if it hasn't been downloaded yet.
   * After the promise resolves, getGPSPositionTimeData returns the station's data.
   */
  loadGPSPositionTimeData(name: string): Promise<Dataset> {
    let request = positionDataRequests.get(name);
    if (!request) {
      runInAction(() => positionDataLoadStates.set(name, "loading"));
      request = fetchPositionData(name).then(
        dataSet => {
          PositionTimeDataSets[name] = dataSet;
          runInAction(() => positionDataLoadStates.set(name, "loaded"));
          return dataSet;
        },
        error => {
          console.warn(`The GPS data for station ${name} could not be downloaded.`, error);
          // forget the failed download, so that a later request tries again
          positionDataRequests.delete(name);
          runInAction(() => positionDataLoadStates.set(name, "failed"));
          throw error;
        });
      positionDataRequests.set(name, request);
    }
    return request;
  },

  // observable, so components re-render when a station's download starts, finishes or fails
  getGPSLoadState(name: string): GPSLoadState | undefined {
    return positionDataLoadStates.get(name);
  },

  // Returns the station's data, or undefined data if it hasn't been downloaded (see loadGPSPositionTimeData).
  getGPSPositionTimeData(name: string, timeRange?: TimeRange) {
    const dataSet = (PositionTimeDataSets as any)[name] as Dataset;
    let dataOffset = 0;
    let filteredDataSet = Array.isArray(dataSet) ? [...dataSet] : dataSet;
    if (timeRange) {
      if (timeRange.from) {
        const offsetIndex = filteredDataSet.findIndex(d => (d.Date as Date) >= timeRange.from!);
        if (offsetIndex > 0) {
          dataOffset = offsetIndex;
        }
        filteredDataSet = filteredDataSet.filter(d => (d.Date as Date) >= timeRange.from!);
      }
      if (timeRange.to) {
        filteredDataSet = filteredDataSet.filter(d => (d.Date as Date) <= timeRange.to!);
      }
      if (timeRange.duration) {
        if (timeRange.to) {
          filteredDataSet = filteredDataSet.splice(dataSet.length - timeRange.duration, timeRange.duration);
        } else {
          filteredDataSet = filteredDataSet.splice(0, timeRange.duration);
        }
      }
    }
    return {data: filteredDataSet, dataOffset};
  },

};

// ** Custom info about wind data **
interface TimeParser {fields: string[]; parser: string; label: string; }
interface DataSetInfo {
  extents: {[key: string]: [number, number]};
  timeParsers: {[key: string]: TimeParser};
  axisLabel: {[key: string]: string};
}
export const WindData: DataSetInfo = {
  extents: {
    "elevation": [1450, 1600],
    "speed": [0, 23],
    "East (mm)": [-600, 100],
    "North (mm)": [-100, 700],
  },
  timeParsers: {
    date: {
      fields: ["year", "month", "day"],
      parser: "%Y-%m-%d",
      label: "%b %Y"
    },
    timeOfYear: {
      fields: ["month", "day"],
      parser: "%m-%d",
      label: "%b"
    },
    month: {
      fields: ["month"],
      parser: "%m",
      label: "%b"
    },
    year: {
      fields: ["year"],
      parser: "%Y",
      label: "%Y"
    },
    hour: {
      fields: ["hour"],
      parser: "%H",
      label: "%I%p"
    }
  },
  axisLabel: {
    "speed": "Wind Speed (m/s)",
    "timeOfYear": "Time of year",
    "direction": "Direction (degrees)",
    "West (mm)": "West movement",
    "East (mm)": "East movement",
    "North (mm)": "North movement",
    "South (mm)": "South movement"
  }
};
