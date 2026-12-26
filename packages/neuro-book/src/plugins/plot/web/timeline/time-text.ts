/**
 * 时间写成界面上的字：日期、第 N 天、钟点、间隔、说法、年龄与问题。历法里的月、纪、时段是作者起的名字，照原样写；其余的话走文案目录
 * （docs/specs/plot/timeline-worldlines-ui.md “边界与兼容”）。
 */

import {dayNumbers, dayOneTick, lastDayOf, type AgeAnswer, type CompiledCalendar, type DayOne, type FuzzyTable, type GapSpec, type GapUnit, type Statement} from "@notnotype/nb-time";
import type {TimelineBound, TimePendingItem, TimeProblems} from "@notnotype/nb-canon/schema";

import type {PlotText} from "../text";

/** 按历法写日期，还是写“第 N 天”。 */
export type Naming = "date" | "n";

export interface TimeTextContext {
    readonly compiled: CompiledCalendar;
    readonly dayOne: DayOne | undefined;
    readonly fuzzy: FuzzyTable;
    readonly t: PlotText;
    readonly beat: (id: string) => string | null;
    readonly person: (id: string) => string | null;
}

const two = (value: number): string => String(value).padStart(2, "0");
export const clip = (text: string, count: number): string => ([...text].length > count ? `${[...text].slice(0, count).join("")}…` : text);

export function createTimeText(ctx: TimeTextContext) {
    const {compiled, t} = ctx;
    const {calendar} = compiled;
    const eras = calendar.eras ?? [];
    const serialOf = (tick: number): number => Math.floor(tick / compiled.ticksPerDay);

    /** 绝对年份的写法：落在哪一纪就用那一纪的年数；没有纪年时直接写年份。 */
    const year = (absolute: number): string => {
        const era = eras.filter((item) => item.start <= absolute).at(-1);
        if (era !== undefined) return t("time.eraYear", {era: era.name, year: absolute - era.start + 1});
        return eras[0] === undefined ? t("time.year", {year: absolute}) : t("time.beforeEra", {era: eras[0].name, year: eras[0].start - absolute});
    };
    const month = (index: number): string => calendar.months[index]?.name ?? "";
    const yearMonth = (absolute: number, index: number): string => t("time.yearMonth", {year: year(absolute), month: month(index)});
    const date = (serial: number, near = false): string => {
        const parts = compiled.dayParts(serial);
        const short = t("time.monthDay", {month: month(parts.month), day: parts.day});
        return near ? short : t("time.yearMonth", {year: year(parts.year), month: short});
    };
    /** 这一天是故事第几天；早于第 1 天或没有第 1 天时为 null。 */
    const dayNumber = (serial: number): number | null => {
        if (ctx.dayOne === undefined) return null;
        const n = serial - serialOf(dayOneTick(compiled, ctx.dayOne)) + 1;
        return n >= 1 ? n : null;
    };
    const day = (serial: number, naming: Naming, near = false): string => {
        const n = naming === "n" ? dayNumber(serial) : null;
        return n === null ? date(serial, near) : t("time.dayN", {n});
    };
    /** 行头已经写着月份时用：只写几日，或第几天。 */
    const dayOnly = (serial: number, naming: Naming): string => {
        const n = naming === "n" ? dayNumber(serial) : null;
        return n === null ? t("time.dayOnly", {day: compiled.dayParts(serial).day}) : t("time.dayN", {n});
    };
    const clockAt = (tick: number): string => {
        const rest = tick - serialOf(tick) * compiled.ticksPerDay;
        const hour = Math.floor(rest / compiled.ticksPerHour);
        return `${String(hour)}:${two(compiled.ticksPerMinute === 0 ? 0 : rest % compiled.ticksPerHour)}`;
    };
    /** 一天之内的那一段：正好是一个时段写时段名，整天不写，否则写钟点。 */
    const clock = (lo: number, hi: number): string => {
        if (compiled.ticksPerHour === 0 || !Number.isFinite(lo) || !Number.isFinite(hi)) return "";
        const base = serialOf(lo) * compiled.ticksPerDay;
        if (lo === base && hi === base + compiled.ticksPerDay - 1) return "";
        for (const period of calendar.periods ?? []) {
            const to = (period.to > period.from ? period.to : period.to + calendar.hoursPerDay) * compiled.ticksPerHour - 1;
            if (lo === base + period.from * compiled.ticksPerHour && hi === base + to) return period.name;
        }
        const later = serialOf(hi) - serialOf(lo);
        if (later > 1) return "";
        // 整点的单位（历法只到时）写到那一小时，读起来比 “14:00 到 17:00” 准
        if (lo === hi) return clockAt(lo);
        return later === 0 ? t("time.span", {from: clockAt(lo), to: clockAt(hi)}) : t("time.spanNextDay", {from: clockAt(lo), to: clockAt(hi)});
    };
    const range = (lo: number, hi: number, naming: Naming, near = false): string => {
        const [low, high] = [Number.isFinite(lo), Number.isFinite(hi)];
        if (!low && !high) return t("time.unknown");
        if (!high) return t("time.onOrAfter", {time: day(serialOf(lo), naming, near)});
        if (!low) return t("time.onOrBefore", {time: day(lastDayOf(compiled, hi), naming, near)});
        const [a, b] = [serialOf(lo), serialOf(hi)];
        const inDay = clock(lo, hi);
        // 跨过零点的时段（深夜）属于它开始的那一天
        if (a === b || (b === a + 1 && inDay !== "" && lo % compiled.ticksPerDay !== 0)) return inDay === "" ? day(a, naming, near) : t("time.withClock", {day: day(a, naming, near), clock: inDay});
        if (naming === "n" && ctx.dayOne !== undefined) {
            const numbers = dayNumbers(compiled, ctx.dayOne, lo, hi);
            if (numbers !== null && numbers.first >= 1 && numbers.last !== null) return numbers.first === numbers.last ? t("time.dayN", {n: numbers.first}) : t("time.daysN", {from: numbers.first, to: numbers.last});
        }
        // 晚端停在夜里这种时段结束的那一刻时算前一天：和“第 N 天”写的是同一天（canon/time.md 输出 20）
        const last = Math.max(a, lastDayOf(compiled, hi));
        if (last === a) return day(a, naming, near);
        const [from, to] = [compiled.dayParts(a), compiled.dayParts(last)];
        if (lo === compiled.daysBefore(from.year) * compiled.ticksPerDay && hi === compiled.daysBefore(to.year + 1) * compiled.ticksPerDay - 1) return from.year === to.year ? year(from.year) : t("time.span", {from: year(from.year), to: year(to.year)});
        const months = from.day === 1 && to.day === compiled.monthDays(to.year)[to.month];
        const head = (text: string): string => (near ? text : t("time.yearMonth", {year: year(from.year), month: text}));
        if (from.year === to.year && from.month === to.month) return months ? head(month(from.month)) : head(t("time.monthDays", {month: month(from.month), from: from.day, to: to.day}));
        if (from.year === to.year) return months ? head(t("time.span", {from: month(from.month), to: month(to.month)})) : head(t("time.span", {from: date(a, true), to: date(last, true)}));
        return t("time.span", {from: date(a), to: date(last)});
    };

    const amount = (count: number, unit: GapUnit): string => t(`time.units.${unit}`, {count});
    const span = (min: number, max: number | null | undefined, unit: GapUnit): string => (max === undefined || max === null ? t("time.atLeast", {amount: amount(min, unit)}) : min === max ? amount(min, unit) : t("time.span", {from: String(min), to: amount(max, unit)}));
    /** 模糊词写出原词与它现在算多久（输出 7）。 */
    const gap = (value: GapSpec): string => {
        if (!("word" in value)) return span(value.min ?? 0, value.max, value.unit);
        const known = ctx.fuzzy.words[value.word];
        return known === undefined ? t("time.wordMissing", {word: value.word}) : t("time.word", {word: value.word, amount: span(known.min ?? 0, known.max, known.unit)});
    };
    /** 一段时长（tick）取整写：一天以上写天，否则写小时；两头取整后相同就写一个数。 */
    const duration = (lo: number, hi: number): string => {
        const [min, max] = [Math.max(0, lo), hi];
        const pick = (unit: "day" | "hour" | "minute", ticks: number): string => {
            const [a, b] = [Math.round(min / ticks), Number.isFinite(max) ? Math.round(max / ticks) : null];
            return span(a, b, unit);
        };
        const reach = Number.isFinite(max) ? max : min;
        if (reach >= compiled.ticksPerDay || compiled.ticksPerHour === 0) return pick("day", compiled.ticksPerDay);
        return reach >= compiled.ticksPerHour || compiled.ticksPerMinute === 0 ? pick("hour", compiled.ticksPerHour) : pick("minute", compiled.ticksPerMinute);
    };

    const beatName = (id: string, count = 16): string => {
        const text = ctx.beat(id);
        return text === null ? t("time.beatGone") : t("time.quoted", {text: clip(text, count)});
    };
    const personName = (id: string): string => ctx.person(id) ?? t("time.personGone");
    const statement = (value: Statement): string => {
        switch (value.kind) {
            case "quote": return t("time.quoteOnly");
            case "birth": return t("time.birth", {name: personName(value.who)});
            case "age": return t("time.age", {name: personName(value.who), age: value.years.min === value.years.max ? t("time.years", {n: value.years.min}) : t("time.yearsRange", {from: value.years.min, to: value.years.max})});
            case "lasts": return t("time.lasts", {gap: gap(value.lasts)});
            case "after":
            case "before": {
                const beat = value.edge === "end" ? t("time.endOf", {beat: beatName(value.of)}) : beatName(value.of);
                if (value.gap === undefined) return t(`time.${value.kind}Any`, {beat});
                if (!("word" in value.gap) && value.gap.min === 0 && value.gap.max === 0) return t("time.together", {beat});
                return t(`time.${value.kind}`, {beat, gap: gap(value.gap)});
            }
            case "date": {
                const era = eras.find((item) => item.id === value.era);
                const own = era === undefined ? (value.era === undefined ? t("time.year", {year: value.year}) : t("time.eraYear", {era: value.era, year: value.year})) : t("time.eraYear", {era: era.name, year: value.year});
                const monthName = value.month === undefined ? null : (calendar.months.find((item) => item.id === value.month)?.name ?? value.month);
                const upToDay = monthName === null ? own : t("time.yearMonth", {year: own, month: value.day === undefined ? monthName : t("time.monthDay", {month: monthName, day: value.day})});
                const inDay = value.period !== undefined ? ((calendar.periods ?? []).find((item) => item.id === value.period)?.name ?? value.period) : value.hour === undefined ? null : `${String(value.hour)}:${two(value.minute ?? 0)}`;
                const text = inDay === null ? upToDay : t("time.withClock", {day: upToDay, clock: inDay});
                const about = value.approx === true ? t("time.about", {time: text}) : text;
                return value.uncertain === true ? t("time.uncertain", {time: about}) : about;
            }
        }
    };

    /** 算出来的一头：落在哪、与谁隔多久，或为什么说不出。 */
    /** `self` 是这一拍自己：成片只知道间隔的拍里，被别的拍参照的那一拍没有间隔可写。 */
    const bound = (value: TimelineBound | undefined, naming: Naming, self?: string): string => {
        if (value === undefined || value.state === "unconstrained") return t("time.bound.none");
        if (value.state === "conflict") return t("time.bound.conflict");
        const [lo, hi] = [value.lo ?? Number.NEGATIVE_INFINITY, value.hi ?? Number.POSITIVE_INFINITY];
        if (value.anchored) return range(lo, hi, naming);
        if (value.relativeTo === undefined) return t("time.bound.none");
        if (value.relativeTo === self) return t("time.bound.reference");
        if (lo === 0 && hi === 0) return t("time.together", {beat: beatName(value.relativeTo)});
        // 相对的范围可以是负的：在那一拍之前
        const earlier = hi <= 0;
        return t(earlier ? "time.bound.earlier" : "time.bound.later", {beat: beatName(value.relativeTo), gap: earlier ? duration(-hi, -lo) : duration(lo, hi)});
    };

    const age = (answer: AgeAnswer | {readonly kind: "ambiguous"}): string => {
        switch (answer.kind) {
            case "years": return answer.min === answer.max ? t("time.years", {n: answer.min}) : t("time.yearsRange", {from: answer.min, to: answer.max});
            case "atLeast": return t("time.yearsAtLeast", {n: answer.min});
            case "notBorn": return t("time.notBorn");
            case "conflict": return t("time.ageConflict");
            case "ambiguous": return t("time.ageAmbiguous");
            default: return t("time.ageUnknown");
        }
    };

    /** 一条说法为什么不成立，写给作者看。 */
    const invalid = (reason: string, value: Statement | undefined): string => {
        if (reason === "day-out-of-range" && value?.kind === "date" && value.month !== undefined) {
            const index = compiled.monthIndex(value.month);
            const era = value.era === undefined ? undefined : compiled.era(value.era);
            const absolute = era === undefined ? value.year : era.start + value.year - 1;
            if (index !== undefined) return t("time.invalid.dayInMonth", {month: month(index), days: compiled.monthDays(absolute)[index] ?? 0});
        }
        switch (reason) {
            case "era-missing": return t("time.invalid.era");
            case "month-missing": return t("time.invalid.month");
            case "period-missing": return t("time.invalid.period");
            case "word-missing": return t("time.invalid.word");
            case "birth-ambiguous": return t("time.invalid.birthAmbiguous");
            case "time-age-disagree": return t("time.invalid.ageDisagree");
            case "target-missing": return t("time.invalid.target");
            case "hour-out-of-range":
            case "minute-out-of-range": return t("time.invalid.clock");
            case "unit-too-fine": return t("time.invalid.unit");
            default: return t("time.invalid.other");
        }
    };
    /** 一项问题写成一句话。对不上差多久由调用方从行里算好给进来。 */
    const problem = (item: TimePendingItem, all: TimeProblems, extra: {readonly late?: string; readonly line?: string} = {}): string => {
        switch (item.kind) {
            case "time-conflict": return t("time.problem.conflict", {count: item.statements.filter((key) => all.statements[key] !== undefined).length});
            case "time-invalid": {
                const value = all.statements[item.statement]?.statement;
                return t("time.problem.invalid", {beat: beatName(item.change), statement: value === undefined ? "" : statement(value), reason: invalid(item.reason, value)});
            }
            case "time-placement-mismatch": return extra.late === undefined ? t("time.problem.order", {beat: beatName(item.change), partner: beatName(item.partner)}) : t("time.problem.orderBy", {beat: beatName(item.change), partner: beatName(item.partner), late: extra.late});
            case "fork-time-mismatch": return t(item.reason === "cut-after-back" ? "time.problem.forkLate" : item.reason === "word-missing" ? "time.problem.forkWord" : "time.problem.forkUndetermined", {line: extra.line ?? "", cut: beatName(item.change)});
        }
    };

    return {serialOf, year, month, yearMonth, date, day, dayOnly, dayNumber, clock, clockAt, range, gap, span, duration, beatName, personName, statement, bound, age, invalid, problem};
}
export type TimeText = ReturnType<typeof createTimeText>;
