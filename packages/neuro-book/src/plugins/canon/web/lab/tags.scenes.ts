import {defineSubjectFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type StatBar from "nbook/plugins/canon/web/components/tags/StatBar.vue";
import type Pips from "nbook/plugins/canon/web/components/tags/Pips.vue";

/** 一个字段的值项（同取值的值项）：`raw` 是原值，`display` 是显示的字。 */
const field = (path: string, label: string, raw: unknown, display: string, extra: Record<string, unknown> = {}) => ({path, entry: null, label, raw, display, ...extra});
const unknown = (path: string, label: string) => field(path, label, null, "", {unknown: true});

const mana = field("panel.魔力", "魔力", 3110, "3,110");
const manaMax = field("panel.魔力上限", "魔力上限", 12000, "12,000");
const bar = (values: Record<string, unknown>, attributes: Record<string, string> = {of: "panel.魔力", max: "panel.魔力上限"}, extra: Record<string, unknown> = {}) => ({attributes, values, description: "一条“魔力”进度条", display: "inline", state: "value", ...extra});

const turns = field("panel.回溯", "今天还能回溯", 1, "1");
const pips = (values: Record<string, unknown>, attributes: Record<string, string> = {of: "panel.回溯", count: "3"}, extra: Record<string, unknown> = {}) => ({attributes, values, description: "“今天还能回溯”一排 3 个圆点", display: "inline", state: "value", ...extra});

/** 主文字里插件标签的界面（docs/specs/canon/tags.md 输出 7）：宿主小块里挂的那一层，场景只看组件本身。 */
export const fixtures: LabFixture[] = [
    defineSubjectFixture<typeof StatBar>({
        component: "StatBar",
        scenes: [
            {id: "inline", label: "行内：当前值与上限", input: {props: bar({"panel.魔力": mana, "panel.魔力上限": manaMax}) as never}},
            {id: "block", label: "块级：两行，名字与数字在上、通栏的轨道在下", input: {props: bar({"panel.魔力": mana, "panel.魔力上限": manaMax}, undefined, {display: "block"}) as never}},
            {id: "pending", label: "值还没回来：同尺寸的骨架", input: {props: bar({}, undefined, {state: "pending"}) as never}},
            {id: "unknown", label: "当前值读不到：虚线轨道、数字写“—”", input: {props: bar({"panel.魔力": unknown("panel.魔力", "魔力"), "panel.魔力上限": manaMax}) as never}},
            {id: "over", label: "超过上限：画满，数字照实写", input: {props: bar({"panel.魔力": field("panel.魔力", "魔力", 15000, "15,000"), "panel.魔力上限": manaMax}) as never}},
            {id: "no-max", label: "没写上限：块级写“未设上限”", input: {props: bar({"panel.魔力": mana}, {of: "panel.魔力"}, {display: "block"}) as never}},
            {id: "text", label: "字段被改成了文字：退成文字", input: {props: bar({"panel.魔力": field("panel.魔力", "魔力", "封印中", "封印中"), "panel.魔力上限": manaMax}) as never}},
            {id: "block-english", label: "英文界面、很长的名字", input: {props: bar({"panel.mana": field("panel.mana", "Remaining mana for the transformation", 3110, "3,110")}, {of: "panel.mana"}, {display: "block"}) as never}},
        ],
        subject: () => import("nbook/plugins/canon/web/components/tags/StatBar.vue"),
    }),
    defineSubjectFixture<typeof Pips>({
        component: "Pips",
        scenes: [
            {id: "inline", label: "行内：亮一个、总数三个", input: {props: pips({"panel.回溯": turns}) as never}},
            {id: "block", label: "块级", input: {props: pips({"panel.回溯": turns}, undefined, {display: "block"}) as never}},
            {id: "folded", label: "行内超过五个：折成一个点加“亮/总”", input: {props: pips({"panel.回溯": field("panel.回溯", "今天还能回溯", 8, "8")}, {of: "panel.回溯", count: "12"}) as never}},
            {id: "pending", label: "值还没回来：同尺寸的骨架", input: {props: pips({}, undefined, {state: "pending"}) as never}},
            {id: "unknown", label: "读不到：虚线空圈", input: {props: pips({"panel.回溯": unknown("panel.回溯", "今天还能回溯")}) as never}},
            {id: "clamped", label: "越界：值是 5.7、总数 3，取整后限在 3", input: {props: pips({"panel.回溯": field("panel.回溯", "今天还能回溯", 5.7, "5.7")}) as never}},
            {id: "inline-english", label: "英文界面", input: {props: pips({"panel.turns": field("panel.turns", "Rewinds left today", 2, "2")}, {of: "panel.turns", count: "3"}) as never}},
        ],
        subject: () => import("nbook/plugins/canon/web/components/tags/Pips.vue"),
    }),
];
