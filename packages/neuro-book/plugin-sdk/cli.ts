/**
 * 作者命令 `nbooke`（docs/specs/runtime/plugin-api.md 的“作者工具”），SDK 包的 bin：`build:sdk` 把它打包成 `cli.js`，
 * 模板目录 `template/` 放在它旁边。只用 Bun 运行（`cli.js` 的抬头行是 `bun`）。这个模块只作命令入口，被导入就会执行。
 *
 * 退出码：0 成功（构建、打包只有警告时也是 0，警告打到标准错误）；1 构建、打包或生成失败，标准错误逐行列出问题；2 用法不对。
 */

import {join, resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";

import {PRODUCT_VERSION} from "../src/shared/product";

import {buildPlugin, PluginBuildError} from "./build";
import {createPlugin, PluginCreateError} from "./create-plugin";
import {packPlugin, PluginPackError} from "./plugin-package";

const USAGE = `用法：
  nbooke create <目录> [--publisher <段>] [--name <段>] [--sdk <依赖写法>]
  nbooke build [作者目录，缺省 .] [--out <目录>，缺省 <作者目录>/dist] [--clean] [--dev] [--verbose]
  nbooke pack [构建目录，缺省 ./dist] [--out <目录>，缺省 ./release]`;

class UsageError extends Error {}

function usage(): number {
    console.log(USAGE);
    return 0;
}

async function create(args: ReadonlyArray<string>): Promise<number> {
    const {values, positionals} = parseArgs({args: [...args], options: {publisher: {type: "string"}, name: {type: "string"}, sdk: {type: "string"}, help: {type: "boolean", short: "h"}}, allowPositionals: true});
    if (values.help === true) return usage();
    const directory = positionals[0];
    if (directory === undefined || positionals.length > 1) throw new UsageError("create 要一个目录");
    const result = await createPlugin({
        directory,
        ...(values.publisher === undefined ? {} : {publisher: values.publisher}),
        ...(values.name === undefined ? {} : {name: values.name}),
        ...(values.sdk === undefined ? {} : {sdk: values.sdk}),
        templateDir: fileURLToPath(new URL("./template/", import.meta.url)),
        sdkVersion: PRODUCT_VERSION,
    });
    console.log(`已生成插件 ${result.id}：${result.directory}`);
    console.log("下一步：");
    console.log(`  cd ${result.directory}`);
    console.log("  bun install          # 装上模板补的依赖");
    console.log("  bun run typecheck    # 类型检查（vue-tsc 用 Node 运行，要装有 Node）");
    console.log("  bun run build        # 产物在 dist/");
    console.log(`  nbook plugin install ${join(result.directory, "dist")}   # 装进 NeuroBook（要先 bun add -g @notnotype/neuro-book），重启服务后生效`);
    console.log("  也可以在 NeuroBook 的“设置 → 插件”里点“安装…”，填同一个路径");
    return 0;
}

async function build(args: ReadonlyArray<string>): Promise<number> {
    const {values, positionals} = parseArgs({args: [...args], options: {out: {type: "string"}, clean: {type: "boolean"}, dev: {type: "boolean"}, verbose: {type: "boolean"}, help: {type: "boolean", short: "h"}}, allowPositionals: true});
    if (values.help === true) return usage();
    if (positionals.length > 1) throw new UsageError("build 至多一个作者目录");
    const root = resolve(positionals[0] ?? ".");
    const outDir = values.out === undefined ? join(root, "dist") : resolve(values.out);
    // `--clean` 只删这个插件上次的产物：`--out` 写错成别的目录时不能把它清空（构建预设核对）。
    const result = await buildPlugin({root, outDir, clean: values.clean === true, verbose: values.verbose === true, ...(values.dev === true ? {dev: {now: new Date()}} : {})});
    for (const warning of result.warnings) console.error(`警告：${warning}`);
    console.log(`已构建 ${String(result.manifest.publisher)}.${String(result.manifest.name)}@${String(result.manifest.version)}：${outDir}（${result.files.join("、")}）`);
    return 0;
}

async function pack(args: ReadonlyArray<string>): Promise<number> {
    const {values, positionals} = parseArgs({args: [...args], options: {out: {type: "string"}, help: {type: "boolean", short: "h"}}, allowPositionals: true});
    if (values.help === true) return usage();
    if (positionals.length > 1) throw new UsageError("pack 至多一个构建目录");
    const result = await packPlugin({directory: positionals[0] ?? "dist", outDir: values.out ?? "release"});
    for (const warning of result.warnings) console.error(`警告：${warning}`);
    console.log(`已打包 ${result.info.id}@${result.info.version}：${result.file}`);
    console.log(`包说明：${result.infoFile}`);
    console.log(`sha256：${result.info.sha256}（${String(result.info.size)} 字节）`);
    return 0;
}

async function main(argv: ReadonlyArray<string>): Promise<number> {
    const [command, ...rest] = argv;
    try {
        if (command === "create") return await create(rest);
        if (command === "build") return await build(rest);
        if (command === "pack") return await pack(rest);
        if (command === "--help" || command === "-h" || command === "help") return usage();
        throw new UsageError(command === undefined ? "缺少子命令" : `不认识的子命令：${command}`);
    } catch (error) {
        if (error instanceof PluginBuildError) {
            console.error(error.summary);
            for (const problem of error.problems) console.error(`  ${problem.path === "" ? problem.message : `${problem.path}：${problem.message}`}`);
            return 1;
        }
        if (error instanceof PluginPackError) {
            console.error(error.summary);
            for (const problem of error.problems) console.error(`  ${problem}`);
            return 1;
        }
        if (error instanceof PluginCreateError) {
            console.error(error.message);
            return 1;
        }
        // parseArgs 的用法错误带 `ERR_PARSE_ARGS_*` 码（不认识的开关、开关少了值）。
        if (error instanceof UsageError || (error instanceof TypeError && String((error as {code?: unknown}).code).startsWith("ERR_PARSE_ARGS_"))) {
            console.error(error.message);
            console.error(USAGE);
            return 2;
        }
        // 文件系统的错误（读不了目录、没有权限、磁盘满）：给一行原因，不打栈。
        if (error instanceof Error && typeof (error as NodeJS.ErrnoException).syscall === "string") {
            console.error(error.message);
            return 1;
        }
        throw error;
    }
}

process.exitCode = await main(process.argv.slice(2));
