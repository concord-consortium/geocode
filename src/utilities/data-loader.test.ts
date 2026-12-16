import { autorun } from "mobx";
import { createDataLoader, DOWNLOAD_TIMEOUT_MS, fetchText } from "./data-loader";

describe("fetchText", () => {
  let fetchMock: jest.Mock;

  beforeEach(() => {
    fetchMock = jest.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve("the text") }));
    (globalThis as any).fetch = fetchMock;
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
  });

  it("returns the file's text", async () => {
    await expect(fetchText("file.txt")).resolves.toBe("the text");
    expect(fetchMock).toHaveBeenCalledWith("file.txt", expect.anything());
  });

  it("fails when the server answers with an error status", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: false, status: 404, text: () => Promise.resolve("") }));
    await expect(fetchText("file.txt")).rejects.toThrow("Downloading file.txt failed with status 404.");
  });

  it("fails a download that takes too long", async () => {
    jest.useFakeTimers();
    try {
      // a download that never finishes unless it's aborted
      fetchMock.mockImplementationOnce((_url: string, { signal }: { signal: AbortSignal }) =>
        new Promise((_resolve, reject) => signal.addEventListener("abort", () => reject(new Error("aborted")))));
      let settled = false;
      const request = fetchText("file.txt").finally(() => { settled = true; });
      jest.advanceTimersByTime(DOWNLOAD_TIMEOUT_MS - 1);
      await Promise.resolve();
      expect(settled).toBe(false);

      jest.advanceTimersByTime(1);
      await expect(request).rejects.toThrow("aborted");
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("createDataLoader", () => {
  let download: jest.Mock<Promise<string>, [string]>;

  beforeEach(() => {
    download = jest.fn((key: string) => Promise.resolve(`data for ${key}`));
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const createLoader = () => createDataLoader(download, key => `The ${key} data`);

  it("has nothing for a key until it is downloaded", async () => {
    const loader = createLoader();
    expect(loader.getLoadState("a")).toBeUndefined();
    expect(loader.get("a")).toBeUndefined();

    const request = loader.load("a");
    expect(loader.getLoadState("a")).toBe("loading");
    await expect(request).resolves.toBe("data for a");

    expect(loader.getLoadState("a")).toBe("loaded");
    expect(loader.get("a")).toBe("data for a");
  });

  it("downloads each key once, however many callers ask for it", async () => {
    const loader = createLoader();
    await Promise.all([loader.load("a"), loader.load("a")]);
    await loader.load("a");
    expect(download).toHaveBeenCalledTimes(1);

    await loader.load("b");
    expect(download).toHaveBeenCalledTimes(2);
  });

  it("reports a failed download, and downloads again when asked after a failure", async () => {
    const loader = createLoader();
    download.mockImplementationOnce(() => Promise.reject(new Error("no network")));
    await expect(loader.load("a")).rejects.toThrow("no network");
    expect(loader.getLoadState("a")).toBe("failed");
    expect(loader.get("a")).toBeUndefined();
    expect(console.warn).toHaveBeenCalledWith("The a data could not be downloaded.", expect.any(Error));

    await loader.load("a");
    expect(download).toHaveBeenCalledTimes(2);
    expect(loader.getLoadState("a")).toBe("loaded");
  });

  it("notifies observers when the data arrives", async () => {
    const loader = createLoader();
    const seen: Array<string | undefined> = [];
    const dispose = autorun(() => seen.push(loader.get("a")));
    await loader.load("a");
    dispose();
    expect(seen).toEqual([undefined, "data for a"]);
  });
});
