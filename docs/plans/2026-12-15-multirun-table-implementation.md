# Multirun Table Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

> The row limit in Tasks 1 and 2 was later removed. See `2026-12-16-multirun-table-scrolling.md`.

**Goal:** Turn LavaCoder's Data tab into a Multirun tab whose table lists up to five eruptions,
created by a new "Create a multirun data table" block, with row selection.

**Architecture:** The table stores no rows. `LavaSimulationStore` records the eruption id the table
starts from, and a view derives the rows from the existing `EruptionHistory`, capped at
`kMaxMultirunRows`. A new observer component renders those rows and calls the existing
`setSelectedEruption`. See [the design doc](2026-12-15-multirun-table-design.md).

**Tech Stack:** TypeScript, React, MobX-State-Tree, Blockly, js-interpreter, Jest with Testing
Library, Cypress, SCSS.

---

## Before you start

- Work on the `multirun-table` branch.
- Commit subjects end with the ticket key in brackets. The messages below leave it off; add it.
- This repository is public. No ticket keys in code comments or docs.
- Comments: write one only when the code cannot say it. No comments that narrate the change, refer
  to how the code used to be, or point at other files.
- Name things for what they are, not how they look.
- Do not touch camera controls, imagery hooks, the progress bar, the acres-covered box or tab focus
  styling. The prototype changed them; this work does not.
- When testing in the browser, stay on the Terrain map type.
- Commands: `npx tsc --noEmit -p .` (type check), `npx jest <path>` (one test file), `npm test`
  (all Jest), `npm run build` (lint, build, bundle syntax check).

---

### Task 1: Row limit constant and multirun views on the store

**Files:**
- Modify: `src/simulations/lava-coder/lava-constants.ts`
- Modify: `src/stores/lava-simulation-store.ts`
- Test: `src/stores/lava-simulation-store.test.ts`

**Step 1: Write the failing tests**

In `src/stores/lava-simulation-store.test.ts`, add `kMaxMultirunRows` to the existing
`lava-constants` import:

```ts
import { kMaxMultirunRows, kSquareMetersPerAcre } from "../simulations/lava-coder/lava-constants";
```

The `foreground eruption` describe block has a local `completeEruptions` helper. Move it up to the
top of the enclosing `describe("lava simulation store eruptions", ...)`, just after `beforeEach`, so
both describe blocks can use it. Then add this block at the end of the outer describe:

```ts
  describe("multirun table", () => {
    it("does not exist until it is created", () => {
      completeEruptions(1);

      expect(sim.hasMultirunTable).toBe(false);
      expect(sim.multirunEruptions).toEqual([]);
    });

    it("lists eruptions from the moment they start", () => {
      sim.newMultirunTable();
      sim.runSimulation("lava");

      expect(sim.hasMultirunTable).toBe(true);
      expect(sim.multirunEruptions.map(eruption => eruption.id)).toEqual([1]);
      expect(sim.multirunEruptions[0].complete).toBe(false);
    });

    it("leaves out eruptions that started before the table was created", () => {
      completeEruptions(2);
      sim.newMultirunTable();
      completeEruptions(1);

      expect(sim.multirunEruptions.map(eruption => eruption.id)).toEqual([3]);
    });

    it("stops adding rows at the limit while eruptions continue", () => {
      sim.newMultirunTable();
      completeEruptions(kMaxMultirunRows + 2);

      expect(sim.eruptionHistory.orderedEruptions.length).toBe(kMaxMultirunRows + 2);
      expect(sim.multirunEruptions.length).toBe(kMaxMultirunRows);
      expect(sim.multirunEruptions[kMaxMultirunRows - 1].id).toBe(kMaxMultirunRows);
    });

    it("keeps one row when an incomplete eruption is replaced", () => {
      sim.newMultirunTable();
      sim.runSimulation("lava");
      expect(sim.multirunEruptions.length).toBe(1);

      sim.runSimulation("lava");
      expect(sim.multirunEruptions.length).toBe(1);
    });

    it("adds no row for a vog-only run", () => {
      sim.newMultirunTable();
      sim.runSimulation("vog");
      sendVogComplete(MockWorker.instances[0]);

      expect(sim.multirunEruptions).toEqual([]);
    });

    it("reports the area covered by any eruption", () => {
      completeEruptions(1);
      sim.runSimulation("lava");
      sendLavaGrid(MockWorker.instances[1], true, [[1, 1], [1, 1]]);

      const [first, second] = sim.eruptionHistory.orderedEruptions;
      expect(sim.eruptionAcres(first)).toBeCloseTo(3 * kCellSize ** 2 / kSquareMetersPerAcre);
      expect(sim.eruptionAcres(second)).toBeCloseTo(4 * kCellSize ** 2 / kSquareMetersPerAcre);
      expect(sim.acresCovered).toBeCloseTo(sim.eruptionAcres(second));
    });

    it("allows selecting a completed eruption only when none is in progress", () => {
      expect(sim.canSelect(undefined)).toBe(false);

      completeEruptions(1);
      const first = sim.eruptionHistory.getEruption(1);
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
```

**Step 2: Run the tests to verify they fail**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: FAIL. TypeScript errors that `kMaxMultirunRows`, `hasMultirunTable`, `multirunEruptions`,
`newMultirunTable`, `clearMultirunTable`, `eruptionAcres` and `canSelect` do not exist.

**Step 3: Implement**

In `src/simulations/lava-coder/lava-constants.ts`, after the flag constants:

```ts
// Eruptions after this many still run, but are not added to the multirun table
export const kMaxMultirunRows = 5;
```

In `src/stores/lava-simulation-store.ts`:

1. Add `kMaxMultirunRows` to the `lava-constants` import.
2. Add to `.volatile`, after `selectedEruptionId`:

   ```ts
   // The id of the first eruption in the multirun table. Undefined when there is no table.
   multirunTableStartId: undefined as number | undefined,
   ```

3. Move the `cellArea` getter from the second `.views` block into the first one (it only reads
   `self.raster`), and add `canSelect` and the two multirun getters there. The first block becomes:

   ```ts
   .views((self) => ({
     canSelect(eruption?: EruptionType) {
       return !!eruption?.complete && !self.currentEruption;
     },
     get cellArea() {
       return (self.raster?.header.cellsize ?? 60) ** 2; // Default cell size is 60 meters
     },
     get hasMultirunTable() {
       return self.multirunTableStartId != null;
     },
     get multirunEruptions() {
       const startId = self.multirunTableStartId;
       if (startId == null) return [];

       return self.eruptionHistory.orderedEruptions
         .filter(eruption => eruption.id >= startId)
         .slice(0, kMaxMultirunRows);
     },
     get selectedEruption() {
       return self.selectedEruptionId != null ? self.eruptionHistory.getEruption(self.selectedEruptionId) : undefined;
     }
   }))
   ```

4. In the second `.views` block (which now starts with `foregroundEruption`), add:

   ```ts
   eruptionAcres(eruption?: EruptionType) {
     return (eruption?.coveredCells ?? 0) * self.cellArea / kSquareMetersPerAcre;
   },
   ```

5. In the third `.views` block, replace the body of `acresCovered`:

   ```ts
   get acresCovered() {
     return self.eruptionAcres(self.foregroundEruption);
   },
   ```

6. In the first `.actions` block, keeping the alphabetical order already there, add
   `clearMultirunTable` after `clearFlagPositions` and `newMultirunTable` after `newDataTable`:

   ```ts
   clearMultirunTable() {
     self.multirunTableStartId = undefined;
   },
   ```

   ```ts
   newMultirunTable() {
     self.multirunTableStartId = self.eruptionHistory.nextId;
   },
   ```

7. `setSelectedEruption` has its own copy of the rule `canSelect` now states. Replace the line

   ```ts
   if (self.currentEruption || !self.eruptionHistory.getEruption(id)?.complete) return;
   ```

   with

   ```ts
   if (!self.canSelect(self.eruptionHistory.getEruption(id))) return;
   ```

   The existing `foreground eruption` tests cover this action and must still pass unchanged.

8. In `reset()`, add `self.clearMultirunTable();` after `self.clearDataTable();`.

**Step 4: Run the tests to verify they pass**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: PASS, including every test that was already there.

**Step 5: Commit**

```bash
git add src/simulations/lava-coder/lava-constants.ts src/stores/lava-simulation-store.ts src/stores/lava-simulation-store.test.ts
git commit -m "Derive multirun table rows from the eruption history"
```

---

### Task 2: The "Create a multirun data table" block

There are no Jest tests for block definitions or the interpreter bridge, so this task is checked by
the type checker here and in the browser in Task 6.

**Files:**
- Modify: `src/strings/blockly-blocks/lava/simulate-lava.ts`
- Modify: `src/blockly-blocks/lava/block-simulate-lava.ts`
- Modify: `src/blockly/interpreter.ts`
- Modify: `src/assets/blockly-authoring/toolbox/molasses-toolbox.xml`

**Step 1: Add the string**

In `src/strings/blockly-blocks/lava/simulate-lava.ts`, after `CREATE_TABLE`:

```ts
export const CREATE_MULTIRUN_TABLE = "Create a multirun data table";
```

**Step 2: Add the block and its generator**

In `src/blockly-blocks/lava/block-simulate-lava.ts`, after `Blockly.Blocks.molasses_create_table`:

```ts
Blockly.Blocks.molasses_create_multirun_table = {
  init() {
    basicInit(this, strings.CREATE_MULTIRUN_TABLE, dataHue);
  }
};
```

After `javascriptGenerator.forBlock.molasses_create_table`:

```ts
javascriptGenerator.forBlock.molasses_create_multirun_table = function(block) {
  return `
  this.createMultirunTable();
  `;
};
```

**Step 3: Add the interpreter function**

In `src/blockly/interpreter.ts`, after the `createTable` function:

```ts
    addFunc("createMultirunTable", () => {
      if (lavaSimulation.hasMultirunTable) {
        blocklyController.throwError("There cannot be more than one multirun data table in the LavaCoder.");
        return;
      }

      lavaSimulation.newMultirunTable();
      uiStore.displayTable();
    });
```

In the existing `createTable` function, delete the line `uiStore.displayTable();`. The flag table
is no longer shown, so an old program should not switch tabs for it. Leave the rest of `createTable`
and every other flag-table function as it is.

**Step 4: Update the toolbox**

In `src/assets/blockly-authoring/toolbox/molasses-toolbox.xml`:

- In the Volcano category, delete these three lines:

  ```xml
      <block type="molasses_compute_lava" />
      <block type="molasses_compute_vog" />
      <block type="molasses_add_data" />
  ```

- In the Data category, replace

  ```xml
      <block type="molasses_create_table"></block>
      <block type="molasses_add_row"></block>
  ```

  with

  ```xml
      <block type="molasses_create_multirun_table"></block>
  ```

Do not delete any block definition, generator or interpreter function, and do not edit
`src/assets/blockly-authoring/code/molasses-location.xml`. Saved programs that use the old blocks
must still load and run.

**Step 5: Type check**

Run: `npx tsc --noEmit -p .`
Expected: no errors.

**Step 6: Commit**

```bash
git add src/strings/blockly-blocks/lava/simulate-lava.ts src/blockly-blocks/lava/block-simulate-lava.ts src/blockly/interpreter.ts src/assets/blockly-authoring/toolbox/molasses-toolbox.xml
git commit -m "Add the Create a multirun data table block"
```

---

### Task 3: The multirun table component

**Files:**
- Create: `src/components/lava-coder/multirun-table.tsx`
- Create: `src/components/lava-coder/multirun-table.scss`
- Test: `src/components/lava-coder/multirun-table.test.tsx`

The test mocks the store with a plain object, as `progress-bar.test.tsx` does. Jest's
`moduleNameMapper` does not cover `.scss`, which is why the stylesheet is mocked in the test.

**Step 1: Write the failing tests**

Create `src/components/lava-coder/multirun-table.test.tsx`:

```tsx
import { fireEvent, render, screen, within } from "@testing-library/react";
import { MultirunTable } from "./multirun-table";

interface MockEruption {
  complete: boolean;
  coveredCells: number;
  id: number;
  residual: number;
  totalVolume: number;
}

const canSelectCompleted = (eruption: MockEruption) => eruption.complete;

const mockLavaSimulation = {
  canSelect: jest.fn(canSelectCompleted),
  eruptionAcres: (eruption: MockEruption) => eruption.coveredCells / 2,
  foregroundEruption: undefined as MockEruption | undefined,
  hasMultirunTable: false,
  multirunEruptions: [] as MockEruption[],
  setSelectedEruption: jest.fn()
};

jest.mock("./multirun-table.scss", () => ({}));

jest.mock("../../stores/lava-simulation-store", () => ({
  get lavaSimulation() { return mockLavaSimulation; }
}));

function makeEruption(id: number, overrides: Partial<MockEruption> = {}): MockEruption {
  return { complete: true, coveredCells: 2469, id, residual: 5, totalVolume: 200000000, ...overrides };
}

function bodyRows() {
  return screen.getAllByRole("row").slice(1);
}

describe("MultirunTable", () => {
  beforeEach(() => {
    mockLavaSimulation.canSelect.mockImplementation(canSelectCompleted);
    mockLavaSimulation.foregroundEruption = undefined;
    mockLavaSimulation.hasMultirunTable = false;
    mockLavaSimulation.multirunEruptions = [];
    mockLavaSimulation.setSelectedEruption.mockClear();
  });

  it("explains how to create a table when there is none", () => {
    render(<MultirunTable />);

    expect(screen.getByText(/Create a multirun data table/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).not.toBeInTheDocument();
  });

  it("shows the table and no explanation once a table exists", () => {
    mockLavaSimulation.hasMultirunTable = true;
    render(<MultirunTable />);

    expect(screen.queryByText(/Create a multirun data table/)).not.toBeInTheDocument();
    const headers = screen.getAllByRole("columnheader").map(header => header.textContent);
    expect(headers).toEqual([
      "Run", "Lava Thickness (m)", "Eruption Volume (m3)", "Total Area Covered (acres)"
    ]);
    expect(bodyRows()).toHaveLength(0);
  });

  it("shows one formatted row per eruption, numbered by eruption id", () => {
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.multirunEruptions = [makeEruption(3), makeEruption(4, { residual: 10, coveredCells: 3 })];
    render(<MultirunTable />);

    const rows = bodyRows();
    expect(rows).toHaveLength(2);
    const firstCells = within(rows[0]).getAllByRole("cell").map(cell => cell.textContent);
    expect(firstCells).toEqual(["3", "5", (200000000).toLocaleString(), (1235).toLocaleString()]);
    const secondCells = within(rows[1]).getAllByRole("cell").map(cell => cell.textContent);
    expect(secondCells).toEqual(["4", "10", (200000000).toLocaleString(), "2"]);
  });

  it("highlights the foreground eruption's row", () => {
    const eruptions = [makeEruption(1), makeEruption(2)];
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.multirunEruptions = eruptions;
    mockLavaSimulation.foregroundEruption = eruptions[1];
    render(<MultirunTable />);

    const [first, second] = bodyRows();
    expect(first).not.toHaveClass("selected");
    expect(second).toHaveClass("selected");
    expect(within(first).getByRole("button")).toHaveAttribute("aria-pressed", "false");
    expect(within(second).getByRole("button")).toHaveAttribute("aria-pressed", "true");
  });

  it("selects a completed eruption when its row or its button is clicked", () => {
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.multirunEruptions = [makeEruption(1), makeEruption(2)];
    render(<MultirunTable />);

    const [first, second] = bodyRows();
    expect(first).toHaveClass("selectable");
    fireEvent.click(first);
    expect(mockLavaSimulation.setSelectedEruption).toHaveBeenLastCalledWith(1);

    fireEvent.click(within(second).getByRole("button", { name: "Show run 2 on the map" }));
    expect(mockLavaSimulation.setSelectedEruption).toHaveBeenLastCalledWith(2);
    expect(mockLavaSimulation.setSelectedEruption).toHaveBeenCalledTimes(2);
  });

  it("allows no selection of eruptions the store says cannot be selected", () => {
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.multirunEruptions = [makeEruption(1), makeEruption(2, { complete: false })];
    mockLavaSimulation.canSelect.mockReturnValue(false);
    render(<MultirunTable />);

    bodyRows().forEach(row => {
      expect(row).not.toHaveClass("selectable");
      expect(within(row).getByRole("button")).toBeDisabled();
      fireEvent.click(row);
    });
    expect(mockLavaSimulation.setSelectedEruption).not.toHaveBeenCalled();
  });
});
```

**Step 2: Run the tests to verify they fail**

Run: `npx jest src/components/lava-coder/multirun-table.test.tsx`
Expected: FAIL with "Cannot find module './multirun-table'".

**Step 3: Write the component**

Create `src/components/lava-coder/multirun-table.tsx`:

```tsx
import { clsx } from "clsx";
import { observer } from "mobx-react";
import { EruptionType } from "../../models/eruption";
import { lavaSimulation } from "../../stores/lava-simulation-store";

import "./multirun-table.scss";

interface IMultirunTableRowProps {
  eruption: EruptionType;
}
const MultirunTableRow = observer(function MultirunTableRow_({ eruption }: IMultirunTableRowProps) {
  const selectable = lavaSimulation.canSelect(eruption);
  const foreground = eruption === lavaSimulation.foregroundEruption;
  const select = () => {
    if (selectable) lavaSimulation.setSelectedEruption(eruption.id);
  };

  return (
    <tr className={clsx("multirun-row", { selectable, selected: foreground })} onClick={select}>
      <td className="run">
        <button
          // aria-pressed rather than a grid role, because this table has no grid keyboard navigation
          aria-pressed={foreground}
          aria-label={`Show run ${eruption.id} on the map`}
          className="run-button"
          disabled={!selectable}
          type="button"
        >
          {eruption.id}
        </button>
      </td>
      <td className="thickness">{eruption.residual.toLocaleString()}</td>
      <td className="volume">{eruption.totalVolume.toLocaleString()}</td>
      <td className="area">{Math.round(lavaSimulation.eruptionAcres(eruption)).toLocaleString()}</td>
    </tr>
  );
});

const MultirunTableContent = observer(function MultirunTableContent_() {
  if (!lavaSimulation.hasMultirunTable) {
    return (
      <div className="multirun-empty">
        Add a “Create a multirun data table” block to the top of your program, then run your program
        to collect data.
      </div>
    );
  }

  return (
    <table className="multirun-table">
      <thead>
        <tr>
          <th className="run" scope="col">Run</th>
          <th className="thickness" scope="col">Lava Thickness (m)</th>
          <th className="volume" scope="col">Eruption Volume (m<sup>3</sup>)</th>
          <th className="area" scope="col">Total Area Covered (acres)</th>
        </tr>
      </thead>
      <tbody>
        {lavaSimulation.multirunEruptions.map(eruption => (
          <MultirunTableRow key={eruption.id} eruption={eruption} />
        ))}
      </tbody>
    </table>
  );
});

export const MultirunTable = observer(function MultirunTable_() {
  return (
    <div className="multirun-table-container">
      <MultirunTableContent />
    </div>
  );
});
```

Notes:

- The button has no `onClick`. Its click bubbles to the row's handler, so the row and the button
  share one path and nothing fires twice.
- A disabled button does not dispatch click events, so clicks on the Run cell of an unselectable row
  do nothing; clicks elsewhere on that row reach `select`, which checks `selectable`.

**Step 4: Write the stylesheet**

Create `src/components/lava-coder/multirun-table.scss`. Colors and row heights match the flag
table in `data-table.scss`, which Task 4 deletes.

```scss
@use "./lava-vars.scss" as vars;

$multirun-table-border: 1px solid #3baa1d;
$multirun-table-margin: 5px;

.multirun-table-container {
  height: 100%;
  width: 100%;
}

.multirun-empty {
  color: vars.$control-label;
  margin: $multirun-table-margin;
  padding: 12px;
  text-align: center;
}

.multirun-table {
  background-color: white;
  border-collapse: collapse;
  border-left: $multirun-table-border;
  border-top: $multirun-table-border;
  box-sizing: border-box;
  margin: $multirun-table-margin;
  table-layout: fixed;
  width: calc(100% - 2 * #{$multirun-table-margin});

  th, td {
    border-bottom: $multirun-table-border;
    border-right: $multirun-table-border;
    text-align: center;
  }

  th {
    background-color: #f0f0f0;
    height: 47px;

    &.run {
      width: 16%;
    }
    &.thickness, &.volume, &.area {
      width: 28%;
    }
  }

  td {
    height: 36px;
  }

  .multirun-row {
    &.selectable {
      cursor: pointer;

      &:hover {
        background-color: vars.$green-1-select;
      }
    }

    &.selected {
      background-color: vars.$green-2-hover;
    }
  }

  .run-button {
    background: none;
    border: none;
    color: inherit;
    cursor: inherit;
    font: inherit;
    height: 100%;
    width: 100%;
  }
}
```

**Step 5: Run the tests to verify they pass**

Run: `npx jest src/components/lava-coder/multirun-table.test.tsx`
Expected: PASS, 6 tests.

**Step 6: Commit**

```bash
git add src/components/lava-coder/multirun-table.tsx src/components/lava-coder/multirun-table.scss src/components/lava-coder/multirun-table.test.tsx
git commit -m "Add the multirun table component"
```

---

### Task 4: Show the table in a tab named Multirun

**Files:**
- Modify: `src/components/tabs.tsx`
- Modify: `src/components/app.tsx`
- Delete: `src/components/lava-coder/data-table.tsx`, `src/components/lava-coder/data-table.scss`

**Step 1: Name the tab per unit**

In `src/components/tabs.tsx`, in `kRightTabInfo.data`, add after `name: "Data",`:

```ts
    unitDisplayName: {
      LavaCoder: "Multirun",
      Tephra: "Data",
      Seismic: "Data"
    },
```

**Step 2: Use the unit's name and render the new table**

In `src/components/app.tsx`:

1. Replace `import { DataTable } from "./lava-coder/data-table";` with
   `import { MultirunTable } from "./lava-coder/multirun-table";`, keeping the imports in
   alphabetical order (it goes after `lava-coder-view`).
2. There are three calls of `this.getRightTabName(RightSectionTypes.DATA)`: the `data-test` of the
   data `TabPanel`, and the `data-test` and the label of the data `BottomTab`. Change all three to
   `this.getRightTabName(RightSectionTypes.DATA, unitName)`.
3. In the data `TabPanel`, replace
   `<DataTable dataTable={this.stores.lavaSimulation.dataTable} />` with `<MultirunTable />`.
   Leave the surrounding `data-container`, `data-map-container` and `data-table-container` divs.

**Step 3: Delete the flag table component**

```bash
git rm src/components/lava-coder/data-table.tsx src/components/lava-coder/data-table.scss
```

Keep `src/models/data-table.ts`; the old blocks still use it.

**Step 4: Check**

Run: `npx tsc --noEmit -p .`
Expected: no errors.

Run: `grep -rn "lava-coder/data-table" src`
Expected: no output.

Run: `npm test`
Expected: PASS.

**Step 5: Commit**

```bash
git add src/components/tabs.tsx src/components/app.tsx
git commit -m "Show the multirun table in LavaCoder's Multirun tab"
```

---

### Task 5: Model Options label and Cypress helpers

**Files:**
- Modify: `src/strings/components/authoring-menu.ts`
- Modify: `src/components/authoring-menu.tsx`
- Modify: `cypress/support/elements/RightPanel.js`
- Modify: `cypress/support/elements/ModelOptionPanel.js`
- Modify: `cypress/support/elements/DataTab.js`
- Modify: `cypress/e2e/branch/molasses.cy.js`

**Step 1: Add the label**

In `src/strings/components/authoring-menu.ts`, after `SHOW_MAP`:

```ts
export const SHOW_MULTIRUN = "Show multirun?";
```

In `src/components/authoring-menu.tsx`, only in the LavaCoder section (the block guarded by
`props.options.unit.name === strings.LAVA_CODER`), change the `showData` line to:

```tsx
            <DatBoolean path="uiStore.showData" label={strings.SHOW_MULTIRUN} key="showData" />
```

The `path` and `key` stay `showData`, so saved author settings keep working. The Tephra and Seismic
sections keep `strings.SHOW_DATA`.

**Step 2: Add Cypress helpers**

Tephra and Seismic keep `Data-tab` and `Data-panel`, so the existing helpers stay.

In `cypress/support/elements/RightPanel.js`, add after `getDataTab`:

```js
    getMultirunTab(){
        return cy.get('[data-test=Multirun-tab]');
    }
```

In `cypress/support/elements/ModelOptionPanel.js`, add after `getShowDataOption`:

```js
    getShowMultirunOption(){
        return cy.get('.label-text').contains('Show multirun?').siblings('.checkbox-container').find('input');
    }
```

In `cypress/support/elements/DataTab.js`, replace `getDataTable`, `getDataTableRows` and
`getDataTableContents` (used only by the molasses spec, for the flag table) with:

```js
    getMultirunPanel() {
        return cy.get('[data-test=Multirun-panel]');
    }
    getMultirunTable() {
        return cy.get('.multirun-table');
    }
    getMultirunEmptyMessage() {
        return cy.get('.multirun-empty');
    }
```

**Step 3: Update the molasses spec**

`cypress/e2e/branch/molasses.cy.js` is `it.skip` because Cesium does not run in CI. Keep it skipped,
but keep it true to the app:

- Delete the two assertions for "Compute lava flow impact" and "Add data from flag".
- Replace the two assertions for "Create a data table" and "Create row in data table" with:

  ```js
      blocksTab.getFlyout().find(blocksTab.getBlockTextEl()).contains("Create a multirun data table").should("exist");
  ```

- Set the Volcano category's block count (`getBlockEl()` `have.length`) to 9 and leave the Data
  category's at 7.
- Delete both `getBlockTextEl()` `have.length` assertions. They cannot be verified while the spec is
  skipped and were already out of date.
- Replace `rightPanel.getDataTab().click();` with `rightPanel.getMultirunTab().click();`.
- Replace the five `dataTab.getDataTable...` assertions at the end with the following. The Molasses
  Location program has no multirun block, so the tab shows the explanation:

  ```js
      dataTab.getMultirunPanel().should("be.visible");
      dataTab.getMultirunTable().should("not.exist");
      dataTab.getMultirunEmptyMessage().should("be.visible");
  ```

**Step 4: Check**

Run: `npx tsc --noEmit -p .`
Expected: no errors.

Run: `grep -rn "getDataTable" cypress`
Expected: no output.

**Step 5: Commit**

```bash
git add src/strings/components/authoring-menu.ts src/components/authoring-menu.tsx cypress
git commit -m "Rename LavaCoder's Show data option to Show multirun"
```

---

### Task 6: Verify end to end

REQUIRED SUB-SKILL: superpowers:verification-before-completion.

**Step 1: Automated checks**

Run: `npm test`
Expected: PASS.

Run: `npm run build`
Expected: lint, build and the bundle syntax check all succeed.

**Step 2: Start your own dev server**

A server already on the default port may be serving older code. Start one on another port, for
example `npm start -- --port 8090`, and use that URL below.

**Step 3: Check in the browser**

Load the app without the `unit` parameter. Stay on the Terrain map type throughout.

1. Open Model Options and choose LavaCoder. The Right Tabs folder reads "Show multirun?". The tab
   reads "Multirun". Unchecking the option removes the tab; checking it brings it back.
2. Switch to Tephra, then Seismic. Both read "Show data?" and "Data".
3. Back in LavaCoder, open the Multirun tab with an empty program. It shows the explanation.
4. In the toolbox, the Data category has "Create a multirun data table" and no "Create a data
   table" or "Create row in data table". The Volcano category has no "Compute lava flow impact",
   "Compute vog impact" or "Add data from flag".
5. Build and run: "Create a multirun data table", then a repeat-7 loop holding "Set lava thickness"
   and "Compute and visualize lava flow". Expect:
   - the app switches to the Multirun tab when the first block runs;
   - a row appears as each eruption starts, and its area climbs while lava flows;
   - the erupting row is highlighted, and no row can be selected during the run;
   - after eruption 5, eruptions 6 and 7 run on the map, no row is added, and no row is highlighted;
   - there are exactly 5 rows at the end.
6. After the run, click row 2. It is highlighted and eruption 2 turns red on the map. Tab to another
   row's Run button and press Enter; that row is selected instead.
7. Add a second "Create a multirun data table" block and run. The program stops with "There cannot
   be more than one multirun data table in the LavaCoder."
8. Press Reset. The table is replaced by the explanation.
9. In Model Options, choose the Molasses Location starter program and run it. It finishes without
   error, the app does not switch tabs, and the Multirun tab shows the explanation.

**Step 4: Cypress**

Run the smoke specs against your server:

```bash
CYPRESS_baseUrl=http://localhost:8090/ npm run test:cypress:smoke
```

Expected: PASS. These cover the Tephra Data tab, which must be unchanged.

**Step 5: Review against the prototype's feedback**

Read the full diff (`git diff master`) and confirm:

- no comment narrates a change or points at another file;
- conditional classes use `clsx`; there is a `selectable` class and no `not-selectable`;
- nothing outside the files listed in Tasks 1 to 5 changed.
