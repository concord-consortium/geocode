# Multirun Table for LavaCoder — Design

Status: approved design, 2026-12-15. The implementation plan is
[2026-12-15-multirun-table-implementation.md](2026-12-15-multirun-table-implementation.md).

## Goal

LavaCoder can already run several eruptions in one program run, but nothing in the UI lists them or
lets a student pick one. LavaCoder's Data tab still shows the older flag table. This work turns that
tab into a Multirun tab holding a table with one row per eruption, created by a new
"Create a multirun data table" block.

In scope:

- Rename LavaCoder's Data tab to Multirun, in the tab bar and in Model Options.
- Add the "Create a multirun data table" block.
- Show a table with the columns Run, Lava Thickness, Eruption Volume and Total Area Covered.
- Save and number eruptions only once the table exists. Before that, the map shows just the
  current eruption.
- Let the student select a completed eruption by clicking its row.

Out of scope: removing the flag table's blocks and model, any change to camera controls during an
eruption, the imagery layers, tab focus styling, the progress bar and the acres-covered box. The
prototype (PR #464) touched all of these; they belong in separate changes.

## What exists today

- `src/models/eruption.ts`: `Eruption` holds `id`, `residual` (lava thickness), `totalVolume`,
  `coveredCells`, `pulseCount` and `complete`. `EruptionHistory` keeps them in a map, in id order,
  and exposes `orderedEruptions`, `latestEruption` and `nextId`.
- `src/stores/lava-simulation-store.ts`: `beginEruption` adds an eruption (removing an unfinished
  one first), `updateEruption` updates its covered cells as lava spreads, and `completeEruption`
  marks it complete. `selectedEruptionId` and `setSelectedEruption` exist but nothing calls them.
  `foregroundEruption` is the selected eruption, or else the latest; the map draws it in red and
  the others in gray.
- The Data tab (`src/components/app.tsx`) shows the map above `DataTable`
  (`src/components/lava-coder/data-table.tsx`), the flag table, which is filled by the blocks
  "Create a data table", "Create row in data table", "Compute lava flow impact",
  "Compute vog impact" and "Add data from flag".

## Decisions

| Decision | Choice | Alternatives considered |
|---|---|---|
| Where row data lives | Rows are the eruptions in `MultirunEruptions` (called `EruptionHistory` before this work), which holds only eruptions begun since the table was created | A separate table model with a copied row per run, as in the prototype (duplicated state that must be kept in sync by run number); a table model holding a list of eruption ids (still needs cleanup when an unfinished eruption is removed) |
| When a row appears | When its eruption starts; Total Area Covered updates as lava spreads | Only when the eruption completes (the table is empty while lava flows) |
| Run number | The eruption id, so a run has the same number everywhere it is named. Ids start at 1 with the first eruption after the table is created, because nothing earlier is saved | The row's position in the table (always starts at 1, but can disagree with the eruption's id) |
| Rows | One for every eruption begun after the table was created; the body scrolls | A fixed limit on rows (tried first, at five) |
| Eruptions without a table | Held in their own `singleEruption` slot, outside `MultirunEruptions`, with the fixed id `kSingleEruptionId = 0`. Multirun ids start at 1, so it never collides, and the footprint map and the map overlay go on keying by id | Inside `MultirunEruptions` with a `saved` flag (every reader would have to filter it out); a separate footprint variable and overlay branch for it |
| The eruption that ran before the table | Never saved or numbered. It stays on the map until the next eruption starts, as it would without a table | Removing it the moment the table is created (the map would go blank while the program is still running) |
| Row selection | Included: clicking a completed row calls the existing `setSelectedEruption` | Display-only table, with selection in a later change |
| Highlighted row | The row of `foregroundEruption` | The row of `selectedEruptionId` only (the erupting or latest row would not be highlighted even though it is the red one on the map) |
| Old flag table | Blocks stay registered and runnable; they leave the molasses toolbox; the table is no longer rendered | Remove blocks and model now (breaks saved student work that contains them); leave the blocks in the toolbox (students could add blocks with no visible effect) |
| Scope of the rename | LavaCoder only | All units (Tephra and Seismic show charts in this tab, so "Data" still fits) |
| Settings key | `uiStore.showData` unchanged; only its label changes | Rename the key (needs a migration for saved author settings and URL settings) |

## Data

`Eruption` already has everything a row shows, so the table does not store rows. The store records
whether a table exists, and saves eruptions only while one does.

| Situation | Map | Boxes ("Eruption Progress", "Total Area Covered") | Table |
|---|---|---|---|
| No table; an eruption runs | That eruption only, in red | No "Run N – " prefix | Empty message |
| No table; another eruption starts | The earlier eruption disappears; the new one is drawn | No prefix | Empty message |
| Table is created after an eruption | The earlier eruption stays, in red | No prefix | Header row, no rows |
| First eruption after the table starts | The earlier eruption disappears | "Run 1 – " | Row 1 |
| Later eruptions | Earlier runs in gray, the newest in red | "Run N – " | One row per run |

In `src/models/eruption.ts`, `EruptionHistory` is renamed `MultirunEruptions`, and
`kSingleEruptionId = 0` is the id of an eruption that is not in it.

In `src/stores/lava-simulation-store.ts`:

- Volatile `hasMultirunTable`. Action `newMultirunTable()` sets it and `clearMultirunTable()` unsets
  it; `reset()` calls the latter.
- Volatile `multirunEruptions`: the eruptions begun since the table was created.
- Volatile `singleEruption`: the latest eruption begun while there was no table.
- `beginEruption` drops the single eruption and its footprint, then adds the new eruption to
  `multirunEruptions` if there is a table and otherwise makes it the single eruption.
- View `orderedMultirunEruptions`: the table's rows.
- View `completedEruptions`: the finished single eruption, if any, followed by the finished multirun
  eruptions. The map overlay draws these.
- `foregroundEruption` is the selected eruption, or else the latest multirun eruption, or else the
  single eruption. `runNumber` is undefined for the single eruption, so the two boxes show no
  "Run N – " prefix for it. The box components do not change.
- View `canSelect(eruption)`: true when the eruption is complete and no eruption is running
  (`currentEruption` is undefined). `setSelectedEruption` already applies this rule inline; it is
  changed to call `canSelect`, so the store and the table share one definition.
- View `eruptionAcres(eruption)`: covered cells × cell area ÷ square meters per acre. The existing
  `acresCovered` view is rewritten to call it, so the conversion is in one place.

Consequences of deriving the rows:

- A row appears as soon as `beginEruption` adds the eruption, and its area updates through the
  observable `coveredCells`, with no extra code.
- When a new eruption replaces an unfinished one, `beginEruption` removes the unfinished eruption
  from `multirunEruptions`, so its row goes too. The replacement reuses the id and takes the same
  position.
- A vog-only simulation creates no eruption, so it adds no row.
- An eruption that ran before the table was created is never saved: it has no row and no run
  number, and it leaves the map when the next eruption starts.

## Block and interpreter

- `src/strings/blockly-blocks/lava/simulate-lava.ts`: add
  `CREATE_MULTIRUN_TABLE = "Create a multirun data table"`.
- `src/blockly-blocks/lava/block-simulate-lava.ts`: add the block `molasses_create_multirun_table`
  and its generator, which emits `this.createMultirunTable();`. Both mirror the existing
  `molasses_create_table`.
- `src/blockly/interpreter.ts`: add `createMultirunTable`. If a table already exists it throws
  "There cannot be more than one multirun data table in the LavaCoder." Otherwise it calls
  `lavaSimulation.newMultirunTable()` and `uiStore.displayTable()`, which switches to the tab.
- The old `createTable` function keeps creating its table, which is no longer shown, but stops
  calling `uiStore.displayTable()`. Otherwise an old program would switch to a Multirun tab that
  has nothing to show for it.

### Toolbox

In `src/assets/blockly-authoring/toolbox/molasses-toolbox.xml`:

- Add `molasses_create_multirun_table` to the Data category.
- Remove `molasses_create_table`, `molasses_add_row` and `molasses_add_data`.
- Remove `molasses_compute_lava` and `molasses_compute_vog` as well. These two only write into
  flag-table rows and raise an error when there is no row, so they are useless without the three
  blocks above.
- Keep `molasses_set_flag_location` and `molasses_impact`, which work without the flag table.

The block definitions, generators and interpreter functions for the removed blocks all stay, and so
does `src/models/data-table.ts`. Saved student work and the Molasses Location starter program
(`src/assets/blockly-authoring/code/molasses-location.xml`) still load and run without error; they
just no longer show a table.

## Tab and Model Options

- `src/components/tabs.tsx`: give `kRightTabInfo.data` a
  `unitDisplayName` of `{ LavaCoder: "Multirun", Tephra: "Data", Seismic: "Data" }`, the same
  mechanism the Conditions tab uses to read "Map".
- `src/components/app.tsx`: pass `unitName` to `getRightTabName(RightSectionTypes.DATA, unitName)`
  for the tab label and for both `data-test` attributes, so LavaCoder gets `Multirun-tab` and
  `Multirun-panel`. Today the label ignores the unit.
- `src/strings/components/authoring-menu.ts`: add `SHOW_MULTIRUN = "Show multirun?"`.
  `src/components/authoring-menu.tsx` uses it in the LavaCoder section only; Tephra and Seismic
  keep "Show data?".

## Component

New `src/components/lava-coder/multirun-table.tsx` and `multirun-table.scss`. It replaces
`<DataTable>` in the LavaCoder branch of the data `TabPanel` in `app.tsx`. `data-table.tsx` and
`data-table.scss` are then unused and are deleted.

- An observer that reads `lavaSimulation` directly, as `acres-covered-box.tsx` does.
- With no table, it shows a short message: add a "Create a multirun data table" block to the top of
  your program, then run it.
- With a table, the columns are:

  | Column | Header | Value |
  |---|---|---|
  | Run | Run | `id` |
  | Lava thickness | Lava Thickness (m) | `residual` |
  | Eruption volume | Eruption Volume (m³) | `totalVolume.toLocaleString()` |
  | Area | Total Area Covered (acres) | `Math.round(eruptionAcres(eruption)).toLocaleString()` |

  Each column has its own class, so widths do not depend on column order.

### Selection

- A row is selectable when `lavaSimulation.canSelect(eruption)` is true.
- Selectable rows get a `selectable` class. There is no `not-selectable` class.
- The Run cell holds a real `<button>` with `aria-pressed`, so a row can be reached and chosen from
  the keyboard. It is disabled when the row is not selectable. Clicking the row or the button calls
  `setSelectedEruption(eruption.id)`.
- Selecting is one-way: clicking the selected row leaves it selected. `beginEruption` and `reset`
  already clear the selection.
- The highlighted row is the row of `foregroundEruption`, so the highlighted row and the red
  eruption on the map always match, during a run and after it.
- Conditional class names use `clsx`.

### Styling

Starts from `data-table.scss`: the same border color, header background and row heights. The table
margin is a named variable (`$multirun-table-margin`).

The number of rows is not limited, so the table body scrolls once the rows pass the table's 35%
share of the panel:

- The table sits in a scrolling element, `.multirun-table-scroller`, which carries the margin and is
  no taller than the space available. It stays one `<table>`, so the header and body columns cannot
  drift apart, as they would with separate header and body tables.
- The header cells are `position: sticky`, so the header stays in place while the body scrolls.
- The table uses `border-collapse: separate` with no spacing, and each cell draws its own borders:
  bottom and right on every cell, left on the Run column, top on the header cells. Collapsed
  borders do not move with a sticky header.
- When the row count grows, the scrolling element moves to the bottom. Otherwise, from the first
  row that does not fit, each new eruption's row and its climbing area would be out of sight.

## Tests

- Jest, `src/stores/lava-simulation-store.test.ts`:
  - `newMultirunTable`, `clearMultirunTable` and `reset` set and clear the table.
  - Every eruption begun after the table was created has a row, numbered from 1.
  - Without a table, an eruption is held outside `multirunEruptions`, has no run number, cannot be
    selected, and is replaced, footprint included, when the next eruption starts.
  - The eruption that ran before the table was created is not saved or numbered, and is dropped
    when the next one starts.
  - An unfinished eruption that is replaced leaves no extra row.
  - `eruptionAcres` matches `acresCovered` for the foreground eruption.
  - `canSelect` is true only for a completed eruption while none is running.
- Jest, new `src/hooks/lava-coder/use-lava-overlay.test.tsx`:
  - Completed eruptions are stacked oldest first with the foreground eruption on top, and a
    deselected eruption returns to its place.
  - A finished single eruption is drawn, removed when the next eruption starts, and replaced by the
    first multirun eruption.
- Jest, new `src/components/lava-coder/multirun-table.test.tsx`:
  - The empty message shows without a table and is absent with one.
  - Headers, row count and value formatting.
  - `selectable` and selected classes for complete, running and foreground eruptions.
  - Clicking a selectable row selects its eruption; clicking a row the store says cannot be
    selected does nothing.
  - The scrolling element is scrolled to its bottom when the table is shown with rows.
- Cypress: update `cypress/support/elements/RightPanel.js` and `DataTab.js` for the LavaCoder
  `data-test` names, add a "Show multirun?" getter to `ModelOptionPanel.js`, and update the block
  list in `cypress/e2e/branch/molasses.cy.js`. That spec is skipped because Cesium does not run in
  CI, so the end-to-end check is manual.

## Manual verification

On a dev server started for the purpose, loaded without the `unit` parameter and kept on the
Terrain map type:

1. Choose LavaCoder in Model Options. The option reads "Show multirun?" and the tab reads
   "Multirun". Tephra and Seismic still read "Data".
2. Run a program that creates a multirun table and then, in a repeat-12 loop, sets a lava thickness
   and runs the lava simulation. Each row appears when its eruption starts, is scrolled into view,
   and its area climbs while lava flows. After twelve eruptions there are twelve rows. Once they
   pass the bottom of the panel, the table body scrolls under a header that stays in place, and the
   map above does not move or resize.
3. While the program runs, rows cannot be selected. Afterwards, clicking a row highlights it and
   turns that eruption red on the map.
4. A second "Create a multirun data table" block reports the error above.
5. The Molasses Location starter program runs without error and the tab shows the empty message.
6. A program with no table block and a repeat-3 loop of eruptions, each with a smaller lava
   thickness: each eruption replaces the one before, with no gray lava left behind. Both boxes
   have no run number. The last eruption stays on the map, in red.
7. A program that runs the lava simulation, creates the table, then runs a repeat-3 loop: when the
   table block runs, the first eruption is still on the map and the table has no rows. When the
   loop's first eruption starts, the earlier eruption disappears, the boxes read "Run 1 – ..." and
   row 1 appears. At the end there are rows 1 to 3, with runs 1 and 2 gray and run 3 red.
8. Reset, then run the program from step 6 again: no run numbers, and nothing left over.
