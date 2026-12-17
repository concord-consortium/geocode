// see the .asset.svg rule in webpack.config.js; declared before "*.svg", so TypeScript uses it for these files
declare module "*.asset.svg" {
  const url: string;
  export default url;
}
declare module "*.svg" {
  const content: any;
  export default content;
}

declare module "*.asc";
// see the CSV rule in webpack.config.js
declare module "*.csv" {
  const url: string;
  export default url;
}
declare module "*.kml";
declare module "*.png";
// see the .vel rule in webpack.config.js
declare module "*.vel" {
  const url: string;
  export default url;
}
declare module "*.xml";

declare module "js-interpreter";

// used by libraries like React and MST to control runtime behavior
declare namespace process {
  const env: {
    NODE_ENV: string; // e.g. "development" or "production"
    [index: string]: string
  };
}
