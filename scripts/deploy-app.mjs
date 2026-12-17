import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { shopifyCommand, withoutWebhookSubscriptions } from "./dev-localhost.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sourcePath = path.join(root, "shopify.app.toml");
const deployConfigPath = path.join(root, "shopify.app.cms.toml");

const source = fs.readFileSync(sourcePath, "utf8");
const deployConfig = withoutWebhookSubscriptions(source);
if (deployConfig.includes("[[webhooks.subscriptions]]")) {
  throw new Error("Failed to remove webhook subscriptions from the deploy config.");
}
fs.writeFileSync(deployConfigPath, deployConfig);

const shopify = shopifyCommand();
const child = spawn(
  shopify.command,
  [
    ...shopify.args,
    "app",
    "deploy",
    "--config",
    "cms",
    ...process.argv.slice(2),
  ],
  { cwd: root, stdio: "inherit", shell: shopify.shell },
);

child.on("exit", (code) => process.exit(code ?? 1));
child.on("error", (error) => {
  console.error(error);
  process.exit(1);
});
