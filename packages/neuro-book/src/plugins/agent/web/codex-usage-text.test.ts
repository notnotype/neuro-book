/** 额度窗口的名字与还有多久重置（docs/specs/agent/external-sessions.md 输出 23）。 */

import {expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";

import {resetIn, windowName} from "./codex-usage-text";
import {agentCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.agent": agentCatalogs});

test("窗口按 Codex 给的长短起名", () => {
    expect([300, 1440, 10_080, 43_200, 90, null].map((minutes) => port.t(windowName(minutes)))).toEqual(["5 小时", "每天", "每周", "30 天", "90 分钟", "额度"]);
});

test("还有多久重置：不足一分钟写 1 分，过了写正在重置", () => {
    const minute = 60_000;
    expect([3 * 1440 + 125, 1440, 200, 60, 0.1, 0, -5].map((left) => port.t(resetIn(left * minute, 0)))).toEqual([
        "3 天 2 小时后重置", "1 天 0 小时后重置", "3 小时 20 分后重置", "1 小时 0 分后重置", "1 分后重置", "正在重置", "正在重置",
    ]);
});
