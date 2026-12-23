/*
 * Configures Rollbar error reporting for a page.
 *
 * webpack.config.js inlines this file into the Rollbar script in src/index.html, which runs before the
 * main bundle, so it must use ES5 syntax only (ESLint checks this). The last lines export the functions
 * for the tests in rollbar-config.test.ts; in the browser `module` is undefined, so they do nothing.
 */

// Decides whether error reporting is on for a page, and which Rollbar environment it reports to.
function getRollbarSettings(location) {
  var host = location.hostname;
  // GeoCode is served at the root of geocode-app.concord.org, and under /geocode-app/ on
  // models-resources.concord.org, which it shares with other projects
  var path;
  if (/^geocode-app\.concord\.org$/i.test(host)) {
    path = location.pathname;
  } else if (/^models-resources\.concord\.org$/i.test(host) && /^\/geocode-app(\/|$)/.test(location.pathname)) {
    path = location.pathname.replace(/^\/geocode-app/, "");
  }
  // the `rollbar` URL parameter is only honored on Concord hosts and localhost, so that other copies
  // of GeoCode (e.g. forks) can't send errors to Concord's Rollbar project
  var isTrustedHost = /(^|\.)concord\.org$/i.test(host) || host === "localhost" || host === "127.0.0.1";
  var branchMatch = /^\/branch\/([^/]+)\//.exec(path || "");
  // other paths (e.g. feature branches and /version/<tag>/ builds) don't report errors
  var environment;
  if (path === "" || path === "/" || path === "/index.html") {
    environment = "production";
  } else if ((branchMatch && branchMatch[1] === "master") || path === "/index-master.html") {
    // the deploy also copies the master build's page to /index-master.html
    environment = "master";
  }
  var isDefaultEnabled = !!environment;

  // The `rollbar` URL parameter overrides the default, e.g. to test Rollbar on a branch build.
  // "false", "no" and "0" turn Rollbar off, anything else (including no value) turns it on, last one wins.
  var rollbarParam;
  var searchParts = isTrustedHost ? location.search.replace(/^\?/, "").split("&") : [];
  for (var i = 0; i < searchParts.length; ++i) {
    var pair = searchParts[i].split("=");
    if (pair[0] === "rollbar") {
      var value = pair.slice(1).join("=");
      try {
        value = decodeURIComponent(value);
      } catch (e) {
        // Keep malformed values unchanged; they turn Rollbar on unless they match a false token.
      }
      value = value.toLowerCase();
      rollbarParam = value !== "false" && value !== "no" && value !== "0";
    }
  }

  return {
    enabled: rollbarParam === undefined ? isDefaultEnabled : rollbarParam,
    // builds that only report errors because of the `rollbar` URL parameter are "development"
    environment: isDefaultEnabled ? environment : "development"
  };
}

/*
 * Returns true when every frame of a stack trace is at line 1 of the page itself. That is the mark of a
 * script injected into the page from outside (by a browser, an extension or a web view). GeoCode's app
 * code runs from its bundles; its only scripts in the page are the short setup scripts in index.html.
 * `pageUrl` is the page's address without its hash.
 */
function isInjectedScriptError(stack, pageUrl) {
  if (typeof stack !== "string") return false;
  var lines = stack.split("\n");
  var frameCount = 0;
  for (var i = 0; i < lines.length; ++i) {
    // a frame ends with its location: <url>:<line>:<column>, sometimes in parentheses
    var match = /^(.*?)(\S+?):(\d+):\d+\)?\s*$/.exec(lines[i]);
    if (match) {
      // the url follows "@" (Safari, Firefox), "(" or a space (Chrome)
      var url = match[2].replace(/^.*[@(]/, "");
      if (url !== pageUrl || match[3] !== "1") return false;
      ++frameCount;
    }
  }
  return frameCount > 0;
}

// The same test, for the frames Rollbar has already parsed; undefined when it has none.
// Rollbar removes the query from a frame's file name, so `pageUrl` must not have one either.
function isInjectedScriptItem(item, pageUrl) {
  var trace = item && item.body && (item.body.trace || (item.body.trace_chain && item.body.trace_chain[0]));
  var frames = trace && trace.frames;
  if (!frames || !frames.length) return undefined;
  var frameCount = 0;
  for (var i = 0; i < frames.length; ++i) {
    var filename = frames[i].filename;
    // A frame with no URL, such as Safari's "[native code]" or "(unknown)", only shows that the error
    // passed through a built-in or eval. isInjectedScriptError skips those lines too.
    if (typeof filename !== "string" || !/^[a-z][a-z0-9+.-]*:/i.test(filename)) continue;
    if (filename !== pageUrl || frames[i].lineno !== 1) return false;
    ++frameCount;
  }
  return frameCount > 0;
}

/*
 * Returns the configuration for Rollbar's snippet (`window._rollbarConfig`). `build` holds the values
 * webpack.config.js knows: GeoCode's version, the git commit SHA and the source maps' file name prefix.
 */
function getRollbarConfig(location, build) {
  var settings = getRollbarSettings(location);
  var pageUrl = location.href.replace(/#.*$/, "");
  return {
    // a client token, which is public by design
    accessToken: "fe910b4b9d234c97b2fcec94bd13c48e03c240f53625cb71722720838f8eb764f7343b2d81a1d10aa28cf95f25d2c3eb",
    enabled: settings.enabled,
    captureUncaught: true,
    captureUnhandledRejections: true,
    // GeoCode is used by students; record only an anonymized IP address, and no values typed into inputs
    captureIp: "anonymize",
    scrubTelemetryInputs: true,
    ignoreBrowserExtensions: true,
    // keep a page caught in an error loop from using up the project's quota
    itemsPerMinute: 10,
    maxItems: 20,
    // benign browser warning (the browser defers notifications to the next frame)
    ignoredMessages: ["ResizeObserver loop"],
    checkIgnore: function(isUncaught, args, item) {
      if (!isUncaught) return false;
      var fromItem = isInjectedScriptItem(item, pageUrl.replace(/\?.*$/, ""));
      if (fromItem !== undefined) return fromItem;
      for (var i = 0; args && i < args.length; ++i) {
        if (args[i] instanceof Error) return isInjectedScriptError(args[i].stack, pageUrl);
      }
      return false;
    },
    payload: {
      environment: settings.environment,
      // shown with each occurrence in Rollbar, since the code version is a git commit SHA
      geocode: {
        version: build.version
      },
      // for GitHub links; see webpack.config.js
      server: {
        root: build.serverRoot
      },
      client: {
        javascript: {
          // git commit SHA, which selects the source map and the commit for GitHub links; see webpack.config.js
          code_version: build.codeVersion,
          // Rollbar downloads the source maps, which are deployed next to the bundles
          source_map_enabled: true
        }
      }
    }
  };
}

if (typeof module === "object" && module.exports) {
  module.exports = {
    getRollbarConfig: getRollbarConfig,
    getRollbarSettings: getRollbarSettings,
    isInjectedScriptError: isInjectedScriptError
  };
}
