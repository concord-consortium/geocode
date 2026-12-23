// LavaCoder's map is a Cesium globe, which needs WebGL.
function hasWebGL() {
  const canvas = document.createElement("canvas");
  return !!(canvas.getContext("webgl2") || canvas.getContext("webgl"));
}

context("LavaCoder in older browsers", () => {
  before(function () {
    if (!hasWebGL()) this.skip();
  });

  // Cesium calls Array.prototype.toSorted(), which Chrome added in version 110. Some school Chromebooks can't
  // update past Chrome 103.
  it("creates its map in a browser without Array.prototype.toSorted", () => {
    cy.visit("/?unit=LavaCoder", {
      onBeforeLoad(win) {
        delete win.Array.prototype.toSorted;
      }
    });
    cy.window().its("lavaCoderViewer", { timeout: 60000 }).should(viewer => {
      expect(viewer.isDestroyed()).to.equal(false);
    });
  });
});
