/** 历法编辑与它几个零件的夹具：配置服务是产品里那一份，各层在内存里；世界给写着的几个日子，会弄坏哪几句按草稿现算。 */
import type {PreviewTime} from "@notnotype/nb-canon/schema";
import {dateRange} from "@notnotype/nb-time";
import {defineComponent, h, onBeforeUnmount, ref} from "vue";
import type {Component} from "vue";

import CalendarEditor from "nbook/plugins/canon/web/components/calendar/CalendarEditor.vue";
import CalendarAlmanac from "nbook/plugins/canon/web/components/calendar/CalendarAlmanac.vue";
import CalendarMonthSheet from "nbook/plugins/canon/web/components/calendar/CalendarMonthSheet.vue";
import CalendarRules from "nbook/plugins/canon/web/components/calendar/CalendarRules.vue";
import CalendarStarter from "nbook/plugins/canon/web/components/calendar/CalendarStarter.vue";
import CalendarYearBar from "nbook/plugins/canon/web/components/calendar/CalendarYearBar.vue";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingDefinition} from "nbook/shared/settings";

import {canonSettings} from "../../shared/settings";
import {checkDraft, checkStored, draftOf, marksOf, shapeOf, usesOf} from "../calendar-draft";
import type {CalendarDraft, StoredTime, UsedDate} from "../calendar-draft";
import {homeOf, viewOf, yearText} from "../calendar-view";
import type {CalendarView} from "../calendar-view";
import type {CalendarWorld} from "../calendar-world";
import {provideCanonText} from "./canon-text";

const {calendar, dayOne, fuzzyWords} = canonSettings.settings;
const basis = {kind: "author"} as const;
const at = (change: string, text: string, date: Omit<UsedDate["statement"], "kind" | "basis">): UsedDate => ({change, text, statement: {kind: "date", basis, ...date}});
/** 靖安历：第 300 年起是靖安元年。 */
const JINGAN: readonly UsedDate[] = [
    at("c1", "两个孩子在堤上埋下一只铁盒", {era: "jingan", year: 1, month: "m3", day: 12}),
    at("c2", "老周认出箱上的火漆", {era: "jingan", year: 3, month: "m2", day: 4, quote: "二月初四"}),
    at("c3", "档案馆深夜起火", {era: "jingan", year: 3, month: "m2", day: 36, quote: "二月的最后一天"}),
];
/** 星历：十个月各 36 天，每四年夜月多一天。 */
const STAR: readonly UsedDate[] = [
    at("s1", "星瑕出生", {era: "e2", year: 1, month: "m4", day: 12}),
    at("s2", "冬至夜，南城半城塌陷", {era: "e2", year: 18, month: "m10", day: 18, quote: "三年前冬至夜"}),
    at("s3", "林鸢在旧货摊上买下怀表", {era: "e2", year: 21, month: "m7", day: 26}),
    at("s4", "怀表第一次倒着走", {era: "e2", year: 21, month: "m7", day: 28, quote: "第三天夜里"}),
    at("s5", "星瑾寄来最后一封信", {era: "e2", year: 21, month: "m7", day: 28}),
    at("s6", "两人在灯塔碰面", {era: "e2", year: 21, month: "m8", day: 5}),
    at("s7", "彗录下证词", {era: "e2", year: 21, month: "m10", day: 36, quote: "旧历书上的最后一天"}),
];
const USED: Readonly<Record<string, readonly UsedDate[]>> = {
    default: [at("g1", "搬进槐安路 17 号", {era: "ad", year: 2024, month: "m3", day: 9}), at("g2", "楼上的脚步声停了", {era: "ad", year: 2024, month: "m3", day: 21, quote: "春分第二天"})],
    fresh: [],
    guided: STAR,
    "out-of-range": [...STAR, at("s8", "灯塔熄灭", {era: "e2", year: 21, month: "m7", day: 38, quote: "金月三十八"})],
    broken: [],
};
const USED_OVERFLOW: readonly UsedDate[] = [...JINGAN.slice(0, 2), at("c3", "档案馆深夜起火", {era: "jingan", year: 3, month: "m2", day: 37, quote: "二月的最后一天"})];

/** 哪几句在这份历法里读不成，形状照世界服务的 `previewTime`。 */
const invalidIn = (stored: StoredTime, used: readonly UsedDate[]) => {
    const shape = shapeOf(checkStored(stored));
    return new Map(used.flatMap((item) => {
        const range = shape === null ? null : dateRange(shape.compiled, item.statement);
        return range !== null && "invalid" in range ? [[item.change, range.invalid] as const] : [];
    }));
};
function worldOf(used: readonly UsedDate[], saved: () => StoredTime): CalendarWorld {
    const part = (now: ReadonlyMap<string, string>, other: ReadonlyMap<string, string>) => {
        const picked = used.filter((item) => now.has(item.change) && !other.has(item.change));
        return {items: picked.map((item) => ({kind: "time-invalid", change: item.change, statement: item.change, reason: now.get(item.change)})), statements: Object.fromEntries(picked.map((item) => [item.change, {change: item.change, title: item.text, statement: item.statement}]))};
    };
    return {
        dates: async () => used,
        preview: async (next) => {
            const [before, after] = [invalidIn(saved(), used), invalidIn(next, used)];
            return {ok: true, value: {ok: true, lines: [{line: "main", added: part(after, before), removed: part(before, after)}]} as unknown as PreviewTime};
        },
    };
}

const fixtureProps = {scene: {type: String, required: true}} as const;
type Values = Readonly<Record<string, unknown>>;

export function calendarEditorFixture(values: Readonly<Record<string, Values>>): Component {
    return defineComponent({
        name: "CalendarEditorFixture",
        props: fixtureProps,
        setup(props) {
            provideCanonText(props.scene);
            const scenario = props.scene.replace(/-english$/u, "");
            const scene = createSettingsPageScene({plugin: "nbook.canon", settings: [calendar, dayOne, fuzzyWords] as unknown as ReadonlyArray<SettingDefinition<unknown>>, layer: "project", project: {values: {...values[scenario]}}, projectTitle: "雾港"});
            const saved = (): StoredTime => ({calendar: scene.settings.get(calendar) ?? null, dayOne: scene.settings.get(dayOne) ?? null, fuzzy: scene.settings.get(fuzzyWords) ?? null});
            const world = worldOf(USED[scenario] ?? JINGAN, saved);
            onBeforeUnmount(() => scene.host.dispose());
            return () => h(CalendarEditor, {"data-lab-subject": "", settings: scene.settings, world, back: "时间轴", style: {height: "100%"}});
        },
    });
}

export type CalendarPart = "sheet" | "year" | "almanac" | "rules" | "starter";

export function calendarPartFixture(part: CalendarPart, values: Values): Component {
    return defineComponent({
        name: "CalendarPartFixture",
        props: fixtureProps,
        setup(props) {
            provideCanonText(props.scene);
            const draft = ref<CalendarDraft>(draftOf({calendar: values[calendar.key] ?? null, dayOne: values[dayOne.key] ?? null, fuzzy: values[fuzzyWords.key] ?? null})!);
            const looking = ref<CalendarView | null>(null);
            // 天数清空、填 0 的时候历法读不成：和编辑器里一样接着用上一份读得成的
            let lastGood = shapeOf(checkDraft(draft.value))!;
            return () => {
                const checked = checkDraft(draft.value);
                const shape = shapeOf(checked);
                // 场景里只指出错在哪，不走编辑器那套说法
                const why = (prefix: string): string | null => (checked.ok ? null : (checked.problems.find(({path}) => path === prefix || path.startsWith(`${prefix}/`))?.message ?? null));
                lastGood = shape ?? lastGood;
                const {compiled, calendar: now} = lastGood;
                const day = draft.value.dayOne;
                const eraGone = day !== null && day.era !== "" && compiled.era(day.era) === undefined;
                const origin = day === null || eraGone ? null : viewOf(compiled, {...(day.era === "" ? {} : {era: day.era}), year: Number(day.year), month: day.month, day: Number(day.day)});
                const view = looking.value ?? homeOf(draft.value, compiled, origin, USED_OVERFLOW, 2026);
                const look = (value: CalendarView): void => {
                    looking.value = value;
                };
                const disabled = props.scene === "locked";
                const shared = {"data-lab-subject": "", draft: draft.value, compiled, live: shape !== null, view, origin, marks: marksOf(now, compiled, USED_OVERFLOW), why, uses: (list: "month" | "era" | "period", id: string) => usesOf(USED_OVERFLOW, list, id), disabled, "onUpdate:view": look};
                const {live: _live, origin: _origin, marks: _marks, ...plain} = shared;
                const shown = {
                    sheet: () => h(CalendarMonthSheet, shared),
                    year: () => h(CalendarYearBar, {...(({live: _gone, uses: _uses, ...rest}) => rest)(shared), tiles: true}),
                    almanac: () => h(CalendarAlmanac, {...(({uses: _uses, "onUpdate:view": _look, ...rest}) => rest)(shared), onOpen: look}),
                    rules: () => h(CalendarRules, {...plain, goneEra: eraGone ? "" : null, leapYears: [{year: 304, text: yearText(compiled, 304)}]}),
                    starter: () => h(CalendarStarter, {"data-lab-subject": "", draft: draft.value, disabled}),
                }[part];
                return h("div", {style: {width: "100%", containerType: "inline-size", containerName: "calendar"}}, [shown()]);
            };
        },
    });
}
