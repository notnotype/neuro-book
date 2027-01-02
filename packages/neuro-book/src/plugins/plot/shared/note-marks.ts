/** 剧情的两类正文标记（docs/specs/plot/author-ui.md 的“正文里的提醒”）：在场的人不知道、信错的事，与伏笔。都写在行下。 */

import {defineAnnotationKind} from "nbook/plugins/markdown/shared/contracts";

import {PLOT_PLUGIN_ID} from "./declarations";
import {plotText} from "./text";

export const knowingMarks = defineAnnotationKind({
    plugin: PLOT_PLUGIN_ID,
    name: "knowing",
    channel: "note",
    level: "warning",
    order: 300,
    sample: {text: plotText("annotations.knowing.sample"), tone: "caution"},
    toggle: {name: "notes.knowing", default: true},
});

export const foreshadowMarks = defineAnnotationKind({
    plugin: PLOT_PLUGIN_ID,
    name: "foreshadow",
    channel: "note",
    order: 310,
    sample: {text: plotText("annotations.foreshadow.sample"), tone: "quiet"},
    toggle: {name: "notes.foreshadow", default: true},
});

/** 谁对哪件事：名字小卡片的提醒与行下的小字用同一个名字，说的是同一件事时卡片不再写。 */
export const knowingTopic = (person: string, point: string): string => `${PLOT_PLUGIN_ID}/knowing:${person}:${point}`;
