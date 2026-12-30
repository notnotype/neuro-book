/**
 * “消息”视图的外框与列表（AgentMessages.md、AgentMessagesList.md）、名单里联系人下面的一层（AgentChatTree.md）与加号的浮层内容（AgentAddBot.md）。头像是内联的图（产品里是 `nbook.bots` 的头像地址）。
 */

import type {AgentAddBot} from "@notnotype/nb-agent-ui/lab";
import type {AgentChatTree, AgentMessages, AgentMessagesList, AgentMessagesSegment} from "@notnotype/nb-agent-ui/vue";
import type {MessagesAddBot, MessagesChatTree, MessagesContactSection, MessagesLooseChat} from "@notnotype/nb-agent-ui";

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
/** 不归任何 bot 的对话（docs/specs/agent/external-sessions.md“旧的外部对话”）：旧的 Codex、Antigravity 对话，与用过外部模型又换回来的普通会话。 */
const LOOSE: MessagesLooseChat[] = [
    {id: "chat-codex", title: "第三章的钟声对得上吗", icon: "i-lucide-square-terminal", source: "Codex", at: now - 2 * 60_000, activity: "idle", unread: true, deletable: true},
    {id: "chat-agy", title: "雾港航线的时间表，和潮汐一起再核对一遍", icon: "i-lucide-rocket", source: "Antigravity", at: now - 22 * 60_000, activity: "waiting", unread: false, deletable: true},
    {id: "session-back", title: "旧书摊的账本", icon: "i-lucide-feather", source: "写作助手", at: now - 3 * 3_600_000, activity: "idle", unread: false},
    {id: "chat-old", title: "怀表停在几点", icon: "i-lucide-square-terminal", source: "Codex", at: now - 50 * 3_600_000, activity: "idle", unread: false, deletable: true},
];
const PRESETS = {kind: "ready" as const, items: [{id: "nbook.bots/default", name: "通用助手"}, {id: "nbook.bots/researcher", name: "资料员"}, {id: "nbook.bots/editor", name: "审稿人"}]};
/** bot 多到收着时放不下：并成“+N”。 */
const MANY: MessagesContactSection[] = [{...SECTIONS[0]!, contacts: [...SECTIONS[0]!.contacts, ...["天枢", "天璇", "天玑", "天权", "玉衡"].map((name, index) => ({key: `nbook.bots/extra-${index}`, name, unread: null, activity: "idle" as const, last: null}))]}];

/** 宿主置顶了某个联系人、按显示次序排好再交（messages-host.ts）。 */
const pinned = (sections: MessagesContactSection[], key: string): MessagesContactSection[] => sections.map((section) => ({...section, contacts: orderContacts(withPinned(section.contacts, key, true), pluginOrderOf(section.contacts))}));
const PINNED = pinned(SECTIONS, "nbook.bots/vega");
const PINNED_EN = pinned(SECTIONS_EN, "nbook.bots/vega");

/** 一位 bot 的几场聊天：主聊天派过活，副聊天各有动静。 */
const TREE: MessagesChatTree = {
    open: true,
    state: {kind: "ready"},
    chats: [
        {sessionId: "bot-lyra", main: true, title: "主聊天", at: now - 5 * 60_000, unread: 2, activity: "running", unavailable: null, open: false, works: [
            {id: "t1", title: "查霜降的旧俗", state: "wait", line: "", time: "1 分钟前"},
            {id: "t2", title: "对一遍第五章的时间线", state: "run", line: "", time: "2:14"},
            {id: "t3", title: "找三本写节气的散文", state: "fail", line: "", time: "8 分钟前"},
            {id: "t4", title: "列出第二卷的伏笔", state: "done", line: "", time: "20 分钟前"},
        ]},
        {sessionId: "side-1", main: false, title: "第二卷大纲", at: now - 40 * 60_000, unread: 0, activity: "waiting", unavailable: null, open: false, works: [{id: "t5", title: "核对人名用字", state: "wait", line: "", time: "3 分钟前"}]},
        {sessionId: "side-2", main: false, title: "人名推敲，和星璃一起给第三卷的配角起名", at: now - 26 * 3_600_000, unread: 3, activity: "idle", unavailable: null, open: false, works: []},
        {sessionId: "side-3", main: false, title: "新聊天", at: now - 60_000, unread: 0, activity: "running", unavailable: null, open: false, works: []},
    ],
    creating: false,
    problem: null,
    files: {open: false, attention: null, memory: {open: false, state: {kind: "loading"}}},
};
const withTree = (sections: MessagesContactSection[], open: boolean): MessagesContactSection[] => sections.map((section) => ({...section, contacts: section.contacts.map((contact, index) => ({...contact, othersUnread: index === 0, tree: {...TREE, open: open && index === 0, chats: TREE.chats.map((chat) => ({...chat, open: chat.main}))}}))}));

type FrameScene = LabFixtureDefinition<typeof AgentMessages>["scenes"][number];
// 场景名以 docked 开头的挂替身侧轨（AgentMessagesFixture.vue），`placement` 由夹具换成侧轨的两个元素；带 -200、-420 的按那个轨宽展开。
const frame = {placement: {kind: "none" as const}, sections: SECTIONS, selected: {kind: "contact" as const, key: "nbook.bots/lyra"}, now, locale: "zh-CN" as const, addBot: {open: false, presets: PRESETS, creating: null, problem: null}};
const model = {botQuery: ""};
const shut = {...frame, expanded: false};
const open = {...frame, expanded: true};

export const agentMessagesScenes: FrameScene[] = [
    {id: "docked", label: "停靠在右轨，收着：一组 bot 头像，底段是展开按钮；当前 bot 描一圈、未读数字、等你处理的圆点", input: {props: shut, model}},
    {id: "docked-session", label: "停靠收着，聊天区开着一个没有归属的会话：没有哪个头像是当前", input: {props: {...shut, selected: {kind: "session", id: "s2"}}, model}},
    {id: "docked-weak", label: "停靠收着，右栏隐藏或拖到零：当前退成弱描边", input: {props: {...shut, weak: true}, model}},
    {id: "docked-short", label: "停靠收着、高度不够：bot 并成“+N”，当前 bot 仍在", input: {props: {...shut, sections: MANY, selected: {kind: "contact", key: "nbook.bots/extra-4"}}, model}},
    {id: "docked-expanded", label: "停靠展开 300：名单，顶行右端是加号（不到 9 个 bot 没有搜索）", input: {props: open, model}},
    {id: "docked-expanded-status", label: "停靠展开：第二行写等你点头（警示色）与在做（蓝字）", input: {props: {...open, sections: STATUSED}, model}},
    {id: "docked-expanded-twelve", label: "停靠展开、12 个 bot：顶行出搜索按钮，点了整行换成输入框", input: {props: {...open, sections: TWELVE}, model}},
    {id: "docked-twelve", label: "停靠收着、12 个 bot：头像放不下的并成“+N”", input: {props: {...shut, sections: TWELVE}, model}},
    {id: "docked-guest", label: "常驻：右栏当前是别的视图，头像还在、没有当前那一圈", input: {props: shut, model}},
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
    {id: "docked-tree", label: "停靠收着：副聊天有新话的头像右下一个柔和的点", input: {props: {...shut, sections: withTree(SECTIONS, false)}, model}},
    {id: "docked-expanded-tree-closed", label: "展开：每位 bot 行尾一个箭头，几场聊天缺省收着", input: {props: {...open, sections: withTree(SECTIONS, false)}, model}},
    {id: "docked-expanded-tree", label: "展开星璃的几场聊天：当前标在里面那一场，主聊天派出去的活也展开着", input: {props: {...open, sections: withTree(SECTIONS, true), selectedSession: "side-1"}, model}},
    {id: "docked-expanded-390-english-tree", label: "英文 390 宽、展开几场聊天", input: {props: {...open, sections: withTree(SECTIONS_EN, true), selectedSession: "bot-lyra", locale: "en-US"}, model}},
    {id: "docked-expanded-mixed", label: "展开：旧的 Codex、Antigravity 对话与 bot 按最近活动混排，只有引擎图标；当前是一场旧对话", input: {props: {...open, chats: LOOSE, selected: {kind: "session", id: "chat-codex"}, selectedSession: "chat-codex"}, model}},
    {id: "docked-expanded-200-mixed", label: "混排，最窄 200", input: {props: {...open, chats: LOOSE}, model}},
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
    {id: "mixed", label: "旧的外部对话与 bot 混排：行菜单里有改名、归档，旧的外部对话多一项删除", input: {props: {...list, chats: LOOSE}, model: {botQuery: ""}}},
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

// ─── 名单里联系人下面的一层 ──────────────────────────────────────────────

type TreeScene = LabFixtureDefinition<typeof AgentChatTree>["scenes"][number];
const TREE_SCENE = {name: "星璃", tree: TREE, selectedSession: "side-1", now, locale: "zh-CN" as const};
export const agentChatTreeScenes: TreeScene[] = [
    {id: "chats", label: "主聊天与三场副聊天：未读数字与一点、等你处理、在回复", input: {props: TREE_SCENE}},
    {id: "works", label: "主聊天派出去的活展开：等你、在做、没成、做完，全部列出", input: {props: {...TREE_SCENE, tree: {...TREE, chats: TREE.chats.map((chat) => ({...chat, open: chat.main}))}}}},
    {id: "files", label: "人设与记忆展开；人设改过还没应用，行上一个警示色的点", input: {props: {...TREE_SCENE, tree: {...TREE, files: {open: true, attention: "人设已变，应用后生效", memory: {open: false, state: {kind: "loading"}}}}}}},
    {id: "memory", label: "记忆就地展开：每份一行，最下面到资源管理器", input: {props: {...TREE_SCENE, tree: {...TREE, files: {open: true, attention: null, memory: {open: true, state: {kind: "ready", files: ["作者偏好.md", "第一卷/伏笔.md"]}}}}}}},
    {id: "memory-failed", label: "记忆读不到：原因与重试", input: {props: {...TREE_SCENE, tree: {...TREE, files: {open: true, attention: null, memory: {open: true, state: {kind: "failed", message: "读不到记忆（disconnected）。"}}}}}}},
    {id: "unavailable", label: "一场副聊天的记录读不懂：感叹号，只能删", input: {props: {...TREE_SCENE, tree: {...TREE, chats: TREE.chats.map((chat) => (chat.sessionId === "side-3" ? {...chat, activity: "idle" as const, unavailable: "这场聊天的记录读不懂"} : chat))}}}},
    {id: "many", label: "三十场：全部列出，不收成“再显示 N 个”", input: {props: {...TREE_SCENE, tree: {...TREE, chats: [...TREE.chats, ...Array.from({length: 26}, (_, index) => ({...TREE.chats[2]!, sessionId: `many-${index}`, title: `第 ${index + 1} 次对稿`, unread: 0, works: []}))]}}}},
    {id: "creating", label: "正在新开一场", input: {props: {...TREE_SCENE, tree: {...TREE, creating: true}}}},
    {id: "problem", label: "新开没成：原因写在下面", input: {props: {...TREE_SCENE, tree: {...TREE, problem: "聊天已经满 100 场，删掉几场再开。"}}}},
    {id: "loading", label: "还在读", input: {props: {...TREE_SCENE, tree: {...TREE, state: {kind: "loading"}, chats: []}}}},
    {id: "failed", label: "读不到：原因与重试", input: {props: {...TREE_SCENE, tree: {...TREE, state: {kind: "failed", message: "读不到聊天（disconnected）。"}, chats: []}}}},
    {id: "english", label: "英文", input: {props: {...TREE_SCENE, name: "Lyra", locale: "en-US"}}},
];
