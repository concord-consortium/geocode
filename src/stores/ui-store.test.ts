/**
 * @jest-environment-options {"url": "http://localhost:8080/"}
 */
import { LavaMapTypes, uiStore } from "./ui-store";

describe("map types", () => {
  // Runs first, before other tests change the map type.
  it("starts in Terrain", () => {
    expect(uiStore.mapType).toBe("terrain");
  });

  it("offers the self-hosted imagery as Terrain", () => {
    expect(LavaMapTypes).toContain("terrain");
    expect(LavaMapTypes).not.toContain("vivid");
  });

  it("loads a saved Terrain map type as the self-hosted Terrain imagery", () => {
    uiStore.loadAuthorSettingsData({ mapType: "terrain" });
    expect(uiStore.mapType).toBe("terrain");
  });

  it("loads a saved state from when the map type was called Vivid as Terrain", () => {
    uiStore.loadAuthorSettingsData({ mapType: "vivid" });
    expect(uiStore.mapType).toBe("terrain");
  });

  it("loads a saved Develop map type, which no longer exists, as Terrain", () => {
    uiStore.loadAuthorSettingsData({ mapType: "street" });
    uiStore.loadAuthorSettingsData({ mapType: "develop" });
    expect(uiStore.mapType).toBe("terrain");
  });

  it("keeps a saved map type that still exists", () => {
    uiStore.loadAuthorSettingsData({ mapType: "street" });
    expect(uiStore.mapType).toBe("street");
  });
});

describe("initial camera view", () => {
  it("is top-down unless an author chooses otherwise", () => {
    expect(uiStore.initialCameraView).toBe("topDown");
  });

  it("loads the saved view", () => {
    uiStore.loadAuthorSettingsData({ initialCameraView: "tilted" });
    expect(uiStore.initialCameraView).toBe("tilted");
  });

  // A setting missing from saved state arrives here as undefined.
  it.each([["is undefined", undefined], ["is unknown", "sideways"]])("is top-down when the view %s", (_name, view) => {
    uiStore.loadAuthorSettingsData({ initialCameraView: "tilted" });
    expect(uiStore.initialCameraView).toBe("tilted");
    uiStore.loadAuthorSettingsData({ initialCameraView: view });
    expect(uiStore.initialCameraView).toBe("topDown");
  });
});

describe("vertical exaggeration", () => {
  afterEach(() => uiStore.setTempVerticalExaggeration(undefined));

  it("loads the saved setting into the stored value", () => {
    uiStore.loadAuthorSettingsData({ verticalExaggeration: 4 });
    expect(uiStore._verticalExaggeration).toBe(4);
    expect(uiStore.verticalExaggeration).toBe(4);
  });

  it("reports a temporary value while keeping the stored one", () => {
    uiStore.loadAuthorSettingsData({ verticalExaggeration: 2 });
    uiStore.setTempVerticalExaggeration(1);
    expect(uiStore.verticalExaggeration).toBe(1);
    expect(uiStore._verticalExaggeration).toBe(2);
  });
});
