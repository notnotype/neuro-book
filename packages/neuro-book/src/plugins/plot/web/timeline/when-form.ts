/**
 * 结构化地写一条时间说法（docs/specs/plot/timeline-worldlines-ui.md 输出 13）：表单里的每一格都是文字，这里换成说法，再换回来。
 * 打字读出来的内容切到表单时照样带过去，原话与依据不丢。
 */

import type {CompiledCalendar, GapSpec, GapUnit, Statement} from "@notnotype/nb-time";

export const WHEN_KINDS = ["date", "after", "before", "same", "lasts", "age", "birth", "quote"] as const;
export type WhenKind = (typeof WHEN_KINDS)[number];

export interface WhenForm {
    kind: WhenKind;
    era: string;
    year: string;
    month: string;
    day: string;
    period: string;
    hour: string;
    minute: string;
    approx: boolean;
    uncertain: boolean;
    of: string;
    edge: "start" | "end";
    /** 空串是写数；否则是词表里的一个词。 */
    word: string;
    min: string;
    max: string;
    unit: GapUnit;
    who: string;
    ageMin: string;
    ageMax: string;
    quote: string;
}

export const emptyForm = (kind: WhenKind = "date"): WhenForm => ({kind, era: "", year: "", month: "", day: "", period: "", hour: "", minute: "", approx: false, uncertain: false, of: "", edge: "start", word: "", min: "", max: "", unit: "day", who: "", ageMin: "", ageMax: "", quote: ""});

const written = (value: number | undefined): string => (value === undefined ? "" : String(value));

export function toForm(statement: Statement | null, compiled: CompiledCalendar, defaults: Partial<WhenForm> = {}): WhenForm {
    const eras = compiled.calendar.eras ?? [];
    const form = {...emptyForm(), era: eras.at(-1)?.id ?? "", ...defaults};
    if (statement === null) return form;
    const base: WhenForm = {...form, quote: statement.quote ?? ""};
    const gapOf = (gap: GapSpec | undefined): Partial<WhenForm> => (gap === undefined ? {} : "word" in gap ? {word: gap.word} : {min: written(gap.min), max: written(gap.max), unit: gap.unit});
    switch (statement.kind) {
        case "date": return {...base, kind: "date", era: statement.era ?? "", year: written(statement.year), month: statement.month ?? "", day: written(statement.day), period: statement.period ?? "", hour: written(statement.hour), minute: written(statement.minute), approx: statement.approx === true, uncertain: statement.uncertain === true};
        case "after":
        case "before": {
            const same = statement.kind === "after" && (statement.edge ?? "start") === "start" && statement.gap !== undefined && !("word" in statement.gap) && statement.gap.min === 0 && statement.gap.max === 0;
            return {...base, kind: same ? "same" : statement.kind, of: statement.of, edge: statement.edge ?? "start", ...(same ? {} : gapOf(statement.gap))};
        }
        case "lasts": return {...base, kind: "lasts", ...gapOf(statement.lasts)};
        case "age": return {...base, kind: "age", who: statement.who, ageMin: String(statement.years.min), ageMax: String(statement.years.max)};
        case "birth": return {...base, kind: "birth", who: statement.who};
        case "quote": return {...base, kind: "quote"};
    }
}

/** 哪一格没写好。 */
export type WhenFormGap = "year" | "month" | "day" | "of" | "gap" | "who" | "age" | "quote" | "clock";

const integer = (value: string): number | null | undefined => (value.trim() === "" ? undefined : /^-?\d+$/u.test(value.trim()) ? Number(value.trim()) : null);

export function fromForm(form: WhenForm, compiled: CompiledCalendar, basis: Statement["basis"] = {kind: "author"}): {readonly ok: true; readonly statement: Statement} | {readonly ok: false; readonly field: WhenFormGap} {
    const quote = form.quote.trim() === "" ? {} : {quote: form.quote.trim()};
    const fail = (field: WhenFormGap) => ({ok: false as const, field});
    const done = (statement: Statement) => ({ok: true as const, statement});
    const gap = (): GapSpec | null | undefined => {
        if (form.word !== "") return {word: form.word};
        const [min, max] = [integer(form.min), integer(form.max)];
        if (min === null || max === null || (min ?? 0) < 0 || (max ?? 0) < 0) return null;
        if (min === undefined && max === undefined) return undefined;
        // 后一格空着是“这么多以上”，前一格空着是“至多这么多”
        if (max !== undefined && max < (min ?? 0)) return null;
        return {...(min === undefined ? {} : {min}), ...(max === undefined ? {} : {max}), unit: form.unit};
    };
    switch (form.kind) {
        case "date": {
            const [year, day, hour, minute] = [integer(form.year), integer(form.day), integer(form.hour), integer(form.minute)];
            if (year === undefined || year === null) return fail("year");
            const month = form.month === "" ? undefined : compiled.monthIndex(form.month);
            if (form.month !== "" && month === undefined) return fail("month");
            if (day === null || (day !== undefined && (form.month === "" || day < 1))) return fail("day");
            if (hour === null || minute === null || (minute !== undefined && hour === undefined)) return fail("clock");
            const inDay = day === undefined ? {} : form.period !== "" ? {period: form.period} : hour === undefined ? {} : {hour, ...(minute === undefined ? {} : {minute})};
            return done({kind: "date", ...(form.era === "" ? {} : {era: form.era}), year, ...(form.month === "" ? {} : {month: form.month}), ...(day === undefined ? {} : {day}), ...inDay, ...(form.approx ? {approx: true} : {}), ...(form.uncertain ? {uncertain: true} : {}), ...quote, basis});
        }
        case "after":
        case "before":
        case "same": {
            if (form.of === "") return fail("of");
            if (form.kind === "same") return done({kind: "after", of: form.of, gap: {min: 0, max: 0, unit: "day"}, ...quote, basis});
            const between = gap();
            if (between === null) return fail("gap");
            return done({kind: form.kind, of: form.of, ...(form.edge === "end" ? {edge: "end" as const} : {}), ...(between === undefined ? {} : {gap: between}), ...quote, basis});
        }
        case "lasts": {
            const lasts = gap();
            return lasts === null || lasts === undefined ? fail("gap") : done({kind: "lasts", lasts, ...quote, basis});
        }
        case "age": {
            const [min, max] = [integer(form.ageMin), integer(form.ageMax)];
            if (form.who === "") return fail("who");
            if (min === undefined || min === null || max === null || min < 0 || (max ?? min) < min) return fail("age");
            return done({kind: "age", who: form.who, years: {min, max: max ?? min}, ...quote, basis});
        }
        case "birth": return form.who === "" ? fail("who") : done({kind: "birth", who: form.who, ...quote, basis});
        case "quote": return form.quote.trim() === "" ? fail("quote") : done({kind: "quote", quote: form.quote.trim(), basis});
    }
}
