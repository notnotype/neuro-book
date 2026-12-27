/**
 * `nbook` 命令行本体（docs/specs/runtime/cli.md）：由入口 `main.ts` 在两条前置导入之后加载。不给子命令等于 `start`。
 *
 * commander 的错误不让它自己打印（英文、退出码 1），统一在这里按错误码换成中文、以 2 退出；它的帮助标题也换成中文。
 */

import {homedir} from "node:os";
import {createInterface} from "node:readline/promises";

import {Command, CommanderError, Option} from "commander";

import {BUN_ENGINE, PRODUCT_VERSION} from "nbook/shared/product";

import type {ExternalFlags} from "./external";
import {registerInstallUse} from "./install-use";
import type {MigrateFlags} from "./migrate";
import {CliFailure, createOutput, recordStartupWarning, type CliText} from "./output";
import {addMarket, installPlugin, listMarkets, listPlugins, refreshMarkets, removeMarket, searchPlugins, setOfficialMarketEnabled, outdatedPlugins, setPluginEnabled, setPluginPinned, uninstallPlugin, updatePlugins} from "./plugin";
import type {PluginContext} from "./plugin";
import {initSkill} from "./skill";
import {defaultStateRoot, resolveStateRoot} from "./state-root";

const TITLES: Readonly<Record<string, string>> = {"Usage:": "用法：", "Arguments:": "参数：", "Options:": "选项：", "Commands:": "命令：", "Global Options:": "全局选项："};

function versionText(): string {
    return `NeuroBook ${PRODUCT_VERSION}\nBun ${Bun.version}\n缺省状态根 ${defaultStateRoot(process.platform, process.env, homedir())}`;
}

function portOption(value: string): number {
    const port = Number(value);
    if (!/^\d+$/u.test(value) || port > 65535) throw new CliFailure("usage", {zh: `端口必须是 0 到 65535 的整数，收到 ${value}`, en: `The port must be an integer from 0 to 65535, got ${value}`}, 2);
    return port;
}

interface GlobalOptions {
    readonly stateRoot?: string;
    readonly json?: boolean;
}

function program(): Command {
    const nbook = new Command("nbook")
        .description("NeuroBook：面向长篇小说的创意写作 IDE")
        .option("--state-root <目录>", "状态根（缺省是平台的数据目录，或环境变量 NBOOK_STATE_ROOT）")
        .option("--json", "结果以一个 JSON 对象写到标准输出")
        .helpOption("-h, --help", "显示帮助")
        .helpCommand("help [命令]", "显示命令的帮助")
        .version(versionText(), "-v, --version", "显示版本")
        // commander 的用法行与命令列表写 `[options]`：自己拼，与中文标题一致；子命令的帮助也列出全局选项。
        // 对齐按终端里的显示宽度算：commander 缺省按字符数，中文一个字占两格，说明列会错开。
        .configureHelp({styleTitle: (title) => TITLES[title] ?? title, commandUsage: usageOf, subcommandTerm: termOf, showGlobalOptions: true, displayWidth: (text) => Bun.stringWidth(text)})
        .configureOutput({outputError: () => undefined})
        .exitOverride();
    nbook
        .command("start", {isDefault: true})
        .description("启动 NeuroBook（前台运行，Ctrl-C 停止）；状态根上已有实例时打开它")
        .option("--port <端口>", "HTTP 端口（不给时 4217，被占用就成对顺延；给了的端口被占用时启动失败）", portOption)
        .option("--rpc-port <端口>", "内核 RPC 端口（缺省跟着 --port 加 1，都不给时是 4218）", portOption)
        .option("--no-open", "不打开浏览器")
        .option("--safe-mode", "安全模式：不加载第三方插件")
        .option("--watch-stdin", "标准输入关闭时自动有序停止（供父进程或脚本绑定服务寿命）")
        // 内部选项（不进帮助）：父进程拉起的服务端子进程，与为一次说好的重启再拉起的那一轮（cli.md 输出 14）。
        .addOption(new Option("--serve-child").hideHelp())
        .addOption(new Option("--restarted").hideHelp())
        // 拼错的子命令会被当成缺省的 start 的参数：收下它们，在下面报“不认识的命令”。
        .allowExcessArguments()
        .action(async (options: {port?: number; rpcPort?: number; open: boolean; safeMode?: boolean; watchStdin?: boolean; serveChild?: boolean; restarted?: boolean}, command: Command) => {
            const [unknown] = command.args;
            if (unknown !== undefined) throw new CliFailure("usage", {zh: `不认识的命令 ${unknown}；可用的命令：${nbook.commands.map((each) => each.name()).join("、")}（nbook --help 查看用法）`, en: `Unknown command ${unknown}; available: ${nbook.commands.map((each) => each.name()).join(", ")}`}, 2);
            if (options.restarted === true && options.serveChild !== true) throw new CliFailure("usage", {zh: "--restarted 只能与 --serve-child 一起用", en: "--restarted only combines with --serve-child"}, 2);
            const globals = command.optsWithGlobals<GlobalOptions>();
            const stateRoot = stateRootOf(globals);
            const startOptions = {port: options.port, rpcPort: options.rpcPort, open: options.open, safeMode: options.safeMode === true};
            if (options.serveChild === true) {
                // 服务端子进程：只有它求值 OMP、加载服务端。先接管 OMP 要装的进程级处理，再加载服务端（server/omp-process.ts）。
                // --version、--help、插件管理与父进程都不碰 OMP，没装 OMP 的原生包也能用。
                await import("nbook/server/omp-process");
                const {start} = await import("./start");
                await start({stateRoot, output: createOutput(globals.json === true), env: process.env, cwd: process.cwd()}, {...startOptions, restarted: options.restarted === true});
                return;
            }
            // 父进程：先在自己的进程里问状态根上的实例（已有实例、等待、不能用都照旧在这里报告，等待期间 Ctrl-C 是缺省动作），
            // 要自己运行服务端时才拉起子进程看着它。这里不加载服务端与 OMP。
            const context = {stateRoot, output: createOutput(globals.json === true), env: process.env, cwd: process.cwd()};
            const {awaitFreeStateRoot} = await import("./existing-instance");
            if (await awaitFreeStateRoot(context, startOptions, () => Promise.resolve({taken: true as const})) === null) return;
            const {supervise} = await import("./supervise");
            process.exit(await supervise({stateRoot, json: globals.json === true, watchStdin: options.watchStdin === true, ...startOptions}, context.output));
        });
    nbook
        .command("stop")
        .description("有序停止状态根上正在运行的服务端，等它释放状态根后退出")
        .option("--yes", "有在跑的工作时也停止（会打断它们）")
        .action(async (options: {yes?: boolean}, command: Command) => {
            const globals = command.optsWithGlobals<GlobalOptions>();
            const {stop} = await import("./stop");
            await stop({stateRoot: stateRootOf(globals), output: createOutput(globals.json === true)}, {yes: options.yes === true});
        });
    nbook
        .command("restart")
        .description("重启状态根上运行的服务端：有序停止后在原端口重新拉起，等新实例就绪")
        .option("--yes", "有在跑的工作时也重启（会打断它们）")
        .action(async (options: {yes?: boolean}, command: Command) => {
            const globals = command.optsWithGlobals<GlobalOptions>();
            const {restart} = await import("./restart");
            await restart({stateRoot: stateRootOf(globals), output: createOutput(globals.json === true)}, {yes: options.yes === true});
        });
    nbook
        .command("status")
        .description("报告状态根上有没有运行中的实例（不要求实例在运行）：地址、版本、种类与状态")
        .action(async (_options: unknown, command: Command) => {
            const globals = command.optsWithGlobals<GlobalOptions>();
            const {status} = await import("./status");
            await status({stateRoot: stateRootOf(globals), output: createOutput(globals.json === true)});
        });
    const project = nbook.command("project").description("作品管理（除 check 外要求实例在运行）：列出、查看、新建、登记、检查作品；与 NeuroBook 里的 Agent 用同一批工具");
    const projectContext = async (command: Command) => {
        const globals = command.optsWithGlobals<GlobalOptions>();
        return {stateRoot: stateRootOf(globals), output: createOutput(globals.json === true), cwd: process.cwd(), env: process.env};
    };
    const callIdText = "调用号（8 到 64 个字母、数字、下划线或连字符）；重发同一次调用时带上同一个，写入不会重复";
    project
        .command("list")
        .description("列出已登记的作品：短名、书名、目录、是否在运行")
        .option("--call-id <号>", callIdText)
        .action(async (options: {callId?: string}, command: Command) => {
            const {projectList} = await import("./project");
            await projectList(await projectContext(command), options);
        });
    project
        .command("info")
        .description("查一本作品的身份与作品信息（不会打开它）")
        .argument("<引用或目录>", "作品的短名或 id，或作品目录（含里面的子目录）")
        .option("--call-id <号>", callIdText)
        .action(async (target: string, options: {callId?: string}, command: Command) => {
            const {projectInfo} = await import("./project");
            await projectInfo(await projectContext(command), target, options);
        });
    project
        .command("create")
        .description("新建一本作品：在父目录下按书名建目录、写身份文件并登记；目录已存在得 exists")
        .argument("<书名>", "书名（目录名由它生成）")
        .option("--parent <目录>", "放新作品目录的父目录，只收目录（建在当前目录下写 ./名字；缺省是用户设置的作品目录）")
        .option("--description <文字>", "简介")
        .option("--color <颜色>", "主题色，#rrggbb（小写）")
        .option("--call-id <号>", callIdText)
        .action(async (name: string, options: {parent?: string; description?: string; color?: string; callId?: string}, command: Command) => {
            const {projectCreate} = await import("./project");
            await projectCreate(await projectContext(command), name, options);
        });
    project
        .command("add")
        .description("把已有目录登记成作品；同一目录再登记得到同一本")
        .argument("<目录>", "作品目录")
        .option("--call-id <号>", callIdText)
        .action(async (directory: string, options: {callId?: string}, command: Command) => {
            const {projectAdd} = await import("./project");
            await projectAdd(await projectContext(command), directory, options);
        });
    project
        .command("check")
        .description("检查一本作品：身份与登记、文件夹清单（以及插件加进来的检查项）；不要求实例在运行，没有实例时只跑内置检查项")
        .argument("[引用或目录]", "作品的短名或 id，或作品目录（含里面的子目录）；缺省是当前目录")
        .option("--fix", "修掉标了“可修”的问题（要实例在运行，且目录已登记为作品）")
        .option("--call-id <号>", callIdText)
        .action(async (target: string | undefined, options: {fix?: boolean; callId?: string}, command: Command) => {
            const {projectCheck} = await import("./project-check");
            await projectCheck(await projectContext(command), target, options);
        });
    nbook
        .command("migrate")
        .description("把旧版本写的数据整理成这一版的格式：一部作品、状态根，或全部；先备份再改，不要求实例在运行。先关掉正开着这部作品的 NeuroBook")
        .argument("[引用或目录]", "作品的短名或 id，或作品目录（含里面的子目录）；不给时当前目录要是一部作品")
        .option("--state", "整理状态根（应用自己的数据）；nbook start 启动时也会做")
        .option("--all", "先整理状态根，再依次整理书架上的全部作品")
        .option("--status", "只看：哪些做过、哪些要做、哪些不需要，不改任何文件")
        .option("--dry-run", "预演：列出要做的并给出报告，不改任何文件")
        .option("--yes", "不再停下来确认，例如有的改动转换后不能再整次还原时照样转换")
        .action(async (target: string | undefined, options: MigrateFlags, command: Command) => {
            const {migrate} = await import("./migrate");
            await migrate(await projectContext(command), target, options);
        });
    const service = nbook.command("service").description("把 nbook start 注册成用户级系统服务，让它在后台常驻（目前只有 Linux 的 systemd）");
    const serviceContext = async (command: Command) => {
        const globals = command.optsWithGlobals<GlobalOptions>();
        const {defaultServiceContext} = await import("./service");
        return defaultServiceContext(stateRootOf(globals), createOutput(globals.json === true));
    };
    service
        .command("install")
        .description("写用户的 systemd 单元并启用、启动；单元文件内容不同又不是指向已不存在的文件时要 --yes 才覆盖")
        .option("--yes", "覆盖内容不同的已有单元")
        .action(async (options: {yes?: boolean}, command: Command) => {
            const {installService} = await import("./service");
            await installService(await serviceContext(command), {yes: options.yes === true});
        });
    service
        .command("uninstall")
        .description("停止并取消启用单元，删除单元文件")
        .action(async (_options: unknown, command: Command) => {
            const {uninstallService} = await import("./service");
            await uninstallService(await serviceContext(command));
        });
    service
        .command("status")
        .description("报告单元状态与实例的 hello 应答，并核对单元指向的 Bun 与 nbook 文件还在")
        .action(async (_options: unknown, command: Command) => {
            const {serviceStatus} = await import("./service");
            await serviceStatus(await serviceContext(command));
        });
    nbook
        .command("integrate")
        .description("把随应用的 Skill 装进外部 Agent 的 Skill 目录，让 Claude Code、Codex 知道怎样用 nbook 读写作品；不要求应用在运行")
        .argument("<agent>", "要装给哪个 Agent：claude（~/.claude/skills）或 codex（~/.agents/skills）")
        .option("--dir <目录>", "装到 <目录>/neuro-book，不按 Agent 的约定位置（相对路径按当前目录解析）")
        .option("--force", "目标已存在且内容不同时换成随包的内容（目录里多出的文件会被删掉）")
        .action(async (agent: string, options: {dir?: string; force?: boolean}, command: Command) => {
            const globals = command.optsWithGlobals<GlobalOptions>();
            const {integrate} = await import("./integrate");
            await integrate({output: createOutput(globals.json === true)}, {agent, dir: options.dir, force: options.force === true});
        });
    // 连接类命令（外部 Agent 经外部会话用工具，cli.md 输出 18 到 22）：共用的三个选项，模块都按需加载。
    const connected = (command: Command): Command =>
        command
            .option("--project <引用或目录>", "指明作品（缺省取 NBOOK_PROJECT，再取当前目录向上找到的已登记作品）")
            .option("--session <外部会话 id>", "沿用已有的外部会话（缺省取 NBOOK_SESSION，没有就自己建立或找回）")
            .option("--client <名>", "你是哪个客户端，用来区分外部会话（缺省取 NBOOK_CLIENT，再按环境认 Claude Code、Codex，认不出记 shell）");
    const externalContext = async (command: Command) => {
        const globals = command.optsWithGlobals<GlobalOptions>();
        return {stateRoot: stateRootOf(globals), output: createOutput(globals.json === true), env: process.env, cwd: process.cwd()};
    };
    const tool = nbook.command("tool").description("列出、说明与调用开放给外部 Agent 的工具：要运行中的 NeuroBook");
    connected(tool.command("list"))
        .description("列出能调用的工具，带读写等级与所属插件")
        .option("--group <组>", "只列这个组的工具")
        .action(async (options: ExternalFlags & {group?: string}, command: Command) => {
            const {listTools} = await import("./tool");
            await listTools(await externalContext(command), options, {group: options.group});
        });
    connected(tool.command("describe"))
        .description("工具的说明、参数 schema 与调用示例")
        .argument("<工具>", "列表里的名字或完整 id")
        .action(async (name: string, options: ExternalFlags, command: Command) => {
            const {describeTool} = await import("./tool");
            await describeTool(await externalContext(command), options, name);
        });
    connected(tool.command("call"))
        .description("调用工具；参数优先用 --args-file - 从标准输入传（Windows 的终端会吞掉命令行里 JSON 的引号）")
        .argument("<工具>", "完整 id、交给服务商的名字（如 canon_read）或对象方法（如 canon.edit）")
        .argument("[JSON]", "参数，一个 JSON 对象")
        .option("--args-file <文件>", "从文件读参数；写 - 从标准输入读")
        .option("--call-id <号>", "调用号（字母、数字、下划线、连字符，8 到 64 位）；不给就自己生成。结果不确定时用同一个号重试，不会重复写入")
        .option("--timeout <秒>", "到点取消调用并以 unknown-outcome 退出，不重发；不给不设上限", (value: string) => {
            const seconds = Number(value);
            if (!(seconds > 0) || !Number.isFinite(seconds)) throw new CliFailure("usage", {zh: `--timeout 必须是大于 0 的秒数，收到 ${value}`, en: `--timeout takes a number of seconds greater than 0, got ${value}`}, 2);
            return seconds;
        })
        .action(async (name: string, json: string | undefined, options: ExternalFlags & {argsFile?: string; callId?: string; timeout?: number}, command: Command) => {
            const {callTool} = await import("./tool");
            await callTool(await externalContext(command), options, {tool: name, json, argsFile: options.argsFile, callId: options.callId, timeout: options.timeout});
        });
    connected(nbook.command("session"))
        .description("建立或找回外部会话，打印会话 id、作品与是否新建；要运行中的 NeuroBook")
        .action(async (options: ExternalFlags, command: Command) => {
            const {showSession} = await import("./session");
            await showSession(await externalContext(command), options);
        });
    connected(nbook.command("context"))
        .description("打印作品、作品的规则文件与写作指引；开工先读")
        .action(async (options: ExternalFlags, command: Command) => {
            const {showContext} = await import("./session");
            await showContext(await externalContext(command), options);
        });
    connected(nbook.command("path"))
        .description("把 project://、user://、sessions:// 等资源地址换成本机文件路径")
        .argument("<地址>", "资源地址")
        .action(async (address: string, options: ExternalFlags, command: Command) => {
            const {showPath} = await import("./session");
            await showPath(await externalContext(command), options, address);
        });
    nbook
        .command("mcp")
        .description("在标准输入输出上提供 MCP，转给运行中的 NeuroBook；写进 Codex、Claude Code 这类客户端的 MCP 配置，不在终端里手动运行")
        .option("--project <引用或目录>", "绑定的作品（缺省取 NBOOK_PROJECT，再取当前目录向上找到的已登记作品；都没有就不绑）")
        .option("--client <名>", "你是哪个客户端，显示在审批卡上（缺省取 NBOOK_CLIENT，再按环境认 Claude Code、Codex，认不出记 shell）")
        .action(async (options: ExternalFlags, command: Command) => {
            const {runMcp} = await import("./mcp");
            await runMcp(await externalContext(command), options);
        });
    nbook
        .command("docs")
        .description("读 docs:// 下的产品文档；不给地址时列目录；要运行中的 NeuroBook")
        .argument("[地址]", "docs:// 下的地址")
        .action(async (address: string | undefined, _options: unknown, command: Command) => {
            const {showDocs} = await import("./docs");
            await showDocs(await externalContext(command), address);
        });
    const plugin = nbook.command("plugin").description("管理第三方插件：只写登记表，重启服务后生效");
    const pluginContext = (command: Command): PluginContext => {
        const globals = command.optsWithGlobals<GlobalOptions>();
        return {stateRoot: stateRootOf(globals), output: createOutput(globals.json === true), cwd: process.cwd()};
    };
    plugin.command("list").description("列出内置与第三方插件，以及待生效的变化").action((_options: unknown, command: Command) => listPlugins(pluginContext(command)));
    plugin
        .command("install")
        .description("安装或升级插件：本地目录（nbooke build 的产物 dist）、插件包（nbooke pack 的产物 .nbook.zip）、GitHub 的 owner/仓库名[@版本]，或 git 地址（git+https://…#ref）")
        .argument("<来源>", "插件目录、.nbook.zip 文件，GitHub 或 git 来源写法（owner/仓库名[@版本]、github:owner/仓库名、Release 页面地址、git+https://…#ref）")
        .option("--yes", "降级、有插件会受阻、来源变了或新增服务端代码与 Agent 工具时也继续")
        .action((directory: string, options: {yes?: boolean}, command: Command) => installPlugin(pluginContext(command), directory, {yes: options.yes === true}));
    plugin.command("enable").description("启用插件").argument("<id>", "插件 id").action((id: string, _options: unknown, command: Command) => setPluginEnabled(pluginContext(command), id, true));
    plugin.command("disable").description("禁用插件").argument("<id>", "插件 id").action((id: string, _options: unknown, command: Command) => setPluginEnabled(pluginContext(command), id, false));
    plugin.command("uninstall").description("卸载插件，保留它的私有数据").argument("<id>", "插件 id").action((id: string, _options: unknown, command: Command) => uninstallPlugin(pluginContext(command), id));
    plugin.command("outdated").description("立即检查更新：列出可更新、只有不兼容的新版本与检查失败的插件").action((_options: unknown, command: Command) => outdatedPlugins(pluginContext(command)));
    plugin
        .command("update")
        .description("更新插件到来源的最新兼容版本；不给 id 时更新全部可更新的，写进登记表，重启服务后生效")
        .argument("[id...]", "要更新的插件 id")
        .option("--yes", "来源变了、安装目录被改过、新增服务端代码或 Agent 工具、有插件会受阻时也继续")
        .action((ids: string[], options: {yes?: boolean}, command: Command) => updatePlugins(pluginContext(command), ids, {yes: options.yes === true}));
    plugin.command("pin").description("固定插件的版本：不再检查与更新").argument("<id>", "插件 id").action((id: string, _options: unknown, command: Command) => setPluginPinned(pluginContext(command), id, true));
    plugin.command("unpin").description("取消固定：之后跟踪来源的最新版本").argument("<id>", "插件 id").action((id: string, _options: unknown, command: Command) => setPluginPinned(pluginContext(command), id, false));
    plugin
        .command("search")
        .description("在启用的市场的本地缓存里搜插件（不联网）：按 id、显示名、关键词与说明匹配；缓存用 plugin market refresh 更新")
        .argument("<词>", "要搜的词；写空串列出全部")
        .option("--limit <n>", "至多列出几项（1 到 200）", "20")
        .action((query: string, options: {limit?: string}, command: Command) => searchPlugins(pluginContext(command), query, options));
    const market = plugin.command("market").description("管理插件市场：官方市场预先配好，第三方市场按地址添加");
    market.command("list").description("列出市场与它们的状态").action((_options: unknown, command: Command) => listMarkets(pluginContext(command)));
    market
        .command("add")
        .description("添加第三方市场：https 地址，或 GitHub 简写 owner/仓库（取 HEAD 上的 nbook-marketplace.json）；先取一次索引并校验，成功才保存")
        .argument("<地址>", "索引的 https 地址，或 owner/仓库")
        .option("--yes", "已读过第三方市场的警告，不再拦下")
        .option("--key <公钥>", "市场的公钥（ed25519:<base64>）：给了就验索引的签名，验不过不添加、之后刷新也不收")
        .action((address: string, options: {yes?: boolean; key?: string}, command: Command) => addMarket(pluginContext(command), address, {yes: options.yes === true, ...(options.key === undefined ? {} : {publicKey: options.key})}));
    market.command("remove").description("移除第三方市场：从它装的插件照常使用，但不再检查更新，它的封禁不再生效").argument("<key>", "市场的名字（plugin market list 的第一列）").action((key: string, _options: unknown, command: Command) => removeMarket(pluginContext(command), key));
    market.command("refresh").description("刷新市场的索引；不给名字时刷新全部启用且已开放的市场").argument("[key]", "市场的名字").action((key: string | undefined, _options: unknown, command: Command) => refreshMarkets(pluginContext(command), key));
    market.command("enable").description("启用官方市场").argument("<key>", "只能是 official").action((key: string, _options: unknown, command: Command) => setOfficialMarketEnabled(pluginContext(command), key, true));
    market.command("disable").description("停用官方市场：不浏览、不从它安装、不刷新").argument("<key>", "只能是 official").action((key: string, _options: unknown, command: Command) => setOfficialMarketEnabled(pluginContext(command), key, false));
    const skill = nbook.command("skill").description("管理 Skill");
    skill
        .command("init")
        .description("初始化一个 Skill 的依赖：按 bun.lock 安装，不运行安装脚本；不要求应用在运行")
        .argument("<id>", "Skill 的 id，或用户 Skill 的名字")
        .option("--yes", "不询问，直接初始化")
        .action(async (id: string, options: {yes?: boolean}, command: Command) => {
            const globals = command.optsWithGlobals<GlobalOptions>();
            const interrupt = new AbortController();
            const onInterrupt = () => interrupt.abort();
            process.once("SIGINT", onInterrupt);
            try {
                await initSkill({
                    stateRoot: stateRootOf(globals),
                    output: createOutput(globals.json === true),
                    interactive: process.stdin.isTTY === true,
                    confirm: async (question) => {
                        const prompt = createInterface({input: process.stdin, output: process.stderr});
                        try {
                            return /^y(es)?$/iu.test((await prompt.question(question)).trim());
                        } catch (error) {
                            // 终端里问话时按 Ctrl-C 由 readline 收下（不产生 SIGINT），问话以 ABORT_ERR 失败：当作没有确认。
                            if ((error as NodeJS.ErrnoException).code === "ABORT_ERR") return false;
                            throw error;
                        } finally {
                            prompt.close();
                        }
                    },
                    signal: interrupt.signal,
                }, id, {yes: options.yes === true});
            } finally {
                process.off("SIGINT", onInterrupt);
            }
        });
    return nbook;
}

function argumentsOf(command: Command): string[] {
    return command.registeredArguments.map((argument) => (argument.required ? `<${argument.name()}>` : `[${argument.name()}]`));
}

function usageOf(command: Command): string {
    const names: string[] = [];
    for (let current: Command | null = command; current !== null; current = current.parent) names.unshift(current.name());
    return [...names, "[选项]", ...(command.commands.length > 0 ? ["[命令]"] : []), ...argumentsOf(command)].join(" ");
}

function termOf(command: Command): string {
    return [command.name(), ...(command.options.length > 0 ? ["[选项]"] : []), ...argumentsOf(command)].join(" ");
}

function stateRootOf(globals: GlobalOptions): string {
    return resolveStateRoot({option: globals.stateRoot, env: process.env, platform: process.platform, home: homedir(), cwd: process.cwd()});
}

/**
 * commander 的错误换成中文说明；帮助与版本是正常结束。按错误码分支，选项名、命令名与建议只从英文原文的引号里取出来显示。
 * `commander.help` 有两种：`help` 子命令（退出码 0）与命令组没跟子命令（它已把帮助写到标准错误，退出码 1）。
 */
function usageFailure(error: CommanderError): CliFailure | null {
    if (error.code === "commander.helpDisplayed" || error.code === "commander.version") return null;
    if (error.code === "commander.help" && error.exitCode === 0) return null;
    const quoted = /'([^']+)'/u.exec(error.message)?.[1] ?? "";
    const suggestion = /Did you mean ([^?]+)\?/u.exec(error.message)?.[1];
    const hint: CliText = {
        zh: `${suggestion === undefined ? "" : `，是不是 ${suggestion}`}；加 --help 查看用法`,
        en: `${suggestion === undefined ? "" : `, did you mean ${suggestion}`}; see --help`,
    };
    switch (error.code) {
        case "commander.unknownOption":
            return new CliFailure("usage", {zh: `不认识的选项 ${quoted}${hint.zh}`, en: `Unknown option ${quoted}${hint.en}`}, 2);
        case "commander.unknownCommand":
            return new CliFailure("usage", {zh: `不认识的命令 ${quoted}${hint.zh}`, en: `Unknown command ${quoted}${hint.en}`}, 2);
        case "commander.help":
            return new CliFailure("usage", {zh: "缺少子命令，见上面的帮助", en: "A subcommand is required"}, 2);
        case "commander.missingArgument":
            return new CliFailure("usage", {zh: `缺少参数 <${quoted}>${hint.zh}`, en: `Missing argument <${quoted}>${hint.en}`}, 2);
        case "commander.optionMissingArgument":
            return new CliFailure("usage", {zh: `选项 ${quoted} 缺少值${hint.zh}`, en: `The option ${quoted} requires a value${hint.en}`}, 2);
        case "commander.excessArguments":
            return new CliFailure("usage", {zh: `命令 ${quoted} 不收这么多参数${hint.zh}`, en: `Too many arguments for ${quoted}${hint.en}`}, 2);
        default:
            return new CliFailure("usage", {zh: `用法错误${hint.zh}`, en: `Invalid usage${hint.en}`}, 2);
    }
}

async function main(argv: readonly string[]): Promise<number> {
    const json = argv.includes("--json");
    const output = createOutput(json);
    if (!Bun.semver.satisfies(Bun.version, BUN_ENGINE)) {
        output.failure(new CliFailure("bun-too-old", {zh: `NeuroBook 需要 Bun ${BUN_ENGINE}，当前是 ${Bun.version}；运行 bun upgrade 后再试`, en: `NeuroBook requires Bun ${BUN_ENGINE}, this is ${Bun.version}; run bun upgrade`}, 2));
        return 2;
    }
    // 在做任何事之前（包括 --version、--help）：桌面版终端里的 nbook 登记在用这份安装（cli.md 输出 26）。
    const use = await registerInstallUse(process.execPath);
    if (use.kind === "updating") {
        output.failure(new CliFailure("desktop-updating", {zh: "NeuroBook 正在更新，稍后再试", en: "NeuroBook is updating; retry later"}));
        return 1;
    }
    if (use.kind === "lock-failed") recordStartupWarning("install-lock-failed", `没能登记这次运行在用桌面版的安装（${use.error.message}）；桌面版此刻更新时可能不会等它`);
    try {
        await program().parseAsync(argv, {from: "user"});
        return 0;
    } catch (error) {
        // portOption 在 commander 解析参数时抛出，commander 把它原样往外抛。
        const failure = error instanceof CommanderError ? usageFailure(error) : error instanceof CliFailure ? error : null;
        if (error instanceof CommanderError && failure === null) return 0;
        if (failure === null) throw error;
        output.failure(failure);
        return failure.exitCode;
    }
}

process.exit(await main(process.argv.slice(2)));
