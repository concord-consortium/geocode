import { getRollbar, reportRenderError, setRollbarUnit } from "./rollbar";

type TestWindow = Window & { Rollbar?: { configure: jest.Mock, error: jest.Mock } };
const testWindow = window as TestWindow;

describe("rollbar", () => {
  afterEach(() => {
    delete testWindow.Rollbar;
  });

  describe("when Rollbar is off", () => {
    it("has no Rollbar to report to", () => {
      expect(getRollbar()).toBeUndefined();
    });

    it("does nothing", () => {
      expect(() => {
        setRollbarUnit("Seismic");
        reportRenderError(new Error("render failed"));
      }).not.toThrow();
    });
  });

  describe("when Rollbar is on", () => {
    beforeEach(() => {
      testWindow.Rollbar = { configure: jest.fn(), error: jest.fn() };
    });

    it("adds the unit to the payload", () => {
      setRollbarUnit("LavaCoder");
      expect(testWindow.Rollbar!.configure).toHaveBeenCalledWith({ payload: { geocode: { unit: "LavaCoder" } } });
    });

    it("reports a Cesium render error", () => {
      const error = new Error("render failed");
      reportRenderError(error);
      expect(testWindow.Rollbar!.error).toHaveBeenCalledWith("Cesium render error", error);
    });
  });
});
