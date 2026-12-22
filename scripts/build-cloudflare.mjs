import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const reactRouterBin = path.join(
  root,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "react-router.cmd" : "react-router",
);

function platformWorkerdPackage() {
  if (process.platform === "linux" && process.arch === "x64") {
    return "@cloudflare/workerd-linux-64";
  }
  if (process.platform === "linux" && process.arch === "arm64") {
    return "@cloudflare/workerd-linux-arm64";
  }
  if (process.platform === "darwin" && process.arch === "arm64") {
    return "@cloudflare/workerd-darwin-arm64";
  }
  if (process.platform === "darwin" && process.arch === "x64") {
    return "@cloudflare/workerd-darwin-64";
  }
  if (process.platform === "win32") {
    return "@cloudflare/workerd-windows-64";
  }
  throw new Error(`Unsupported platform: ${process.platform} ${process.arch}`);
}

function workerdPackageJsonPaths() {
  return [
    path.join(root, "node_modules", "workerd", "package.json"),
    path.join(
      root,
      "node_modules",
      "wrangler",
      "node_modules",
      "workerd",
      "package.json",
    ),
  ].filter((candidate) => fs.existsSync(candidate));
}

function run(command, args, cwd) {
  const result = spawnSync(command, args, {
    cwd,
    stdio: "inherit",
    shell: process.platform === "win32",
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function installPlatformPackage(nodeModulesDir, platformPackage, version) {
  const npmCmd = process.platform === "win32" ? "npm.cmd" : "npm";
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "workerd-bin-"));
  try {
    run(
      npmCmd,
      ["pack", `${platformPackage}@${version}`, "--pack-destination", tempDir],
      root,
    );
    const tarball = fs
      .readdirSync(tempDir)
      .find((name) => name.endsWith(".tgz"));
    if (!tarball) {
      console.error(`Failed to download ${platformPackage}@${version}`);
      process.exit(1);
    }

    const extractDir = path.join(tempDir, "extract");
    fs.mkdirSync(extractDir, { recursive: true });
    run("tar", ["-xzf", path.join(tempDir, tarball), "-C", extractDir], root);

    const targetDir = path.join(nodeModulesDir, platformPackage);
    fs.mkdirSync(path.dirname(targetDir), { recursive: true });
    fs.rmSync(targetDir, { recursive: true, force: true });
    fs.cpSync(path.join(extractDir, "package"), targetDir, { recursive: true });
  } finally {
    fs.rmSync(tempDir, { recursive: true, force: true });
  }
}

function ensureWorkerdBinary() {
  const platformPackage = platformWorkerdPackage();

  for (const packageJsonPath of workerdPackageJsonPaths()) {
    const workerdDir = path.dirname(packageJsonPath);
    const nodeModulesDir = path.dirname(workerdDir);
    const platformPackageDir = path.join(nodeModulesDir, platformPackage);
    if (fs.existsSync(platformPackageDir)) {
      continue;
    }

    const version = JSON.parse(fs.readFileSync(packageJsonPath, "utf8")).version;
    console.warn(
      `Missing ${platformPackage} for workerd@${version}; installing it before the Cloudflare build.`,
    );
    installPlatformPackage(nodeModulesDir, platformPackage, version);
    if (!fs.existsSync(platformPackageDir)) {
      console.error(
        `Failed to install ${platformPackage} into ${platformPackageDir}`,
      );
      process.exit(1);
    }
  }
}

ensureWorkerdBinary();

const child = spawn(reactRouterBin, ["build"], {
  cwd: root,
  stdio: "inherit",
  shell: process.platform === "win32",
  env: { ...process.env, CLOUDFLARE: "1" },
});

child.on("exit", (code) => process.exit(code ?? 1));
