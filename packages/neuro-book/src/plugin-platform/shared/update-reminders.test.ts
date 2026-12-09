/**
 * 一键更新与命令行共用的“要留意的事”判断（update-reminders.ts，plugin-sources 输出 11、18、20）：每一项提醒单独成立时都挡住
 * “直接安装”，全都没有时才能直接装。
 */

import {describe, expect, it} from "bun:test";

import type {Origin} from "./origin";
import {canUpdateWithoutConfirm, hasReminders, remindersOf} from "./update-reminders";
import type {InstallPreview} from "./types";

const github = (tag: string, repo = "o/r"): Origin => ({kind: "github", repo, tag, sha256: "0".repeat(64)});

function preview(overrides: Partial<InstallPreview> = {}): InstallPreview {
    return {
        id: "example.hello",
        version: "1.1.0",
        installed: "1.0.0",
        relation: "upgrade",
        blocked: [],
        unchecked: [],
        publisher: "example",
        displayName: null,
        repository: null,
        contributes: {serverCode: false, browserCode: false, agentTools: 0, views: 0, skills: 0, profiles: 0},
        origin: github("v1.1.0"),
        originFrom: github("v1.0.0"),
        modified: false,
        repositoryChanged: false,
        addedContributions: {serverCode: false, agentTools: 0},
        ...overrides,
    };
}

describe("更新前的提醒", () => {
    it("同一仓库的新标签、没有改动、没有新增、没有受阻：没有提醒，可以直接更新", () => {
        expect(hasReminders(remindersOf(preview()))).toBe(false);
        expect(canUpdateWithoutConfirm(preview())).toBe(true);
    });

    it("来源变了（另一个仓库、另一种来源）、本地改动、仓库地址变了、新增服务端代码、新增 Agent 工具、有受阻的插件：各自都要确认", () => {
        const cases: Array<readonly [string, Partial<InstallPreview>]> = [
            ["另一个仓库", {origin: github("v1.1.0", "x/y")}],
            ["另一种来源", {origin: {kind: "git", url: "file:///r", ref: "v1.1.0", commit: "c"}}],
            ["本地改动", {modified: true}],
            ["仓库地址变了", {repositoryChanged: true}],
            ["新增服务端代码", {addedContributions: {serverCode: true, agentTools: 0}}],
            ["新增 Agent 工具", {addedContributions: {serverCode: false, agentTools: 2}}],
            ["有受阻的插件", {blocked: [{plugin: "example.other", entries: ["main"], reason: "version-mismatch", range: "^1.0.0"}]}],
        ];
        for (const [name, overrides] of cases) {
            expect([name, canUpdateWithoutConfirm(preview(overrides))]).toEqual([name, false]);
        }
    });

    it("首次安装没有可比的来源：不算来源变了", () => {
        expect(remindersOf(preview({originFrom: null, installed: null, relation: "install"})).sourceChanged).toBe(false);
    });
});
