#!/usr/bin/env node
/**
 * superShell 一键发布（Windows）：
 *   1. 同步版本号到 package.json / src-tauri/tauri.conf.json / Cargo.toml / Cargo.lock
 *   2. 调用 scripts/package-windows.mjs 构建 NSIS 安装包与便携版
 *   3. 计算安装包大小与 SHA-256，生成 latest.json 并追加 changelog.json
 *   4. 可选 --upload：先上传安装包，再上传 changelog.json，最后原子替换 latest.json
 *
 * 用法：
 *   pnpm release:win --version 0.2.0 --notes "修复自动更新" --notes "新增更新日志"
 *   pnpm release:win --version 0.2.0 --notes "重大架构升级" --mandatory
 *   pnpm release:win --version 0.2.0 --notes "常规更新" --skip-prepare --upload
 *
 * 环境变量：
 *   SUPER_SHELL_RELEASE_PUBLIC_BASE  官网更新目录 URL，默认 https://term.xiaolin.help/updates
 *   SUPER_SHELL_RELEASE_HOST         SSH 目标，默认 root@154.8.205.66
 *   SUPER_SHELL_RELEASE_DIR          服务器发布目录，默认 /opt/supershell-site/releases
 */
import { createHash } from "node:crypto";
import { createReadStream, existsSync } from "node:fs";
import { copyFile, link, mkdir, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";

const clientRoot = process.cwd();
const releaseRoot = join(clientRoot, "release");
const updateRoot = join(releaseRoot, "update");
const publicBase = (process.env.SUPER_SHELL_RELEASE_PUBLIC_BASE || "https://term.xiaolin.help/updates").replace(/\/+$/, "");
const releaseHost = process.env.SUPER_SHELL_RELEASE_HOST || "root@154.8.205.66";
const remoteDir = process.env.SUPER_SHELL_RELEASE_DIR || "/opt/supershell-site/releases";

function fail(message) {
  console.error(`\n[FAIL] ${message}`);
  process.exit(1);
}

function info(message) {
  console.log(`[INFO] ${message}`);
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`命令执行失败（退出码 ${result.status}）：${command} ${args.join(" ")}`);
  }
}

function parseArgs(argv) {
  const options = {
    version: "",
    notes: [],
    notesFiles: [],
    mandatory: false,
    minSupportedVersion: "",
    upload: false,
    skipBuild: false,
    skipPrepare: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--version") options.version = argv[++index] ?? "";
    else if (arg === "--notes") {
      const note = argv[++index];
      if (note) options.notes.push(note);
    } else if (arg === "--notes-file") {
      const file = argv[++index];
      if (!file) fail("--notes-file 需要文件路径");
      options.notesFiles.push(file);
    } else if (arg === "--mandatory") options.mandatory = true;
    else if (arg === "--min-supported") options.minSupportedVersion = argv[++index] ?? "";
    else if (arg === "--upload") options.upload = true;
    else if (arg === "--skip-build") options.skipBuild = true;
    else if (arg === "--skip-prepare") options.skipPrepare = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "用法：pnpm release:win --version <x.y.z> --notes \"更新内容\" [--notes \"...\"]",
          "      [--mandatory] [--min-supported <x.y.z>] [--skip-prepare] [--skip-build] [--upload]",
        ].join("\n"),
      );
      process.exit(0);
    } else {
      fail(`未知参数：${arg}`);
    }
  }
  return options;
}

async function readNotesFile(file) {
  const raw = await readFile(file, "utf8");
  return raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => line.replace(/^[-*]\s*/, ""));
}

function replaceOnce(content, pattern, replacement, label) {
  if (!pattern.test(content)) fail(`无法在 ${label} 中定位版本号字段`);
  return content.replace(pattern, replacement);
}

async function syncVersionFields(version, label) {
  const packagePath = join(clientRoot, "package.json");
  const packageJson = JSON.parse(await readFile(packagePath, "utf8"));
  packageJson.version = version;
  await writeFile(packagePath, `${JSON.stringify(packageJson, null, 2)}\n`, "utf8");

  const tauriConfPath = join(clientRoot, "src-tauri", "tauri.conf.json");
  const tauriConf = JSON.parse(await readFile(tauriConfPath, "utf8"));
  tauriConf.version = version;
  await writeFile(tauriConfPath, `${JSON.stringify(tauriConf, null, 2)}\n`, "utf8");

  const cargoTomlPath = join(clientRoot, "src-tauri", "Cargo.toml");
  const cargoToml = await readFile(cargoTomlPath, "utf8");
  const nextCargoToml = replaceOnce(
    cargoToml,
    /(\[package\][\s\S]*?\nversion\s*=\s*")[^"]+(")/,
    `$1${version}$2`,
    "src-tauri/Cargo.toml",
  );
  await writeFile(cargoTomlPath, nextCargoToml, "utf8");

  const cargoLockPath = join(clientRoot, "src-tauri", "Cargo.lock");
  if (existsSync(cargoLockPath)) {
    const cargoLock = await readFile(cargoLockPath, "utf8");
    const nextCargoLock = replaceOnce(
      cargoLock,
      /(\[\[package\]\]\nname = "super-shell-client"\nversion = ")[^"]+(")/,
      `$1${version}$2`,
      "src-tauri/Cargo.lock",
    );
    await writeFile(cargoLockPath, nextCargoLock, "utf8");
  }
  info(`版本号已同步为 ${version}（${label}）`);
}

async function sha256File(filePath) {
  return new Promise((resolve, reject) => {
    const hash = createHash("sha256");
    const stream = createReadStream(filePath);
    stream.on("data", (chunk) => hash.update(chunk));
    stream.on("error", reject);
    stream.on("end", () => resolve(hash.digest("hex")));
  });
}

function parseVersion(value) {
  return String(value)
    .trim()
    .replace(/^v/i, "")
    .split(/[-+]/)[0]
    .split(".")
    .map((part) => Number.parseInt(part, 10) || 0);
}

function compareVersionDesc(left, right) {
  const a = parseVersion(left);
  const b = parseVersion(right);
  const length = Math.max(a.length, b.length);
  for (let index = 0; index < length; index += 1) {
    const diff = (b[index] ?? 0) - (a[index] ?? 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function normalizeReleases(value) {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (entry) =>
      entry &&
      typeof entry === "object" &&
      typeof entry.version === "string" &&
      entry.version.trim(),
  );
}

async function fetchRemoteChangelog() {
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const response = await fetch(`${publicBase}/changelog.json?ts=${Date.now()}`, {
        signal: controller.signal,
        cache: "no-store",
      });
      if (!response.ok) return [];
      const data = await response.json();
      return normalizeReleases(data?.releases);
    } finally {
      clearTimeout(timer);
    }
  } catch {
    return [];
  }
}

async function readLocalChangelog() {
  try {
    const raw = await readFile(join(updateRoot, "changelog.json"), "utf8");
    return normalizeReleases(JSON.parse(raw)?.releases);
  } catch {
    return [];
  }
}

async function findInstaller(version) {
  if (!existsSync(releaseRoot)) fail("release 目录不存在，请先完成打包");
  const entries = await readdir(releaseRoot);
  const exact = `superShell_${version}_x64-setup.exe`;
  if (entries.includes(exact)) return join(releaseRoot, exact);
  const fallback = entries.find(
    (name) =>
      name.toLowerCase().endsWith("_x64-setup.exe") &&
      name.includes(`_${version}_`),
  );
  if (fallback) return join(releaseRoot, fallback);
  fail(`未在 release 中找到版本 ${version} 的 NSIS 安装包（期望 ${exact}）`);
}

function ssh(remoteCommand) {
  run("ssh", ["-o", "BatchMode=yes", "-o", "ConnectTimeout=10", releaseHost, remoteCommand]);
}

function scp(localFile, remoteFile) {
  run("scp", ["-q", "-o", "BatchMode=yes", "-o", "ConnectTimeout=10", localFile, `${releaseHost}:${remoteFile}`]);
}

async function uploadRelease(setupPath, setupName) {
  info(`上传到 ${releaseHost}:${remoteDir} …`);
  ssh(`mkdir -p ${JSON.stringify(remoteDir)}`);
  const remoteSetupTemp = `${remoteDir}/.${setupName}.uploading`;
  scp(setupPath, remoteSetupTemp);
  ssh(`mv -f ${JSON.stringify(remoteSetupTemp)} ${JSON.stringify(`${remoteDir}/${setupName}`)}`);

  const remoteChangelogTemp = `${remoteDir}/.changelog.json.uploading`;
  scp(join(updateRoot, "changelog.json"), remoteChangelogTemp);
  ssh(`mv -f ${JSON.stringify(remoteChangelogTemp)} ${JSON.stringify(`${remoteDir}/changelog.json`)}`);

  const remoteManifestTemp = `${remoteDir}/.latest.json.uploading`;
  scp(join(updateRoot, "latest.json"), remoteManifestTemp);
  ssh(`mv -f ${JSON.stringify(remoteManifestTemp)} ${JSON.stringify(`${remoteDir}/latest.json`)}`);
  info("上传顺序完成：安装包 → changelog.json → latest.json（原子替换）");
}

async function ensureUpdateDir(version) {
  await mkdir(updateRoot, { recursive: true });
  const previousManifest = join(updateRoot, "latest.json");
  if (existsSync(previousManifest)) {
    try {
      const manifest = JSON.parse(await readFile(previousManifest, "utf8"));
      if (manifest.version !== version) {
        info(`release/update 将更新为 ${version}（上一份清单版本 ${manifest.version}）`);
      }
    } catch {
      /* 旧清单损坏时直接覆盖 */
    }
  }
}

async function main() {
  const options = parseArgs(process.argv.slice(2));
  const packageJson = JSON.parse(await readFile(join(clientRoot, "package.json"), "utf8"));
  const version = (options.version || packageJson.version || "").trim();
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    fail(`版本号格式无效：${version || "(空)"}，应为 x.y.z`);
  }
  if (options.minSupportedVersion && !/^\d+\.\d+\.\d+$/.test(options.minSupportedVersion)) {
    fail(`最低支持版本格式无效：${options.minSupportedVersion}，应为 x.y.z`);
  }
  for (const notesFile of options.notesFiles) {
    options.notes.push(...(await readNotesFile(notesFile)));
  }
  if (options.notes.length === 0) {
    options.notes = ["常规更新与稳定性改进"];
    console.warn("[WARN] 未传 --notes，已使用默认更新说明");
  }

  await syncVersionFields(version, options.skipBuild ? "skip-build" : "build");

  if (!options.skipBuild) {
    const args = [join(clientRoot, "scripts", "package-windows.mjs")];
    if (options.skipPrepare) args.push("--skip-prepare");
    info("开始构建安装包与便携版…");
    run(process.execPath, args, { cwd: clientRoot });
  }

  const setupPath = await findInstaller(version);
  const setupName = setupPath.split(/[\\/]/).pop();
  const setupStat = await stat(setupPath);
  const sha256 = await sha256File(setupPath);
  const publishedAt = new Date().toISOString();

  await ensureUpdateDir(version);
  const remoteReleases = await fetchRemoteChangelog();
  const localReleases = await readLocalChangelog();
  const byVersion = new Map();
  for (const entry of [...remoteReleases, ...localReleases]) {
    byVersion.set(entry.version, entry);
  }
  const newRelease = {
    version,
    publishedAt,
    mandatory: options.mandatory,
    notes: options.notes,
  };
  byVersion.set(version, newRelease);
  const releases = [...byVersion.values()].sort((a, b) => compareVersionDesc(a.version, b.version));

  const manifest = {
    version,
    mandatory: options.mandatory,
    ...(options.minSupportedVersion
      ? { minSupportedVersion: options.minSupportedVersion }
      : {}),
    publishedAt,
    notes: options.notes,
    platforms: {
      "windows-x86_64": {
        url: `${publicBase}/${setupName}`,
        fileName: setupName,
        size: setupStat.size,
        sha256,
      },
    },
  };

  await writeFile(join(updateRoot, "changelog.json"), `${JSON.stringify({ releases }, null, 2)}\n`, "utf8");
  await writeFile(join(updateRoot, "latest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  const localSetup = join(updateRoot, setupName);
  await rm(localSetup, { force: true });
  try {
    await link(setupPath, localSetup);
  } catch {
    await copyFile(setupPath, localSetup);
  }

  console.log(`[ OK ] 安装包：${setupPath}`);
  console.log(`[ OK ] 版本：${version}（${options.mandatory ? "重大改动 · 强制更新" : "常规更新"}）`);
  console.log(`[ OK ] SHA-256：${sha256}`);
  console.log(`[ OK ] 更新清单：${join(updateRoot, "latest.json")}`);
  console.log(`[ OK ] 更新日志：${join(updateRoot, "changelog.json")}`);

  if (options.upload) {
    await uploadRelease(setupPath, setupName);
  } else {
    info("未指定 --upload：请将 release/update 下的清单与安装包手动上传到服务器");
  }
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
