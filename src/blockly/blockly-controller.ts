import { action, makeObservable, observable } from "mobx";
import { blocklyStore } from "../stores/blockly-store";
import { IStore } from "../stores/stores";
import { DEFORMATION_SIMULATION_WARNING } from "../strings/blockly-controller";
import { IInterpreterController, makeInterpreterController } from "./interpreter";

interface Workspace {
  highlightBlock: (id: string|null) => void;
  getBlocksByType: (name: string) => [];
}

export class BlocklyController {

  @observable
  public running = false;
  @observable
  public paused = false;
  public code = "";

  private stores: IStore;
  private interpreterController?: IInterpreterController;
  private workspace: Workspace;
  private steppingThroughBlock = false;

  public constructor(stores: IStore) {
    this.stores = stores;
    makeObservable(this);
  }

  @action
  public setCode = (code: string, workspace: Workspace) => {
    this.code = code;

    if (this.interpreterController) {
      this.interpreterController.stop();
      workspace.highlightBlock(null);
    }
    this.running = false;
    this.paused = false;
    this.workspace = workspace;
    this.interpreterController = makeInterpreterController(code, this, this.stores, workspace);

    this.stores.blocklyStore.setBlocklyCode(code, workspace);
    this.parseVariables();
  };

  private validateLoops = () => {
    // counting 'run from year...' blocks for deformation graph
    // if more than 3 blocks are being used, need to alert user and not run code
    const numberOfLoops = this.workspace.getBlocksByType("run-from-year-loop");
    if (numberOfLoops.length > 3) {
      this.throwError(DEFORMATION_SIMULATION_WARNING);
      this.stop();
      return false;
    }
    return true;
  };

  @action
  public run = () => {
    if (!this.validateLoops()) return;
    // running takes over from a step that's waiting, such as for a download or a simulation
    this.steppingThroughBlock = false;

    this.stores.seismicSimulation.reset();
    // resetting would stop the simulation a waiting step needs to finish
    if (!this.interpreterController?.isWaiting()) {
      this.stores.lavaSimulation.reset();
    }

    const reset = () => {
      this.setCode(this.code, this.workspace);
    };
    if (this.interpreterController && this.code) {
      // set first, as a program that has already been stepped to its end completes, and resets, right away
      this.running = true;
      this.interpreterController.run(reset);
    }

    this.stores.chartsStore.reset();
    this.stores.samplesCollectionsStore.reset();
    this.stores.blocklyStore.runClicked();
  };

  @action
  public reset = () => {
    this.setCode(this.code, this.workspace);
    this.stores.tephraSimulation.reset();
    this.stores.seismicSimulation.reset();
    this.stores.lavaSimulation.reset();
    this.stores.chartsStore.reset();
    this.stores.samplesCollectionsStore.reset();
  };

  @action
  public stop = () => {
    if (this.interpreterController) {
      this.interpreterController.stop();
      this.running = false;
      this.paused = false;
    }
  };

  // pauses the interpreter run without setting self.running = false
  @action
  public pause = () => {
    if (this.interpreterController) {
      this.interpreterController.pause();
      this.paused = true;
    }
  };

  // only restarts if self.running = true. If user hit stop between `pause` and this
  // function, this won't restart the run.
  @action
  public unpause = () => {
    if (this.interpreterController && this.running) {
      const reset = () => {
        this.setCode(this.code, this.workspace);
      };
      this.interpreterController.run(reset);
      this.paused = false;
    }
  };

  /**
   * Steps through one complete block.
   * This sets steppingThroughBlock to true, and then repeatedly calls `step` on the interpreter
   * until steppingThroughBlock is false. All blocks are wrapped with code that will call endStep
   * at the end of the block's function, which will set steppingThroughBlock to false.
   * A block that waits, such as for a download or a simulation, finishes when the wait does.
   */
  @action
  public step = () => {
    if (!this.validateLoops()) return;
    const controller = this.interpreterController;
    // the step that's waiting finishes the block when the wait is over
    if (!controller || controller.isWaiting()) return;

    this.steppingThroughBlock = true;

    // guard against infinite loops or a block failing to call endStep
    const maxInvocations = 100;
    let invocations = 0;

    const stepThroughBlock = () => {
      // loading a program replaces the controller, which ends this step
      while (controller === this.interpreterController && this.steppingThroughBlock &&
             invocations++ < maxInvocations) {
        if (controller.isWaiting()) {
          // waiting doesn't count toward the limit, which would otherwise run out during a slow wait
          invocations--;
          controller.whenReady(stepThroughBlock);
          return;
        }
        controller.step();
      }
    };
    stepThroughBlock();
  };

  // called by interpreted block code
  @action
  public startStep = () => {
    // anything we need to do at start of step (previously we turned off
    // animation before moving to next block)
  };

  // called by interpreted block code
  @action
  public endStep = () => {
    this.steppingThroughBlock = false;
  };

  @action
  public throwError = (errorMessage: string) => {
    this.pause();
    alert(errorMessage);
    this.reset();
  };

  /**
   * This manually parses code to find fields that the user has named, for use
   * in pull-down menus or similar. This is essentially doing what Blockly's
   * variables system does, without the hassle of dealing with Blockly's custom
   * variable syntax and dynamic creation of blocks to deal with them.
   *
   * Currently we parse for is the "create_sample_location" and "create_sample_collection"
   * blocks, so that we can populate the relevant dropdowns.
   *
   * Note that this process doesn't actually create a samplesCollection, that happens
   * when the code is actually run.
   */
  private parseVariables() {
    const flagLocationsRegex = /addFlagLocation\(\s*{[\s\S]*?name:\s*"([^"]+)"[\s\S]*?}\s*\)/g;
    const sampleLocationsRegex = /createSampleLocation\({name: "([^"]*)"/gm;
    const sampleCollectionsRegex = /createSampleCollection\({name: "([^"]*)"/gm;

    const findValues = (regex: RegExp) => {
      const results: [string, string][] = [];
      let match;
      while ((match = regex.exec(this.code)) !== null) {
        const value = match[1];
        if (value) results.push([value, value]);   // dropdowns need two strings
      }
      return results;
    };

    blocklyStore.setFlagLocations(findValues(flagLocationsRegex));
    blocklyStore.setSampleLocations(findValues(sampleLocationsRegex));
    blocklyStore.setSampleCollections(findValues(sampleCollectionsRegex));
  }
}
