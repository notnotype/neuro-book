import {describe, expect, it} from "bun:test";
import type {JsonValue, ToolCallView} from "./types";
import {builtinToolRenderers} from "./builtin-tools";
import {createAgentViewRegistry, presentationOf} from "./registry";
import {fileContentLines} from "./tool-detail-lines";
import {editInputChanges} from "./tool-formats";

const registry = createAgentViewRegistry([{source: "builtin:tools", tools: builtinToolRenderers}]);
const diffOf = (toolCall: ToolCallView) => registry.resolveTool(toolCall.name).diff?.(toolCall) ?? null;

function call(name: string, args: ToolCallView["args"], resultText?: string): ToolCallView {
    return {id: "c1", name, status: "success", args, ...(resultText === undefined ? {} : {result: {text: resultText, truncated: false}})};
}

describe("改文件工具的 diff", () => {
    it("edit 每个片段先删后增，片段之间加省略行", () => {
        const lines = diffOf(call("edit", {path: "a.md", edits: [{oldText: "旧1\n旧2", newText: "新"}, {oldText: "甲", newText: "乙"}]}));
        expect(lines?.map((line) => `${line.tone}:${line.text}`)).toEqual([
            "removed:旧1", "removed:旧2", "added:新", "muted:⋯", "removed:甲", "added:乙",
        ]);
    });

    it("apply_patch 去掉行首符号并按符号着色，文件头淡色；只有 files 没有 patch 时退回原始参数展示并照列变更文件", () => {
        const lines = diffOf(call("apply_patch", {patch: "*** Update File: a.md\n-旧\n+新\n 不变"}));
        expect(lines?.map((line) => `${line.tone ?? "plain"}:${line.text}`)).toEqual([
            "muted:*** Update File: a.md", "removed:旧", "added:新", "plain:不变",
        ]);
        const withoutPatch = call("apply_patch", {files: ["chapter1.md", "chapter2.md"]});
        expect(diffOf(withoutPatch)).toBeNull();
        const renderer = registry.resolveTool("apply_patch");
        expect(renderer.summary(withoutPatch)).toBe("chapter1.md, chapter2.md");
        expect(renderer.effects?.(withoutPatch).changed).toEqual([
            {path: "chapter1.md", added: null, removed: null},
            {path: "chapter2.md", added: null, removed: null},
        ]);
    });

    it("write 全部为新增", () => {
        expect(diffOf(call("write", {path: "a.md", content: "一\n二\n"}))?.every((line) => line.tone === "added")).toBe(true);
    });

    it("参数还在流式生成、内容还没到时给不出 diff（null）；整文件写空内容是“内容为空”", () => {
        expect(diffOf({...call("write", {path: "a.md"}), status: "streaming"})).toBeNull();
        expect(diffOf({...call("edit", {}), status: "streaming"})).toBeNull();
        expect(diffOf(call("write", {path: "a.md", content: ""}))).toEqual([]);
    });

    it("不改文件的工具没有 diff", () => {
        expect(registry.resolveTool("read").diff).toBeUndefined();
    });
});

describe("nb-harness 的 edit（参数是 input）", () => {
    const patchInput = "*** Begin Patch\n*** Update File: 正文/第三章.md\n@@\n-钟声敲到第十一下\n+钟声敲到第十二下\n*** End Patch";

    it("还没有结果时按 input 显示补丁，改到的文件从补丁头认出、带增删行数", () => {
        const edit = call("edit", {input: patchInput});
        expect(diffOf(edit)?.filter((line) => line.tone !== "muted")).toEqual([{text: "钟声敲到第十一下", tone: "removed"}, {text: "钟声敲到第十二下", tone: "added"}]);
        expect(editInputChanges(edit)).toEqual([{path: "正文/第三章.md", added: 1, removed: 1}]);
    });

    it("hashline 有结果时显示改完的那几行；改到的文件以 result.details.files 为准", () => {
        const edit = {...call("edit", {input: "[正文/第三章.md#a1]\n=1 钟声敲到第十二下"}), status: "success" as const, result: {text: "[正文/第三章.md]\n1:钟声敲到第十二下", truncated: false, details: {mode: "hashline", files: [{path: "正文/第三章.md", op: "update", warnings: []}]}}};
        expect(diffOf(edit)).toEqual([{text: "[正文/第三章.md]"}, {text: "1:钟声敲到第十二下"}]);
        expect(editInputChanges(edit)).toEqual([{path: "正文/第三章.md", added: null, removed: null}]);
    });

    it("结果记下的全局地址（`{address, status}`）是改到的文件，写失败的不算；write 也以结果的地址为准", () => {
        const details: JsonValue = {mode: "hashline", files: [{address: "sessions://s1/home/plan.md", status: "written"}, {address: "sessions://s1/home/b.md", status: "failed", code: "conflict"}]};
        const edit = {...call("edit", {input: "[session://plan.md#a1]\n=1 甲\n[session://b.md#b2]\n=1 乙"}), result: {text: "", truncated: false, details}};
        expect(editInputChanges(edit)).toEqual([{path: "sessions://s1/home/plan.md", added: null, removed: null}]);
        const write = {...call("write", {path: "session://plan.md", content: "一\n"}), result: {text: "", truncated: false, details: {files: [{address: "sessions://s1/home/plan.md", status: "written"}]}}};
        expect(registry.resolveTool("write").effects?.(write).changed).toEqual([{path: "sessions://s1/home/plan.md", added: 1, removed: null}]);
        // 还没有结果时按参数。
        expect(registry.resolveTool("write").effects?.(call("write", {path: "session://plan.md", content: "一\n"})).changed).toEqual([{path: "session://plan.md", added: 1, removed: null}]);
    });

    it("hashline 还没有结果时，从 [路径#标记] 认出改到的文件，行数未知", () => {
        expect(editInputChanges(call("edit", {input: "[设定/人物.md#k9]\n+3 新的一行\n[正文/第一章.md#z0]\n-1"}))).toEqual([
            {path: "设定/人物.md", added: null, removed: null},
            {path: "正文/第一章.md", added: null, removed: null},
        ]);
    });
});

describe("NeuroBook 的内置工具", () => {
    const entry = (name: string) => builtinToolRenderers.find((item) => item.toolNames?.includes(name))!;
    const callWith = (name: string, args: ToolCallView["args"], extra: Partial<ToolCallView> = {}): ToolCallView => ({id: "c", name, status: "success", args, ...extra});

    it("edit 的 old_string、new_string：diff 与增删行数", () => {
        const edit = entry("edit");
        const replace = callWith("edit", {path: "project://a.md", old_string: "旧\n行", new_string: "新"});
        expect(edit.diff!(replace)).toEqual([{text: "旧", tone: "removed"}, {text: "行", tone: "removed"}, {text: "新", tone: "added"}]);
        expect(edit.effects!(replace).changed).toEqual([{path: "project://a.md", added: 1, removed: 2}]);
    });

    it("grep、glob 算探索，shell 用命令的画法，ask 是节点", () => {
        expect(entry("grep").category).toBe("explore");
        expect(entry("glob").category).toBe("explore");
        expect(entry("shell").id).toBe("bash");
        expect(entry("ask").presentation).toBe("node");
        expect(entry("ask").summary(callWith("ask", {questions: [{question: "视角？", options: []}]}))).toBe("视角？");
    });

    it("ask 带 async 是过程里的一行（在停靠区答），不带是节点", () => {
        const ask = entry("ask");
        expect(presentationOf(ask, callWith("ask", {questions: [{question: "要几章？"}], async: true}, {status: "success"}))).toBe("line");
        expect(presentationOf(ask, callWith("ask", {questions: [{question: "要几章？"}]}, {status: "running"}))).toBe("node");
    });

    it("shell 跑过门槛自动转后台（结果带 autoBackground）也是常显的节点；结果来之前按卡片", () => {
        const shell = entry("shell");
        expect(presentationOf(shell, callWith("shell", {command: "bun run build"}, {status: "running"}))).toBe("card");
        expect(presentationOf(shell, callWith("shell", {command: "bun run build"}, {status: "success", result: {text: "已转到后台", details: {jobId: "job-1", autoBackground: true}} as never}))).toBe("node");
    });

    it("shell 带 async 是常显的节点（画宿主注入的后台命令），参数还在生成时按卡片；不带 async 是卡片", () => {
        const shell = entry("shell");
        expect(presentationOf(shell, callWith("shell", {command: "bun run build", async: true}, {status: "running"}))).toBe("node");
        expect(presentationOf(shell, callWith("shell", {command: "bun run build", async: true}, {status: "streaming"}))).toBe("card");
        expect(presentationOf(shell, callWith("shell", {command: "ls"}))).toBe("card");
        expect(shell.hostNode).toBe("backgroundCommand");
    });

    it("正在写的文件：摘要带路径与字数，写完了只有路径", () => {
        const write = entry("write");
        expect(write.summary(callWith("write", {path: "project://一.md", partialChars: 1200}, {status: "streaming"}))).toBe("project://一.md · 1200");
        expect(write.summary(callWith("write", {path: "project://一.md", content: "全文"}))).toBe("project://一.md");
    });

    it("read 的结果：去掉头一行与行号前缀，行号取自前缀，说明单独一行；目录原样；view_image 归为探索并展示图片路径", () => {
        const read = callWith("read", {path: "project://a.md"}, {result: {text: "[project://a.md#ab12]\n7:一\n8:二\n（第 7 到 8 行，共 20 行；用 offset 接着读）", truncated: false}});
        expect(fileContentLines(read)).toEqual({startLine: 7, lines: [{text: "一"}, {text: "二"}, {text: "（第 7 到 8 行，共 20 行；用 offset 接着读）", tone: "muted"}]});
        const directory = callWith("read", {path: "project://"}, {result: {text: "[project://] 目录，2 项\n正文/\n设定/", truncated: false}});
        expect(fileContentLines(directory).lines.map((line) => line.text)).toEqual(["[project://] 目录，2 项", "正文/", "设定/"]);
        const viewImg = entry("view_image");
        expect(viewImg.category).toBe("explore");
        expect(viewImg.summary(callWith("view_image", {path: "assets/cover.png"}))).toBe("assets/cover.png");
    });
});
