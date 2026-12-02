/**
 * bot 不能用的原因文字（docs/specs/bots/view.md 输出 7）：按 `code` 与 `problem.code` 写，中英两份；用与窗口同一个宿主引擎的严格模式，
 * 缺键、缺插值参数会抛错。
 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";
import type {DisplayLocale} from "nbook/shared/localized-text";

import type zhCN from "../locales/zh-CN.json";
import type {BotUnavailable} from "../shared/contracts";
import {BOTS_TEXT_NAMESPACE} from "../shared/text";
import {botsCatalogs} from "./text";
import {unavailableText} from "./unavailable-text";

const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[BOTS_TEXT_NAMESPACE]: botsCatalogs}), BOTS_TEXT_NAMESPACE);
const zh = textIn("zh-CN");
const en = textIn("en-US");

describe("不可用的原因（view.md 输出 7）", () => {
    const cases: readonly (readonly [string, BotUnavailable, string, string])[] = [
        ["找不到", {code: "unknown-profile", profile: "user.writer"}, "找不到岗位 Profile user.writer", "Can't find the role Profile user.writer"],
        ["装不起来", {code: "profile-invalid", profile: "user.writer"}, "岗位 Profile user.writer 装不起来", "The role Profile user.writer can't be loaded"],
        ["不可用、没有 problem：只写前半句", {code: "profile-unavailable", profile: "user.writer"}, "岗位 Profile user.writer 不可用", "The role Profile user.writer isn't usable"],
        ["缺工具：列出 id", {code: "profile-unavailable", profile: "user.writer", problem: {code: "tools-missing", tools: ["read_file", "web_search"]}}, "岗位 Profile user.writer 不可用：缺少工具 read_file、web_search", "The role Profile user.writer isn't usable: missing tools read_file, web_search"],
        ["缺工具、运行时判出的不带 id", {code: "profile-unavailable", profile: "user.writer", problem: {code: "tools-missing"}}, "岗位 Profile user.writer 不可用：缺少工具", "The role Profile user.writer isn't usable: missing tools"],
        ["缺扩展：列出 id", {code: "profile-unavailable", profile: "user.writer", problem: {code: "extensions-missing", extensions: ["nbook.bots.memory"]}}, "岗位 Profile user.writer 不可用：缺少扩展 nbook.bots.memory", "The role Profile user.writer isn't usable: missing extensions nbook.bots.memory"],
        ["别的码：写码", {code: "profile-unavailable", profile: "user.writer", problem: {code: "slot-collision"}}, "岗位 Profile user.writer 不可用：slot-collision", "The role Profile user.writer isn't usable: slot-collision"],
    ];
    for (const [label, reason, chinese, english] of cases) {
        test(label, () => {
            expect(unavailableText(reason, zh)).toBe(chinese);
            expect(unavailableText(reason, en)).toBe(english);
        });
    }
});
