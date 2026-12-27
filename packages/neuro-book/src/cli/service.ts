/**
 * `nbook service install|uninstall|status`（docs/specs/runtime/cli.md 输出 25；w00035 t01 计划“服务形态”）：把 `nbook start --no-open`
 * 注册成用户级系统服务，让服务端在后台常驻。第一版只有 Linux 的 systemd 用户单元；其它平台以 `unsupported-platform` 拒绝，
 * macOS（LaunchAgent）与 Windows（计划任务）等实测后再加。
 *
 * 单元文件本身是纯函数的产物（`unitContent`），`status` 靠读回单元文件里的 `ExecStart` 判断它指向的两个文件还在不在，不靠
 * 再问 systemd：单元停在启动次数上限时 systemd 只会说 failed，说不出“为什么起不来”。对 systemd 的调用都经 `Systemctl`，
 * 测试注入记录调用的替身，真实的 `systemctl --user` 在发布前手动核对一次。
 */

import {createHash} from "node:crypto";
import {mkdir, readFile, realpath, rename, rm, stat, writeFile} from "node:fs/promises";
import {homedir, userInfo} from "node:os";
import {dirname, isAbsolute, join, resolve} from "node:path";

import type {InstanceInfo} from "nbook/server/instance";
import {RUN_FORM_ENV} from "nbook/shared/run-form";

import {probeInstance} from "./instance";
import {CliFailure} from "./output";
import type {Output} from "./output";
import {defaultStateRoot} from "./state-root";

/** 缺省状态根的单元名；别的状态根在后面加路径的哈希，同一台机器上可以并存。 */
const DEFAULT_UNIT = "neuro-book";

/** 提示写进 `install` 的结果（输出 25）：用户服务拿不到登录 shell 里 export 的变量。 */
const ENVIRONMENT_NOTE = "服务拿不到你在 shell 配置里设的环境变量；要用的写进 ~/.config/environment.d/neuro-book.conf，或运行 systemctl --user import-environment <变量名> 后 systemctl --user restart <单元名>";

/** 提示写进 `install` 的结果：没开 linger 时用户的 systemd 管理器随最后一个登录会话结束而停，服务跟着停，开机后也要等用户登录才起。命令只提示不代开：它改的是整个用户的系统设置。 */
const LINGER_NOTE = "用户没有开 linger：最后一个登录会话退出时服务会跟着停，开机后也要等你登录才会起；要让它常驻，运行 loginctl enable-linger";

export interface SystemctlResult {
    readonly exitCode: number;
    readonly stdout: string;
    readonly stderr: string;
}

/** 执行 `systemctl --user <参数>`。测试注入替身；缺省实现起真的进程。 */
export type Systemctl = (args: readonly string[]) => Promise<SystemctlResult>;

export const runSystemctl: Systemctl = async (args) => {
    try {
        const child = Bun.spawn(["systemctl", "--user", ...args], {stdin: "ignore", stdout: "pipe", stderr: "pipe"});
        const [stdout, stderr, exitCode] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        return {exitCode, stdout, stderr};
    } catch (error) {
        // 没有 systemctl（不是 systemd 的发行版、容器里）时 spawn 本身失败：与命令失败同样交给调用方报告。
        return {exitCode: 127, stdout: "", stderr: error instanceof Error ? error.message : String(error)};
    }
};

export interface ServiceContext {
    readonly stateRoot: string;
    readonly output: Output;
    readonly platform: NodeJS.Platform;
    /** 单元文件所在目录的根：`$XDG_CONFIG_HOME`（绝对路径）或 `~/.config`，与 systemd 查找用户单元的位置一致。 */
    readonly configHome: string;
    /** 缺省状态根；与 `stateRoot` 相同时单元名不带哈希。 */
    readonly defaultRoot: string;
    /** 写进 `ExecStart` 的 Bun 与 `nbook.js` 的绝对路径。 */
    readonly bunPath: string;
    readonly entryPath: string;
    readonly systemctl: Systemctl;
    /** 问状态根上有没有实例（认领套接字的 `hello`）；测试替换它。 */
    readonly probe: (stateRoot: string) => Promise<InstanceInfo | null>;
    /** 用户是否开了 linger（`loginctl show-user` 的 `Linger`）；查不到（没有 loginctl、命令失败）为 null，测试替换它。 */
    readonly linger: () => Promise<boolean | null>;
}

/** 缺省的 linger 查询：只认 `yes` 与 `no`，别的输出与失败都当查不到。 */
async function queryLinger(): Promise<boolean | null> {
    try {
        const child = Bun.spawn(["loginctl", "show-user", userInfo().username, "--property=Linger", "--value"], {stdin: "ignore", stdout: "pipe", stderr: "ignore"});
        const [stdout, exitCode] = await Promise.all([new Response(child.stdout).text(), child.exited]);
        if (exitCode !== 0) return null;
        const value = stdout.trim();
        return value === "yes" ? true : value === "no" ? false : null;
    } catch {
        return null;
    }
}

/** 按当前进程与环境装配 `ServiceContext`：`entryPath` 是正在运行的 `nbook.js`（符号链接解到真实文件）。 */
export async function defaultServiceContext(stateRoot: string, output: Output): Promise<ServiceContext> {
    const home = homedir();
    const config = process.env.XDG_CONFIG_HOME?.trim();
    const script = process.argv[1];
    return {
        stateRoot,
        output,
        platform: process.platform,
        configHome: config && isAbsolute(config) ? config : join(home, ".config"),
        defaultRoot: defaultStateRoot(process.platform, process.env, home),
        bunPath: process.execPath,
        entryPath: script === undefined ? "" : await realpath(script).catch(() => resolve(script)),
        systemctl: runSystemctl,
        probe: probeInstance,
        linger: queryLinger,
    };
}

/** 状态根对应的单元名（含 `.service`）。 */
export function unitName(stateRoot: string, defaultRoot: string): string {
    if (stateRoot === defaultRoot) return `${DEFAULT_UNIT}.service`;
    return `${DEFAULT_UNIT}-${createHash("sha256").update(stateRoot).digest("hex").slice(0, 8)}.service`;
}

/**
 * systemd 的命令行词：含空白、引号或反斜杠时加双引号并转义。`%` 是单元里的占位符起始、`$` 是环境变量替换起始，
 * 路径里的字面量要写成 `%%`、`$$`（systemd.unit 与 systemd.service 的“Command lines”）。`$` 的替换串用函数给：字符串里的 `$$` 在 JS 的替换里是一个 `$`。
 */
export function quoteWord(word: string): string {
    const escaped = word.replaceAll("%", "%%").replaceAll("$", () => "$$");
    if (!/[\s"'\\]/u.test(escaped)) return escaped;
    return `"${escaped.replaceAll("\\", "\\\\").replaceAll('"', '\\"').replaceAll("\n", "\\n").replaceAll("\t", "\\t")}"`;
}

/** `quoteWord` 的逆：把 `ExecStart` 的值拆回词。只认本模块写出的那一套（双引号、`\\`、`\"`、`\n`、`\t`、`%%`、`$$`）。 */
export function parseCommandLine(line: string): string[] {
    const words: string[] = [];
    let current = "";
    let started = false;
    let quoted = false;
    for (let index = 0; index < line.length; index += 1) {
        const char = line.charAt(index);
        if (quoted && char === "\\") {
            index += 1;
            const next = line.charAt(index);
            current += next === "n" ? "\n" : next === "t" ? "\t" : next;
        } else if (char === '"') {
            quoted = !quoted;
            started = true;
        } else if (!quoted && /\s/u.test(char)) {
            if (started) words.push(current);
            current = "";
            started = false;
        } else if ((char === "%" || char === "$") && line.charAt(index + 1) === char) {
            current += char;
            index += 1;
            started = true;
        } else {
            current += char;
            started = true;
        }
    }
    if (started) words.push(current);
    return words;
}

export interface UnitSpec {
    readonly bunPath: string;
    readonly entryPath: string;
    readonly stateRoot: string;
    readonly defaultRoot: string;
}

/**
 * 单元文件内容。`StartLimit*`：5 分钟内启动失败超过 5 次就停止重试，`ExecStart` 指向的文件没了（nvm、npm 的全局目录随版本换了
 * 位置）时不会无限重启；`Restart=on-failure`、`RestartSec=5` 让崩溃后 5 秒再拉起，正常退出（含桌面版已在运行而以 0 退出）不重启。
 * 输出进 journal（缺省）。`ExecStart` 总是带 `--state-root`：服务不继承登录 shell 的环境变量，状态根不能靠 `NBOOK_STATE_ROOT`。
 */
export function unitContent(spec: UnitSpec): string {
    const description = spec.stateRoot === spec.defaultRoot ? "NeuroBook" : `NeuroBook (${spec.stateRoot.replaceAll("%", "%%").replace(/\s+/gu, " ")})`;
    const exec = [spec.bunPath, spec.entryPath, "start", "--no-open", "--state-root", spec.stateRoot].map(quoteWord).join(" ");
    return `[Unit]
Description=${description}
StartLimitIntervalSec=300
StartLimitBurst=5

[Service]
Environment=${RUN_FORM_ENV}=service
ExecStart=${exec}
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
`;
}

/** 读回单元文件 `[Service]` 里的 `ExecStart` 拆出的词；没有这一行返回 null。 */
export function execStartOf(content: string): string[] | null {
    const line = /^ExecStart=(.*)$/mu.exec(content)?.[1];
    return line === undefined ? null : parseCommandLine(line);
}

async function exists(path: string): Promise<boolean> {
    return await stat(path).then((info) => info.isFile(), () => false);
}

interface UnitFile {
    readonly name: string;
    readonly path: string;
}

function unitFile(context: ServiceContext): UnitFile {
    const name = unitName(context.stateRoot, context.defaultRoot);
    return {name, path: join(context.configHome, "systemd", "user", name)};
}

function requireLinux(context: ServiceContext): void {
    if (context.platform === "linux") return;
    throw new CliFailure("unsupported-platform", {zh: `nbook service 目前只支持 Linux（systemd 用户单元），当前平台是 ${context.platform}；在前台用 nbook start 运行`, en: `nbook service only supports Linux (systemd user units), this is ${context.platform}; run nbook start in the foreground`}, 2, {platform: context.platform});
}

async function readUnit(path: string): Promise<string | null> {
    return await readFile(path, "utf8").catch((error: NodeJS.ErrnoException) => {
        if (error.code === "ENOENT") return null;
        throw error;
    });
}

/** 已装的单元指向的文件缺了哪几个（Bun、`nbook.js`）。 */
async function missingFiles(content: string): Promise<string[]> {
    const words = execStartOf(content);
    if (words === null) return [];
    const missing: string[] = [];
    for (const path of words.slice(0, 2)) if (!(await exists(path))) missing.push(path);
    return missing;
}

function systemctlFailure(action: string, args: readonly string[], result: SystemctlResult): CliFailure {
    const said = (result.stderr.trim() || result.stdout.trim()).split("\n").slice(0, 5);
    const detail = said.join("; ") || `exit code ${String(result.exitCode)}`;
    return new CliFailure("service-failed", {zh: `${action}失败（systemctl --user ${args.join(" ")}）：${said.join("；") || `退出码 ${String(result.exitCode)}`}`, en: `systemctl --user ${args.join(" ")} failed: ${detail}`}, 1, {command: `systemctl --user ${args.join(" ")}`, exitCode: result.exitCode, detail});
}

async function mustSucceed(context: ServiceContext, action: string, args: readonly string[]): Promise<void> {
    const result = await context.systemctl(args);
    if (result.exitCode !== 0) throw systemctlFailure(action, args, result);
}

export async function installService(context: ServiceContext, options: {readonly yes: boolean}): Promise<void> {
    requireLinux(context);
    const {output, stateRoot} = context;
    const unit = unitFile(context);
    const content = unitContent({bunPath: context.bunPath, entryPath: context.entryPath, stateRoot, defaultRoot: context.defaultRoot});

    // 已有不同的单元：指向的文件已经没了（nbook 换了位置，`status` 的 stale 提示的正是重新 install）才直接替换；
    // 否则它可能是用户改过的，或装自另一份 nbook，要 --yes 才覆盖。
    const existing = await readUnit(unit.path);
    if (existing !== null && existing !== content && !options.yes && (await missingFiles(existing)).length === 0) {
        throw new CliFailure("confirmation-required", {zh: `已有单元 ${unit.path}，内容与这次要写的不同（可能是你改过的，或装自另一份 nbook）；确认覆盖后加 --yes`, en: `The unit ${unit.path} exists with different content; add --yes to overwrite it`}, 2, {unit: unit.name, path: unit.path});
    }

    // 先写临时文件再改名：systemd 在写到一半时读到半份单元，会按残缺的 ExecStart 起服务。
    await mkdir(dirname(unit.path), {recursive: true});
    const temporary = `${unit.path}.tmp-${String(process.pid)}`;
    try {
        await writeFile(temporary, content, {mode: 0o644});
        await rename(temporary, unit.path);
    } catch (error) {
        await rm(temporary, {force: true});
        throw error;
    }
    await mustSucceed(context, "让 systemd 重新读单元", ["daemon-reload"]);
    // 单元停在启动次数上限（failed）时 enable --now 起不来；重装就是要重新开始，清掉失败计数。没有失败记录时它也无害。
    await context.systemctl(["reset-failed", unit.name]);
    await mustSucceed(context, "启用并启动单元", ["enable", "--now", unit.name]);

    const linger = await context.linger();
    const note = ENVIRONMENT_NOTE.replace("<单元名>", unit.name.replace(/\.service$/u, ""));
    const notes = linger === false ? [note, LINGER_NOTE] : [note];
    output.result(`已安装并启动用户服务 ${unit.name}（状态根 ${stateRoot}）\n单元文件：${unit.path}\n用 nbook service status 查看；日志：journalctl --user -u ${unit.name}\n${notes.join("\n")}`, {installed: true, unit: unit.name, path: unit.path, stateRoot, note, ...(linger === null ? {} : {linger}), ...(linger === false ? {lingerNote: LINGER_NOTE} : {})});
}

export async function uninstallService(context: ServiceContext): Promise<void> {
    requireLinux(context);
    const {output, stateRoot} = context;
    const unit = unitFile(context);
    if ((await readUnit(unit.path)) === null) {
        output.result(`没有安装用户服务 ${unit.name}（状态根 ${stateRoot}），无需卸载`, {installed: false, removed: false, unit: unit.name, path: unit.path, stateRoot});
        return;
    }
    // 先停并取消启用，再删文件：反过来 systemd 找不到单元，停不掉已在运行的服务。
    await mustSucceed(context, "停止并取消启用单元", ["disable", "--now", unit.name]);
    await rm(unit.path, {force: true});
    await mustSucceed(context, "让 systemd 重新读单元", ["daemon-reload"]);
    await context.systemctl(["reset-failed", unit.name]);
    output.result(`已卸载用户服务 ${unit.name}（状态根 ${stateRoot}）`, {installed: false, removed: true, unit: unit.name, path: unit.path, stateRoot});
}

/** `systemctl show` 的 `键=值` 行。 */
function properties(text: string): Record<string, string> {
    const found: Record<string, string> = {};
    for (const line of text.split("\n")) {
        const at = line.indexOf("=");
        if (at > 0) found[line.slice(0, at)] = line.slice(at + 1);
    }
    return found;
}

export async function serviceStatus(context: ServiceContext): Promise<void> {
    requireLinux(context);
    const {output, stateRoot} = context;
    const unit = unitFile(context);
    const content = await readUnit(unit.path);
    const instance = await context.probe(stateRoot).catch((error: unknown) => {
        // 连上了但没有应答：单元的状态照样要报，这件事记在结果里。
        if (error instanceof CliFailure) return error;
        throw error;
    });
    const hello = instance instanceof CliFailure ? null : instance;
    const helloFields = instance instanceof CliFailure ? {instanceError: instance.code} : hello === null ? {} : {instance: {pid: hello.pid, version: hello.version, kind: hello.kind, status: hello.status, url: hello.url, rpcUrl: hello.rpcUrl}};
    const running = hello !== null;
    const instanceText = instance instanceof CliFailure ? `实例没有应答（${instance.code}）` : hello === null ? "状态根上没有运行中的实例" : `实例在运行（pid ${String(hello.pid)}，${hello.kind}，${hello.status}）：${hello.url ?? "没有页面地址"}`;
    if (content === null) {
        output.result(`没有安装用户服务 ${unit.name}（状态根 ${stateRoot}）；${instanceText}`, {installed: false, running, unit: {name: unit.name, path: unit.path}, stateRoot, ...helloFields});
        return;
    }

    const shown = await context.systemctl(["show", unit.name, "--property=ActiveState,SubState,Result,UnitFileState,MainPID,NRestarts"]);
    if (shown.exitCode !== 0) throw systemctlFailure("读取单元状态", ["show", unit.name], shown);
    const state = properties(shown.stdout);
    const missing = await missingFiles(content);
    const stale = missing.length > 0;
    const active = state.ActiveState === "active";
    const unitInfo = {
        name: unit.name,
        path: unit.path,
        activeState: state.ActiveState ?? "unknown",
        subState: state.SubState ?? "unknown",
        result: state.Result ?? "unknown",
        enabled: state.UnitFileState ?? "unknown",
        stale,
        ...(stale ? {missing} : {}),
    };
    const lines = [`用户服务 ${unit.name}：${unitInfo.activeState}（${unitInfo.subState}），${unitInfo.enabled === "enabled" ? "已启用" : `启用状态 ${unitInfo.enabled}`}`, instanceText];
    let reason: string | undefined;
    if (stale) {
        reason = `单元指向的文件不在了（${missing.join("、")}）：nbook 换了位置，重新运行 nbook service install`;
        lines.push(reason);
    } else if (!active && hello !== null) {
        // 同一状态根上谁先认领谁跑：已有实例（桌面版，或手动运行的 nbook start）时服务里的 nbook start 只报告它并以 0 退出，单元显示未运行。
        const holder = hello.runForm === "desktop" ? "桌面版" : hello.runForm === "cli" ? "手动运行的 nbook start" : "可能是桌面版，或手动运行的 nbook start";
        reason = `单元没有在运行：状态根上已有实例（pid ${String(hello.pid)}，${holder}），服务里的 nbook start 只报告了它就退出了`;
        lines.push(reason);
    } else if (!active && state.Result !== undefined && state.Result !== "success") {
        reason = `单元没有在运行（${state.Result}）；看日志：journalctl --user -u ${unit.name}`;
        lines.push(reason);
    }
    output.result(lines.join("\n"), {installed: true, running, unit: unitInfo, stateRoot, ...(reason === undefined ? {} : {reason}), ...helloFields});
}
