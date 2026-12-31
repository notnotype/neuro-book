/** 写不进去、读不出来时给作者看的话：不露失败码（docs/specs/plot/beats.md 失败与恢复）。 */

import {describe, expect, test} from "bun:test";

import {testTextPort} from "nbook/shared/testing/text-port";
import {boundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../locales/zh-CN.json";
import {failureText} from "../page-shell";
import {plotCatalogs} from "../text";
import {formatBeatFailure} from "./canon-bridge";

const text = boundText<typeof zhCN>(testTextPort("zh-CN", {"nbook.plot": plotCatalogs}), "nbook.plot");

describe("失败给作者看的话", () => {
    test("认得的写成一句话；认不出的写看得懂的说明，内部写法与码都不露", () => {
        expect(formatBeatFailure({code: "not-found"} as never)).toBe("它已经不在了，可能刚被删掉");
        expect(formatBeatFailure({code: "external-failed", detail: "Failed to fetch"} as never)).toBe("现在连不上，稍后再试");
        expect(formatBeatFailure({code: "validation-failed", problems: [{code: "invalid-at", message: "先后的位置不对"}]} as never)).toBe("先后的位置不对");
        for (const failure of [{code: "brand-new-code"}, {code: "x-y", detail: "boom"}]) expect(formatBeatFailure(failure as never)).toBe("这次改动没有成功");
        expect(formatBeatFailure({code: "validation-failed", problems: [{code: "invalid-at", message: "invalid at"}, {code: "quote-not-found", message: "basis quote is not in the chapter text or the tellings"}]} as never)).toBe("它改的一个数引着一句原话，那句话找不到了；先在“编辑更多”里核对它改了什么");
        expect(formatBeatFailure({code: "validation-failed", problems: [{code: "invalid-at", message: "invalid at"}]} as never)).toBe("改完以后和别处的设定或先后对不上，所以没有改");
        expect(failureText({code: "brand-new-code"}, text)).toBe("剧情的数据读不出来，稍后再试");
        expect(failureText({code: "not-found"}, text)).toBe("剧情的数据读不出来：找不到这个条目");
    });
});
