/**
 * 规则的匹配与合并、判定顺序与来源（docs/specs/agent/permissions.md 输出 1–5、8、10–12、27）：纯计算的结果表。
 */

import {describe, expect, test} from "bun:test";

import type {ApprovalMode, ToolEffect} from "../../kernel/contracts.js";
import type {Rule} from "../shapes.js";
import {decide} from "./judge.js";
import type {ModeWriteAction, RuleOutcome} from "./judge.js";
import {evaluate, layerResult, matchesCommand, mergeLayers, ROOT_ABSENT} from "./rules.js";
import type {CallView, RuleHit} from "./rules.js";

/** 闸门的文字由宿主给；这里只看它们进了哪里。 */
const GATE = {blockedText: "gate-blocked"};

const view = (patch: Partial<CallView> = {}): CallView => ({tool: "kit.shell", toolName: "shell", args: {}, paths: [], unresolvedPaths: false, others: [], subjectsAvailable: true, argv: null, opaqueText: null, redirectWrites: false, changesVariables: false, ...patch});
const noExpand = (glob: string): string => glob;
const hit = (action: RuleHit["action"]): RuleHit => ({action});

describe("命令按词比对（输出 11）", () => {
    test.each([
        ["git push *", ["git", "push"], true],
        ["git push *", ["git", "push", "origin", "main"], true],
        ["git push *", ["git", "-c", "x=y", "push"], false],
        ["git push *", ["git", "pushx"], false],
        ["git push", ["git", "push"], true],
        ["git push", ["git", "push", "origin"], false],
        ["git pu*", ["git", "push"], true],
        ["rm *", ["rm", "a b"], true],
    ] as const)("%s 比对 %j：%s", (pattern, argv, expected) => {
        expect(matchesCommand(pattern, argv)).toBe(expected);
    });
});

describe("匹配器（输出 8、10）", () => {
    test("arg：关键词不分大小写，点分路径；写错的正则算不出来", () => {
        const args = {prompt: "Draw a BLOODY scene", size: {w: 5}};
        expect(evaluate({type: "arg", path: "prompt", op: "keywords", value: ["bloody", "x"]}, view({args}), noExpand)).toBe(true);
        expect(evaluate({type: "arg", path: "prompt", op: "keywords", value: ["cat"]}, view({args}), noExpand)).toBe(false);
        expect(evaluate({type: "arg", path: "size.w", op: "eq", value: "5"}, view({args}), noExpand)).toBe(true);
        expect(evaluate({type: "arg", path: "none", op: "eq", value: "5"}, view({args}), noExpand)).toBe(false);
        expect(evaluate({type: "arg", path: "prompt", op: "regex", value: "("}, view({args}), noExpand)).toBe("unknown");
    });

    test("path：看访问方式；有算不出地址的写目标时，没命中算不出来", () => {
        const paths = [{access: "write" as const, address: "projects://b/正文/一.md"}];
        expect(evaluate({type: "path", glob: "projects://b/正文/**"}, view({paths}), noExpand)).toBe(true);
        expect(evaluate({type: "path", glob: "projects://b/正文/**", access: "read"}, view({paths}), noExpand)).toBe(false);
        expect(evaluate({type: "path", glob: "**/一.md"}, view({paths}), noExpand)).toBe(true);
        expect(evaluate({type: "path", glob: "projects://b/设定/**"}, view({paths, unresolvedPaths: true}), noExpand)).toBe("unknown");
        expect(evaluate({type: "path", glob: "project://x"}, view({paths}), () => null)).toBe("unknown");
    });

    test("path：这个会话里确定没有规则的根时不匹配，not 包住时命中；仍然算不出来的照旧（输出 8）", () => {
        const absent = (): typeof ROOT_ABSENT => ROOT_ABSENT;
        const writes = [{access: "write" as const, address: "sessions://s/home/a.md"}];
        const rule = {type: "path", glob: "bot://memory/**", access: "write"};
        expect(evaluate(rule, view({paths: writes}), absent)).toBe(false);
        expect(evaluate({not: rule}, view({paths: writes}), absent)).toBe(true);
        // 有算不出地址的写目标也不改结果：规则的根在这个会话里没有，那条写不会落进去。
        expect(evaluate(rule, view({paths: writes, unresolvedPaths: true}), absent)).toBe(false);
        expect(evaluate(rule, view({paths: writes}), () => null)).toBe("unknown");
        expect(evaluate({not: rule}, view({paths: writes}), () => null)).toBe("unknown");
    });

    test("path：调用里没有这条条件要的访问的路径、也没有算不出来的路径时不匹配，不论规则展开得了展开不了", () => {
        const reads = [{access: "read" as const, address: "sessions://s/home/a.md"}];
        const writeRule = {type: "path", glob: "project://secret/**", access: "write"};
        expect(evaluate(writeRule, view({paths: reads}), () => null)).toBe(false);
        expect(evaluate(writeRule, view(), () => null)).toBe(false);
        expect(evaluate({type: "path", glob: "project://secret/**"}, view(), () => null)).toBe(false);
        // 访问对上了、或有算不出来的路径时才展开：展开不了照旧算不出来。
        expect(evaluate({type: "path", glob: "project://secret/**", access: "read"}, view({paths: reads}), () => null)).toBe("unknown");
        expect(evaluate(writeRule, view({paths: reads, unresolvedPaths: true}), () => null)).toBe("unknown");
    });

    test("subject：扩展的对象不用改匹配器", () => {
        expect(evaluate({type: "subject", kind: "host", glob: "prod*"}, view({others: [{kind: "host", value: "prod-1"}]}), noExpand)).toBe(true);
        expect(evaluate({type: "subject", kind: "host", glob: "prod*"}, view({others: [{kind: "host", value: "dev"}]}), noExpand)).toBe(false);
    });

    test("组合是三值的：not 不把算不出来变成命中", () => {
        const unknown = {type: "没有这种"};
        const yes = {type: "arg", path: "a", op: "eq", value: "1"};
        const no = {type: "arg", path: "a", op: "eq", value: "2"};
        const on = view({args: {a: "1"}});
        expect(evaluate({not: unknown}, on, noExpand)).toBe("unknown");
        expect(evaluate({not: no}, on, noExpand)).toBe(true);
        expect(evaluate({all: [yes, unknown]}, on, noExpand)).toBe("unknown");
        expect(evaluate({all: [no, unknown]}, on, noExpand)).toBe(false);
        expect(evaluate({any: [yes, unknown]}, on, noExpand)).toBe(true);
        expect(evaluate({any: [no, unknown]}, on, noExpand)).toBe("unknown");
    });

    test("取不到判定对象：看对象的都算不出来，看参数的照常", () => {
        const on = view({subjectsAvailable: false, args: {a: "1"}});
        expect(evaluate({type: "path", glob: "**"}, on, noExpand)).toBe("unknown");
        expect(evaluate({type: "command", pattern: "rm *"}, on, noExpand)).toBe("unknown");
        expect(evaluate({type: "arg", path: "a", op: "eq", value: "1"}, on, noExpand)).toBe(true);
    });
});

describe("一层的结果（输出 5、12、14）", () => {
    const shell = (pattern: string, action: Rule["action"]): Rule => ({tool: "shell", when: {type: "command", pattern}, action});
    const of = (rules: readonly Rule[], views: readonly CallView[]): RuleHit["action"] | undefined => layerResult(rules, views, noExpand, () => undefined)?.action;
    const commands = (...argvs: string[][]): CallView[] => argvs.map((argv) => view({argv}));

    test("第一条命中；工具名与 id 都认", () => {
        expect(of([shell("rm *", "allow"), shell("rm *", "deny")], commands(["rm", "x"]))).toBe("allow");
        expect(of([{tool: "kit.*", action: "ask"}], commands(["ls"]))).toBe("ask");
        expect(of([{tool: "other", action: "deny"}], commands(["ls"]))).toBeUndefined();
    });

    test("复合命令：任一条拒绝就拒绝，任一条询问就询问，全部放行才放行，否则没命中", () => {
        const rules = [shell("git status", "allow"), shell("git diff *", "allow"), shell("git push *", "ask"), shell("rm *", "deny")];
        expect(of(rules, commands(["git", "status"], ["git", "diff"]))).toBe("allow");
        expect(of(rules, commands(["git", "status"], ["ls"]))).toBeUndefined();
        expect(of(rules, commands(["git", "status"], ["git", "push"]))).toBe("ask");
        expect(of(rules, commands(["git", "push"], ["rm", "x"]))).toBe("deny");
    });

    test("每条都要命中放行（输出 12）：cd a && touch b 只放行 touch 时没命中，cd 也放行才放行", () => {
        const both = [view({argv: ["cd", "a"]}), view({argv: ["touch", "b"]})];
        expect(of([shell("touch *", "allow")], both)).toBeUndefined();
        expect(of([shell("touch *", "allow"), shell("cd *", "allow")], both)).toBe("allow");
        expect(of([shell("touch *", "allow")], [view({argv: ["cd", "a"]})])).toBeUndefined();
    });

    test("写重定向：只看命令的放行规则不放行，路径规则可以；拒绝规则不受影响", () => {
        const redirected = [view({argv: ["echo", "a"], redirectWrites: true, paths: [{access: "write", address: "temps://s/a"}]})];
        expect(of([{tool: "shell", action: "allow"}, {tool: "shell", when: {type: "path", glob: "temps://**"}, action: "deny"}], redirected)).toBe("deny");
        expect(of([shell("echo *", "allow")], redirected)).toBeUndefined();
        expect(of([{tool: "shell", action: "allow"}], redirected)).toBeUndefined();
        expect(of([{tool: "shell", when: {type: "path", glob: "temps://**", access: "write"}, action: "allow"}], redirected)).toBe("allow");
        expect(of([shell("echo *", "deny")], redirected)).toBe("deny");
    });

    test("算不出来：拒绝与询问算命中，放行不算，都报告", () => {
        const reported: string[] = [];
        const broken = (action: Rule["action"]): Rule => ({tool: "shell", when: {type: "没有这种"}, action});
        const result = (action: Rule["action"]) => layerResult([broken(action)], commands(["ls"]), noExpand, (rule) => reported.push(rule.action))?.action;
        expect(result("deny")).toBe("deny");
        expect(result("ask")).toBe("ask");
        expect(result("allow")).toBeUndefined();
        expect(reported).toEqual(["deny", "ask", "allow"]);
    });

    test("规则的根在这个会话里没有：拒绝与询问都不命中，也不报告算不出来（输出 8）", () => {
        const reported: string[] = [];
        const rules: Rule[] = [{tool: "*", when: {type: "path", glob: "bot://memory/**", access: "write"}, action: "deny"}, {tool: "*", when: {type: "path", glob: "bot://**"}, action: "ask"}];
        const writes = [view({tool: "kit.write", toolName: "write", paths: [{access: "write", address: "sessions://s/home/a.md"}]})];
        expect(layerResult(rules, writes, () => ROOT_ABSENT, (rule) => reported.push(rule.action))).toBeNull();
        expect(reported).toEqual([]);
    });

    test("改了变量的调用（输出 13）：放行规则不生效，整个工具的也一样；询问与拒绝照常按词比对", () => {
        const changed = [view({argv: ["git", "diff"], changesVariables: true})];
        expect(of([shell("git diff *", "allow")], changed)).toBeUndefined();
        expect(of([{tool: "shell", action: "allow"}], changed)).toBeUndefined();
        expect(of([shell("git diff *", "ask")], changed)).toBe("ask");
        expect(of([{tool: "shell", action: "allow"}, shell("git diff *", "deny")], changed)).toBe("deny");
    });

    test("看不懂的命令：放行规则不生效，询问与拒绝按文本包含比对", () => {
        const opaque = [view({opaqueText: "eval git push origin"})];
        expect(of([shell("eval *", "allow")], opaque)).toBeUndefined();
        expect(of([{tool: "shell", action: "allow"}], opaque)).toBeUndefined();
        expect(of([shell("git push *", "deny")], opaque)).toBe("deny");
        // 不生效的放行规则等于没写，不挡后面的。
        expect(of([{tool: "shell", action: "allow"}, shell("git push *", "deny")], opaque)).toBe("deny");
        expect(of([shell("git pu* origin", "ask")], opaque)).toBe("ask");
        expect(of([shell("rm *", "deny")], opaque)).toBeUndefined();
    });
});

describe("三层合并（输出 2）", () => {
    const merged = (user: RuleHit["action"] | null, project: RuleHit["action"] | null, session: RuleHit["action"] | null) => mergeLayers({
        user: user === null ? null : hit(user), project: project === null ? null : hit(project), session: session === null ? null : hit(session),
    });

    test.each([
        ["项目询问盖不住用户拒绝", "deny", "ask", null, "deny", "user"],
        ["本会话批准盖不住用户拒绝", "deny", null, "allow", "deny", "user"],
        ["本会话批准盖不住项目拒绝", null, "deny", "allow", "deny", "project"],
        ["本会话批准盖过用户询问", "ask", null, "allow", "allow", "session"],
        ["本会话批准盖过项目询问", null, "ask", "allow", "allow", "session"],
        ["项目询问收紧用户放行", "allow", "ask", null, "ask", "project"],
        ["用户询问先于项目询问", "ask", "ask", null, "ask", "user"],
        ["只有本会话询问", null, null, "ask", "ask", "session"],
        ["只有用户放行", "allow", null, null, "allow", "user"],
    ] as const)("%s：结果 %s，来自 %s 层（输出 27 的 layer）", (_name, user, project, session, expected, layer) => {
        const result = merged(user, project, session);
        expect([result?.hit.action, result?.layer]).toEqual([expected, layer]);
    });

    test("都没命中", () => {
        expect(merged(null, null, null)).toBeNull();
    });

    test("命中命令模式的规则带 label，按命令先后取第一条得出结果的；超过 200 个字符按码点截断；不是命令模式的没有", () => {
        const command = (pattern: string, action: Rule["action"]): Rule => ({tool: "shell", when: {type: "command", pattern}, action});
        const views = [view({argv: ["git", "status"]}), view({argv: ["git", "push"]}), view({argv: ["git", "diff"]})];
        expect(layerResult([command("git diff *", "allow"), command("git push *", "allow"), command("git status", "allow")], views, noExpand, () => undefined)).toEqual({action: "allow", label: "git status"});
        expect(layerResult([command("git diff *", "ask"), command("git push *", "ask")], views, noExpand, () => undefined)).toEqual({action: "ask", label: "git push *"});
        const long = `${"字".repeat(199)}😀😀 *`;
        expect(layerResult([command(long, "ask")], [view({argv: [`${"字".repeat(199)}😀😀`]})], noExpand, () => undefined)?.label).toBe(`${"字".repeat(199)}😀`);
        expect(layerResult([{tool: "shell", action: "ask"}], views, noExpand, () => undefined)).toEqual({action: "ask"});
    });
});

describe("判定顺序（输出 1）", () => {
    const USER_RULE = {kind: "rule", layer: "user"} as const;
    const outcome = (action: RuleHit["action"]): RuleOutcome => ({action, cause: USER_RULE});
    /** `gate` 是闸门名（宿主给的，例如 Agent 模式 id）；`own` 是钩子算好的“只写自有目录”。 */
    const judged = (rules: RuleHit["action"] | null, gate: string | null, approvalMode: ApprovalMode, effect: ToolEffect = "write", modeWriteAction: ModeWriteAction = "deny", own = false): string => {
        const verdict = decide({rules: rules === null ? null : outcome(rules), gate, gateTexts: GATE, modeWriteAction, effect, approvalMode, own});
        return verdict.verdict === "deny" ? `deny:${verdict.rejection.code}` : verdict.verdict;
    };

    const MODES: ApprovalMode[] = ["ask", "allow-writes", "auto", "yolo"];

    test.each(MODES)("%s：拒绝规则先于一切", (mode) => {
        expect(judged("deny", null, mode)).toBe("deny:rule-denied");
        expect(judged("deny", "plan", mode)).toBe("deny:rule-denied");
        expect(judged("deny", "plan", mode, "read")).toBe("deny:rule-denied");
        expect(judged("deny", null, mode, "write", "deny", true)).toBe("deny:rule-denied");
    });

    test.each(MODES)("%s：闸门下不是读、又不是只写自有目录的，放行规则与审批模式都放不过", (mode) => {
        expect(judged(null, "plan", mode)).toBe("deny:mode-blocked");
        expect(judged("allow", "plan", mode)).toBe("deny:mode-blocked");
        expect(judged("ask", "plan", mode)).toBe("deny:mode-blocked");
        expect(judged(null, "plan", mode, "exec")).toBe("deny:mode-blocked");
        expect(judged(null, "plan", mode, "write", "ask")).toBe("ask");
        expect(judged("allow", "plan", mode, "write", "ask")).toBe("ask");
    });

    test.each(MODES)("%s：闸门下读与只写自有目录照常往下判", (mode) => {
        expect(judged(null, "plan", mode, "read")).toBe("allow");
        expect(judged(null, "plan", mode, "write", "deny", true)).toBe("allow");
        expect(judged(null, "plan", mode, "exec", "deny", true)).toBe("allow");
    });

    test("放行规则放行；询问规则询问，yolo 下放行", () => {
        expect(judged("allow", null, "ask", "exec")).toBe("allow");
        expect(judged("ask", null, "ask", "read")).toBe("ask");
        expect(judged("ask", null, "allow-writes")).toBe("ask");
        expect(judged("ask", null, "yolo", "exec")).toBe("allow");
    });

    test.each(MODES)("%s：只写自有目录（第 5 步）不分闸门与审批模式都放行，by 是 mode:scratch；询问规则先于它照问（yolo 除外）", (mode) => {
        for (const gate of [null, "plan"]) {
            expect(decide({rules: null, gate, gateTexts: GATE, modeWriteAction: "deny", effect: "write", approvalMode: mode, own: true})).toEqual({verdict: "allow", by: "mode:scratch", cause: {kind: "own"}});
        }
        expect(judged("ask", null, mode, "write", "deny", true)).toBe(mode === "yolo" ? "allow" : "ask");
    });

    test("没命中按审批模式", () => {
        expect(judged(null, null, "ask", "read")).toBe("allow");
        expect(judged(null, null, "ask", "write")).toBe("ask");
        expect(judged(null, null, "ask", "exec")).toBe("ask");
        expect(judged(null, null, "allow-writes", "write")).toBe("allow");
        expect(judged(null, null, "allow-writes", "exec")).toBe("ask");
        expect(judged(null, null, "yolo", "exec")).toBe("allow");
    });

    test("auto：读与免问的写放行，其余交审批者；规则与闸门排在审批者前面", () => {
        const auto = {rules: null, gate: null, gateTexts: GATE, modeWriteAction: "deny", approvalMode: "auto"} as const;
        expect(decide({...auto, effect: "read"})).toEqual({verdict: "allow", by: "mode:read", cause: {kind: "read"}});
        expect(decide({...auto, effect: "write", autoWrite: true})).toEqual({verdict: "allow", by: "mode:auto", cause: {kind: "auto-writes"}});
        expect(decide({...auto, effect: "write"})).toEqual({verdict: "review"});
        expect(decide({...auto, effect: "exec"})).toEqual({verdict: "review"});
        expect(decide({...auto, effect: "exec", rules: outcome("allow")})).toEqual({verdict: "allow", by: "rule", cause: USER_RULE});
        expect(decide({...auto, effect: "exec", rules: outcome("ask")})).toEqual({verdict: "ask", cause: USER_RULE});
        expect(decide({...auto, effect: "exec", rules: outcome("deny")}).verdict).toBe("deny");
        expect(decide({...auto, effect: "exec", gate: "plan"}).verdict).toBe("deny");
    });

    test("规则的 reason 进给模型的拒绝文字与询问", () => {
        const verdict = decide({rules: {action: "deny", reason: "不许推送", cause: USER_RULE}, gate: null, gateTexts: GATE, modeWriteAction: "deny", effect: "exec", approvalMode: "ask"});
        expect(verdict).toEqual({verdict: "deny", rejection: {code: "rule-denied", by: "rule", params: {reason: "不许推送"}}});
        expect(decide({rules: {action: "ask", reason: "要问一下", cause: USER_RULE}, gate: null, gateTexts: GATE, modeWriteAction: "deny", effect: "exec", approvalMode: "ask"})).toEqual({verdict: "ask", reason: "要问一下", cause: USER_RULE});
    });
});

describe("来源（输出 27）：判定表的每一行", () => {
    const base = {rules: null, gate: null, gateTexts: GATE, modeWriteAction: "ask", effect: "exec", approvalMode: "ask"} as const;
    const PROJECT_RULE = {kind: "rule", layer: "project"} as const;
    const SESSION_RULE = {kind: "rule", layer: "session", label: "git diff *"} as const;

    test.each([
        ["第 2 步闸门询问：gate 与宿主给的闸门名", {gate: "plan", effect: "write"}, {verdict: "ask", cause: {kind: "gate", mode: "plan"}}],
        ["第 3 步作品层放行规则", {rules: {action: "allow", cause: PROJECT_RULE}}, {verdict: "allow", by: "rule", cause: PROJECT_RULE}],
        ["第 4 步会话层询问规则带 label", {rules: {action: "ask", cause: SESSION_RULE}}, {verdict: "ask", cause: SESSION_RULE}],
        ["第 4 步写入总要问的根", {rules: {action: "ask", cause: {kind: "confirm-writes"}}}, {verdict: "ask", cause: {kind: "confirm-writes"}}],
        ["第 4 步规则文件读不了", {rules: {action: "ask", cause: {kind: "rules-invalid"}}}, {verdict: "ask", cause: {kind: "rules-invalid"}}],
        ["第 4 步 yolo 放过用户层询问：overrode", {rules: {action: "ask", cause: {kind: "rule", layer: "user"}}, approvalMode: "yolo"}, {verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "rule", layer: "user"}}}],
        ["第 4 步 yolo 放过写入总要问的根", {rules: {action: "ask", cause: {kind: "confirm-writes"}}, approvalMode: "yolo"}, {verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}}}],
        ["第 5 步只写自有目录", {own: true, effect: "write"}, {verdict: "allow", by: "mode:scratch", cause: {kind: "own"}}],
        ["第 6 步读", {effect: "read"}, {verdict: "allow", by: "mode:read", cause: {kind: "read"}}],
        ["第 6 步 ask 下的写", {effect: "write"}, {verdict: "ask", cause: {kind: "approval-mode", mode: "ask"}}],
        ["第 6 步 allow-writes 下的执行", {approvalMode: "allow-writes"}, {verdict: "ask", cause: {kind: "approval-mode", mode: "allow-writes"}}],
        ["第 6 步 allow-writes 下的写", {approvalMode: "allow-writes", effect: "write"}, {verdict: "allow", by: "mode:allow-writes", cause: {kind: "approval-mode", mode: "allow-writes"}}],
        ["第 6 步 yolo", {approvalMode: "yolo"}, {verdict: "allow", by: "mode:yolo", cause: {kind: "approval-mode", mode: "yolo"}}],
        ["第 6 步 auto 的免问写", {approvalMode: "auto", effect: "write", autoWrite: true}, {verdict: "allow", by: "mode:auto", cause: {kind: "auto-writes"}}],
    ] as const)("%s", (_name, patch, expected) => {
        expect(decide({...base, ...patch} as Parameters<typeof decide>[0])).toEqual(expected as unknown as ReturnType<typeof decide>);
    });
});
