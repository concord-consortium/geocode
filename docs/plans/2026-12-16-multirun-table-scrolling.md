# Multirun Table Without a Row Limit: Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Every eruption begun after the multirun table is created gets a row, and the table body
scrolls when the rows no longer fit.

**Architecture:** The table stays a derived view over the eruption history; the only store change is
dropping the slice and its constant. The component wraps the table in a scrolling element with a
sticky header, so it remains one `<table>` and the columns stay aligned. When a row is added, the
scrolling element moves to the bottom so the erupting row is visible.

**Tech Stack:** MobX-State-Tree, React (mobx-react observer), SCSS, Jest + Testing Library.

This changes two decisions in `2026-12-15-multirun-table-design.md`: the row limit, and "no scrolling
body and no scroll-to-newest code". Task 3 updates that document.

**Working rules:** leave each task's changes uncommitted until they have been reviewed. The commit
steps below run only after a go-ahead.

## Decisions

| Decision | Choice | Alternative not taken |
|---|---|---|
| Row limit | None. `kMaxMultirunRows` is deleted, not set to a large number | Keeping the constant at `Infinity` (dead configuration) |
| What scrolls | A wrapper around one table, with `position: sticky` header cells | Separate header and body tables (column widths drift apart, and the scrollbar offsets the body); `display: block` on `tbody` (loses table layout) |
| Borders | `border-collapse: separate` with borders on the cells | `border-collapse: collapse` (collapsed borders stay behind when a sticky header moves) |
| Newest row | Scroll to the bottom when the row count grows | No auto-scroll (from the first row that does not fit, each new eruption's live area would be out of sight) |

The auto-scroll is the one item here that was not asked for. Without it the table still scrolls by
hand; dropping it removes Step 3's effect and the last test in Task 2.

---

### Task 1: Remove the row limit from the store

**Files:**
- Modify: `src/stores/lava-simulation-store.test.ts` (import on line 24; test "stops adding rows at the limit while eruptions continue")
- Modify: `src/stores/lava-simulation-store.ts` (import on line 9; `multirunEruptions` view)
- Modify: `src/simulations/lava-coder/lava-constants.ts` (last two lines)

**Step 1: Replace the limit test with a failing test**

In `src/stores/lava-simulation-store.test.ts`, replace the whole test
`"stops adding rows at the limit while eruptions continue"` with:

```ts
    it("keeps a row for every eruption, however many there are", () => {
      const eruptionCount = 12;
      sim.newMultirunTable();
      completeEruptions(eruptionCount);

      expect(sim.multirunEruptions.length).toBe(eruptionCount);
      expect(sim.multirunEruptions.map(eruption => eruption.id))
        .toEqual(sim.eruptionHistory.orderedEruptions.map(eruption => eruption.id));
    });
```

Change the import so it no longer names `kMaxMultirunRows`:

```ts
import { kSquareMetersPerAcre } from "../simulations/lava-coder/lava-constants";
```

**Step 2: Run it and see it fail**

Run: `npx jest src/stores/lava-simulation-store.test.ts -t "keeps a row for every eruption"`
Expected: FAIL, `Expected: 12`, `Received: 5`.

**Step 3: Remove the limit**

In `src/stores/lava-simulation-store.ts`, the view becomes:

```ts
    get multirunEruptions() {
      const startId = self.multirunTableStartId;
      if (startId == null) return [];

      return self.eruptionHistory.orderedEruptions.filter(eruption => eruption.id >= startId);
    },
```

and the import drops `kMaxMultirunRows`:

```ts
  flagLabels, kSquareMetersPerAcre, maxFlags
```

In `src/simulations/lava-coder/lava-constants.ts`, delete the comment and the constant:

```ts
// Eruptions after this many still run, but are not added to the multirun table
export const kMaxMultirunRows = 5;
```

**Step 4: Run the checks**

Run: `npx jest src/stores/lava-simulation-store.test.ts`
Expected: PASS, 27 tests.

Run: `grep -rn "kMaxMultirunRows" src cypress`
Expected: no output.

Run: `npx tsc --noEmit -p .`
Expected: no output.

**Step 5: Commit (after review)**

```bash
git add src/stores/lava-simulation-store.ts src/stores/lava-simulation-store.test.ts \
  src/simulations/lava-coder/lava-constants.ts
git commit -m "Remove the multirun table's row limit"
```

---

### Task 2: Scrolling table body

**Files:**
- Modify: `src/components/lava-coder/multirun-table.test.tsx`
- Modify: `src/components/lava-coder/multirun-table.tsx` (`MultirunTableContent`)
- Modify: `src/components/lava-coder/multirun-table.scss`

**Step 1: Write the failing tests**

Add to the end of the `describe("MultirunTable")` block in `multirun-table.test.tsx`:

```tsx
  it("scrolls to the newest row", () => {
    const scrollHeight = jest.spyOn(Element.prototype, "scrollHeight", "get").mockReturnValue(500);
    mockLavaSimulation.hasMultirunTable = true;
    mockLavaSimulation.multirunEruptions = [makeEruption(1), makeEruption(2), makeEruption(3)];
    render(<MultirunTable />);

    expect(screen.getByRole("table").parentElement?.scrollTop).toBe(500);
    scrollHeight.mockRestore();
  });
```

jsdom does no layout, so `scrollHeight` is always 0 there; the spy stands in for a table taller than
its container. The test checks the scroll on mount only: the mocked store is a plain object, so the
observer has nothing to react to when a row is added. The effect's dependency on the row count is
checked in the browser in Task 4.

**Step 2: Run them and see them fail**

Run: `npx jest src/components/lava-coder/multirun-table.test.tsx`
Expected: 6 pass, 2 FAIL. The first fails because the table's parent has the class
`multirun-table-container`; the second with `Expected: 500`, `Received: 0`.

**Step 3: Add the scrolling element**

In `multirun-table.tsx`, add the React import at the top:

```tsx
import { useEffect, useRef } from "react";
```

and replace `MultirunTableContent` with:

```tsx
const MultirunTableContent = observer(function MultirunTableContent_() {
  const scrollerRef = useRef<HTMLDivElement>(null);
  const rowCount = lavaSimulation.multirunEruptions.length;

  // Keep the newest row in view as eruptions are added
  useEffect(() => {
    const scroller = scrollerRef.current;
    if (scroller) scroller.scrollTop = scroller.scrollHeight;
  }, [rowCount]);

  if (!lavaSimulation.hasMultirunTable) {
    return (
      <div className="multirun-empty">
        <b>No data yet</b>
        Add a “Create a multirun data table” block to the top of your program. Run your program
        to collect your data.
      </div>
    );
  }

  return (
    <div className="multirun-table-scroller" ref={scrollerRef}>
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
    </div>
  );
});
```

`MultirunTableRow` and `MultirunTable` do not change.

**Step 4: Style it**

In `multirun-table.scss`, add the scroller above `.multirun-table`:

```scss
.multirun-table-scroller {
  margin: $multirun-table-margin;
  max-height: calc(100% - 2 * #{$multirun-table-margin});
  overflow-y: auto;
}
```

and replace the start of the `.multirun-table` rule, up to and including the `th` block, with the
following. The `td`, `.multirun-row` and `.run-button` blocks below it stay as they are.

```scss
.multirun-table {
  background-color: white;
  // Collapsed borders do not move with a sticky header, so each cell draws its own
  border-collapse: separate;
  border-spacing: 0;
  table-layout: fixed;
  width: 100%;

  th, td {
    border-bottom: $multirun-table-border;
    border-right: $multirun-table-border;
    text-align: center;
  }

  .run {
    border-left: $multirun-table-border;
  }

  th {
    background-color: #f0f0f0;
    border-top: $multirun-table-border;
    height: 47px;
    position: sticky;
    top: 0;

    &.run {
      width: 16%;
    }
    &.thickness, &.volume, &.area {
      width: 28%;
    }
  }
```

What moved: the margin and the width calculation go from the table to the scroller; the table's own
left and top borders become a left border on the Run column and a top border on the header cells.

**Step 5: Run the checks**

Run: `npx jest src/components/lava-coder/multirun-table.test.tsx`
Expected: PASS, 8 tests.

Run: `npx eslint src/components/lava-coder/multirun-table.tsx src/components/lava-coder/multirun-table.test.tsx`
Expected: no output.

Run: `npx tsc --noEmit -p .`
Expected: no output.

**Step 6: Commit (after review)**

```bash
git add src/components/lava-coder/multirun-table.tsx src/components/lava-coder/multirun-table.scss \
  src/components/lava-coder/multirun-table.test.tsx
git commit -m "Scroll the multirun table when its rows do not fit"
```

---

### Task 3: Bring the design document up to date

**Files:**
- Modify: `docs/plans/2026-12-15-multirun-table-design.md`
- Modify: `docs/plans/2026-12-15-multirun-table-implementation.md` (one note under the header)

**Step 1: Edit the design document**

- Decisions table: the "Row limit" row becomes "Rows | One for every eruption begun after the table
  was created; the body scrolls | A fixed limit on rows (tried first, at five)".
- Data section: `multirunEruptions` is no longer "cut to the first `kMaxMultirunRows`"; delete the
  sentence about eruptions past the limit and the `lava-constants.ts` line.
- Component section: delete "If the foreground eruption is past the row limit, no row is
  highlighted."
- Styling section: replace the last two sentences with the scrolling element, the sticky header,
  the separate borders and the scroll to the newest row, each with its reason from the Decisions
  table above.
- Tests section: "Rows stop at `kMaxMultirunRows`..." becomes "Every eruption begun after the table
  was created has a row"; add the two component tests from Task 2.
- Manual verification, step 2: "After seven eruptions there are exactly five rows" becomes the
  check in Task 4, Step 3 below.

**Step 2: Note the change in the first implementation plan**

Directly under its header block add:

```markdown
> The row limit in Tasks 1 and 2 was later removed. See `2026-12-16-multirun-table-scrolling.md`.
```

**Step 3: Check nothing still describes the limit**

Run: `grep -n "kMaxMultirunRows\|row limit\|five rows\|Five rows" docs/plans/2026-12-15-multirun-table-design.md`
Expected: no output.

**Step 4: Commit (after review)**

```bash
git add docs/plans
git commit -m "Update the multirun table design for a scrolling table"
```

---

### Task 4: Verify

This also covers the end-to-end verification still owed from the first plan (its Task 6).

**Step 1: Automated checks**

Run: `npm test`
Expected: PASS, 16 suites, 183 tests.

Run: `npm run build`
Expected: lint, build and `check:bundle-syntax` all succeed.

**Step 2: Start a dev server of your own**

Run: `npx webpack serve --port 8081` (any free port; do not reuse a server that is already running).
Load `http://localhost:8081/` without the `unit` parameter, choose LavaCoder in Model options, and
stay on the Terrain map type.

**Step 3: Check the table in the browser**

Run a program that creates a multirun table and then, in a repeat-12 loop, sets a lava thickness
and runs the lava simulation. On the Multirun tab:

1. There are twelve rows at the end, numbered 1 to 12.
2. Once the rows pass the bottom of the panel, a scrollbar appears on the table only. The map above
   it and the tab do not move or resize.
3. The header row stays in place while the body scrolls, keeps all four of its borders, and no row
   text shows through it.
4. Each new row is scrolled into view when its eruption starts, and its area climbs while lava flows.
5. With two or three rows, the table is only as tall as its rows and has no scrollbar, and its left
   border ends at the last row.
6. After the run, scroll up, click row 2: it is highlighted, its eruption turns red on the map, and
   the table does not jump back to the bottom.
7. Reset: the empty message returns.
8. Narrow the window until the header text wraps: the columns still line up with the header.

**Step 4: Cypress smoke specs**

Run: `CYPRESS_baseUrl=http://localhost:8081/ npm run test:cypress:smoke`
Expected: all specs pass.

**Step 5: Report**

Report what was run and seen, including anything in Step 3 that could not be checked.
