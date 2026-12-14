import React from "react";
import AuthoringMenu from "./authoring-menu";
import { getAuthorableSettings, IStoreish } from "../stores/stores";
import { uiStore } from "../stores/ui-store";

// The stores import ES-module-only packages and the seismic station data, which Jest can't load.
// The menu needs none of them.
jest.mock("@cesium/core", () => ({}));
jest.mock("@cesium/engine", () => ({}));
jest.mock("delaunator", () => ({}));
jest.mock("d3", () => ({}));
jest.mock("../stores/data-sets", () => ({}));
jest.mock("../utilities/unavco-data", () => ({ parseOfflineUNAVCOData: () => [] }));

// collects the path of every control in a rendered element tree
function controlPaths(node: React.ReactNode): string[] {
  if (Array.isArray(node)) return node.flatMap(controlPaths);
  if (!React.isValidElement(node)) return [];
  const props = node.props as { path?: string, children?: React.ReactNode };
  return [...(props.path ? [props.path] : []), ...controlPaths(props.children)];
}

// The Model options menu reads each control's value from getAuthorableSettings() at the control's
// path, and applies changes with updateStores(), which reads only those settings. A control whose
// path isn't in them shows no value, and changes to it are dropped.
describe("Model options menu", () => {
  const noop = () => undefined;

  describe.each(["Tephra", "Seismic", "LavaCoder"] as const)("for %s", unitName => {
    const settings: IStoreish = { ...getAuthorableSettings(), unit: { name: unitName } };
    const menu = AuthoringMenu({
      options: settings, expandOptionsDialog: true, toggleShowOptions: noop,
      saveStateToLocalStorage: noop, loadStateFromLocalStorage: noop, handleUpdate: noop
    }) as React.ReactElement;
    const paths = controlPaths(menu);

    it("has controls", () => {
      expect(paths.length).toBeGreaterThan(5);
    });

    it.each(paths)("finds %s in the settings it edits", controlPath => {
      const [storeName, propName] = controlPath.split(".");
      const store = (settings as unknown as Record<string, Record<string, unknown>>)[storeName];
      expect(Object.keys(store ?? {})).toContain(propName);
    });
  });
});

describe("Model options settings", () => {
  afterEach(() => uiStore.setTempVerticalExaggeration(undefined));

  it("report the stored vertical exaggeration while the Ruler has set a temporary one", () => {
    uiStore.loadAuthorSettingsData({ verticalExaggeration: 4 });
    uiStore.setTempVerticalExaggeration(1);
    expect(getAuthorableSettings().uiStore.verticalExaggeration).toBe(4);
  });
});
