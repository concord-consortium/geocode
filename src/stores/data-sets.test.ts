import { autorun } from "mobx";
import { DOWNLOAD_TIMEOUT_MS } from "../utilities/data-loader";
import { WIND_DATA, type Datasets as DatasetsType } from "./data-sets";

jest.mock("../assets/data/seismic/position-time-data", () => ({
  positionDataUrls: { HARV: "harv.csv", P513: "p513.csv" },
  filterStationByPositionData: () => true
}));

const csv = [
  "Date,North (mm),East (mm)",
  "2010-01-01,1.00,-1.50",
  "2010-01-02,2.00,-2.50",
  "2010-01-03,3.00,-3.50",
  ""
].join("\n");

const okResponse = () => ({ ok: true, status: 200, text: () => Promise.resolve(csv) });
const failedResponse = () => ({ ok: false, status: 404, text: () => Promise.resolve("") });

describe("GPS position data", () => {
  let Datasets: typeof DatasetsType;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    // each test starts with nothing downloaded
    jest.resetModules();
    Datasets = (await import("./data-sets")).Datasets;
    fetchMock = jest.fn(() => Promise.resolve(okResponse()));
    (globalThis as any).fetch = fetchMock;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
    jest.restoreAllMocks();
  });

  it("has no data for a station until it is downloaded", async () => {
    expect(Datasets.getGPSLoadState("HARV")).toBeUndefined();
    expect(Datasets.getGPSPositionTimeData("HARV").data).toBeUndefined();

    const request = Datasets.loadGPSPositionTimeData("HARV");
    expect(Datasets.getGPSLoadState("HARV")).toBe("loading");
    await request;

    expect(Datasets.getGPSLoadState("HARV")).toBe("loaded");
    expect(fetchMock).toHaveBeenCalledWith("harv.csv", expect.anything());
    const data = Datasets.getGPSPositionTimeData("HARV").data!;
    expect(data).toHaveLength(3);
    expect(data[0].Date).toEqual(new Date("2010-01-01"));
    expect(data[2]["North (mm)"]).toBe(3);
    expect(data[2]["East (mm)"]).toBe(-3.5);
  });

  it("downloads a station once, however many callers ask for it", async () => {
    await Promise.all([Datasets.loadGPSPositionTimeData("HARV"), Datasets.loadGPSPositionTimeData("HARV")]);
    await Datasets.loadGPSPositionTimeData("HARV");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await Datasets.loadGPSPositionTimeData("P513");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a failed download, and downloads again when asked after a failure", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve(failedResponse()));
    await expect(Datasets.loadGPSPositionTimeData("HARV")).rejects.toThrow("404");
    expect(Datasets.getGPSLoadState("HARV")).toBe("failed");
    expect(Datasets.getGPSPositionTimeData("HARV").data).toBeUndefined();

    await Datasets.loadGPSPositionTimeData("HARV");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(Datasets.getGPSLoadState("HARV")).toBe("loaded");
  });

  it("reports a network error as a failed download", async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new TypeError("Failed to fetch")));
    await expect(Datasets.loadGPSPositionTimeData("HARV")).rejects.toThrow("Failed to fetch");
    expect(Datasets.getGPSLoadState("HARV")).toBe("failed");
  });

  it.each([
    ["an empty file", ""],
    ["only a header", "Date,North (mm),East (mm)\n"],
    ["an HTML page", "<!DOCTYPE html>\n<html><body>Sign in to the network</body></html>\n"],
    ["no row with a valid date", "Date,North (mm),East (mm)\nnot-a-date,1,2\n"],
    ["no row with both positions", "Date,North (mm),East (mm)\n2010-01-01,1,\n"],
  ])("reports %s as a failed download, so it can be tried again", async (_description, body) => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(body) }));
    await expect(Datasets.loadGPSPositionTimeData("HARV")).rejects.toThrow("is not GPS position data");
    expect(Datasets.getGPSLoadState("HARV")).toBe("failed");
    expect(Datasets.getGPSPositionTimeData("HARV").data).toBeUndefined();

    await Datasets.loadGPSPositionTimeData("HARV");
    expect(Datasets.getGPSLoadState("HARV")).toBe("loaded");
  });

  it("fails a download that takes too long, so it can be tried again", async () => {
    jest.useFakeTimers();
    try {
      // a download that never finishes unless it's aborted
      fetchMock.mockImplementationOnce((_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
      const request = Datasets.loadGPSPositionTimeData("HARV");
      jest.advanceTimersByTime(DOWNLOAD_TIMEOUT_MS - 1);
      expect(Datasets.getGPSLoadState("HARV")).toBe("loading");

      jest.advanceTimersByTime(1);
      await expect(request).rejects.toThrow("aborted");
      expect(Datasets.getGPSLoadState("HARV")).toBe("failed");
    } finally {
      jest.useRealTimers();
    }
  });

  it.each(["NOPE", "constructor"])("rejects %s, which isn't a station with position data", async name => {
    await expect(Datasets.loadGPSPositionTimeData(name)).rejects.toThrow(name);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("drops a truncated last row", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200,
                                                             text: () => Promise.resolve(`${csv}20`) }));
    await Datasets.loadGPSPositionTimeData("HARV");
    expect(Datasets.getGPSPositionTimeData("HARV").data).toHaveLength(3);
  });

  it("drops a row that is missing a position", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200,
                                                             text: () => Promise.resolve(`${csv}2010-01-04,4.00,\n`) }));
    await Datasets.loadGPSPositionTimeData("HARV");
    expect(Datasets.getGPSPositionTimeData("HARV").data).toHaveLength(3);
  });

  it("notifies observers when a station's data arrives", async () => {
    const seen: Array<number | undefined> = [];
    const dispose = autorun(() => seen.push(Datasets.getGPSPositionTimeData("HARV").data?.length));
    await Datasets.loadGPSPositionTimeData("HARV");
    dispose();
    expect(seen).toEqual([undefined, 3]);
  });

  it("filters the downloaded data by time range", async () => {
    await Datasets.loadGPSPositionTimeData("HARV");
    const { data, dataOffset } = Datasets.getGPSPositionTimeData("HARV", { from: new Date("2010-01-02") });
    expect(data!.map(d => d["North (mm)"])).toEqual([2, 3]);
    expect(dataOffset).toBe(1);
  });

  it("takes the last days up to an End date when given a Duration", async () => {
    await Datasets.loadGPSPositionTimeData("HARV");
    const { data } = Datasets.getGPSPositionTimeData("HARV", { to: new Date("2010-01-02"), duration: 1 });
    expect(data!.map(d => d["North (mm)"])).toEqual([2]);
  });
});

describe("wind data", () => {
  const windCsv = [
    "id,year,month,day,hour,elevation,speed,direction",
    "1,2008,1,1,0,1504,13.7,255.1",
    "2,2008,1,1,6,1530,14.0,260.5",
    ""
  ].join("\n");

  let Datasets: typeof DatasetsType;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    // each test starts with nothing downloaded
    jest.resetModules();
    Datasets = (await import("./data-sets")).Datasets;
    fetchMock = jest.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(windCsv) }));
    (globalThis as any).fetch = fetchMock;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
    jest.restoreAllMocks();
  });

  it("isn't downloaded until it's needed, and converts every value to a number", async () => {
    expect(fetchMock).not.toHaveBeenCalled();
    await expect(Datasets.loadAllData(WIND_DATA)).resolves.toEqual([
      { id: 1, year: 2008, month: 1, day: 1, hour: 0, elevation: 1504, speed: 13.7, direction: 255.1 },
      { id: 2, year: 2008, month: 1, day: 1, hour: 6, elevation: 1530, speed: 14, direction: 260.5 }
    ]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it.each([
    ["no direction", "3,2008,1,1,12,1504,13.3"],
    ["no speed", "3,2008,1,1,12,1504,,268.3"],
  ])("drops a row with %s, such as a truncated last row", async (_description, row) => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200,
                                                             text: () => Promise.resolve(`${windCsv}${row}`) }));
    await expect(Datasets.loadAllData(WIND_DATA)).resolves.toHaveLength(2);
  });

  it.each([
    ["an empty file", ""],
    ["an HTML page", "<!DOCTYPE html>\n<html><body>Sign in to the network</body></html>\n"],
    ["no row with a speed and direction", "id,year,month,day,hour,elevation,speed,direction\n1,2008,1,1,0,1504,,\n"],
    ["a file without the wind data's columns", "id,speed,direction\n1,13.7,255.1\n"],
  ])("reports %s as a failed download, so it can be tried again", async (_description, body) => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(body) }));
    await expect(Datasets.loadAllData(WIND_DATA)).rejects.toThrow("is not wind data");

    await expect(Datasets.loadAllData(WIND_DATA)).resolves.toHaveLength(2);
  });
});
