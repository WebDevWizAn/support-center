import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shopifyCommand } from "./dev-localhost.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const shopify = shopifyCommand();
const result = spawnSync(
  shopify.command,
  [...shopify.args, "app", "env", "show"],
  { cwd: root, encoding: "utf8", shell: shopify.shell },
);

if (result.status !== 0) {
  process.stderr.write(result.stderr || "Failed to read Shopify app env.\n");
  process.exit(result.status ?? 1);
}

const values = {};
for (const line of `${result.stdout}\n${result.stderr}`.split(/\r?\n/)) {
  const match = line.match(/^\s*(SHOPIFY_API_KEY|SHOPIFY_API_SECRET|SCOPES)=(.*)$/);
  if (match) values[match[1]] = match[2].trim();
}

if (!values.SHOPIFY_API_KEY || !values.SHOPIFY_API_SECRET || !values.SCOPES) {
  process.stderr.write("Shopify app env is missing required keys.\n");
  process.exit(1);
}

values.SHOPIFY_APP_URL = "https://lymow-support-center.ou-chaohui.workers.dev";

const secretsPath = path.join(root, ".dev.vars");
fs.writeFileSync(
  secretsPath,
  Object.entries(values)
    .map(([key, value]) => `${key}=${value}`)
    .join("\n") + "\n",
);

console.log("Wrote Cloudflare secret file.");
