jest.mock("@cesium/engine", () => ({
  KmlDataSource: class {},
  Math: { toRadians: (degrees: number) => degrees * Math.PI / 180 }
}));

jest.mock("../utilities/url-query", () => ({
  queryValue: jest.fn(),
  queryValueBoolean: jest.fn(),
  setQueryValue: jest.fn()
}));

class MockWorker {
  static instances: MockWorker[] = [];
  onmessage: ((e: { data: any }) => void) | null = null;
  postMessage = jest.fn();
  terminate = jest.fn();
  constructor() {
    MockWorker.instances.push(this);
  }
}
jest.mock("../simulations/lava-coder/lava.worker", () => ({ __esModule: true, default: MockWorker }));
jest.mock("../simulations/lava-coder/vog.worker", () => ({ __esModule: true, default: MockWorker }));

import { eruptionFootprints, LavaSimulationModelType, LavaSimulationStore } from "./lava-simulation-store";
import { uiStore } from "./ui-store";

const kGrid = [[1, 1], [1, 0]];
const kBounds = { east: -155, north: 20, south: 19, west: -156 };

function sendLavaGrid(worker: MockWorker, complete: boolean, grid = kGrid) {
  const pulseCount = complete ? uiStore.pulsesPerEruption : 1;
  worker.onmessage!({ data: { status: "updatedGrid", complete, pulseCount, grid, gridBounds: kBounds } });
}

function sendVogComplete(worker: MockWorker) {
  worker.onmessage!({ data: { status: "updatedVog", complete: true, grid: [[0]], gridBounds: kBounds } });
}

describe("lava simulation store eruptions", () => {
  let sim: LavaSimulationModelType;

  beforeEach(() => {
    MockWorker.instances = [];
    eruptionFootprints.clear();
    sim = LavaSimulationStore.create({});
    sim.setRaster({ header: { cellsize: 60 } } as any);
  });

  it("records an eruption when a lava run starts", () => {
    sim.setResidual(7);
    sim.runSimulation("lava");

    const eruption = sim.eruptionHistory.getEruption(1);
    expect(eruption?.residual).toBe(7);
    expect(eruption?.complete).toBe(false);
    expect(sim.currentEruption).toBe(eruption);
    expect(eruptionFootprints.size).toBe(0);
  });

  it("completes the eruption and keeps its footprint when the lava run finishes", () => {
    const onFinish = jest.fn();
    sim.runSimulation("lava", onFinish);
    const [worker] = MockWorker.instances;

    sendLavaGrid(worker, false);
    expect(sim.currentEruption).toBeDefined();

    sendLavaGrid(worker, true);
    expect(sim.currentEruption).toBeUndefined();
    expect(sim.eruptionHistory.getEruption(1)?.complete).toBe(true);
    expect(eruptionFootprints.get(1)).toEqual({ grid: kGrid, bounds: kBounds, imageUrls: {} });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("numbers successive eruptions in order", () => {
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[1], true);

    expect(sim.eruptionHistory.completedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
  });

  it("records one eruption for a lava and vog run", () => {
    const onFinish = jest.fn();
    sim.runSimulation("both", onFinish);
    const [lavaWorker, vogWorker] = MockWorker.instances;

    sendLavaGrid(lavaWorker, true);
    expect(sim.eruptionHistory.getEruption(1)?.complete).toBe(true);
    expect(onFinish).not.toHaveBeenCalled();

    sendVogComplete(vogWorker);
    expect(sim.eruptionHistory.orderedEruptions.length).toBe(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("records nothing for a vog-only run", () => {
    sim.runSimulation("vog");
    sendVogComplete(MockWorker.instances[0]);

    expect(sim.eruptionHistory.orderedEruptions.length).toBe(0);
  });

  it("drops an incomplete eruption when another starts", () => {
    sim.runSimulation("lava");
    sim.runSimulation("lava");

    expect(MockWorker.instances[0].terminate).toHaveBeenCalled();
    expect(sim.eruptionHistory.orderedEruptions.map(eruption => eruption.id)).toEqual([1]);
    expect(sim.currentEruption?.id).toBe(1);
  });

  it("zeroes the covered cells when an eruption starts", () => {
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    expect(sim.coveredCells).toBe(3);

    sim.runSimulation("lava");
    expect(sim.coveredCells).toBe(0);
  });

  it("clears eruptions and footprints on reset", () => {
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");
    expect(sim.eruptionHistory.orderedEruptions.length).toBe(2);
    expect(sim.currentEruption).toBeDefined();
    expect(eruptionFootprints.size).toBe(1);

    sim.reset();

    expect(sim.eruptionHistory.orderedEruptions.length).toBe(0);
    expect(sim.currentEruption).toBeUndefined();
    expect(eruptionFootprints.size).toBe(0);
  });
});
