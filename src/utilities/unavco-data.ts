import velocityDataUrl from "../assets/data/seismic/cwu.final_nam14.vel";
import { StationData } from "../deformation";
import { createDataLoader, fetchText } from "./data-loader";

// the region whose stations GeoCode uses
const stationRegion = { minLat: 32, maxLat: 42, minLng: -127, maxLng: -115 };

// The GPS stations' velocities, downloaded the first time a program uses them
const STATIONS = "stations";
const downloadStations = () => {
  const { minLat, maxLat, minLng, maxLng } = stationRegion;
  return downloadUNAVCOData(minLat, maxLat, minLng, maxLng);
};
const stationDataLoader = createDataLoader(downloadStations, () => "The GPS station data");

/** Downloads the GPS stations, if they haven't been downloaded yet. */
export const loadGPSStations = () => stationDataLoader.load(STATIONS);

/** The GPS stations, or none if they haven't been downloaded. */
export const getGPSStations = () => stationDataLoader.get(STATIONS) ?? [];

/**
 * Downloads the offline UNAVCO velocity data in "../assets/data/seismic/cwu.final_nam14.vel" and returns
 * the stations within the bounds, which are passed on to the buildMesh() method.
 */
async function downloadUNAVCOData(minLat: number, maxLat: number, minLng: number, maxLng: number) {
  const stations = parseUNAVCOData(await fetchText(velocityDataUrl), minLat, maxLat, minLng, maxLng);
  // a server or network can answer with something other than the data, such as an HTML page
  if (!stations.length) throw new Error(`${velocityDataUrl} has no GPS stations within the map's bounds.`);
  return stations;
}

/**
 * Converts the text of UNAVCO's ASCII velocity file into the stations within the bounds.
 */
export function parseUNAVCOData(text: string, minLat: number, maxLat: number, minLng: number, maxLng: number) {
  const parsedData: string[][] = [];
  // Convert UNAVCO's ASCII file into a computer readable data set
  text.split("\n").forEach((value) => {parsedData.push(value.split(/\ +/g)); });
  const stationData: StationData[] = [];
  const filteredSet: Set<any> = new Set<any>();

  for (let i = 36; i < parsedData.length - 1; i++) {
      if (!filteredSet.has(parsedData[i][1])) {
          filteredSet.add(parsedData[i][1]);
          const eastVelocity = parseFloat(parsedData[i][21]);               // m/yr
          const northVelocity = parseFloat(parsedData[i][20]);              // m/yr
          const speed = Math.sqrt((eastVelocity as number) ** 2 + (northVelocity as number) ** 2) * 1000;   // mm/yr
          const direction = (360 + Math.atan2(eastVelocity, northVelocity) * (180 / Math.PI)) % 360;        // º from N
          const station: StationData = {
              id: parsedData[i][1],
              name: parsedData[i][2],
              longitude: parseFloat(parsedData[i][9]) - 360,
              latitude: parseFloat(parsedData[i][8]),
              eastVelocity,
              eastVelocityUncertainty: 0.01,
              northVelocity,
              northVelocityUncertainty: 0.01,
              speed,
              direction,
          };

          if ((station.longitude < maxLng && station.longitude > minLng) &&
              (station.latitude < maxLat && station.latitude > minLat)) {
                  stationData.push(station);
          }
      }
  }

  return stationData;
}
