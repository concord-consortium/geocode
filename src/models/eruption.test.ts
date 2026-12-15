import { EruptionHistory, EruptionHistoryType, EruptionSettings } from "./eruption";

const kSettings: EruptionSettings = { residual: 5, totalVolume: 1000, ventLatitude: 19.4, ventLongitude: -155.2 };

describe("EruptionHistory", () => {
  let history: EruptionHistoryType;

  beforeEach(() => {
    history = EruptionHistory.create();
  });

  it("starts empty", () => {
    expect(history.orderedEruptions).toEqual([]);
    expect(history.completedEruptions).toEqual([]);
    expect(history.latestEruption).toBeUndefined();
    expect(history.nextId).toBe(1);
  });

  it("numbers eruptions from 1 and records their settings", () => {
    const first = history.addEruption(kSettings);
    const second = history.addEruption({ ...kSettings, residual: 10 });

    expect(first.id).toBe(1);
    expect(first.residual).toBe(5);
    expect(first.totalVolume).toBe(1000);
    expect(first.ventLatitude).toBe(19.4);
    expect(first.ventLongitude).toBe(-155.2);
    expect(first.coveredCells).toBe(0);
    expect(first.pulseCount).toBe(0);
    expect(first.complete).toBe(false);
    expect(second.id).toBe(2);
    expect(history.orderedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
    expect(history.latestEruption).toBe(second);
    expect(history.nextId).toBe(3);
  });

  it("finds an eruption by id", () => {
    const first = history.addEruption(kSettings);

    expect(history.getEruption(1)).toBe(first);
    expect(history.getEruption(2)).toBeUndefined();
  });

  it("records an eruption's covered cells and pulse count", () => {
    const first = history.addEruption(kSettings);
    first.setCoveredCells(12);
    first.setPulseCount(3);

    expect(first.coveredCells).toBe(12);
    expect(first.pulseCount).toBe(3);
  });

  it("lists only completed eruptions", () => {
    const first = history.addEruption(kSettings);
    history.addEruption({ ...kSettings, residual: 10 });
    first.setComplete();

    expect(history.completedEruptions).toEqual([first]);
  });

  it("reuses the id of a removed latest eruption", () => {
    history.addEruption(kSettings);
    history.addEruption({ ...kSettings, residual: 10 });
    history.removeEruption(2);

    expect(history.orderedEruptions.map(eruption => eruption.id)).toEqual([1]);
    expect(history.nextId).toBe(2);
  });

  it("clears", () => {
    history.addEruption(kSettings);
    history.clear();

    expect(history.orderedEruptions).toEqual([]);
    expect(history.nextId).toBe(1);
  });
});
