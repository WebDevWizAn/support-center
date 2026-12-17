import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "shopify.app.toml");
const devConfigPath = path.join(root, "shopify.app.localhost.toml");

// Dev preview rejects webhook URIs rewritten to https://localhost.
// Shopify's servers cannot call localhost, and --use-localhost still sends
// those subscriptions. Keep them in shopify.app.toml for deploy, and run
// local dev from a copy that only keeps the webhook API version.
export function withoutWebhookSubscriptions(toml) {
  const lines = toml.split(/\r?\n/);
  const kept = [];
  let skipping = false;

  for (const line of lines) {
    const trimmed = line.trim();
    if (trimmed === "[[webhooks.subscriptions]]") {
      skipping = true;
      continue;
    }
    if (skipping) {
      if (trimmed.startsWith("[") && !trimmed.startsWith("[[webhooks.subscriptions]]")) {
        skipping = false;
        kept.push(line);
      }
      continue;
    }
    kept.push(line);
  }

  return `${kept.join("\n").replace(/\n{3,}/g, "\n\n").trim()}\n`;
}

function writeDevConfig() {
  const source = fs.readFileSync(sourcePath, "utf8");
  const devConfig = withoutWebhookSubscriptions(source);
  if (devConfig.includes("[[webhooks.subscriptions]]")) {
    throw new Error("Failed to remove webhook subscriptions from the localhost config.");
  }
  if (!devConfig.includes("[webhooks]") || !devConfig.includes("api_version")) {
    throw new Error("Localhost config is missing [webhooks] api_version.");
  }
  fs.writeFileSync(devConfigPath, devConfig);
}

function removeDevConfig() {
  fs.rmSync(devConfigPath, { force: true });
}

function shopifyCommand() {
  if (process.platform !== "win32") {
    return { command: "shopify", args: [], shell: false };
  }
  const where = spawnSync("where.exe", ["shopify.cmd"], { encoding: "utf8" });
  const cmdPath = (where.stdout ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .find(Boolean);
  const entry = cmdPath
    ? path.join(path.dirname(cmdPath), "node_modules", "@shopify", "cli", "bin", "run.js")
    : "";
  if (entry && fs.existsSync(entry)) {
    return { command: process.execPath, args: [entry], shell: false };
  }
  return { command: "shopify", args: [], shell: true };
}

function start() {
  writeDevConfig();
  const shopify = shopifyCommand();
  const child = spawn(
    shopify.command,
    [
      ...shopify.args,
      "app",
      "dev",
      "--use-localhost",
      "--config",
      "shopify.app.localhost.toml",
      "--store",
      "goc-front-end-development.myshopify.com",
      ...process.argv.slice(2),
    ],
    { cwd: root, stdio: "inherit", shell: shopify.shell },
  );

  const stop = (code) => {
    removeDevConfig();
    process.exit(code ?? 1);
  };

  child.on("exit", (code) => stop(code));
  child.on("error", (error) => {
    console.error(error);
    stop(1);
  });
  process.on("exit", removeDevConfig);
  for (const signal of ["SIGINT", "SIGTERM"]) {
    process.on(signal, () => child.kill(signal));
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  start();
}
