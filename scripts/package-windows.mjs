#!/usr/bin/env node
/**
 * Windows 一键打包：
 *   1. 准备后端资源（可加 --skip-prepare 跳过，直接使用 src-tauri/resources/backend）
 *   2. tauri build --bundles nsis 生成安装包
 *   3. 额外整理一份免安装便携版目录与 zip（exe + 同级 backend/）
 *
 * 用法（客户端根目录）：
 *   pnpm package:win
 *   pnpm package:win --skip-prepare
 */
import { cp, mkdir, readdir, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";

const clientRoot = process.cwd();
const args = new Set(process.argv.slice(2));
const releaseRoot = join(clientRoot, "release");

function fail(message) {
  console.error(`\n[FAIL] ${message}`);
  process.exit(1);
}

function info(message) {
  console.log(`[INFO] ${message}`);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, { stdio: "inherit", ...options });
  if (result.error) throw result.error;
  if (result.status !== 0) {
    throw new Error(`命令执行失败（退出码 ${result.status}）：${command} ${commandArgs.join(" ")}`);
  }
}

async function findFiles(dir, predicate, recursive = false) {
  if (!existsSync(dir)) return [];
  const entries = await readdir(dir, { withFileTypes: true });
  const found = [];
  for (const entry of entries) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (recursive) found.push(...(await findFiles(full, predicate, true)));
      continue;
    }
    if (predicate(entry.name, full)) found.push(full);
  }
  return found;
}

async function main() {
  if (!args.has("--skip-prepare")) {
    run(process.execPath, [join(clientRoot, "scripts", "prepare-backend.mjs")], { cwd: clientRoot });
  }

  const jar = join(clientRoot, "src-tauri", "resources", "backend", "super-shell-server.jar");
  const runtimeJava = join(
    clientRoot,
    "src-tauri",
    "resources",
    "backend",
    "runtime",
    "bin",
    process.platform === "win32" ? "java.exe" : "java",
  );
  if (!existsSync(jar) || !existsSync(runtimeJava)) {
    fail("缺少后端资源，请先执行：pnpm backend:prepare");
  }

  info("开始 Tauri NSIS 安装包构建…");
  const tauriCli = join(
    clientRoot,
    "node_modules",
    "@tauri-apps",
    "cli",
    "tauri.js",
  );
  if (existsSync(tauriCli)) {
    run(process.execPath, [tauriCli, "build", "--bundles", "nsis"], { cwd: clientRoot });
  } else {
    run(process.platform === "win32" ? "pnpm.cmd" : "pnpm", ["tauri", "build", "--bundles", "nsis"], {
      cwd: clientRoot,
    });
  }

  const targetRelease = join(clientRoot, "src-tauri", "target", "release");
  const packageJson = JSON.parse(
    await (await import("node:fs/promises")).readFile(join(clientRoot, "package.json"), "utf8"),
  );
  const version = packageJson.version || "0.0.0";
  const installers = await findFiles(
    join(targetRelease, "bundle", "nsis"),
    (name) => name.toLowerCase().endsWith(".exe") && name.includes(`_${version}_`),
  );
  if (installers.length === 0) {
    fail(`未找到版本 ${version} 的 NSIS 安装包，请检查上方 tauri build 日志。`);
  }

  await mkdir(releaseRoot, { recursive: true });
  for (const installer of installers) {
    const dest = join(releaseRoot, installer.split(/[\\/]/).pop());
    await cp(installer, dest);
    const size = (await stat(dest)).size;
    console.log(`[ OK ] NSIS 安装包 → ${dest}（${(size / 1024 / 1024).toFixed(1)} MB）`);
  }

  /* ---------- 便携版：exe + 同级 backend/，数据首次运行写入同级 data/ ---------- */
  const rootExes = await findFiles(
    targetRelease,
    (name) => name.toLowerCase().endsWith(".exe") && !name.toLowerCase().includes("setup"),
  );
  const exe = rootExes.find((file) => /super[-_]?shell/i.test(file)) ?? rootExes[0];
  if (!exe) {
    console.warn("[WARN] 未在 target/release 找到主程序 exe，跳过便携版打包");
    return;
  }

  const portableDir = join(releaseRoot, `superShell-${version}-win-x64-portable`);
  const portableZip = join(releaseRoot, `superShell-${version}-win-x64-portable.zip`);

  await rm(portableDir, { recursive: true, force: true });
  await rm(portableZip, { force: true });
  await mkdir(portableDir, { recursive: true });
  await cp(exe, join(portableDir, "superShell.exe"));
  await cp(join(clientRoot, "src-tauri", "resources", "backend"), join(portableDir, "backend"), {
    recursive: true,
  });
  await (
    await import("node:fs/promises")
  ).writeFile(
    join(portableDir, "README.txt"),
    [
      "superShell 便携版",
      "=================",
      "1. 整个目录可复制到任意有写入权限的位置。",
      "2. 双击 superShell.exe 启动；内置 Java 17 运行时会自动拉起 backend/super-shell-server.jar。",
      "3. 首次启动会在 exe 同级自动创建 data/（数据库、日志、密钥）并初始化空库。",
      "4. 不要单独移动 exe；必须保留同级 backend/ 目录。",
      "5. 请勿同时运行两个实例（同一数据目录只允许单实例）。",
      "",
    ].join("\r\n"),
    "utf8",
  );

  info("正在压缩便携版 zip（大体积压缩可能需要几十秒）…");
  const ps = [
    "$ErrorActionPreference='Stop';",
    `Compress-Archive -Path '${portableDir.replace(/'/g, "''")}' -DestinationPath '${portableZip.replace(/'/g, "''")}' -CompressionLevel Optimal -Force`,
  ].join(" ");
  run("powershell.exe", ["-NoProfile", "-Command", ps], { cwd: clientRoot });
  const zipSize = (await stat(portableZip)).size;
  console.log(`[ OK ] 便携版目录 → ${portableDir}`);
  console.log(`[ OK ] 便携版 zip → ${portableZip}（${(zipSize / 1024 / 1024).toFixed(1)} MB）`);
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
