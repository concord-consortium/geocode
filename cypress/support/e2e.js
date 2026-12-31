import './commands';
import '@cypress/code-coverage/support';
// eslint-disable-next-line no-undef
chai.use(require('chai-string'));

// Blockly fetches its sound files when a workspace is injected. A test that visits the page again
// can cut that fetch off, and the rejection goes unhandled, failing whichever test is running.
// Ignore only that rejection.
Cypress.on("uncaught:exception", (err) => {
  if (err.message.includes("Failed to fetch") && err.stack?.includes("WorkspaceAudio")) {
    return false;
  }
});
