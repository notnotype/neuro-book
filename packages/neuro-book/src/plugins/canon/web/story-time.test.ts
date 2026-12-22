/** “故事时间”设置页的读写（docs/specs/canon/time.md 输入表与输出 13、20）：一行日期与存着的日期互换，历法与词表不合法时说得出哪里。 */

import {describe, expect, it} from "bun:test";

import {GREGORIAN} from "@notnotype/nb-time";
import type {Calendar} from "@notnotype/nb-time";

import {dayOneText, ownWords, readCalendarSource, readDayOne, readWordsSource, storyCalendar} from "./story-time";

const TEN: Calendar = {
    ...GREGORIAN,
    months: Array.from({length: 10}, (_, index) => ({id: `x${String(index + 1)}`, name: `${String(index + 1)}月`, days: 36})),
    leap: [],
    eras: [{id: "jingan", name: "靖安", start: 300}],
};

describe("故事的第 1 天", () => {
    it("一行字读成历法里的日子，再写回来还是那一行；纪年认名字", () => {
        expect(readDayOne("1999-10-04", GREGORIAN)).toEqual({year: 1999, month: "m10", day: 4});
        expect(dayOneText({year: 1999, month: "m10", day: 4}, GREGORIAN)).toBe("1999-10-4");
        const own = readDayOne("靖安 3-10-36", TEN);
        expect(own).toEqual({era: "jingan", year: 3, month: "x10", day: 36});
        expect(dayOneText(own, TEN)).toBe("靖安 3-10-36");
    });

    it("空的是不填；写法不对、历法里没有这一天、没有这个纪年都读不出", () => {
        expect(readDayOne("  ", GREGORIAN)).toBeNull();
        for (const wrong of ["1999", "1999-13-1", "1999-2-30", "靖安 3-2-1"]) expect(readDayOne(wrong, GREGORIAN)).toBeUndefined();
        expect(readDayOne("3-11-1", TEN)).toBeUndefined();
    });

    it("换了历法以后原来那天不在里面，写成空的", () => {
        expect(dayOneText({year: 1999, month: "m10", day: 4}, TEN)).toBe("");
    });
});

describe("历法与词表", () => {
    it("没填是公历，合法的是自己的，不合法时退回公历并说第一处", () => {
        expect(storyCalendar(null).kind).toBe("gregorian");
        expect(storyCalendar(TEN)).toEqual({kind: "custom", calendar: TEN});
        const broken = storyCalendar({...TEN, months: []});
        expect(broken).toMatchObject({kind: "broken", calendar: GREGORIAN});
        expect(broken.kind === "broken" && broken.problem).toContain("/months");
    });

    it("窗口里的原文合法才收；不是 JSON、不是对象、词的写法不对都说得出原因", () => {
        expect(readCalendarSource(JSON.stringify(TEN))).toMatchObject({ok: true});
        for (const source of ["{", "[]", "{}"]) expect(readCalendarSource(source).ok).toBe(false);
        expect(readWordsSource('{"words":{"几天":{"min":2,"max":5,"unit":"day"}}}', GREGORIAN).ok).toBe(true);
        const wrong = readWordsSource('{"words":{"几天":{"min":9,"max":5,"unit":"day"}}}', GREGORIAN);
        expect(wrong.ok === false && wrong.problem).toContain("/words/几天");
    });

    it("数自己改过的词", () => {
        expect([null, {}, {words: null}, {words: {几天: {unit: "day"}, 半晌: {unit: "hour"}}}].map(ownWords)).toEqual([0, 0, 0, 2]);
    });
});
