/** 历法编辑与它两个零件的夹具：配置服务是产品里那一份，各层在内存里；世界只给写着的几个日子，会弄坏什么答“没有”。 */
import {defineComponent, h, onBeforeUnmount, ref} from "vue";
import type {Component} from "vue";

import CalendarEditor from "nbook/plugins/canon/web/components/calendar/CalendarEditor.vue";
import CalendarMonths from "nbook/plugins/canon/web/components/calendar/CalendarMonths.vue";
import CalendarRules from "nbook/plugins/canon/web/components/calendar/CalendarRules.vue";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import type {SettingDefinition} from "nbook/shared/settings";

import {canonSettings} from "../../shared/settings";
import {checkDraft, draftOf, marksOf, usesOf} from "../calendar-draft";
import type {CalendarDraft, UsedDate} from "../calendar-draft";
import type {CalendarWorld} from "../calendar-world";
import {provideCanonText} from "./canon-text";

const {calendar, dayOne, fuzzyWords} = canonSettings.settings;
const basis = {kind: "author"} as const;
const USED_VALID: readonly UsedDate[] = [
    {change: "c1", text: "两个孩子在堤上埋下一只铁盒", statement: {kind: "date", era: "jingan", year: 1, month: "m3", day: 12, basis}},
    {change: "c2", text: "老周认出箱上的火漆", statement: {kind: "date", era: "jingan", year: 3, month: "m2", day: 4, quote: "二月初四", basis}},
    {change: "c3", text: "档案馆深夜起火", statement: {kind: "date", era: "jingan", year: 3, month: "m2", day: 36, quote: "二月的最后一天", basis}},
];
const USED_OVERFLOW: readonly UsedDate[] = [
    ...USED_VALID.slice(0, 2),
    {change: "c3", text: "档案馆深夜起火", statement: {kind: "date", era: "jingan", year: 3, month: "m2", day: 37, quote: "二月的最后一天", basis}},
];
const world: CalendarWorld = {preview: async () => ({ok: true, value: {ok: true, lines: []}}), dates: async () => USED_VALID};

const fixtureProps = {scene: {type: String, required: true}} as const;
type Values = Readonly<Record<string, unknown>>;

export function calendarEditorFixture(values: Readonly<Record<string, Values>>): Component {
    return defineComponent({
        name: "CalendarEditorFixture",
        props: fixtureProps,
        setup(props) {
            provideCanonText(props.scene);
            const scene = createSettingsPageScene({plugin: "nbook.canon", settings: [calendar, dayOne, fuzzyWords] as unknown as ReadonlyArray<SettingDefinition<unknown>>, layer: "project", project: {values: {...values[props.scene.replace(/-english$/u, "")]}}, projectTitle: "雾港"});
            onBeforeUnmount(() => scene.host.dispose());
            return () => h(CalendarEditor, {"data-lab-subject": "", settings: scene.settings, world, back: "时间轴", style: {height: "100%"}});
        },
    });
}

export function calendarPartFixture(part: "months" | "rules", values: Values): Component {
    return defineComponent({
        name: "CalendarPartFixture",
        props: fixtureProps,
        setup(props) {
            provideCanonText(props.scene);
            const draft = ref<CalendarDraft>(draftOf({calendar: values[calendar.key], dayOne: values[dayOne.key], fuzzy: values[fuzzyWords.key]})!);
            return () => {
                const checked = checkDraft(draft.value);
                const shared = {"data-lab-subject": "", draft: draft.value, why: () => null, uses: (list: "month" | "era" | "period", id: string) => usesOf(USED_OVERFLOW, list, id), disabled: props.scene === "locked"};
                return h("div", {style: {width: "100%", containerType: "inline-size", containerName: "calendar"}}, [part === "months" ? h(CalendarMonths, {...shared, marks: checked.ok ? marksOf(checked.calendar, checked.compiled, USED_OVERFLOW) : []}) : h(CalendarRules, shared)]);
            };
        },
    });
}
