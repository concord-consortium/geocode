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
|typescript                         |6.0.3   |7.0.2   |typescript-eslint supports only < 6.1. tsconfig keeps the TS 5 defaults `strict: false` and `noUncheckedSideEffectImports: false`, and maps `react-dat-gui` to its declarations via `paths` (its `exports` has no `types`).       |

## Runtime Dependencies

|Dependency          |Current     |Latest  |Notes                                                                                     |
|--------------------|------------|--------|------------------------------------------------------------------------------------------|
|@pixi/react         |7.1.2       |9.0.0   |Requires pixi.js v8, React 19, and non-trivial migration                                  |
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
  - It removes all of a removed imagery layer's tile imagery, not just the first run of it. A layer created with `ImageryLayer.fromProviderAsync` gets real tile imagery appended when its provider becomes ready, after that of any layer added since, so its entries can be split. Cesium stops at the first split and leaves the rest pointing at the removed layer, which throws "This object was destroyed" once the layer is destroyed. LavaCoder's lava overlay adds and destroys such layers throughout an eruption, and on slow machines this broke the map mid-eruption ([CesiumGS/cesium#14192](https://github.com/CesiumGS/cesium/issues/14192), still open).
- **`react-dat-gui`:** fixes the label width of checkbox (`DatBoolean`) controls at 80%, for the authoring menu. It also replaces the package's one use of `lodash.set`, which has an unfixed high-severity prototype-pollution advisory, with a small function that handles GeoCode's dotted paths and refuses prototype keys. The `overrides` entry in `package.json` then installs `lodash` in place of `lodash.set`, so the vulnerable package isn't installed; nothing imports it.

## Accepted Audit Advisories

Advisories `npm audit` reports that we have decided not to fix, and why.

- **`loader-utils` (critical, prototype pollution) and `json5` (high, prototype pollution), via `dsv-loader`.** `dsv-loader` 2.0.0, its latest release (2022), depends on `loader-utils` 0.2.17, which pulls in `json5` 0.5.1; npm counts both `dsv-loader` and `loader-utils` as critical. No `dsv-loader` release fixes this. It runs only at build time, when webpack turns the CSV data files (the GPS station positions and the Cerro Negro wind data) into modules, so nothing from it reaches the browser, and its inputs are GeoCode's own checked-in files. Loading the GPS data on demand and parsing the wind CSV at runtime (for example with `d3-dsv`, already installed through `d3`) would let us remove it.
- **`glob` and `minimatch` (moderate), via Jest.** Every Jest 30 release depends on a `glob` older than the patched 14.0.6, through `jest-config` and the coverage chain (`babel-plugin-istanbul`, then `test-exclude`), so npm flags about 16 Jest packages. Pinning Jest to 30.4 doesn't help: its older chain uses `glob` 7, which is also in the affected range. The advisories involve `ignore` patterns, AbortSignal timeouts and pattern-matching DoS while Jest scans the test files on a developer's machine; nothing reaches the browser. They should clear when Jest moves to `glob` 14.
