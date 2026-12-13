/**
 * 设定工具的行的场景样例（`agent-cards.scenes.ts`、`CanonWriteLineFixture.vue` 共用）：每个场景 id 一份，含这个场景里的调用、窗口绑定的书的
 * 项目 id（`null` 是没绑书）与摆法（`row` 展开的行、`collapsed` 收起的行、`chain` 折叠的思维链）。场景的输入类型只能是组件自己的属性
 * （`call`），多出来的这些由夹具按场景 id 到这里取。窗口绑定的书写成 `book-a`；结果里的 `details.project` 与它相同才可点。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";

export interface Scenario {
    readonly calls: readonly ToolCallView[];
    readonly bound: string | null;
    readonly mode: "row" | "collapsed" | "chain";
}

const write = (status: ToolCallView["status"], args: unknown, details?: Record<string, unknown>, id = "w1"): ToolCallView => ({
    id, name: "write", toolId: "nbook.canon.write", status, args: args as never,
    ...(details === undefined ? {} : {result: {text: "已写入", truncated: false, details: details as never}}),
});
const read = (status: ToolCallView["status"], id = "r1"): ToolCallView => ({id, name: "read", toolId: "nbook.canon.read", status, args: {entry: "星瑕"}});
const scenario = (calls: ToolCallView[], bound: string | null = "book-a", mode: Scenario["mode"] = "row"): Scenario => ({calls, bound, mode});

const createArgs = {title: "建人物", project: "雾港", edits: [{op: "create", key: "xia", name: "星瑕", kind: "人物"}, {op: "create", name: "港务局", kind: "组织"}]};
const createDone = {revision: "r2", version: 2, ids: {"tmp:xia": "e1", "tmp:#2": "e2"}, project: "book-a"};
const fieldArgs = {title: "改性格", edits: [{op: "set", entry: "星瑕", field: "人物.性格", value: "沉稳"}]};
const fieldDone = {revision: "r3", version: 3, ids: {}, project: "book-a"};
const revertArgs = {title: "撤回", revert: {revision: "r2"}};
const longArgs = {title: "Add", project: "The Harbor of Unfinished Chapters", edits: [{op: "create", key: "k", name: "Old Chen the Lighthouse Keeper of the Northern Reef", kind: "Character"}]};
const englishArgs = {...createArgs, project: "Harbor", edits: [{op: "create", key: "xia", name: "Xia", kind: "Person"}]};

export const scenarios: Readonly<Record<string, Scenario>> = {
    "running": scenario([write("running", createArgs)]),
    "success-same-book": scenario([write("success", createArgs, createDone)]),
    "success-other-book": scenario([write("success", createArgs, createDone)], "book-b"),
    "success-unbound": scenario([write("success", createArgs, createDone)], null),
    "success-fields": scenario([write("success", fieldArgs, fieldDone)]),
    "denied": scenario([write("denied", createArgs)]),
    "error": scenario([{...write("error", createArgs), error: "世界版本已变，先重读"}]),
    "restore": scenario([write("success", revertArgs, {revision: "r4", version: 4, project: "book-a"})]),
    "read": scenario([read("success")]),
    "collapsed-titles": scenario([write("running", fieldArgs, undefined, "w1"), write("success", fieldArgs, fieldDone, "w2"), write("denied", fieldArgs, undefined, "w3"), {...write("error", fieldArgs, undefined, "w4"), error: "失败"}], "book-a", "collapsed"),
    "chain": scenario([read("success"), write("success", createArgs, createDone)], "book-a", "chain"),
    "chain-denied": scenario([write("denied", createArgs)], "book-a", "chain"),
    "success-same-book-english": scenario([write("success", englishArgs, {...createDone, ids: {"tmp:xia": "e1"}})]),
    "chain-english": scenario([read("success"), write("success", createArgs, createDone)], "book-a", "chain"),
    "narrow-english": scenario([write("success", longArgs, {revision: "r2", ids: {"tmp:k": "e1"}, project: "book-a"})]),
};
