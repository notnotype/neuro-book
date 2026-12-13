/**
 * 对话里写设定调用展开后的内容（docs/specs/agent/contributions.md 输出 28）的 Lab 场景：同一句话也是审批卡上的那句。场景 id 以 `english` 结尾的用英文界面；
 * 带 `narrow` 的看 390 宽：场景定不了画布尺寸，在工具栏把视口选成 phone（390 × 844）再看。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";

import {defineSubjectFixture, type LabFixture} from "nbook/plugins/lab/web/scene-kit";
import type CanonWriteLine from "nbook/plugins/canon/web/components/CanonWriteLine.vue";

const call = (args: unknown): ToolCallView => ({id: "c1", name: "write", toolId: "nbook.canon.write", status: "success", args: args as never});
const line = (args: unknown) => ({props: {call: call(args), sessionId: null}});

export const fixtures: LabFixture[] = [
    defineSubjectFixture<typeof CanonWriteLine>({
        component: "CanonWriteLine",
        scenes: [
            {id: "create-one", label: "新建一个条目：种类与名字，写了书名", input: line({title: "建老陈", project: "雾港", edits: [{op: "create", name: "老陈", kind: "人物"}]})},
            {id: "counts", label: "几处改动按动作计数", input: line({title: "整理", edits: [{op: "create", name: "甲", kind: "人物"}, {op: "create", name: "乙", kind: "人物"}, {op: "set", entry: "甲", field: "人物.性格", value: "沉稳"}]})},
            {id: "many", label: "新建、修改、删除都有：只数总数", input: line({title: "大整理", edits: [{op: "create", name: "甲", kind: "人物"}, {op: "set"}, {op: "delete", entry: "乙"}]})},
            {id: "revert", label: "还原一次修订", input: line({title: "还原", revert: {revision: "r1"}})},
            {id: "create-one-english", label: "英文界面：新建一个条目", input: line({title: "Add Chen", project: "Harbor", edits: [{op: "create", name: "Chen", kind: "Person"}]})},
            {id: "narrow-english", label: "390 宽（视口选 phone）、英文界面：长书名与长名字折行", input: line({title: "Add", project: "The Harbor of Unfinished Chapters", edits: [{op: "create", name: "Old Chen the Lighthouse Keeper", kind: "Character"}]})},
        ],
        subject: () => import("nbook/plugins/canon/web/components/CanonWriteLine.vue"),
    }),
];
