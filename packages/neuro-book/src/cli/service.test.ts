/**
 * `nbook service`（docs/specs/runtime/cli.md 输出 25，验收 17）：单元文件内容是纯函数，`install`、`uninstall`、`status` 对文件系统
 * 用真的临时目录，对 `systemctl --user` 用记录调用的替身（真实的 systemd 在合入前手动核对，见 w00035 t01 S8 报告）。
 * 单元名与路径都在临时目录里，不碰用户真实的单元。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {InstanceInfo} from "nbook/server/instance";

import {CliFailure, createOutput} from "./output";
import {execStartOf, installService, parseCommandLine, quoteWord, serviceStatus, uninstallService, unitContent, unitName} from "./service";
import type {ServiceContext, Systemctl} from "./service";

const DEFAULT_ROOT = "/home/u/.local/share/neuro-book";

let tmp = "";
let sequence = 0;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-cli", "service");
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

describe("单元文件内容", () => {
    const spec = {bunPath: "/opt/bun/bin/bun", entryPath: "/opt/nbook/server/nbook.js", stateRoot: DEFAULT_ROOT, defaultRoot: DEFAULT_ROOT};

    it("输出 25：有 Unit、Service、Install 三节，启动失败 5 分钟内超过 5 次停止重试，失败 5 秒后拉起，ExecStart 是 start --no-open 与状态根", () => {
        const content = unitContent(spec);
        expect(content.indexOf("[Unit]")).toBeLessThan(content.indexOf("[Service]"));
        expect(content.indexOf("[Service]")).toBeLessThan(content.indexOf("[Install]"));
        expect(content).toContain("StartLimitIntervalSec=300\nStartLimitBurst=5\n");
        expect(content).toContain("Environment=NBOOK_RUN_FORM=service\n");
        expect(content).toContain("Restart=on-failure\nRestartSec=5\n");
        expect(content).toContain("WantedBy=default.target");
        expect(content).toContain(`ExecStart=/opt/bun/bin/bun /opt/nbook/server/nbook.js start --no-open --state-root ${DEFAULT_ROOT}\n`);
    });

    it("路径带空格、引号、反斜杠、百分号与美元符时加引号并转义，读回的词与原路径一致", () => {
        const awkward = {bunPath: "/opt/my bun/bun", entryPath: '/opt/q"uote/100%/it\'s $HOME/nbook.js', stateRoot: "/data/back\\slash root", defaultRoot: DEFAULT_ROOT};
        const content = unitContent(awkward);
        expect(content).toContain('ExecStart="/opt/my bun/bun" "/opt/q\\"uote/100%%/it\'s $$HOME/nbook.js" start --no-open --state-root "/data/back\\\\slash root"');
        expect(execStartOf(content)).toEqual([awkward.bunPath, awkward.entryPath, "start", "--no-open", "--state-root", awkward.stateRoot]);
    });

    it("没有特殊字符的词原样写出，不加引号", () => {
        expect(quoteWord("/usr/bin/bun")).toBe("/usr/bin/bun");
        expect(parseCommandLine('a "b c" d')).toEqual(["a", "b c", "d"]);
        expect(parseCommandLine('"" x')).toEqual(["", "x"]);
    });

    it("缺省状态根的单元叫 neuro-book；别的状态根的名字带路径的哈希，同一路径稳定、不同路径不同，描述里写出状态根", () => {
        expect(unitName(DEFAULT_ROOT, DEFAULT_ROOT)).toBe("neuro-book.service");
        const other = unitName("/data/nb-a", DEFAULT_ROOT);
        expect(other).toMatch(/^neuro-book-[0-9a-f]{8}\.service$/u);
        expect(unitName("/data/nb-a", DEFAULT_ROOT)).toBe(other);
        expect(unitName("/data/nb-b", DEFAULT_ROOT)).not.toBe(other);
        expect(unitContent({...spec, stateRoot: "/data/nb-a"})).toContain("Description=NeuroBook (/data/nb-a)");
        expect(unitContent(spec)).toContain("Description=NeuroBook\n");
    });
});

/** 一个用例的环境：临时的配置目录、两个真实存在的“可执行文件”、记录调用的 systemctl。 */
interface Harness {
    readonly context: ServiceContext;
    readonly calls: string[][];
    readonly out: () => Record<string, unknown>;
    readonly err: () => string;
    readonly unitPath: string;
    readonly bun: string;
    readonly entry: string;
    /** 让下一次 `show` 返回这些属性。 */
    show: Record<string, string>;
    /** 让指定子命令失败。 */
    failing: Set<string>;
    instance: InstanceInfo | null;
    /** `loginctl` 报的 linger：true、false，或 null（查不到）。 */
    linger: boolean | null;
}

async function harness(overrides: {platform?: NodeJS.Platform; stateRoot?: string} = {}): Promise<Harness> {
    sequence += 1;
    const root = join(tmp, `case-${String(sequence)}`);
    const bun = join(root, "bin dir", "bun");
    const entry = join(root, "app", "server", "nbook.js");
    await mkdir(join(root, "bin dir"), {recursive: true});
    await mkdir(join(root, "app", "server"), {recursive: true});
    await writeFile(bun, "");
    await writeFile(entry, "");
    const calls: string[][] = [];
    let out = "";
    let err = "";
    const state = {show: {ActiveState: "active", SubState: "running", Result: "success", UnitFileState: "enabled"} as Record<string, string>, failing: new Set<string>(), instance: null as InstanceInfo | null, linger: true as boolean | null};
    const systemctl: Systemctl = (args) => {
        calls.push([...args]);
        if (state.failing.has(args[0] ?? "")) return Promise.resolve({exitCode: 1, stdout: "", stderr: `Failed to ${args[0] ?? ""}: boom`});
        const stdout = args[0] === "show" ? Object.entries(state.show).map(([key, value]) => `${key}=${value}`).join("\n") : "";
        return Promise.resolve({exitCode: 0, stdout, stderr: ""});
    };
    const context: ServiceContext = {
        stateRoot: overrides.stateRoot ?? DEFAULT_ROOT,
        output: createOutput(true, {out: (text) => void (out += text), err: (text) => void (err += text)}),
        platform: overrides.platform ?? "linux",
        configHome: join(root, "config"),
        defaultRoot: DEFAULT_ROOT,
        bunPath: bun,
        entryPath: entry,
        systemctl,
        probe: () => Promise.resolve(state.instance),
        linger: () => Promise.resolve(state.linger),
    };
    const name = unitName(context.stateRoot, DEFAULT_ROOT);
    return {
        context,
        calls,
        // 一个用例里可能连续跑几个命令：取最后一个结果对象。
        out: () => JSON.parse(out.trim().split("\n").at(-1) ?? "") as Record<string, unknown>,
        err: () => err,
        unitPath: join(root, "config", "systemd", "user", name),
        bun,
        entry,
        get show() {
            return state.show;
        },
        set show(value) {
            state.show = value;
        },
        failing: state.failing,
        get instance() {
            return state.instance;
        },
        set instance(value) {
            state.instance = value;
        },
        get linger() {
            return state.linger;
        },
        set linger(value) {
            state.linger = value;
        },
    };
}

async function failureOf(attempt: Promise<unknown>): Promise<CliFailure> {
    try {
        await attempt;
    } catch (error) {
        if (error instanceof CliFailure) return error;
        throw error;
    }
    throw new Error("本该失败");
}

function instanceOf(kind: string): InstanceInfo {
    return {pid: 4242, version: "1.0.0", kind, status: "ready", url: "http://127.0.0.1:4217/", rpcUrl: "ws://127.0.0.1:4218/"} as unknown as InstanceInfo;
}

describe("nbook service install（输出 25）", () => {
    it("写出单元文件、让 systemd 重读后启用并启动；结果带单元名与环境变量的提示", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        expect(await readFile(h.unitPath, "utf8")).toBe(unitContent({bunPath: h.bun, entryPath: h.entry, stateRoot: DEFAULT_ROOT, defaultRoot: DEFAULT_ROOT}));
        expect(h.calls).toEqual([["daemon-reload"], ["reset-failed", "neuro-book.service"], ["enable", "--now", "neuro-book.service"]]);
        expect(h.out()).toMatchObject({ok: true, installed: true, unit: "neuro-book.service", path: h.unitPath});
        expect(String(h.out().note)).toContain("~/.config/environment.d/neuro-book.conf");
        expect(String(h.out().note)).toContain("systemctl --user import-environment");
        // 写入用改名完成：目录里不留临时文件。
        expect(await readdir(join(h.unitPath, ".."))).toEqual(["neuro-book.service"]);
    });

    it("用户没开 linger：结果里提示 loginctl enable-linger 并带 linger:false；开了或查不到不提示", async () => {
        const off = await harness();
        off.linger = false;
        await installService(off.context, {yes: false});
        expect(off.out()).toMatchObject({linger: false});
        expect(String(off.out().lingerNote)).toContain("loginctl enable-linger");
        // 文字输出里也有这句，并且不替用户开：没有调用 systemctl 以外的东西可记录，这里看 systemctl 只有安装的三步。
        expect(off.calls).toEqual([["daemon-reload"], ["reset-failed", "neuro-book.service"], ["enable", "--now", "neuro-book.service"]]);

        const on = await harness();
        on.linger = true;
        await installService(on.context, {yes: false});
        expect(on.out()).toMatchObject({linger: true});
        expect(on.out().lingerNote).toBeUndefined();

        const unknown = await harness();
        unknown.linger = null;
        await installService(unknown.context, {yes: false});
        expect(unknown.out().linger).toBeUndefined();
        expect(unknown.out().lingerNote).toBeUndefined();
    });

    it("重复安装同样的单元不要 --yes", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        await installService(h.context, {yes: false});
        expect(h.out()).toMatchObject({ok: true, installed: true});
    });

    it("已有的单元内容不同、指向的文件还在（可能是用户改过的）：没有 --yes 以 2 退出、码 confirmation-required，文件原样；加 --yes 覆盖", async () => {
        const h = await harness();
        await mkdir(join(h.unitPath, ".."), {recursive: true});
        const edited = `${unitContent({bunPath: h.bun, entryPath: h.entry, stateRoot: DEFAULT_ROOT, defaultRoot: DEFAULT_ROOT})}# 我改过\n`;
        await writeFile(h.unitPath, edited);
        const refused = await failureOf(installService(h.context, {yes: false}));
        expect(refused).toMatchObject({code: "confirmation-required", exitCode: 2});
        expect(await readFile(h.unitPath, "utf8")).toBe(edited);
        expect(h.calls).toEqual([]);

        await installService(h.context, {yes: true});
        expect(await readFile(h.unitPath, "utf8")).not.toContain("我改过");
    });

    it("已有的单元指向的文件已经不在（nbook 换了位置）：不用 --yes 直接换成新的", async () => {
        const h = await harness();
        await mkdir(join(h.unitPath, ".."), {recursive: true});
        await writeFile(h.unitPath, unitContent({bunPath: h.bun, entryPath: join(h.entry, "..", "gone", "nbook.js"), stateRoot: DEFAULT_ROOT, defaultRoot: DEFAULT_ROOT}));
        await installService(h.context, {yes: false});
        expect(execStartOf(await readFile(h.unitPath, "utf8"))?.[1]).toBe(h.entry);
    });

    it("非缺省状态根装成带哈希的单元，缺省状态根的单元不受影响", async () => {
        const h = await harness({stateRoot: "/data/nb with space"});
        await installService(h.context, {yes: false});
        const name = unitName("/data/nb with space", DEFAULT_ROOT);
        expect(h.unitPath.endsWith(name)).toBe(true);
        expect(h.calls.at(-1)).toEqual(["enable", "--now", name]);
        expect(execStartOf(await readFile(h.unitPath, "utf8"))?.at(-1)).toBe("/data/nb with space");
    });

    it("systemctl 失败时以 1 退出、码 service-failed，带命令与错误原文", async () => {
        const h = await harness();
        h.failing.add("enable");
        const failure = await failureOf(installService(h.context, {yes: false}));
        expect(failure).toMatchObject({code: "service-failed", exitCode: 1});
        expect(failure.message).toContain("enable --now neuro-book.service");
        expect(failure.message).toContain("boom");
    });
});

describe("nbook service uninstall（输出 25，验收 17）", () => {
    it("停止并取消启用、删单元文件、让 systemd 重读；之后 status 报没有安装", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        h.calls.length = 0;
        await uninstallService(h.context);
        expect(await stat(h.unitPath).then(() => true, () => false)).toBe(false);
        expect(h.calls).toEqual([["disable", "--now", "neuro-book.service"], ["daemon-reload"], ["reset-failed", "neuro-book.service"]]);
        await serviceStatus(h.context);
        expect(h.out()).toMatchObject({ok: true, installed: false});
    });

    it("没有安装时成功退出、不调用 systemctl", async () => {
        const h = await harness();
        await uninstallService(h.context);
        expect(h.out()).toMatchObject({ok: true, installed: false, removed: false});
        expect(h.calls).toEqual([]);
    });

    it("停不掉时保留单元文件并以 1 退出", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        h.failing.add("disable");
        expect(await failureOf(uninstallService(h.context))).toMatchObject({code: "service-failed"});
        expect(await stat(h.unitPath).then(() => true, () => false)).toBe(true);
    });
});

describe("nbook service status（输出 25，验收 17）", () => {
    it("装好并在运行：报单元状态与 hello 应答，stale 为假", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        h.instance = instanceOf("server");
        await serviceStatus(h.context);
        expect(h.out()).toMatchObject({ok: true, installed: true, running: true, unit: {name: "neuro-book.service", activeState: "active", subState: "running", enabled: "enabled", stale: false}, instance: {pid: 4242, kind: "server", status: "ready"}});
        expect(h.out()).not.toHaveProperty("reason");
    });

    it("单元指向的 nbook.js 被删：unit.stale 为真，列出缺的文件，提示重新运行 nbook service install", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        await rm(h.entry);
        h.show = {ActiveState: "failed", SubState: "start-limit-hit", Result: "start-limit-hit", UnitFileState: "enabled"};
        await serviceStatus(h.context);
        expect(h.out()).toMatchObject({ok: true, installed: true, running: false, unit: {stale: true, missing: [h.entry], subState: "start-limit-hit"}});
        expect(String(h.out().reason)).toContain("nbook service install");
    });

    it("单元指向的 Bun 被删同样算 stale", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        await rm(h.bun);
        await serviceStatus(h.context);
        expect(h.out()).toMatchObject({unit: {stale: true, missing: [h.bun]}});
    });

    it("状态根上已有别的实例（桌面版或手动的 nbook start）、单元没起来：写明原因", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        h.show = {ActiveState: "inactive", SubState: "dead", Result: "success", UnitFileState: "enabled"};
        h.instance = instanceOf("product");
        await serviceStatus(h.context);
        expect(h.out()).toMatchObject({running: true, unit: {activeState: "inactive", stale: false}});
        expect(String(h.out().reason)).toContain("状态根上已有实例（pid 4242");
    });

    it("读不到单元状态（systemctl 失败）以 1 退出、码 service-failed", async () => {
        const h = await harness();
        await installService(h.context, {yes: false});
        h.failing.add("show");
        expect(await failureOf(serviceStatus(h.context))).toMatchObject({code: "service-failed"});
    });
});

describe("其它平台（cli.md 失败表 unsupported-platform，验收 17）", () => {
    it.each(["darwin", "win32"] as const)("%s：三个子命令都以 2 退出、码 unsupported-platform，不写文件、不调用 systemctl", async (platform) => {
        const h = await harness({platform});
        for (const attempt of [installService(h.context, {yes: true}), uninstallService(h.context), serviceStatus(h.context)]) {
            expect(await failureOf(attempt)).toMatchObject({code: "unsupported-platform", exitCode: 2});
        }
        expect(h.calls).toEqual([]);
        expect(await stat(join(h.unitPath, "..")).then(() => true, () => false)).toBe(false);
    });
});
