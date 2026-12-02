import { build } from "esbuild";

await build({
  entryPoints: ["src/main.ts"],
  bundle: true,
  external: ["obsidian", "electron", "@codemirror/*", "@lezer/*"],
  format: "cjs",
  platform: "browser",
  target: "es2020",
  outfile: "main.js",
  banner: { js: "/* Dynamic Links | MIT License */" },
  logLevel: "info"
});
