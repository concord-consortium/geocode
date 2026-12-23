// The parts of the Rollbar client that GeoCode uses
interface IRollbar {
  configure(options: object): void;
  error(...args: unknown[]): void;
}

// The Rollbar script in index.html defines `window.Rollbar` when error reporting is on.
// It reports uncaught errors itself; use this for errors that GeoCode or a library catches.
export function getRollbar(): IRollbar | undefined {
  return (window as { Rollbar?: IRollbar }).Rollbar;
}

// Records the unit with each error, to show which simulation it came from
export function setRollbarUnit(unit: string) {
  getRollbar()?.configure({ payload: { geocode: { unit } } });
}

// Cesium catches an error in its render loop and shows a panel, so Rollbar wouldn't otherwise see it
export function reportRenderError(error: unknown) {
  getRollbar()?.error("Cesium render error", error);
}
