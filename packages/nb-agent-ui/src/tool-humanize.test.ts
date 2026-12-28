import {describe, expect, it} from "bun:test";

import {
    ALL_KNOWN_TOOL_MAPPINGS,
    formatApprovalSummary,
    formatDisplayAddress,
    formatObjectTitle,
    formatSummaryAddresses,
    humanizeToolAction,
} from "./tool-humanize";
import type {PendingApprovalView} from "./types";

const makeApproval = (patch: Partial<PendingApprovalView>): PendingApprovalView => ({
    kind: "approval",
    id: "a1",
    toolCallId: "c1",
    tool: "edit",
    args: {},
    preview: {state: "ready", files: []},
    ...patch,
});

describe("tool-humanize（工具名与地址可读化）", () => {
    it("剥离内部 URI 方案前缀为可读路径，覆盖 projects/project/bots/bot/sessions/session/profiles/profile/temps/tmp/user", () => {
        expect(formatDisplayAddress("projects://starflaw/正文/第42章_残炉.md")).toBe("正文 / 第42章_残炉.md");
        expect(formatDisplayAddress("project://manuscripts.binder/第一章.md")).toBe("manuscripts.binder / 第一章.md");
        expect(formatDisplayAddress("bots://lyra/memory/词表.md")).toBe("memory / 词表.md");
        expect(formatDisplayAddress("bot://persona.md")).toBe("persona.md");
        expect(formatDisplayAddress("sessions://s1/home/草稿.md")).toBe("home / 草稿.md");
        expect(formatDisplayAddress("session://home/草稿.md")).toBe("home / 草稿.md");
        expect(formatDisplayAddress("profiles://p1/笔记.md")).toBe("笔记.md");
        expect(formatDisplayAddress("profile://笔记.md")).toBe("笔记.md");
        expect(formatDisplayAddress("temps://s1/tmp.txt")).toBe("tmp.txt");
        expect(formatDisplayAddress("tmp://tmp.txt")).toBe("tmp.txt");
        expect(formatDisplayAddress("user://草稿.md")).toBe("草稿.md");
        expect(formatDisplayAddress("普通文本")).toBe("普通文本");
    });

    it("格式化工具行摘要中的单个、多路径与带流式字数的 URI", () => {
        expect(formatSummaryAddresses("projects://starflaw/正文/第42章_残炉.md")).toBe("正文 / 第42章_残炉.md");
        expect(formatSummaryAddresses("projects://starflaw/正文/第42章_残炉.md · 320")).toBe("正文 / 第42章_残炉.md · 320");
        expect(formatSummaryAddresses("project://a/一.md, projects://b/二.md")).toBe("a / 一.md, 二.md");
        expect(formatSummaryAddresses("git status")).toBe("git status");
    });

    it("提取章节与文档对象短名：第42章_残炉.md -> 《残炉》，第一章.md -> 《第一章》，普通文件保留文件名", () => {
        expect(formatObjectTitle("projects://starflaw/正文/第42章_残炉.md")).toBe("《残炉》");
        expect(formatObjectTitle("project://正文/第18章 暗潮.md")).toBe("《暗潮》");
        expect(formatObjectTitle("project://第一章.md")).toBe("《第一章》");
        expect(formatObjectTitle("user://notes.txt")).toBe("notes.txt");
    });

    it("审批摘要说人话：动作说中文、对象写书名号/文件名，不露英文内部名", () => {
        expect(formatApprovalSummary(makeApproval({
            tool: "edit",
            toolId: "nbook.agent.edit-replace",
            args: {path: "projects://starflaw/正文/第42章_残炉.md"},
        }), "zh-CN")).toBe("修改《残炉》");

        expect(formatApprovalSummary(makeApproval({
            tool: "write",
            toolId: "nbook.agent.write",
            args: {path: "project://大纲.md"},
        }), "zh-CN")).toBe("写入《大纲》");

        expect(formatApprovalSummary(makeApproval({
            tool: "shell",
            toolId: "nbook.agent.shell",
            args: {command: "git status"},
        }), "zh-CN")).toBe("运行命令");

        expect(formatApprovalSummary(makeApproval({
            tool: "write",
            toolId: "nbook.canon.write",
            title: "修改设定",
        }), "zh-CN")).toBe("修改设定");

        expect(formatApprovalSummary(makeApproval({
            tool: "write",
            toolId: "nbook.canon.write",
        }), "zh-CN")).toBe("写入设定");

        expect(formatApprovalSummary(makeApproval({
            tool: "screenshot",
            toolId: "nbook.page-agent.screenshot",
        }), "zh-CN")).toBe("截取画面");

        // 未知英文插件工具：不露英文内部名，写通用中文说法
        expect(formatApprovalSummary(makeApproval({
            tool: "sync_v2",
            toolId: "acme.plugin.sync_v2",
        }), "zh-CN")).toBe("执行操作");
        expect(formatApprovalSummary(makeApproval({
            tool: "sync_v2",
            toolId: "acme.plugin.sync_v2",
        }), "en-US")).toBe("Run action");
    });

    it("全仓已登记工具映射表均有地道中文说法，且未知工具绝不泄露英文内部名", () => {
        expect(ALL_KNOWN_TOOL_MAPPINGS.length).toBeGreaterThanOrEqual(40);
        for (const entry of ALL_KNOWN_TOOL_MAPPINGS) {
            expect(entry.zh.trim()).not.toBe("");
            expect(/[\u4e00-\u9fff]/u.test(entry.zh)).toBe(true);
            for (const key of entry.keys) {
                expect(humanizeToolAction(key, key, "zh-CN")).toBe(entry.zh);
            }
        }
        expect(humanizeToolAction("acme.foo.bar", "bar", "zh-CN")).toBe("执行操作");
        expect(humanizeToolAction(undefined, "custom_tool_xyz", "zh-CN")).toBe("执行操作");
    });
});
