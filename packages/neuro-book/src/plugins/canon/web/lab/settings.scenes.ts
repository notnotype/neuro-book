import type CalendarEditor from "nbook/plugins/canon/web/components/calendar/CalendarEditor.vue";
import type CalendarAlmanac from "nbook/plugins/canon/web/components/calendar/CalendarAlmanac.vue";
import type CalendarMonthSheet from "nbook/plugins/canon/web/components/calendar/CalendarMonthSheet.vue";
import type CalendarRules from "nbook/plugins/canon/web/components/calendar/CalendarRules.vue";
import type CalendarStarter from "nbook/plugins/canon/web/components/calendar/CalendarStarter.vue";
import type CalendarYearBar from "nbook/plugins/canon/web/components/calendar/CalendarYearBar.vue";
import type BookTimePage from "nbook/plugins/canon/web/components/settings/BookTimePage.vue";
import type StoryTimePage from "nbook/plugins/canon/web/components/settings/StoryTimePage.vue";
import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {SettingDefinition} from "nbook/shared/settings";

import {canonSettings} from "../../shared/settings";
import {TEMPLATE_CALENDARS} from "../calendar-templates";
import {canonCatalogs} from "../text";

const {calendar, dayOne, fuzzyWords} = canonSettings.settings;

/** 一年十个月的架空历法，第三年起是“靖安”。 */
const TEN_MONTHS = {
    version: 1, unit: "day", hoursPerDay: 24, minutesPerHour: 60,
    months: Array.from({length: 10}, (_, index) => ({id: `m${String(index + 1)}`, name: `${String(index + 1)}月`, days: 36})),
    eras: [{id: "jingan", name: "靖安", start: 300}],
};

/** 属性全由夹具给的零件。 */
type CalendarPartOf<C> = C extends abstract new (...args: never[]) => {$slots: infer S} ? abstract new () => {$props: Record<never, never>; $slots: S} : never;

const book = (values: Record<string, unknown>) => ({layer: "project" as const, project: {values}, projectTitle: "雾港"});

const OWN = {[calendar.key]: TEN_MONTHS, [dayOne.key]: {era: "jingan", year: 3, month: "m2", day: 1}, [fuzzyWords.key]: {words: {几天: {min: 2, max: 5, unit: "day"}, 半晌: {min: 0, max: 1, unit: "day"}}}};

/** 星历写了几章：第 1 天在金月，夜月闰年多一天。 */
const GUIDED = {[calendar.key]: TEMPLATE_CALENDARS.star, [dayOne.key]: {era: "e2", year: 21, month: "m7", day: 26}, [fuzzyWords.key]: {words: {半晌: {min: 1, max: 3, unit: "hour"}}}};

/** 设置窗口“作品”页里的“故事时间”（docs/specs/canon/time.md 输入表）。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<CalendarPartOf<typeof StoryTimePage>>({
        component: "StoryTimePage",
        noInput: "页面只收窗口的上下文与配置服务，值从配置里读，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "都没填"},
            {id: "own", label: "自定义历法、带纪年的故事起始日、改了两个时间词"},
            {id: "broken", label: "历法写得不对"},
            {id: "english", label: "英文界面"},
        ],
        load: async () => (await import("nbook/plugins/settings/web/lab/page-fixture")).createSettingsPageFixture((await import("nbook/plugins/canon/web/components/settings/StoryTimePage.vue")).default, {
            plugin: "nbook.canon",
            catalogs: canonCatalogs,
            settings: Object.values(canonSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>,
            layers: {
                default: book({}),
                english: book({}),
                own: book(OWN),
                broken: book({[calendar.key]: {...TEN_MONTHS, months: []}}),
            },
        }),
    }),
    defineLabFixture<CalendarPartOf<typeof BookTimePage>>({
        component: "BookTimePage",
        noInput: "窗口的宿主与配置服务由夹具给，值从配置里读",
        scenes: [
            {id: "default", label: "都没填"},
            {id: "own", label: "自定义历法、故事起始日与改过的时间词"},
            {id: "calendar", label: "选历法模板"},
            {id: "calendar-own", label: "选历法模板：现在用的是自定义的一份"},
            {id: "words", label: "时间词的跨度"},
            {id: "default-english", label: "英文界面"},
        ],
        load: async () => (await import("./book-time-fixture")).bookTimeFixture({own: OWN, "calendar-own": OWN}),
    }),
    defineLabFixture<CalendarPartOf<typeof CalendarEditor>>({
        component: "CalendarEditor",
        noInput: "配置服务与世界由夹具给，值从配置里读",
        scenes: [
            {id: "guided", label: "星历写了几章：两个纪年、闰年、故事起始日"},
            {id: "fresh", label: "刚建的作品：先挑一份历法"},
            {id: "out-of-range", label: "有一句写在月末之后"},
            {id: "default", label: "公历，写过两天"},
            {id: "own", label: "自定义历法，标着已有剧情"},
            {id: "broken", label: "存着的历法不像样：只有原始 JSON"},
            {id: "guided-english", label: "英文界面"},
            {id: "own-english", label: "英文界面，只记到日"},
        ],
        load: async () => (await import("./calendar-fixtures")).calendarEditorFixture({own: OWN, guided: GUIDED, "out-of-range": GUIDED, broken: {[calendar.key]: {months: "十二个"}}}),
    }),
    defineLabFixture<CalendarPartOf<typeof CalendarYearBar>>({
        component: "CalendarYearBar",
        noInput: "改的是夹具建好的那份草稿",
        scenes: [{id: "own", label: "十个月，有一个月装不下写着的日子"}, {id: "locked", label: "不能改"}],
        load: async () => (await import("./calendar-fixtures")).calendarPartFixture("year", OWN),
    }),
    defineLabFixture<CalendarPartOf<typeof CalendarMonthSheet>>({
        component: "CalendarMonthSheet",
        noInput: "改的是夹具建好的那份草稿",
        scenes: [{id: "own", label: "十个月，有一天掉出来了"}, {id: "locked", label: "不能改"}],
        load: async () => (await import("./calendar-fixtures")).calendarPartFixture("sheet", OWN),
    }),
    defineLabFixture<CalendarPartOf<typeof CalendarAlmanac>>({
        component: "CalendarAlmanac",
        noInput: "改的是夹具建好的那份草稿",
        scenes: [{id: "own", label: "十个月，有一个月装不下写着的日子"}, {id: "locked", label: "不能改"}],
        load: async () => (await import("./calendar-fixtures")).calendarPartFixture("almanac", OWN),
    }),
    defineLabFixture<CalendarPartOf<typeof CalendarStarter>>({
        component: "CalendarStarter",
        noInput: "改的是夹具建好的那份草稿",
        scenes: [{id: "own", label: "草稿正好是星历"}, {id: "locked", label: "不能改"}],
        load: async () => (await import("./calendar-fixtures")).calendarPartFixture("starter", GUIDED),
    }),
    defineLabFixture<CalendarPartOf<typeof CalendarRules>>({
        component: "CalendarRules",
        noInput: "改的是夹具建好的那份草稿",
        scenes: [{id: "own", label: "纪年、时段与改过的词"}, {id: "locked", label: "不能改"}],
        load: async () => (await import("./calendar-fixtures")).calendarPartFixture("rules", OWN),
    }),
];
