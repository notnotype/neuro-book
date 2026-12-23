/**
 * “动手前先问”页的换算（docs/specs/agent/permissions.md 输出 22）：页面说的“直接做、先问、不许”与宿主套件真正的判定一致；挑一格写出
 * 的规则真的起作用，也不动别的规则。
 */

import {describe, expect, test} from "bun:test";

import {decide, layerResult, mergeLayers} from "@notnotype/nb-harness/kit/approval";
import type {CallView} from "@notnotype/nb-harness/kit/approval";

import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {canonServerPlugin} from "nbook/plugins/canon/backend/agent-tools";
import {plotServerPlugin} from "nbook/plugins/plot/backend/server";
import {webBackendPlugin} from "nbook/plugins/web-tools/backend/plugin";

import type {Rule} from "./shared/permissions";
import {TOOLS_POINT} from "./shared/points";
import type {AgentToolDeclaration} from "./shared/points";
import type {ApprovalMode} from "./shared/settings";
import {APPROVAL_MODE_ORDER, canChoose, deedAction, deedRuled, DEEDS, lineOf, lineRule, LINE_STOPS, listedRules, modeAction, moveListed, withDeed, withListedRule} from "./web/permission-deeds";
import type {Deed, DeedId} from "./web/permission-deeds";

const deed = (id: DeedId): Deed => DEEDS.find((item) => item.id === id)!;
const EFFECT: Readonly<Record<DeedId, "read" | "write" | "exec">> = {read: "read", web: "read", scratch: "write", edit: "write", canon: "write", command: "exec", unsure: "exec", settings: "write"};

/** 照产品的钩子判一次：用户与作品两层规则、审批模式；“自动判断”交给审批模型的那一格另算。 */
function judged(id: DeedId, mode: ApprovalMode, user: readonly Rule[], project: readonly Rule[] = []): string {
    const results = deed(id).tools.map((tool) => {
        const paths = EFFECT[id] === "write" && id === "edit" ? [{address: "projects://p1/正文/第一章.md", access: "write" as const}] : [];
        const view: CallView = {tool: tool.id, ...(tool.name === undefined ? {} : {toolName: tool.name}), args: {}, paths, unresolvedPaths: false, others: [], subjectsAvailable: true, argv: EFFECT[id] === "exec" ? ["git", "status"] : null, opaqueText: null, redirectWrites: false, changesVariables: false};
        const hit = (rules: readonly Rule[]) => (rules.length === 0 ? null : layerResult(rules, [view], (glob) => glob, () => undefined));
        const merged = mergeLayers({user: hit(user), project: hit(project.filter((rule) => rule.action !== "allow")), session: null});
        return decide({
            rules: merged === null ? null : {action: merged.hit.action, cause: {kind: "rule", layer: merged.layer}},
            gate: null,
            gateTexts: {blockedText: ""},
            modeWriteAction: "deny",
            effect: EFFECT[id],
            approvalMode: mode,
            // 自动判断下，写作品里的稿子与设定免问（permissions.md 输出 19）。
            autoWrite: id === "edit" || id === "canon",
        }).verdict;
    });
    expect(new Set(results).size).toBe(1);
    return results[0]!;
}

describe("页面说的与真正的判定一致", () => {
    const TOOLED = DEEDS.filter((item) => item.tools.length > 0).map((item) => item.id);

    test("没有规则时，四档下每一类；自动判断的命令交审批模型，页面按“有数的直接做、拿不准的问”画成两行", () => {
        for (const mode of APPROVAL_MODE_ORDER) {
            for (const id of TOOLED) {
                const verdict = judged(id, mode, []);
                if (mode === "auto" && EFFECT[id] === "exec") expect(verdict).toBe("review");
                else expect(`${mode} ${id} ${verdict}`).toBe(`${mode} ${id} ${deedAction(deed(id), mode, [])}`);
            }
        }
    });

    test("把一类定成三格里的任一格：写出的规则让判定正好是那一格", () => {
        for (const mode of APPROVAL_MODE_ORDER) {
            for (const id of TOOLED) {
                for (const action of ["allow", "ask", "deny"] as const) {
                    if (!canChoose(deed(id), mode, action)) continue;
                    const rules = withDeed([], deed(id), action);
                    expect(`${mode} ${id} ${action}: ${judged(id, mode, rules)}`).toBe(`${mode} ${id} ${action}: ${action}`);
                    expect(deedAction(deed(id), mode, rules)).toBe(action);
                }
            }
        }
    });

    test("前面有一条通配的规则管着时，挑了照样起作用", () => {
        const wide: Rule = {tool: "nbook.canon.*", action: "deny"};
        const rules = withDeed([wide], deed("canon"), "allow");
        expect(judged("canon", "ask", rules)).toBe("allow");
        expect(rules).toContainEqual(wide);
    });

    test("这本书的规则只能更严，放行不算", () => {
        const book: Rule[] = [{tool: "write", action: "deny"}, {tool: "edit", action: "deny"}];
        expect(judged("edit", "yolo", [], book)).toBe("deny");
        expect(deedAction(deed("edit"), "yolo", [], book)).toBe("deny");
        const loose: Rule[] = [{tool: "shell", action: "allow"}, {tool: "eval", action: "allow"}];
        expect(judged("command", "ask", [], loose)).toBe("ask");
        expect(deedAction(deed("command"), "ask", [], loose)).toBe("ask");
    });

    test("全部放行下“先问”的规则不问，那一格也挑不了", () => {
        const rules = withDeed([], deed("command"), "ask");
        expect(judged("command", "yolo", rules)).toBe("allow");
        expect(deedAction(deed("command"), "yolo", rules)).toBe("allow");
        expect(canChoose(deed("command"), "yolo", "ask")).toBe(false);
    });
});

describe("线与各行", () => {
    test("线落在第一件要问的事上面，越松越往下", () => {
        for (const [level, mode] of APPROVAL_MODE_ORDER.entries()) {
            expect(DEEDS.map((item) => modeAction(item, mode))).toEqual(DEEDS.map((_, index) => (index < LINE_STOPS[level]! ? "allow" : "ask")));
        }
        expect([...LINE_STOPS].sort((a, b) => a - b)).toEqual([...LINE_STOPS]);
    });

    test("每一类说的工具真的有人贡献，名字与读写等级也对得上；设定的写入工具一个不漏", () => {
        const declared = new Map([agentBackendPlugin, webBackendPlugin, canonServerPlugin, plotServerPlugin].flatMap((plugin) => plugin.entries).flatMap((entry) => (entry.contributions ?? []).filter((item) => item.capability === TOOLS_POINT).map((item) => [item.id, item.declaration as AgentToolDeclaration] as const)));
        for (const item of DEEDS) {
            for (const tool of item.tools) expect({id: tool.id, name: declared.get(tool.id)?.providerName, effect: declared.get(tool.id)?.effect}).toEqual({id: tool.id, name: tool.name, effect: EFFECT[item.id]});
        }
        const canonWrites = [...declared].filter(([id, tool]) => /^nbook\.(?:canon|plot)\./u.test(id) && tool.effect !== "read").map(([id]) => id);
        expect(deed("canon").tools.map((tool) => tool.id).sort()).toEqual(canonWrites.sort());
        const runs = [...declared].filter(([, tool]) => tool.effect === "exec").map(([id]) => id);
        expect(deed("command").tools.map((tool) => tool.id).sort()).toEqual(runs.sort());
    });

    test("没有工具可写的两类改不了", () => {
        expect(DEEDS.filter((item) => item.tools.length === 0).map((item) => item.id)).toEqual(["scratch", "settings"]);
        expect(canChoose(deed("settings"), "ask", "allow")).toBe(false);
    });
});

describe("写回规则", () => {
    const push: Rule = {tool: "shell", when: {type: "command", pattern: "git push *"}, action: "deny", reason: "先让我看"};
    const chapter: Rule = {tool: "write", when: {type: "path", glob: "projects://p1/正文/**", access: "write"}, action: "deny"};
    const manual: Rule = {tool: "shell", action: "ask", reason: "手写的，带理由"};

    test("还原只去掉矩阵写的那几条，别的原样留着", () => {
        const rules = withDeed([push, chapter, manual], deed("edit"), "allow");
        expect(deedRuled(deed("edit"), rules)).toBe(true);
        expect(listedRules(rules).map((item) => item.rule)).toEqual([push, chapter, manual]);
        expect(withDeed(rules, deed("edit"), null)).toEqual([push, chapter, manual]);
    });

    test("写得更细的规则仍然先算", () => {
        const rules = withDeed([push], deed("command"), "allow");
        expect(rules[0]).toEqual(push);
        expect(judged("command", "ask", rules)).toBe("allow");
    });

    test("新加的一条放在矩阵写的前面；上移、下移只和列表里挨着的换", () => {
        const matrix = withDeed([], deed("command"), "allow");
        const added = withListedRule([push, ...matrix], chapter);
        expect(added.slice(0, 2)).toEqual([push, chapter]);
        const mixed = [push, ...matrix, chapter];
        expect(listedRules(moveListed(mixed, mixed.length - 1, -1)).map((item) => item.rule)).toEqual([chapter, push]);
        expect(moveListed(mixed, 0, -1)).toEqual(mixed);
    });

    test("能在行里改的两种来回不变，别的不当成这两种", () => {
        for (const rule of [push, lineRule("path", "projects://p1/设定/**", "ask")]) {
            const line = lineOf(rule)!;
            expect(lineRule(line.kind, line.value, rule.action, rule.reason)).toEqual(rule);
        }
        expect(lineOf(manual)).toBeNull();
        expect(lineOf(chapter)).toBeNull();
        expect(lineOf({tool: "*", when: {type: "path", glob: "**/.env"}, action: "deny"})).toBeNull();
    });
});
