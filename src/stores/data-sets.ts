import { csvParse } from "d3";
import windDataUrl from "../assets/data/winds_Cerro_Negro.csv";
import { filterStationByPositionData, positionDataUrls } from "../assets/data/seismic/position-time-data";
import { createDataLoader, fetchText, LoadState } from "../utilities/data-loader";

interface DatasetCase {[key: string]: number | Date; }
export type Dataset = DatasetCase[];

type DatasetName = "Wind Data";         // currently only one option
export const WIND_DATA = "Wind Data";

export interface Range {min: number | Date; max: number | Date; }
export interface Filter {[key: string]: number | Range; }
export interface TimeRange {from?: Date; to?: Date; duration?: number; }
export interface ProtoTimeRange {from?: string; to?: string; duration?: number; }

// csvParse gives every value as a string. Every column holds numbers, except a position CSV's Date.
const convertRow = (row: Record<string, string | undefined>): DatasetCase => {
  const item: DatasetCase = {};
  for (const key of Object.keys(row)) {
    item[key] = key === "Date" ? new Date(row[key] ?? "") : parseFloat(row[key] ?? "");
  }
  return item;
};

// Each dataset is downloaded the first time it's needed.
const datasetUrls: Record<DatasetName, string> = {
  [WIND_DATA]: windDataUrl
};
const WIND_DATA_COLUMNS = ["year", "month", "day", "hour", "elevation", "speed", "direction"];

const parseWindData = (text: string, url: string): Dataset => {
  const rows = csvParse(text, convertRow);
  // a server or network can answer with something other than the CSV, such as an HTML page
  const notWindData = () => new Error(`${url} is not wind data.`);
  if (WIND_DATA_COLUMNS.some(column => !rows.columns.includes(column))) throw notWindData();
  // a plain array, without the `columns` property csvParse adds, and without any truncated row
  const validRows = rows.filter(row => Number.isFinite(row.speed) && Number.isFinite(row.direction));
  if (!validRows.length) throw notWindData();
  return validRows;
};

const datasets = createDataLoader(async (name: string) => {
  const url = datasetUrls[name as DatasetName];
  return parseWindData(await fetchText(url), url);
}, name => `The ${name.toLowerCase()}`);

// We're treating the position data sets separately, instead of trying to shoe-horn into the
// `datasets` object, since we always know if we're trying to get one or the other.
// Each station's data is a separate file, downloaded the first time it's needed.
export type GPSLoadState = LoadState;

const POSITION_DATA_COLUMNS = ["Date", "North (mm)", "East (mm)"];

const parsePositionData = (text: string, url: string): Dataset => {
  const rows = csvParse(text, convertRow);
  // a server or network can answer with something other than the CSV, such as an HTML page
  const notPositionData = () => new Error(`${url} is not GPS position data.`);
  if (POSITION_DATA_COLUMNS.some(column => !rows.columns.includes(column))) throw notPositionData();
  // some files end in a truncated row
  const validRows = rows.filter(row => !isNaN((row.Date as Date).getTime()) &&
                                       Number.isFinite(row["North (mm)"]) && Number.isFinite(row["East (mm)"]));
  if (!validRows.length) throw notPositionData();
  return validRows;
};

const positionData = createDataLoader(async (name: string) => {
  const urls: Record<string, string> = positionDataUrls;
  const url = Object.prototype.hasOwnProperty.call(urls, name) ? urls[name] : undefined;
  if (!url) throw new Error(`There is no position data for GPS station ${name}.`);
  return parsePositionData(await fetchText(url), url);
}, name => `The GPS data for station ${name}`);

export const Datasets = {

  /** Downloads the dataset, if it hasn't been downloaded yet. */
  loadAllData(name: DatasetName): Promise<Dataset> {
    return datasets.load(name);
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
    return positionData.load(name);
  },

  getGPSLoadState(name: string): GPSLoadState | undefined {
    return positionData.getLoadState(name);
  },

  // Returns the station's data, or undefined data if it hasn't been downloaded (see loadGPSPositionTimeData).
  getGPSPositionTimeData(name: string, timeRange?: TimeRange): {data: Dataset | undefined, dataOffset: number} {
    const dataSet = positionData.get(name);
    if (!dataSet) return {data: undefined, dataOffset: 0};
    let dataOffset = 0;
    let filteredDataSet = [...dataSet];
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
          filteredDataSet = filteredDataSet.slice(Math.max(0, filteredDataSet.length - timeRange.duration));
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
