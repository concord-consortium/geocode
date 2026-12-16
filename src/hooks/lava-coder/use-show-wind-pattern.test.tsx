import { render } from "@testing-library/react";
import { ObservableMap, runInAction } from "mobx";
import React from "react";
import { lavaSimulation } from "../../stores/lava-simulation-store";
import * as windPatternImages from "../../utilities/wind-pattern-images";
import { useShowWindPattern } from "./use-show-wind-pattern";

jest.mock("@cesium/core", () => ({
  Cartesian3: { fromDegrees: jest.fn() },
  Rectangle: { fromDegrees: jest.fn() }
}));
jest.mock("@cesium/engine", () => ({
  ImageMaterialProperty: jest.fn().mockImplementation((options: { image: string }) => options)
}));
jest.mock("../../stores/lava-simulation-store", () => {
  const { observable } = jest.requireActual("mobx");
  return { lavaSimulation: observable({ showWindPattern: false, windPattern: null }) };
});
// the downloaded images, observable like the real loader's
jest.mock("../../utilities/wind-pattern-images", () => {
  const { observable } = jest.requireActual("mobx");
  const downloaded = observable.map();
  return { images: downloaded, getWindPatternImage: (pattern: string) => downloaded.get(pattern) };
});

const images = (windPatternImages as unknown as { images: ObservableMap<string, string> }).images;
const store = lavaSimulation as unknown as { showWindPattern: boolean, windPattern: string | null };

const Probe = ({ viewer }: { viewer: any }) => {
  useShowWindPattern(viewer);
  return null;
};

describe("useShowWindPattern", () => {
  // the image of each entity on the map
  let shown: string[];

  const update = (changes: Partial<typeof store>) => runInAction(() => Object.assign(store, changes));
  const download = (pattern: string) => runInAction(() => images.set(pattern, `data:${pattern}`));

  beforeEach(() => {
    update({ showWindPattern: false, windPattern: null });
    runInAction(() => images.clear());
    shown = [];
  });

  const renderHook = () => {
    const viewer = {
      entities: {
        add: (entity: any) => {
          shown.push(entity.rectangle.material.image);
          return entity;
        },
        remove: (entity: any) => {
          shown.splice(shown.indexOf(entity.rectangle.material.image), 1);
        }
      }
    };
    render(<Probe viewer={viewer} />);
  };

  it("shows the pattern once it's shown and its image is downloaded", () => {
    renderHook();
    update({ windPattern: "trade" });
    download("trade");
    expect(shown).toEqual([]);

    update({ showWindPattern: true });
    expect(shown).toEqual(["data:trade"]);
  });

  it("replaces the pattern on the map when the program sets another pattern", () => {
    renderHook();
    update({ windPattern: "trade", showWindPattern: true });
    download("trade");
    expect(shown).toEqual(["data:trade"]);

    // the new pattern's image hasn't been downloaded yet
    update({ windPattern: "kona" });
    expect(shown).toEqual([]);

    download("kona");
    expect(shown).toEqual(["data:kona"]);

    // both images are downloaded
    update({ windPattern: "trade" });
    expect(shown).toEqual(["data:trade"]);
  });

  it("removes the pattern when it's no longer shown", () => {
    renderHook();
    update({ windPattern: "kona", showWindPattern: true });
    download("kona");
    expect(shown).toEqual(["data:kona"]);

    update({ showWindPattern: false });
    expect(shown).toEqual([]);
  });
});
