'use strict';

const webpack = require('webpack');
const path = require('path');
const fs = require('fs');
const { execSync } = require('child_process');
const packageJson = require('./package.json');
const Dotenv = require('dotenv-webpack');
const ESLintPlugin = require('eslint-webpack-plugin');
const MiniCssExtractPlugin = require('mini-css-extract-plugin');
const HtmlWebpackPlugin = require('html-webpack-plugin');
const CopyWebpackPlugin = require('copy-webpack-plugin');

// DEPLOY_PATH is set by the s3-deploy-action its value will be:
// `branch/[branch-name]/` or `version/[tag-name]/`
// See the following documentation for more detail:
//   https://github.com/concord-consortium/s3-deploy-action/blob/main/README.md#top-branch-example
const DEPLOY_PATH = process.env.DEPLOY_PATH;

// Rollbar reports errors from the released app. Its script is inserted into index.html so that it
// can catch errors that occur while the bundle loads.
// The snippet, which loads Rollbar itself from Rollbar's CDN (the same version as the npm package)
const ROLLBAR_SNIPPET_PATH = path.join(__dirname, 'node_modules/rollbar/dist/rollbar.snippet.js');
// Decides whether Rollbar is on for a page, and configures it
const ROLLBAR_CONFIG_PATH = path.join(__dirname, 'src/utilities/rollbar/rollbar-config.js');

// Rollbar links (source-mapped) stack trace files to GitHub. For this it needs two values:
// - the code version, which must be the git commit SHA, to pick the commit
// - `server.root`, the prefix of the file names in the source maps, which it strips to get the
//   path in the repo
// GITHUB_SHA is set in CI; since the CI workflow only runs on `push`, it is the pushed commit
function gitCommitSha() {
  if (process.env.GITHUB_SHA) return process.env.GITHUB_SHA;
  try {
    return execSync('git rev-parse HEAD', { cwd: __dirname, encoding: 'utf8', stdio: 'pipe' }).trim();
  } catch {
    return '';
  }
}

// The whole inline script, so that a page only needs one line to include it
function rollbarPageScript() {
  const build = {
    version: packageJson.version,
    codeVersion: gitCommitSha(),
    serverRoot: `webpack://${packageJson.name}/./`
  };
  return [
    '(function() {',
    fs.readFileSync(ROLLBAR_CONFIG_PATH, { encoding: 'utf8' }).trim(),
    `window._rollbarConfig = getRollbarConfig(window.location, ${JSON.stringify(build)});`,
    '})();',
    'if (window._rollbarConfig.enabled) {',
    fs.readFileSync(ROLLBAR_SNIPPET_PATH, { encoding: 'utf8' }).trim(),
    '}'
  ].join('\n');
}

// this is the base url for static files that CesiumJS needs to load
// Not required but if it's set remember to update CESIUM_BASE_URL as shown below
const cesiumBaseUrl = "cesiumStatic";

module.exports = (env, argv) => {
  const devMode = argv.mode !== 'production';
  const rollbarScript = rollbarPageScript();

  return {
    context: __dirname, // to automatically find tsconfig.json
    devtool: devMode ? 'eval-cheap-module-source-map' : 'source-map',
    entry: {
      "app": "./src/index.tsx",
      "report-item": "./src/report-item/index.tsx"
    },
    mode: 'development',
    output: {
      path: path.resolve(__dirname, 'dist'),
      filename: 'assets/[name].[chunkhash:8].js',
    },
    performance: { hints: false },
    module: {
      rules: [
        {
          test: /\.worker\.ts$/,
          use: [
            {
              loader: 'worker-loader',
              options: {
                filename: '[name].[contenthash].worker.js'
              }
            },
            {
              loader: 'ts-loader'
            }
          ]
        },
        {
          test: /\.tsx?$/,
          loader: 'ts-loader'
        },
        // Instruments GeoCode's own code so that Cypress can measure coverage. It makes the code
        // larger and slower, so it is added only when CODE_COVERAGE is set.
        ...(process.env.CODE_COVERAGE ? [{
          test: /\.[tj]sx?$/,
          loader: '@jsdevtools/coverage-istanbul-loader',
          options: { esModules: true },
          enforce: 'post',
          include: path.resolve(__dirname, 'src')
        }] : []),
        {
          test: /\.(css|scss)$/,
          use: [
            devMode ? 'style-loader' : MiniCssExtractPlugin.loader, "css-loader",
            'sass-loader'
          ]
        },
        {
          test: /\.(png|woff|woff2|eot|ttf)$/,
          type: 'asset/resource', // Emits a separate file and exports the URL
          generator: {
            filename: 'assets/[name].[contenthash:8][ext]' // Specify the output filename here
          }
        },
        {
          test: /\.svg$/i,
          exclude: /\.(asset|nosvgo)\.svg$/i,
          oneOf: [
            {
              // Do not apply SVGR import in CSS files.
              issuer: /\.(css|scss|less)$/,
              type: 'asset',
            },
            {
              issuer: /\.tsx?$/,
              loader: '@svgr/webpack',
              options: {
                svgoConfig: {
                  plugins: [
                    {
                      // cf. https://github.com/svg/svgo/releases/tag/v2.4.0
                      name: 'preset-default',
                      params: {
                        overrides: {
                          // don't minify "id"s (i.e. turn randomly-generated unique ids into "a", "b", ...)
                          // https://github.com/svg/svgo/blob/master/plugins/cleanupIDs.js
                          cleanupIds: { minify: false },
                          // leave <line>s, <rect>s and <circle>s alone
                          // https://github.com/svg/svgo/blob/master/plugins/convertShapeToPath.js
                          convertShapeToPath: false,
                          // leave "class"es and "id"s alone
                          // https://github.com/svg/svgo/blob/master/plugins/prefixIds.js
                          // prefixIds: false,
                          // leave "stroke"s and "fill"s alone
                          // https://github.com/svg/svgo/blob/master/plugins/removeUnknownsAndDefaults.js
                          removeUnknownsAndDefaults: { defaultAttrs: false },
                          // leave viewBox alone
                          removeViewBox: false
                        }
                      }
                    }
                  ]
                }
              }
            }
          ]
        },
        {
          test: /\.asset\.svg$/i,
          type: 'asset/resource',
          generator: {
            filename: 'assets/[name].[contenthash:8][ext]' // Specify the output filename here
          }
        },
        {
          test: /\.csv$/,
          type: 'asset/resource', // Emits a separate file and exports the URL
          generator: {
            filename: 'assets/data/[name].[contenthash:8][ext]'
          }
        },
        {
          test: /\.vel$/i,
          type: 'asset/resource', // Emits a separate file and exports the URL
          generator: {
            // The deploy serves an unknown extension like .vel as binary data, which CloudFront doesn't compress.
            // As .txt it's served as text, which CloudFront compresses.
            filename: 'assets/data/[name].[contenthash:8].txt'
          }
        },
        {
          test: /\.(asc|kml|kmz|xml)$/i,
          type: 'asset/resource', // Emits a separate file and exports the URL
          generator: {
            filename: 'assets/[name].[contenthash:8][ext]' // Specify the output filename here
          }
        }
      ]
    },
    resolve: {
      alias: {
        process: "process/browser.js"
      },
      extensions: [ '.ts', '.tsx', '.js' ]
    },
    ignoreWarnings: [
      {
        // Suppress "export not found" warnings about re-exported types
        message: /export .* was not found in/,
      }
    ],
    plugins: [
      new Dotenv(),
      new ESLintPlugin({
        extensions: ['ts', 'tsx', 'js', 'jsx'],
      }),
      new webpack.ProvidePlugin({
        process: 'process/browser.js',
      }),
      new MiniCssExtractPlugin({
        filename: devMode ? 'assets/[name].css' : 'assets/[name].[chunkhash:8].css',
      }),
      new HtmlWebpackPlugin({
        filename: 'index.html',
        chunks: ['app'],
        template: 'src/index.html',
        favicon: 'src/public/favicon.ico',
        templateParameters: {
          CESIUM_BASE_URL: `${cesiumBaseUrl}/`, // Pass the base URL to the template
          ROLLBAR_SCRIPT: rollbarScript
        }
      }),
      new HtmlWebpackPlugin({
        filename: 'report-item/index.html',
        chunks: ['report-item'],
        template: 'src/report-item/index.html',
        favicon: 'src/public/favicon.ico',
        templateParameters: {
          CESIUM_BASE_URL: `${cesiumBaseUrl}/`, // Pass the base URL to the template
        }
      }),
      ...(DEPLOY_PATH ? [new HtmlWebpackPlugin({
        filename: 'index-top.html',
        chunks: ['app'],
        template: 'src/index.html',
        favicon: 'src/public/favicon.ico',
        publicPath: DEPLOY_PATH,
        templateParameters: {
          CESIUM_BASE_URL: `${DEPLOY_PATH}/${cesiumBaseUrl}/`, // Pass the base URL to the template
          ROLLBAR_SCRIPT: rollbarScript
        }
      })] : []),
      ...(DEPLOY_PATH ? [new HtmlWebpackPlugin({
        filename: 'report-item/index-top.html',
        chunks: ['report-item'],
        template: 'src/report-item/index.html',
        favicon: 'src/public/favicon.ico',
        publicPath: `../${DEPLOY_PATH}`,
        templateParameters: {
          CESIUM_BASE_URL: `${DEPLOY_PATH}/${cesiumBaseUrl}/`, // Pass the base URL to the template
        }
      })] : []),
      new CopyWebpackPlugin({
        patterns: [
          { from: 'src/public' },
          // Blockly's sounds and icons, matching the installed version (the inject options' media path)
          { from: 'node_modules/blockly/media', to: 'blockly/media' },
          { from: 'node_modules/@cesium/engine/Build/Workers', to: `${cesiumBaseUrl}/Workers` },
          { from: 'node_modules/@cesium/engine/Build/ThirdParty', to: `${cesiumBaseUrl}/ThirdParty` },
          { from: 'node_modules/@cesium/engine/Source/Assets', to: `${cesiumBaseUrl}/Assets` }
        ]
      })
    ]
  };
};
