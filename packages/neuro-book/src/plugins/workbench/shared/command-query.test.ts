import {describe, expect, it} from "bun:test";
import {Type} from "typebox";

import type {CommandMetadata} from "nbook/plugins/commands/shared/contracts";

import {matchCommandText, parseCommandQuery, parseLineNumber, searchCommands, searchPickItems} from "./command-query";
import {textIn} from "nbook/shared/testing/text";

function command(id: string, zh: string, overrides: Partial<CommandMetadata> = {}): CommandMetadata {
    return {id, source: "nbook.test", title: {"zh-CN": zh, "en-US": zh}, description: `run ${id}`, args: Type.Object({}, {additionalProperties: false}), effect: "read", ...overrides};
}

describe("parseCommandQuery", () => {
    it("按原始首字符路由：`>` 与 `:` 各删一个前缀，其余（含空串与 @）都是命令文本", () => {
        expect(parseCommandQuery(">undo")).toEqual({mode: "commands", text: "undo"});
        expect(parseCommandQuery("> undo ")).toEqual({mode: "commands", text: "undo"});
        expect(parseCommandQuery(">")).toEqual({mode: "commands", text: ""});
        expect(parseCommandQuery(":15")).toEqual({mode: "line", text: "15"});
        expect(parseCommandQuery(": 15 ")).toEqual({mode: "line", text: "15"});
        expect(parseCommandQuery(":")).toEqual({mode: "line", text: ""});
        expect(parseCommandQuery("undo")).toEqual({mode: "commands", text: "undo"});
        expect(parseCommandQuery("")).toEqual({mode: "commands", text: ""});
        expect(parseCommandQuery("@文件")).toEqual({mode: "commands", text: "@文件"});
        expect(parseCommandQuery(" :15")).toEqual({mode: "commands", text: ":15"});
    });
});

describe("parseLineNumber", () => {
    it("只接受正的十进制 safe integer", () => {
        expect(parseLineNumber("1")).toBe(1);
        expect(parseLineNumber("60")).toBe(60);
        for (const text of ["0", "1.5", "15:2", "", " ", "-1", "+1", "01", "1 ", "第1行", "9007199254740993"]) {
            expect(parseLineNumber(text)).toBeNull();
        }
    });
});

describe("matchCommandText", () => {
    it("精确 0、前缀 1、连续包含 2+起点、非连续 100+10×间隔+起点", () => {
        expect(matchCommandText("跳转到行", "跳转到行")).toEqual({score: 0, ranges: [[0, 4]]});
        expect(matchCommandText("跳转到行", "跳转")).toEqual({score: 1, ranges: [[0, 2]]});
        expect(matchCommandText("跳转到行", "到行")).toEqual({score: 4, ranges: [[2, 4]]});
        expect(matchCommandText("跳x转x到x行", "跳转到行")).toEqual({score: 130, ranges: [[0, 1], [2, 3], [4, 5], [6, 7]]});
        expect(matchCommandText("聚焦编辑器", "跳转")).toBeNull();
    });

    it("大小写不敏感；空查询命中一切且不产生片段", () => {
        expect(matchCommandText("Undo Edit", "undo edit")).toEqual({score: 0, ranges: [[0, 9]]});
        expect(matchCommandText("Undo Edit", "ue")).toEqual({score: 110, ranges: [[0, 1], [5, 6]]});
        expect(matchCommandText("Undo", "")).toEqual({score: 0, ranges: []});
    });

    it("代理对不被劈开；起点分数按 code point 算", () => {
        const label = "第 1 行 😀 命令";
        const match = matchCommandText(label, "😀");
        expect(match).toEqual({score: 8, ranges: [[6, 8]]});
        expect(label.slice(6, 8)).toBe("😀");
        expect(matchCommandText("😀跳", "跳")).toEqual({score: 3, ranges: [[2, 3]]});
    });
});

describe("searchCommands", () => {
    const commands = [
        command("nbook.edit.undo", "撤销", {category: {"zh-CN": "编辑", "en-US": "Edit"}, keybinding: "Mod+Z"}),
        command("nbook.edit.redo", "重做"),
        command("nbook.quick-open.open-line", "跳转到行…"),
        command("nbook.app.edit-everything", "Edit Everything"),
    ];

    it("命中项带上显示语言的标题与分类、默认键位与标亮片段；写给 Agent 的英文说明不带出来", () => {
        const items = searchCommands(commands, "撤", [], textIn("zh-CN"));
        expect(items).toEqual([{
            id: "nbook.edit.undo",
            label: "撤销",
            category: "编辑",
            shortcut: "Mod+Z",
            labelMatches: [[0, 1]],
        }]);
        expect(searchCommands(commands, "undo", [], textIn("en-US"))[0]).toMatchObject({label: "撤销", category: "Edit"});
    });

    it("别的界面语言下的标题也能命中，不渲染片段（语言切换后旧输入仍命中）", () => {
        const theme = command("nbook.workbench.switch-theme", "切换主题", {title: {"zh-CN": "切换主题", "en-US": "Change Theme"}});
        expect(searchCommands([theme], "切换主题", [], textIn("en-US"))).toMatchObject([{id: "nbook.workbench.switch-theme", label: "Change Theme", labelMatches: undefined}]);
    });

    it("按 id 命中也算候选，但不渲染标亮片段", () => {
        const items = searchCommands(commands, "open-line", [], textIn("zh-CN"));
        expect(items.map((item) => item.id)).toEqual(["nbook.quick-open.open-line"]);
        expect(items[0]?.labelMatches).toBeUndefined();
    });

    it("看不见的 id 与别的语言的标题只认词开头的连续命中；英文说明不参与匹配", () => {
        const list = [
            command("nbook.view.set-mode", "切换场景与 IDE 模式", {title: {"zh-CN": "切换场景与 IDE 模式", "en-US": "Toggle Scene / IDE Mode"}}),
            command("nbook.view.toggle-sidebar", "显示或隐藏侧栏", {title: {"zh-CN": "显示或隐藏侧栏", "en-US": "Toggle Side Bar"}}),
            command("nbook.agent.codex-prompt", "和 Codex 说话", {title: {"zh-CN": "和 Codex 说话", "en-US": "Talk to Codex"}, description: "Open the IDE side chat { layer: \"user\" }"}),
        ];
        expect(searchCommands(list, "IDE", [], textIn("zh-CN")).map((item) => item.id)).toEqual(["nbook.view.set-mode"]);
        expect(searchCommands(list, "layer", [], textIn("zh-CN"))).toEqual([]);
        // 词开头仍然命中：按英文名或 id 找得到。
        expect(searchCommands(list, "side", [], textIn("zh-CN")).map((item) => item.id)).toEqual(["nbook.view.toggle-sidebar"]);
        expect(searchCommands(list, "toggle side bar", [], textIn("zh-CN")).map((item) => item.id)).toEqual(["nbook.view.toggle-sidebar"]);
    });

    it("匹配分为主、MRU 为次、同分按 id；空查询只按 MRU 与 id", () => {
        expect(searchCommands(commands, "edit", ["nbook.edit.undo"], textIn("zh-CN")).map((item) => item.id)).toEqual([
            "nbook.app.edit-everything",
            "nbook.edit.undo",
            "nbook.edit.redo",
        ]);
        expect(searchCommands(commands, "edit", ["nbook.edit.redo"], textIn("zh-CN")).map((item) => item.id)).toEqual([
            "nbook.app.edit-everything",
            "nbook.edit.redo",
            "nbook.edit.undo",
        ]);
        expect(searchCommands(commands, "", ["nbook.edit.redo"], textIn("zh-CN")).map((item) => item.id)).toEqual([
            "nbook.edit.redo",
            "nbook.app.edit-everything",
            "nbook.edit.undo",
            "nbook.quick-open.open-line",
        ]);
        expect(searchCommands(commands, "并不存在的命令", [], textIn("zh-CN"))).toEqual([]);
    });
});

describe("选择模式的候选", () => {
    const items = [
        {id: "b", label: "book", detail: "/drafts/book", alternates: []},
        {id: "a", label: "alpha", detail: "/books/alpha", alternates: []},
        {id: "c", label: "cookbook", alternates: []},
    ];

    it("空查询保持请求里的次序；标签与说明都参与匹配，只有标签命中才给片段", () => {
        expect(searchPickItems(items, "").map((item) => item.id)).toEqual(["b", "a", "c"]);
        const byDetail = searchPickItems(items, "drafts");
        expect(byDetail).toEqual([{id: "b", label: "book", description: "/drafts/book", labelMatches: undefined}]);
        expect(searchPickItems(items, "book").map((item) => [item.id, item.labelMatches])).toEqual([["b", [[0, 4]]], ["a", undefined], ["c", [[4, 8]]]]);
    });

    it("别的界面语言下的写法也能匹配，不给片段（语言切换后旧输入仍命中）", () => {
        const shown = [{id: "nbook", label: "NeuroBook", detail: "current", alternates: ["当前"]}, {id: "macos", label: "macOS", alternates: []}];
        expect(searchPickItems(shown, "当前")).toEqual([{id: "nbook", label: "NeuroBook", description: "current", labelMatches: undefined}]);
    });
});
