import { queryValue, queryValueBoolean } from "./url-query";

const setSearch = (search: string) => window.history.replaceState(null, "", `/${search}`);

describe("queryValue", () => {
  afterEach(() => setSearch(""));

  it("returns the decoded value of a parameter", () => {
    setSearch("?unit=LavaCoder&name=caf%C3%A9+au+lait");
    expect(queryValue("unit")).toBe("LavaCoder");
    expect(queryValue("name")).toBe("café au lait");
  });

  it("returns undefined for an absent, bare or empty parameter", () => {
    setSearch("?bare&empty=");
    expect(queryValue("absent")).toBeUndefined();
    expect(queryValue("bare")).toBeUndefined();
    expect(queryValue("empty")).toBeUndefined();
  });

  it("throws if the parameter appears more than once", () => {
    setSearch("?unit=Tephra&unit=Seismic");
    expect(() => queryValue("unit")).toThrow("May only have one query parameter for unit");
  });
});

describe("queryValueBoolean", () => {
  afterEach(() => setSearch(""));

  it("is false when the parameter is absent", () => {
    setSearch("?other");
    expect(queryValueBoolean("testing")).toBe(false);
  });

  it("is true when the parameter is present, with or without a value", () => {
    setSearch("?bare&yes=true&empty=&other=1");
    expect(queryValueBoolean("bare")).toBe(true);
    expect(queryValueBoolean("yes")).toBe(true);
    expect(queryValueBoolean("empty")).toBe(true);
    expect(queryValueBoolean("other")).toBe(true);
  });

  it("is false only when the parameter's single value is \"false\"", () => {
    setSearch("?off=false&twice=false&twice=false");
    expect(queryValueBoolean("off")).toBe(false);
    expect(queryValueBoolean("twice")).toBe(true);
  });
});
