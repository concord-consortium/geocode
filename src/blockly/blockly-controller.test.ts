import { Datasets } from "../stores/data-sets";
import { lavaSimulation } from "../stores/lava-simulation-store";
import { IStore } from "../stores/stores";
import * as unavcoData from "../utilities/unavco-data";
import { BlocklyController } from "./blockly-controller";

jest.mock("../stores/lava-simulation-store", () => ({
  lavaSimulation: { raster: {}, runSimulation: jest.fn(), setWindPattern: jest.fn() }
}));

const makeStores = () => ({
  blocklyStore: { setBlocklyCode: jest.fn(), runClicked: jest.fn() },
  chartsStore: { addArbitraryChart: jest.fn(), reset: jest.fn() },
  lavaSimulation: { reset: jest.fn() },
  samplesCollectionsStore: { reset: jest.fn() },
  seismicSimulation: { reset: jest.fn() },
  tephraSimulation: { reset: jest.fn() },
  uiStore: { speed: 1 }
});

const mockRunSimulation = lavaSimulation.runSimulation as jest.Mock;
// the simulation block's last call, which shows whether the block has finished
const mockSetWindPattern = lavaSimulation.setWindPattern as jest.Mock;

describe("BlocklyController.step", () => {
  // code like Blockly generates for a simulation block followed by another block
  const code = `
    startStep("simulation");
    runMolassesSimulation();
    setWindPattern("kona");
    endStep();
    startStep("next");
    endStep();
  `;

  let controller: BlocklyController;
  let stores: ReturnType<typeof makeStores>;
  let workspace: { highlightBlock: jest.Mock, getBlocksByType: () => [] };
  let finishSimulation: (() => void) | undefined;

  beforeEach(() => {
    finishSimulation = undefined;
    mockRunSimulation.mockReset();
    mockSetWindPattern.mockReset();
    // the simulation runs in a worker, so it finishes some time after it starts
    mockRunSimulation.mockImplementation((_sim: string, onFinish: () => void) => { finishSimulation = onFinish; });

    stores = makeStores();
    controller = new BlocklyController(stores as unknown as IStore);
    workspace = { highlightBlock: jest.fn(), getBlocksByType: () => [] };
    controller.setCode(code, workspace);
  });

  it("finishes a simulation block in one Step when the simulation completes", () => {
    controller.step();
    expect(mockRunSimulation).toHaveBeenCalledWith("lava", expect.any(Function));
    expect(workspace.highlightBlock).toHaveBeenLastCalledWith("simulation");
    expect(mockSetWindPattern).not.toHaveBeenCalled();

    // another Step while the simulation runs doesn't start the next block
    controller.step();
    expect(workspace.highlightBlock).not.toHaveBeenCalledWith("next");

    finishSimulation?.();
    expect(mockSetWindPattern).toHaveBeenCalledTimes(1);
    expect(workspace.highlightBlock).not.toHaveBeenCalledWith("next");

    controller.step();
    expect(workspace.highlightBlock).toHaveBeenLastCalledWith("next");
  });

  it("doesn't finish the step after a reset replaces the program", () => {
    controller.step();
    controller.setCode(code, workspace);
    finishSimulation?.();
    expect(mockSetWindPattern).not.toHaveBeenCalled();
  });

  it("lets Run take over from a step that's waiting for a simulation", () => {
    jest.useFakeTimers();
    try {
      controller.step();
      controller.run();
      // the simulation the program is waiting for keeps running
      expect(stores.lavaSimulation.reset).not.toHaveBeenCalled();

      finishSimulation?.();
      jest.runAllTimers();
      expect(mockSetWindPattern).toHaveBeenCalledTimes(1);
      expect(workspace.highlightBlock).toHaveBeenCalledWith("next");
      expect(controller.running).toBe(false);
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("BlocklyController.step with a Graph GPS location block", () => {
  // code like Blockly generates for a Graph GPS location block followed by another block
  const code = `
    startStep("gps");
    graphGPSPositions({station: "BVPP", timeRange: {}});
    endStep();
    startStep("next");
    endStep();
  `;

  let controller: BlocklyController;
  let stores: ReturnType<typeof makeStores>;
  let workspace: { highlightBlock: jest.Mock, getBlocksByType: () => [] };

  // lets promise callbacks run
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    jest.spyOn(Datasets, "getGPSPositionTimeData").mockReturnValue({ data: [], dataOffset: 0 });
    stores = makeStores();
    controller = new BlocklyController(stores as unknown as IStore);
    workspace = { highlightBlock: jest.fn(), getBlocksByType: () => [] };
    controller.setCode(code, workspace);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("finishes the block in one Step when the station's data is already downloaded", async () => {
    jest.spyOn(Datasets, "loadGPSPositionTimeData").mockResolvedValue([]);
    controller.step();
    await settle();
    expect(stores.chartsStore.addArbitraryChart).toHaveBeenCalledTimes(1);

    controller.step();
    expect(workspace.highlightBlock).toHaveBeenLastCalledWith("next");
  });

  it("ignores a download that finishes after a reset replaces the program", async () => {
    let finishDownload: (() => void) | undefined;
    jest.spyOn(Datasets, "loadGPSPositionTimeData").mockReturnValue(
      new Promise(resolve => { finishDownload = () => resolve([]); }));
    controller.step();
    controller.setCode(code, workspace);
    finishDownload?.();
    await settle();
    expect(stores.chartsStore.addArbitraryChart).not.toHaveBeenCalled();
  });
});

describe("BlocklyController.step with the All wind data block", () => {
  // code like Blockly generates for a block that uses all the wind data, followed by another block
  const code = `
    startStep("wind");
    filter({dataset: getAllWindData(), filter: {}});
    endStep();
    startStep("next");
    endStep();
  `;
  const windData = [{ speed: 13.7, direction: 255.1 }];

  let controller: BlocklyController;
  let stores: ReturnType<typeof makeStores>;
  let workspace: { highlightBlock: jest.Mock, getBlocksByType: () => [] };

  // lets promise callbacks run
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    jest.spyOn(Datasets, "filter").mockReturnValue([]);
    stores = makeStores();
    controller = new BlocklyController(stores as unknown as IStore);
    workspace = { highlightBlock: jest.fn(), getBlocksByType: () => [] };
    controller.setCode(code, workspace);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("gives the program the wind data once it's downloaded", async () => {
    jest.spyOn(Datasets, "loadAllData").mockResolvedValue(windData);
    controller.step();
    await settle();
    expect(Datasets.filter).toHaveBeenCalledWith(windData, {});

    controller.step();
    expect(workspace.highlightBlock).toHaveBeenLastCalledWith("next");
  });

  it("stops the program with a message when the download fails", async () => {
    // throwError shows its message with alert
    const alertMock = jest.spyOn(window, "alert").mockImplementation(() => undefined);
    jest.spyOn(Datasets, "loadAllData").mockRejectedValue(new Error("no network"));
    controller.step();
    await settle();
    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining("The wind data could not be downloaded."));
    expect(Datasets.filter).not.toHaveBeenCalled();
  });

  it("ignores a download that finishes after a reset replaces the program", async () => {
    let finishDownload: (() => void) | undefined;
    jest.spyOn(Datasets, "loadAllData").mockReturnValue(
      new Promise(resolve => { finishDownload = () => resolve(windData); }));
    controller.step();
    controller.setCode(code, workspace);
    finishDownload?.();
    await settle();
    expect(Datasets.filter).not.toHaveBeenCalled();
  });
});

describe("BlocklyController.step with the GPS stations blocks", () => {
  // code like Blockly generates for a Show GPS stations block given all the stations, followed by another block
  const code = `
    startStep("stations");
    showGPSStations(getAllGPSStations());
    endStep();
    startStep("named");
    showGPSStations("AGMT");
    endStep();
    startStep("next");
    endStep();
  `;
  const stations = [{ id: "ACSX" }, { id: "AGMT" }];

  let controller: BlocklyController;
  let stores: ReturnType<typeof makeStores> & { seismicSimulation: { allGPSStations: any[], showGPSStations: jest.Mock } };
  let workspace: { highlightBlock: jest.Mock, getBlocksByType: () => [] };

  // lets promise callbacks run
  const settle = () => new Promise(resolve => setTimeout(resolve, 0));

  beforeEach(() => {
    const baseStores = makeStores();
    stores = { ...baseStores,
               seismicSimulation: { ...baseStores.seismicSimulation, allGPSStations: stations, showGPSStations: jest.fn() } };
    controller = new BlocklyController(stores as unknown as IStore);
    workspace = { highlightBlock: jest.fn(), getBlocksByType: () => [] };
    controller.setCode(code, workspace);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("gives the program the stations once they're downloaded, and shows stations named by id", async () => {
    jest.spyOn(unavcoData, "loadGPSStations").mockResolvedValue(stations as any);
    controller.step();
    await settle();
    await settle();
    expect(stores.seismicSimulation.showGPSStations).toHaveBeenLastCalledWith(stations);

    controller.step();
    await settle();
    expect(stores.seismicSimulation.showGPSStations).toHaveBeenLastCalledWith("AGMT");

    controller.step();
    expect(workspace.highlightBlock).toHaveBeenLastCalledWith("next");
  });

  it("stops the program with a message when the download fails", async () => {
    // throwError shows its message with alert
    const alertMock = jest.spyOn(window, "alert").mockImplementation(() => undefined);
    jest.spyOn(unavcoData, "loadGPSStations").mockRejectedValue(new Error("no network"));
    controller.step();
    await settle();
    expect(alertMock).toHaveBeenCalledWith(expect.stringContaining("The GPS station data could not be downloaded."));
    expect(stores.seismicSimulation.showGPSStations).not.toHaveBeenCalled();
  });
});
