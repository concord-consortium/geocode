# Eruptions Are Saved Only Once a Multirun Table Exists: Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Until the "Create a multirun data table" block runs, LavaCoder shows only the current
eruption and keeps no history. From that block onward, each new eruption is saved and numbered,
starting at Run 1.

**Architecture:** `EruptionHistory` becomes the list of saved runs only. An eruption that starts
while there is no table is held in a separate `unsavedEruption` slot in `LavaSimulationStore`, with
a fixed id of 0, and is thrown away when the next eruption starts. Because the history now holds
exactly the table's eruptions, `multirunTableStartId` is replaced by a boolean. The map overlay
reads one new store view, `completedEruptions`, that covers both kinds.

**Tech Stack:** MobX-State-Tree, React, Jest + Testing Library.

**Names changed during implementation:** `EruptionHistory` became `MultirunEruptions` (the store
property is `multirunEruptions`), `unsavedEruption` became `singleEruption`, `kUnsavedEruptionId`
became `kSingleEruptionId`, and the `multirunEruptions` view became `orderedMultirunEruptions`. The
code blocks below use the earlier names.

**Working rules:** leave each task's changes uncommitted until they have been reviewed. The commit
steps run only after a go-ahead.

## Behaviour

| Situation | Map | Boxes ("Eruption Progress", "Total Area Covered") | Table |
|---|---|---|---|
| No table; an eruption runs | That eruption only, in red | No "Run N – " prefix | Empty message |
| No table; another eruption starts | The earlier eruption disappears; the new one is drawn | No prefix | Empty message |
| Table is created after an eruption | The earlier eruption stays, in red | No prefix | Header row, no rows |
| First eruption after the table starts | The earlier eruption disappears | "Run 1 – " | Row 1 |
| Later eruptions | Earlier saved runs in gray, the newest in red | "Run N – " | One row per run |

## Decisions

| Decision | Choice | Alternative not taken |
|---|---|---|
| Where an unsaved eruption lives | Its own `unsavedEruption` slot, outside `EruptionHistory` | Inside the history with a `saved` flag (less code in the overlay, but every reader of the history would have to filter it out, and "history" would contain something that is not saved) |
| Its id | The constant `kUnsavedEruptionId = 0`. Saved ids start at 1, so it never collides, and the footprint map and the overlay's layer map can go on keying by id | A separate footprint variable and overlay branch for the unsaved eruption |
| How long the pre-table eruption stays on the map once the table exists | Until the next eruption starts, as it would without a table | Removing it the moment the table is created (the map would go blank while the program is still running) |
| Run numbers | Eruption ids, as now. They now always start at 1 in the table, because nothing before the table is in the history | Renumbering rows by position |
| `multirunTableStartId` | Replaced by a volatile boolean `hasMultirunTable` | Keeping the start id (it would always be 1) |
| `multirunEruptions` view | Kept, now returning every eruption in the history | Having the table component read `eruptionHistory.orderedEruptions` (ties the component to the history's shape) |

One case is not reachable from a program, because the run blocks wait for the eruption to finish
before the next block runs: creating the table while an eruption is in progress. If it happens,
that eruption stays unsaved.

The two box components do not change. They already print `runLabelPrefix`, which becomes empty for
an unsaved eruption.

---

### Task 1: Store

**Files:**
- Modify: `src/models/eruption.ts`
- Modify: `src/stores/lava-simulation-store.ts`
- Test: `src/stores/lava-simulation-store.test.ts`

**Step 1: Make the existing tests say when they need a table**

Most existing tests check the history, so they now need a table first. In
`src/stores/lava-simulation-store.test.ts`:

Add `sim.newMultirunTable();` as the first line of each of these tests:

- "records an eruption when a lava run starts"
- "completes the eruption and keeps its footprint when the lava run finishes"
- "numbers successive eruptions in order"
- "records one eruption for a lava and vog run"
- "drops an incomplete eruption when another starts"
- "counts covered cells on the eruption that is in progress"
- "counts pulses on the eruption that is in progress and reports the foreground eruption's"
- "reports the foreground eruption's run number, starting again from 1 after a reset" (and add it
  again after `sim.reset();`, because reset removes the table)
- "clears eruptions and footprints on reset"
- "reports the area covered by any eruption"
- "allows selecting a completed eruption only when none is in progress" (before `completeEruptions(1)`)

Give `describe("foreground eruption")` a `beforeEach`:

```ts
    beforeEach(() => {
      sim.newMultirunTable();
    });
```

Delete the test "leaves out eruptions that started before the table was created". Its replacement
is in Step 2.

Add an import of the new id constant above the other imports:

```ts
import { kUnsavedEruptionId } from "../models/eruption";
```

**Step 2: Add the failing tests**

Add this block directly before `describe("foreground eruption")`:

```ts
  describe("without a multirun table", () => {
    it("holds the eruption outside the history", () => {
      sim.setResidual(7);
      sim.runSimulation("lava");

      expect(sim.eruptionHistory.orderedEruptions.length).toBe(0);
      expect(sim.unsavedEruption?.id).toBe(kUnsavedEruptionId);
      expect(sim.unsavedEruption?.residual).toBe(7);
      expect(sim.currentEruption).toBe(sim.unsavedEruption);
      expect(sim.foregroundEruption).toBe(sim.unsavedEruption);
      expect(sim.completedEruptions).toEqual([]);
    });

    it("completes the eruption and keeps its footprint without saving it", () => {
      const onFinish = jest.fn();
      sim.runSimulation("lava", onFinish);
      sendLavaGrid(MockWorker.instances[0], true);

      expect(sim.currentEruption).toBeUndefined();
      expect(sim.unsavedEruption?.complete).toBe(true);
      expect(sim.completedEruptions).toEqual([sim.unsavedEruption]);
      expect(sim.eruptionHistory.orderedEruptions.length).toBe(0);
      expect(eruptionFootprints.get(kUnsavedEruptionId)).toEqual({ grid: kGrid, bounds: kBounds, imageUrls: {} });
      expect(onFinish).toHaveBeenCalledTimes(1);
    });

    it("replaces the eruption and its footprint when another starts", () => {
      completeEruptions(1);
      const first = sim.unsavedEruption;

      sim.runSimulation("lava");

      expect(sim.unsavedEruption).not.toBe(first);
      expect(sim.unsavedEruption?.complete).toBe(false);
      expect(sim.completedEruptions).toEqual([]);
      expect(eruptionFootprints.size).toBe(0);
      expect(sim.eruptionHistory.orderedEruptions.length).toBe(0);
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
      sim.setSelectedEruption(kUnsavedEruptionId);

      expect(sim.selectedEruptionId).toBeUndefined();
    });

    it("is cleared on reset", () => {
      completeEruptions(1);
      sim.reset();

      expect(sim.unsavedEruption).toBeUndefined();
      expect(sim.foregroundEruption).toBeUndefined();
      expect(eruptionFootprints.size).toBe(0);
    });
  });
```

In `describe("multirun table")`, where the deleted test was, add:

```ts
    it("does not save or number the eruption that ran before the table was created", () => {
      completeEruptions(1);
      const earlier = sim.unsavedEruption;
      sim.newMultirunTable();

      expect(sim.multirunEruptions).toEqual([]);
      expect(sim.eruptionHistory.orderedEruptions.length).toBe(0);
      expect(sim.foregroundEruption).toBe(earlier);
      expect(sim.completedEruptions).toEqual([earlier]);
      expect(sim.runLabelPrefix).toBe("");
    });

    it("numbers runs from 1 and drops the earlier eruption when the next one starts", () => {
      completeEruptions(1);
      sim.newMultirunTable();
      sim.runSimulation("lava");

      expect(sim.unsavedEruption).toBeUndefined();
      expect(eruptionFootprints.has(kUnsavedEruptionId)).toBe(false);
      expect(sim.multirunEruptions.map(eruption => eruption.id)).toEqual([1]);
      expect(sim.runLabelPrefix).toBe("Run 1 – ");

      sendLavaGrid(MockWorker.instances[1], true);
      completeEruptions(1);
      expect(sim.multirunEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
      expect(sim.completedEruptions.map(eruption => eruption.id)).toEqual([1, 2]);
    });
```

**Step 3: Run the tests and see them fail**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: FAIL to compile, with TypeScript errors that `kUnsavedEruptionId` is not exported and
that `unsavedEruption` and `completedEruptions` do not exist on the store.

**Step 4: Add the id constant**

In `src/models/eruption.ts`, above `export const Eruption`:

```ts
// The id of an eruption that is not in the history. Ids in the history count up from 1.
export const kUnsavedEruptionId = 0;
```

**Step 5: Change the store**

All in `src/stores/lava-simulation-store.ts`.

Import:

```ts
import { Eruption, EruptionHistory, EruptionType, kUnsavedEruptionId } from "../models/eruption";
```

Volatile state. Replace the `eruptionHistory` line and the two `multirunTableStartId` lines with:

```ts
    // The eruptions begun since the multirun table was created
    eruptionHistory: EruptionHistory.create(),
    // The latest eruption begun while there was no multirun table. It is dropped when the next eruption begins.
    unsavedEruption: undefined as EruptionType | undefined,
    hasMultirunTable: false,
```

First views block. Delete the `hasMultirunTable` view (it is volatile state now) and replace
`multirunEruptions` with the two views below:

```ts
    // The eruptions whose finished lava is drawn on the map, oldest first
    get completedEruptions() {
      const unsaved = self.unsavedEruption?.complete ? [self.unsavedEruption] : [];
      return [...unsaved, ...self.eruptionHistory.completedEruptions];
    },
    get multirunEruptions() {
      return self.eruptionHistory.orderedEruptions;
    },
```

Second views block:

```ts
    get foregroundEruption() {
      return self.selectedEruption ?? self.eruptionHistory.latestEruption ?? self.unsavedEruption;
    },
```

Third views block. Only an eruption in the history has a run number:

```ts
    // Only saved eruptions are numbered. Their ids count up from 1.
    get runNumber() {
      const eruption = self.foregroundEruption;
      return eruption && eruption !== self.unsavedEruption ? eruption.id : undefined;
    }
```

Actions. `beginEruption` becomes:

```ts
    beginEruption() {
      const incompleteEruption = self.currentEruption;
      self.currentEruption = undefined;
      if (incompleteEruption && incompleteEruption !== self.unsavedEruption) {
        self.eruptionHistory.removeEruption(incompleteEruption.id);
      }
      self.unsavedEruption = undefined;
      eruptionFootprints.delete(kUnsavedEruptionId);
      self.selectedEruptionId = undefined;

      const settings = {
        residual: self.residual,
        totalVolume: self.totalVolume,
        ventLatitude: self.ventLatitude,
        ventLongitude: self.ventLongitude
      };
      if (self.hasMultirunTable) {
        self.currentEruption = self.eruptionHistory.addEruption(settings);
      } else {
        self.unsavedEruption = Eruption.create({ id: kUnsavedEruptionId, ...settings });
        self.currentEruption = self.unsavedEruption;
      }
    },
```

`clearEruptions` also clears the slot:

```ts
    clearEruptions() {
      self.currentEruption = undefined;
      self.selectedEruptionId = undefined;
      self.unsavedEruption = undefined;
      self.eruptionHistory.clear();
      eruptionFootprints.clear();
    },
```

The table actions:

```ts
    clearMultirunTable() {
      self.hasMultirunTable = false;
    },
```

```ts
    newMultirunTable() {
      self.hasMultirunTable = true;
    },
```

`completeEruption`, `updateEruption`, `countCoveredCells`, `canSelect`, `setSelectedEruption` and
`reset` do not change: they work on `currentEruption`, which is now either kind.

**Step 6: Run the checks**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: PASS, 34 tests (27 before, one deleted, eight added).

Run: `grep -rn "multirunTableStartId" src`
Expected: no output.

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `npx eslint src/models/eruption.ts src/stores/lava-simulation-store.ts src/stores/lava-simulation-store.test.ts`
Expected: no output.

**Step 7: Commit (after review)**

```bash
git add src/models/eruption.ts src/stores/lava-simulation-store.ts src/stores/lava-simulation-store.test.ts
git commit -m "Save eruptions only once a multirun table exists"
```

---

### Task 2: Map overlay

After Task 1 the map already hides earlier eruptions when there is no table, because they are not in
the history. What is missing is the finished unsaved eruption: without this task its lava would
vanish when it completes, since the overlay only draws finished eruptions from the history.

**Files:**
- Modify: `src/hooks/lava-coder/use-lava-overlay.ts`
- Test: `src/hooks/lava-coder/use-lava-overlay.test.tsx`

**Step 1: Point the test's stand-in store at the new view**

In `use-lava-overlay.test.tsx`, the mock store becomes:

```ts
const mockLavaSimulation = observable({
  completedEruptions: [] as MockEruption[],
  currentEruption: undefined as MockEruption | undefined,
  foregroundEruption: undefined as MockEruption | undefined,
  lavaWorker: null,
  raster: null
}, {
  completedEruptions: observable.ref,
  currentEruption: observable.ref,
  foregroundEruption: observable.ref
});
```

Replace the helper `completeEruptions` with one that takes the ids to show:

```ts
function showCompletedEruptions(ids: number[]) {
  const eruptions = ids.map(id => ({ id, residual: 5 }));
  eruptions.forEach(({ id }) => {
    mockEruptionFootprints.set(id, {
      bounds: { east: 1, north: 1, south: 0, west: 0 },
      grid: [[1]],
      imageUrls: { background: `${id} background`, foreground: `${id} foreground` }
    });
  });
  runInAction(() => {
    mockLavaSimulation.completedEruptions = eruptions;
    mockLavaSimulation.foregroundEruption = eruptions[eruptions.length - 1];
  });
  return eruptions;
}
```

In the two existing tests, `completeEruptions(4)` becomes `showCompletedEruptions([1, 2, 3, 4])`. In
`beforeEach`, `mockLavaSimulation.eruptionHistory = { completedEruptions: [] };` becomes
`mockLavaSimulation.completedEruptions = [];`.

Add the import and two tests:

```ts
import { kUnsavedEruptionId } from "../../models/eruption";
```

```ts
  it("draws a finished unsaved eruption and removes it when the next eruption starts", () => {
    const { layerOrder, viewer } = makeViewer();
    render(<LavaOverlay viewer={viewer} />);

    showCompletedEruptions([kUnsavedEruptionId]);
    expect(layerOrder()).toEqual([`${kUnsavedEruptionId} foreground`]);

    showCompletedEruptions([]);
    expect(layerOrder()).toEqual([]);
  });

  it("replaces the unsaved eruption with the first saved one", () => {
    const { finishLoading, layerOrder, viewer } = makeViewer();
    render(<LavaOverlay viewer={viewer} />);
    showCompletedEruptions([kUnsavedEruptionId]);

    showCompletedEruptions([1]);
    finishLoading();
    expect(layerOrder()).toEqual(["1 foreground"]);
  });
```

**Step 2: Run the tests and see them fail**

Run: `npx jest src/hooks/lava-coder/use-lava-overlay.test.tsx`
Expected: FAIL, all four tests, with a TypeError reading `completedEruptions` of undefined (the hook
still reads `eruptionHistory.completedEruptions`).

**Step 3: Read the new view in the hook**

In `use-lava-overlay.ts`, in the second effect's `autorun`, the destructuring becomes:

```ts
      const { completedEruptions, currentEruption, foregroundEruption } = lavaSimulation;
```

and the three uses of `eruptionHistory.completedEruptions` in that function (the `styles` loop, the
loop that adds layers, and the `find` for the next newer background eruption) become
`completedEruptions`. Nothing else in the hook changes: the unsaved eruption is tracked under id 0
like any other, and its layer is removed by the existing "layers of eruptions that are gone" branch.

**Step 4: Run the checks**

Run: `npx jest src/hooks/lava-coder/use-lava-overlay.test.tsx`
Expected: PASS, 4 tests.

Run: `npx tsc --noEmit -p .`
Expected: no output.

Run: `npx eslint src/hooks/lava-coder/use-lava-overlay.ts src/hooks/lava-coder/use-lava-overlay.test.tsx`
Expected: no output.

**Step 5: Commit (after review)**

```bash
git add src/hooks/lava-coder/use-lava-overlay.ts src/hooks/lava-coder/use-lava-overlay.test.tsx
git commit -m "Draw an unsaved eruption on the map until the next one starts"
```

---

### Task 3: Design document

**Files:**
- Modify: `docs/plans/2026-12-15-multirun-table-design.md`

**Step 1: Edit**

- Decisions table:
  - "Where row data lives": the choice becomes "Rows are the eruptions in `EruptionHistory`, which
    holds only eruptions begun since the table was created".
  - "Run number": the choice becomes "The eruption id. Ids start at 1 with the first eruption after
    the table is created, because nothing earlier is saved". Drop "If the table is created after an
    eruption, its first row is not run 1".
  - Add a row "Eruptions without a table" with the first two rows of the Decisions table in this
    plan.
- "What exists today": no change; it describes the code before this work.
- Data section: replace the `multirunTableStartId`, `newMultirunTable` and `multirunEruptions`
  bullets with the volatile `hasMultirunTable` and `unsavedEruption`, the `completedEruptions` view,
  and the new `beginEruption` rule. Add the Behaviour table from this plan. In "Consequences",
  replace "Eruptions that ran before the block created the table have no row" with "An eruption
  that ran before the table was created is never saved: it has no row and no run number, and it
  leaves the map when the next eruption starts".
- Tests section: add the store and overlay tests from Tasks 1 and 2.
- Manual verification: add the checks from Task 4, Step 3 below.

**Step 2: Check**

Run: `grep -n "multirunTableStartId\|is not run 1" docs/plans/2026-12-15-multirun-table-design.md`
Expected: no output.

**Step 3: Commit (after review)**

```bash
git add docs/plans/2026-12-15-multirun-table-design.md
git commit -m "Update the multirun table design for unsaved eruptions"
```

---

### Task 4: Verify

**Step 1: Automated checks**

Run: `npm test`
Expected: PASS, 29 suites, 314 tests (305 before; seven more in the store, two more in the overlay).

Run: `npm run build`
Expected: lint, build and `check:bundle-syntax` all succeed.

**Step 2: Start a dev server of your own**

Run: `npx webpack serve --port 8081` (any free port; do not reuse a server that is already running).
Load `http://localhost:8081/` without the `unit` parameter, choose LavaCoder in Model options, and
stay on the Terrain map type.

**Step 3: Check in the browser**

1. Program with no table block and a repeat-3 loop that sets a smaller lava thickness each time and
   runs the lava simulation. Each eruption replaces the one before; no gray lava is ever left
   behind. Both boxes read "Eruption Progress" and "Total Area Covered:" with no run number. The
   last eruption stays on the map, in red, after the program ends. The Multirun tab shows the empty
   message.
2. Program: run the lava simulation, then "Create a multirun data table", then a repeat-3 loop as
   above.
   - When the table block runs, the first eruption is still on the map and the boxes have no run
     number. The table shows its header and no rows.
   - When the loop's first eruption starts, the earlier eruption disappears, the boxes read
     "Run 1 – ...", and row 1 appears.
   - At the end there are rows 1 to 3, runs 1 and 2 are gray, and run 3 is red.
3. Click row 1: it turns red on the map and the boxes read "Run 1 – ...".
4. Reset, then run program 1 again: no run numbers, and nothing left over from program 2.
5. Program with the table block first: runs are numbered from 1, as before this change.

**Step 4: Report**

Report what was run and seen, including anything in Step 3 that could not be checked.
