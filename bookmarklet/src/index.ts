import { runBookmarklet } from "./run";

// Both are filled in by esbuild `define` at build time (bookmarklet/build.mjs).
declare const __APP_ADDRESS__: string;
declare const __BOOKMARKLET_VERSION__: string;

void runBookmarklet({ appAddress: __APP_ADDRESS__, version: __BOOKMARKLET_VERSION__ });
