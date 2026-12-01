/** w00039 t51 静态稿的样本：星瑕（人物）条目上已有人物、形象两个模块，数值去掉过；列表同 canon 的 Lab 场景。 */
import type {ChecklistItem, ChecklistPreset} from "nbook/plugins/canon/web/components/entry-page/component-checklist";

const PERSON = ["人物"];
const item = (value: string, label: string, iconClass: string, group: ChecklistItem["group"], extra: Partial<ChecklistItem> = {}): ChecklistItem => ({value, label, iconClass, group, kinds: [], present: false, restore: false, ...extra});

export const ITEMS: readonly ChecklistItem[] = [
    item("nbook.canon.person", "人物", "i-lucide-user-round", "canon", {kinds: PERSON, present: true}),
    item("nbook.canon.look", "形象", "i-lucide-shirt", "canon", {kinds: PERSON, present: true}),
    item("nbook.canon.skills", "技能", "i-lucide-sparkles", "canon", {kinds: PERSON}),
    item("nbook.canon.panel", "数值", "i-lucide-gauge", "canon", {restore: true}),
    item("nbook.canon.inventory", "物品栏", "i-lucide-backpack", "canon", {kinds: PERSON}),
    item("nbook.canon.org", "组织", "i-lucide-landmark", "canon", {kinds: ["组织"]}),
    item("nbook.canon.place", "地点", "i-lucide-map-pin", "canon", {kinds: ["地点"]}),
    item("nbook.plot.knowing", "知道什么", "i-lucide-key-round", "plot", {kinds: PERSON}),
    item("nbook.plot.attitude", "目标与态度", "i-lucide-target", "plot", {kinds: PERSON}),
    item("a.test.badge", "徽章", "i-lucide-award", "other"),
];

export const KIND_PRESETS: Readonly<Record<string, readonly ChecklistPreset[]>> = {
    人物: [
        {id: "basic", label: "基本", components: ["nbook.canon.person", "nbook.canon.look"]},
        {id: "main", label: "主要角色", components: ["nbook.canon.person", "nbook.canon.look", "nbook.canon.panel", "nbook.plot.knowing", "nbook.plot.attitude"]},
    ],
    组织: [{id: "basic", label: "基本", components: ["nbook.canon.org"]}],
};

export const KINDS = ["人物", "组织", "地点", "物品", "物种"];
export const CHAPTERS = [{id: "1", index: 1}, {id: "2", index: 2}, {id: "3", index: 3}];
