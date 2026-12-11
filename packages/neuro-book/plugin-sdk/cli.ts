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
import {createPlugin, PluginCreateError, repositoryNameOf} from "./create-plugin";
import {runDev} from "./dev";
import {createMarketKey, MARKET_KEY_FILE, MarketSignError, signMarketIndex} from "./market-sign";
import {packPlugin, PluginPackError} from "./plugin-package";

const USAGE = `用法：
  nbooke create <目录> [--publisher <段>] [--name <段>] [--sdk <依赖写法>]
  nbooke build [作者目录，缺省 .] [--out <目录>，缺省 <作者目录>/dist] [--clean] [--dev] [--verbose]
  nbooke pack [构建目录，缺省 ./dist] [--out <目录>，缺省 ./release]
  nbooke dev [作者目录，缺省 .] [--state-root <目录>，缺省 <作者目录>/.nbook-dev] [--no-open]
  nbooke market keygen [--out <文件>，缺省 ./${MARKET_KEY_FILE}]
  nbooke market sign <索引文件> --key <私钥文件>`;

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
    console.log(`发布前：仓库名用 ${repositoryNameOf(result.name)}（插件 id 不带这个前缀）；把 --publisher 的缺省值 my 换成自己的发布者；加上 LICENSE 与 package.json 的 license。规则见包里的 GUIDELINES.md`);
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

/** 市场维护者的两条命令：生成签名钥匙、给索引签名。 */
async function market(args: ReadonlyArray<string>): Promise<number> {
    const [action, ...rest] = args;
    if (action === "--help" || action === "-h") return usage();
    if (action === "keygen") {
        const {values, positionals} = parseArgs({args: rest, options: {out: {type: "string"}, help: {type: "boolean", short: "h"}}, allowPositionals: true});
        if (values.help === true) return usage();
        if (positionals.length > 0) throw new UsageError("market keygen 不带参数，文件名用 --out 给");
        const result = await createMarketKey(values.out ?? MARKET_KEY_FILE);
        console.log(`已生成私钥：${result.file}（自己保存好，不要提交进仓库；丢失或泄露后只能换钥，让用户用新公钥重新添加市场）`);
        console.log(`公钥：${result.publicKey.text}`);
        console.log(`钥 id：${result.publicKey.keyId}`);
        return 0;
    }
    if (action === "sign") {
        const {values, positionals} = parseArgs({args: rest, options: {key: {type: "string"}, help: {type: "boolean", short: "h"}}, allowPositionals: true});
        if (values.help === true) return usage();
        if (positionals.length !== 1 || values.key === undefined) throw new UsageError("market sign 要一个索引文件与 --key <私钥文件>");
        const result = await signMarketIndex(positionals[0]!, values.key);
        console.log(`已签名：${result.file}`);
        console.log(`钥 id：${result.signature.keyId}`);
        console.log(`有效到 ${result.signature.validUntil}，到期前要重新签；索引改了也要重新签。`);
        return 0;
    }
    throw new UsageError(action === undefined ? "market 要 keygen 或 sign" : `不认识的子命令：market ${action}`);
}

/**
 * 开发循环：Ctrl-C（SIGINT）、SIGTERM、SIGHUP 都是“停止监视”，自己起的实例有序停止后以 0 退出；有序停止期间再收到一个信号就强制结束
 * 实例、以 130 退出（服务端排空卡住时用户还有办法退出）。
 */
async function dev(args: ReadonlyArray<string>): Promise<number> {
    const {values, positionals} = parseArgs({args: [...args], options: {"state-root": {type: "string"}, "no-open": {type: "boolean"}, help: {type: "boolean", short: "h"}}, allowPositionals: true});
    if (values.help === true) return usage();
    if (positionals.length > 1) throw new UsageError("dev 至多一个作者目录");
    const root = resolve(positionals[0] ?? ".");
    const stop = new AbortController();
    const force = new AbortController();
    const onSignal = (): void => {
        if (stop.signal.aborted) force.abort();
        else stop.abort();
    };
    const signals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;
    for (const name of signals) process.on(name, onSignal);
    try {
        return await runDev({root, stateRoot: values["state-root"] === undefined ? join(root, ".nbook-dev") : resolve(values["state-root"]), open: values["no-open"] !== true, sdkVersion: PRODUCT_VERSION, signal: stop.signal, forceSignal: force.signal});
    } finally {
        for (const name of signals) process.off(name, onSignal);
    }
}

async function main(argv: ReadonlyArray<string>): Promise<number> {
    const [command, ...rest] = argv;
    try {
        if (command === "create") return await create(rest);
        if (command === "build") return await build(rest);
        if (command === "pack") return await pack(rest);
        if (command === "dev") return await dev(rest);
        if (command === "market") return await market(rest);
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
        if (error instanceof PluginCreateError || error instanceof MarketSignError) {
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
