class DataTab {
    getDataPanel() {
        return cy.get('[data-test=Data-panel]');
    }
    getMultirunPanel() {
        return cy.get('[data-test=Multirun-panel]');
    }
    getMultirunTable() {
        return cy.get('.multirun-table');
    }
    getMultirunEmptyMessage() {
        return cy.get('.multirun-empty');
    }
}

export default DataTab;
