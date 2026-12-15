# Multiple Eruptions in LavaCoder — Design

Status: approved design, 2026-12-10. Rebuilds the eruption-history part of the prototype in
[PR #464](https://github.com/concord-consortium/geocode/pull/464), applying that PR's review.

## Goal

When a LavaCoder program runs more than one lava eruption, keep every eruption on the map instead
of wiping the earlier ones. One eruption is drawn in the normal lava colors; the others are drawn
in a subdued style underneath it.

## Scope

In scope:

- Recording each lava eruption in the simulation store, independent of any table.
- Rendering every recorded eruption on the map.
- Selection state in the store: which completed eruption is drawn in the normal colors. Nothing in
  the UI sets it yet; the multirun table will drive it later, and until then tests exercise it.

Out of scope, all of which stay in PR #464 or get their own PRs:

- The multirun table, the Multirun tab name, and the `Create a multirun data table` block.
- "Run N -" labels on the progress bar and the Total Area Covered box, and the related sizing CSS.
- Enabling camera controls, lat/long and ruler during an eruption. The review asked for a separate
  PR, and this design relies on the controls staying disabled while an eruption runs (see Risks).
- The development imagery fallback in `use-world-imagery.ts`, which the review asked to verify
  first.
- The tab focus-ring change and removal of the old flag table.
- Bug fixes unrelated to showing multiple eruptions.

## Behavior

- Every lava eruption (`lava` or `both`) in a program run is recorded. Vog-only runs record
  nothing, and vog itself is not accumulated.
- While an eruption is in progress it is drawn in the normal colors, as today. Completed eruptions
  from the same program run stay on the map in the subdued style.
- When the program finishes, the latest eruption stays in the normal colors.
- If a completed eruption is selected, it is drawn in the normal colors and all the others,
  including the latest, are subdued. Selecting is refused while an eruption is in progress, and
  starting an eruption clears the selection.
- `reset()` clears everything. It already runs at the start of each program run and on the Reset
  button, so history never crosses program runs.
- Stop halts the program but not the lava worker, so an eruption in progress still finishes and is
  recorded, as it still finishes today. An eruption that never completes, because the program is
  run again or reset first, is dropped.
- Total Area Covered returns to zero when an eruption starts, instead of holding the previous
  eruption's value until the first frame arrives.

This changes current behavior for any program with two or more eruptions: today the second eruption
removes the first.

The Total Area Covered box and the progress bar report the foreground eruption, so they follow the
selection. Flag lava-impact checks (`lavaDepthAtPoint`) are unchanged: they keep reading the live
grid, which is the latest eruption.

## Naming

The review asked for names that say what something is, not how it looks, and flagged "previous" as
a placeholder. The proposal:

| Concept | Name |
|---|---|
| One lava run | `Eruption` |
| The eruption drawn in the normal colors | *foreground* |
| Every other completed eruption | *background* |
| Render style argument | `LavaRenderStyle = "foreground" \| "background"`, default `"foreground"` |
| The eruption in progress | `currentEruption` |

"Foreground/background" rather than "active/previous" because a selected older eruption is in
front while a newer one sits behind it, so "previous" would be wrong for the newer one.

## Design

### Model — `src/models/eruption.ts`

```ts
export const Eruption = types.model("Eruption", {
  id: types.identifierNumber,   // 1-based order within the program run
  residual: types.number,       // the color ramp is scaled by this
  totalVolume: types.number,
  ventLatitude: types.number,
  ventLongitude: types.number,
  coveredCells: 0,
  pulseCount: 0,
  complete: false
});

export const EruptionHistory = types.model("EruptionHistory", {
  eruptions: types.map(Eruption)
});
```

`EruptionHistory` views: `orderedEruptions`, `completedEruptions`, `latestEruption`, `nextId`.
Actions: `addEruption`, `removeEruption`, `clear`.

A map keyed by an identifier, with ordering and the completed list as views on the model, follows
the review of `MultirunTable`. Each eruption holds its own covered-cell count and pulse count, which
replace the store's fields; the store's `acresCovered` and `pulseCount` are views computed from the
foreground eruption. Volume
and any other table columns are added when the table
is built.

### Store — `src/stores/lava-simulation-store.ts`

New volatile state, alongside `dataTable`:

- `eruptionHistory` — an `EruptionHistory`.
- `currentEruption` — the eruption in progress, or undefined.
- `selectedEruptionId` — undefined means "the latest".

Volatile, so nothing new is serialized and existing saved states are unaffected.

New view:

- `foregroundEruption` — the selected eruption if there is one, otherwise the latest.

New actions:

- `beginEruption()` — removes a leftover incomplete `currentEruption`, adds a new `Eruption` with
  the current `residual`, sets `currentEruption`, clears the selection.
- `completeEruption()` — marks `currentEruption` complete, stores its footprint, clears
  `currentEruption`. Takes no id, so results cannot be applied to the wrong eruption (review).
- `setSelectedEruption(id | undefined)` — ignored while `currentEruption` is set or when the id is
  not a completed eruption.
- `clearEruptions()` — clears the history, the footprints, `currentEruption` and the selection.
  `reset()` calls only this.

`runSimulation` calls `beginEruption()` just before creating the lava worker, and
`completeEruption()` when the lava worker reports its final grid.

Footprints live outside MST for the same reason `lavaElevations` does:

```ts
export interface EruptionFootprint {
  grid: number[][];
  bounds: LatLngBounds;        // the existing { east, north, south, west } shape, now named
  imageUrls: Partial<Record<LavaRenderStyle, string>>;  // rendered once per style, then reused
}
export const eruptionFootprints = new Map<number, EruptionFootprint>();
```

The worker sends a new grid with each message, so holding the final one is safe.

### Rendering — `src/utilities/lava-coder/visualize-lava.ts`

`visualizeLava(grid, residual, style = "foreground")`. `residual` becomes a required argument, so
the function no longer reads the store and a completed eruption is always colored by its own
thickness.

The per-pixel work moves into a pure function in its own file, `lavaPixels(grid, residual, style)`
in `lava-pixels.ts`, which returns the RGBA array. `visualizeLava` only puts it on the canvas. This makes the color logic testable in
Jest, where there is no canvas.

Background style, as in the prototype: neutral grays that track depth, with a dark outline band so
overlapping eruptions stay distinguishable. Constants are named for their role
(`kBackgroundOutlineCells`, `kBackgroundOutlineColor`).

### Overlay — `src/hooks/lava-coder/use-lava-overlay.ts`

Three effects:

1. **Live eruption** (existing, nearly unchanged). While `currentEruption` is set, draw
   `lavaElevations` with the existing two-layer swap that avoids flicker.
2. **Completed eruptions** (new). An autorun over `completedEruptions` and `foregroundEruption`
   keeps a `Map<id, { layer, style }>` in a ref and reconciles it: add a layer for a completed
   eruption that has none, replace a layer whose style changed, remove layers for eruptions that
   are gone. It does not read `coveredCells`, so it does not run on every simulation frame. After
   reconciling, it raises the foreground layer, then the live layers, to the top.
3. **New worker** (existing). Removes the live layers when a new lava worker starts or the worker
   is cleared.

When an eruption completes, effect 2 adds its stored footprint in the foreground style and the
live layers from effect 1 are removed once the terrain has loaded it, so the handoff does not
flicker. A layer whose style changed is replaced the same way.

Layers are created ready (a synchronous `SingleTileImageryProvider`) and are removed without being
destroyed. Cesium only partly removes a layer that became ready after it was added, and throws
while rendering if a layer is destroyed while its imagery is still loading.

Reconciling instead of the prototype's remove-all-and-rebuild means a new eruption or a selection
change touches one or two layers, not all of them. Review points applied: bail at the top when
there is no `viewer`, and skip inside the loop rather than filtering first.

## Testing

Jest:

- `src/models/eruption.test.ts` — ordering, `completedEruptions`, `latestEruption`, `nextId`,
  `clear`.
- `src/stores/lava-simulation-store.test.ts` — with the workers mocked: an eruption is recorded and
  completed; `both` records one eruption and `vog` records none; a second `beginEruption` drops an
  incomplete one; `foregroundEruption` with and without a selection; selection refused during an
  eruption and for unknown or incomplete ids; `reset()` clears history, footprints and selection.
- `src/utilities/lava-coder/lava-pixels.test.ts` — `lavaPixels`: empty cells transparent,
  foreground ramp scaled by `residual`, background grays and outline band.

Manual, in the running app:

- A program with a repeat loop of three eruptions at different thicknesses: earlier flows remain in
  the background style, the last one ends in color.
- The same with `both`, to check lava and vog layers together.
- Stop mid-eruption, then Run again; Reset.
- Call `setSelectedEruption` from the console to check the foreground swap.

No new Cypress tests: the existing LavaCoder specs do not run eruptions to completion.

## Risks

- **Cesium destroy crash (GEOCODE-141).** Removing and destroying imagery layers while the camera
  is moving has crashed Cesium before. This design adds and removes more layers than today, but
  only at eruption boundaries and on selection changes. Camera controls remain disabled during an
  eruption, so eruption boundaries are covered. A selection change can happen while the camera is
  free; if that crashes, remove those layers without destroying them, as the existing comment in
  the hook suggests.
- **Layer count.** Each completed eruption is its own imagery layer. Cesium slows down as layers
  on the same terrain tiles add up, and a loop can run many eruptions. Check ten eruptions during
  manual testing. If it is too slow, composite all background eruptions into one layer; the
  footprints share the raster's cell size, so they can be drawn into one canvas by offset.
- **Memory.** One grid per eruption is kept until reset. Each is only the bounding box of that
  eruption's lava, not the whole island raster.

## Review points carried into the implementation

- Comments explain non-obvious code in one line next to it. No thinking out loud, history, or
  references to other components.
- Named constants and variables instead of comments that explain literals.
- Clear functions own their full cleanup, so callers do not repeat it.
- `clsx` for any conditional class names.
