# CLAUDE.md

Notes for Claude Code and other coding agents working in this repository. The [README](README.md) has the full
developer documentation; this file covers what is easy to miss.

## LavaCoder's Bing imagery is metered: test with the Terrain map type

LavaCoder's "Terrain with Labels" map type shows Bing aerial imagery through Cesium Ion. That imagery
counts against Ion's session quota, and every page load uses a session. Every map type also streams
Cesium World Terrain from Ion, which counts toward Ion's data-streaming quota (GB transferred), a much
less restrictive limit. Beyond that:
- **Terrain:** the default, and what users see. It uses Vivid tiles we host ourselves (see the README's
  Satellite imagery section), so it adds no Ion use.
- **Street:** OpenStreetMap.

When testing LavaCoder, stay in Terrain. Don't switch to Terrain with Labels unless the change is about
that map type. If it is, check it in as few loads as possible.

## Commands

- `npm start` starts the webpack dev server.
- `npm run build` lints, builds for production and then runs `check:bundle-syntax`. That check fails if
  any emitted script doesn't parse as ES2022, the syntax level GeoCode supports. The CI deploy runs
  `npm run build`, so a failing check stops the upload. ts-loader type-checks during the build.
- `npx tsc --noEmit -p .` is a quicker type check on its own.
- `npm test` runs Jest. `npm run test:cypress` runs every Cypress spec in `cypress/e2e` against the
  local dev server. `test:cypress:smoke` runs just `cypress/e2e/smoke`.
- Node version: `.nvmrc`.

## Testing notes

- **Run Cypress against a server you started.** A dev server already on the default port may be stale,
  serving code from before your changes. To be sure, start your own server on another port and point
  Cypress at it with `CYPRESS_baseUrl=http://localhost:<port>/`.
- **Specs share state.** Cypress `testIsolation` is off, because the specs rely on state carried from one
  test to the next within a spec.
- **One Blockly rejection is ignored.** `cypress/support/e2e.js` ignores the rejected fetch of Blockly's
  workspace sounds when a test navigates away mid-load. Don't broaden that handler.
- **Getting to Model options.** The `unit` URL parameter selects a unit but hides the Model options menu.
  To switch units, toolboxes or starter programs through the menu, load the app without `unit`.

## Code map

- **Units:** Tephra, Seismic and LavaCoder. Model options (or the `unit` URL parameter) chooses the unit.
- **Blockly blocks:** `src/blockly-blocks`. Toolboxes and starter programs are in `src/assets/blockly-authoring`.
  - Programs run in js-interpreter through `src/blockly/interpreter.ts`.
  - That bridge depends on js-interpreter 1.4's internal value format, which is why js-interpreter is held at 1.4.
- **Stores:** MobX-State-Tree, in `src/stores`.
- **LavaCoder:** hooks in `src/hooks/lava-coder`, components in `src/components/lava-coder`.
  - `docs/lavacoder/camera-principles.md` says why the camera zooms, tilts and turns the way it does. Read it
    before changing the camera.
  - Cesium's math, geometry and utility classes (`Cartesian3`, `Color`, `Math`, ...) are imported from
    `@cesium/core`. Everything else comes from `@cesium/engine`, whose copies of the core classes are deprecated.
- **Seismic deformation:** `src/deformation.ts`, using mathjs.
- **Error reporting:** Rollbar, in `src/utilities/rollbar`. `rollbar-config.js` is inlined into `src/index.html` by
  webpack and runs before the bundle, so it uses ES5 syntax only. The README's Error reporting section has the rest.

## Dependencies

- `dependencies-notes.md` records why each held dependency isn't on its latest version, plus the audit
  advisories we accept. Update it whenever you change a dependency or a hold.
- `patches/` holds patch-package patches, applied on `postinstall`.
- `tsconfig.json` uses `module: esnext` with `moduleResolution: bundler`. Webpack can't tree-shake
  CommonJS output, so don't switch it back.

## Conventions

- Commit subjects end with the ticket key in brackets, e.g. `[GEOCODE-123]`.
- This repository is public. Keep ticket keys and internal details out of code comments and committed docs
  (commit messages and PR descriptions are fine).
