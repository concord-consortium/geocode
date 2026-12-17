import RightPanel from "../../support/elements/RightPanel";
// import Map from "../../support/elements/Map";
import BlocksTab from "../../support/elements/BlocksTab";
import MonteCarloTab from "../../support/elements/MonteCarloTab";
import ModelOptions from "../../support/elements/ModelOptionPanel";

const rightPanel = new RightPanel;
// const map = new Map;
const blocksTab = new BlocksTab;
const monteCarloTab = new MonteCarloTab;
const modelOptions = new ModelOptions;

const runs=10;

before(() => {
    cy.visit("");
    modelOptions.getModelOptionsMenu().click();
    modelOptions.selectInitialCode('Monte Carlo (3 locs)');
    modelOptions.getShowSpeedControl().click();
    modelOptions.getShowRiskDiamondsOption().click();
    modelOptions.getModelOptionsMenu().click();
    blocksTab.setSpeedControl("fast");
    blocksTab.runProgram();
    // The Pause button turns back into the Run button when the program finishes. Seeing Pause first shows
    // the program has started, as Run is visible before then too.
    blocksTab.getPauseButton().should('be.visible');
    blocksTab.getRunButton({ timeout: 60000 }).should('be.visible');
    rightPanel.getMonteCarloTab().click();
  });
beforeEach(()=>{
    cy.fixture('locations.json').as('locations');
});
context("Monte Carlo tab",()=>{
    describe('location tabs',()=>{
        it('verify tab for each location',()=>{
            cy.get('@locations').then((locations)=>{
                monteCarloTab.getTabList().each((location, index, locationList)=>{
                    cy.wrap(locationList).should('have.length',3);
                    cy.wrap(location).should('contain',locations.locations[index].name);
                });
            });
        });
        it('verify histogram for each location',()=>{
            cy.get('@locations').then((locations)=>{
                monteCarloTab.getTabList().each((location, index, locationList)=>{
                    cy.wrap(location).click();
                    monteCarloTab.getHistogramChartContainer().should('be.visible');
                    monteCarloTab.getDataPoints().should('have.length', runs);
                    // The threshold is a vertical SVG line, which Cypress treats as hidden because its box
                    // has zero width (cypress-io/cypress#31576), so check that it exists; its label is checked below.
                    monteCarloTab.getThresholdLine().should('exist');
                    monteCarloTab.getThresholdLineText().should('be.visible').and('contain', locations.locations[index].threshold);
                });
            });
        });
        it('verify stats for each location',()=>{
            cy.get('@locations').then((locations)=>{
                monteCarloTab.getTabList().each((location, index, locationList)=>{
                    cy.wrap(location).click();
                    monteCarloTab.getStatsContainer().should('be.visible');
                    monteCarloTab.getStatsContainer().should('contain',"Runs completed: "+runs);
                    monteCarloTab.getStatsContainer().should('contain',"Threshold = "+locations.locations[index].threshold+" mm");
                    monteCarloTab.getStatsContainer().should('contain',"Count below threshold: "); //Can't test the actual values since it varies
                    monteCarloTab.getStatsContainer().should('contain',"Count above threshold: ");
                    monteCarloTab.getStatsContainer().should('contain',"Risk:");
                });
            });
        });
    });
});
context('histogram graph type',()=>{
    describe('Bar histogram',()=>{
        before(()=>{
            modelOptions.getModelOptionsMenu().click();
            modelOptions.getShowBarHistogram().click();
        });
        it('verify bar histogram option checked',()=>{
            modelOptions.getShowBarHistogram().should('be.checked');
        });
        it('verify bar histogram is shown',()=>{
            monteCarloTab.getDataBars().should('be.visible');
            monteCarloTab.getDataPoints().should('not.exist');
        });
        it('verify revert back to data points when bar histogram option is unchecked',()=>{
            modelOptions.getShowBarHistogram().click();
            modelOptions.getShowBarHistogram().should('not.be.checked');
            monteCarloTab.getDataBars().should('not.exist');
            monteCarloTab.getDataPoints().should('be.visible');
        });
    });
});
