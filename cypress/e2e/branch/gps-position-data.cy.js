import BlocksTab from "../../support/elements/BlocksTab";
import RightPanel from "../../support/elements/RightPanel";

const blocksTab = new BlocksTab();
const rightPanel = new RightPanel();

// station BVPP's position data, whose file name includes a content hash
const bvppData = "**/assets/data/position.BVPP.*.csv";

const graphGPSText = "Graph GPS location over time";

// adds a Graph GPS location block, for station BVPP, and checks that the program now has `count` of them
const addGraphGPSBlock = (count) => {
  blocksTab.getTag("Seismic").click();
  blocksTab.getFlyout().find(blocksTab.getBlockTextEl()).contains(graphGPSText).click();
  // Only the main workspace's canvas: the flyout has one too. Blockly writes the spaces in block text as
  // non-breaking spaces, which \s matches.
  cy.get(".blocklySvg > .blocklyWorkspace > .blocklyBlockCanvas").find(blocksTab.getBlockTextEl())
    .filter((_, el) => el.textContent.replace(/\s+/g, " ").includes(graphGPSText))
    .should("have.length", count);
};

context("GPS position data", () => {
  // Each test needs to see the station downloads, which the browser would otherwise serve from its cache.
  // Clearing it needs the Chrome DevTools Protocol, so the spec runs only in Chromium-based browsers.
  beforeEach(function() {
    if (!Cypress.isBrowser({ family: "chromium" })) this.skip();
    cy.wrap(Cypress.automation("remote:debugger:protocol", { command: "Network.clearBrowserCache" }));
  });

  it("downloads no GPS data when the Seismic unit starts", () => {
    cy.intercept("GET", "**/assets/data/position.*.csv").as("anyStation");
    cy.visit("?unit=Seismic");
    blocksTab.getTag("Seismic").should("be.visible");
    // waits for any download that startup might begin
    cy.wait(1000);
    cy.get("@anyStation.all").should("have.length", 0);
  });

  it("tells the student when a station's data can't be downloaded", () => {
    cy.intercept("GET", bvppData, { forceNetworkError: true }).as("bvpp");
    const alert = cy.stub().as("alert");
    cy.on("window:alert", alert);
    cy.visit("?unit=Seismic");
    addGraphGPSBlock(1);
    blocksTab.runProgram();

    cy.wait("@bvpp");
    cy.get("@alert").should("have.been.calledWithMatch", "The GPS data for station BVPP could not be downloaded");
  });

  it("finishes a GPS block in one Step when the download is slow", () => {
    cy.intercept("GET", bvppData, req => req.on("response", res => res.setDelay(1500))).as("bvpp");
    cy.visit("?unit=Seismic");
    // both blocks graph BVPP, so the second uses the data the first downloaded
    addGraphGPSBlock(1);
    addGraphGPSBlock(2);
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
    addGraphGPSBlock(1);
    blocksTab.runProgram();

    cy.wait("@anyStation").its("request.url").should("match", /position\.BVPP\.[\w.]+\.csv$/);
    rightPanel.getDataTab().click();
    cy.contains("BVPP Position over Time").should("be.visible");
    cy.get("@anyStation.all").should("have.length", 1);
  });
});
