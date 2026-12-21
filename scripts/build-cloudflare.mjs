import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reactRouterBin = path.join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "react-router.cmd" : "react-router",
);

const child = spawn(reactRouterBin, ["build"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, CLOUDFLARE: "1" },
});

child.on("exit", (code) => process.exit(code ?? 1));
