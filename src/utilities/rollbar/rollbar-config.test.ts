import { getRollbarConfig, getRollbarSettings, isInjectedScriptError } from "./rollbar-config";

function settingsFor(url: string) {
  return getRollbarSettings(new URL(url));
}

const app = "https://geocode-app.concord.org";
const res = "https://models-resources.concord.org/geocode-app";

describe("getRollbarSettings", () => {
  it.each([
    // production, on both hosts that serve it
    [`${app}`, "production"],
    [`${app}/`, "production"],
    [`${app}/index.html`, "production"],
    [`${res}`, "production"],
    [`${res}/`, "production"],
    [`${res}/index.html`, "production"],
    [`${res}/?unit=LavaCoder`, "production"],
    // the master branch build
    [`${app}/branch/master/index.html`, "master"],
    [`${res}/branch/master/`, "master"],
    [`${res}/branch/master/index.html?unit=Seismic`, "master"],
    // the deploy also copies the master build's page to the top level
    [`${res}/index-master.html`, "master"],
    [`${app}/index-master.html?unit=LavaCoder`, "master"]
  ])("reports errors from %s to the %s environment", (url, environment) => {
    expect(settingsFor(url)).toEqual({ enabled: true, environment });
  });

  it.each([
    // feature branches and tagged builds
    `${res}/branch/some-feature/`,
    `${app}/branch/some-feature/index.html`,
    `${res}/version/v3.3.2/index.html`,
    // other pages
    `${res}/report-item/`,
    `${res}/unknown`,
    `${res}/index-some-feature.html`,
    // paths that only resemble the master build's
    `${res}/branch/master`,
    `${res}/branch/master-2/`,
    `${res}/branch/some-feature/master/`,
    // another project on the shared host
    "https://models-resources.concord.org/other-app/",
    "https://models-resources.concord.org/geocode-application/",
    // local development
    "http://localhost:8080/",
    "http://127.0.0.1:8080/index.html",
    // a copy of GeoCode on a host that isn't Concord's
    "https://example.com/",
    "https://example.com/?rollbar",
    "https://geocode-app.concord.org.example.com/?rollbar=true",
    "https://notconcord.org/?rollbar",
    // the `rollbar` parameter turns reporting off
    `${res}/?rollbar=false`,
    `${res}/?rollbar=0`,
    `${res}/?rollbar=no`,
    `${res}/?rollbar=FALSE`,
    // the value is URL-decoded
    `${res}/?rollbar=%66alse`,
    `${res}/?rollbar=%30`,
    // the last `rollbar` parameter wins
    `${res}/branch/some-feature/?rollbar=true&rollbar=false`
  ])("doesn't report errors from %s", url => {
    expect(settingsFor(url).enabled).toBe(false);
  });

  it.each([
    `${res}/branch/some-feature/?rollbar`,
    `${res}/branch/some-feature/?rollbar=true`,
    `${res}/version/v3.3.2/index.html?unit=Tephra&rollbar`,
    "http://localhost:8080/?rollbar=true",
    "http://127.0.0.1:8080/?unit=Seismic&rollbar",
    // a subdomain of concord.org
    "https://staging.concord.org/geocode/?rollbar",
    // a value that contains "="
    "http://localhost:8080/?rollbar=a=false",
    // a malformed value counts as on
    "http://localhost:8080/?rollbar=%E0%A4%A",
    // the last `rollbar` parameter wins
    "http://localhost:8080/?rollbar=false&rollbar=1"
  ])("the rollbar parameter turns on reporting from %s, as development", url => {
    expect(settingsFor(url)).toEqual({ enabled: true, environment: "development" });
  });

  it("keeps the environment of a page that reports by default when the parameter is present", () => {
    expect(settingsFor(`${res}/?rollbar=true`)).toEqual({ enabled: true, environment: "production" });
  });
});

const page = "https://models-resources.concord.org/geocode-app/?unit=LavaCoder";
const bundle = "https://models-resources.concord.org/geocode-app/version/v3.3.2/assets/app.878e4aad.js";

describe("isInjectedScriptError", () => {
  it.each([
    // Safari
    `global code@${page}:1:10`,
    // Chrome
    `Error: x\n    at <anonymous> (${page}:1:5)\n    at ${page}:1:99`,
    // Firefox
    `@${page}:1:10\n@${page}:1:42`,
    // trailing whitespace
    `global code@${page}:1:10  \n`
  ])("is true when every frame is at line 1 of the page: %s", stack => {
    expect(isInjectedScriptError(stack, page)).toBe(true);
  });

  it("is false when a frame is in GeoCode's bundle", () => {
    expect(isInjectedScriptError(`Error: x\n    at f (${page}:1:5)\n    at g (${bundle}:2:3)`, page)).toBe(false);
  });

  it("is false when a frame is on another line of the page", () => {
    expect(isInjectedScriptError(`Error: x\n    at f (${page}:12:5)`, page)).toBe(false);
    expect(isInjectedScriptError(`Error: x\n    at f (${page}:1:5)\n    at g (${page}:12:5)`, page)).toBe(false);
  });

  it("is false when the frames are at another page", () => {
    expect(isInjectedScriptError("global code@https://example.com/:1:10", page)).toBe(false);
  });

  it.each([undefined, null, "", "Error: no frames", 42, {}])("is false for a stack of %p", stack => {
    expect(isInjectedScriptError(stack, page)).toBe(false);
  });
});

describe("getRollbarConfig", () => {
  const build = { version: "3.3.2", codeVersion: "abc123", serverRoot: "webpack://geocode/./" };
  const config = getRollbarConfig(new URL(page), build);
  const injected = Object.assign(new Error("x"), { stack: `global code@${page}:1:10` });

  it("configures Rollbar for a page that reports", () => {
    expect(config).toEqual({
      accessToken:
        "fe910b4b9d234c97b2fcec94bd13c48e03c240f53625cb71722720838f8eb764f7343b2d81a1d10aa28cf95f25d2c3eb",
      enabled: true,
      captureUncaught: true,
      captureUnhandledRejections: true,
      // GeoCode is used by students
      captureIp: "anonymize",
      scrubTelemetryInputs: true,
      ignoreBrowserExtensions: true,
      // a page caught in an error loop must stop sending
      itemsPerMinute: 10,
      maxItems: 20,
      ignoredMessages: ["ResizeObserver loop"],
      checkIgnore: expect.any(Function),
      payload: {
        environment: "production",
        geocode: { version: "3.3.2" },
        server: { root: "webpack://geocode/./" },
        client: { javascript: { code_version: "abc123", source_map_enabled: true } }
      }
    });
  });

  it("reports to the development environment when the rollbar parameter turns it on", () => {
    const development = getRollbarConfig(new URL("http://localhost:8080/?rollbar"), build);
    expect(development.enabled).toBe(true);
    expect(development.payload.environment).toBe("development");
  });

  it("is disabled for a page that doesn't report", () => {
    expect(getRollbarConfig(new URL("http://localhost:8080/"), build).enabled).toBe(false);
  });

  it("ignores an uncaught error from a script injected into the page", () => {
    expect(config.checkIgnore(true, [injected])).toBe(true);
    // Rollbar doesn't always pass the Error first
    expect(config.checkIgnore(true, ["Script error", injected])).toBe(true);
  });

  it("ignores the page's hash when matching frames", () => {
    const withHash = getRollbarConfig(new URL(`${page}#section`), build);
    expect(withHash.checkIgnore(true, [injected])).toBe(true);
  });

  it("reports errors GeoCode catches and reports itself", () => {
    expect(config.checkIgnore(false, [injected])).toBe(false);
  });

  it("reports an error from GeoCode's own code", () => {
    const own = Object.assign(new Error("x"), { stack: `Error: x\n    at g (${bundle}:2:3)` });
    expect(config.checkIgnore(true, [own])).toBe(false);
  });

  // For uncaught errors, Rollbar's docs say to read the error from the item, not from `args`
  it("judges by the frames in the item when it has them", () => {
    const frame = (filename: string, lineno: number) => ({ filename, lineno, colno: 5 });
    const itemWith = (...frames: object[]) => ({ body: { trace: { frames } } });
    // Rollbar removes the query from a frame's file name
    const framePage = "https://models-resources.concord.org/geocode-app/";
    expect(config.checkIgnore(true, [], itemWith(frame(framePage, 1), frame(framePage, 1)))).toBe(true);
    expect(config.checkIgnore(true, [], itemWith(frame(framePage, 1), frame(bundle, 1)))).toBe(false);
    expect(config.checkIgnore(true, [], itemWith(frame(framePage, 7)))).toBe(false);
    expect(config.checkIgnore(true, [], itemWith({ filename: framePage, lineno: null }))).toBe(false);
    expect(config.checkIgnore(true, [], itemWith(frame("https://example.com/", 1)))).toBe(false);
    // frames with no URL are skipped, e.g. Safari's frame for a built-in the injected script called
    const native = { filename: "[native code]", lineno: null, method: "forEach" };
    const unknown = { filename: "(unknown)", lineno: null, method: "eval code" };
    expect(config.checkIgnore(true, [], itemWith(frame(framePage, 1), native, frame(framePage, 1)))).toBe(true);
    expect(config.checkIgnore(true, [], itemWith(unknown, frame(framePage, 1)))).toBe(true);
    expect(config.checkIgnore(true, [], itemWith(frame(bundle, 2), native, frame(framePage, 1)))).toBe(false);
    // but they aren't enough on their own
    expect(config.checkIgnore(true, [], itemWith(native, unknown))).toBe(false);
    // a chain of errors is judged by its first trace
    const chainOf = (...traces: object[][]) => ({ body: { trace_chain: traces.map(frames => ({ frames })) } });
    expect(config.checkIgnore(true, [], chainOf([frame(framePage, 1)], [frame(bundle, 2)]))).toBe(true);
    expect(config.checkIgnore(true, [], chainOf([frame(bundle, 2)], [frame(framePage, 1)]))).toBe(false);
    // the item's frames win over a stack in `args`
    expect(config.checkIgnore(true, [injected], itemWith(frame(bundle, 2)))).toBe(false);
    // an item with no frames falls back to the stack in `args`
    expect(config.checkIgnore(true, [injected], itemWith())).toBe(true);
    expect(config.checkIgnore(true, [injected], { body: { message: { body: "x" } } })).toBe(true);
    expect(config.checkIgnore(true, [], itemWith())).toBe(false);
  });

  it("reports when there is no stack to judge by", () => {
    expect(config.checkIgnore(true, ["just a string"])).toBe(false);
    // only an Error's stack is read
    expect(config.checkIgnore(true, [{ stack: injected.stack }])).toBe(false);
    expect(config.checkIgnore(true, [Object.assign(new Error("x"), { stack: undefined })])).toBe(false);
    expect(config.checkIgnore(true, [])).toBe(false);
    expect(config.checkIgnore(true, undefined)).toBe(false);
  });
});
