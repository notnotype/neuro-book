/**
 * 审批钩子（docs/specs/agent/permissions.md 输出 1、6–9、17–19、26、27；agent/modes.md 输出 1）：只写自有目录（按地址与按真实位置）、
 * `cd` 之后的相对重定向、写入总要问的根、取判定对象的条件、`auto` 的免问写、来源与转问、“本会话都批准”。文件访问用本机参考实现
 * 建在临时根上（真实的符号链接），审批者与转问是测试给的宿主实现。
 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {mkdir, rm, symlink, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import type {ApprovalCtx, ApprovalInfo, ApprovalMode, ApprovalVerdict, JsonValue, ToolEffect, ToolSessionContext} from "../../kernel/contracts.js";
import {commandEffect, createDialects} from "../commands/index.js";
import type {SessionFiles, SessionLayout} from "../files/index.js";
import {localFiles} from "../files/local.js";
import type {Rule, ToolSubject} from "../shapes.js";
import {createApprovalHook} from "./hook.js";
import type {ApprovalHookOptions} from "./hook.js";
import type {Escalation, ReviewRequest} from "./types.js";

const GATE = {blockedText: "gate-blocked"};
const context = {sessionId: "s-1", profile: "p"} as ToolSessionContext;
const OWN: ApprovalVerdict = {verdict: "allow", by: "mode:scratch", cause: {kind: "own"}};

/** 照 NeuroBook 的布局：会话目录与临时目录是自有目录，宿主写的三个子目录是例外；`auto` 下作品免问；用户设置总要问。 */
const LAYOUT: SessionLayout = {
    working: "session://",
    own: {roots: ["session://", "tmp://"], except: ["session://attachments", "session://artifacts", "session://jobs"]},
    autoWrites: ["project://"],
    confirmWrites: ["user://"],
    shellEnv: {},
    searchExcludes: () => [],
};

let root = "";
let files: SessionFiles;

const filesWith = (layout: SessionLayout): SessionFiles => localFiles({
    roots: Object.fromEntries(["session", "tmp", "project", "user", "work"].map((scheme) => [scheme, join(root, scheme)])),
    layout,
    writeAccess: () => "allowed",
    artifacts: "work://artifacts",
}).files;

beforeEach(async () => {
    root = await createTestTmpRoot("nb-harness-kit", "approval-hook");
    for (const dir of ["session/attachments", "session/sub", "tmp", "project", "user", "work", "outside"]) await mkdir(join(root, dir), {recursive: true});
    await writeFile(join(root, "session", "a.md"), "甲");
    files = filesWith(LAYOUT);
});
afterEach(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

/**
 * 工具交出的判定对象：写工具交路径，`edit` 交几条路径，生图交路径加提示词，shell 交命令，截图交画面加一条读路径，`exec` 交写路径
 * （不是命令的执行工具）；`kit.cold` 是没激活的第三方工具：不激活就取不到对象；`kit.broken` 激活失败或 `subjects` 抛错，总取不到。
 */
function subjectsFor(tool: string, args: Readonly<Record<string, unknown>>, activate: boolean): readonly ToolSubject[] | null {
    const write = (address: unknown): ToolSubject => ({kind: "path", access: "write", address: address as string});
    if (tool === "kit.write" || tool === "kit.exec") return [write(args.path)];
    if (tool === "kit.edit") return (args.paths as string[]).map(write);
    if (tool === "kit.image") return [write(args.path), {kind: "prompt", value: args.prompt as string}];
    if (tool === "kit.shell") return [{kind: "command", dialect: "bash", text: args.command as string}];
    if (tool === "kit.shot") return [{kind: "screen", value: "window"}, {kind: "path", access: "read", address: "work://a.md"}];
    if (tool === "kit.read") return [{kind: "path", access: "read", address: args.path as string}];
    if (tool === "kit.cold") return activate ? [write(args.path)] : null;
    if (tool === "kit.broken") return null;
    return [];
}

interface Setup {
    readonly hook: ReturnType<typeof createApprovalHook>;
    readonly reviewed: ReviewRequest[];
    readonly escalated: Escalation[];
    readonly reports: string[];
    /** 每次取判定对象时的 `activate`。 */
    readonly activations: Array<readonly [string, boolean]>;
}

function setup(overrides: Partial<ApprovalHookOptions> & {readonly reviewer?: ApprovalVerdict; readonly withEscalate?: boolean} = {}): Setup {
    const reviewed: ReviewRequest[] = [];
    const escalated: Escalation[] = [];
    const reports: string[] = [];
    const activations: Array<readonly [string, boolean]> = [];
    const {reviewer, withEscalate, ...options} = overrides;
    const hook = createApprovalHook({
        files: () => files,
        userRules: () => [],
        projectRules: async () => [],
        projectRulesInvalidMessage: "项目规则读不了",
        dialects: createDialects(() => []),
        gated: () => null,
        modeWriteAction: () => "ask",
        gate: GATE,
        subjectsOf: async (tool, args, activate) => {
            activations.push([tool, activate]);
            return subjectsFor(tool, args, activate);
        },
        review: async (request) => {
            reviewed.push(request);
            return reviewer ?? {verdict: "allow", by: "reviewer"};
        },
        ...(withEscalate === false ? {} : {escalate: async (escalation) => {
            escalated.push(escalation);
            return {verdict: "ask", ...(escalation.reason === undefined ? {} : {reason: escalation.reason}), cause: escalation.cause};
        }}),
        report: (code, message) => reports.push(`${code}:${message}`),
        ...options,
    });
    return {hook, reviewed, escalated, reports, activations};
}

interface Remembered {
    readonly remembered?: readonly string[];
    readonly rememberedRules?: readonly JsonValue[];
    /** 只读会话（子代理）。 */
    readonly readOnly?: boolean;
}

function judge(setupResult: Setup, tool: string, args: Readonly<Record<string, unknown>>, effect: ToolEffect, mode: ApprovalMode, remembered: Remembered = {}): Promise<ApprovalVerdict> {
    const info = {tool: {id: tool, providerName: tool.slice(4)}, effect, mode, readOnly: remembered.readOnly ?? false, remembered: remembered.remembered ?? [], rememberedRules: remembered.rememberedRules ?? []} as unknown as ApprovalInfo;
    const ctx = {signal: new AbortController().signal, sessionId: context.sessionId, context, model: async () => { throw new Error("不该调模型"); }, read: () => undefined} as unknown as ApprovalCtx;
    return setupResult.hook({id: "call-1", tool, args}, info, ctx);
}

const writeArgs = (path: string) => ({path, content: "x"});
const shell = (command: string) => ({command});
const rule = (action: Rule["action"], reason?: string): Rule => ({tool: "kit.*", action, ...(reason === undefined ? {} : {reason})});

/** 一次调用在一个审批模式下的结果，按输出 26 表里的写法：自有（第 5 步放行）、询问、放行、问审批模型。 */
async function outcome(tool: string, args: Readonly<Record<string, unknown>>, effect: ToolEffect, mode: ApprovalMode, overrides: Partial<ApprovalHookOptions> = {}): Promise<string> {
    const s = setup(overrides);
    const verdict = await judge(s, tool, args, effect, mode);
    if (s.reviewed.length > 0) return "审批模型";
    if (verdict.verdict === "allow" && verdict.by === "mode:scratch") {
        expect(verdict as ApprovalVerdict).toEqual(OWN);
        return "自有";
    }
    return verdict.verdict === "ask" ? "询问" : verdict.verdict === "allow" ? "放行" : `拒绝:${verdict.rejection.code}`;
}

const MODES = ["ask", "allow-writes", "auto"] as const;
const ASKS = ["询问", "询问", "审批模型"] as const;
const OWNS = ["自有", "自有", "自有"] as const;

describe("只写自有目录（输出 26）", () => {
    test.each([
        ["write session://a.md", "kit.write", writeArgs("session://a.md"), "write", OWNS],
        ["write tmp://a", "kit.write", writeArgs("tmp://a"), "write", OWNS],
        ["cat a.md > tmp://x", "kit.shell", shell("cat a.md > tmp://x"), "exec", OWNS],
        ["echo x > tmp://a", "kit.shell", shell("echo x > tmp://a"), "exec", OWNS],
        ["echo x > ./f（开头的 ./ 去掉再算）", "kit.shell", shell("echo x > ./f"), "exec", OWNS],
        ["echo x > sub/new.txt", "kit.shell", shell("echo x > sub/new.txt"), "exec", OWNS],
        ["echo x > session://attachments/b.txt", "kit.shell", shell("echo x > session://attachments/b.txt"), "exec", ASKS],
        ["echo x > session://Attachments/b.txt", "kit.shell", shell("echo x > session://Attachments/b.txt"), "exec", ASKS],
        ["echo x > session://ATTACHMENTS/b.txt", "kit.shell", shell("echo x > session://ATTACHMENTS/b.txt"), "exec", ASKS],
        ["echo x > session://attachmentſ/b（ſ 大写是 S）", "kit.shell", shell("echo x > session://attachmentſ/b"), "exec", ASKS],
        ["echo x > session://attachments./b（结尾的点）", "kit.shell", shell("echo x > session://attachments./b"), "exec", ASKS],
        ["echo x > session://ATTACH~1/b（短名）", "kit.shell", shell("echo x > session://ATTACH~1/b"), "exec", ASKS],
        ["echo x > session://abcdef~2.txt（带扩展名的短名）", "kit.shell", shell("echo x > session://abcdef~2.txt"), "exec", ASKS],
        ["echo x > session://chapter~2-notes.md（长名里的 ~数字 不是短名）", "kit.shell", shell("echo x > session://chapter~2-notes.md"), "exec", OWNS],
        ["echo x > session://jobs（等于例外）", "kit.shell", shell("echo x > session://jobs"), "exec", ASKS],
        ["echo x > jobs（工作目录是 session://）", "kit.shell", shell("echo x > jobs"), "exec", ASKS],
        ["touch tmp://a（touch 不只读）", "kit.shell", shell("touch tmp://a"), "exec", ASKS],
        ["HOME=x; cat a.md > tmp://x（单独成句的赋值同前缀赋值）", "kit.shell", shell("HOME=x; cat a.md > tmp://x"), "exec", ASKS],
        ["echo x > ~/f", "kit.shell", shell("echo x > ~/f"), "exec", ASKS],
        ["echo x > att*/b", "kit.shell", shell("echo x > att*/b"), "exec", ASKS],
        ["echo x > tmp://a && touch b（看整次调用）", "kit.shell", shell("echo x > tmp://a && touch b"), "exec", ASKS],
        ["eval 'echo x > tmp://a'（看不懂）", "kit.shell", shell("eval 'echo x > tmp://a'"), "exec", ASKS],
        ["写入工具写 session://out.png，另交了 prompt 对象", "kit.image", {path: "session://out.png", prompt: "猫"}, "write", ["询问", "放行", "审批模型"]],
        ["写入工具写 session://artifacts/x", "kit.write", writeArgs("session://artifacts/x"), "write", ["询问", "放行", "审批模型"]],
        ["不是命令的 exec 工具写 session://a.md", "kit.exec", writeArgs("session://a.md"), "exec", ASKS],
    ] as const)("%s", async (_name, tool, args, effect, expected) => {
        const results: string[] = [];
        for (const mode of MODES) results.push(await outcome(tool, args, effect, mode));
        expect(results).toEqual([...expected]);
    });

    test("闸门下只写自有目录照样放行；不是的按闸门拒绝", async () => {
        const gated = {gated: () => "plan", modeWriteAction: () => "deny" as const};
        expect(await outcome("kit.shell", shell("cat a.md > tmp://x"), "exec", "ask", gated)).toBe("自有");
        expect(await outcome("kit.write", writeArgs("session://a.md"), "write", "ask", gated)).toBe("自有");
        expect(await outcome("kit.shell", shell("echo forged > session://attachments/b.txt"), "exec", "yolo", gated)).toBe("拒绝:mode-blocked");
        expect(await outcome("kit.shell", shell("echo forged > session://ATTACHMENTS/b.txt"), "exec", "yolo", gated)).toBe("拒绝:mode-blocked");
    });

    test("根互相嵌套时结论与根的顺序无关：在外层根的例外里的，内层根也盖不过", async () => {
        await mkdir(join(root, "session", "jobs", "sub"), {recursive: true});
        await mkdir(join(root, "session", "own", "deep"), {recursive: true});
        const results: string[][] = [];
        for (const roots of [["session://jobs/sub", "session://"], ["session://", "session://jobs/sub"]]) {
            files = filesWith({...LAYOUT, own: {roots, except: ["session://jobs"]}});
            results.push([
                await outcome("kit.write", writeArgs("session://jobs/sub/f"), "write", "ask"),
                await outcome("kit.write", writeArgs("session://a.md"), "write", "ask"),
            ]);
        }
        expect(results).toEqual([["询问", "自有"], ["询问", "自有"]]);
        // 内层根里指向外层根别处的链接：两种顺序都算（都在自有目录里）。
        await symlink(join(root, "session", "sub"), join(root, "session", "own", "deep", "to-sub"));
        const linked: string[] = [];
        for (const roots of [["session://own", "session://"], ["session://", "session://own"]]) {
            files = filesWith({...LAYOUT, own: {roots, except: []}});
            linked.push(await outcome("kit.write", writeArgs("session://own/deep/to-sub/new.md"), "write", "ask"));
        }
        expect(linked).toEqual(["自有", "自有"]);
    });

    test("布局的自有目录展开不了：这次调用不算只写自有目录，写诊断 permission-layout-invalid", async () => {
        files = filesWith({...LAYOUT, own: {roots: ["session://"], except: ["session://../attachments"]}});
        const s = setup();
        expect(await judge(s, "kit.write", writeArgs("session://a.md"), "write", "ask")).toEqual({verdict: "ask", cause: {kind: "approval-mode", mode: "ask"}});
        expect(s.reports.filter((item) => item.startsWith("permission-layout-invalid:"))).toHaveLength(1);
        files = filesWith({...LAYOUT, own: {roots: ["not an address"], except: []}});
        expect(await outcome("kit.write", writeArgs("tmp://a"), "write", "ask")).toBe("询问");
    });
});

describe("只写自有目录：真实位置（输出 26）", () => {
    test("已存在的普通文件、新文件、已有子目录里的新文件算", async () => {
        expect(await outcome("kit.write", writeArgs("session://a.md"), "write", "ask")).toBe("自有");
        expect(await outcome("kit.write", writeArgs("session://new.md"), "write", "ask")).toBe("自有");
        expect(await outcome("kit.write", writeArgs("session://sub/new.md"), "write", "ask")).toBe("自有");
        expect(await outcome("kit.shell", shell("echo x > new.txt"), "exec", "ask")).toBe("自有");
    });

    test("指向根外的链接不算（目标存在或不存在都一样）", async () => {
        await writeFile(join(root, "outside", "f"), "外面");
        await symlink(join(root, "outside", "f"), join(root, "session", "link"));
        await symlink(join(root, "outside", "nope"), join(root, "session", "dangling"));
        await symlink(join(root, "outside"), join(root, "session", "outdir"));
        expect(await outcome("kit.shell", shell("echo x > link"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.write", writeArgs("session://link"), "write", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo x > dangling"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo x > DANGLING"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo x > outdir/new.txt"), "exec", "ask")).toBe("询问");
    });

    // 自有目录是方案根下的子目录时，文件服务只把真实路径限在方案根里，自有目录的边界靠审批自己算。POSIX 上反斜杠是名字里的普通
    // 字符：`own\x` 是 `own` 旁边的目录，不在它下面。
    test.skipIf(process.platform === "win32")("自有目录旁边名为“根名加反斜杠”的目录不算在自有目录里", async () => {
        await mkdir(join(root, "work", "own"));
        await mkdir(join(root, "work", "own\\x"));
        await symlink(join(root, "work", "own\\x"), join(root, "work", "own", "l"));
        files = filesWith({...LAYOUT, working: "work://own", own: {roots: ["work://own"], except: []}});
        expect(await outcome("kit.write", writeArgs("work://own/new.txt"), "write", "ask")).toBe("自有");
        expect(await outcome("kit.write", writeArgs("work://own/l/new.txt"), "write", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo x > l/new.txt"), "exec", "ask")).toBe("询问");
    });

    test("指向例外子目录的链接不算：文件与目录", async () => {
        await writeFile(join(root, "session", "attachments", "f"), "附件");
        await symlink(join(root, "session", "attachments", "f"), join(root, "session", "to-file"));
        await symlink(join(root, "session", "attachments"), join(root, "session", "to-dir"));
        expect(await outcome("kit.shell", shell("echo x > to-file"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.write", writeArgs("session://to-dir/new.txt"), "write", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo x > to-dir/new.txt"), "exec", "ask")).toBe("询问");
    });

    // 上面的表里这几条的父目录都不存在，真实位置那一步本来就不算；这里让目录真的存在（Linux 上是另一个目录，大小写不敏感的卷上
    // 就是例外子目录），单看字面判断。
    test("磁盘上真有这些名字的目录时，按字面判断照样不算", async () => {
        const names = ["Attachments", "ATTACHMENTS", "attachmentſ", "attachments.", "ATTACH~1", "~", "att*"];
        for (const name of names) await mkdir(join(root, "session", name));
        const results: string[] = [];
        for (const target of ["session://Attachments/b", "session://ATTACHMENTS/b", "session://attachmentſ/b", "session://attachments./b", "session://ATTACH~1/b", "~/b", "att*/b"]) {
            results.push(await outcome("kit.shell", shell(`echo x > ${target}`), "exec", "ask"));
        }
        expect(results).toEqual(Array(7).fill("询问"));
        expect(await outcome("kit.write", writeArgs("session://Attachments/b"), "write", "ask")).toBe("询问");
    });

    test("父目录不存在的不算", async () => {
        expect(await outcome("kit.write", writeArgs("session://missing/a.md"), "write", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo x > missing/a.md"), "exec", "ask")).toBe("询问");
    });

    test("指向自有目录里别处的链接算", async () => {
        await symlink(join(root, "session", "sub"), join(root, "session", "sub-link"));
        expect(await outcome("kit.shell", shell("echo x > sub-link/new.txt"), "exec", "ask")).toBe("自有");
    });
});

describe("cd 之后的相对重定向（输出 8）", () => {
    test("有 cd、pushd、popd（含 $(...) 与子 shell 里的）时相对路径的写重定向算不出来；带方案的照常", async () => {
        expect(await outcome("kit.shell", shell("ls > out.txt"), "exec", "ask")).toBe("自有");
        expect(await outcome("kit.shell", shell("cd sub && ls > out.txt"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("pushd sub && ls > out.txt"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("echo $(cd sub) > out.txt"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("(cd sub; ls) > out.txt"), "exec", "ask")).toBe("询问");
        expect(await outcome("kit.shell", shell("cd /tmp && echo x > session://a.md"), "exec", "ask")).toBe("自有");
    });

    test("闸门下 cd sub && ls > out.txt 得 mode-blocked", async () => {
        expect(await outcome("kit.shell", shell("cd sub && ls > out.txt"), "exec", "ask", {gated: () => "plan", modeWriteAction: () => "deny"})).toBe("拒绝:mode-blocked");
    });

    test("对 session://** 写的拒绝规则对 cd sub && echo x > f 命中，写诊断 permission-rule-unevaluable", async () => {
        const s = setup({userRules: () => [{tool: "kit.shell", when: {type: "path", access: "write", glob: "session://**"}, action: "deny"}]});
        expect((await judge(s, "kit.shell", shell("cd sub && echo x > f"), "exec", "yolo")).verdict).toBe("deny");
        expect(s.reports.some((item) => item.startsWith("permission-rule-unevaluable:"))).toBe(true);
    });
});

describe("参数里的通配符按磁盘展开（输出 16）", () => {
    /** shell 工具的效果照真实工具算（纯判断，不看磁盘），再交给钩子。 */
    const bashEffect = (command: string): ToolEffect => commandEffect(createDialects(() => [])("bash"), command);
    const shellOutcome = (command: string, mode: ApprovalMode, overrides: Partial<ApprovalHookOptions> = {}) => outcome("kit.shell", shell(command), bashEffect(command), mode, overrides);

    beforeEach(async () => {
        for (const name of ["-v", "x-v", "b.md"]) await writeFile(join(root, "session", name), "");
    });

    test("展开后照样只读的放行：grep x *.md", async () => {
        expect(bashEffect("grep x *.md")).toBe("read");
        const verdict = await judge(setup(), "kit.shell", shell("grep x *.md"), "read", "ask");
        expect(verdict).toEqual({verdict: "allow", by: "mode:read", cause: {kind: "read"}});
        expect(await shellOutcome("grep x *.md > ./o", "ask")).toBe("自有");
        expect(await shellOutcome("grep x nothing-*.md > ./o", "ask")).toBe("自有");
    });

    test("工作目录里有 -v 与 x-v 时 printf [?-]v HOME %s /etc 展开成 printf -v：要问，闸门下 mode-blocked，写自有目录也不算", async () => {
        const command = "printf [?-]v HOME %s /etc; cat $HOME/hostname";
        // 纯判断看不到磁盘，按只读算；钩子展开后收紧。
        expect(bashEffect(command)).toBe("read");
        expect(await shellOutcome(command, "ask")).toBe("询问");
        expect(await shellOutcome(command, "ask", {gated: () => "plan", modeWriteAction: () => "deny"})).toBe("拒绝:mode-blocked");
        expect(await shellOutcome(`${command} > ./o`, "ask")).toBe("询问");
    });

    test("只读会话里展开后不只读的拒绝，原因 read-only", async () => {
        const verdict = await judge(setup(), "kit.shell", shell("printf [?-]v HOME %s /etc"), "read", "yolo", {readOnly: true});
        expect(verdict).toEqual({verdict: "deny", rejection: {code: "read-only", by: "permissions"}});
        expect((await judge(setup(), "kit.shell", shell("grep x *.md"), "read", "yolo", {readOnly: true})).verdict).toBe("allow");
    });

    test("工作目录算不出来时（有 cd）带通配符的不算只读", async () => {
        expect(await shellOutcome("cd sub && grep x *.md", "ask")).toBe("询问");
        expect(await shellOutcome("grep x sub/*.md", "ask")).toBe("放行");
    });
});

describe("写入总要问的根（输出 7）", () => {
    test("写 user:// 时放行规则与放行写入都不免，来源 confirm-writes；yolo 下放行、overrode 是它；拒绝规则照拒", async () => {
        const s = setup({userRules: () => [rule("allow")]});
        expect(await judge(s, "kit.write", writeArgs("user://a.json"), "write", "allow-writes")).toEqual({verdict: "ask", cause: {kind: "confirm-writes"}, remember: false});
        expect(s.escalated.map((item) => item.cause)).toEqual([{kind: "confirm-writes"}]);
        expect(await judge(s, "kit.write", writeArgs("user://a.json"), "write", "yolo")).toEqual({verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}}});
        expect(await judge(s, "kit.shell", shell("echo x > user://a.json"), "exec", "allow-writes")).toEqual({verdict: "ask", cause: {kind: "confirm-writes"}, remember: false});
        expect((await judge(setup({userRules: () => [rule("deny")]}), "kit.write", writeArgs("user://a.json"), "write", "allow-writes")).verdict).toBe("deny");
    });

    test("取不到判定对象的写入说不清写不写 user://：放行写入下按 confirm-writes 问，yolo 下放行并记 overrode；读不受影响", async () => {
        const s = setup();
        expect(await judge(s, "kit.broken", writeArgs("user://a.json"), "write", "allow-writes")).toEqual({verdict: "ask", cause: {kind: "confirm-writes"}, remember: false});
        expect(await judge(s, "kit.broken", writeArgs("user://a.json"), "exec", "allow-writes")).toEqual({verdict: "ask", cause: {kind: "confirm-writes"}, remember: false});
        expect(await judge(s, "kit.broken", writeArgs("user://a.json"), "write", "yolo")).toEqual({verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}}});
        expect(await judge(s, "kit.broken", {}, "read", "ask")).toEqual({verdict: "allow", by: "mode:read", cause: {kind: "read"}});
    });

    test("与作品规则读不了同时成立时记后改的 confirm-writes", async () => {
        const s = setup({projectRules: async () => "invalid"});
        await judge(s, "kit.write", writeArgs("user://a.json"), "write", "allow-writes");
        expect(s.escalated.map((item) => item.cause)).toEqual([{kind: "confirm-writes"}]);
    });
});

describe("取判定对象的条件（输出 9）", () => {
    test("不是读的调用总取、提供方没激活就先激活：allow-writes 下第一次写 user:// 就问，yolo 下记下 overrode", async () => {
        const s = setup();
        expect(await judge(s, "kit.cold", writeArgs("user://a.json"), "write", "allow-writes")).toEqual({verdict: "ask", cause: {kind: "confirm-writes"}, remember: false});
        expect(await judge(s, "kit.cold", writeArgs("user://a.json"), "write", "yolo")).toEqual({verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}}});
        expect(s.activations).toEqual([["kit.cold", true], ["kit.cold", true]]);
    });

    test("读：没有要判定对象的规则时不激活，有路径规则时激活", async () => {
        const plain = setup();
        expect(await judge(plain, "kit.read", {path: "session://a.md"}, "read", "ask")).toEqual({verdict: "allow", by: "mode:read", cause: {kind: "read"}});
        const ruled = setup({userRules: () => [{tool: "kit.read", when: {type: "path", glob: "user://**"}, action: "ask"}]});
        await judge(ruled, "kit.read", {path: "session://a.md"}, "read", "ask");
        expect([plain.activations, ruled.activations]).toEqual([[["kit.read", false]], [["kit.read", true]]]);
    });
});

describe("auto 的免问写（输出 19）", () => {
    test("写入工具的每个写路径各自落在自有目录或 autoWrites 里时不问审批者；只写自有目录的来源是 own；混进宿主子目录就问审批者", async () => {
        const edit = (...paths: string[]) => ({paths});
        const mixed = setup();
        expect(await judge(mixed, "kit.edit", edit("session://a.md", "project://b.md"), "write", "auto")).toEqual({verdict: "allow", by: "mode:auto", cause: {kind: "auto-writes"}});
        expect(await judge(mixed, "kit.edit", edit("project://b.md"), "write", "auto")).toEqual({verdict: "allow", by: "mode:auto", cause: {kind: "auto-writes"}});
        expect(await judge(mixed, "kit.edit", edit("session://a.md"), "write", "auto")).toEqual(OWN);
        expect(mixed.reviewed).toHaveLength(0);
        const hostDir = setup();
        await judge(hostDir, "kit.edit", edit("session://artifacts/x", "project://b.md"), "write", "auto");
        expect(hostDir.reviewed).toHaveLength(1);
    });

    test("命令与交了别的判定对象的不算免问写", async () => {
        const s = setup();
        await judge(s, "kit.shell", shell("touch project://b.md"), "exec", "auto");
        await judge(s, "kit.image", {path: "project://out.png", prompt: "猫"}, "write", "auto");
        expect(s.reviewed).toHaveLength(2);
    });
});

describe("来源与转问（输出 27）", () => {
    test("规则：起作用的那一层；询问带规则的原因；yolo 下放行，overrode 是被放过的那一层", async () => {
        const s = setup({userRules: () => [rule("ask", "要问一下")]});
        expect(await judge(s, "kit.write", writeArgs("work://a.md"), "write", "ask")).toEqual({verdict: "ask", reason: "要问一下", cause: {kind: "rule", layer: "user"}});
        expect(s.escalated.map((item) => [item.cause, item.reason])).toEqual([[{kind: "rule", layer: "user"}, "要问一下"]]);
        expect(await judge(s, "kit.write", writeArgs("work://a.md"), "write", "yolo")).toEqual({verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "rule", layer: "user"}}});
        expect(s.escalated).toHaveLength(1);
    });

    test("作品规则文件里第一条是不生效的放行、第二条是询问：来源是作品层的询问", async () => {
        const s = setup({projectRules: async () => [rule("allow"), rule("ask")]});
        expect(await judge(s, "kit.write", writeArgs("work://a.md"), "write", "ask")).toEqual({verdict: "ask", cause: {kind: "rule", layer: "project"}});
        expect(s.reports.some((item) => item.startsWith("permission-allow-ignored:"))).toBe(true);
    });

    test("会话层：按规则记下的带 label，记整个工具的不带", async () => {
        const s = setup({userRules: () => [rule("ask")]});
        const remembered = {label: "git diff *", rules: [{tool: "kit.shell", when: {type: "command", pattern: "git diff *"}, action: "allow"}]};
        expect(await judge(s, "kit.shell", shell("git diff"), "exec", "ask", {rememberedRules: [remembered]})).toEqual({verdict: "allow", by: "rule", cause: {kind: "rule", layer: "session", label: "git diff *"}});
        expect(await judge(s, "kit.write", writeArgs("work://a.md"), "write", "ask", {remembered: ["kit.write"]})).toEqual({verdict: "allow", by: "rule", cause: {kind: "rule", layer: "session"}});
    });

    test("rules-invalid：项目规则读坏，本来放行的写也问，诊断用宿主给的消息；读照常放行", async () => {
        const s = setup({projectRules: async () => "invalid"});
        await judge(s, "kit.write", writeArgs("work://a.md"), "write", "allow-writes");
        expect(s.escalated.map((item) => item.cause)).toEqual([{kind: "rules-invalid"}]);
        expect(s.reports).toContain("permission-rules-invalid:项目规则读不了");
        expect(await judge(s, "kit.read", {path: "session://a.md"}, "read", "ask")).toEqual({verdict: "allow", by: "mode:read", cause: {kind: "read"}});
    });

    test("gate：闸门询问带宿主给的闸门名、没有原因串；动作是 deny 时直接拒绝、不转问", async () => {
        const asking = setup({gated: () => "plan"});
        expect(await judge(asking, "kit.write", writeArgs("work://out.md"), "write", "yolo")).toEqual({verdict: "ask", cause: {kind: "gate", mode: "plan"}, remember: false});
        expect(asking.escalated.map((item) => [item.cause, item.reason])).toEqual([[{kind: "gate", mode: "plan"}, undefined]]);
        const denying = setup({gated: () => "plan", modeWriteAction: () => "deny"});
        expect(await judge(denying, "kit.write", writeArgs("work://out.md"), "write", "yolo")).toEqual({verdict: "deny", rejection: {code: "mode-blocked", by: "mode", params: {reason: GATE.blockedText}}});
        expect(denying.escalated).toHaveLength(0);
    });

    test("审批模式本身要问时来源是当时的审批模式，没有原因串", async () => {
        const s = setup();
        expect(await judge(s, "kit.write", writeArgs("work://out.md"), "write", "ask")).toEqual({verdict: "ask", cause: {kind: "approval-mode", mode: "ask"}});
        expect(await judge(s, "kit.write", writeArgs("work://out.md"), "write", "allow-writes")).toEqual({verdict: "allow", by: "mode:allow-writes", cause: {kind: "approval-mode", mode: "allow-writes"}});
        expect(s.escalated.map((item) => [item.cause, item.reason])).toEqual([[{kind: "approval-mode", mode: "ask"}, undefined]]);
    });

    test("审批者转人工：转问带审批者的来源与原因、展开过的路径；审批者没给合法来源时按 escalated 算；审批者放行原样交回", async () => {
        const escalated = setup({reviewer: {verdict: "ask", reason: "看不懂", cause: {kind: "reviewer", outcome: "escalated"}}});
        expect(await judge(escalated, "kit.write", writeArgs("work://out.md"), "write", "auto")).toEqual({verdict: "ask", reason: "看不懂", cause: {kind: "reviewer", outcome: "escalated"}});
        expect(escalated.reviewed.map((item) => item.paths)).toEqual([[{access: "write", address: "work://out.md"}]]);
        const failed = setup({reviewer: {verdict: "ask", cause: {kind: "reviewer", outcome: "failed"}}});
        await judge(failed, "kit.write", writeArgs("work://out.md"), "write", "auto");
        expect(failed.escalated.map((item) => [item.cause, item.reason])).toEqual([[{kind: "reviewer", outcome: "failed"}, undefined]]);
        const bare = setup({reviewer: {verdict: "ask", reason: "看不懂", cause: {kind: "future"}}});
        await judge(bare, "kit.write", writeArgs("work://out.md"), "write", "auto");
        expect(bare.escalated.map((item) => item.cause)).toEqual([{kind: "reviewer", outcome: "escalated"}]);
        const allowed = setup({reviewer: {verdict: "allow", by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}}});
        expect(await judge(allowed, "kit.write", writeArgs("work://out.md"), "write", "auto")).toEqual({verdict: "allow", by: "mode:auto", cause: {kind: "reviewer", outcome: "allowed"}});
    });

    test("路径与命令之外的判定对象原样交给审批者", async () => {
        const s = setup();
        await judge(s, "kit.shot", {}, "exec", "auto");
        expect(s.reviewed.map((item) => [item.subjects, item.paths])).toEqual([[[{kind: "screen", value: "window"}], [{access: "read", address: "work://a.md"}]]]);
    });

    test("auto 下规则先判：放行不问审批者，询问转问，拒绝直接拒", async () => {
        const ruled = (action: Rule["action"]) => setup({userRules: () => [rule(action)]});
        const allowed = ruled("allow");
        expect(await judge(allowed, "kit.write", writeArgs("work://out.md"), "write", "auto")).toEqual({verdict: "allow", by: "rule", cause: {kind: "rule", layer: "user"}});
        expect(allowed.reviewed).toHaveLength(0);
        const asked = ruled("ask");
        await judge(asked, "kit.write", writeArgs("work://out.md"), "write", "auto");
        expect([asked.reviewed.length, asked.escalated.map((item) => item.cause)]).toEqual([0, [{kind: "rule", layer: "user"}]]);
        expect((await judge(ruled("deny"), "kit.write", writeArgs("work://out.md"), "write", "auto")).verdict).toBe("deny");
    });

    test("转问交回的结论就是钩子的结论；不传转问时与原样交回询问（带来源）相同", async () => {
        const allowing = setup({escalate: async () => ({verdict: "allow", by: "bot"})});
        expect(await judge(allowing, "kit.write", writeArgs("work://out.md"), "write", "ask")).toEqual({verdict: "allow", by: "bot"});
        const plain = setup({withEscalate: false, userRules: () => [rule("ask", "要问一下")]});
        expect(await judge(plain, "kit.write", writeArgs("work://out.md"), "write", "ask")).toEqual({verdict: "ask", reason: "要问一下", cause: {kind: "rule", layer: "user"}});
        const reviewedPlain = setup({withEscalate: false, reviewer: {verdict: "ask", reason: "看不懂", cause: {kind: "reviewer", outcome: "escalated"}}});
        expect(await judge(reviewedPlain, "kit.write", writeArgs("work://out.md"), "write", "auto")).toEqual({verdict: "ask", reason: "看不懂", cause: {kind: "reviewer", outcome: "escalated"}});
    });
});

describe("本会话都批准（输出 18）", () => {
    test("转问之后仍要问、调用含命令时带要记的前缀；转问放行时不带", async () => {
        const s = setup();
        expect(await judge(s, "kit.shell", shell("git push origin main"), "exec", "ask")).toEqual({verdict: "ask", cause: {kind: "approval-mode", mode: "ask"}, remember: {label: "git push *", rules: [{tool: "kit.shell", when: {type: "command", pattern: "git push *"}, action: "allow"}]}});
        const ruled = setup({userRules: () => [{tool: "kit.shell", when: {type: "command", pattern: "git push *"}, action: "ask"}]});
        expect((await judge(ruled, "kit.shell", shell("git push origin main"), "exec", "ask")) as unknown).toMatchObject({cause: {kind: "rule", layer: "user"}, remember: {label: "git push *"}});
        const allowing = setup({escalate: async () => ({verdict: "allow", by: "bot"})});
        expect(await judge(allowing, "kit.shell", shell("git push origin main"), "exec", "ask")).toEqual({verdict: "allow", by: "bot"});
    });

    test("来源是闸门、写入总要问的根、作品规则文件读不了时不能记", async () => {
        const remembers = async (overrides: Partial<ApprovalHookOptions>, tool: string, args: Readonly<Record<string, unknown>>, effect: ToolEffect, mode: ApprovalMode) => {
            const verdict = await judge(setup(overrides), tool, args, effect, mode) as {cause?: unknown; remember?: unknown};
            return [verdict.cause, verdict.remember];
        };
        expect(await remembers({}, "kit.shell", shell("touch a"), "exec", "ask")).toEqual([{kind: "approval-mode", mode: "ask"}, {label: "touch *", rules: [{tool: "kit.shell", when: {type: "command", pattern: "touch *"}, action: "allow"}]}]);
        expect(await remembers({gated: () => "discuss"}, "kit.shell", shell("touch a"), "exec", "ask")).toEqual([{kind: "gate", mode: "discuss"}, false]);
        expect(await remembers({}, "kit.write", writeArgs("user://a.json"), "write", "ask")).toEqual([{kind: "confirm-writes"}, false]);
        expect(await remembers({projectRules: async () => "invalid"}, "kit.shell", shell("touch a"), "exec", "ask")).toEqual([{kind: "rules-invalid"}, false]);
    });
});
