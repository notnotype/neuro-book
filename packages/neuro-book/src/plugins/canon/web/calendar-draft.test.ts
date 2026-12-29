/** 历法编辑的草稿（docs/specs/plot/timeline-worldlines-ui.md 输出 21 到 26、30）：存着的与一格一格之间来回换不丢东西，哪里不对落在哪一格。 */

import {describe, expect, it} from "bun:test";

import {GREGORIAN, validateCalendar} from "@notnotype/nb-time";
import type {Calendar} from "@notnotype/nb-time";

import {addEra, addLeap, addMonth, addPeriod, applyTemplate, checkDraft, checkStored, daysAnchor, draftOf, fitMonth, lookOf, marksOf, MAX_DAYS, moveMonth, removeMonth, setMonthDays, stepMonthDays, storedOf, usesOf} from "./calendar-draft";
import type {UsedDate} from "./calendar-draft";
import {CALENDAR_TEMPLATES, TEMPLATE_CALENDARS} from "./calendar-templates";

const STAR: Calendar = {
    version: 3, unit: "minute", hoursPerDay: 24, minutesPerHour: 60,
    months: [{id: "jin", name: "金月", days: 36}, {id: "ye", name: "夜月", days: 36}],
    leap: [{every: 4, offset: 2, months: {ye: 37}}],
    eras: [{id: "xing", name: "星纪", start: 601}],
    periods: [{id: "dawn", name: "清晨", from: 5, to: 8}],
};
const DAY_ONE = {era: "xing", year: 21, month: "jin", day: 26};
const FUZZY = {words: {几天: {min: 3, max: 5, unit: "day"}, 半晌: {min: 1, unit: "hour"}}, approx: {year: 2}};
const star = () => draftOf({calendar: STAR, dayOne: DAY_ONE, fuzzy: FUZZY})!;
const used = (day: number, year: number, month = "ye"): UsedDate => ({change: `c${String(day)}`, text: "录下证词", statement: {kind: "date", era: "xing", year, month, day, basis: {kind: "author"}}});

describe("历法草稿", () => {
    it("读进来再存回去是同一份；没设的三项仍是没设，和内置一样的词不另存", () => {
        expect(storedOf(star())).toEqual({calendar: STAR, dayOne: DAY_ONE, fuzzy: FUZZY});
        const empty = {calendar: null, dayOne: null, fuzzy: null};
        expect(storedOf(draftOf(empty)!)).toEqual(empty);
        expect(storedOf(draftOf({...empty, calendar: GREGORIAN})!)).toEqual(empty);
        expect(draftOf({...empty, calendar: {months: "十二个"}})).toBeNull();
    });

    it("改名、挪次序不改 id；新加的 id 不撞；去掉的月从闰年规则里一起去掉", () => {
        const draft = star();
        draft.months[1]!.name = "长夜月";
        moveMonth(draft, 1, -1);
        addMonth(draft, "新月");
        addEra(draft, "");
        addPeriod(draft, "");
        const next = storedOf(draft).calendar as Calendar;
        expect(next.months.map((month) => month.id)).toEqual(["ye", "jin", "m3"]);
        expect(new Set(next.eras!.map((era) => era.id)).size).toBe(2);
        removeMonth(draft, 0);
        expect(storedOf(draft).calendar).not.toHaveProperty("leap");
        addLeap(draft);
        draft.eras[1]!.name = "新纪";
        draft.periods[1]!.name = "上午";
        expect(validateCalendar(storedOf(draft).calendar).ok).toBe(true);
    });

    it("每一处不对都落在它那一格上；空着的格子、没起的名字、重名的词也算", () => {
        const broken = (edit: (draft: ReturnType<typeof star>) => void) => {
            const draft = star();
            edit(draft);
            const checked = checkDraft(draft);
            return checked.ok ? [] : checked.problems.map(({path, kind}) => [path, kind]);
        };
        expect(broken(() => undefined)).toEqual([]);
        expect(broken((draft) => {
            draft.months[0]!.days = "";
            draft.months[1]!.name = " ";
            draft.leap[0]!.offset = "9";
            draft.periods[0]!.to = "30";
        })).toEqual([["/months/1/name", "name"], ["/months/0/days", "positive"], ["/leap/0/offset", "offset"], ["/periods/0/to", "hour"]]);
        expect(broken((draft) => (draft.dayOne!.day = "40"))).toEqual([["/dayOne", "dayOne"]]);
        expect(broken((draft) => void draft.words.push({word: "几天", min: "1", max: "", unit: "day", builtin: false}))).toEqual([["/words/几天", "wordTwice"]]);
        expect(broken((draft) => (draft.words[0]!.min = "9"))).toEqual([["/words/几天", "wordOrder"]]);
    });

    it("单位换成日：收起来的小时、分钟、时段与约几点写得不对也不拦，存成内置的数、去掉不成立的时段；写对的留着，换回去又都列出来", () => {
        const draft = star();
        draft.hours = "";
        draft.minutes = "0";
        draft.approx.hour = "x";
        addPeriod(draft, "");
        draft.periods[0]!.to = "30";
        expect(checkDraft(draft).ok).toBe(false);
        draft.unit = "day";
        // 词表里“半晌”按小时算，看得见，仍要改
        const visible = checkDraft(draft);
        expect(visible.ok ? [] : visible.problems.map((problem) => problem.path)).toEqual(["/words/半晌"]);
        draft.words = draft.words.filter((item) => item.word !== "半晌");
        expect(checkDraft(draft).ok).toBe(true);
        const saved = storedOf(draft).calendar as Calendar;
        expect(saved).toMatchObject({unit: "day", hoursPerDay: 24, minutesPerHour: 60});
        expect(saved).not.toHaveProperty("periods");
        draft.unit = "minute";
        expect(checkDraft(draft).ok).toBe(false);

        const fine = star();
        fine.unit = "day";
        expect(storedOf(fine).calendar).toMatchObject({periods: STAR.periods});
    });

    it("改一个月的天数：闰年那几天跟着走；打字经过的半截数不把差弄丢；扩到装得下时只放长", () => {
        const draft = star();
        const lengths = () => [draft.months[1]!.days, draft.leap[0]!.months[0]!.days];
        stepMonthDays(draft, "ye", 1);
        expect(lengths()).toEqual(["37", "38"]);
        const before = daysAnchor(draft, "ye");
        for (const typed of ["", "4", "40"]) setMonthDays(draft, "ye", typed, before);
        expect(lengths()).toEqual(["40", "41"]);
        fitMonth(draft, "ye", 41);
        expect(lengths()).toEqual(["41", "42"]);
        draft.months[1]!.days = "1";
        stepMonthDays(draft, "ye", -1);
        expect(draft.months[1]!.days).toBe("1");
    });

    it("扩到装得下：平年够长、闰年反而短的那种只补闰年；已经够长的不动", () => {
        const draft = star();
        draft.leap[0]!.months[0]!.days = "30";
        fitMonth(draft, "ye", 34);
        expect([draft.months[1]!.days, draft.leap[0]!.months[0]!.days]).toEqual(["36", "34"]);
    });

    it("天数填得不对时没有差可守：清空、填 0、小数都取不到依据，闰年那几天不跟着乱跳", () => {
        const draft = star();
        for (const wrong of ["", "0", "3.5", "-1", "9007199254740993"]) {
            draft.months[1]!.days = wrong;
            expect(daysAnchor(draft, "ye"), wrong).toBeNull();
            setMonthDays(draft, "ye", "40");
            expect(draft.leap[0]!.months[0]!.days, wrong).toBe("37");
        }
    });

    it("大得离谱的数当场指出来：一个月最多几天指到那个月，大到不精确的不当成合法的数；一年太长指得出名目", () => {
        const kinds = (change: (draft: ReturnType<typeof star>) => void) => {
            const draft = star();
            change(draft);
            const checked = checkDraft(draft);
            return checked.ok ? [] : checked.problems.map(({path, kind}) => [path, kind]);
        };
        expect(kinds((draft) => { draft.months[0]!.days = String(MAX_DAYS); })).toEqual([]);
        expect(kinds((draft) => { draft.months[0]!.days = String(MAX_DAYS + 1); })).toEqual([["/months/0/days", "tooLong"]]);
        expect(kinds((draft) => { draft.months[0]!.days = "9007199254740993"; })).toEqual([["/months/0/days", "positive"]]);
        const long = {...STAR, months: STAR.months.map((month) => ({...month, days: 9_000_000_000}))};
        const checked = checkStored({calendar: long, dayOne: null, fuzzy: null});
        expect(checked.ok ? [] : checked.problems.filter((problem) => problem.path === "").map((problem) => problem.kind)).toEqual(["yearLong"]);
    });

    it("模糊的词不像样就读不成一格一格的：交给源文字，不悄悄换回内置", () => {
        for (const fuzzy of ["几天", [], {words: "x"}, {words: []}, {words: {几天: 3}}, {approx: 2}]) expect(draftOf({calendar: STAR, dayOne: null, fuzzy}), JSON.stringify(fuzzy)).toBeNull();
        expect(checkStored({calendar: STAR, dayOne: null, fuzzy: {approx: 2}}).ok).toBe(false);
    });

    it("套模板：每份模板都合法；第 1 天按第几个月挪过去，词表不动", () => {
        for (const id of CALENDAR_TEMPLATES) expect(validateCalendar(TEMPLATE_CALENDARS[id]).ok, id).toBe(true);
        const next = storedOf(applyTemplate(star(), TEMPLATE_CALENDARS.dynasty));
        expect(next).toMatchObject({dayOne: {year: 621, month: "m1", day: 26}, fuzzy: FUZZY});
        // 那个月放不下这一日：收到那个月最后一天
        expect(storedOf(applyTemplate({...star(), dayOne: {era: "xing", year: "21", month: "jin", day: "36"}}, TEMPLATE_CALENDARS.dynasty))).toMatchObject({dayOne: {month: "m1", day: 30}});
        expect(checkDraft(applyTemplate(star(), TEMPLATE_CALENDARS.dynasty)).ok).toBe(true);
    });

    it("写着的日子落在月格里：平年放不下、闰年放得下的那一天按它写的那一年算", () => {
        const checked = checkDraft(star());
        if (!checked.ok) throw new Error("合法的历法没过");
        const marks = marksOf(checked.calendar, checked.compiled, [used(37, 22), used(37, 21), used(5, 21, "gone")]);
        expect(marks.map(({day, out}) => [day, out])).toEqual([[37, false], [37, true]]);
        expect(usesOf([used(1, 21), used(2, 21, "jin")], "month", "ye")).toBe(1);
        expect(lookOf(checked.compiled, 621)).toEqual({common: 72, leap: [73], leapYears: [622, 626, 630]});
    });
});
