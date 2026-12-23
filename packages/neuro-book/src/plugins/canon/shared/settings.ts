/**
 * 世界引擎的作品设置（docs/specs/canon/time.md 输入表的“历法”“模糊词表”“第 1 天”）：只允许项目层（历法是一部作品的）。schema 放宽为对象，
 * 合法性由 nb-time 按输出 13 查：这样不合法时才能沿用最近一次合法的历法，而不是在设置这一层就被拒掉。
 */

import {Type} from "typebox";

import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {defineSettings} from "nbook/shared/settings";

/** 设置窗口“作品”页里的“故事时间”：只能给单本书设，看着所有作品时不列。界面在 `web/components/settings/StoryTimePage.vue`。 */
export const STORY_TIME_SECTION = "nbook.canon.time";
export const STORY_TIME_SECTION_DECLARATION: WrittenSettingsPageDeclaration = {
    title: {"zh-CN": "故事时间", "en-US": "Story time"},
    icon: "i-lucide-calendar-days",
    category: "app",
    place: "works",
    order: 40,
    layout: "column",
    layers: ["project"],
    settingRows: true,
    // 画面上的名字换过一轮，照旧名字也找得到。
    keywords: [{"zh-CN": "第 1 天", "en-US": "Day one"}, {"zh-CN": "模糊时间词", "en-US": "Fuzzy time words"}, {"zh-CN": "纪年", "en-US": "Eras"}],
};

const Loose = Type.Union([Type.Null(), Type.Record(Type.String(), Type.Unknown())]);

export const canonSettings = defineSettings("nbook.canon", {
    calendar: {
        schema: Loose,
        default: null,
        title: {"zh-CN": "历法", "en-US": "Calendar"},
        layers: ["project"],
        section: STORY_TIME_SECTION,
    },
    dayOne: {
        schema: Loose,
        default: null,
        title: {"zh-CN": "故事的第 1 天", "en-US": "Day one of the story"},
        description: {"zh-CN": "填了以后，“第 12 天”这样的说法才认得出", "en-US": "Once set, phrases like “day 12” are understood"},
        layers: ["project"],
        section: STORY_TIME_SECTION,
    },
    fuzzyWords: {
        schema: Loose,
        default: null,
        title: {"zh-CN": "“几天”“多年”各算多久", "en-US": "How long “a few days” or “years” is"},
        layers: ["project"],
        section: STORY_TIME_SECTION,
    },
});
