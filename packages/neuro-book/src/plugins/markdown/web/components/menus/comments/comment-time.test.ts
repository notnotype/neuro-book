/** 批注卡上的时间（docs/specs/workbench/markdown-editing.md 输出 29）：近的写今天、昨天，远的写日期，没有或读不懂的不写。 */

import {describe, expect, it} from "bun:test";

import {commentTime} from "./comment-time";
import type {CommentTimeLabel} from "./comment-time";

const label: CommentTimeLabel = (key, params) => ({commentTimeJust: "刚刚", commentTimeToday: "今天 ", commentTimeYesterday: "昨天 "})[key] + (params?.time ?? "");
const at = (day: number, hour: number, minute: number): Date => new Date(2026, 10, day, hour, minute);
const show = (time: string | null): string | null => commentTime(time, at(11, 10, 45).getTime(), "zh-CN", label);

describe("批注的时间", () => {
    it("一分钟内写刚刚，当天与前一天带时分，更早与以后的写完整日期", () => {
        expect(show(at(11, 10, 45).toISOString())).toBe("刚刚");
        expect(show(at(11, 9, 40).toISOString())).toBe("今天 09:40");
        expect(show(at(10, 22, 18).toISOString())).toBe("昨天 22:18");
        expect(show(at(9, 7, 3).toISOString())).toBe("2026/11/9 07:03");
        expect(show(at(12, 7, 3).toISOString())).toBe("2026/11/12 07:03");
    });

    it("旧批注没有时间、手改成读不懂的字：不写", () => {
        expect([show(null), show("上周")]).toEqual([null, null]);
    });
});
