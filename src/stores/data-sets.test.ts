import type { Datasets as DatasetsType } from "./data-sets";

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
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
  });

  it("has no data for a station until it is downloaded", async () => {
    expect(Datasets.getGPSLoadState("HARV")).toBeUndefined();
    expect(Datasets.getGPSPositionTimeData("HARV").data).toBeUndefined();

    const request = Datasets.loadGPSPositionTimeData("HARV");
    expect(Datasets.getGPSLoadState("HARV")).toBe("loading");
    await request;

    expect(Datasets.getGPSLoadState("HARV")).toBe("loaded");
    const { data } = Datasets.getGPSPositionTimeData("HARV");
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

  it("rejects a station that has no position data", async () => {
    await expect(Datasets.loadGPSPositionTimeData("NOPE")).rejects.toThrow("NOPE");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("filters the downloaded data by time range", async () => {
    await Datasets.loadGPSPositionTimeData("HARV");
    const { data, dataOffset } = Datasets.getGPSPositionTimeData("HARV", { from: new Date("2010-01-02") });
    expect(data.map(d => d["North (mm)"])).toEqual([2, 3]);
    expect(dataOffset).toBe(1);
  });
});
