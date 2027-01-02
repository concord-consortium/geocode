# Dependencies Notes

Notes on dependencies, particularly reasons for not updating to their latest versions.

## Development Dependencies

|Dependency                         |Current |Latest  |Notes                                                                                                                                                                                                                             |
|-----------------------------------|--------|--------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
|@eslint/js                         |9.39.5  |10.0.1  |Held with eslint at v9.                                                                                                                                                                                                           |
|@testing-library/react             |12.1.5  |16.3.3  |React 18/19                                                                                                                                                                                                                       |
|@types/react                       |17.0.94 |19.3.3  |React 18/19                                                                                                                                                                                                                       |
|@types/react-dom                   |17.0.26 |19.3.0  |React 18/19                                                                                                                                                                                                                       |
|@types/react-leaflet               |2.8.3   |N/A     |Newer versions of react-leaflet include their own types                                                                                                                                                                           |
|@types/styled-components           |5.1.34  |N/A     |Newer versions of styled-components include their own types                                                                                                                                                                       |
|eslint                             |9.39.5  |10.16.0 |ESLint 9 is end-of-life, but v10 is blocked: eslint-plugin-react 7.37.5 crashes under v10 (fix in open PRs, e.g. jsx-eslint/eslint-plugin-react#4022). Otherwise v10 is a small upgrade: 5 `no-useless-assignment` errors to fix. |
|eslint-plugin-cypress              |6.4.4   |7.2.1   |v7 requires eslint 10.                                                                                                                                                                                                            |
|eslint-plugin-react-hooks          |7.1.1   |7.1.1   |Only `rules-of-hooks` and `exhaustive-deps` are enabled; the React Compiler rules in its recommended config are off until a React 18+ upgrade.                                                                                    |
|espree                             |10.4.0  |11.2.0  |Kept at the version eslint 9 uses. It parses the inlined Rollbar config as ES5 (see eslint.config.mjs).                                                                                                                           |
|typescript                         |6.0.3   |7.0.2   |typescript-eslint supports only < 6.1. tsconfig keeps the TS 5 defaults `strict: false` and `noUncheckedSideEffectImports: false`, and maps `react-dat-gui` to its declarations via `paths` (its `exports` has no `types`).       |

## Runtime Dependencies

|Dependency          |Current     |Latest  |Notes                                                                                     |
|--------------------|------------|--------|------------------------------------------------------------------------------------------|
|@pixi/react         |7.1.2       |9.0.0   |Requires pixi.js v8, React 19, and non-trivial migration. Patched (see below).            |
|blockly             |12.5.1      |13.5.1  |v13 is an accessibility upgrade (keyboard, screen reader) that needs a product decision.  |
|js-interpreter      |1.4.6       |6.0.2   |GeoCode's interpreter bridge uses v1.4's internal value format; v2+ needs it rewritten.    |
|mobx                |6.16.1      |7.1.8   |v7 requires mobx-react 10 (React 18+) and drops legacy decorators (BlocklyController).    |
|mobx-react          |9.2.2       |10.0.4  |v10 requires React 18+ and mobx 7.                                                        |
|mobx-state-tree     |7.4.0       |9.0.4   |v8 and later require mobx 7.                                                              |
|pixi.js             |7.4.3       |8.23.0  |v8 requires non-trivial migration                                                         |
|react               |17.0.2      |19.3.1  |React 18/19                                                                               |
|react-dat-gui       |4.1.1       |4.1.1   |Unmaintained since 2022. Patched to drop its lodash.set dependency (see below).           |
|react-dom           |17.0.2      |19.3.1  |React 18/19                                                                               |
|react-leaflet       |2.8.0       |5.0.0   |v3 requires non-trivial migration; newer versions require React 18/19.                    |
|react-tabs          |4.3.0       |6.1.3   |React 18/19                                                                               |
|styled-components   |5.3.11      |6.7.0   |v6 requires non-trivial migration; maintenance mode (no active development) as of 1/2025. |

## Patched Dependencies

`patch-package` applies the patches in `patches/` on `npm install`. If a patch stops applying after an upgrade, `npm install` reports it; check whether the upgrade fixed the problem before updating or removing the patch.

- **`@cesium/engine`:** makes two fixes. Drop each part once a Cesium release fixes it.
  - It clears a terrain tile's cached ground heights when the vertical exaggeration changes. Without it, entities clamped to the ground, such as LavaCoder's flags, keep the heights for the old exaggeration ([CesiumGS/cesium#13260](https://github.com/CesiumGS/cesium/issues/13260), still open).
  - It removes all of a removed imagery layer's tile imagery. A layer that becomes ready after another was added has its tile imagery split until the next frame, and Cesium removes only the first run, leaving the rest to throw "This object was destroyed" when they run. LavaCoder's lava overlay adds and destroys such layers throughout an eruption ([CesiumGS/cesium#14192](https://github.com/CesiumGS/cesium/issues/14192), still open).
- **`@pixi/react`:** lets its development bundle run on React 17. That bundle includes React 18's reconciler, which reads `ReactCurrentActQueue` from React's shared internals. React 17 has no such field, so mounting or unmounting a `Stage` threw and blanked the page: turning on the tephra cross-section did this in a development build. The patch supplies an empty queue when the field is missing. The production bundle never reads it, so deployed builds were not affected. Drop the patch when React is 18 or later, or when `@pixi/react` is upgraded.
- **`react-dat-gui`:** fixes the label width of checkbox (`DatBoolean`) controls at 80%, for the authoring menu. It also replaces the package's one use of `lodash.set`, which has an unfixed high-severity prototype-pollution advisory, with a small function that handles GeoCode's dotted paths and refuses prototype keys. The `overrides` entry in `package.json` then installs `lodash` in place of `lodash.set`, so the vulnerable package isn't installed; nothing imports it.

## Accepted Audit Advisories

Advisories `npm audit` reports that we have decided not to fix, and why.

- **`glob` and `minimatch` (moderate), via Jest and `nyc`.** Every Jest 30 release depends on a `glob` older than the patched 14.0.6, through `jest-config` and the coverage chain (`babel-plugin-istanbul`, then `test-exclude`), so npm flags about 16 Jest packages. Pinning Jest to 30.4 doesn't help: its older chain uses `glob` 7, which is also in the affected range. The advisories involve `ignore` patterns, AbortSignal timeouts and pattern-matching DoS while Jest scans the test files on a developer's machine; nothing reaches the browser. They should clear when Jest moves to `glob` 14. `@cypress/code-coverage` is flagged for the same reason: it depends on `nyc` 18, which uses an affected `glob` directly and through `test-exclude`. That chain runs only when Cypress collects coverage.
- **`css-what` and `domutils` (moderate and high), via `@svgr/webpack` and `html-webpack-plugin`.** The fixes are in `css-what` 8.1 and `domutils` 4.1, but `svgo` 3 and `renderkid` 3 depend on `css-select` 4 and 5, which accept only `css-what` 6 and `domutils` 2 or 3. Both chains run during the build, on our own SVGs and on webpack's error output; nothing reaches the browser. They should clear when `svgo` and `renderkid` move to a patched `css-select`.
- **`parse5` (high), via `jsdom`.** `jsdom` 26 requires `parse5` 7, and the fix is in 8.1.1. Blockly loads `jsdom` only from its Node entry point and Jest uses it for the test environment, so the browser bundle contains neither package. It should clear when Blockly and `jest-environment-jsdom` move to a `jsdom` that uses `parse5` 8.
