// Built-in methods that GeoCode's dependencies call but the oldest browsers we support lack. Import this
// before anything else, so each method is in place before a dependency runs.

// Cesium calls Array.prototype.toSorted(), which Chrome added in version 110. Some school Chromebooks can't
// update past Chrome 103.
if (!("toSorted" in Array.prototype)) {
  Object.defineProperty(Array.prototype, "toSorted", {
    configurable: true,
    writable: true,
    value<T>(this: T[], compareFn?: (a: T, b: T) => number) {
      return [...this].sort(compareFn);
    }
  });
}

export {};
