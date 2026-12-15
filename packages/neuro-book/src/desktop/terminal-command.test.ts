/**
 * 终端里的 nbook（desktop-shell 输出 41）：生效条件与动作的判定、`Path` 的编辑规则、启动脚本的内容与文件、读 `Path` 输出的解析、
 * 串行同步。注册表与广播只在 Windows 真机上有，端口换成一个把 `Path` 存在内存里的实现：它和真端口一样在写之前重读比较、不同就
 * 交回 `changed`，用来造出“读与写之间别的程序改了 Path”的交错。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {launcherFiles, LAUNCHER_CMD, LAUNCHER_SH} from "./terminal-command-files";
import {BROADCAST_SCRIPT, powershellFailureReason, READ_SCRIPT, WRITE_SCRIPT} from "./terminal-command-scripts";
import {createTerminalCommandSync, editUserPath, expandEnvironment, launcherScripts, parsePathRead, PATH_ATTEMPTS, PATH_LIMIT, terminalCommandPlan} from "./terminal-command";
import type {PathBroadcast, PathKind, PathRead, PathWrite, ScriptsResult, TerminalAction, TerminalCommandFacts, TerminalCommandPort} from "./terminal-command";

const BIN = "C:\\Users\\lin\\AppData\\Local\\NeuroBook\\bin";
const ENV = {LOCALAPPDATA: "C:\\Users\\lin\\AppData\\Local", USERPROFILE: "C:\\Users\\lin"};
const expand = (text: string): string => expandEnvironment(text, ENV);
const OK: TerminalCommandFacts = {platform: "win32", installed: true, defaultStateRoot: true, official: true};

describe("做不做、做哪一个", () => {
    const plan = (value: boolean, previous: boolean | null, facts: Partial<TerminalCommandFacts> = {}, launcherPresent = false) => terminalCommandPlan({value, previous, facts: {...OK, ...facts}, launcherPresent});

    it("开着：这次运行第一次收到、或从关改成开都确保有；开着没变不重复做", () => {
        expect(plan(true, null).action).toBe("ensure-present");
        expect(plan(true, false).action).toBe("ensure-present");
        expect(plan(true, true).action).toBeNull();
    });

    it("关着：从开改成关确保没有；启动时就是关的，只在还有残留的脚本时才去清", () => {
        expect(plan(false, true).action).toBe("ensure-absent");
        expect(plan(false, null).action).toBeNull();
        expect(plan(false, null, {}, true).action).toBe("ensure-absent");
        expect(plan(false, false, {}, true).action).toBeNull();
    });

    it("生效条件不成立（非 Windows、便携或非安装版、状态根不是缺省、测试标识）：什么都不做；值是开的时给第一个不满足的原因", () => {
        for (const facts of [{platform: "darwin"}, {platform: "linux"}, {installed: false}, {defaultStateRoot: false}, {official: false}]) {
            expect(plan(true, null, facts, true).action).toBeNull();
            expect(plan(false, true, facts, true).action).toBeNull();
        }
        expect(plan(true, null, {platform: "darwin"}).skipped).toContain("Windows");
        expect(plan(true, null, {official: false}).skipped).toContain("official");
        expect(plan(false, null, {official: false}).skipped).toBeNull();
        expect(plan(true, true, {official: false}).skipped).toBeNull();
    });
});

describe("当前用户 Path 的编辑规则", () => {
    it("加：追加在末尾，其余各段逐字不变；去掉空段（含末尾的 `;`）", () => {
        const edit = editUserPath("C:\\Tools;;%USERPROFILE%\\bin;", BIN, "add", expand);
        expect(edit).toEqual({kind: "added", value: `C:\\Tools;%USERPROFILE%\\bin;${BIN}`});
    });

    it("加：原文为空也行", () => {
        expect(editUserPath("", BIN, "add", expand)).toEqual({kind: "added", value: BIN});
    });

    it("加：已有等价的一段就不加（大小写、末尾 `\\`、引号、%LOCALAPPDATA% 写法）", () => {
        for (const present of [BIN, BIN.toUpperCase(), `${BIN}\\`, `"${BIN}"`, "%LOCALAPPDATA%\\NeuroBook\\bin", "%localappdata%\\neurobook\\bin\\"]) {
            expect(editUserPath(`C:\\Tools;${present}`, BIN, "add", expand)).toEqual({kind: "present"});
        }
    });

    it("加：不展开的写法（`/`、`..`）不算同一段，宁可多加一段", () => {
        expect(editUserPath("C:/Users/lin/AppData/Local/NeuroBook/bin", BIN, "add", expand).kind).toBe("added");
    });

    it("去：只去掉与目录等价的段，别的逐字不变；没有就不写", () => {
        expect(editUserPath(`C:\\Tools;%LOCALAPPDATA%\\NeuroBook\\bin;D:\\Other;${BIN}\\`, BIN, "remove", expand)).toEqual({kind: "removed", value: "C:\\Tools;D:\\Other"});
        expect(editUserPath("C:\\Tools;D:\\NeuroBook\\bin", BIN, "remove", expand)).toEqual({kind: "absent"});
        expect(editUserPath("", BIN, "remove", expand)).toEqual({kind: "absent"});
    });

    it("加完超过 32,767 个字符：不写", () => {
        const filler = `${"x".repeat(200)};`.repeat(Math.ceil(PATH_LIMIT / 201));
        const edit = editUserPath(filler, BIN, "add", expand);
        expect(edit.kind).toBe("too-long");
    });

    it("%变量% 展开不分大小写，没有定义的原样留着", () => {
        expect(expandEnvironment("%localappdata%\\a;%Nope%", ENV)).toBe("C:\\Users\\lin\\AppData\\Local\\a;%Nope%");
    });
});

describe("读 Path 的输出", () => {
    it("去掉开头的 BOM（U+FEFF）；中文用户名原样保留", () => {
        const text = `\uFEFF${JSON.stringify({raw: "C:\\Users\\林\\bin;%USERPROFILE%\\x", kind: "ExpandString"})}\r\n`;
        expect(parsePathRead(text)).toEqual({ok: true, raw: "C:\\Users\\林\\bin;%USERPROFILE%\\x", kind: "ExpandString"});
    });

    it("读不懂的输出、没有的值类型都按失败交回，带上看到的东西", () => {
        expect(parsePathRead("Warning: something").ok).toBe(false);
        expect(parsePathRead("[]").ok).toBe(false);
        const unknownKind = parsePathRead(JSON.stringify({raw: "x", kind: "Binary"}));
        expect(unknownKind.ok).toBe(false);
        expect(unknownKind.ok === false && unknownKind.reason).toContain("Binary");
    });
});

describe("启动脚本的内容", () => {
    const channelRoot = "C:\\Users\\lin\\AppData\\Local\\io.github.notnotype.neurobook\\stable";

    it("nbook.cmd：CRLF、纯 ASCII、路径是 %LOCALAPPDATA% 之下的相对写法、带 cmd-shim 的退出行与 %*", () => {
        const scripts = launcherScripts({channelRoot, localAppData: ENV.LOCALAPPDATA});
        expect(scripts).not.toBeNull();
        const cmd = scripts!.cmd;
        expect(cmd).toMatch(/^[\x20-\x7e\r\n]*$/u);
        expect(cmd.split("\r\n").length).toBeGreaterThan(3);
        expect(cmd.replaceAll("\r\n", "")).not.toContain("\n");
        expect(cmd).toContain("%LOCALAPPDATA%\\io.github.notnotype.neurobook\\stable\\app\\bin\\bun.exe");
        expect(cmd).toContain("\\app\\Resources\\app\\neurobook\\server\\nbook.js");
        expect(cmd).toContain("endLocal & goto #_undefined_# 2>NUL || title %COMSPEC% &");
        expect(cmd.endsWith('%*\r\n')).toBe(true);
        expect(cmd).not.toContain("C:\\Users");
    });

    it("不带扩展名的脚本：LF、转交全部参数、路径用 $LOCALAPPDATA 与正斜杠", () => {
        const sh = launcherScripts({channelRoot, localAppData: ENV.LOCALAPPDATA})!.sh;
        expect(sh.startsWith("#!/bin/sh\n")).toBe(true);
        expect(sh).not.toContain("\r");
        expect(sh).toContain('exec "$LOCALAPPDATA/io.github.notnotype.neurobook/stable/app/bin/bun.exe"');
        expect(sh).toContain('/Resources/app/neurobook/server/nbook.js" "$@"');
    });

    it("别的通道的目录各写各的（不写固定串）", () => {
        const beta = launcherScripts({channelRoot: "C:\\Users\\lin\\AppData\\Local\\io.github.notnotype.neurobook\\beta", localAppData: ENV.LOCALAPPDATA})!;
        expect(beta.cmd).toContain("\\beta\\app\\bin\\bun.exe");
        expect(beta.cmd).not.toContain("\\stable\\");
    });

    it("LOCALAPPDATA 是 8.3 短名（或重定向）、通道根是长名：两边各取真实路径再比，写得出脚本；不取就写不出", () => {
        const short = "C:\\Users\\ZHANGS~1\\AppData\\Local";
        const longRoot = "C:\\Users\\zhangsan\\AppData\\Local\\io.github.notnotype.neurobook\\stable";
        expect(launcherScripts({channelRoot: longRoot, localAppData: short})).toBeNull();
        const resolve = (path: string): string => path.replace("ZHANGS~1", "zhangsan");
        const scripts = launcherScripts({channelRoot: longRoot, localAppData: short, resolve});
        expect(scripts?.cmd).toContain("%LOCALAPPDATA%\\io.github.notnotype.neurobook\\stable\\app\\bin\\bun.exe");
    });

    it("通道根不在 LOCALAPPDATA 下、或相对部分带特殊字符：不写脚本", () => {
        expect(launcherScripts({channelRoot: "D:\\Apps\\NeuroBook", localAppData: ENV.LOCALAPPDATA})).toBeNull();
        expect(launcherScripts({channelRoot: ENV.LOCALAPPDATA, localAppData: ENV.LOCALAPPDATA})).toBeNull();
        expect(launcherScripts({channelRoot: "C:\\Users\\lin\\AppData\\Local\\a&b\\stable", localAppData: ENV.LOCALAPPDATA})).toBeNull();
        expect(launcherScripts({channelRoot: "C:\\Users\\lin\\AppData\\Local\\%PATH%\\stable", localAppData: ENV.LOCALAPPDATA})).toBeNull();
        expect(launcherScripts({channelRoot: "C:\\Users\\lin\\AppData\\Local\\中文\\stable", localAppData: ENV.LOCALAPPDATA})).toBeNull();
    });
});

describe("脚本文件", () => {
    let tmp = "";
    beforeAll(async () => {
        tmp = await createTestTmpRoot("neuro-book-desktop", "terminal-command-files");
    });
    afterAll(async () => {
        if (tmp !== "") await rm(tmp, {recursive: true, force: true});
    });
    const scripts = {cmd: "@ECHO off\r\n", sh: "#!/bin/sh\n"};

    it("写出两个脚本（目录不存在时建）；内容相同不再写；内容不同才换；只删这两个名字", async () => {
        const directory = join(tmp, "a", "bin");
        const files = launcherFiles(directory, scripts);
        expect(files.present()).toBe(false);
        expect(await files.write()).toEqual({ok: true});
        expect(await readFile(join(directory, LAUNCHER_CMD), "utf8")).toBe(scripts.cmd);
        expect(await readFile(join(directory, LAUNCHER_SH), "utf8")).toBe(scripts.sh);
        expect(files.present()).toBe(true);
        await writeFile(join(directory, LAUNCHER_SH), "old");
        await writeFile(join(directory, "other.txt"), "keep");
        expect(await files.write()).toEqual({ok: true});
        expect(await readFile(join(directory, LAUNCHER_SH), "utf8")).toBe(scripts.sh);
        expect(await files.remove()).toEqual({ok: true});
        expect(files.present()).toBe(false);
        expect(await readFile(join(directory, "other.txt"), "utf8")).toBe("keep");
        expect(await files.remove()).toEqual({ok: true});
    });

    it("没有脚本内容（通道根不在 LOCALAPPDATA 下）：写不出，没有可用的脚本", async () => {
        const result = await launcherFiles(join(tmp, "b"), null).write();
        expect(result.ok).toBe(false);
        expect(!result.ok && result.usable).toBe(false);
    });

    it("目录建不出来（路径被文件占着）：失败且不可用", async () => {
        const blocked = join(tmp, "c");
        await mkdir(tmp, {recursive: true});
        await writeFile(blocked, "file");
        const result = await launcherFiles(join(blocked, "bin"), scripts).write();
        expect(result.ok).toBe(false);
        expect(!result.ok && result.usable).toBe(false);
    });

    it("某个脚本换不掉但两个都在：失败，但算可用（只记诊断）", async () => {
        const directory = join(tmp, "d");
        await mkdir(join(directory, LAUNCHER_SH), {recursive: true});
        await writeFile(join(directory, LAUNCHER_CMD), "old");
        const result = await launcherFiles(directory, scripts).write();
        expect(result.ok).toBe(false);
        expect(!result.ok && result.usable).toBe(true);
    });
});

describe("PowerShell 脚本的结构", () => {
    it("三条都包在 try 里，出错写一行纯文本到 stderr 再 exit 1；关掉进度流（-EncodedCommand 的 stderr 否则是 CLIXML）", () => {
        for (const script of [READ_SCRIPT, WRITE_SCRIPT, BROADCAST_SCRIPT]) {
            expect(script).toContain("$ProgressPreference = 'SilentlyContinue'");
            expect(script).toContain("catch {\n    [Console]::Error.WriteLine($_.Exception.Message)\n    exit 1\n}");
            // 终止性错误在第一个 try 之前不会出现：`$ErrorActionPreference = 'Stop'` 之后的第一件事就是 try。
            expect(script.slice(script.indexOf("$ErrorActionPreference"))).toMatch(/\[Console\]::OutputEncoding[^\n]*\ntry \{/u);
        }
    });

    it("写：先编译广播用的类型（失败时什么也没写），再 SetValue，最后才广播；广播脚本也先编译", () => {
        const compile = WRITE_SCRIPT.indexOf("Add-Type");
        const set = WRITE_SCRIPT.indexOf("SetValue");
        const send = WRITE_SCRIPT.indexOf("SendMessageTimeout(");
        const sendCall = WRITE_SCRIPT.indexOf("[NBook.Broadcast]::SendMessageTimeout");
        expect(compile).toBeGreaterThan(-1);
        expect(compile).toBeLessThan(set);
        expect(set).toBeLessThan(sendCall);
        expect(send).toBeLessThan(set);
        expect(BROADCAST_SCRIPT.indexOf("Add-Type")).toBeLessThan(BROADCAST_SCRIPT.indexOf("[NBook.Broadcast]::SendMessageTimeout"));
        expect(BROADCAST_SCRIPT).not.toContain("SetValue");
    });

    it("写：重读比较不同就不写（changed）；值类型只认两种；读不改注册表", () => {
        expect(WRITE_SCRIPT.indexOf("'changed'")).toBeLessThan(WRITE_SCRIPT.indexOf("SetValue"));
        expect(WRITE_SCRIPT).toContain("unexpected value type");
        expect(READ_SCRIPT).not.toContain("SetValue");
        expect(READ_SCRIPT).toContain("DoNotExpandEnvironmentNames");
        expect(WRITE_SCRIPT).toContain("DoNotExpandEnvironmentNames");
    });
});

describe("起 PowerShell 失败的原因", () => {
    const base = {aborted: false, killed: false, timeoutSeconds: 20, code: 1, stderr: ""};

    it("超时、被 abort 各有固定说法；有 stderr 时只取第一行、不带命令行", () => {
        expect(powershellFailureReason({...base, killed: true})).toBe("killed after 20 seconds");
        expect(powershellFailureReason({...base, aborted: true, killed: true})).toBe("aborted");
        expect(powershellFailureReason({...base, stderr: "Add-Type failed: blocked by antivirus\r\nat line 3\r\n"})).toBe("exit code 1: Add-Type failed: blocked by antivirus");
        expect(powershellFailureReason({...base, stderr: ""})).toBe("exit code 1");
        expect(powershellFailureReason({...base, code: "ENOENT"})).toBe("ENOENT");
        expect(powershellFailureReason({...base, stderr: "x".repeat(2000)}).length).toBeLessThan(600);
    });

    it("脚本没来得及捕获时 stderr 是 CLIXML：取 Error 文字并还原转义", () => {
        const clixml = '#< CLIXML\r\n<Objs Version="1.1.0.1" xmlns="http://schemas.microsoft.com/powershell/2004/04"><S S="Error">Cannot create type: it is blocked _x000D__x000A_</S><S S="Error">second &lt;line&gt;</S></Objs>';
        expect(powershellFailureReason({...base, stderr: clixml})).toBe("exit code 1: Cannot create type: it is blocked");
    });
});

/** 一个把 Path 存在内存里的端口：`beforeWrite` 钩子可以在读与写之间改它，造出 `changed`。 */
function memoryPort(initial: {raw: string; kind: PathKind}) {
    const state = {raw: initial.raw, kind: initial.kind, scripts: false, writes: 0, reads: 0, broadcasts: 0, order: [] as string[]};
    const hooks: {beforeWrite: Array<() => void>; scripts: ScriptsResult; read: PathRead | null; gate: Promise<void> | null; broadcast: PathBroadcast} = {beforeWrite: [], scripts: {ok: true}, read: null, gate: null, broadcast: {ok: true, outcome: "written"}};
    const port: TerminalCommandPort = {
        async writeScripts() {
            state.order.push("scripts-write");
            if (hooks.scripts.ok) state.scripts = true;
            return hooks.scripts;
        },
        async removeScripts() {
            state.order.push("scripts-remove");
            state.scripts = false;
            return {ok: true};
        },
        async readPath(signal) {
            state.reads += 1;
            if (hooks.gate !== null) await Promise.race([hooks.gate, new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve()))]);
            if (signal.aborted) return {ok: false, reason: "aborted"};
            return hooks.read ?? {ok: true, raw: state.raw, kind: state.kind};
        },
        async writePath(change): Promise<PathWrite> {
            hooks.beforeWrite.shift()?.();
            if (state.raw !== change.expected) return {ok: true, outcome: "changed"};
            state.raw = change.value;
            state.kind = change.kind;
            state.writes += 1;
            state.broadcasts += 1;
            state.order.push("path-write");
            return {ok: true, outcome: "written"};
        },
        async broadcast() {
            state.broadcasts += 1;
            state.order.push("broadcast");
            return hooks.broadcast;
        },
    };
    return {state, hooks, port};
}

function run(port: TerminalCommandPort) {
    const lines: string[] = [];
    const failures: string[] = [];
    const sync = createTerminalCommandSync(port, {directory: BIN, expand, report: (line) => void lines.push(line), onFailure: (reason) => void failures.push(reason)});
    const settled = async (count: number): Promise<void> => {
        await waitUntil(`诊断行到 ${String(count)} 条`, () => lines.length >= count);
    };
    return {sync, lines, failures, settled};
}

describe("串行同步", () => {
    it("放上：先写脚本再改 Path，值类型保持原样；已经在就不写", async () => {
        const memory = memoryPort({raw: "%USERPROFILE%\\bin;C:\\Tools", kind: "ExpandString"});
        const r = run(memory.port);
        r.sync.request("ensure-present");
        await r.settled(1);
        expect(memory.state.order).toEqual(["scripts-write", "path-write"]);
        expect(memory.state.raw).toBe(`%USERPROFILE%\\bin;C:\\Tools;${BIN}`);
        expect(memory.state.kind).toBe("ExpandString");
        r.sync.request("ensure-present");
        await r.settled(2);
        expect(memory.state.writes).toBe(1);
        expect(r.lines.at(-1)).toContain("present");
        await r.sync.close(1_000);
    });

    it("Path 里已经有这一段：不写，但广播一次（补上次写完被杀、没来得及广播的）；去掉时没有这一段不广播", async () => {
        const memory = memoryPort({raw: `C:\\Tools;${BIN}`, kind: "String"});
        const r = run(memory.port);
        r.sync.request("ensure-present");
        await r.settled(1);
        expect(memory.state.writes).toBe(0);
        expect(memory.state.order).toEqual(["scripts-write", "broadcast"]);
        expect(r.lines.at(-1)).toBe("desktop.terminal-command.present action=ensure-present");
        r.sync.request("ensure-absent");
        await r.settled(2);
        await r.sync.close(1_000);
        expect(memory.state.raw).toBe("C:\\Tools");
        expect(memory.state.broadcasts).toBe(2);
        const absent = memoryPort({raw: "C:\\Tools", kind: "String"});
        const a = run(absent.port);
        a.sync.request("ensure-absent");
        await a.settled(1);
        await a.sync.close(1_000);
        expect(absent.state.broadcasts).toBe(0);
    });

    it("已有这一段时广播超时或失败：只记诊断，不当失败通知（Path 本身是对的）", async () => {
        const timeout = memoryPort({raw: BIN, kind: "String"});
        timeout.hooks.broadcast = {ok: true, outcome: "written-broadcast-timeout"};
        const a = run(timeout.port);
        a.sync.request("ensure-present");
        await a.settled(1);
        await a.sync.close(1_000);
        expect(a.lines.at(-1)).toContain("present-broadcast-timeout");
        expect(a.failures).toEqual([]);

        const failed = memoryPort({raw: BIN, kind: "String"});
        failed.hooks.broadcast = {ok: false, reason: "exit code 1: blocked"};
        const b = run(failed.port);
        b.sync.request("ensure-present");
        await b.settled(2);
        await b.sync.close(1_000);
        expect(b.lines.join("\n")).toContain("broadcast-failed exit code 1: blocked");
        expect(b.failures).toEqual([]);
    });

    it("去掉：先改 Path 再删脚本；没有就不写", async () => {
        const memory = memoryPort({raw: `C:\\Tools;${BIN}`, kind: "String"});
        const r = run(memory.port);
        r.sync.request("ensure-absent");
        await r.settled(1);
        await r.sync.close(1_000);
        expect(memory.state.order).toEqual(["path-write", "scripts-remove"]);
        expect(memory.state.raw).toBe("C:\\Tools");
    });

    it("读与写之间别的程序改了 Path：按新读到的重算再写，别人加的段不丢", async () => {
        const memory = memoryPort({raw: "C:\\Tools", kind: "String"});
        memory.hooks.beforeWrite.push(() => {
            memory.state.raw = "C:\\Tools;C:\\Node";
        });
        const r = run(memory.port);
        r.sync.request("ensure-present");
        await r.settled(2);
        await r.sync.close(1_000);
        expect(memory.state.raw).toBe(`C:\\Tools;C:\\Node;${BIN}`);
        expect(r.failures).toEqual([]);
    });

    it(`一直在变：试 ${String(PATH_ATTEMPTS)} 次后失败，通知一次`, async () => {
        const memory = memoryPort({raw: "C:\\Tools", kind: "String"});
        for (let i = 0; i < PATH_ATTEMPTS; i += 1) memory.hooks.beforeWrite.push(() => void (memory.state.raw += ";x"));
        const r = run(memory.port);
        r.sync.request("ensure-present");
        await r.settled(PATH_ATTEMPTS + 1);
        await r.sync.close(1_000);
        expect(memory.state.writes).toBe(0);
        expect(r.failures).toHaveLength(1);
        expect(r.failures[0]).toContain("kept changing");
    });

    it("读不出 Path、超长、脚本一个也写不出：失败通知；去掉失败只记诊断不通知", async () => {
        const unreadable = memoryPort({raw: "", kind: "String"});
        unreadable.hooks.read = {ok: false, reason: "no powershell"};
        const a = run(unreadable.port);
        a.sync.request("ensure-present");
        await a.settled(1);
        a.sync.request("ensure-absent");
        await a.settled(2);
        await a.sync.close(1_000);
        expect(a.failures).toEqual(["cannot read Path: no powershell"]);

        const noScripts = memoryPort({raw: "C:\\Tools", kind: "String"});
        noScripts.hooks.scripts = {ok: false, reason: "disk full", usable: false};
        const b = run(noScripts.port);
        b.sync.request("ensure-present");
        await b.settled(2);
        await b.sync.close(1_000);
        expect(b.failures).toEqual(["disk full"]);
        expect(noScripts.state.raw).toBe("C:\\Tools");
    });

    it("脚本换不掉但目录里已有可用的：只记诊断，Path 照放", async () => {
        const memory = memoryPort({raw: "C:\\Tools", kind: "String"});
        memory.hooks.scripts = {ok: false, reason: "busy", usable: true};
        const r = run(memory.port);
        r.sync.request("ensure-present");
        await r.settled(2);
        await r.sync.close(1_000);
        expect(r.failures).toEqual([]);
        expect(memory.state.raw).toBe(`C:\\Tools;${BIN}`);
    });

    it("前一个还在做时连改几次：只做最新的那一个，结果与最后的值一致", async () => {
        const memory = memoryPort({raw: "C:\\Tools", kind: "String"});
        let open!: () => void;
        memory.hooks.gate = new Promise<void>((resolve) => {
            open = resolve;
        });
        const r = run(memory.port);
        const actions: TerminalAction[] = ["ensure-present", "ensure-absent", "ensure-present", "ensure-absent"];
        for (const action of actions) r.sync.request(action);
        memory.hooks.gate = null;
        open();
        await r.settled(2);
        await r.sync.close(1_000);
        expect(memory.state.raw).toBe("C:\\Tools");
        expect(memory.state.scripts).toBe(false);
    });

    it("关闭：之后的请求不接；在做的那一次过了截止还没完就 abort 它", async () => {
        const memory = memoryPort({raw: "C:\\Tools", kind: "String"});
        memory.hooks.gate = new Promise<void>(() => {});
        const r = run(memory.port);
        r.sync.request("ensure-present");
        await r.sync.close(20);
        r.sync.request("ensure-absent");
        expect(memory.state.raw).toBe("C:\\Tools");
        expect(r.failures).toEqual(["cannot read Path: aborted"]);
        expect(memory.state.order).toEqual(["scripts-write"]);
    });
});
