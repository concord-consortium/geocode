type ToSorted = <T>(this: T[], compareFn?: (a: T, b: T) => number) => T[];
const arrayPrototype = Array.prototype as unknown as { toSorted?: ToSorted };
const toSorted = <T>(array: T[], compareFn?: (a: T, b: T) => number) =>
  (arrayPrototype.toSorted as ToSorted).call(array, compareFn) as T[];

const loadPolyfills = () => jest.isolateModulesAsync(async () => {
  await import("./polyfills");
});

describe("polyfills", () => {
  const nativeToSorted = arrayPrototype.toSorted;

  afterEach(() => {
    Object.defineProperty(Array.prototype, "toSorted", {
      configurable: true, writable: true, value: nativeToSorted
    });
  });

  describe("in a browser without Array.prototype.toSorted", () => {
    beforeEach(async () => {
      delete arrayPrototype.toSorted;
      await loadPolyfills();
    });

    it("sorts a copy and leaves the array alone", () => {
      const array = ["b", "c", "a"];
      expect(toSorted(array)).toEqual(["a", "b", "c"]);
      expect(array).toEqual(["b", "c", "a"]);
    });

    it("sorts with a compare function", () => {
      expect(toSorted([1, 10, 2], (a, b) => b - a)).toEqual([10, 2, 1]);
    });

    it("doesn't show up when enumerating an array", () => {
      const keys = [];
      // eslint-disable-next-line guard-for-in
      for (const key in ["a"]) keys.push(key);
      expect(keys).toEqual(["0"]);
    });
  });

  it("keeps the browser's own Array.prototype.toSorted", async () => {
    expect(nativeToSorted).toBeDefined();
    await loadPolyfills();
    expect(arrayPrototype.toSorted).toBe(nativeToSorted);
  });
});
