/**
 * 派出去的活（AgentWorkTray.md）与“会话”视图的分组（AgentWorkGroups.md）。字都是宿主写好的样子：经过用人话，工具名已转写
 * （docs/specs/agent/conversation.md 输出 83、84）。真实宿主怎样从会话树写出这些在 agent 插件的 work-tray.ts。
 */

import type {AgentWorkGroups, AgentWorkTray} from "@notnotype/nb-agent-ui/vue";
import type {AgentWorkDetailView, AgentWorkGroup, AgentWorkView} from "@notnotype/nb-agent-ui";

import type {LabFixtureDefinition} from "../define";

const TITLES = [
    "查霜降的旧俗", "对一遍第五章的时间线", "找三本写节气的散文", "核对“白露”出现的章节", "整理星璃的口头禅", "列出第二卷的伏笔",
    "查古代驿站的距离", "比较两版开头", "找“慢热日常”的榜单", "核对人名用字", "查宋代的计时", "整理读者评论", "找配图的参考", "把大纲转成表格",
];
const STATES: AgentWorkView["state"][] = ["wait", "wait", "run", "run", "run", "fail", "stop", "done", "done", "done", "done", "done", "done", "done"];
const LINES: Readonly<Record<AgentWorkView["state"], string>> = {
    wait: "等你点头：上网搜“霜降 旧俗”",
    run: "在读《第五章》",
    fail: "没成：模型不可用（429）",
    stop: "你停掉了",
    done: "",
};
const TIMES: Readonly<Record<AgentWorkView["state"], string>> = {wait: "1 分钟前", run: "2:14", fail: "8 分钟前", stop: "12 分钟前", done: "20 分钟前"};
const work = (index: number, state = STATES[index]!): AgentWorkView => ({id: `w${index}`, title: TITLES[index]!, state, line: LINES[state], time: TIMES[state]});
/** 一场聊天派出去的 14 件活。 */
const FOURTEEN: AgentWorkView[] = TITLES.map((_, index) => work(index));
const THREE: AgentWorkView[] = [work(0), work(2), work(7)];
const SETTLED: AgentWorkView[] = [work(5), work(7), work(8)];

const running: AgentWorkDetailView = {
    id: "w2",
    steps: [
        {id: "s1", kind: "tool", text: "读了《第一章》等 3 篇", now: false, failed: false},
        {id: "s2", kind: "you", text: "你说：只看第二卷", now: false, failed: false},
        {id: "s3", kind: "reply", text: "好的，改看第二卷。", now: false, failed: false},
        {id: "s4", kind: "tool", text: "在读《第五章》", now: true, failed: false},
    ],
    result: null,
    actions: {stop: true, again: null, viewInSessions: true, openSession: true},
    busy: false,
    problem: null,
};
const failed: AgentWorkDetailView = {
    id: "w5",
    steps: [{id: "s1", kind: "tool", text: "在上网搜“第二卷 伏笔”", now: false, failed: true}],
    result: "模型不可用（429）：请求太频繁",
    actions: {stop: false, again: "retry", viewInSessions: true, openSession: true},
    busy: false,
    problem: null,
};

type TrayScene = LabFixtureDefinition<typeof AgentWorkTray>["scenes"][number];
const tray = {works: FOURTEEN, dismissed: false, open: false, detail: null};
export const agentWorkTrayScenes: TrayScene[] = [
    {id: "summary", label: "汇总：2 件等你、3 件在做、1 件没成", input: {props: {tray, locale: "zh-CN"}}},
    {id: "summary-dock", label: "汇总下面是停靠区（等你点头的当场答）", input: {props: {tray, locale: "zh-CN"}, slots: {dock: true}}},
    {id: "list-fourteen", label: "一场聊天派了 14 件：没完的在前，做完的 7 件收成一行", input: {props: {tray: {...tray, open: true}, locale: "zh-CN"}}},
    {id: "list-three", label: "三件：等你、在做、做完", input: {props: {tray: {...tray, works: THREE, open: true}, locale: "zh-CN"}}},
    {id: "item-running", label: "看一件在做的：经过里有你插的话，在做的一步标出来；停掉、在会话里看、打开会话", input: {props: {tray: {...tray, open: true, detail: running}, locale: "zh-CN"}}},
    {id: "item-stopping", label: "停掉正在路上：按钮转圈", input: {props: {tray: {...tray, open: true, detail: {...running, busy: true}}, locale: "zh-CN"}}},
    {id: "item-failed", label: "看一件没成的：原因与再试一次", input: {props: {tray: {...tray, open: true, detail: failed}, locale: "zh-CN"}}},
    {id: "item-problem", label: "再试接不上：原因写在按钮上面", input: {props: {tray: {...tray, open: true, detail: {...failed, problem: "接不上：这件活的会话已经删了"}}, locale: "zh-CN"}}},
    {id: "item-loading", label: "经过还在读", input: {props: {tray: {...tray, open: true, detail: {...running, steps: null}}, locale: "zh-CN"}}},
    {id: "settled", label: "都完了：“3 件都完了”和“收走”，没成的照样计数", input: {props: {tray: {...tray, works: SETTLED}, locale: "zh-CN"}}},
    {id: "english", label: "英文", input: {props: {tray: {...tray, open: true}, locale: "en-US"}}},
];

type GroupsScene = LabFixtureDefinition<typeof AgentWorkGroups>["scenes"][number];
const group = (patch: Partial<AgentWorkGroup> & Pick<AgentWorkGroup, "key" | "name">): AgentWorkGroup => ({state: {kind: "ready"}, works: THREE, expanded: true, ...patch});
const GROUPS: AgentWorkGroup[] = [
    group({key: "nbook.bots/lyra", name: "星璃", works: FOURTEEN}),
    group({key: "nbook.bots/vega", name: "织女", expanded: false}),
    group({key: "nbook.bots/nova", name: "新星", state: {kind: "loading"}, works: []}),
];
export const agentWorkGroupsScenes: GroupsScene[] = [
    {id: "groups", label: "按 Bot 分组：星璃 14 件（做完的露 3 件）、织女收着写没完的件数、新星在读", input: {props: {groups: GROUPS, locale: "zh-CN"}}},
    {id: "highlight", label: "从聊天里点“在会话里看”：那一行标出来，藏在折叠里的整组露出", input: {props: {groups: GROUPS, highlight: {groupKey: "nbook.bots/lyra", workId: "w13"}, locale: "zh-CN"}}},
    {id: "failed", label: "一组读不到：原因与重试", input: {props: {groups: [group({key: "nbook.bots/lyra", name: "星璃", state: {kind: "failed", message: "读不到派出去的会话（disconnected）。"}, works: []})], locale: "zh-CN"}}},
    {id: "english", label: "英文", input: {props: {groups: GROUPS, locale: "en-US"}}},
];
