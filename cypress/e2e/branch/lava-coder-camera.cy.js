import BlocksTab from "../../support/elements/BlocksTab";
import ModelOptions from "../../support/elements/ModelOptionPanel";

const blocksTab = new BlocksTab();
const modelOptions = new ModelOptions();

// LavaCoder's map is a Cesium globe, which needs WebGL.
function hasWebGL() {
  const canvas = document.createElement("canvas");
  return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
}

// The app exposes its current Cesium viewer to Cypress. A program that creates a data table switches to the
// Data tab, which replaces the viewer, so always read it afresh from the window. Reading a property of a viewer
// that has been destroyed throws, which Cypress retries until the new viewer is in place.
const viewerValue = (path, options) => cy.window().its(`lavaCoderViewer.${path}`, options);
const viewer = () => cy.window().its("lavaCoderViewer", { timeout: 60000 }).should(v => {
  expect(v.isDestroyed()).to.equal(false);
});
const cameraValue = path => viewerValue(`camera.${path}`);
const visibleButton = className => cy.get(`.${className}`).filter(":visible");

// Drags by (dx, dy), starting `startDx` to the right of the middle of the map.
function dragOnMap(dx, dy, startDx = 0) {
  viewer().then(v => {
    const win = v.container.ownerDocument.defaultView;
    const canvas = v.scene.canvas;
    const rect = canvas.getBoundingClientRect();
    const x = rect.left + rect.width / 2 + startDx;
    const y = rect.top + rect.height / 2;
    const pointer = (type, px, py, buttons) => new win.PointerEvent(type, {
      bubbles: true, clientX: px, clientY: py, button: 0, buttons, isPrimary: true, pointerId: 1, pointerType: "mouse"
    });
    canvas.dispatchEvent(pointer("pointerdown", x, y, 1));
    for (let i = 1; i <= 10; i++) {
      canvas.dispatchEvent(pointer("pointermove", x + dx * i / 10, y + dy * i / 10, 1));
    }
    canvas.dispatchEvent(pointer("pointerup", x + dx, y + dy, 0));
  });
}

// Moves the mouse to the middle of the map.
function moveOnMap() {
  viewer().then(v => {
    const win = v.container.ownerDocument.defaultView;
    const canvas = v.scene.canvas;
    const rect = canvas.getBoundingClientRect();
    canvas.dispatchEvent(new win.PointerEvent("pointermove", {
      bubbles: true, clientX: rect.left + rect.width / 2, clientY: rect.top + rect.height / 2, button: 0, buttons: 0,
      isPrimary: true, pointerId: 1, pointerType: "mouse"
    }));
  });
}

// Retries, since the cursor changes in a render after the mouse moves.
const mapCursorShouldBe = cursor => cy.window().its("lavaCoderViewer").should(v => {
  expect(v.container.ownerDocument.defaultView.getComputedStyle(v.scene.canvas).cursor).to.equal(cursor);
});

// Lists each loaded tile's imagery entries, by layer.
function tileImageryLayers(v) {
  const tiles = [];
  v.scene.globe._surface.forEachLoadedTile(tile => {
    tiles.push(tile.data.imagery.map(tileImagery => (tileImagery.loadingImagery ?? tileImagery.readyImagery).imageryLayer));
  });
  return tiles;
}

// Recreates CesiumGS/cesium#14192: removes and destroys a layer in the frame it becomes ready, after another layer
// was added.
function removeLayerAsItBecomesReady(v) {
  const layers = v.imageryLayers;
  const baseLayer = layers.get(layers.length - 1);
  const ImageryLayer = baseLayer.constructor;
  const provider = baseLayer.imageryProvider;

  let resolveProvider;
  const removed = ImageryLayer.fromProviderAsync(new Promise(resolve => { resolveProvider = resolve; }));
  layers.add(removed);
  const later = ImageryLayer.fromProviderAsync(Promise.resolve(provider));
  layers.add(later);

  return new Promise(resolve => later.readyEvent.addEventListener(resolve)).then(() => new Promise(resolve => {
    removed.readyEvent.addEventListener(() => {
      // Cesium has just appended the layer's tile imagery; no frame has run since
      const before = tileImageryLayers(v);
      layers.remove(removed, true);
      const after = tileImageryLayers(v);
      layers.remove(later, true);
      resolve({
        tilesWithSplitImagery: before.filter(tile => {
          const first = tile.indexOf(removed);
          return first >= 0 && tile.slice(first, tile.lastIndexOf(removed) + 1).some(layer => layer !== removed);
        }).length,
        tilesWithLeftovers: after.filter(tile => tile.includes(removed)).length
      });
    });
    resolveProvider(provider);
  }));
}

context("LavaCoder camera", () => {
  before(function () {
    if (!hasWebGL()) this.skip();

    cy.visit("/?unit=LavaCoder");
    modelOptions.getModelOptionsMenu().click();
    modelOptions.selectInitialCode("Molasses Location");
    modelOptions.getModelOptionsMenu().click();
    viewer().should(v => expect(v.scene.globe.tilesLoaded).to.equal(true));
  });

  it("opens looking straight down at the whole island, with north up", () => {
    cameraValue("pitch").should("be.closeTo", -Math.PI / 2, 0.02);
    viewer().then(v => {
      const Cartesian3 = v.camera.positionWC.constructor;
      const { clientWidth, clientHeight } = v.scene.canvas;
      const onMap = (lng, lat) => v.scene.cartesianToCanvasCoordinates(Cartesian3.fromDegrees(lng, lat));
      // the island's northernmost, easternmost, southernmost and westernmost points
      const [north, east, south, west] = [[-155.86, 20.27], [-154.81, 19.52], [-155.68, 18.91], [-156.06, 19.73]]
        .map(([lng, lat]) => onMap(lng, lat));
      [north, east, south, west].forEach(point => {
        expect(point.x).to.be.within(0, clientWidth);
        expect(point.y).to.be.within(0, clientHeight);
      });
      expect(north.y).to.be.lessThan(south.y);
      expect(east.x).to.be.greaterThan(west.x);
    });
  });

  it("shows the Lat/Long cursor over the map in place of the camera cursor", () => {
    mapCursorShouldBe("all-scroll");

    visibleButton("lat-long-button").click();
    visibleButton("lat-long-button").should("have.class", "active");
    moveOnMap();
    mapCursorShouldBe("crosshair");

    // The camera cursor comes back as soon as the mode ends, without waiting for the mouse to move
    visibleButton("lat-long-button").click();
    visibleButton("lat-long-button").should("not.have.class", "active");
    mapCursorShouldBe("all-scroll");
  });

  it("removes all of an imagery layer's tile imagery, even when it was split", () => {
    viewer().then({ timeout: 30000 }, v => removeLayerAsItBecomesReady(v)).then(result => {
      // If this fails, Cesium no longer splits a layer's tile imagery and the test needs another way to do it
      expect(result.tilesWithSplitImagery, "tiles with split imagery before removal").to.be.greaterThan(0);
      expect(result.tilesWithLeftovers, "tiles with imagery left after removal").to.equal(0);
    });
    // Rendering a few frames would fail if a destroyed layer were left on any tile
    cy.wait(1000);
    cy.get(".cesium-widget-errorPanel").should("not.exist");
  });

  it("lets the user move the camera during an eruption", () => {
    cameraValue("positionCartographic.height").then(homeHeight => {
      blocksTab.runProgram();
      blocksTab.getPauseButton().should("exist");
      // Wait for the lava overlay, which adds an imagery layer on top of the ocean and base layers
      viewerValue("imageryLayers.length", { timeout: 60000 }).should("be.greaterThan", 2);

      cameraValue("positionCartographic.height").then(height => {
        visibleButton("zoom-in-button").click();
        cameraValue("positionCartographic.height").should("be.lessThan", height);
      });
      cameraValue("positionCartographic.height").then(height => {
        visibleButton("zoom-out-button").click();
        cameraValue("positionCartographic.height").should("be.greaterThan", height);
      });

      cameraValue("heading").then(heading => {
        visibleButton("rotate-heading-button").click();
        visibleButton("rotate-heading-button").should("have.class", "active");
        // A turn drag goes around the middle of the map, so it starts away from it
        dragOnMap(0, 100, 100);
        cameraValue("heading").should("not.be.closeTo", heading, 0.01);
      });
      cameraValue("positionCartographic.longitude").then(longitude => {
        visibleButton("panning-mode-button").click();
        visibleButton("panning-mode-button").should("have.class", "active");
        dragOnMap(150, 0);
        cameraValue("positionCartographic.longitude").should("not.be.closeTo", longitude, 1e-5);
      });
      cameraValue("pitch").then(pitch => {
        visibleButton("rotate-pitch-button").click();
        visibleButton("rotate-pitch-button").should("have.class", "active");
        // The view starts straight down, so only an upward drag can tilt it
        dragOnMap(0, -30);
        cameraValue("pitch").should("not.be.closeTo", pitch, 0.01);
      });

      visibleButton("zoom-in-button").click();
      visibleButton("home-view-button").click();
      cameraValue("positionCartographic.height").should(height => {
        expect(height).to.be.closeTo(homeHeight, homeHeight * 0.05);
      });
      cameraValue("pitch").should("be.closeTo", -Math.PI / 2, 0.02);

      // Everything above should have happened during the eruption
      blocksTab.getPauseButton().should("exist");
      cy.get("[data-test=Run-button]", { timeout: 120000 }).should("exist");
      cy.get(".cesium-widget-errorPanel").should("not.exist");
    });
  });
});
