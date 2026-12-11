# Dependencies Notes

Notes on dependencies, particularly reasons for not updating to their latest versions.

## Development Dependencies

|Dependency                         |Current |Latest  |Notes                                                                                                                                                                                                                             |
|-----------------------------------|--------|--------|----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------|
|@eslint/js                         |9.39.5  |10.0.1  |Held with eslint at v9.                                                                                                                                                                                                           |
|@simonsmith/cypress-image-snapshot |9.1.0   |11.0.0  |v11 requires cypress 15.10+; held with cypress.                                                                                                                                                                                   |
|@testing-library/react             |12.1.5  |16.3.3  |React 18/19                                                                                                                                                                                                                       |
|@types/react                       |17.0.94 |19.3.3  |React 18/19                                                                                                                                                                                                                       |
|@types/react-dom                   |17.0.26 |19.3.0  |React 18/19                                                                                                                                                                                                                       |
|@types/react-leaflet               |2.8.3   |N/A     |Newer versions of react-leaflet include their own types                                                                                                                                                                           |
|@types/styled-components           |5.1.34  |N/A     |Newer versions of styled-components include their own types                                                                                                                                                                       |
|cypress                            |11.2.0  |16.5.1  |v12 errors -- some related to `isolatedModules` setting, but not all. Upgrading to v16 (with cypress-image-snapshot 11) is a candidate story.                                                                                     |
|eslint                             |9.39.5  |10.16.0 |ESLint 9 is end-of-life, but v10 is blocked: eslint-plugin-react 7.37.5 crashes under v10 (fix in open PRs, e.g. jsx-eslint/eslint-plugin-react#4022). Otherwise v10 is a small upgrade: 5 `no-useless-assignment` errors to fix. |
|eslint-plugin-cypress              |6.4.4   |7.2.1   |v7 requires eslint 10.                                                                                                                                                                                                            |
|eslint-plugin-react-hooks          |7.1.1   |7.1.1   |Only `rules-of-hooks` and `exhaustive-deps` are enabled; the React Compiler rules in its recommended config are off until a React 18+ upgrade.                                                                                    |
|typescript                         |6.0.3   |7.0.2   |typescript-eslint supports only < 6.1. tsconfig keeps the TS 5 defaults `strict: false` and `noUncheckedSideEffectImports: false`, and maps `react-dat-gui` to its declarations via `paths` (its `exports` has no `types`).       |

## Runtime Dependencies

|Dependency          |Current     |Latest  |Notes                                                                                     |
|--------------------|------------|--------|------------------------------------------------------------------------------------------|
|@cesium/engine      |17.0.0      |26.7.0  |Large API migration across nine majors; deferred to its own story.                        |
|@pixi/react         |7.1.2       |9.0.0   |Requires pixi.js v8, React 19, and non-trivial migration                                  |
|blockly             |12.5.1      |13.5.1  |v13 is an accessibility upgrade (keyboard, screen reader) that needs a product decision.  |
|color               |4.2.3       |5.0.3   |Compilation errors with v5                                                                |
|js-interpreter      |1.4.6       |6.0.2   |v1.4.6 is deprecated; cypress test failures or compilation errors with newer versions.    |
|mobx                |6.16.1      |7.1.8   |v7 requires mobx-react 10 (React 18+) and drops legacy decorators (BlocklyController).    |
|mobx-react          |9.2.2       |10.0.4  |v10 requires React 18+ and mobx 7.                                                        |
|mobx-state-tree     |7.4.0       |9.0.4   |v8 and later require mobx 7.                                                              |
|pixi.js             |7.4.3       |8.23.0  |v8 requires non-trivial migration                                                         |
|react               |17.0.2      |19.3.1  |React 18/19                                                                               |
|react-dat-gui       |4.1.1       |4.1.1   |Unmaintained since 2022; its lodash.set advisory is an accepted risk (see below).         |
|react-dom           |17.0.2      |19.3.1  |React 18/19                                                                               |
|react-leaflet       |2.8.0       |5.0.0   |v3 requires non-trivial migration; newer versions require React 18/19.                    |
|react-tabs          |4.3.0       |6.1.3   |React 18/19                                                                               |
|styled-components   |5.3.11      |6.7.0   |v6 requires non-trivial migration; maintenance mode (no active development) as of 1/2025. |

## Accepted Audit Advisories

Advisories `npm audit` reports that we have decided not to fix, and why.

- **`lodash.set` (high, prototype pollution), via `react-dat-gui`.** `lodash.set` is no longer maintained and has no patched release; the fix exists only in `lodash` itself. The `react-dat-gui-x` fork depends on the same package. GeoCode uses react-dat-gui only in the authoring menu (`src/components/authoring-menu.tsx`), where every path passed to `set` comes from a constant in GeoCode's own code, so an attacker has no way to supply one. Replacing the authoring menu's controls (e.g. with `lil-gui`) would remove it.
- **`glob` and `minimatch` (moderate), via Jest.** Every Jest 30 release depends on a `glob` older than the patched 14.0.6, through `jest-config` and the coverage chain (`babel-plugin-istanbul`, then `test-exclude`), so npm flags about 16 Jest packages. Pinning Jest to 30.4 doesn't help: its older chain uses `glob` 7, which is also in the affected range. The advisories involve `ignore` patterns, AbortSignal timeouts and pattern-matching DoS while Jest scans the test files on a developer's machine; nothing reaches the browser. They should clear when Jest moves to `glob` 14.
