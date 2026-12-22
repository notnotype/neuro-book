/**
 * “消息”视图的外框与列表（AgentMessages.md、AgentMessagesList.md）与加号的浮层内容（AgentAddBot.md）。头像是内联的图（产品里是 `nbook.bots` 的头像地址）。
 */

import type {AgentAddBot} from "@notnotype/nb-agent-ui/lab";
import type {AgentMessages, AgentMessagesList, AgentMessagesSegment} from "@notnotype/nb-agent-ui/vue";
import type {MessagesAddBot, MessagesContactSection} from "@notnotype/nb-agent-ui";

import type {LabFixtureDefinition} from "../define";
import {orderContacts, pluginOrderOf, withPinned} from "./messages-host";

const now = Date.parse("2026-11-20T10:00:00+00:00");
const avatar = (fill: string) => `data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 20 20'><circle cx='10' cy='10' r='10' fill='${fill}'/><circle cx='7' cy='9' r='1.5' fill='#3a2a4a'/><circle cx='13' cy='9' r='1.5' fill='#3a2a4a'/></svg>`)}`;

const SECTIONS: MessagesContactSection[] = [{
    key: "nbook.bots",
    state: {kind: "ready"},
    contacts: [
        {key: "nbook.bots/lyra", name: "星璃", avatar: avatar("#c9a7e8"), unread: 2, activity: "idle", last: {text: "这周新书榜前二十里，系统流从七本降到三本，“慢热日常”类多了四本。", at: now - 5 * 60_000}},
        {key: "nbook.bots/vega", name: "织女", avatar: avatar("#a7d0e8"), unread: null, activity: "waiting", last: {text: "我想改第五章的开头，可以吗？", at: now - 40 * 60_000}},
        {key: "nbook.bots/nova", name: "新星", unread: 0, activity: "running", last: {text: "[表情]", at: now - 26 * 3_600_000}},
    ],
}];
const SECTIONS_EN: MessagesContactSection[] = [{
    key: "nbook.bots",
    state: {kind: "ready"},
    contacts: [
        {key: "nbook.bots/lyra", name: "Lyra the very long-named companion", avatar: avatar("#c9a7e8"), unread: 12, activity: "idle", last: {text: "Three system-flow novels left the top twenty this week while slow-burn slice of life gained four.", at: now - 5 * 60_000}},
        {key: "nbook.bots/vega", name: "Vega", unread: null, activity: "waiting", last: null},
    ],
}];
/** 名单第二行（bots/view.md 输出 2）：等你点头、在做，写在“最近一句”的位置。 */
const STATUSED: MessagesContactSection[] = [{...SECTIONS[0]!, contacts: SECTIONS[0]!.contacts.map((contact) => (contact.key === "nbook.bots/vega"
    ? {...contact, status: {kind: "waiting" as const, text: "等你点头：查霜降的旧俗"}}
    : contact.key === "nbook.bots/nova" ? {...contact, status: {kind: "running" as const, text: "在做 3 件事"}} : contact))}];
/** 12 个 bot：名单顶行出搜索，收着时并成“+N”。 */
const TWELVE: MessagesContactSection[] = [{...SECTIONS[0]!, contacts: [...SECTIONS[0]!.contacts, ...["天枢", "天璇", "天玑", "天权", "玉衡", "开阳", "摇光", "北辰", "南箕"].map((name, index) => ({key: `nbook.bots/star-${index}`, name, unread: index === 2 ? 1 : null, activity: "idle" as const, last: {text: `${name}的上一句话`, at: now - (index + 2) * 3_600_000}}))]}];
const PRESETS = {kind: "ready" as const, items: [{id: "nbook.bots/default", name: "通用助手"}, {id: "nbook.bots/researcher", name: "资料员"}, {id: "nbook.bots/editor", name: "审稿人"}]};
/** bot 多到收着时放不下：并成“+N”。 */
const MANY: MessagesContactSection[] = [{...SECTIONS[0]!, contacts: [...SECTIONS[0]!.contacts, ...["天枢", "天璇", "天玑", "天权", "玉衡"].map((name, index) => ({key: `nbook.bots/extra-${index}`, name, unread: null, activity: "idle" as const, last: null}))]}];

/** 宿主置顶了某个联系人、按显示次序排好再交（messages-host.ts）。 */
const pinned = (sections: MessagesContactSection[], key: string): MessagesContactSection[] => sections.map((section) => ({...section, contacts: orderContacts(withPinned(section.contacts, key, true), pluginOrderOf(section.contacts))}));
const PINNED = pinned(SECTIONS, "nbook.bots/vega");
const PINNED_EN = pinned(SECTIONS_EN, "nbook.bots/vega");

type FrameScene = LabFixtureDefinition<typeof AgentMessages>["scenes"][number];
// 场景名以 docked 开头的挂替身侧轨（AgentMessagesFixture.vue），`placement` 由夹具换成侧轨的两个元素；带 -200、-420 的按那个轨宽展开。
const frame = {placement: {kind: "none" as const}, sections: SECTIONS, selected: {kind: "contact" as const, key: "nbook.bots/lyra"}, now, locale: "zh-CN" as const, addBot: {open: false, presets: PRESETS, creating: null, problem: null}};
const model = {botQuery: ""};
const shut = {...frame, expanded: false};
const open = {...frame, expanded: true};

export const agentMessagesScenes: FrameScene[] = [
    {id: "docked", label: "停靠在右轨，收着：一组 bot 头像，底段是展开按钮；当前 bot 竖条、未读数字、等你处理的圆点", input: {props: shut, model}},
    {id: "docked-session", label: "停靠收着，聊天区开着一个没有归属的会话：没有哪个头像是当前", input: {props: {...shut, selected: {kind: "session", id: "s2"}}, model}},
    {id: "docked-weak", label: "停靠收着，右栏隐藏或拖到零：当前退成弱描边", input: {props: {...shut, weak: true}, model}},
    {id: "docked-short", label: "停靠收着、高度不够：bot 并成“+N”，当前 bot 仍在", input: {props: {...shut, sections: MANY, selected: {kind: "contact", key: "nbook.bots/extra-4"}}, model}},
    {id: "docked-expanded", label: "停靠展开 300：名单，顶行右端是加号（不到 9 个 bot 没有搜索）", input: {props: open, model}},
    {id: "docked-expanded-status", label: "停靠展开：第二行写等你点头（警示色）与在做（蓝字）", input: {props: {...open, sections: STATUSED}, model}},
    {id: "docked-expanded-twelve", label: "停靠展开、12 个 bot：顶行出搜索按钮，点了整行换成输入框", input: {props: {...open, sections: TWELVE}, model}},
    {id: "docked-twelve", label: "停靠收着、12 个 bot：头像放不下的并成“+N”", input: {props: {...shut, sections: TWELVE}, model}},
    {id: "docked-guest", label: "常驻：右栏当前是别的视图，头像还在、没有当前竖条", input: {props: shut, model}},
    {id: "docked-expanded-add", label: "加号的浮层：三个预设", input: {props: {...open, addBot: {open: true, presets: PRESETS, creating: null, problem: null}}, model}},
    {id: "docked-expanded-add-creating", label: "加号的浮层：正在建“资料员”，别的行不能点", input: {props: {...open, addBot: {open: true, presets: PRESETS, creating: "nbook.bots/researcher", problem: null}}, model}},
    {id: "docked-expanded-add-failed", label: "加号的浮层：建失败，原因写在那一行下面", input: {props: {...open, addBot: {open: true, presets: PRESETS, creating: null, problem: {presetId: "nbook.bots/editor", message: "没建成（storage-failed）"}}}, model}},
    {id: "docked-expanded-add-loading-failed", label: "加号的浮层：预设读不到，原因与重试", input: {props: {...open, addBot: {open: true, presets: {kind: "failed", message: "没建成（disconnected）"}, creating: null, problem: null}}, model}},
    {id: "docked-expanded-200", label: "停靠展开到最窄 200", input: {props: open, model}},
    {id: "docked-expanded-420", label: "停靠展开到最宽 420", input: {props: open, model}},
    {id: "docked-expanded-390-english", label: "英文 390 宽、展开：长名字与长摘要截断", input: {props: {...open, sections: SECTIONS_EN, locale: "en-US"}, model}},
    {id: "docked-390-english", label: "英文 390 宽、收着：悬停提示与名称是英文", input: {props: {...shut, sections: SECTIONS_EN, locale: "en-US"}, model}},
    // 置顶（docs/specs/agent/conversation.md 输出 53 的“置顶入口”“换位时的焦点与过渡”）：夹具替宿主改置顶值、重排再交回；场景控件“回了话”模拟收到消息引起的重排。
    {id: "docked-pinned", label: "收着，织女置顶了：排在 bot 一组最前，头像不画图钉，悬停提示“织女，已置顶”；头像上右键出置顶菜单", input: {props: {...shut, sections: PINNED}, model}},
    {id: "docked-expanded-pinned", label: "展开，织女置顶了：时间前面一个淡色图钉；行上右键、悬停露出的“更多”或 Shift+F10 出置顶菜单", input: {props: {...open, sections: PINNED}, model}},
    {id: "docked-expanded-short-many", label: "展开、bot 多到要滚动：置顶最后一行，换位之后它滚进视野；“回了话”引起的重排不滚动", input: {props: {...open, sections: MANY}, model}},
    {id: "docked-expanded-390-english-pinned", label: "英文 390 宽、展开，Vega 置顶了：图钉、“更多”与菜单是英文", input: {props: {...open, sections: PINNED_EN, locale: "en-US"}, model}},
    {id: "docked-390-english-pinned", label: "英文 390 宽、收着，Vega 置顶了：悬停提示“Vega, pinned”", input: {props: {...shut, sections: PINNED_EN, locale: "en-US"}, model}},
    // 浮动窗（ui/workbench-layout.md 输出 51）：视图段画在视图自己的右边缘。
    {id: "edge", label: "画在右边缘（浮动窗），收着", input: {props: {...shut, placement: {kind: "edge", width: 48}}, model}},
    {id: "edge-expanded", label: "画在右边缘（浮动窗），展开 300", input: {props: {...open, placement: {kind: "edge", width: 300}}, model}},
];

type SegmentScene = LabFixtureDefinition<typeof AgentMessagesSegment>["scenes"][number];
const segment = {sections: SECTIONS, selected: {kind: "contact" as const, key: "nbook.bots/lyra"}, now, locale: "zh-CN" as const};
// 不给 `targets`：画在自己的位置上（AgentMessagesSegmentFixture.vue 按收着 48、展开 300 给宽）。
export const agentMessagesSegmentScenes: SegmentScene[] = [
    {id: "collapsed", label: "收着：一组 bot 头像，底段是展开按钮", input: {props: {...segment, expanded: false}, model}},
    {id: "collapsed-short", label: "收着、高度不够：“+N”", input: {props: {...segment, expanded: false, sections: MANY}, model}},
    {id: "collapsed-waiting-only", label: "收着、放不下的里有等你处理的：“+N”上是 warning 圆点", input: {props: {...segment, expanded: false, sections: [{...MANY[0]!, contacts: MANY[0]!.contacts.map((contact) => ({...contact, unread: 0, ...(contact.key === "nbook.bots/extra-4" ? {activity: "waiting" as const} : {})}))}]}, model}},
    {id: "expanded", label: "展开 300：完整列表", input: {props: {...segment, expanded: true}, model}},
    {id: "collapsed-pinned", label: "收着，织女置顶了：排在 bot 一组最前，悬停提示“织女，已置顶”", input: {props: {...segment, expanded: false, sections: PINNED}, model}},
    {id: "expanded-200-english", label: "英文、展开到最窄 200", input: {props: {...segment, expanded: true, sections: SECTIONS_EN, locale: "en-US"}, model}},
];

type ListScene = LabFixtureDefinition<typeof AgentMessagesList>["scenes"][number];
const list = {sections: SECTIONS, selectedContact: "nbook.bots/lyra", now, locale: "zh-CN" as const};
export const agentMessagesListScenes: ListScene[] = [
    {id: "bots", label: "名单：最后一句话、正在回复、等你处理、未读", input: {props: list, model: {botQuery: ""}}},
    {id: "loading", label: "联系人加载中", input: {props: {...list, sections: [{key: "nbook.bots", state: {kind: "loading"}, contacts: []}]}, model: {botQuery: ""}}},
    {id: "failed", label: "联系人读不到：原因与重试", input: {props: {...list, sections: [{key: "nbook.bots", state: {kind: "failed", message: "读不到 bot 列表（disconnected）。"}, contacts: []}]}, model: {botQuery: ""}}},
    {id: "empty", label: "还没有 bot", input: {props: {...list, sections: [{key: "nbook.bots", state: {kind: "ready"}, contacts: []}]}, model: {botQuery: ""}}},
    {id: "english", label: "英文界面", input: {props: {...list, sections: SECTIONS_EN, locale: "en-US"}, model: {botQuery: ""}}},
    {id: "pinned", label: "织女置顶了：时间前面一个淡色图钉；右键或“更多”出“取消置顶”", input: {props: {...list, sections: PINNED}, model: {botQuery: ""}}},
    {id: "pinned-english", label: "英文，Vega 置顶了", input: {props: {...list, sections: PINNED_EN, locale: "en-US"}, model: {botQuery: ""}}},
];

type AddBotScene = LabFixtureDefinition<typeof AgentAddBot>["scenes"][number];
const addBot = (patch: Partial<MessagesAddBot>): MessagesAddBot => ({open: true, presets: PRESETS, creating: null, problem: null, ...patch});

export const agentAddBotScenes: AddBotScene[] = [
    {id: "ready", label: "三个预设，一个一行", input: {props: {state: addBot({})}}},
    {id: "creating", label: "正在建“资料员”：那一行转圈，别的行不能点", input: {props: {state: addBot({creating: "nbook.bots/researcher"})}}},
    {id: "problem", label: "建失败：原因写在那一行下面", input: {props: {state: addBot({problem: {presetId: "nbook.bots/editor", message: "没建成（storage-failed）"}})}}},
    {id: "loading", label: "读预设中（200 毫秒后才显示）", input: {props: {state: addBot({presets: {kind: "loading"}})}}},
    {id: "failed", label: "读不到预设：原因与重试", input: {props: {state: addBot({presets: {kind: "failed", message: "读不到可用的预设（disconnected）。"}})}}},
    {id: "english", label: "英文界面", input: {props: {state: addBot({}), locale: "en-US"}}},
];
