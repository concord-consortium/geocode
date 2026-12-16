import { observable, runInAction } from "mobx";

export type LoadState = "loading" | "loaded" | "failed";

// a download that receives nothing for this long fails, so that it can be tried again
export const DOWNLOAD_TIMEOUT_MS = 30000;

/**
 * Downloads a file's text. Fails if the server answers with an error status, or if the download stalls:
 * the timeout restarts whenever data arrives, so a large file on a slow connection can take longer.
 * Callers should check that the text is the data they expect: a server or network can answer with
 * something else, such as an HTML page.
 */
export async function fetchText(url: string): Promise<string> {
  const controller = new AbortController();
  let timeout: ReturnType<typeof setTimeout> | undefined;
  const restartTimeout = () => {
    clearTimeout(timeout);
    timeout = setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
  };
  restartTimeout();
  try {
    const response = await fetch(url, { signal: controller.signal });
    if (!response.ok) throw new Error(`Downloading ${url} failed with status ${response.status}.`);
    if (!response.body) return await response.text();

    // aborting the request makes `read` fail
    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let text = "";
    for (;;) {
      restartTimeout();
      const { done, value } = await reader.read();
      if (done) return text + decoder.decode();
      text += decoder.decode(value, { stream: true });
    }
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
  // each key's pending or completed download, so callers share one request
  const requests = new Map<string, Promise<T>>();

  return {
    load(key: string) {
      let request = requests.get(key);
      if (!request) {
        runInAction(() => loadStates.set(key, "loading"));
        let started: Promise<T>;
        try {
          started = download(key);
        } catch (error) {
          // an error `download` throws, rather than rejects with, is a failed download too
          started = Promise.reject(error);
        }
        request = started.then(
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
