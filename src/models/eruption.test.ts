import { EruptionSettings, MultirunEruptions, MultirunEruptionsType } from "./eruption";

const kSettings: EruptionSettings = { residual: 5, totalVolume: 1000, ventLatitude: 19.4, ventLongitude: -155.2 };

describe("MultirunEruptions", () => {
  let multirunEruptions: MultirunEruptionsType;

  beforeEach(() => {
    multirunEruptions = MultirunEruptions.create();
  });

  it("starts empty", () => {
    expect(multirunEruptions.orderedEruptions).toEqual([]);
    expect(multirunEruptions.completedEruptions).toEqual([]);
    expect(multirunEruptions.latestEruption).toBeUndefined();
    expect(multirunEruptions.nextId).toBe(1);
  });

  it("numbers eruptions from 1 and records their settings", () => {
    const first = multirunEruptions.addEruption(kSettings);
    const second = multirunEruptions.addEruption({ ...kSettings, residual: 10 });

    expect(first.id).toBe(1);
    expect(first.residual).toBe(5);
    expect(first.totalVolume).toBe(1000);
    expect(first.ventLatitude).toBe(19.4);
    expect(first.ventLongitude).toBe(-155.2);
    expect(first.coveredCells).toBe(0);
    expect(first.pulseCount).toBe(0);
    expect(first.complete).toBe(false);
    expect(second.id).toBe(2);
    expect(multirunEruptions.orderedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
    expect(multirunEruptions.latestEruption).toBe(second);
    expect(multirunEruptions.nextId).toBe(3);
  });

  it("finds an eruption by id", () => {
    const first = multirunEruptions.addEruption(kSettings);

    expect(multirunEruptions.getEruption(1)).toBe(first);
    expect(multirunEruptions.getEruption(2)).toBeUndefined();
  });

  it("records an eruption's covered cells and pulse count", () => {
    const first = multirunEruptions.addEruption(kSettings);
    first.setCoveredCells(12);
    first.setPulseCount(3);

    expect(first.coveredCells).toBe(12);
    expect(first.pulseCount).toBe(3);
  });

  it("lists only completed eruptions", () => {
    const first = multirunEruptions.addEruption(kSettings);
    multirunEruptions.addEruption({ ...kSettings, residual: 10 });
    first.setComplete();

    expect(multirunEruptions.completedEruptions).toEqual([first]);
  });

  it("reuses the id of a removed latest eruption", () => {
    multirunEruptions.addEruption(kSettings);
    multirunEruptions.addEruption({ ...kSettings, residual: 10 });
    multirunEruptions.removeEruption(2);

    expect(multirunEruptions.orderedEruptions.map(eruption => eruption.id)).toEqual([1]);
    expect(multirunEruptions.nextId).toBe(2);
  });

  it("clears", () => {
    multirunEruptions.addEruption(kSettings);
    multirunEruptions.clear();

    expect(multirunEruptions.orderedEruptions).toEqual([]);
    expect(multirunEruptions.nextId).toBe(1);
  });
});
