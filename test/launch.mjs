import { mkdir, copyFile, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { spawn } from "node:child_process";
import { debugPort, projectDirectory, testProfile, testVault } from "./config.mjs";

const plugins = resolve(testVault, ".obsidian/plugins/dynamic-links");
await mkdir(plugins, { recursive: true });
await mkdir(testProfile, { recursive: true });
for (const name of ["main.js", "manifest.json", "styles.css"]) await copyFile(resolve(projectDirectory, name), resolve(plugins, name));
await writeFile(resolve(testVault, ".obsidian/community-plugins.json"), JSON.stringify(["dynamic-links"]));
await writeFile(resolve(testVault, ".obsidian/app.json"), JSON.stringify({ livePreview: true, showInlineTitle: false }));
await writeFile(resolve(testProfile, "obsidian.json"), JSON.stringify({ vaults: {
  "dynamic-links-test": { path: testVault, ts: Date.now(), open: true }
} }));
const executable = process.argv[2] ?? "obsidian";
const child = spawn(executable, ["--user-data-dir=" + testProfile, "--remote-debugging-port=" + debugPort], { stdio: "inherit" });
child.on("error", error => { console.error(error.message); process.exitCode = 1; });
child.on("exit", code => { process.exitCode = code ?? 1; });
