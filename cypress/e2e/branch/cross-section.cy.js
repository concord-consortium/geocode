import ModelOptions from "../../support/elements/ModelOptionPanel";
import LeftPanel from "../../support/elements/LeftPanel";
import RightPanel from "../../support/elements/RightPanel";
import ControlsTab from "../../support/elements/ControlsTab";
import Map from "../../support/elements/Map";

const modelOptions = new ModelOptions;
const leftPanel = new LeftPanel;
const rightPanel = new RightPanel;
const controlsTab = new ControlsTab;
const map = new Map;

// The chart is drawn by Pixi, which needs WebGL.
function hasWebGL() {
  const canvas = document.createElement("canvas");
  return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
}

context("Cross Section tab", () => {
  before(function () {
    if (!hasWebGL()) this.skip();

    cy.visit("");
    modelOptions.getModelOptionsMenu().click();
    modelOptions.getShowControlsOption().click();
    modelOptions.getShowCrossSectionOption().click();
    modelOptions.getModelOptionsMenu().click();
    leftPanel.getControlsTab().click();
    controlsTab.getEruptButton().click();
    rightPanel.getCrossSectionTab().click();
  });

  // Mounting the chart once threw in a development build, which took the whole page down with it.
  it("shows the tephra thickness chart when the cross-section is turned on", () => {
    map.getDrawCrossSectionLineButtonOff().click();
    cy.get("[data-test=tephra-thickness-cross-section-container]").should("be.visible").find("canvas").should("exist");
    map.getMap().should("be.visible");
  });

  it("removes the chart when the cross-section is turned off", () => {
    map.getDrawCrossSectionLineButtonOn().click();
    cy.get("[data-test=tephra-thickness-cross-section-container]").should("not.exist");
    map.getMap().should("be.visible");
    map.getDrawCrossSectionLineButtonOff().should("be.visible");
  });
});
