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

import { kSingleEruptionId } from "../models/eruption";
import { kSquareMetersPerAcre } from "../simulations/lava-coder/lava-constants";
import { eruptionFootprints, LavaSimulationModelType, LavaSimulationStore } from "./lava-simulation-store";
import { uiStore } from "./ui-store";

const kCellSize = 60;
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
    sim.setRaster({ header: { cellsize: kCellSize } } as any);
  });

  function completeEruptions(count: number) {
    for (let i = 0; i < count; i++) {
      sim.runSimulation("lava");
      sendLavaGrid(MockWorker.instances[MockWorker.instances.length - 1], true);
    }
  }

  it("records an eruption when a lava run starts", () => {
    sim.newMultirunTable();
    sim.setResidual(7);
    sim.setTotalVolume(2000);
    sim.setVentLocation(19.5, -155.3);
    sim.runSimulation("lava");

    const eruption = sim.multirunEruptions.getEruption(1);
    expect(eruption?.residual).toBe(7);
    expect(eruption?.totalVolume).toBe(2000);
    expect(eruption?.ventLatitude).toBe(19.5);
    expect(eruption?.ventLongitude).toBe(-155.3);
    expect(eruption?.complete).toBe(false);
    expect(sim.currentEruption).toBe(eruption);
    expect(eruptionFootprints.size).toBe(0);
  });

  it("completes the eruption and keeps its footprint when the lava run finishes", () => {
    sim.newMultirunTable();
    const onFinish = jest.fn();
    sim.runSimulation("lava", onFinish);
    const [worker] = MockWorker.instances;

    sendLavaGrid(worker, false);
    expect(sim.currentEruption).toBeDefined();

    sendLavaGrid(worker, true);
    expect(sim.currentEruption).toBeUndefined();
    expect(sim.multirunEruptions.getEruption(1)?.complete).toBe(true);
    expect(eruptionFootprints.get(1)).toEqual({ grid: kGrid, bounds: kBounds, imageUrls: {} });
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("numbers successive eruptions in order", () => {
    sim.newMultirunTable();
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[1], true);

    expect(sim.multirunEruptions.completedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
  });

  it("records one eruption for a lava and vog run", () => {
    sim.newMultirunTable();
    const onFinish = jest.fn();
    sim.runSimulation("both", onFinish);
    const [lavaWorker, vogWorker] = MockWorker.instances;

    sendLavaGrid(lavaWorker, true);
    expect(sim.multirunEruptions.getEruption(1)?.complete).toBe(true);
    expect(onFinish).not.toHaveBeenCalled();

    sendVogComplete(vogWorker);
    expect(sim.orderedMultirunEruptions.length).toBe(1);
    expect(onFinish).toHaveBeenCalledTimes(1);
  });

  it("records nothing for a vog-only run", () => {
    sim.runSimulation("vog");
    sendVogComplete(MockWorker.instances[0]);

    expect(sim.orderedMultirunEruptions.length).toBe(0);
  });

  it("drops an incomplete eruption when another starts", () => {
    sim.newMultirunTable();
    sim.runSimulation("lava");
    sim.runSimulation("lava");

    expect(MockWorker.instances[0].terminate).toHaveBeenCalled();
    expect(sim.orderedMultirunEruptions.map(eruption => eruption.id)).toEqual([1]);
    expect(sim.currentEruption?.id).toBe(1);
  });

  it("counts covered cells on the eruption that is in progress", () => {
    sim.newMultirunTable();
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");

    expect(sim.multirunEruptions.getEruption(1)?.coveredCells).toBe(3);
    expect(sim.currentEruption?.coveredCells).toBe(0);

    sendLavaGrid(MockWorker.instances[1], false, [[1, 0], [0, 0]]);
    expect(sim.multirunEruptions.getEruption(1)?.coveredCells).toBe(3);
    expect(sim.currentEruption?.coveredCells).toBe(1);
  });

  it("counts pulses on the eruption that is in progress and reports the foreground eruption's", () => {
    sim.newMultirunTable();
    expect(sim.pulseCount).toBe(0);

    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    expect(sim.pulseCount).toBe(uiStore.pulsesPerEruption);

    sim.runSimulation("lava");
    expect(sim.pulseCount).toBe(0);

    sendLavaGrid(MockWorker.instances[1], false);
    expect(sim.pulseCount).toBe(1);
    expect(sim.multirunEruptions.getEruption(1)?.pulseCount).toBe(uiStore.pulsesPerEruption);
  });

  it("reports the area covered by the foreground eruption", () => {
    const acresPerCell = kCellSize ** 2 / kSquareMetersPerAcre;
    expect(sim.acresCovered).toBe(0);

    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    expect(sim.acresCovered).toBeCloseTo(3 * acresPerCell);

    sim.runSimulation("lava");
    expect(sim.acresCovered).toBe(0);
  });

  it("reports the foreground eruption's run number, starting again from 1 after a reset", () => {
    sim.newMultirunTable();
    expect(sim.runNumber).toBeUndefined();
    expect(sim.runLabelPrefix).toBe("");

    sim.runSimulation("lava");
    expect(sim.runNumber).toBe(1);
    expect(sim.runLabelPrefix).toBe("Run 1 – ");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");
    expect(sim.runNumber).toBe(2);
    expect(sim.runLabelPrefix).toBe("Run 2 – ");

    sim.reset();
    expect(sim.runNumber).toBeUndefined();
    sim.newMultirunTable();
    sim.runSimulation("lava");
    expect(sim.runNumber).toBe(1);
  });

  it("clears eruptions and footprints on reset", () => {
    sim.newMultirunTable();
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");
    expect(sim.orderedMultirunEruptions.length).toBe(2);
    expect(sim.currentEruption).toBeDefined();
    expect(eruptionFootprints.size).toBe(1);

    sim.reset();

    expect(sim.orderedMultirunEruptions.length).toBe(0);
    expect(sim.currentEruption).toBeUndefined();
    expect(eruptionFootprints.size).toBe(0);
  });

  describe("without a multirun table", () => {
    it("holds the single eruption outside the multirun eruptions", () => {
      sim.setResidual(7);
      sim.runSimulation("lava");

      expect(sim.orderedMultirunEruptions.length).toBe(0);
      expect(sim.singleEruption?.id).toBe(kSingleEruptionId);
      expect(sim.singleEruption?.residual).toBe(7);
      expect(sim.currentEruption).toBe(sim.singleEruption);
      expect(sim.foregroundEruption).toBe(sim.singleEruption);
      expect(sim.completedEruptions).toEqual([]);
    });

    it("completes the eruption and keeps its footprint without saving it", () => {
      const onFinish = jest.fn();
      sim.runSimulation("lava", onFinish);
      sendLavaGrid(MockWorker.instances[0], true);

      expect(sim.currentEruption).toBeUndefined();
      expect(sim.singleEruption?.complete).toBe(true);
      expect(sim.completedEruptions).toEqual([sim.singleEruption]);
      expect(sim.orderedMultirunEruptions.length).toBe(0);
      expect(eruptionFootprints.get(kSingleEruptionId)).toEqual({ grid: kGrid, bounds: kBounds, imageUrls: {} });
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it("replaces the eruption and its footprint when another starts", () => {
      completeEruptions(1);
      const first = sim.singleEruption;

      sim.runSimulation("lava");

      expect(sim.singleEruption).not.toBe(first);
      expect(sim.singleEruption?.complete).toBe(false);
      expect(sim.completedEruptions).toEqual([]);
      expect(eruptionFootprints.size).toBe(0);
      expect(sim.orderedMultirunEruptions.length).toBe(0);
    });

    it("reports progress and area but no run number", () => {
      sim.runSimulation("lava");
      expect(sim.runNumber).toBeUndefined();
      expect(sim.runLabelPrefix).toBe("");

      sendLavaGrid(MockWorker.instances[0], true);
      expect(sim.pulseCount).toBe(uiStore.pulsesPerEruption);
      expect(sim.acresCovered).toBeCloseTo(3 * kCellSize ** 2 / kSquareMetersPerAcre);
      expect(sim.runNumber).toBeUndefined();
      expect(sim.runLabelPrefix).toBe("");
    });

    it("cannot be selected", () => {
      completeEruptions(1);
      sim.setSelectedEruption(kSingleEruptionId);

      expect(sim.selectedEruptionId).toBeUndefined();
    });

    it("is cleared on reset", () => {
      completeEruptions(1);
      sim.reset();

      expect(sim.singleEruption).toBeUndefined();
      expect(sim.foregroundEruption).toBeUndefined();
      expect(eruptionFootprints.size).toBe(0);
    });
  });

  describe("foreground eruption", () => {
    beforeEach(() => {
      sim.newMultirunTable();
    });

    it("is undefined before any eruption", () => {
      expect(sim.foregroundEruption).toBeUndefined();
    });

    it("is the latest eruption when nothing is selected", () => {
      completeEruptions(2);
      expect(sim.foregroundEruption?.id).toBe(2);

      sim.runSimulation("lava");
      expect(sim.foregroundEruption?.id).toBe(3);
    });

    it("is the selected eruption", () => {
      completeEruptions(2);
      expect(sim.foregroundEruption?.id).toBe(2);

      sim.setSelectedEruption(1);
      expect(sim.foregroundEruption?.id).toBe(1);
    });

    it("returns to the latest eruption when the selection is cleared", () => {
      completeEruptions(2);
      sim.setSelectedEruption(1);
      expect(sim.foregroundEruption?.id).toBe(1);

      sim.setSelectedEruption(undefined);
      expect(sim.foregroundEruption?.id).toBe(2);
    });

    it("refuses a selection while an eruption is in progress", () => {
      completeEruptions(1);
      sim.runSimulation("lava");
      sim.setSelectedEruption(1);

      expect(sim.selectedEruptionId).toBeUndefined();
    });

    it("refuses to select an eruption that does not exist", () => {
      completeEruptions(1);
      sim.setSelectedEruption(5);

      expect(sim.selectedEruptionId).toBeUndefined();
    });

    it("clears the selection when an eruption starts", () => {
      completeEruptions(2);
      sim.setSelectedEruption(1);
      expect(sim.foregroundEruption?.id).toBe(1);

      sim.runSimulation("lava");
      expect(sim.selectedEruptionId).toBeUndefined();
    });

    it("clears the selection on reset", () => {
      completeEruptions(2);
      sim.setSelectedEruption(1);
      expect(sim.selectedEruptionId).toBe(1);

      sim.reset();
      expect(sim.selectedEruptionId).toBeUndefined();
    });
  });

  describe("multirun table", () => {
    it("does not exist until it is created", () => {
      completeEruptions(1);

      expect(sim.hasMultirunTable).toBe(false);
      expect(sim.orderedMultirunEruptions).toEqual([]);
    });

    it("lists eruptions from the moment they start", () => {
      sim.newMultirunTable();
      sim.runSimulation("lava");

      expect(sim.hasMultirunTable).toBe(true);
      expect(sim.orderedMultirunEruptions.map(eruption => eruption.id)).toEqual([1]);
      expect(sim.orderedMultirunEruptions[0].complete).toBe(false);
    });

    it("does not save or number the eruption that ran before the table was created", () => {
      completeEruptions(1);
      const earlier = sim.singleEruption;
      sim.newMultirunTable();

      expect(sim.orderedMultirunEruptions).toEqual([]);
      expect(sim.orderedMultirunEruptions.length).toBe(0);
      expect(sim.foregroundEruption).toBe(earlier);
      expect(sim.completedEruptions).toEqual([earlier]);
      expect(sim.runLabelPrefix).toBe("");
    });

    it("numbers runs from 1 and drops the earlier eruption when the next one starts", () => {
      completeEruptions(1);
      sim.newMultirunTable();
      sim.runSimulation("lava");

      expect(sim.singleEruption).toBeUndefined();
      expect(eruptionFootprints.has(kSingleEruptionId)).toBe(false);
      expect(sim.orderedMultirunEruptions.map(eruption => eruption.id)).toEqual([1]);
      expect(sim.runLabelPrefix).toBe("Run 1 – ");

      sendLavaGrid(MockWorker.instances[1], true);
      completeEruptions(1);
      expect(sim.orderedMultirunEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
      expect(sim.completedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
    });

    it("keeps a row for every eruption, however many there are", () => {
      const eruptionCount = 12;
      sim.newMultirunTable();
      completeEruptions(eruptionCount);

      expect(sim.orderedMultirunEruptions.length).toBe(eruptionCount);
      expect(sim.orderedMultirunEruptions.map(eruption => eruption.id))
        .toEqual(sim.orderedMultirunEruptions.map(eruption => eruption.id));
    });

    it("keeps one row when an incomplete eruption is replaced", () => {
      sim.newMultirunTable();
      sim.runSimulation("lava");
      expect(sim.orderedMultirunEruptions.length).toBe(1);

      sim.runSimulation("lava");
      expect(sim.orderedMultirunEruptions.length).toBe(1);
    });

    it("adds no row for a vog-only run", () => {
      sim.newMultirunTable();
      sim.runSimulation("vog");
      sendVogComplete(MockWorker.instances[0]);

      expect(sim.orderedMultirunEruptions).toEqual([]);
    });

    it("reports the area covered by any eruption", () => {
      sim.newMultirunTable();
      completeEruptions(1);
      sim.runSimulation("lava");
      sendLavaGrid(MockWorker.instances[1], true, [[1, 1], [1, 1]]);

      const [first, second] = sim.orderedMultirunEruptions;
      expect(sim.eruptionAcres(first)).toBeCloseTo(3 * kCellSize ** 2 / kSquareMetersPerAcre);
      expect(sim.eruptionAcres(second)).toBeCloseTo(4 * kCellSize ** 2 / kSquareMetersPerAcre);
      expect(sim.acresCovered).toBeCloseTo(sim.eruptionAcres(second));
    });

    it("allows selecting a completed eruption only when none is in progress", () => {
      sim.newMultirunTable();
      expect(sim.canSelect(undefined)).toBe(false);

      completeEruptions(1);
      const first = sim.multirunEruptions.getEruption(1);
      expect(sim.canSelect(first)).toBe(true);

      sim.runSimulation("lava");
      expect(sim.canSelect(first)).toBe(false);
      expect(sim.canSelect(sim.currentEruption)).toBe(false);
    });

    it("is removed by clearMultirunTable and by reset", () => {
      sim.newMultirunTable();
      expect(sim.hasMultirunTable).toBe(true);
      sim.clearMultirunTable();
      expect(sim.hasMultirunTable).toBe(false);

      sim.newMultirunTable();
      expect(sim.hasMultirunTable).toBe(true);
      sim.reset();
      expect(sim.hasMultirunTable).toBe(false);
    });
  });
});
