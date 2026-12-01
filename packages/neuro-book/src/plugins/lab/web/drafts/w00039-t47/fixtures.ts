/** w00039 t47（其余设定组：第二期）的静态稿；评审板在那个 Task 的 artifacts/review。 */
import {defineLabFixture} from "../../fixtures/define";
import type ModuleTabsDraft from "./ModuleTabsDraft.vue";

export const fixtures = [
    defineLabFixture<typeof ModuleTabsDraft>({
        component: "ModuleTabsDraft",
        scenes: [
            {id: "r1-skill-rows", label: "技能：一行一项", input: {props: {tab: "skill", listLook: "rows"}}},
            {id: "r1-skill-cards", label: "技能：卡片网格（同衣柜）", input: {props: {tab: "skill", listLook: "cards"}}},
            {id: "r1-skill-empty", label: "技能：还空着", input: {props: {tab: "skill", empty: true}}},
            {id: "r1-bag", label: "物品栏", input: {props: {tab: "bag"}}},
            {id: "r1-rel", label: "关系", input: {props: {tab: "rel"}}},
            {id: "r1-panel-merged", label: "数值：成对的合成一张卡", input: {props: {tab: "panel", pair: "merged"}}},
            {id: "r1-panel-separate", label: "数值：成对的各一张卡", input: {props: {tab: "panel", pair: "separate"}}},
            {id: "r1-panel-menu", label: "数值：添加数值的菜单", input: {props: {tab: "panel", add: "menu"}}},
            {id: "r1-panel-form", label: "数值：加的时候填单位与上限", input: {props: {tab: "panel", add: "form"}}},
            {id: "r1-panel-later", label: "数值：先只写名字，加好以后设单位与上限", input: {props: {tab: "panel", add: "later"}}},
        ],
        load: async () => (await import("./ModuleTabsDraftFixture.vue")).default as never,
    }),
];
