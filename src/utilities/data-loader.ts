import { observable, runInAction } from "mobx";

export type LoadState = "loading" | "loaded" | "failed";

// a download that takes longer than this fails, so that it can be tried again
export const DOWNLOAD_TIMEOUT_MS = 30000;

/** Downloads a file's text. Fails if the server answers with an error status or the download times out. */
export async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Downloading ${url} failed with status ${response.status}.`);
    return await response.text();
  } finally {
    clearTimeout(timeout);
  }
}

export interface DataLoader<T> {
  /** Downloads the data for `key`, if it hasn't been downloaded yet. After it resolves, `get(key)` returns it. */
  load(key: string): Promise<T>;
  /** The data for `key`, or undefined if it hasn't been downloaded. */
  get(key: string): T | undefined;
  getLoadState(key: string): LoadState | undefined;
}

/**
 * Creates a loader for data that is downloaded the first time it's needed, rather than bundled with the app.
 * `download` gets one key's data. `describe` names that data in the warning logged when a download fails,
 * e.g. "The GPS data for station HARV".
 * A failed download is forgotten, so a later `load` tries again.
 */
export function createDataLoader<T>(download: (key: string) => Promise<T>,
                                    describe: (key: string) => string): DataLoader<T> {
  // observable, so components re-render when a download starts, finishes or fails
  const data = observable.map<string, T>({}, { deep: false });
  const loadStates = observable.map<string, LoadState>();
  // Sharing the pending or completed download means that callers asking for the same key at once
  // share one download.
  const requests = new Map<string, Promise<T>>();

  return {
    load(key: string) {
      let request = requests.get(key);
      if (!request) {
        runInAction(() => loadStates.set(key, "loading"));
        request = download(key).then(
          value => {
            runInAction(() => {
              data.set(key, value);
              loadStates.set(key, "loaded");
            });
            return value;
          },
          error => {
            console.warn(`${describe(key)} could not be downloaded.`, error);
            requests.delete(key);
            runInAction(() => loadStates.set(key, "failed"));
            throw error;
          });
        requests.set(key, request);
      }
      return request;
    },
    get(key: string) {
      return data.get(key);
    },
    getLoadState(key: string) {
      return loadStates.get(key);
    }
  };
}
