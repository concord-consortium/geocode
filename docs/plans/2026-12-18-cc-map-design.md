# cc-map and GeoCode's Move off react-leaflet — Design

This document covers two things that are built in sequence:

1. **cc-map**, a small shared library (`@concord-consortium/cc-map`) that connects a Leaflet map to
   React and MobX. GeoCode and CODAP both use it.
2. **GeoCode's migration** of the Tephra and Seismic map from react-leaflet onto cc-map, one layer
   at a time.

CODAP's own migration is planned separately. It appears here only where it shapes cc-map.

## Why

- **React 18.** GeoCode uses react-leaflet 2, which works only with React 16 and 17. It is the last
  thing blocking GeoCode's React 18 upgrade.
- **License.** react-leaflet 3 and later use the Hippocratic License, which isn't an approved
  open-source license. GeoCode and CODAP both require an OSI-approved alternative.
- **Small footprint.** Neither app uses much of react-leaflet, so replacing it is a lighter lift
  than it sounds. GeoCode uses eleven of its components, each a thin wrapper over a Leaflet
  call. CODAP uses little more than the map container, a tile layer and the hook that returns the
  map.
- **A better fit.** The license and React 18 are reasons to leave react-leaflet. They are not the
  main benefit. A like-for-like replacement, with the same component for each layer, would have
  been the shortest path, and it would have kept the parts of react-leaflet that fit these apps
  poorly. cc-map is designed around how they work instead:
  - **The map's state is observable.** Center, zoom, bounds and size are MobX values. A layer, a
    tool or a component that reads one is updated when it changes, with no event listeners to
    add and remove, and nothing else re-renders.
  - **Layers are functions over state, not JSX.** In react-leaflet each shape is a React component,
    so a change to one value re-renders and reconciles the whole map. That is the cause of
    GeoCode's slow tool dragging. A reaction that updates only the shapes that changed does the
    same job without React.
  - **One model for pointer input.** Tools get mouse, touch and pen through the same events, with
    the map's own dragging and zooming held off while a tool is in use. Today each GeoCode tool
    arranges that for itself.
  - **It can be adopted in steps.** cc-map wraps a Leaflet map that something else created, so an
    app can move one layer at a time while the rest still runs on react-leaflet.
  - **It carries what the apps would otherwise each write:** resize handling, panes in a set
    order, base maps with their attribution.

  A survey of Concord's other react-leaflet apps points the same way. Each has written its own
  canvas layer, control or marker wrapper to get past react-leaflet's component model.
- **Coupling.** Leaflet calls are spread through GeoCode's map component, its layers and its drawing
  tools. A small API of our own between an app and Leaflet makes the map code easier to test and
  easier to change.
- **Known problems in GeoCode's map** that the migration is a chance to fix. See
  [Problems the migration fixes](#problems-the-migration-fixes).

## Goals

- A library small enough to read in one sitting, that covers what GeoCode and CODAP both need from
  react-leaflet and from Leaflet's everyday map-level API.
- Either app can adopt it in steps, starting with a Leaflet map that something else created.
- GeoCode's map layers and tools become plain functions over MobX state that Jest can test without
  rendering React.
- GeoCode's map looks and behaves as it does today, apart from the fixes and the other intended
  changes listed under [Problems the migration fixes](#problems-the-migration-fixes).

## Non-goals

- **A complete wrapper around Leaflet.** Loose coupling is fine. Anything esoteric or specific to
  one app stays in that app, which may use Leaflet directly for it. cc-map exposes the Leaflet map
  as an escape hatch.
- **Swapping map engines.** The API is shaped around Leaflet and makes no attempt to hide that.
- **Drawing shapes in cc-map.** Markers, polylines, polygons and circles stay in the apps for now.
  See [Decisions](#decisions).
- **CODAP's undo coalescing, logging and change-completion timing.** They stay in CODAP.
- **Changing how either app renders its own overlays.** See [Later extensions](#later-extensions).

## Anti-goals

- cc-map must not grow into a second react-leaflet: no JSX components for individual layers, and no
  React rendering on map movement.
- No code copied from react-leaflet 3 or later.
- The Leaflet DOM and CSS class names must not change. CODAP's and GeoCode's Cypress tests and
  stylesheets select Leaflet elements. [Behavior to preserve](#behavior-to-preserve) lists what
  GeoCode's depend on.

## Constraints

- **React 16.8 through 19.** GeoCode adopts cc-map while still on React 17.0.2; CODAP is on React
  18.3.1. The React parts of cc-map use nothing newer than React 16.8, the first release with
  hooks, and must be safe under React 18's strict-mode double mount. The lower bound is there for
  the seismic explorer, which is on React 16.8.
- **Peer dependencies, not bundled:** `react` (`^16.8 || ^17 || ^18 || ^19`, optional for the core
  entry point), `mobx` (`^6`) and `leaflet` (`^1.9`). Both apps are on MobX 6.16 and Leaflet 1.9.4.
  cc-map's types refer to Leaflet's, so `@types/leaflet` (`^1.9`) is an optional peer for
  TypeScript consumers.
- **No decorators** in cc-map's source. Use `makeObservable` with an annotations map, so consumers
  need no decorator configuration. No lodash.
- **ES modules** in the published package, so both apps' webpack builds can tree-shake it. Emitted
  syntax must be no newer than ES2022: GeoCode's production build fails if any emitted script
  doesn't parse as ES2022.
- **Jest must be able to load it.** GeoCode's Jest setup transforms only the ESM packages it
  lists, so step 1 adds cc-map to that list. The package's `exports` map gives every entry point,
  including `/react`, a condition that Jest's resolver accepts, and the CSS entry must resolve
  through an app's existing style mock.
- **GeoCode's repository is public.** No ticket keys in code comments or committed docs.

## Decisions

| Decision | Choice | Alternatives considered |
|---|---|---|
| How to get off react-leaflet | A shared MIT library, cc-map, used by both apps | **Upgrade react-leaflet**: needs React 18 first and takes on the Hippocratic License. **Keep or fork react-leaflet 2** (MIT): keeps the JSX-layer model that causes GeoCode's re-render problems, and does nothing for CODAP. **A GeoCode-only wrapper**: CODAP would write the same code again. **A like-for-like replacement** with react-leaflet's component API: the shortest path, but it keeps the JSX-layer model and gives the apps nothing they don't have today. **Another map engine**: far more work, no benefit asked for |
| What cc-map's view state covers | Mirror only: center, zoom, bounds, size and the moving and zooming flags, live and settled | **Also take CODAP's `adjustMapView`** and its "has Leaflet finished?" tracking. Rejected for now because its timing heuristics exist to serve CODAP's undo coalescing. Revisit if GeoCode turns out to need the same tracking; it would move in as configuration |
| How much of Leaflet's map API cc-map wraps | The operations most clients of such a library would use: view changes, limits, conversions, interactions, panes, base map, pointer events | **Wrap nothing**: every app keeps calling Leaflet for routine work, so coupling isn't reduced. **Wrap everything**: a large API with no second user for most of it |
| Where shapes live | In the apps. GeoCode's map class owns its shape layers, and the two files that implement them are the only GeoCode code that imports the Leaflet library | **Keyed shape layers in cc-map**: GeoCode is the only app scheduled to use them, so the API would be designed around one app. Other Concord apps draw markers, polylines and polygons through react-leaflet and would be natural clients if they moved to cc-map, so GeoCode's layer code is written against cc-map's map object and can move later |
| A reusable overlay layer for canvases and elements an app draws over the map | Later extension, and the first one to build | **In the first version**: GeoCode doesn't need it, and adopting it changes how an app renders, which is separate work. Several Concord apps have each built their own, so it is the most widely shared need after the core |
| Base map definitions | cc-map ships Esri's oceans, topo and streets definitions (URL and attribution text) | **Each app keeps its own**: both apps use the same World Topo Map service, and the attribution text must match what the service reports |
| GeoCode's layers | Plain functions that take the map and the stores and return a dispose function | **React components that render nothing**: needs React to test, and invites reading component state during render |
| GeoCode's drawing tools | One tool manager that owns the active tool, dragging, cursor and pointer listeners | **Each tool manages itself**, as today: several owners of the same map state |

## Part 1: cc-map

### Package layout

- Repository: `concord-consortium/cc-map`, public, MIT.
- Entry points:
  - `@concord-consortium/cc-map`: the core. `CCMap`, `CCMapView`, the plain types and the Esri
    base map definitions. It doesn't import React.
  - `@concord-consortium/cc-map/react`: `CCMapHost`, `CCMapProvider` and `useCCMap`.
  - `@concord-consortium/cc-map/cc-map.css`: optional styles for the attribution control.
- Repository contents: source, Jest tests, a README with the API, and a small demo page for trying
  the host component and a map created outside it by hand.
- CI on each pull request: lint, type check, tests and build. Publishing to npm runs from a tagged
  release. Versions stay at 0.x until both apps have adopted it.

### Plain types

```ts
interface CCLatLng { lat: number; lng: number }
interface CCLatLngBounds { south: number; west: number; north: number; east: number }
interface CCPoint { x: number; y: number }
interface CCSize { width: number; height: number }
```

These are plain objects, not Leaflet's classes. Every cc-map method takes and returns them. cc-map
exports converters to and from Leaflet's types (`toLeafletLatLng`, `fromLeafletBounds` and so on)
for code that also uses the escape hatch.

### `CCMapView`: the observable view

A MobX object that clients read and never write.

| Property | Meaning |
|---|---|
| `isReady` | `false` until the Leaflet map has a view. Until then `center`, `zoom`, `bounds`, `size` and `settled` are `undefined`, and their types say so; the two flags are `false` |
| `center`, `zoom`, `bounds`, `size` | Live values. They update on every Leaflet `move`, `zoom` and `resize` event. Those fire continuously during a drag, a pinch and a `flyTo`, but only once, at the end, for an animated zoom from the wheel, the zoom buttons or a double-click |
| `isMoving`, `isZooming` | `isMoving` is `true` between Leaflet's `movestart` and `moveend`. `isZooming` is `true` from `zoomstart` until `zoomend` or `moveend`, whichever comes first: an interrupted `flyTo` fires `zoomstart` and never `zoomend` |
| `settled` | An object with `center`, `zoom`, `bounds` and `size`, as of the last time the map came to rest |

Rules for `settled`:

- It is replaced when Leaflet fires `moveend` or `resize`, and once when the map first has a view.
  Leaflet fires `moveend` after `zoomend`, and at the end of `setView`, `fitBounds` and `flyTo`, so
  this covers zooms and programmatic changes.
- It is replaced only if a value differs structurally from the current one. Between changes, both
  `settled` and each of its members keep their identity. A reaction or a React prop that depends on
  `settled.bounds` therefore does nothing while an unrelated store changes.
- `settled` changes only when Leaflet reports the map at rest. One gesture can still replace it
  more than once: each notch of a wheel zoom ends with its own `moveend`, and so does the
  correction Leaflet makes when a view lands outside the max bounds.
- After an interrupted `flyTo`, `settled.zoom` can be fractional.

GeoCode reads only `settled`. CODAP reads the live values and the flags. Code that reads the view
starts once `isReady` is `true`.

### `CCMap`: the map object

One class wraps a Leaflet map that already exists.

```ts
class CCMap {
  constructor(leafletMap: L.Map, options?: { ownsMap?: boolean; observeResize?: boolean })
  readonly view: CCMapView
  readonly leafletMap: L.Map          // escape hatch
  destroy(): void
}
```

`ownsMap` says who removes the Leaflet map.

- **Without it** (the default), the `CCMap` wraps a map that something else created and will
  remove. `destroy` leaves the Leaflet map usable: it removes cc-map's listeners and its base
  map, ends every suspension still held so that the interactions return to their base state, and
  clears the cursor and the touch setting it applied. A release function called after `destroy`
  does nothing. Panes that cc-map created stay in place, because Leaflet has no public way to
  remove a pane.
- **With `ownsMap: true`**, ownership passes to the `CCMap`: `destroy` does the same and then
  removes the Leaflet map. The host component uses this.

`observeResize` says who tells Leaflet that the container changed size. Leaflet notices only window
resizes on its own; it misses a container that changes size for any other reason, such as a
panel opening beside it, and then draws tiles for the old size.

- **Without it** (the default for the constructor), cc-map leaves this to the app, which calls
  `invalidateSize` when it resizes the container. Use this when the app already manages size
  changes, or when something else that created the map already does.
- **With `observeResize: true`**, cc-map watches the container with a ResizeObserver and calls
  `invalidateSize`, without animation, whenever its size changes. It ignores a size of zero, which
  is what a hidden container reports. `destroy` disconnects the observer.

Either way, `view.size` follows Leaflet's own `resize` event, so it is correct however the size
change reached Leaflet.

**View changes**

| Method | Notes |
|---|---|
| `setView(center, zoom?, { animate? })` | `zoom` defaults to the current zoom |
| `flyTo(center, zoom?, { duration? })` | |
| `fitBounds(bounds, { maxZoom?, padding?, animate? })` | |
| `setLimits({ maxBounds?, maxBoundsViscosity?, minZoom?, maxZoom? })` | A member set to `null` clears that limit; an absent member is left as it is. When the current view is outside a new limit, Leaflet moves the map itself, and for a zoom limit it does so with an animation that starts on a later frame. A caller that sets limits and a view together must allow for that; see GeoCode's `applyScenario` |
| `invalidateSize({ animate? })` | Tells Leaflet that its container changed size |

**Conversions**

| Method | Notes |
|---|---|
| `latLngToContainerPoint(latLng)`, `containerPointToLatLng(point)` | Relative to the map container |
| `latLngToLayerPoint(latLng)`, `layerPointToLatLng(point)` | Relative to Leaflet's layer origin, which is what anything positioned inside a pane needs. GeoCode's velocity arrow scale uses `latLngToLayerPoint` today |
| `metersPerPixel(at?: CCLatLng)` | The ground distance one horizontal pixel covers at that point, at the current zoom. Defaults to the map's center. It varies with latitude as well as zoom |
| `distance(a, b)` | Meters between two points, by Leaflet's calculation |

**Interactions**

```ts
type CCMapInteraction = "dragging" | "scrollWheelZoom" | "doubleClickZoom" | "touchZoom" | "boxZoom" | "keyboard"
setInteractions(state: Partial<Record<CCMapInteraction, boolean>>): void
suspendInteractions(which?: CCMapInteraction[], options?: { captureTouch?: boolean }): () => void
setCursor(cursor?: string): void
```

- The base state starts as whatever is enabled on the Leaflet map when the `CCMap` is constructed.
  `setInteractions` changes it. Enabling or disabling Leaflet's handlers directly while a `CCMap`
  wraps the map is not supported.
- `suspendInteractions` turns the named interactions off (all of them by default) and returns a
  function that ends the suspension. Suspensions are counted: an interaction is on only when its
  base state is on and nothing is suspending it. This replaces hand-paired `disable` and `enable`
  calls, which is where both apps' current code can leave the map in the wrong state.
- While any suspension made with `captureTouch` is active, cc-map sets `touch-action: none` on the
  map container. With dragging off, Leaflet's stylesheet otherwise lets the browser pan the page
  with one finger, which cancels the pointer events a drawing tool is following.
- `setCursor` sets the CSS cursor on the map container; no argument clears it. There is one
  cursor and the last call wins. It is independent of suspensions: ending one does not change
  the cursor.

**Panes**

```ts
ensurePane(name: string, options?: {
  after?: string; before?: string;    // an existing pane's name, such as "overlayPane"
  zIndex?: number;
  pointerEvents?: "none" | "auto";
}): HTMLElement
```

Returns the pane, creating it if needed. `after` and `before` place it in the DOM order relative to
another pane, which CODAP needs because its CSS gives every pane the same z-index. `zIndex` sets the
pane's z-index, which is how GeoCode orders its layers. Calling it again for an existing pane
returns that pane and applies any options given.

**Base map and attribution**

```ts
interface CCBaseMap {
  url: string;                 // tile URL template
  attribution?: string;        // HTML; the provider's credit text
  attributionPrefix?: string;  // HTML; added to the attribution control's prefix
  minZoom?: number; maxZoom?: number;
  pane?: string;
  options?: L.TileLayerOptions // anything else Leaflet's tile layer accepts, such as subdomains
}
setBaseMap(definition: CCBaseMap | null): void
```

- `setBaseMap` replaces the current base tile layer; `null` removes it.
- `options` is passed to Leaflet's tile layer unchanged. The named fields win where both are given.
- `attribution` goes on the tile layer, so Leaflet shows it in the attribution control.
- `attributionPrefix` goes in the control's prefix, after Leaflet's default prefix and separated
  from it the way Leaflet separates the prefix from the attributions. Leaflet doesn't export that
  separator, so cc-map carries its own copy. The original prefix is restored when the base map is
  removed or replaced. On a map with no attribution control, both fields are ignored. The credit
  goes in the prefix so that it stands apart from the provider's attribution text, which Leaflet
  joins to other layers' text with commas. This is CODAP's existing mechanism, moved here.
- cc-map exports `esriBaseMaps` with `oceans`, `topo` and `streets`, each a `CCBaseMap`
  with the URL, the attribution text the Esri service reports, and `attributionPrefix` set to the
  exact wording Esri requires, "Powered by Esri", linked to esri.com. The text is what CODAP uses
  today. GeoCode's base map is the same World Topo Map service as `topo`.
- `cc-map.css` shows the attribution as one truncated line that expands to the full text on hover
  or on keyboard or touch focus, and stretches Leaflet's bottom-right control area across the map
  so the line can use its width. This is CODAP's current styling. It is a separate import so that
  an app can leave it out.

**Events**

```ts
type CCMapPointerEventType = "click" | "dblclick" | "contextmenu" | "pointerdown" | "pointermove" | "pointerup"
interface CCMapPointerEvent { latLng: CCLatLng; containerPoint: CCPoint; originalEvent: Event;
                              cancelled?: boolean }
onPointerEvent(type: CCMapPointerEventType, handler: (event: CCMapPointerEvent) => void): () => void
```

Each `onPointerEvent` call returns a function that removes that listener. `destroy` removes any
that remain.

- `click`, `dblclick` and `contextmenu` are Leaflet's map events, with Leaflet's rules for when
  they fire.
- `pointerdown`, `pointermove` and `pointerup` come from DOM pointer events on the map container,
  because a Leaflet map listens only for mouse events. They cover mouse, pen and touch.
- **A `pointerdown` means a press the map itself should handle.** It is reported where Leaflet
  would deliver a mouse press to the map today:
  - Presses on the tiles and on paths (polygons, polylines, circles) are reported. Leaflet makes
    paths interactive by default and lets their presses through to the map, which is why GeoCode's
    tools can start a line on top of the tephra contours or the deformation triangles.
  - Presses on a marker or on a Leaflet control are not reported. Otherwise grabbing a tool's
    endpoint marker would also start a new line.
  - Presses outside Leaflet's map pane are not reported. That covers the host component's
    children, which sit over the map.
  - An app can exempt any other element by stopping the DOM `pointerdown` from propagating.
- **Following a press.** After a reported `pointerdown`, cc-map follows that pointer until it is
  released, wherever it goes, by capturing the pointer or listening on the document. It stops
  following on release and on `destroy`. If the browser cancels the pointer, as it can during a
  touch, cc-map reports a `pointerup` with `cancelled` set, so a tool always gets an end event.
- `pointermove` is reported only while a reported press is being followed. Hover moves are not
  reported.
- **No click after a drag.** With map dragging suspended, the browser follows a drag with a
  `click`, and Leaflet doesn't filter it out as it does after a map drag. cc-map does not report a
  `click` that ends a press which moved farther than Leaflet's own click tolerance.

### React: `CCMapHost`, `CCMapProvider`, `useCCMap`

```tsx
<CCMapHost
  className="..." style={...}
  options={{ center, zoom, minZoom, maxZoom, maxBounds, maxBoundsViscosity, zoomSnap,
             zoomControl, attributionControl, scrollWheelZoom, doubleClickZoom, ... }}
  baseMap={esriBaseMaps.topo}
  observeResize={true}
  onMap={(map: CCMap | null) => { ... }}
>
  {children}
</CCMapHost>
```

- It renders one `div`, creates a Leaflet map on it in an effect, wraps it in a `CCMap` that
  owns it, and destroys the `CCMap` in the effect's cleanup, which removes the Leaflet map. Under
  React 18 strict mode the effect runs twice; each run creates and destroys its own map. React
  does this only in development builds.
- Leaflet adds its own classes to that `div`. A change to `className` adds and removes only the
  names that changed, and never replaces the whole attribute.
- `options` are Leaflet map options and are read only when the map is created. Later changes go
  through the `CCMap`. react-leaflet 2 differs: it also applies its center, zoom, max bounds and
  interaction props whenever they change.
- `baseMap` is applied with `setBaseMap` when the map is created and whenever the prop's identity
  changes.
- `children` render once the map exists, as DOM children of the Leaflet container `div`, after
  Leaflet's own panes. This is the same DOM position react-leaflet gives them, which CODAP's
  overlays and stylesheets rely on.
- `CCMapHost` provides the `CCMap` to its children through context. `useCCMap()` returns it and
  throws outside a provider.
- `onMap` is called with the map after creation and with `null` before destruction, for code that
  lives outside the host's children. The host calls whichever function is in its latest props; a
  new function identity does not re-create the map.
- `observeResize` is passed to the `CCMap` and has the meaning given there. For `CCMapHost` it
  defaults to true; an app that manages size changes itself turns it off.
- `CCMapProvider` takes a `map` prop and provides it through the same context. An app uses it with
  a `CCMap` it constructed itself while something else still creates its map.

`CCMapHost` does not observe MobX state and has no dependency on mobx-react.

### Testing cc-map

- Jest with jsdom and the real Leaflet package. jsdom reports every element's size as zero, so
  the tests stub the container's client width and height; Leaflet then creates a map.
- jsdom has no ResizeObserver, no PointerEvent and no pointer capture. cc-map checks for each
  before using it, and skips resize observation where there is no ResizeObserver. The tests that
  cover those features install stubs. An app that mounts the host component in its own Jest tests
  needs nothing extra.
- `CCMapView`: live and settled values through `setView`, `fitBounds`, simulated move and zoom
  events and resize; identity of `settled` and its members across unrelated changes.
- `CCMap`: each method against the Leaflet map's resulting state; counted suspensions; pane
  order; base map replacement and prefix restoration; listener removal on dispose and on `destroy`;
  `destroy` leaves the Leaflet map usable by default and removes it with `ownsMap`.
- `CCMapHost`: children appear inside the Leaflet container after the map exists; unmount destroys
  the map; strict-mode double mount leaves one live map; the tests run against React 16.8,
  17, 18 and 19.

### Later extensions

These are not in the first version. The first version must not make them harder.

- **An overlay layer.** A canvas or element that lives in a Leaflet pane, moves with the map during
  a pan, is transformed during zoom animation, and calls back to redraw when the view settles. It
  is for clients that draw their own canvas or elements over the map and would otherwise have to
  reposition them on every move event. The first version already supplies what this builds on:
  panes in a set order, live view state and children in the map container. This is the extension
  to build first. A survey of Concord's repositories found four apps that have each written their
  own: CODAP, the hurricane model, the seismic explorer and dst. CODAP's and the hurricane
  model's are the ones to start from.
- **Hover.** `pointermove` reports only moves during a press. An app that needs the pointer's
  position while nothing is pressed, as the hurricane model does, listens on the Leaflet map for
  now.
- **React content in a map corner.** A component that renders its children inside a Leaflet
  control, so that they sit in a corner of the map and stack with Leaflet's own controls. The
  hurricane model has one.
- **Change-completion tracking.** CODAP's `adjustMapView` debounces and times out to decide when
  Leaflet has finished responding to a programmatic change. If a second client needs that, it moves
  into cc-map with its delays as configuration.
- **Shape layers.** GeoCode's keyed shape layers (below) could move into cc-map if another client
  wants them. The hurricane model, the seismic explorer and dst all draw markers, polylines or
  polygons through react-leaflet components today.

## Part 2: GeoCode's migration

### Where the code goes

| Path | Contents |
|---|---|
| `src/map/geocode-map.ts` | `GeoCodeMap`, GeoCode's map class. This and `shape-layer.ts` are the only GeoCode files that import the Leaflet library |
| `src/map/shape-layer.ts` | The keyed shape layer that `GeoCodeMap` hands out |
| `src/map/layers/` | One file per layer: tephra contours, Tephra markers, GPS stations, deformation |
| `src/map/tools/` | The tool manager and the four tools |
| `src/map/start-map.ts` | Starts the layers and the tool manager for a map and returns one dispose function |
| `src/components/map/map-component.tsx` | Still the React component for the map area. It shrinks at each step |

### `GeoCodeMap`

`GeoCodeMap` is constructed from a `CCMap` and adds what is specific to GeoCode.

- **Pass-throughs** for what GeoCode's layers and tools use: `view`, `flyTo`,
  `latLngToLayerPoint`, `latLngToContainerPoint`, `suspendInteractions`, `setCursor` and
  `onPointerEvent`. Layers and tools take a `GeoCodeMap`, never a `CCMap` or a Leaflet map.
- **`metersPerPixel()`** keeps GeoCode's own calculation: the ground distance along the bottom edge
  of the map, divided by the map's width in pixels. It is built on cc-map's `distance` and
  `containerPointToLatLng`. It does not use cc-map's `metersPerPixel`, which measures at the
  center and would change the length of the GPS arrows and anything else drawn to scale.
- **Coordinate types.** GeoCode uses cc-map's plain types (`CCLatLng`, `CCLatLngBounds`, `CCPoint`,
  `CCSize`) wherever it used Leaflet's, and defines none of its own. Files outside `src/map/`, such
  as the cross-section, import them as types only, so they pull in no library code.
- **`applyScenario({ center, zoom, limits })`** sets the view and limits for a unit's scenario,
  from step 6. It compares against the map's actual state, not against what it was last given,
  because the map can exist before the unit is known.
  - **Order.** Leaflet corrects the view itself whenever it is outside a limit, and for a zoom
    limit the correction is an animation that starts on a later frame, aimed at the center the
    map had when the limit was set. Setting new limits and then the view can therefore end with
    the map dragged back to the edge of its bounds. `applyScenario` avoids every correction:
    it lifts the old limits, sets the view without animation, and then applies the new limits,
    which the view already satisfies.
  - **Unverified.** This comes from reading Leaflet's source and has not been run in a browser.
    A Jest test with a fake map can't show the problem, so step 6 checks it by hand.
  - **Center.** In Tephra the center is the store's volcano position. It starts as the
    scenario's, and a program's volcano block can change it; the map follows, as it does today.
    In Seismic the center is the scenario's.
- **`layer(name)`** returns the shape layer of that name, creating its pane on first use. The names
  and their order are fixed in one table:

  | Order | Layer | Used by |
  |---|---|---|
  | 1 | `tephra` | Tephra contours |
  | 2 | `deformation` | Deformation triangles |
  | 3 | `gpsStations` | GPS stations other than the selected one |
  | 4 | `gpsSelected` | The selected GPS station |
  | 5 | `gpsArrows` | Velocity arrows |
  | 6 | `deformationLabels` | Deformation labels |
  | 7 | `markers` | Volcano, city, extra and sample markers |
  | 8 | `tools` | The active drawing tool |

  Each is a pane made with `ensurePane`, with z-indexes 310 to 380 in steps of ten, in the order
  above. That puts them above the base tiles and below Leaflet's tooltip and popup panes. Circle
  markers have no z-index offset in Leaflet, which is why the selected station has its own layer.

  The order is the one the map shows when a unit first opens: the arrows draw over the stations,
  and the deformation labels, which are markers, draw over both. Today the Seismic shapes share
  one pane and stack in the order they were added, so selecting a station redraws it over the
  arrows. The fixed order ends that.

  While react-leaflet still renders some layers (steps 2 to 5), the old and new panes coexist:
  - react-leaflet's own panes sit at z-index 0 (tiles), 2 (contours) and 3 (Tephra markers and
    tools). At step 2 the last of these moves to z-index 375, between `markers` and `tools`, so
    that the markers and tools still in it stay above the new contours.
  - In Seismic the tools not yet migrated draw in Leaflet's default overlay and marker panes, at
    400 and 600, which are already above every new pane.
- **`addScaleControl()`** adds Leaflet's scale control at the top left. cc-map has no scale control.
- **`destroy()`** clears its layers and controls.

### Shape layers

A shape layer holds a set of shapes keyed by id. A layer function describes everything it wants
drawn, and the shape layer works out what to add, change and remove.

```ts
interface ShapeLayer {
  set(shapes: ShapeSpec[]): void   // add new ids, update changed ones, remove ids not listed
  clear(): void
}

type ShapeSpec =
  | { id: string; kind: "marker"; position: CCLatLng; icon: IconSpec; popup?: string;
      draggable?: boolean; onDragStart?: () => void; onDrag?: (p: CCLatLng) => void;
      onDragEnd?: (p: CCLatLng) => void; onClick?: () => void }
  | { id: string; kind: "circle"; center: CCLatLng; radius: number; style: PathStyle; onClick?: () => void }
  | { id: string; kind: "polyline"; points: CCLatLng[]; style: PathStyle }
  | { id: string; kind: "polygon"; points: CCLatLng[]; style: PathStyle }
  | { id: string; kind: "area"; geometry: MultiPolygon; style: PathStyle }

type IconSpec =
  | { kind: "image"; url: string; size: CCSize; anchor?: CCPoint }
  | { kind: "div"; html: string; className?: string; size?: CCSize; anchor?: CCPoint }

interface PathStyle { stroke?: boolean; color?: string; weight?: number; opacity?: number;
                      fillColor?: string; fillOpacity?: number; interactive?: boolean }
```

- `circle` is a Leaflet circle marker: its radius is in pixels.
- `area` is GeoJSON multipolygon geometry, for the tephra contour bands.
- `interactive` defaults to Leaflet's default, `true`. Paths therefore keep Leaflet's
  `leaflet-interactive` class, which GeoCode's Cypress tests use to find the tephra. It has no
  effect on whether cc-map reports a press over the shape.
- **Order.** Shapes are drawn in the order of the array given to `set`, and a later `set` keeps
  the DOM in that order. The Cypress tests depend on it: see
  [Behavior to preserve](#behavior-to-preserve).
- **Updating.** `set` compares each spec with the one it last drew for that id and updates only what
  changed. Geometry and style changes update the existing Leaflet layer in place; nothing is
  removed and re-added unless its `kind` changes.
- **Dragging.** While the user is dragging a marker, `set` does not move that marker, even if the
  spec's position differs. The drag itself moves it; `onDrag` reports each position, and the store
  update it causes would otherwise fight the drag.
- **Icon changes during a drag.** The point and region markers show their coordinates in the icon's
  HTML, so the icon spec changes on every drag event. Leaflet's `setIcon` rebuilds the marker's
  drag handler, which ends a drag in progress. So when only a div icon's `html` or `className`
  changes, the shape layer patches the existing icon element in place and does not call `setIcon`.
  For `className` it adds and removes only the spec's own names, because Leaflet keeps its own
  classes on the same element. Any other icon change to a marker that is being dragged waits
  until the drag ends.
  Today's point and region tools get around the same problem by following the pointer with a map
  mousemove listener; that goes away.
- **Icons.** The shape layer builds Leaflet icons from `IconSpec` and caches them by content.
  The functions in `src/components/icons.ts` change from building Leaflet icons to returning
  `IconSpec` values, each in the step that moves the code using it, because a react-leaflet marker
  still needs a Leaflet icon: the volcano, marker, city and sample icons in step 3, the
  deformation label icon in step 4, and the tools' circle and lat/long icons in step 5. `divIcon`
  serves both the city markers and the ruler, so it keeps a form that returns a Leaflet icon until
  the second of steps 3 and 5 lands.
- **Data, not Leaflet options.** A click handler closes over whatever it needs, such as a station
  id. Nothing is passed through Leaflet layer options.

### Layers

Each layer is a function:

```ts
function startTephraContoursLayer(map: GeoCodeMap, stores: IStore): () => void
```

- It sets up one or more MobX reactions and returns a function that disposes them and clears what
  it drew.
- A reaction's data function reads exactly the inputs the layer depends on, and its effect computes
  specs and calls `set`. Use structural comparison on the inputs.
- Each reaction also runs once when the layer starts, with the stores as they are.
  `MapComponent` remounts whenever the user switches tabs, so a layer usually starts with an
  eruption, stations or a tool already in the stores. The same holds for the tool manager.
- A layer starts once `view.isReady` is true.
- The computation from inputs to specs is a separate pure function, exported for tests.
- A layer that applies to one unit reads the unit from the stores and draws nothing for the other.

The split into a pure function and a function that returns its own dispose follows LavaCoder's
`use-vent-markers.ts`. The keyed update is new: that hook removes and re-adds everything.

| Layer | Inputs | Draws |
|---|---|---|
| Tephra contours | Unit, has erupted, `view.settled.bounds`, volcano position, wind speed, wind direction, column height, mass | Seven `area` bands in `tephra` |
| Tephra markers | Unit, the store's volcano position and cities, the scenario's extra markers, sample locations | `marker`s in `markers`; city and extra markers have a popup with the name |
| GPS stations | Unit, visible stations, selected station, velocity arrow setting, `view.settled` | `circle`s in `gpsStations` and `gpsSelected`, arrow `polyline`s in `gpsArrows` |
| Deformation | Unit, the two render flags (deformation map, deformation labels), deformation model outputs, color method, `view.settled.zoom` | `polygon`s in `deformation` and label `marker`s in `deformationLabels` |

Specifics to preserve:

- **Tephra contours.** A 75 by 75 grid over the settled bounds, sampled at cell centers; d3
  `contours` at thresholds of 1000, 300, 100, 30, 10, 3 and 1 mm without smoothing; each band drawn
  with the next band's polygons added to it; the existing seven-color gradient, fill opacity 0.8,
  no stroke. Nothing is drawn before the eruption. All seven bands are in the array in threshold
  order, including any that are empty.
- **Tephra markers.** The volcano marker is first in the array. The volcano position and the
  cities come from the tephra store, where programs can change them; only the extra markers come
  from the scenario data.
- **GPS stations.** The existing colors, radius 7 and weight 2, or radius 9 and weight 3 with the
  darker stroke when selected. Arrow length is scaled from meters per pixel so that arrows keep a
  consistent length on screen, which makes the arrows depend on the whole settled view, not only
  its zoom.
- **Deformation.** Nothing is drawn unless one of the two render flags is on. The triangles and
  their colors need the deformation map flag; the labels need the labels flag.
- **Velocity arrow scale.** Today the GPS layer also renders a small legend, a bar labeled
  "25mm/year" whose pixel width is computed from the map. It is an HTML element, not a shape. It
  becomes a small React observer component, shown while velocity arrows are shown, that reads the
  settled view, `latLngToLayerPoint` and `metersPerPixel` from the `GeoCodeMap`. Today it is
  inside the Leaflet container, and its CSS offsets are measured from there. `MapComponent`
  keeps rendering it as a child of the map (react-leaflet's until step 6, then the host
  component's), so its position and style don't change.
- **Volcano popup.** The volcano marker's popup holds placeholder text today. Whether to keep it is
  an open product question; until it is answered, keep the marker and drop the popup.

### Tool manager and tools

```ts
function startToolManager(map: GeoCodeMap, stores: IStore): () => void

interface MapTool {
  activate(context: ToolContext): void
  deactivate(): void
}

interface ToolContext {
  map: GeoCodeMap
  stores: IStore
  layer: ShapeLayer                       // the tools layer
  holdMap(options?: { cursor?: string }): () => void
  onPointerEvent: GeoCodeMap["onPointerEvent"]   // the same call, tracked by the manager
}
```

- The manager runs one reaction over a single computed value, the active tool: ruler,
  cross-section, lat/long point, lat/long region or none, derived from the store's existing flags.
  The ruler and cross-section apply only in Tephra.
- On every change it deactivates the old tool, then activates the new one.
- **Holding the map.** A tool calls `holdMap` to suspend map dragging and, optionally, set a
  cursor. It returns a function that releases the hold and clears that cursor. A tool holds the
  map at most once at a time.
- **Pointer events.** A tool subscribes through the context's `onPointerEvent`, not the map's.
- **The manager owns all of it.** On deactivation it releases any hold the tool left, removes any
  pointer listener the tool left, clears the cursor and clears the `tools` layer. A tool can
  therefore never leave the map undraggable, the cursor changed or a listener attached.
- **When each tool holds the map,** as today:
  - The ruler and cross-section hold it for as long as they are active.
  - The point and region tools hold it, with the crosshair cursor, until the point or rectangle
    has been placed. They then release it, so the user can pan with the tool still on and the
    markers still draggable. Dragging a marker holds the map again for the length of the drag.
- A tool draws by calling `set` on the `tools` layer from a reaction over its own coordinates.
  The point and region tools' reactions also read `view.settled`: each label flips to stay inside
  the map, which depends on the view's bounds and on `latLngToContainerPoint`.
- Endpoint markers are `marker` specs with `draggable` and `onDrag`, which write the new position
  to wherever that tool's coordinates live. Today the ruler's and cross-section's drag handlers
  never run, because they are registered under an event name Leaflet doesn't fire; this design
  replaces them.
- **Where coordinates live.** The cross-section, point and region coordinates stay in the tephra
  simulation store. The cross-section chart reads the first, and the store's own actions for
  starting a point or a region clear the others. The ruler's point moves from React component
  state to an observable inside the ruler tool.
- **Touch.** Mouse behavior is the requirement. Touch should work as a bonus, and must not get
  worse than it is today.
  - *Today, from reading the code and not yet tried on a device:* the tools register touch event
    names on the Leaflet map, which never reports them (see cc-map's Events), so drawing by
    dragging a finger doesn't work. Two things probably do work, because
    browsers send mouse events after a tap and Leaflet's marker dragging handles touch itself:
    placing a point with a tap, and dragging an endpoint marker.
  - *Before step 5,* try each tool on master with touch (a device, or the browser's touch
    emulation) and record what works. That record is the baseline.
  - *In step 5,* `holdMap` suspends dragging with `captureTouch`, and tools follow cc-map's pointer
    events, so drawing by touch should start to work. Everything in the baseline must still work.
    Record any gaps that remain; they don't block the step.
- **A stray write to drop.** `MapComponent`'s map click handler runs while the region tool is
  active, but it writes the cross-section's first point, not the region's; the region tool sets
  its own first point on pointer down. Remove the handler and don't carry the write over. Check
  in step 5 that the cross-section isn't affected by using the region tool.

### `MapComponent` during and after the migration

**Steps 1 to 5.** react-leaflet 2 still renders the map. In `componentDidMount`, `MapComponent`
wraps its Leaflet map in a `CCMap` that doesn't own it, builds a `GeoCodeMap`, and calls
`startMap`, which starts whichever layers and tools have been migrated so far.
`componentWillUnmount` disposes them, then the `GeoCodeMap`, then the `CCMap`. The layers and tools
not yet migrated stay as react-leaflet children.

`MapComponent` is a MobX observer. In place of the two `forceUpdate` calls, its render reads
`geoMap.view.settled`, so it re-renders when the map comes to rest. The react-leaflet children that
remain still need that re-render to pick up new bounds and zoom. `MapComponent` holds the
`GeoCodeMap` in an observable field, so the first render after mount sees it.

**Step 6.** `MapComponent` renders `CCMapHost` in place of react-leaflet's map, with the class name
`map`, which GeoCode's CSS and Cypress tests select, and with Leaflet options equal to today's
props: scroll-wheel and double-click zoom on, zoom and attribution controls on, max-bounds
viscosity 1, ease linearity 0.35.

- When `onMap` delivers the map, `MapComponent` builds the `GeoCodeMap`, calls `startMap`, starts
  a reaction that calls `applyScenario` (over the unit, the scenario and, in Tephra, the store's
  volcano position), sets the base map to `esriBaseMaps.topo` and adds the scale control.
- When `onMap` delivers `null`, it disposes that reaction and `startMap`, destroys the
  `GeoCodeMap` and clears its observable field. The host then destroys the map.
- It imports `cc-map.css`. Check that the attribution line doesn't collide with the tool buttons
  at the bottom right of the map.

**Leaflet's stylesheet.** `MapComponent` keeps importing `leaflet/dist/leaflet.css` at every step.

**The ESLint rule.** From step 1, `no-restricted-imports` forbids importing the `leaflet` and
`react-leaflet` modules, with an explicit list of files still allowed. It names the modules
exactly, so the stylesheet import above is not caught. Each step removes its files from the
list. After step 6 the only exceptions are `src/map/geocode-map.ts` and `src/map/shape-layer.ts`.

### Steps

Each step is its own pull request and leaves the app working.

| Step | Adds | Removes | Check by hand |
|---|---|---|---|
| 0 | Nothing. Independent of the rest | The unused leaflet-kmz import and dependency | Seismic deformation still displays |
| 1 | The cc-map dependency, with its entry in Jest's list of ESM packages; `GeoCodeMap`, the shape layer, `startMap`, the ESLint rule; `MapComponent` wraps its map in a `CCMap`; cc-map's plain types in `coordinateSpaceConversion.ts` | The two `forceUpdate` calls; `getMapScale` and `getScreenPointFromLatLng` in favor of the map class; the leftovers listed under [Left to the builder](#left-to-the-builder) | Both units open, pan and zoom as before; the scale control tracks the map; Seismic opens correctly from the `unit` URL parameter |
| 2 | The tephra contours layer and its pure contour function | `MapTephraThicknessLayer` | Contours match before and after for the same eruption; markers and tools still draw over the contours; count recalculations during a cross-section drag, before and after |
| 3 | The Tephra markers layer; its icon functions return icon specs | Inline marker JSX in `MapComponent` | Markers, icons and name popups |
| 4 | The GPS stations and deformation layers; the deformation label icon returns an icon spec | Their two react-leaflet components | Station selection and stacking; arrows across zooms; deformation labels update on zoom after switching units several times |
| 5 | The tool manager and four tools; their icon functions return icon specs | The four draw-layer components; `MapComponent`'s dragging prop and region click handler; the Cypress helper that draws a cross-section with mouse events, which nothing calls | Each tool draws, including a cross-section and a ruler line started on top of the tephra, and a point and a region placed over the Seismic deformation triangles; the map doesn't pan while drawing and pans again afterward; endpoint dragging updates lines and measurements |
| 6 | `CCMapHost`, `applyScenario`, base map with attribution, scale control | react-leaflet and its types; the remaining ESLint exceptions; the `dependencies-notes.md` entries | Everything above, plus attribution and re-centering; after switching units in either direction, the map is centered on the new scenario with that scenario's zoom limits, including a switch from Seismic to Tephra made while zoomed in past Tephra's maximum (zoom 11 or 12) |

Steps 3 and 4 may share a pull request. Step 5 needs only step 1, so it can land before or after
steps 2 to 4.

### Problems the migration fixes

All found by reading the code; none has been measured.

| Problem today | Fixed in | How |
|---|---|---|
| After an eruption, every mousemove while a cross-section, lat/long point or region is dragged makes the tephra layer recompute 5,625 grid values and rebuild every contour band | Step 2 | The contours react only to their own inputs, and `settled.bounds` keeps its identity between moves |
| `MapComponent` itself re-renders on each of those mousemoves | Step 5 | It no longer reads the tools' coordinates once the draw-layer components are gone |
| The ruler's and cross-section's drag handlers never run | Step 5 | Draggable marker specs with `onDrag` |
| The deformation layer adds a zoom listener that is never removed | Step 4 | It reacts to `view.settled.zoom` |
| The GPS layer calls back into the map component during its own render | Step 4 | It reads the map class |
| Dragging, cursor and pointer listeners have several owners | Step 5 | The tool manager |
| GeoCode shows no attribution for its base map | Step 6 | `esriBaseMaps.topo` |
| Switching from Seismic to Tephra leaves the map at the edge of its bounds | Step 6 | `applyScenario` sets the limits and the view so that Leaflet has nothing to correct |
| A map keeps the zoom limits of the unit it was created in | Step 6 | `applyScenario` sets the zoom limits on every unit change |

Step 1 alone isn't expected to change how fast the map feels. The contours must recompute when the
view changes, whether a `forceUpdate` or the observable view triggers it.

Other intended changes, each explained where it is specified:

- The volcano marker loses its placeholder popup (Layers).
- A map click in region mode no longer writes the cross-section's first point (Tool manager and
  tools).
- The Seismic shapes keep one stacking order (`GeoCodeMap`).
- Drawing by touch may start to work (Tool manager and tools).

### Behavior to preserve

- **The map can exist before the unit is known.** With `unit=Seismic` in the URL, the map must open
  on the western US at zoom 6.
- **Never read another component's state during an observer's render.** mobx-react forbids it.
- **Two quirks stay until step 6, and are fixed there.** Both come from how react-leaflet 2 applies
  props, so steps 1 to 5 leave them alone:
  - Switching from Seismic back to Tephra leaves the map at the edge of its bounds, not on the
    volcano. react-leaflet applies the view and the max bounds as separate updates, and Leaflet
    corrects the view against whichever bounds are in force at each one. A switch between two
    Tephra scenarios with different bounds can probably show it too.
  - A map keeps the zoom limits of the scenario it was created with, because react-leaflet reads
    them only at creation. Most Tephra scenarios allow zoom 6 to 10, and the Seismic scenario
    allows 6 to 12.

  `applyScenario` fixes both: after a switch the map is centered on the new scenario at its
  initial zoom, within that scenario's limits.
- **Check the cross-section in a production build.** The development build of @pixi/react crashes
  under React 17 when the cross-section chart mounts, which predates this work.
- **Leaflet's DOM, class names and drawing order.** `cypress/support/elements/Map.js` and
  `ConditionsTab.js` select Leaflet elements, and `src/css/map-component.css` styles them. Two
  specs go further:
  - They find the tephra by Leaflet's `leaflet-interactive` class and compare the path data of
    the last such path. So the contour bands stay interactive, all seven are added in threshold
    order even when empty, and the contour function's output must not change.
  - They take the first marker image to be the volcano. So the volcano marker is added first.

### Testing GeoCode's side

- **Pure functions** (contours, marker specs, station specs, arrow geometry, deformation specs):
  Jest, inputs to specs, no map.
- **Shape layer:** Jest with a real Leaflet map in jsdom. Add, update in place, remove, kind change,
  icon caching, and no position update for a marker mid-drag.
- **Layers:** Jest with a fake `GeoCodeMap` whose shape layers record `set` calls. Change one input
  and assert one recalculation; change an unrelated store value and assert none; start a layer
  with its inputs already set and assert that it draws.
- **Tool manager:** Jest with the fake map. Switching tools releases the previous tool's hold and
  pointer listeners; deactivating restores dragging and the cursor; starting with a tool already
  selected activates it.
- **Cypress:** the existing specs must pass at every step, run against a dev server started for the
  purpose.
- **By hand:** the checks in the Steps table, in both the Tephra and Seismic units.

## Left to the builder

- cc-map's build tool and repository scaffolding, within the constraints above.
- Method names and option shapes where this document gives a sketch, as long as the listed
  capabilities are all present and plain types are used throughout.
- How `GeoCodeMap` and the fake used in tests share an interface.
- How much of the switch to cc-map's plain types in `icons.ts` and the pixi cross-section lands in
  step 1, beyond `coordinateSpaceConversion.ts`, versus the step that moves the code using them.
- Leftovers in `MapComponent` that nothing uses, to remove in step 1. Confirm each with a search
  first:
  - The tephra simulation store's viewport zoom and center, and the writes to them on drag end and
    zoom end. Nothing reads them.
  - The `handleDragEnter`, `handleDragMove` and `handleDragExit` methods. Nothing attaches them.
  - The hover-coordinates ref and the mousemove listener that fills it.
- The crosshair class that the point tool puts on the map container, and its CSS rule, go in
  step 5, when `holdMap` sets the cursor. The same class name on the point icon's content stays.

## Open questions

- **Volcano popup.** Keep it with real content, or leave it removed?
- **Timing in cc-map.** Revisit after step 6 and after CODAP's migration: did either app need
  change-completion tracking that the other could share?
