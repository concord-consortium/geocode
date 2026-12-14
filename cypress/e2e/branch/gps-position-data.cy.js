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
  // Each test needs to see the station downloads, which the browser would otherwise serve from its cache.
  beforeEach(() => {
    cy.wrap(Cypress.automation("remote:debugger:protocol", { command: "Network.clearBrowserCache" }));
  });

  it("downloads no GPS data when the Seismic unit starts", () => {
    cy.intercept("GET", "**/assets/data/position.*.csv").as("anyStation");
    cy.visit("?unit=Seismic");
    blocksTab.getTag("Seismic").should("be.visible");
    cy.window().then(win => {
      const csvs = win.performance.getEntriesByType("resource").filter(e => /\.csv/.test(e.name));
      expect(csvs).to.have.length(0);
    });
  });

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

  it("finishes a GPS block in one Step when the download is slow", () => {
    cy.intercept("GET", bvppData, req => req.on("response", res => res.setDelay(1500))).as("bvpp");
    cy.visit("?unit=Seismic");
    addGraphGPSBlock();
    addGraphGPSBlock();
    rightPanel.getDataTab().click();

    // the first Step waits for the download and finishes the first block...
    blocksTab.getStepButton().click();
    cy.wait("@bvpp");
    cy.get("[data-test^=data-chart-]").should("have.length", 1);
    // ...so the second Step runs the second block, rather than finishing the first
    blocksTab.getStepButton().click();
    cy.get("[data-test^=data-chart-]").should("have.length", 2);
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
