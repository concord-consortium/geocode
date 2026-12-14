import { lavaSimulation } from "../stores/lava-simulation-store";
import { IStore } from "../stores/stores";
import { BlocklyController } from "./blockly-controller";

jest.mock("../stores/lava-simulation-store", () => ({
  lavaSimulation: { runSimulation: jest.fn(), setWindPattern: jest.fn() }
}));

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
  let workspace: { highlightBlock: jest.Mock, getBlocksByType: () => [] };
  let finishSimulation: (() => void) | undefined;

  beforeEach(() => {
    finishSimulation = undefined;
    mockRunSimulation.mockReset();
    mockSetWindPattern.mockReset();
    // the simulation runs in a worker, so it finishes some time after it starts
    mockRunSimulation.mockImplementation((_sim: string, onFinish: () => void) => { finishSimulation = onFinish; });

    const stores = { blocklyStore: { setBlocklyCode: jest.fn() }, uiStore: { speed: 1 } } as unknown as IStore;
    controller = new BlocklyController(stores);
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
});
