/**
 * Non-React entry point: config parsing and pure helpers that can run in any
 * runtime (Node, Bun, browser) without pulling in UI code.
 */
export * from "../config";
export * from "../config/fonts";
export * from "../lib/config-tab";
export * from "../lib/docs-links";
export * from "../lib/docs-nav";
export * from "../lib/docs-paths";
export * from "../lib/docs-routing";
export * from "./export-redirects";
export * from "./http";
