/**
 * Note: When using the Node.JS APIs, the config file
 * doesn't apply. Instead, pass options directly to the APIs.
 *
 * All configuration options: https://remotion.dev/docs/config
 */

import { Config } from "@remotion/cli/config";

Config.setRspack(true);
Config.setVideoImageFormat("jpeg");
Config.setOverwriteOutput(true);
Config.setDefaultPremountInSeconds(2);

// Remotion's bundled headless Chrome needs macOS 15+. On older macOS, fall back to the
// installed Google Chrome (override with REMOTION_BROWSER=/path/to/chrome).
import fs from "node:fs";
import os from "node:os";
const installedChrome = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const darwinMajor = Number(os.release().split(".")[0]);
const browser =
  process.env.REMOTION_BROWSER ??
  (process.platform === "darwin" && darwinMajor < 24 && fs.existsSync(installedChrome) ? installedChrome : null);
if (browser) Config.setBrowserExecutable(browser);

// With the installed Chrome, rendering in several tabs at once captures some frames shifted by
// ~4px, which makes the whole video shake. One tab renders cleanly and was also faster on a
// 4-core Mac (36s vs 72s for 150 frames). Override with REMOTION_CONCURRENCY if needed.
if (browser) Config.setConcurrency(Number(process.env.REMOTION_CONCURRENCY ?? 1));
