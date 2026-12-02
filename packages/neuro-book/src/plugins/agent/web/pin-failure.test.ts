/**
 * 置顶失败的通知（docs/specs/agent/conversation.md 输出 53 的失败表“置顶失败：<原因>”）：认得的码写原因，连不上一类的通道码说
 * “连不上服务”（同“Bot”页），认不出的用通用的一句带上码；用与窗口同一个宿主引擎的严格模式，缺键、缺插值参数会抛错。
 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";
import type {DisplayLocale} from "nbook/shared/localized-text";

import type zhCN from "../locales/zh-CN.json";
import {AGENT_TEXT_NAMESPACE} from "../shared/text";
import {pinFailedText} from "./pin-failure";
import {agentCatalogs} from "./text";

const textIn = (locale: DisplayLocale) => boundText<typeof zhCN>(testTextPort(locale, {[AGENT_TEXT_NAMESPACE]: agentCatalogs}), AGENT_TEXT_NAMESPACE);
const zh = textIn("zh-CN");
const en = textIn("en-US");

describe("置顶失败的原因", () => {
    const cases: readonly (readonly [string, string, string])[] = [
        ["unknown-bot", "置顶失败：找不到这个 bot", "Couldn't pin: this bot isn't available"],
        ["storage-failed", "置顶失败：没有保存成功", "Couldn't pin: it wasn't saved"],
        ["provider-stopped", "置顶失败：暂时用不了，稍后再试", "Couldn't pin: not available right now; try again later"],
        ["unavailable", "置顶失败：连不上服务", "Couldn't pin: couldn't reach the service"],
        ["timeout", "置顶失败：连不上服务", "Couldn't pin: couldn't reach the service"],
        ["target-gone", "置顶失败：连不上服务", "Couldn't pin: couldn't reach the service"],
        ["unknown-outcome", "置顶失败：连不上服务", "Couldn't pin: couldn't reach the service"],
        ["something-new", "置顶失败：出错了（something-new）", "Couldn't pin: something went wrong (something-new)"],
    ];
    for (const [code, chinese, english] of cases) {
        test(code, () => {
            expect(pinFailedText(true, code, zh)).toBe(chinese);
            expect(pinFailedText(true, code, en)).toBe(english);
        });
    }

    test("取消置顶同样归类", () => {
        expect(pinFailedText(false, "timeout", zh)).toBe("取消置顶失败：连不上服务");
        expect(pinFailedText(false, "storage-failed", en)).toBe("Couldn't unpin: it wasn't saved");
    });
});
