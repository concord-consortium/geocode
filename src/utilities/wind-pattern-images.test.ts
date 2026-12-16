import { type getWindPatternImage as GetWindPatternImage,
  type loadWindPatternImage as LoadWindPatternImage } from "./wind-pattern-images";

describe("loadWindPatternImage", () => {
  const svg = `<?xml version="1.0" encoding="UTF-8"?>\n<svg xmlns="http://www.w3.org/2000/svg"><g/></svg>\n`;

  let loadWindPatternImage: typeof LoadWindPatternImage;
  let getWindPatternImage: typeof GetWindPatternImage;
  let fetchMock: jest.Mock;

  beforeEach(async () => {
    // each test starts with nothing downloaded
    jest.resetModules();
    ({ loadWindPatternImage, getWindPatternImage } = await import("./wind-pattern-images"));
    fetchMock = jest.fn(() => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(svg) }));
    (globalThis as any).fetch = fetchMock;
    jest.spyOn(console, "warn").mockImplementation(() => undefined);
  });

  afterEach(() => {
    delete (globalThis as any).fetch;
    jest.restoreAllMocks();
  });

  it("has no image until it is downloaded, then gives it as a data URL", async () => {
    expect(getWindPatternImage("kona")).toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();

    const image = await loadWindPatternImage("kona");
    expect(image).toBe(`data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`);
    expect(getWindPatternImage("kona")).toBe(image);
    // each pattern has its own image
    expect(getWindPatternImage("trade")).toBeUndefined();
  });

  it("reports an answer that isn't an SVG image as a failed download, so it can be tried again", async () => {
    fetchMock.mockImplementationOnce(() => Promise.resolve({ ok: true, status: 200,
                                                             text: () => Promise.resolve("<html></html>") }));
    await expect(loadWindPatternImage("trade")).rejects.toThrow("is not an SVG image");
    expect(console.warn).toHaveBeenCalledWith("The trade wind pattern image could not be downloaded.",
                                              expect.any(Error));
    expect(getWindPatternImage("trade")).toBeUndefined();

    await expect(loadWindPatternImage("trade")).resolves.toMatch(/^data:image\/svg\+xml/);
  });
});
