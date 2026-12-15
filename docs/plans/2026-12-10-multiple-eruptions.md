# Multiple Eruptions Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Keep every lava eruption from a LavaCoder program run on the map, with one drawn in the
normal lava colors and the rest in a subdued style.

**Architecture:** The lava simulation store records each eruption in a small MST model and keeps
each completed eruption's grid in a module-level map. The overlay hook keeps one Cesium imagery
layer per completed eruption and reconciles them when an eruption completes or the foreground
eruption changes. Design: [2026-12-10-multiple-eruptions-design.md](2026-12-10-multiple-eruptions-design.md).

**Tech Stack:** TypeScript, React, MobX / mobx-state-tree, `@cesium/engine` 17, Jest with ts-jest
and jsdom.

---

## Read this first

**Vocabulary** (use these names exactly):

- *Eruption*: one lava run.
- *Foreground* eruption: the one drawn in the normal lava colors. It is the selected eruption, or
  the latest one when nothing is selected.
- *Background* eruption: any other completed eruption.
- *Current* eruption: the one in progress.

**How eruptions run today.** A Blockly program calls `lavaSimulation.runSimulation("lava" | "vog" |
"both", onFinish)` in [src/stores/lava-simulation-store.ts](../../src/stores/lava-simulation-store.ts).
It creates a web worker. The worker posts `{ status: "updatedGrid", grid, gridBounds, pulseCount,
complete }` about every 200 ms, and the store copies `grid` into the module-level `lavaElevations`.
The grid is kept outside MST because storing it in the model is slow, so an observable
(`coveredCells`) is updated alongside it to trigger reactions.
[src/hooks/lava-coder/use-lava-overlay.ts](../../src/hooks/lava-coder/use-lava-overlay.ts) reacts
to `coveredCells`, turns the grid into a PNG data URL with `visualizeLava`, and adds it to the
Cesium viewer as an imagery layer. `reset()` runs at the start of every program run and on the
Reset button.

Pressing Stop halts the Blockly interpreter but does not terminate the worker, so an eruption that
has started always runs to completion unless the program is reset or run again.

**Code style, from the review of PR #464.** These are requirements, not preferences:

- Comments are one line, sit next to the code they explain, and only explain what is not obvious.
  No narration, no history, no references to other components. The code blocks below already have
  the comments they need; do not add more.
- Name things for what they are, not how they look. Nothing in this work is called "gray".
- Use a named constant instead of a comment that explains a literal.

**Commands:**

- One test file: `npx jest src/path/to/file.test.ts`
- All unit tests: `npm test`
- Lint: `npm run lint`
- Type check: `npx tsc --noEmit --project .`

Jest takes around 15 seconds to start in this repo. That is normal.

**Commits:** prefix messages with `GEOCODE-153`. Do not push.

---

### Task 1: Shared types

**Files:**
- Modify: `src/types/lava-coder/lava-coder-types.ts`
- Modify: `src/stores/lava-simulation-store.ts:22-27`

**Step 1: Add the types**

Append to `src/types/lava-coder/lava-coder-types.ts`:

```ts
export interface GridBounds {
  east: number;
  north: number;
  south: number;
  west: number;
}

export type LavaRenderStyle = "foreground" | "background";
```

**Step 2: Use `GridBounds` in the store**

In `src/stores/lava-simulation-store.ts`, change the types import to:

```ts
import { FlagLocation, GridBounds, WindPattern } from "../types/lava-coder/lava-coder-types";
```

and replace the two inline bounds types:

```ts
export let gridBounds: GridBounds | undefined;
```

```ts
export let vogBounds: GridBounds | undefined;
```

**Step 3: Type check**

Run: `npx tsc --noEmit --project .`
Expected: no errors.

**Step 4: Commit**

```bash
git add src/types/lava-coder/lava-coder-types.ts src/stores/lava-simulation-store.ts
git commit -m "GEOCODE-153 Add GridBounds and LavaRenderStyle types"
```

---

### Task 2: Eruption model

**Files:**
- Create: `src/models/eruption.ts`
- Test: `src/models/eruption.test.ts`

**Step 1: Write the failing tests**

Create `src/models/eruption.test.ts`:

```ts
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
```

**Step 2: Run the tests to verify they fail**

Run: `npx jest src/models/eruption.test.ts`
Expected: FAIL with "Cannot find module './eruption'".

**Step 3: Write the model**

Create `src/models/eruption.ts`:

```ts
import { types } from "mobx-state-tree";

export const Eruption = types.model("Eruption", {
  id: types.identifierNumber,
  residual: types.number,
  totalVolume: types.number,
  ventLatitude: types.number,
  ventLongitude: types.number,
  coveredCells: 0,
  pulseCount: 0,
  complete: false
})
.actions(self => ({
  setComplete() {
    self.complete = true;
  },
  setCoveredCells(coveredCells: number) {
    self.coveredCells = coveredCells;
  },
  setPulseCount(pulseCount: number) {
    self.pulseCount = pulseCount;
  }
}));

export type EruptionType = typeof Eruption.Type;

export interface EruptionSettings {
  residual: number;
  totalVolume: number;
  ventLatitude: number;
  ventLongitude: number;
}

export const EruptionHistory = types.model("EruptionHistory", {
  eruptions: types.map(Eruption)
})
.views(self => ({
  // Ids only ever increase, so insertion order is id order.
  get orderedEruptions() {
    return Array.from(self.eruptions.values());
  },
  getEruption(id: number) {
    return self.eruptions.get(String(id));
  }
}))
.views(self => ({
  get completedEruptions() {
    return self.orderedEruptions.filter(eruption => eruption.complete);
  },
  get latestEruption(): EruptionType | undefined {
    return self.orderedEruptions[self.orderedEruptions.length - 1];
  }
}))
.views(self => ({
  get nextId() {
    return (self.latestEruption?.id ?? 0) + 1;
  }
}))
.actions(self => ({
  addEruption(settings: EruptionSettings) {
    return self.eruptions.put({ id: self.nextId, ...settings });
  },
  removeEruption(id: number) {
    self.eruptions.delete(String(id));
  },
  clear() {
    self.eruptions.clear();
  }
}));

export type EruptionHistoryType = typeof EruptionHistory.Type;
```

**Step 4: Run the tests to verify they pass**

Run: `npx jest src/models/eruption.test.ts`
Expected: PASS, 7 tests.

**Step 5: Commit**

```bash
git add src/models/eruption.ts src/models/eruption.test.ts
git commit -m "GEOCODE-153 Add Eruption and EruptionHistory models"
```

---

### Task 3: Record eruptions in the store

**Files:**
- Modify: `src/stores/lava-simulation-store.ts`
- Test: `src/stores/lava-simulation-store.test.ts` (new)

**Step 1: Write the failing tests**

Create `src/stores/lava-simulation-store.test.ts`. The three `jest.mock` calls are needed because
`@cesium/engine` and `query-string` (behind `url-query`) are ESM that Jest cannot parse, and
because the real workers cannot run in Jest. The mock class name must start with `Mock` or Jest
will refuse to use it inside `jest.mock`.

```ts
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

  it("counts covered cells on the eruption that is in progress", () => {
    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    sim.runSimulation("lava");

    expect(sim.eruptionHistory.getEruption(1)?.coveredCells).toBe(3);
    expect(sim.currentEruption?.coveredCells).toBe(0);

    sendLavaGrid(MockWorker.instances[1], false, [[1, 0], [0, 0]]);
    expect(sim.eruptionHistory.getEruption(1)?.coveredCells).toBe(3);
    expect(sim.currentEruption?.coveredCells).toBe(1);
  });

  it("counts pulses on the eruption that is in progress and reports the foreground eruption's", () => {
    expect(sim.pulseCount).toBe(0);

    sim.runSimulation("lava");
    sendLavaGrid(MockWorker.instances[0], true);
    expect(sim.pulseCount).toBe(uiStore.pulsesPerEruption);

    sim.runSimulation("lava");
    expect(sim.pulseCount).toBe(0);

    sendLavaGrid(MockWorker.instances[1], false);
    expect(sim.pulseCount).toBe(1);
    expect(sim.eruptionHistory.getEruption(1)?.pulseCount).toBe(uiStore.pulsesPerEruption);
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
```

**Step 2: Run the tests to verify they fail**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: FAIL. TypeScript reports that `eruptionFootprints` is not exported and `eruptionHistory`
does not exist.

**Step 3: Implement**

Append to `src/types/lava-coder/lava-coder-types.ts`:

```ts
export interface EruptionFootprint {
  grid: number[][];
  bounds: GridBounds;
  imageUrls: Partial<Record<LavaRenderStyle, string>>;
}
```

The remaining edits are in `src/stores/lava-simulation-store.ts`.

Add the model import below the `data-table` import, and add `EruptionFootprint` to the types import:

```ts
import { EruptionHistory, EruptionType } from "../models/eruption";
```

```ts
import { EruptionFootprint, FlagLocation, GridBounds, WindPattern } from "../types/lava-coder/lava-coder-types";
```

Below the `vogBounds` declaration, add:

```ts
// Kept outside the MST model for the same reason as lavaElevations.
export const eruptionFootprints = new Map<number, EruptionFootprint>();
```

Remove `pulseCount: 0` from the model properties and `coveredCells: 0,` from `.volatile`. Both
counts live on each `Eruption`. Also remove the `setPulseCount` action and the unused `isRunning`
view. Then, in `.volatile`, after `dataTable`:

```ts
    eruptionHistory: EruptionHistory.create(),
    currentEruption: undefined as EruptionType | undefined,
```

In the first `.views` block, after `cellArea`, add this. Task 4 extends it to honor a selection.

```ts
    get foregroundEruption() {
      return self.eruptionHistory.latestEruption;
    },
```

Change the second `.views` block to read the foreground eruption:

```ts
    get acresCovered() {
      const coveredCells = self.foregroundEruption?.coveredCells ?? 0;
      return coveredCells * self.cellArea / kSquareMetersPerAcre; // Convert square meters to acres
    },
    get pulseCount() {
      return self.foregroundEruption?.pulseCount ?? 0;
    }
```

The progress bar keeps reading `lavaSimulation.pulseCount`, so it needs no change.

Change the body of the `countCoveredCells` action to:

```ts
      self.currentEruption?.setCoveredCells(countCoveredCells(grid));
```

In the first `.actions` block (the one that starts with `addFlagLocation`), add these, keeping the
block's alphabetical order:

```ts
    beginEruption() {
      const incompleteEruption = self.currentEruption;
      if (incompleteEruption) {
        self.currentEruption = undefined;
        self.eruptionHistory.removeEruption(incompleteEruption.id);
      }
      const { residual, totalVolume, ventLatitude, ventLongitude } = self;
      self.currentEruption = self.eruptionHistory.addEruption({ residual, totalVolume, ventLatitude, ventLongitude });
    },
```

```ts
    clearEruptions() {
      self.currentEruption = undefined;
      self.eruptionHistory.clear();
      eruptionFootprints.clear();
    },
```

```ts
    completeEruption() {
      const eruption = self.currentEruption;
      if (!eruption) return;

      if (lavaElevations?.length && gridBounds) {
        eruptionFootprints.set(eruption.id, { grid: lavaElevations, bounds: gridBounds, imageUrls: {} });
      }
      eruption.setComplete();
      self.currentEruption = undefined;
    },
```

In `runSimulation`, inside `if (runLava)`, call `beginEruption` between terminating the old worker
and creating the new one:

```ts
        if (self.lavaWorker) {
          self.lavaWorker.terminate();
        }

        self.beginEruption();

        self.lavaWorker = new LavaWorker();
```

In the lava worker's `updatedGrid` handler, replace `self.setPulseCount(e.data.pulseCount);` with:

```ts
              self.currentEruption?.setPulseCount(e.data.pulseCount);
```

and replace `if (complete) completeSim();` with:

```ts
              if (complete) {
                self.completeEruption();
                completeSim();
              }
```

Leave the vog worker's `if (complete) completeSim();` alone.

In `reset()`, remove `self.setPulseCount(0);` and `self.coveredCells = 0;`, and add a call after
`self.clearDataTable();`:

```ts
      self.clearEruptions();
```

In the comment above `lavaElevations`, change "like coveredCells or pulseCount" to "like an
eruption's coveredCells or pulseCount" and rewrap it.

The store no longer has `coveredCells`, so update the guard in
`src/hooks/lava-coder/use-lava-overlay.ts` to keep it compiling. Task 6 replaces the hook.

```ts
      const { currentEruption, raster } = lavaSimulation;

      if (!currentEruption?.coveredCells || !lavaElevations || !gridBounds || !raster || !viewer) return;
```

**Step 4: Run the tests to verify they pass**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: PASS, 10 tests.

**Step 5: Commit**

```bash
git add src/stores/lava-simulation-store.ts src/stores/lava-simulation-store.test.ts src/hooks/lava-coder/use-lava-overlay.ts src/types/lava-coder/lava-coder-types.ts
git commit -m "GEOCODE-153 Record lava eruptions and their footprints in the store"
```

---

### Task 4: Selection and the foreground eruption

**Files:**
- Modify: `src/stores/lava-simulation-store.ts`
- Test: `src/stores/lava-simulation-store.test.ts`

**Step 1: Write the failing tests**

Add this `describe` block inside the existing `describe("lava simulation store eruptions", ...)`,
after the last `it`:

```ts
  describe("foreground eruption", () => {
    function completeEruptions(count: number) {
      for (let i = 0; i < count; i++) {
        sim.runSimulation("lava");
        sendLavaGrid(MockWorker.instances[MockWorker.instances.length - 1], true);
      }
    }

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
      sim.setSelectedEruption(1);

      expect(sim.foregroundEruption?.id).toBe(1);
    });

    it("returns to the latest eruption when the selection is cleared", () => {
      completeEruptions(2);
      sim.setSelectedEruption(1);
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
```

There is no separate test for selecting an incomplete eruption: the only incomplete eruption is the
current one, and the "in progress" test covers it.

**Step 2: Run the tests to verify they fail**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: FAIL. TypeScript reports that `foregroundEruption`, `setSelectedEruption` and
`selectedEruptionId` do not exist.

**Step 3: Implement**

In `.volatile`, after `currentEruption`:

```ts
    selectedEruptionId: undefined as number | undefined,
```

Replace the `foregroundEruption` view in the first `.views` block with:

```ts
    get foregroundEruption() {
      const selectedEruption = self.selectedEruptionId != null
        ? self.eruptionHistory.getEruption(self.selectedEruptionId)
        : undefined;
      return selectedEruption ?? self.eruptionHistory.latestEruption;
    },
```

In `beginEruption`, clear the selection before adding the new eruption:

```ts
      self.selectedEruptionId = undefined;
      const { residual, totalVolume, ventLatitude, ventLongitude } = self;
      self.currentEruption = self.eruptionHistory.addEruption({ residual, totalVolume, ventLatitude, ventLongitude });
```

In `clearEruptions`, add as the second line:

```ts
      self.selectedEruptionId = undefined;
```

Add the action to the same block, in alphabetical order:

```ts
    setSelectedEruption(id: number | undefined) {
      if (id == null) {
        self.selectedEruptionId = undefined;
        return;
      }

      if (self.currentEruption || !self.eruptionHistory.getEruption(id)?.complete) return;

      self.selectedEruptionId = id;
    },
```

**Step 4: Run the tests to verify they pass**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: PASS, 18 tests.

**Step 5: Commit**

```bash
git add src/stores/lava-simulation-store.ts src/stores/lava-simulation-store.test.ts
git commit -m "GEOCODE-153 Add eruption selection and foregroundEruption to the store"
```

---

### Task 5: Render styles

The pixel logic moves to its own file so it can be tested. `visualize-lava.ts` creates a canvas
when it is imported, which jsdom does not support.

**Files:**
- Create: `src/utilities/lava-coder/lava-pixels.ts`
- Test: `src/utilities/lava-coder/lava-pixels.test.ts`
- Modify: `src/utilities/lava-coder/visualize-lava.ts`
- Modify: `src/hooks/lava-coder/use-lava-overlay.ts:23`

**Step 1: Write the failing tests**

Create `src/utilities/lava-coder/lava-pixels.test.ts`. The elevations are chosen so no channel lands on
a half value, because `Uint8ClampedArray` rounds halves to even.

```ts
import { lavaPixels } from "./lava-pixels";

function pixel(pixels: Uint8ClampedArray, width: number, row: number, column: number) {
  const index = (row * width + column) * 4;
  return Array.from(pixels.slice(index, index + 4));
}

describe("lavaPixels", () => {
  it("returns four channels per cell", () => {
    expect(lavaPixels([[0, 1, 0], [1, 0, 1]], 10).length).toBe(2 * 3 * 4);
  });

  it("makes cells without lava transparent in both styles", () => {
    expect(pixel(lavaPixels([[0, 1]], 10), 2, 0, 0)[3]).toBe(0);
    expect(pixel(lavaPixels([[0, 1]], 10, "background"), 2, 0, 0)[3]).toBe(0);
  });

  describe("foreground", () => {
    const residual = 10;
    const pixels = lavaPixels([[2, 10, 20, 40]], residual);

    it("runs black to red up to the residual", () => {
      expect(pixel(pixels, 4, 0, 0)).toEqual([51, 0, 0, 255]);
      expect(pixel(pixels, 4, 0, 1)).toEqual([255, 0, 0, 255]);
    });

    it("runs red to yellow up to twice the residual and stays there", () => {
      expect(pixel(pixels, 4, 0, 2)).toEqual([255, 255, 0, 255]);
      expect(pixel(pixels, 4, 0, 3)).toEqual([255, 255, 0, 255]);
    });

    it("scales with the residual it is given", () => {
      expect(pixel(lavaPixels([[10]], 20), 1, 0, 0)).toEqual([128, 0, 0, 255]);
    });
  });

  describe("background", () => {
    const size = 7;
    const residual = 10;
    const grid = Array.from({ length: size }, () => Array.from({ length: size }, () => residual));
    const pixels = lavaPixels(grid, residual, "background");

    it("draws an outline two cells deep around the edge of the flow", () => {
      expect(pixel(pixels, size, 0, 0)).toEqual([43, 43, 43, 255]);
      expect(pixel(pixels, size, 1, 1)).toEqual([43, 43, 43, 255]);
      expect(pixel(pixels, size, 5, 3)).toEqual([43, 43, 43, 255]);
    });

    it("draws the interior in a neutral color that tracks depth", () => {
      expect(pixel(pixels, size, 3, 3)).toEqual([145, 145, 145, 255]);

      const deeper = grid.map(row => row.map(() => 2 * residual));
      expect(pixel(lavaPixels(deeper, residual, "background"), size, 3, 3)).toEqual([200, 200, 200, 255]);
    });

    it("treats a hole in the flow as an edge", () => {
      const withHole = grid.map(row => [...row]);
      withHole[3][3] = 0;

      expect(pixel(lavaPixels(withHole, residual, "background"), size, 3, 2)).toEqual([43, 43, 43, 255]);
    });
  });
});
```

**Step 2: Run the tests to verify they fail**

Run: `npx jest src/utilities/lava-coder/lava-pixels.test.ts`
Expected: FAIL with "Cannot find module './lava-pixels'".

**Step 3: Write `lavaPixels`**

Create `src/utilities/lava-coder/lava-pixels.ts`:

```ts
import { LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";

const kBackgroundOutlineCells = 2;
const kBackgroundOutlineLevel = 43;
const kBackgroundMinLevel = 90;
const kBackgroundMaxLevel = 200;

// Returns RGBA values for the grid, row by row.
export function lavaPixels(grid: number[][], residual: number, style: LavaRenderStyle = "foreground") {
  const width = grid[0].length;
  const height = grid.length;
  const data = new Uint8ClampedArray(width * height * 4);

  const hasLava = (y: number, x: number) => y >= 0 && y < height && x >= 0 && x < width && grid[y][x] > 0;
  const isNearEdge = (y: number, x: number) => {
    for (let dy = -kBackgroundOutlineCells; dy <= kBackgroundOutlineCells; dy++) {
      for (let dx = -kBackgroundOutlineCells; dx <= kBackgroundOutlineCells; dx++) {
        if (!hasLava(y + dy, x + dx)) return true;
      }
    }
    return false;
  };

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const lavaElevation = grid[y][x];
      const index = (y * width + x) * 4;
      if (lavaElevation > 0) {
        if (style === "background") {
          const depth = Math.min(1, lavaElevation / (2 * residual));
          const level = isNearEdge(y, x)
            ? kBackgroundOutlineLevel
            : kBackgroundMinLevel + (kBackgroundMaxLevel - kBackgroundMinLevel) * depth;
          data[index] = data[index + 1] = data[index + 2] = level;
          data[index + 3] = 255;
        } else {
          // Black -> Red up to residual, Red -> Yellow up to 2 * residual or greater
          data[index] = 255 * lavaElevation / residual;
          data[index + 1] = 255 * Math.max(0, Math.min(1, (lavaElevation - residual) / residual));
          data[index + 2] = 0;
          data[index + 3] = 255;
        }
      } else {
        // Transparent white
        data[index] = data[index + 1] = data[index + 2] = 255;
        data[index + 3] = 0;
      }
    }
  }

  return data;
}
```

**Step 4: Run the tests to verify they pass**

Run: `npx jest src/utilities/lava-coder/lava-pixels.test.ts`
Expected: PASS, 8 tests.

**Step 5: Rewrite `visualizeLava` to use it**

Replace the whole of `src/utilities/lava-coder/visualize-lava.ts` with:

```ts
import { LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";
import { lavaPixels } from "./lava-pixels";

const canvas = document.createElement("canvas");
const ctx = canvas.getContext("2d");

export function visualizeLava(grid: number[][], residual: number, style: LavaRenderStyle = "foreground") {
  if (!ctx) {
    throw new Error("Failed to get canvas context");
  }

  if (!grid.length || !grid[0].length) {
    throw new Error("Grid is empty or malformed");
  }

  const width = grid[0].length;
  const height = grid.length;
  canvas.width = width;
  canvas.height = height;

  const imageData = ctx.createImageData(width, height);
  imageData.data.set(lavaPixels(grid, residual, style));

  ctx.putImageData(imageData, 0, 0);
  return canvas.toDataURL("image/png");
}
```

`residual` is now a required argument, so the function no longer imports the store.

**Step 6: Keep the overlay compiling**

In `src/hooks/lava-coder/use-lava-overlay.ts`, change the one call so the code still builds. Task 6
replaces it.

```ts
      const url = visualizeLava(lavaElevations, currentEruption.residual);
```

**Step 7: Type check and run the tests**

Run: `npx tsc --noEmit --project .`
Expected: no errors.

Run: `npx jest src/utilities/lava-coder/lava-pixels.test.ts`
Expected: PASS, 8 tests.

**Step 8: Commit**

```bash
git add src/utilities/lava-coder/lava-pixels.ts src/utilities/lava-coder/lava-pixels.test.ts src/utilities/lava-coder/visualize-lava.ts src/hooks/lava-coder/use-lava-overlay.ts
git commit -m "GEOCODE-153 Add a background render style for lava"
```

---

### Task 6: Draw every eruption

There is no Jest test for this task. The hook is Cesium and canvas calls, neither of which runs in
jsdom; Task 7 verifies it in the browser.

**Files:**
- Modify: `src/hooks/lava-coder/use-lava-overlay.ts`

**Step 1: Replace the hook**

Replace the whole of `src/hooks/lava-coder/use-lava-overlay.ts` with:

```ts
import { CesiumWidget, ImageryLayer, Rectangle, SingleTileImageryProvider } from "@cesium/engine";
import { autorun, reaction } from "mobx";
import { useEffect, useRef } from "react";
import {
  eruptionFootprints, gridBounds, lavaElevations, lavaSimulation
} from "../../stores/lava-simulation-store";
import { GridBounds, LavaRenderStyle } from "../../types/lava-coder/lava-coder-types";
import { visualizeLava } from "../../utilities/lava-coder/visualize-lava";

interface CompletedEruptionLayer {
  layer: ImageryLayer;
  style: LavaRenderStyle;
}

// The provider is created synchronously so the layer is ready when it is added. Cesium only partly removes a layer that
// became ready after it was added, which leaves its image on the terrain.
function createLavaLayer(url: string, grid: number[][], bounds: GridBounds) {
  return new ImageryLayer(new SingleTileImageryProvider({
    url,
    tileWidth: grid[0].length,
    tileHeight: grid.length,
    rectangle: Rectangle.fromDegrees(bounds.west, bounds.south, bounds.east, bounds.north)
  }));
}

// Layers are removed without being destroyed. Cesium throws while rendering if a layer is destroyed while its imagery
// is still loading, and destroying a layer frees nothing that removing it doesn't.
function removeLavaLayer(viewer: CesiumWidget, layer: ImageryLayer | null) {
  if (layer) viewer.imageryLayers.remove(layer, false);
}

export function useLavaOverlay(viewer: CesiumWidget | null) {
  const lavaLayerRef = useRef<ImageryLayer | null>(null);
  // Two layers are displayed to avoid flickering. A layer is only removed when it is the third oldest.
  // This works as long as the lava always expands. If it ever contracts, this will display incorrectly.
  const oldLavaLayerRef = useRef<ImageryLayer | null>(null);
  const completedLayersRef = useRef(new Map<number, CompletedEruptionLayer>());

  // Draw the eruption in progress from the live grid.
  useEffect(() => {
    return autorun(() => {
      const { currentEruption, raster } = lavaSimulation;

      // Requiring currentEruption keeps a change to the lava thickness between eruptions from redrawing the last grid.
      if (!currentEruption?.coveredCells || !lavaElevations || !gridBounds || !raster || !viewer) return;

      const oldLayer = oldLavaLayerRef.current;
      oldLavaLayerRef.current = lavaLayerRef.current;

      const url = visualizeLava(lavaElevations, currentEruption.residual);
      lavaLayerRef.current = createLavaLayer(url, lavaElevations, gridBounds);

      viewer.imageryLayers.add(lavaLayerRef.current);
      removeLavaLayer(viewer, oldLayer);
    });
  }, [viewer]);

  // Keep one layer per completed eruption, in the style its role calls for.
  // This runs when an eruption starts or completes and when the selection changes.
  // It must not read an eruption's coveredCells, or it would run on every simulation frame.
  useEffect(() => {
    if (!viewer) return;

    const completedLayers = completedLayersRef.current;
    const stopWaitingToRemove = new Set<() => void>();

    // Replaced layers stay until the terrain has loaded their replacements, so the lava doesn't flicker.
    const removeOnceReplacementsLoad = (replacedLayers: (ImageryLayer | null)[]) => {
      const stopWaiting = viewer.scene.globe.tileLoadProgressEvent.addEventListener((loadQueueLength: number) => {
        if (loadQueueLength > 0) return;
        stopWaiting();
        stopWaitingToRemove.delete(stopWaiting);
        replacedLayers.forEach(layer => removeLavaLayer(viewer, layer));
      });
      stopWaitingToRemove.add(stopWaiting);
    };

    const dispose = autorun(() => {
      const { currentEruption, eruptionHistory, foregroundEruption } = lavaSimulation;
      const replacedLayers: (ImageryLayer | null)[] = [];

      // Determine the style for each completed eruption.
      const styles = new Map<number, LavaRenderStyle>();
      eruptionHistory.completedEruptions.forEach(eruption => {
        styles.set(eruption.id, eruption === foregroundEruption ? "foreground" : "background");
      });

      // Stop tracking old layers with styles that don't match. Layers of eruptions that are gone are removed now.
      completedLayers.forEach(({ layer, style }, id) => {
        const newStyle = styles.get(id);
        if (newStyle === style) return;

        completedLayers.delete(id);
        if (newStyle) {
          replacedLayers.push(layer);
        } else {
          removeLavaLayer(viewer, layer);
        }
      });

      // Add layers for completed eruptions not showing a layer with the correct style.
      let layerAdded = false;
      eruptionHistory.completedEruptions.forEach(eruption => {
        const footprint = eruptionFootprints.get(eruption.id);
        const style = styles.get(eruption.id);
        if (completedLayers.has(eruption.id) || !footprint || !style) return;

        const url = footprint.imageUrls[style] ?? visualizeLava(footprint.grid, eruption.residual, style);
        footprint.imageUrls[style] = url;
        const layer = createLavaLayer(url, footprint.grid, footprint.bounds);
        viewer.imageryLayers.add(layer);
        completedLayers.set(eruption.id, { layer, style });
        layerAdded = true;
      });

      const foregroundLayer = foregroundEruption && completedLayers.get(foregroundEruption.id)?.layer;
      if (foregroundLayer) viewer.imageryLayers.raiseToTop(foregroundLayer);

      // The eruption that just completed now has a foreground layer, so its in-progress layers can go.
      if (!currentEruption) replacedLayers.push(lavaLayerRef.current, oldLavaLayerRef.current);

      if (layerAdded) {
        removeOnceReplacementsLoad(replacedLayers);
      } else {
        replacedLayers.forEach(layer => removeLavaLayer(viewer, layer));
      }
    });

    return () => {
      dispose();
      stopWaitingToRemove.forEach(stopWaiting => stopWaiting());
      completedLayers.clear();
    };
  }, [viewer]);

  // Remove the in-progress lava layers when a new simulation starts (indicated by a new worker).
  // The effect above may already have removed them. Removing a layer twice is safe.
  useEffect(() => {
    return reaction(
      () => lavaSimulation.lavaWorker,
      () => {
        if (!viewer) return;
        removeLavaLayer(viewer, lavaLayerRef.current);
        removeLavaLayer(viewer, oldLavaLayerRef.current);
      }
    );
  }, [viewer]);
}
```

The comments above each effect capture the points below. Keep them in the code.

How the three effects fit together, so you can reason about a bug:

- While an eruption is in progress, the first effect draws it from the live grid, exactly as
  before. It now also requires `currentEruption`, so changing the lava thickness between eruptions
  no longer redraws the old grid.
- The second effect runs when an eruption starts, when one completes, and when the selection
  changes. It never reads an eruption's `coveredCells`, so it does not run on every simulation frame.
- When an eruption completes, the second effect adds its layer in the foreground style and removes
  the two in-progress layers once the terrain has finished loading tiles. A layer whose style
  changed is replaced the same way, so the old layer stays until the new one is drawn.
- Layers are created with `new ImageryLayer(new SingleTileImageryProvider(...))`, never with
  `ImageryLayer.fromProviderAsync`. A layer that becomes ready after it is added gets two sets of
  imagery on every loaded terrain tile, and Cesium frees only one of them when the layer is
  removed. The other stays drawn on top of later layers, which shows up as old lava-colored flows
  that change with the camera's zoom.
- `ImageryLayerCollection.remove` returns `false` for a layer that is no longer in the collection
  and does nothing else, so removing the same in-progress layer twice (once here, once in the third
  effect) is safe.
- Layers are never destroyed when they are removed. In this Cesium version `destroy()` frees
  nothing; it only makes the layer's methods throw. Cesium still calls into a layer briefly after
  removal while its image finishes loading, so destroying a recently created layer throws "This
  object was destroyed" during rendering.

**Step 2: Type check and lint**

Run: `npx tsc --noEmit --project .`
Expected: no errors.

Run: `npm run lint`
Expected: no errors.

**Step 3: Commit**

```bash
git add src/hooks/lava-coder/use-lava-overlay.ts
git commit -m "GEOCODE-153 Keep completed eruptions on the map"
```

---

### Task 7: Verify

**Step 1: Run all unit tests, lint and the type check**

Run: `npm test`
Expected: all suites pass, including the three new ones (7 + 18 + 8 tests).

Run: `npm run lint`
Expected: no errors.

Run: `npx tsc --noEmit --project .`
Expected: no errors.

**Step 2: Check it in the browser**

Run `npm start` and open the URL it prints with `?unit=LavaCoder` added.

For each case below, build the program in the Blocks tab, press Run, and compare with "Expected".
An eruption takes a while; wait for the progress bar to fill.

| Program | Expected |
|---|---|
| One `compute and visualize lava flow` | Looks exactly as it does on `master`. |
| Repeat 3 times: `set lava thickness` to a different value each time, then `compute and visualize lava flow` | Each finished flow turns to the background style when the next eruption starts. The last flow ends in the lava colors. No flow disappears and nothing flickers when an eruption finishes. |
| The same loop with the block that runs lava and vog together | Same as above, with vog drawn as before. |
| Ten eruptions in a loop | Panning and zooming after the program finishes is still smooth. If it is not, stop and report it; the design names a fallback. |

Then check these:

- Press Run again after a multi-eruption program finishes: the map clears before the first new
  eruption.
- Press Reset: every flow is removed.
- Press Stop during the second of three eruptions: the second eruption finishes (the worker is not
  stopped by Stop today) and the first stays in the background style.

To check selection, which has no UI yet, temporarily add this line at the bottom of
`src/stores/lava-simulation-store.ts`:

```ts
(window as any).lavaSimulation = lavaSimulation;
```

After a three-eruption program finishes, run in the browser console:

```js
lavaSimulation.setSelectedEruption(1)          // eruption 1 in lava colors, 2 and 3 in the background style
lavaSimulation.setSelectedEruption(undefined)  // eruption 3 back in lava colors
```

Move the camera right after each call to check that Cesium does not throw. A brief flash on the
two eruptions that swap styles is expected. **Remove the temporary line before committing.**

**Step 3: Confirm nothing is left uncommitted**

Run: `git status`
Expected: clean working tree.

---

## If something goes wrong

- **Cesium throws "This object was destroyed".** This is the GEOCODE-141 crash. A layer was
  destroyed while its imagery was still loading. Check that every removal goes through
  `removeLavaLayer`; do not enable or disable any camera controls.
- **The lava flickers when an eruption finishes.** The handoff in the second effect is not working.
  Check that `removeOnceReplacementsLoad` removes the replaced layers only after the new layers
  are visible.
- **Earlier eruptions stay in the lava colors, and which ones changes as you zoom.** A removed
  layer left imagery on the terrain. Check that every layer comes from `createLavaLayer` and that
  it still builds the provider synchronously.
- **A test in another file fails.** Nothing in this plan changes behavior outside LavaCoder. Run
  the same test on `master` before assuming this work caused it.
