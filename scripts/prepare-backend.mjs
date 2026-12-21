#!/usr/bin/env node
/**
 * 准备随桌面客户端分发的本地后端资源：
 *   1. 在独立临时目录构建 super-shell-server.jar（不干扰本机正在运行的后端进程，也不受 jar 文件占用影响）
 *   2. 复制 jar 到 src-tauri/resources/backend/
 *   3. 使用本机 JDK 17 的 jlink 生成精简 JRE 到 src-tauri/resources/backend/runtime/
 *
 * 用法（在客户端根目录执行）：
 *   node scripts/prepare-backend.mjs                # 完整流程（构建 jar + 生成 JRE）
 *   node scripts/prepare-backend.mjs --skip-maven   # 复用后端 target 里现有 jar
 *   node scripts/prepare-backend.mjs --skip-jar     # 只生成 JRE
 *   node scripts/prepare-backend.mjs --skip-runtime # 只准备 jar
 *
 * 可用环境变量：
 *   SUPER_SHELL_SERVER_DIR   后端工程目录（默认 D:/idea projects/super-shell-server）
 *   SUPER_SHELL_MAVEN_HOME   Maven 安装目录（默认探测 D:/Maven/apache-maven-3.9.4）
 *   SUPER_SHELL_JAVA_HOME    JDK 17 目录（用于 jlink，默认自动探测）
 */
import { cp, mkdir, mkdtemp, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { spawnSync } from "node:child_process";
import process from "node:process";

const clientRoot = process.cwd();
const args = new Set(process.argv.slice(2));
const SERVER_MODULES = [
  "super-shell-server-api",
  "super-shell-server-types",
  "super-shell-server-domain",
  "super-shell-server-case",
  "super-shell-server-infrastructure",
  "super-shell-server-trigger",
  "super-shell-server-app",
];

function fail(message) {
  console.error(`\n[FAIL] ${message}`);
  process.exit(1);
}

function ok(message) {
  console.log(`[ OK ] ${message}`);
}

function info(message) {
  console.log(`[INFO] ${message}`);
}

function run(command, commandArgs, options = {}) {
  const result = spawnSync(command, commandArgs, {
    stdio: "inherit",
    ...options,
  });
  if (result.error) {
    throw result.error;
  }
  if (result.status !== 0) {
    throw new Error(`命令执行失败（退出码 ${result.status}）：${command} ${commandArgs.join(" ")}`);
  }
}

function firstExisting(paths) {
  for (const candidate of paths) {
    if (candidate && existsSync(candidate)) return candidate;
  }
  return null;
}

function resolveServerDir() {
  const candidates = [
    process.env.SUPER_SHELL_SERVER_DIR,
    "D:/idea projects/super-shell-server",
    resolve(clientRoot, "../super-shell-server"),
    resolve(clientRoot, "../../super-shell-server"),
  ].filter(Boolean);
  const found = firstExisting(candidates);
  if (!found) {
    fail(
      "找不到后端工程目录 super-shell-server。\n" +
        "请设置环境变量 SUPER_SHELL_SERVER_DIR 指向后端根目录后重试。",
    );
  }
  return resolve(found);
}

function resolveMavenHome() {
  const candidates = [
    process.env.SUPER_SHELL_MAVEN_HOME,
    process.env.MAVEN_HOME,
    "D:/Maven/apache-maven-3.9.4",
    "C:/apache-maven-3.9.4",
    "C:/Program Files/apache-maven-3.9.4",
  ].filter(Boolean);
  const found = firstExisting(candidates);
  if (found && existsSync(join(found, "boot", "plexus-classworlds-2.7.0.jar"))) {
    return found;
  }
  return null;
}

function resolveJdkHome() {
  const candidates = [
    process.env.SUPER_SHELL_JAVA_HOME,
    process.env.JAVA_HOME,
    "D:/Java/jdk-17.0.9",
    "C:/Program Files/Java/jdk-17",
    "C:/Program Files/Eclipse Adoptium/jdk-17",
  ].filter(Boolean);
  for (const candidate of candidates) {
    if (existsSync(join(candidate, "bin", "jlink.exe")) || existsSync(join(candidate, "bin", "jlink"))) {
      return candidate;
    }
  }
  const where = process.platform === "win32" ? "where.exe" : "which";
  const result = spawnSync(where, ["jlink"], { encoding: "utf8" });
  if (result.status === 0) {
    const line = result.stdout.split(/\r?\n/).find(Boolean);
    if (line) {
      return resolve(dirname(line), "..");
    }
  }
  return null;
}

async function stageServerSources(serverDir, stagingDir) {
  await cp(join(serverDir, "pom.xml"), join(stagingDir, "pom.xml"));
  for (const module of SERVER_MODULES) {
    const sourceModule = join(serverDir, module);
    const targetModule = join(stagingDir, module);
    await mkdir(targetModule, { recursive: true });
    await cp(join(sourceModule, "pom.xml"), join(targetModule, "pom.xml"));
    await cp(join(sourceModule, "src"), join(targetModule, "src"), { recursive: true });
  }
}

/**
 * 在临时目录构建 jar：即使本机正跑着旧后端（Windows 下会锁住 target/super-shell-server.jar），
 * 也不会出现 Spring Boot repackage 重命名失败。
 */
async function buildServerJar(serverDir) {
  const targetJar = join(serverDir, "super-shell-server-app", "target", "super-shell-server.jar");
  if (args.has("--skip-maven")) {
    info("已指定 --skip-maven，复用现有后端 jar，不执行 Maven 构建");
    return { jarPath: targetJar, cleanup: async () => {} };
  }

  info(`开始构建后端 jar（隔离临时目录，避免占用本机正在运行的后端）：${serverDir}`);
  const stagingDir = await mkdtemp(join(tmpdir(), "super-shell-client-backend-"));
  try {
    await stageServerSources(serverDir, stagingDir);
    const mavenHome = resolveMavenHome();
    if (mavenHome) {
      const plexus = join(mavenHome, "boot", "plexus-classworlds-2.7.0.jar");
      const mvnArgs = [
        "-cp",
        plexus,
        `-Dclassworlds.conf=${join(mavenHome, "bin", "m2.conf")}`,
        `-Dmaven.home=${mavenHome}`,
        `-Dmaven.multiModuleProjectDirectory=${stagingDir}`,
        "org.codehaus.plexus.classworlds.launcher.Launcher",
        "-o",
        "-B",
        "-Dmaven.test.skip=true",
        "-pl",
        "super-shell-server-app",
        "-am",
        "package",
      ];
      const java = process.env.JAVA_HOME ? join(process.env.JAVA_HOME, "bin", "java.exe") : "java";
      run(java, mvnArgs, { cwd: stagingDir });
    } else {
      info("未检测到 Maven 安装目录，尝试使用 PATH 中的 mvn");
      const mvn = process.platform === "win32" ? "mvn.cmd" : "mvn";
      run(
        mvn,
        ["-o", "-B", "-Dmaven.test.skip=true", "-pl", "super-shell-server-app", "-am", "package"],
        { cwd: stagingDir },
      );
    }
    const builtJar = join(stagingDir, "super-shell-server-app", "target", "super-shell-server.jar");
    if (!existsSync(builtJar)) {
      throw new Error("Maven 构建完成但未找到 super-shell-server.jar");
    }
    ok("后端 Maven 构建完成（已跳过测试）");
    return {
      jarPath: builtJar,
      cleanup: async () => {
        await rm(stagingDir, { recursive: true, force: true });
      },
    };
  } catch (error) {
    await rm(stagingDir, { recursive: true, force: true });
    throw error;
  }
}

async function copyJar(jarPath, serverDir) {
  if (!existsSync(jarPath)) {
    fail(
      `未找到后端 jar：${jarPath}\n` +
        "请确认后端可构建，或去掉 --skip-maven / --skip-jar 后重试。",
    );
  }
  const destDir = join(clientRoot, "src-tauri", "resources", "backend");
  await mkdir(destDir, { recursive: true });
  const destJar = join(destDir, "super-shell-server.jar");
  await cp(jarPath, destJar);

  /* 尽量把最新 jar 也回写到后端 target，方便本地 IDE 直接使用；被运行中进程占用时忽略 */
  const targetJar = join(serverDir, "super-shell-server-app", "target", "super-shell-server.jar");
  if (resolve(jarPath) !== resolve(targetJar)) {
    try {
      await cp(jarPath, targetJar);
    } catch {
      info("后端 target/super-shell-server.jar 正被运行中的进程占用，跳过回写（不影响客户端打包）");
    }
  }

  const size = (await stat(destJar)).size;
  ok(`已复制后端 jar → ${destJar}（${(size / 1024 / 1024).toFixed(1)} MB）`);
}

async function buildRuntime() {
  const jdkHome = resolveJdkHome();
  if (!jdkHome) {
    fail(
      "未找到可用的 JDK 17（需要 bin/jlink）。\n" +
        "请安装 JDK 17 并设置 SUPER_SHELL_JAVA_HOME 或 JAVA_HOME 后重试。",
    );
  }
  const jlink = join(jdkHome, "bin", process.platform === "win32" ? "jlink.exe" : "jlink");
  if (!existsSync(jlink)) {
    fail(`JDK 目录缺少 jlink：${jlink}`);
  }
  const runtimeDir = join(clientRoot, "src-tauri", "resources", "backend", "runtime");
  await rm(runtimeDir, { recursive: true, force: true });
  await mkdir(dirname(runtimeDir), { recursive: true });

  /*
   * 按后端（Spring Boot 4 + Tomcat + H2 + JSch + Spring AI/ADK）实际需要的 JDK 模块裁剪。
   * 已在真实 jar 上完成启动与 /api/health 冒烟验证；如后续后端引入新的 JDK 模块导致
   * NoClassDefFoundError，按启动日志中的模块名把对应模块追加到此清单即可。
   */
  const modules = [
    "java.base",
    "java.compiler",
    "java.desktop",
    "java.instrument",
    "java.logging",
    "java.management",
    "java.management.rmi",
    "java.naming",
    "java.net.http",
    "java.prefs",
    "java.rmi",
    "java.security.jgss",
    "java.security.sasl",
    "java.sql",
    "java.sql.rowset",
    "java.transaction.xa",
    "java.xml",
    "java.xml.crypto",
    "jdk.charsets",
    "jdk.crypto.ec",
    "jdk.crypto.cryptoki",
    "jdk.crypto.mscapi",
    "jdk.httpserver",
    "jdk.localedata",
    "jdk.management",
    "jdk.management.agent",
    "jdk.naming.dns",
    "jdk.naming.rmi",
    "jdk.net",
    "jdk.security.auth",
    "jdk.security.jgss",
    "jdk.unsupported",
    "jdk.xml.dom",
    "jdk.zipfs",
  ];
  if (process.platform !== "win32") {
    modules.splice(modules.indexOf("jdk.crypto.mscapi"), 1);
  }

  info(`使用 ${jdkHome} 的 jlink 生成精简运行时…`);
  run(jlink, [
    "--add-modules",
    modules.join(","),
    "--strip-debug",
    "--no-man-pages",
    "--no-header-files",
    "--compress=2",
    "--output",
    runtimeDir,
  ]);
  const javaBin = join(runtimeDir, "bin", process.platform === "win32" ? "java.exe" : "java");
  if (!existsSync(javaBin)) {
    fail(`jlink 未生成预期的 java 可执行文件：${javaBin}`);
  }
  ok(`精简 JRE 已生成 → ${runtimeDir}`);
}

async function main() {
  const serverDir = resolveServerDir();
  info(`客户端目录：${clientRoot}`);
  info(`后端目录：${serverDir}`);

  let built = null;
  try {
    if (!args.has("--skip-jar")) {
      built = await buildServerJar(serverDir);
      await copyJar(built.jarPath, serverDir);
    } else {
      info("已指定 --skip-jar，跳过 jar 复制");
    }

    if (!args.has("--skip-runtime")) {
      await buildRuntime();
    } else {
      info("已指定 --skip-runtime，跳过 JRE 生成");
    }
  } finally {
    if (built) await built.cleanup();
  }

  console.log("\n后端资源准备完成。下一步：pnpm package:win");
}

main().catch((error) => {
  fail(error instanceof Error ? error.message : String(error));
});
