/** w00055 t08（模块分页改成作者能改的版式）的静态稿；评审板在那个 Task 的 artifacts/review。 */
import {defineLabFixture} from "../../fixtures/define";
import type ModuleLayoutDraft from "./ModuleLayoutDraft.vue";

export const fixtures = [
    defineLabFixture<typeof ModuleLayoutDraft>({
        component: "ModuleLayoutDraft",
        scenes: [
            {id: "r1-whole", label: "甲：整页一个 <PersonCard />", input: {props: {variant: "whole"}}},
            {id: "r1-split", label: "乙：<PersonFacts /> 加三段小标题与值", input: {props: {variant: "split"}}},
        ],
        load: async () => (await import("./ModuleLayoutDraftFixture.vue")).default as never,
    }),
];
