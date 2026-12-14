import BlocksTab from "../../support/elements/BlocksTab";
import RightPanel from "../../support/elements/RightPanel";

const blocksTab = new BlocksTab();
const rightPanel = new RightPanel();

// Each GPS station's position data is a separate file, downloaded the first time it's needed.
const bvppData = "**/assets/data/position.BVPP.*.csv";

const addGraphGPSBlock = () => {
  blocksTab.getTag("Seismic").click();
  blocksTab.getFlyout().find(blocksTab.getBlockTextEl()).contains("Graph GPS location over time").click();
  blocksTab.getCanvas().find(blocksTab.getBlockTextEl()).contains("Graph GPS location over time").should("exist");
};

context("GPS position data", () => {
  it("downloads no GPS data when the Seismic unit starts", () => {
    cy.intercept("GET", "**/assets/data/position.*.csv").as("anyStation");
    cy.visit("?unit=Seismic");
    blocksTab.getTag("Seismic").should("be.visible");
    cy.window().then(win => {
      const csvs = win.performance.getEntriesByType("resource").filter(e => /\.csv/.test(e.name));
      expect(csvs).to.have.length(0);
    });
  });

  // This test runs before any test downloads BVPP, which the browser would then serve from its cache.
  it("tells the student when a station's data can't be downloaded", () => {
    cy.intercept("GET", bvppData, { forceNetworkError: true }).as("bvpp");
    const alert = cy.stub().as("alert");
    cy.on("window:alert", alert);
    cy.visit("?unit=Seismic");
    addGraphGPSBlock();
    blocksTab.runProgram();

    cy.wait("@bvpp");
    cy.get("@alert").should("have.been.calledWithMatch", "The GPS data for station BVPP could not be downloaded");
  });

  it("graphs a station's position after downloading only that station's data", () => {
    cy.intercept("GET", "**/assets/data/position.*.csv").as("anyStation");
    cy.visit("?unit=Seismic");
    addGraphGPSBlock();
    blocksTab.runProgram();

    cy.wait("@anyStation").its("request.url").should("match", /position\.BVPP\.[\w.]+\.csv$/);
    rightPanel.getDataTab().click();
    cy.contains("BVPP Position over Time").should("be.visible");
    cy.get("@anyStation.all").should("have.length", 1);
  });
});
