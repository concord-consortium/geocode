import { CesiumWidget } from "@cesium/engine";
import { render } from "@testing-library/react";
import { observable, runInAction } from "mobx";
import { kSingleEruptionId } from "../../models/eruption";
import { EruptionFootprint } from "../../types/lava-coder/lava-coder-types";
import { useLavaOverlay } from "./use-lava-overlay";

interface MockEruption {
  id: number;
  residual: number;
}

interface MockLayer {
  provider: { url: string };
}

jest.mock("@cesium/core", () => ({
  Rectangle: { fromDegrees: () => ({}) }
}));

jest.mock("@cesium/engine", () => ({
  ImageryLayer: class {
    constructor(public provider: unknown) {}
  },
  SingleTileImageryProvider: class {
    url: string;
    constructor(options: { url: string }) {
      this.url = options.url;
    }
  }
}));

jest.mock("../../utilities/lava-coder/visualize-lava", () => ({
  visualizeLava: () => "generated"
}));

const mockEruptionFootprints = new Map<number, EruptionFootprint>();

// Properties are references so an eruption is the same object wherever it is read
const mockLavaSimulation = observable({
  completedEruptions: [] as MockEruption[],
  currentEruption: undefined as MockEruption | undefined,
  foregroundEruption: undefined as MockEruption | undefined,
  lavaWorker: null,
  raster: null
}, {
  completedEruptions: observable.ref,
  currentEruption: observable.ref,
  foregroundEruption: observable.ref
});

jest.mock("../../stores/lava-simulation-store", () => ({
  get eruptionFootprints() { return mockEruptionFootprints; },
  gridBounds: null,
  lavaElevations: null,
  get lavaSimulation() { return mockLavaSimulation; }
}));

// Stands in for the Cesium viewer's imagery layers, bottom layer first
function makeViewer() {
  const layers: MockLayer[] = [];
  const loadListeners = new Set<(loadQueueLength: number) => void>();
  const viewer = {
    imageryLayers: {
      add(layer: MockLayer, index?: number) {
        layers.splice(index ?? layers.length, 0, layer);
      },
      indexOf: (layer: MockLayer) => layers.indexOf(layer),
      raiseToTop(layer: MockLayer) {
        layers.splice(layers.indexOf(layer), 1);
        layers.push(layer);
      },
      remove(layer: MockLayer) {
        const index = layers.indexOf(layer);
        if (index >= 0) layers.splice(index, 1);
      }
    },
    scene: {
      globe: {
        tileLoadProgressEvent: {
          addEventListener(listener: (loadQueueLength: number) => void) {
            loadListeners.add(listener);
            return () => loadListeners.delete(listener);
          }
        }
      }
    }
  };

  return {
    finishLoading: () => Array.from(loadListeners).forEach(listener => listener(0)),
    layerOrder: () => layers.map(layer => layer.provider.url),
    viewer: viewer as unknown as CesiumWidget
  };
}

function LavaOverlay({ viewer }: { viewer: CesiumWidget }) {
  useLavaOverlay(viewer);
  return null;
}

function showCompletedEruptions(ids: number[]) {
  const eruptions = ids.map(id => ({ id, residual: 5 }));
  eruptions.forEach(({ id }) => {
    mockEruptionFootprints.set(id, {
      bounds: { east: 1, north: 1, south: 0, west: 0 },
      grid: [[1]],
      imageUrls: { background: `${id} background`, foreground: `${id} foreground` }
    });
  });
  runInAction(() => {
    mockLavaSimulation.completedEruptions = eruptions;
    mockLavaSimulation.foregroundEruption = eruptions[eruptions.length - 1];
  });
  return eruptions;
}

describe("useLavaOverlay", () => {
  beforeEach(() => {
    mockEruptionFootprints.clear();
    runInAction(() => {
      mockLavaSimulation.currentEruption = undefined;
      mockLavaSimulation.completedEruptions = [];
      mockLavaSimulation.foregroundEruption = undefined;
    });
  });

  it("stacks completed eruptions oldest first, with the foreground eruption on top", () => {
    const { layerOrder, viewer } = makeViewer();
    render(<LavaOverlay viewer={viewer} />);
    showCompletedEruptions([1, 2, 3, 4]);

    expect(layerOrder()).toEqual(["1 background", "2 background", "3 background", "4 foreground"]);
  });

  it("returns a deselected eruption to its place among the background eruptions", () => {
    const { finishLoading, layerOrder, viewer } = makeViewer();
    render(<LavaOverlay viewer={viewer} />);
    const eruptions = showCompletedEruptions([1, 2, 3, 4]);

    runInAction(() => mockLavaSimulation.foregroundEruption = eruptions[1]);
    finishLoading();
    expect(layerOrder()).toEqual(["1 background", "3 background", "4 background", "2 foreground"]);

    runInAction(() => mockLavaSimulation.foregroundEruption = eruptions[3]);
    finishLoading();
    expect(layerOrder()).toEqual(["1 background", "2 background", "3 background", "4 foreground"]);
  });

  it("draws a finished single eruption and removes it when the next eruption starts", () => {
    const { layerOrder, viewer } = makeViewer();
    render(<LavaOverlay viewer={viewer} />);

    showCompletedEruptions([kSingleEruptionId]);
    expect(layerOrder()).toEqual([`${kSingleEruptionId} foreground`]);

    showCompletedEruptions([]);
    expect(layerOrder()).toEqual([]);
  });

  it("replaces the single eruption with the first multirun eruption", () => {
    const { finishLoading, layerOrder, viewer } = makeViewer();
    render(<LavaOverlay viewer={viewer} />);
    showCompletedEruptions([kSingleEruptionId]);

    showCompletedEruptions([1]);
    finishLoading();
    expect(layerOrder()).toEqual(["1 foreground"]);
  });
});
