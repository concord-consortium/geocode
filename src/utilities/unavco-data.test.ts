import { type getGPSStations as GetGPSStations, type loadGPSStations as LoadGPSStations,
  parseUNAVCOData } from "./unavco-data";

// A velocity file has 36 header lines, then a row per measurement, with fields separated by spaces.
// These rows use real stations' values, with 0 in the columns GeoCode doesn't read.
const row = (id: string, name: string, latitude: string, longitude: string, north: string, east: string) => {
  const fields = Array(24).fill("0");
  fields[0] = id;
  fields[1] = name;
  fields[7] = latitude;
  fields[8] = longitude;   // degrees east, 0-360
  fields[19] = north;      // m/yr
  fields[20] = east;       // m/yr
  return ` ${fields.join(" ")}`;
};
const velocityText = [
  ...Array(36).fill("header"),
  row("1NSU", "Northwestern", "31.7508007523", "266.9023962060", "0.00162", "-0.00019"),       // outside the region
  row("ACSX", "AlisoCreekCA2016", "33.2742678138", "242.5551063609", "0.02819", "-0.02691"),
  row("ACSX", "AlisoCreekCA2016", "33.2742678446", "242.5551063773", "0.02819", "-0.02691"),   // repeated
  row("AGMT", "AGMT_SCGN_CS1999", "34.5942827095", "243.5706195911", "0.00666", "-0.00630"),
  ""
].join("\n");

describe("parseUNAVCOData", () => {
  it("returns each station in the region once, with its velocity", () => {
    const stations = parseUNAVCOData(velocityText, 32, 42, -127, -115);
    expect(stations.map(station => station.id)).toEqual(["ACSX", "AGMT"]);
    const [acsx] = stations;
    expect(acsx.name).toBe("AlisoCreekCA2016");
    expect(acsx.latitude).toBeCloseTo(33.2743);
    expect(acsx.longitude).toBeCloseTo(-117.4449);
    expect(acsx.northVelocity).toBe(0.02819);
    expect(acsx.eastVelocity).toBe(-0.02691);
    expect(acsx.speed).toBeCloseTo(Math.hypot(0.02819, 0.02691) * 1000);   // mm/yr
    expect(acsx.direction).toBeCloseTo(316.33, 1);                          // northwest
  });

  it("finds no stations in text that isn't velocity data", () => {
    expect(parseUNAVCOData("<!DOCTYPE html>\n<html><body>Sign in</body></html>\n", 32, 42, -127, -115)).toEqual([]);
  });
});

describe("loadGPSStations", () => {
  let loadGPSStations: typeof LoadGPSStations;
  let getGPSStations: typeof GetGPSStations;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    // each test starts with nothing downloaded
    jest.resetModules();
    ({ loadGPSStations, getGPSStations } = await import("./unavco-data"));
    fetchMock = jest.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(velocityText) }));
    (globalThis as any).fetch = fetchMock;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
    jest.restoreAllMocks();
  });

  it("has no stations until they are downloaded", async () => {
    expect(getGPSStations()).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();

    const stations = await loadGPSStations();
    expect(stations).toHaveLength(2);
    expect(getGPSStations()).toBe(stations);
  });

  it("reports an answer with no stations as a failed download, so it can be tried again", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200,
                                                             text: () => Promise.resolve("<html></html>") }));
    await expect(loadGPSStations()).rejects.toThrow("has no GPS stations");
    expect(getGPSStations()).toEqual([]);

    await expect(loadGPSStations()).resolves.toHaveLength(2);
  });
});
