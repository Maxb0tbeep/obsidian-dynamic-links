import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const projectDirectory = fileURLToPath(new URL("..", import.meta.url));
export const artifactsDirectory = resolve(projectDirectory, ".test-artifacts");
export const testVault = resolve(artifactsDirectory, "vault");
export const testProfile = resolve(artifactsDirectory, "profile");
export const debugPort = 9333;
export const debuggingUrl = `http://127.0.0.1:${debugPort}`;
