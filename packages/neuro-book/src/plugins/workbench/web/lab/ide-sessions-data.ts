/**
 * `ide-unified-sessions` 场景的数据：左栏的文件、中央的正文、Bot 名下的聊天、普通会话与每一场的对话内容。
 * 时刻都相对固定的 `NOW`，画面不随日子变。只是数据；行怎么排、怎么亮由产品组件按这些字段决定。
 */

import type {AgentSessionListItem, AgentWorkView, MessageView, ModelSwitchView} from "@notnotype/nb-agent-ui";

import type {ExternalRuntime} from "nbook/plugins/agent/shared/external-chats";
import {AVATAR_AYAN, AVATAR_NOVA, AVATAR_XIAOMAN} from "nbook/plugins/agent/web/components/showcase-samples";
import {EXTERNAL_RUNTIME_META} from "nbook/plugins/agent/web/external-chats";
import {EXTERNAL_CHAT_ICON} from "nbook/plugins/agent/web/external-conversations";
import type {EntryRow, RootRow, Row} from "nbook/plugins/explorer/web/tree/rows";

export const NOW = new Date(2026, 11, 28, 10, 30, 0).getTime();
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

// ─── 左栏：作品文件 ───────────────────────────────────────────────────────

const PROJECT = "project://";
const root: RootRow = {
    kind: "root", id: PROJECT, depth: 0, parent: null, expandable: true, scheme: "project", address: PROJECT, root: "local", group: "work", groupStart: false,
    readOnly: false, accepts: true, expanded: true, empty: false, status: {kind: "live"}, problem: null,
};

interface FileNode {
    readonly name: string;
    readonly children?: readonly FileNode[];
}
const FILES: readonly FileNode[] = [
    {name: "正文", children: [
        {name: "第39章_渡船停摆.md"},
        {name: "第40章_雪转冻雨.md"},
        {name: "第41章_半枚星玦.md"},
        {name: "第42章_残炉.md"},
        {name: "第43章_纤道夜行.md"},
    ]},
    {name: "设定", children: [
        {name: "人物", children: [{name: "沈砚.md"}, {name: "陆霜.md"}]},
        {name: "断霜津.md"},
        {name: "半枚星玦.md"},
    ]},
    {name: "大纲", children: [{name: "第二卷.md"}]},
    {name: "素材", children: [{name: "渡口气味.md"}]},
    {name: "写作约定.md"},
];
export const CURRENT_FILE = `${PROJECT}正文/第42章_残炉.md`;

/** 按展开着的目录把文件摊成资源管理器的行。 */
export function fileRows(expanded: ReadonlySet<string>): Row[] {
    const walk = (nodes: readonly FileNode[], parent: string, depth: number): EntryRow[] => nodes.flatMap((node, index) => {
        const address = parent === PROJECT ? `${PROJECT}${node.name}` : `${parent}/${node.name}`;
        const directory = node.children !== undefined;
        const open = directory && expanded.has(address);
        const row: EntryRow = {
            kind: "entry", id: address, depth, address, parent, name: node.name, label: node.name, subtitle: null, icon: null, type: directory ? "directory" : "file",
            folder: null, content: false, node: false, body: false, listed: null, manifest: false, binder: false, expandable: directory, expanded: open, opens: directory ? null : address,
            position: index + 1, siblings: nodes.length, cut: false, mount: false, focus: false, readOnly: false, dim: false, root: "local", accepts: directory, movable: true,
            current: false, problem: null,
        };
        return [row, ...(open ? walk(node.children, address, depth + 1) : [])];
    });
    return [root, ...walk(FILES, PROJECT, 1)];
}
export const OPEN_FOLDERS: readonly string[] = [`${PROJECT}正文`, `${PROJECT}设定`];

export const CHAPTER = {
    title: "第四十二章　残炉",
    paragraphs: [
        "子时前，断霜津的炭炉已经只剩最后一点橘红。渡口木桩上结了薄冰，潮气裹着细雪往门缝里钻，吹得油灯火苗往里一缩。",
        "沈砚用铁箸把灰面轻轻拨开，指节在炉沿停了一瞬，才慢条斯理扣好领口暗扣：“渡船明早也不会开，走上游旧纤道。”",
        "陆霜低头翻开怀里那半册旧账，纸页边缘还留着药铺炭火熏出的焦痕。她没接话，只把那半枚星玦按在泛黄的渡口图上，刚好压住断霜津三个字。",
        "廊下的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里，传不到对岸。",
        "“北岸有人比我们先到。”她终于开口，指尖顺着纤道往北挪了半寸，“铃是从里面系的。”",
        "沈砚弯腰捻熄炉边最后一截残香。火光收尽，屋里只余门缝漏进的一线霜色，照着地上两行还没干透的脚印。",
        "他合上衣襟，没有回头，转身踏上南向的石阶。",
    ],
} as const;

// ─── Bot 与名下的聊天 ─────────────────────────────────────────────────────

const LYRA = new URL("../../../bots/builtin/lyra/avatar.webp", import.meta.url).href;

export interface DemoBotChat {
    readonly id: string;
    readonly main: boolean;
    readonly title: string;
    readonly at: number;
    readonly unread: number;
    readonly activity: "idle" | "running" | "waiting";
    readonly works: readonly AgentWorkView[];
    /** 这一场接到了哪一家外部引擎；内置的没有。 */
    readonly runtime?: ExternalRuntime;
}
export interface DemoBot {
    readonly key: string;
    readonly name: string;
    readonly summary: string;
    readonly avatar: string;
    readonly status: {readonly kind: "waiting" | "running"; readonly text: string} | null;
    readonly last: {readonly text: string; readonly at: number};
    readonly chats: readonly DemoBotChat[];
}

export const BOTS: readonly DemoBot[] = [
    {
        key: "nbook.bots/lyra", name: "星璃", summary: "长篇统筹与润色搭档", avatar: LYRA, status: null,
        last: {text: "第 42 章中段压紧了，断霜津的写法也统一了。", at: NOW - 2 * MINUTE},
        chats: [
            {id: "lyra-main", main: true, title: "主聊天", at: NOW - 2 * MINUTE, unread: 0, activity: "idle", works: []},
            {id: "lyra-timeline", main: false, title: "第二卷时间线", at: NOW - 19 * MINUTE, unread: 0, activity: "running", works: [
                {id: "w-days", title: "数清雪夜到渡口隔了几天", state: "run", line: "正在读第 40 章", time: "2 分"},
                {id: "w-moon", title: "核对月相", state: "done", line: "", time: "10:06"},
            ]},
            {id: "lyra-prologue", main: false, title: "楔子改写", at: NOW - DAY - 3 * HOUR, unread: 0, activity: "idle", works: [], runtime: "codex"},
        ],
    },
    {
        key: "nbook.bots/ayan", name: "阿砚", summary: "设定考据与时间线校对", avatar: AVATAR_AYAN, status: {kind: "waiting", text: "想改第 41 章的一处天数"},
        last: {text: "第 41 章差了一天，改稿等你点头。", at: NOW - 6 * MINUTE},
        chats: [
            {id: "ayan-main", main: true, title: "主聊天", at: NOW - 6 * MINUTE, unread: 1, activity: "waiting", works: []},
            {id: "ayan-place", main: false, title: "断霜津地名考据", at: NOW - 42 * MINUTE, unread: 0, activity: "idle", works: [], runtime: "antigravity"},
            {id: "ayan-names", main: false, title: "称谓统一清单", at: NOW - DAY - 6 * HOUR, unread: 0, activity: "idle", works: []},
        ],
    },
    {
        key: "nbook.bots/xiaoman", name: "小满", summary: "采风选题与读者视角", avatar: AVATAR_XIAOMAN, status: null,
        last: {text: "双线收束大多落在第 45 到 50 章。", at: NOW - 28 * MINUTE},
        chats: [{id: "xiaoman-main", main: true, title: "主聊天", at: NOW - 28 * MINUTE, unread: 2, activity: "idle", works: []}],
    },
    {
        key: "nbook.bots/nova", name: "诺娃", summary: "章末钩子与节奏", avatar: AVATAR_NOVA, status: null,
        last: {text: "第 41 章的钩子换成了铃声。", at: NOW - 75 * MINUTE},
        chats: [
            {id: "nova-main", main: true, title: "主聊天", at: NOW - 75 * MINUTE, unread: 0, activity: "idle", works: [], runtime: "codex"},
            {id: "nova-hooks", main: false, title: "第二卷章末钩子", at: NOW - 2 * DAY, unread: 0, activity: "idle", works: []},
        ],
    },
];

// ─── 普通会话：内置的、旧 Codex 与旧 Antigravity 的、它们派出的子代理 ─────

export const WRITING = {id: "nbook.writing", label: "写作", icon: "i-lucide-feather"} as const;
export const ASSISTANT = {id: "nbook.assistant", label: "助手", icon: "i-lucide-message-circle"} as const;

export interface DemoSession extends AgentSessionListItem {
    /** 筛选按它：内置会话是 Profile，外部的是引擎。 */
    readonly kind: string;
    /** 旧的外部对话是哪一家的；内置会话没有。 */
    readonly runtime?: ExternalRuntime;
    /** 属于别的作品：只在“全部作品”里列出。 */
    readonly elsewhere?: boolean;
}

const builtin = (profile: typeof WRITING | typeof ASSISTANT) => ({kind: profile.id, icon: profile.icon, iconTitle: profile.label});
const external = (runtime: ExternalRuntime) => ({kind: `engine:${runtime}`, runtime, icon: EXTERNAL_CHAT_ICON, iconTitle: EXTERNAL_RUNTIME_META[runtime].name, deletable: true});

export const SESSIONS: readonly DemoSession[] = [
    {id: "s-volume2", title: "第二卷转折梳理", updatedAt: NOW - 1 * MINUTE, status: "running", childCount: 2, ...builtin(WRITING)},
    {id: "s-volume2-a", parentId: "s-volume2", title: "清点还没回收的伏笔", updatedAt: NOW - 1 * MINUTE, status: "running", ...builtin(ASSISTANT)},
    {id: "s-volume2-b", parentId: "s-volume2", title: "核对人物在场", updatedAt: NOW - 7 * MINUTE, status: "idle", ...external("codex")},
    {id: "x-place", title: "霜渡旧地图上的纤道", updatedAt: NOW - 12 * MINUTE, status: "waiting", ...external("antigravity")},
    {id: "x-opening", title: "渡口一场的三种开头", updatedAt: NOW - 47 * MINUTE, status: "idle", unread: true, ...external("codex")},
    {id: "x-bell", title: "铜铃出现过的章节", updatedAt: NOW - 2 * HOUR, status: "idle", ...external("codex")},
    {id: "s-voice", title: "沈砚与陆霜的口吻", updatedAt: NOW - DAY - 4 * HOUR, status: "idle", ...builtin(ASSISTANT)},
    {id: "x-ledger", title: "旧账里的线索对照", updatedAt: NOW - DAY - 2 * HOUR, status: "interrupted", ...external("codex")},
    {id: "s-people", title: "第一卷人物小传", updatedAt: NOW - DAY - 5 * HOUR, status: "idle", ...builtin(WRITING)},
    {id: "x-smell", title: "雪夜渡口的气味素材", updatedAt: NOW - 3 * DAY, status: "idle", ...external("antigravity")},
    {id: "x-terrain", title: "北岸地形与渡口里程，按旧志与地图逐段核对", updatedAt: NOW - 4 * DAY, status: "idle", ...external("antigravity")},
    {id: "s-names", title: "配角起名", updatedAt: NOW - 5 * DAY, status: "idle", ...builtin(ASSISTANT)},
    {id: "s-draft", title: "北岸开场的废稿", updatedAt: NOW - 9 * DAY, status: "idle", archived: true, ...builtin(WRITING)},
    {id: "s-tide", title: "潮汐档案的第一章", updatedAt: NOW - 4 * HOUR, status: "idle", elsewhere: true, ...builtin(WRITING)},
];

// ─── 每一场的对话内容 ─────────────────────────────────────────────────────

const user = (id: string, at: number, text: string): MessageView => ({kind: "user", id, timestamp: at, intent: "normal", blocks: [{kind: "text", text}], contentOmitted: false});
const assistant = (id: string, at: number, text: string, model: string): MessageView => ({kind: "assistant", id, timestamp: at, status: "done", text, thinking: "", model, toolCalls: [], contentOmitted: false});

const SONNET = "Claude Sonnet 4.5";
const TALKS: Readonly<Record<string, readonly MessageView[]>> = {
    "lyra-main": [
        user("lm-1", NOW - 5 * MINUTE, "第 42 章渡口那场抒情太满，帮我压短对白，再统一一下“断霜津”的写法。"),
        assistant("lm-2", NOW - 2 * MINUTE, "已经统一写作 **断霜津**，沈砚的两句感慨改成了拨炉灰、扣衣襟的动作。\n\n要不要顺手把第 41 章结尾的“四日未眠”也校一遍？", SONNET),
    ],
    "lyra-timeline": [
        user("lt-1", NOW - 21 * MINUTE, "第二卷的时间线帮我从头数一遍，雪夜到渡口到底隔了几天。"),
        assistant("lt-2", NOW - 19 * MINUTE, "我派了两件活去数：一件逐章核对天数，一件核对月相。月相已经对上了，天数还在读第 40 章。", SONNET),
    ],
    "ayan-main": [
        user("am-1", NOW - 11 * MINUTE, "帮我查一下第 38 章下雪到第 42 章过断霜津之间隔了几天？"),
        assistant("am-2", NOW - 6 * MINUTE, "逐章核对下来是 **三天两夜**：\n\n1. 第 38 章亥时，北岸初雪。\n2. 第 40 章午后，雪转冻雨。\n3. 第 42 章子时前，渡船停运。\n\n第 41 章结尾写的是“四日未眠”，建议改成“三日未眠”。", SONNET),
    ],
    "x-opening": [
        user("xo-1", NOW - 52 * MINUTE, "渡口这一场给我三种开头，别都从天气写起。"),
        assistant("xo-2", NOW - 47 * MINUTE, "三种都避开了天气：\n\n1. **从声音起**：铜铃响了三声，没有人应。\n2. **从手起**：铁箸拨开炉灰，底下还压着半截没烧完的船票。\n3. **从话起**：“渡船明早也不会开。”\n\n第二种最贴这一章的题目，船票还能接住第 41 章的伏笔。", "GPT-6 Luna"),
    ],
    "x-place": [
        user("xp-1", NOW - 15 * MINUTE, "霜渡旧地图上，上游那段纤道能不能一夜走到北岸？"),
        assistant("xp-2", NOW - 12 * MINUTE, "按图上的里数约十四里，冻雨里走要五个时辰，子时出发，天亮前到不了。\n\n可以把出发改到戌时，或者让他们在半途的废窑歇一脚。你想保留哪一个？", "Gemini Neon"),
    ],
    "s-volume2": [
        user("sv-1", NOW - 10 * MINUTE, "把第二卷的转折按三幕理一遍，顺便看看哪些伏笔还没收。"),
        assistant("sv-2", NOW - 1 * MINUTE, "三幕的落点已经列好，人物在场也核过了。伏笔还在清点，目前找到铜铃、半册旧账、星玦三处没有收。", SONNET),
    ],
};

/** 没有单独写内容的那些：一问一答，时间对得上名单里的那一行。 */
export function talkOf(id: string, title: string, at: number, runtime: ExternalRuntime | undefined): readonly MessageView[] {
    const model = runtime === "codex" ? "GPT-6 Luna" : runtime === "antigravity" ? "Gemini Neon" : SONNET;
    return TALKS[id] ?? [
        user(`${id}-1`, at - 4 * MINUTE, `${title}，先给我一版。`),
        assistant(`${id}-2`, at, "第一版写好了，放在素材里。你看过之后，我们接着往下改。", model),
    ];
}

export const switchTrace = (id: string, view: ModelSwitchView): MessageView => ({kind: "system", id, timestamp: NOW, source: "model_switch", label: "", text: "", modelSwitch: view});
