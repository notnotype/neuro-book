import type StoryTimePage from "nbook/plugins/canon/web/components/settings/StoryTimePage.vue";
import {defineLabFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type {SettingsPageSubject} from "nbook/plugins/settings/web/lab/page-fixture";
import type {SettingDefinition} from "nbook/shared/settings";

import {canonSettings} from "../../shared/settings";
import {canonCatalogs} from "../text";

const {calendar, dayOne, fuzzyWords} = canonSettings.settings;

/** 一年十个月的架空历法，第三年起是“靖安”。 */
const TEN_MONTHS = {
    version: 1, unit: "day", hoursPerDay: 24, minutesPerHour: 60,
    months: Array.from({length: 10}, (_, index) => ({id: `m${String(index + 1)}`, name: `${String(index + 1)}月`, days: 36})),
    eras: [{id: "jingan", name: "靖安", start: 300}],
};

const book = (values: Record<string, unknown>) => ({layer: "project" as const, project: {values}, projectTitle: "雾港"});

/** 设置窗口“作品”页里的“故事时间”（docs/specs/canon/time.md 输入表）。 */
export const fixtures: LabFixture[] = [
    defineLabFixture<SettingsPageSubject<typeof StoryTimePage>>({
        component: "StoryTimePage",
        noInput: "页面只收窗口的上下文与配置服务，值从配置里读，没有可登记的 JSON 输入",
        scenes: [
            {id: "default", label: "都没填"},
            {id: "own", label: "自己的历法、带纪年的第 1 天、改了两个词"},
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
                own: book({[calendar.key]: TEN_MONTHS, [dayOne.key]: {era: "jingan", year: 3, month: "m2", day: 1}, [fuzzyWords.key]: {words: {几天: {min: 2, max: 5, unit: "day"}, 半晌: {min: 0, max: 1, unit: "day"}}}}),
                broken: book({[calendar.key]: {...TEN_MONTHS, months: []}}),
            },
        }),
    }),
];
