import {describe, expect, it} from "bun:test";

import {relativeAge, resumeOrdinal} from "../src/components/discover/resume";

const NOW = Date.UTC(2026, 11, 10, 12, 0, 0);
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

describe("relativeAge", () => {
    it.each([
        [30_000, {key: "resume.justNow"}],
        [5 * MINUTE, {key: "resume.minutesAgo", count: 5}],
        [3 * HOUR + 10 * MINUTE, {key: "resume.hoursAgo", count: 3}],
        [DAY + HOUR, {key: "resume.yesterday"}],
        [9 * DAY, {key: "resume.daysAgo", count: 9}],
        [65 * DAY, {key: "resume.monthsAgo", count: 2}],
        [800 * DAY, {key: "resume.yearsAgo", count: 2}],
    ])("距今 %i 毫秒", (age, expected) => {
        expect(relativeAge(NOW - age, NOW)).toEqual(expected as ReturnType<typeof relativeAge>);
    });

    it("时钟回拨（存档时间在未来）按“刚刚”", () => {
        expect(relativeAge(NOW + DAY, NOW)).toEqual({key: "resume.justNow"});
    });
});

describe("resumeOrdinal", () => {
    it("章序取标题自带的“第N章”，没有时用接口给的已发布章序号", () => {
        expect(resumeOrdinal({chapterTitle: "第三章 钟声", chapterIndex: 5})).toBe("三");
        expect(resumeOrdinal({chapterTitle: "第12章 雾港", chapterIndex: 14})).toBe("12");
        expect(resumeOrdinal({chapterTitle: "序章 归来", chapterIndex: 1})).toBe("1");
    });
});
