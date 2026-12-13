import { EruptionHistory, EruptionHistoryType } from "./eruption";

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

  it("numbers eruptions from 1 and records their residual", () => {
    const first = history.addEruption(5);
    const second = history.addEruption(10);

    expect(first.id).toBe(1);
    expect(first.residual).toBe(5);
    expect(first.coveredCells).toBe(0);
    expect(first.pulseCount).toBe(0);
    expect(first.complete).toBe(false);
    expect(second.id).toBe(2);
    expect(history.orderedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
    expect(history.latestEruption).toBe(second);
    expect(history.nextId).toBe(3);
  });

  it("finds an eruption by id", () => {
    const first = history.addEruption(5);

    expect(history.getEruption(1)).toBe(first);
    expect(history.getEruption(2)).toBeUndefined();
  });

  it("records an eruption's covered cells and pulse count", () => {
    const first = history.addEruption(5);
    first.setCoveredCells(12);
    first.setPulseCount(3);

    expect(first.coveredCells).toBe(12);
    expect(first.pulseCount).toBe(3);
  });

  it("lists only completed eruptions", () => {
    const first = history.addEruption(5);
    history.addEruption(10);
    first.setComplete();

    expect(history.completedEruptions).toEqual([first]);
  });

  it("reuses the id of a removed latest eruption", () => {
    history.addEruption(5);
    history.addEruption(10);
    history.removeEruption(2);

    expect(history.orderedEruptions.map(eruption => eruption.id)).toEqual([1]);
    expect(history.nextId).toBe(2);
  });

  it("clears", () => {
    history.addEruption(5);
    history.clear();

    expect(history.orderedEruptions).toEqual([]);
    expect(history.nextId).toBe(1);
  });
});
