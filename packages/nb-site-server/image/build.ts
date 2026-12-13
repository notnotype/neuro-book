/**
 * 打官方站的镜像（包脚本 `build:image`）：在构建机上用 `Bun.build` 把进程入口打成单个 `server.js`，连同 Dockerfile 放进
 * `dist/image/`，再以这个目录为构建上下文 `docker build`。镜像里不跑 `bun install`：根 `package.json` 带着旧应用的整套依赖
 * 与 `postinstall`，在镜像里装工作区要逐个拷各包的清单（w00037 t05 计划的技术选型一节）。
 *
 * 构建上下文只有 `dist/image/`，仓库根的 `.dockerignore`（给旧应用写的）不参与。
 * 迁移的 SQL 经 `with {type: "text"}` 导入，打包时已内联进 `server.js`；`bun:sqlite`、`bun:ffi`（nb-flock）是运行时内置模块，
 * 不进产物，所以基础镜像的 Bun 要提供它们，见 Dockerfile 的说明。
 *
 * 官方站的网页（`nb-site-web`）也在这里构建：跑它的包脚本 `build`（`vite build`），用 `--outDir` 直接写进 `dist/image/web/`，
 * 镜像里由 `NB_SITE_WEB_DIR=/app/web` 交给进程发（`site.operations` 输出 12）。不写前端包自己的 `dist/`：前端的 `test:e2e`
 * 也先清空再写那个目录、再对着它跑，两边同时跑时会互相覆盖。前端包是本包的开发依赖，经包名解析它的位置，
 * 不按相对路径找兄弟目录；本包的源码不导入它（`src/architecture.test.ts`）。
 *
 * 用法：`bun run build:image [--no-docker] [--tag <名字>]`。`--no-docker` 只出产物（CI 的合同测试对着它跑）；`--tag` 缺省
 * `nb-site:local`。不推送镜像。
 */

import {copyFile, rm, stat} from "node:fs/promises";
import {dirname, join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";

const PACKAGE_ROOT = resolve(import.meta.dir, "..");
const OUT_DIR = join(PACKAGE_ROOT, "dist", "image");
/** 前端包的根目录：在这里跑它的构建，它的 `vite.config.ts` 才找得到。 */
const WEB_PACKAGE_ROOT = dirname(fileURLToPath(import.meta.resolve("@notnotype/nb-site-web/package.json")));
const WEB_OUT_DIR = join(OUT_DIR, "web");
const NOVELS_WEB_PACKAGE_ROOT = dirname(fileURLToPath(import.meta.resolve("@notnotype/nb-site-novels-web/package.json")));
const NOVELS_WEB_OUT_DIR = join(OUT_DIR, "novels-web");
const MARKET_WEB_PACKAGE_ROOT = dirname(fileURLToPath(import.meta.resolve("@notnotype/nb-site-market-web/package.json")));
const MARKET_WEB_OUT_DIR = join(OUT_DIR, "market-web");
const {values} = parseArgs({
    args: process.argv.slice(2),
    options: {
        "no-docker": {type: "boolean", default: false},
        tag: {type: "string", default: "nb-site:local"},
    },
    strict: true,
});

// dist/ 被 .gitignore 忽略，整个目录都是上一次构建的产物；先清掉，免得旧文件（例如改名前的产物）混进构建上下文。
await rm(OUT_DIR, {recursive: true, force: true});

const result = await Bun.build({
    entrypoints: [join(PACKAGE_ROOT, "src", "main.ts")],
    target: "bun",
    outdir: OUT_DIR,
    naming: {entry: "server.[ext]"},
    sourcemap: "linked",
});
if (!result.success) {
    for (const message of result.logs) console.error(message);
    process.exit(1);
}
await copyFile(join(import.meta.dir, "Dockerfile"), join(OUT_DIR, "Dockerfile"));
const server = result.outputs.find((output) => output.kind === "entry-point");
console.log(`built ${server?.path ?? join(OUT_DIR, "server.js")} (${String(server?.size ?? 0)} bytes)`);

// 每次都从源码重新构建网页。`--outDir` 盖过前端配置里的产物目录，要给绝对路径：前端配置的根是 `src/`，相对路径按它算。
const webBuild = Bun.spawn([process.execPath, "run", "build", "--outDir", WEB_OUT_DIR], {cwd: WEB_PACKAGE_ROOT, stdio: ["ignore", "inherit", "inherit"]});
const webExitCode = await webBuild.exited;
if (webExitCode !== 0) {
    console.error(`nb-site-web build exited with ${String(webExitCode)}`);
    process.exit(1);
}
// 进程启动时同样要求有 `index.html`（`NB_SITE_WEB_DIR` 的 `no_index`）且核对 `legal-manifest.json`（输出 15）；在这里先查，免得打出一个起不来的镜像。
if (!(await stat(join(WEB_OUT_DIR, "index.html")).then((info) => info.isFile(), () => false))) {
    console.error("nb-site-web build did not produce index.html");
    process.exit(1);
}
if (!(await stat(join(WEB_OUT_DIR, "legal-manifest.json")).then((info) => info.isFile(), () => false))) {
    console.error("nb-site-web build did not produce legal-manifest.json");
    process.exit(1);
}
console.log(`built nb-site-web into ${WEB_OUT_DIR}`);

// 构建小说站前端（nb-site-novels-web），并将账号站产出的 legal-manifest.json 复制过去保持一致（I3）。
const novelsWebBuild = Bun.spawn([process.execPath, "run", "build", "--outDir", NOVELS_WEB_OUT_DIR], {cwd: NOVELS_WEB_PACKAGE_ROOT, stdio: ["ignore", "inherit", "inherit"]});
const novelsWebExitCode = await novelsWebBuild.exited;
if (novelsWebExitCode !== 0) {
    console.error(`nb-site-novels-web build exited with ${String(novelsWebExitCode)}`);
    process.exit(1);
}
if (!(await stat(join(NOVELS_WEB_OUT_DIR, "index.html")).then((info) => info.isFile(), () => false))) {
    console.error("nb-site-novels-web build did not produce index.html");
    process.exit(1);
}
await copyFile(join(WEB_OUT_DIR, "legal-manifest.json"), join(NOVELS_WEB_OUT_DIR, "legal-manifest.json"));
const webManifest = await Bun.file(join(WEB_OUT_DIR, "legal-manifest.json")).text();
const novelsManifest = await Bun.file(join(NOVELS_WEB_OUT_DIR, "legal-manifest.json")).text();
if (webManifest !== novelsManifest) {
    console.error("legal-manifest.json mismatch between web and novels-web");
    process.exit(1);
}
console.log(`built nb-site-novels-web into ${NOVELS_WEB_OUT_DIR}`);

// 构建市场网页（nb-site-market-web），同样复制账号站的 legal-manifest.json 并核对一致。
const marketWebBuild = Bun.spawn([process.execPath, "run", "build", "--outDir", MARKET_WEB_OUT_DIR], {cwd: MARKET_WEB_PACKAGE_ROOT, stdio: ["ignore", "inherit", "inherit"]});
const marketWebExitCode = await marketWebBuild.exited;
if (marketWebExitCode !== 0) {
    console.error(`nb-site-market-web build exited with ${String(marketWebExitCode)}`);
    process.exit(1);
}
if (!(await stat(join(MARKET_WEB_OUT_DIR, "index.html")).then((info) => info.isFile(), () => false))) {
    console.error("nb-site-market-web build did not produce index.html");
    process.exit(1);
}
await copyFile(join(WEB_OUT_DIR, "legal-manifest.json"), join(MARKET_WEB_OUT_DIR, "legal-manifest.json"));
if (webManifest !== (await Bun.file(join(MARKET_WEB_OUT_DIR, "legal-manifest.json")).text())) {
    console.error("legal-manifest.json mismatch between web and market-web");
    process.exit(1);
}
console.log(`built nb-site-market-web into ${MARKET_WEB_OUT_DIR}`);
if (!values["no-docker"]) {
    const docker = Bun.spawn(["docker", "build", "--tag", values.tag, OUT_DIR], {stdio: ["ignore", "inherit", "inherit"]});
    const exitCode = await docker.exited;
    if (exitCode !== 0) {
        console.error(`docker build exited with ${String(exitCode)}`);
        process.exit(1);
    }
    console.log(`built image ${values.tag}`);
}
