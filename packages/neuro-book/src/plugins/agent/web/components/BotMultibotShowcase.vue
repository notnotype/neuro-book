<script setup lang="ts">
/**
 * 完整宿主语境下的多 Bot 交互验收台（同名 .md）：
 * - 右栏高频 Bot 小头像快切 + 完整三层名单浮层 + 窄栏 320px 自动收起；
 * - 工作台画布上打开的 QQ 式双栏独立沟通浮窗（840px 双栏 + 560px 自动单栏抽屉 + 一键停靠回右栏）。
 * 全部挂载真实产品组件并共享同一份多 Bot 会话与草稿状态。
 */
import {computed, nextTick, ref, shallowRef, watch, type Component} from "vue";
import {IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {
    createAgentContext,
    createAgentViewRegistry,
    type AgentConversationContext,
    type AgentConversationServices,
    type AgentViewAction,
    type MessageView,
    type MessagesAddBot,
    type MessagesContactSection,
    type MessagesTreeAction,
} from "@notnotype/nb-agent-ui";
import {
    AgentConversationView,
    AgentMessagesList,
    builtinContributions,
    type AgentViewRenderers,
} from "@notnotype/nb-agent-ui/vue";

import type {ViewHead, ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";
import type {AuxiliaryHeaderEntry} from "nbook/plugins/workbench/web/auxiliary-header";

import {AGENT_MODE_NAMES} from "../../shared/permissions";
import {APPROVAL_OPTIONS} from "../session-settings";
import {useAgentPageText} from "../text";
import BotFaceSwitch, {type BotFaceOption} from "./BotFaceSwitch.vue";
import BotFloatShell from "./BotFloatShell.vue";
import BotQuickSwitch from "./BotQuickSwitch.vue";
import {pickQuickSwitchContacts} from "./quick-switch";
import {useShowcaseConversation} from "./showcase-conversation";
import {AVATAR_AYAN, AVATAR_LYRA, AVATAR_NOVA, AVATAR_XIAOMAN, NOW, RUNTIME, triggerMenu} from "./showcase-samples";

export type BotMultibotScene = "quick-switch" | "quick-switch-320" | "rich" | "rich-360" | "rich-wide" | "fault" | "qq-float-wide" | "qq-float-narrow" | "quick-switch-english";

export type BotMultibotWorkbenchParts = {
    readonly auxiliaryHeader: Component;
    readonly panelHead: Component;
};

const props = withDefaults(defineProps<{
    scene?: BotMultibotScene;
    renderers?: AgentViewRenderers;
    /** 宿主工作台头部零件，由 Lab 夹具注入以避免跨插件运行时直接导入工作台组件。 */
    workbench?: BotMultibotWorkbenchParts;
}>(), {
    scene: "quick-switch",
    renderers: undefined,
    workbench: undefined,
});

const t = useAgentPageText();
const english = computed(() => props.scene === "quick-switch-english");

/** 真机的表情按钮由表情插件登记，占着工具栏一格；这里放一个同样大小的，量模型名放不放得下才作数。 */
const registry = createAgentViewRegistry([...builtinContributions, {
    source: "showcase",
    toolbarButtons: [{id: "showcase.sticker", icon: "i-lucide-smile-plus", label: "表情", placement: "after-add", action: {type: "showcase:sticker"}}],
}]);

// ─── 4 位搭子各自独立的真实会话状态（切换 Bot 完整保留各自草稿与发送记录） ───

type BotId = "lyra" | "ayan" | "xiaoman" | "nova";

interface BotProfile {
    readonly id: BotId;
    readonly key: string;
    readonly name: string;
    readonly nameEn: string;
    readonly avatar: string;
    readonly summary: string;
    readonly mainSessionId: string;
    readonly activity: "idle" | "running" | "waiting";
    readonly unread: number;
    readonly status: {readonly kind: "waiting" | "running"; readonly text: string} | null;
    readonly last: {readonly text: string; readonly at: number};
    readonly messages: readonly MessageView[];
}

const BOTS: readonly BotProfile[] = [
    {
        id: "lyra",
        key: "nbook.bots/lyra",
        name: "星璃",
        nameEn: "Lyra",
        avatar: AVATAR_LYRA,
        summary: "长篇统筹与润色搭档",
        mainSessionId: "session-lyra-main",
        activity: "idle",
        unread: 0,
        status: null,
        last: {text: "第 42 章中段节奏已压紧，断霜津地名已统一。", at: NOW - 2 * 60_000},
        messages: [
            {kind: "user", id: "lyra-u1", timestamp: NOW - 5 * 60_000, intent: "normal", blocks: [{kind: "text", text: "第 42 章渡口那场戏总觉得抒情太满，帮我压短对白并统一一下“断霜津”的写法。"}], contentOmitted: false},
            {kind: "assistant", id: "lyra-a1", timestamp: NOW - 2 * 60_000, status: "done", text: "已经按第一卷统一写作 **断霜津**，并把沈砚的两句直白感慨改成了敲炉灰、扣衣襟的动作细节。\n\n你可以先看左侧稿纸第 3 段，有需要我再顺手把第 41 章结尾的“四日未眠”也校一遍。", thinking: "", model: "claude-sonnet-4-5", usage: {input: 12400, output: 380, cacheRead: 9800, cacheWrite: 0, cost: 0.0068}, toolCalls: [], contentOmitted: false},
        ],
    },
    {
        id: "ayan",
        key: "nbook.bots/ayan",
        name: "阿砚",
        nameEn: "Ayan",
        avatar: AVATAR_AYAN,
        summary: "设定考据与时间线校对",
        mainSessionId: "session-ayan-main",
        activity: "waiting",
        unread: 1,
        status: {kind: "waiting", text: "等你确认改稿"},
        last: {text: "发现第 41 章时间差了一天，改稿清样等你确认。", at: NOW - 6 * 60_000},
        messages: [
            {kind: "user", id: "ayan-u1", timestamp: NOW - 11 * 60_000, intent: "normal", blocks: [{kind: "text", text: "帮我查一下第 38 章下雪到第 42 章过断霜津之间隔了几天？"}], contentOmitted: false},
            {kind: "assistant", id: "ayan-a1", timestamp: NOW - 6 * 60_000, status: "done", text: "逐章核对完正好是 **三天两夜**：\n\n1. 第 38 章亥时：北岸初雪，沈砚押下半枚星玦。\n2. 第 40 章午后：药铺会合，雪转冻雨。\n3. 第 42 章子时前：渡船停运，改走纤道。\n\n第 41 章结尾写的是“四日未眠”，建议改为 **“三日未眠”**，等你点头我就写入。", thinking: "", model: "claude-sonnet-4-5", usage: {input: 9800, output: 310, cacheRead: 7400, cacheWrite: 0, cost: 0.0052}, toolCalls: [], contentOmitted: false},
        ],
    },
    {
        id: "xiaoman",
        key: "nbook.bots/xiaoman",
        name: "小满",
        nameEn: "Xiaoman",
        avatar: AVATAR_XIAOMAN,
        summary: "采风选题与读者视角",
        mainSessionId: "session-xiaoman-main",
        activity: "idle",
        unread: 2,
        status: null,
        last: {text: "这周慢热悬疑榜前二十，三本都在第二卷开了双线。", at: NOW - 28 * 60_000},
        messages: [
            {kind: "user", id: "xm-u1", timestamp: NOW - 35 * 60_000, intent: "normal", blocks: [{kind: "text", text: "帮我看下最近古风悬疑里“双主角分线”大概都在哪一章收束？"}], contentOmitted: false},
            {kind: "assistant", id: "xm-a1", timestamp: NOW - 28 * 60_000, status: "done", text: "抽了这周前二十里的 6 本双线样本，高口碑的大多在 **第 45–50 章** 用一件共同信物把两条线拧回同一现场——你手上的半枚星玦正好卡在黄金收束位。", thinking: "", model: "claude-sonnet-4-5", usage: {input: 8200, output: 260, cacheRead: 6100, cacheWrite: 0, cost: 0.0044}, toolCalls: [], contentOmitted: false},
        ],
    },
    {
        id: "nova",
        key: "nbook.bots/nova",
        name: "新星",
        nameEn: "Nova",
        avatar: AVATAR_NOVA,
        summary: "大纲推演与伏笔回收",
        mainSessionId: "session-nova-main",
        activity: "running",
        unread: 0,
        status: {kind: "running", text: "在做 1 件事"},
        last: {text: "正在整理第二卷三幕转折的伏笔回收清单。", at: NOW - 70 * 60_000},
        messages: [
            {kind: "user", id: "nova-u1", timestamp: NOW - 74 * 60_000, intent: "normal", blocks: [{kind: "text", text: "把第一卷里埋过的铜铃和炉灰伏笔按出场顺序列张表。"}], contentOmitted: false},
            {kind: "assistant", id: "nova-a1", timestamp: NOW - 70 * 60_000, status: "done", text: "已扫完前四十章，共回收 5 处铜铃意向与 3 处炉灰细节，正在补完第 42 章之后的落点建议。", thinking: "", model: "claude-sonnet-4-5", usage: {input: 11200, output: 290, cacheRead: 8400, cacheWrite: 0, cost: 0.0059}, toolCalls: [], contentOmitted: false},
        ],
    },
];

const botByKey = new Map(BOTS.map((bot) => [bot.key, bot] as const));

const createBotConv = (initialDraft = "") => useShowcaseConversation({
    now: () => NOW,
    phase: "正在思考",
    held: "你停止了这一轮",
    initial: () => ({
        ...RUNTIME,
        modes: [
            {key: "normal", label: AGENT_MODE_NAMES.normal["zh-CN"], icon: "i-lucide-feather"},
            {key: "discuss", label: AGENT_MODE_NAMES.discuss["zh-CN"], icon: "i-lucide-messages-square"},
            {key: "plan", label: AGENT_MODE_NAMES.plan["zh-CN"], icon: "i-lucide-clipboard-list"},
        ],
        mode: "normal",
        approval: {value: "ask", options: [...APPROVAL_OPTIONS]},
        resume: null,
        queued: [],
        attachments: [],
        recall: [],
        draft: {text: initialDraft, version: initialDraft ? 1 : 0},
    }),
});

const convByBot: Record<BotId, ReturnType<typeof createBotConv>> = {
    lyra: createBotConv("把第 41 章结尾的“四日未眠”顺手标一下…"),
    ayan: createBotConv(""),
    xiaoman: createBotConv(""),
    nova: createBotConv(""),
};

const services: AgentConversationServices = {
    resolveTriggerMenu: triggerMenu,
    resolveAttachmentUrl: (target) => Object.values(convByBot).map((c) => c.attachmentUrl(target)).find((u) => u !== null) ?? null,
};

// ─── 共享多 Bot 与壳层状态（右栏停靠 ↔ QQ 式独立浮窗共用同一份状态） ─────────

const activeBotKey = ref("nbook.bots/lyra");
const activeSessionId = ref("session-lyra-main");
const activeFace = ref<"chat" | "delegates" | "files">("chat");
const botQuery = ref("");
const rosterOpen = ref(false);
const floatDrawerOpen = ref(false);
const quickSwitchLimit = ref(0);
const twoTierDemo = ref(false);
const isFloating = ref(false);
const floatWidth = ref(840);
/** 右栏拉到最大化那么宽时的宽度。 */
const WIDE_RAIL = 920;
const railWidth = ref(420);
const addBotOpen = ref(false);
const treeOpen = ref<Record<string, boolean>>({"nbook.bots/lyra": true, "nbook.bots/ayan": true});
const extraChats = shallowRef<Record<string, readonly {readonly sessionId: string; readonly title: string; readonly at: number}[]>>({});
const readBots = ref<ReadonlySet<string>>(new Set(["nbook.bots/lyra"]));

function syncFromScene(scene: BotMultibotScene): void {
    activeBotKey.value = "nbook.bots/lyra";
    activeSessionId.value = "session-lyra-main";
    activeFace.value = "chat";
    botQuery.value = "";
    rosterOpen.value = false;
    floatDrawerOpen.value = false;
    twoTierDemo.value = false;
    readBots.value = new Set(["nbook.bots/lyra"]);
    if (scene === "qq-float-wide") {
        isFloating.value = true;
        floatWidth.value = 840;
    } else if (scene === "qq-float-narrow") {
        isFloating.value = true;
        floatWidth.value = 560;
    } else if (scene === "quick-switch-320") {
        isFloating.value = false;
        railWidth.value = 320;
    } else if (scene === "rich-360" || scene === "rich-wide") {
        isFloating.value = false;
        railWidth.value = scene === "rich-360" ? 360 : WIDE_RAIL;
    } else {
        isFloating.value = false;
        railWidth.value = 420;
    }
}
watch(() => props.scene, syncFromScene, {immediate: true});

const activeBot = computed(() => botByKey.get(activeBotKey.value) ?? BOTS[0]!);
const activeConv = computed(() => convByBot[activeBot.value.id]);

const sections = computed<MessagesContactSection[]>(() => [{
    key: "nbook.bots",
    state: {kind: "ready"},
    contacts: BOTS.map((bot) => {
        const unread = readBots.value.has(bot.key) ? 0 : bot.unread;
        const extras = extraChats.value[bot.key] ?? [];
        const baseChats = bot.id === "lyra"
            ? [
                {sessionId: "session-lyra-main", main: true, title: english.value ? "Main chat" : "主聊天", at: NOW - 2 * 60_000, unread: 0, activity: "idle" as const, unavailable: null, open: false, works: []},
                {sessionId: "session-lyra-sub1", main: false, title: english.value ? "Vol.2 timeline check" : "第二卷时间线核对", at: NOW - 19 * 60_000, unread: 0, activity: "idle" as const, unavailable: null, open: false, works: []},
                {sessionId: "session-lyra-sub2", main: false, title: english.value ? "Ch.42 pacing polish" : "第 42 章对白压紧", at: NOW - 2 * 3_600_000, unread: 0, activity: "idle" as const, unavailable: null, open: false, works: []},
            ]
            : bot.id === "ayan"
                ? [
                    {sessionId: "session-ayan-main", main: true, title: english.value ? "Main chat" : "主聊天", at: NOW - 6 * 60_000, unread, activity: "waiting" as const, unavailable: null, open: false, works: []},
                    {sessionId: "session-ayan-sub1", main: false, title: english.value ? "North ferry map notes" : "断霜津地名考据", at: NOW - 42 * 60_000, unread: 0, activity: "idle" as const, unavailable: null, open: false, works: []},
                ]
                : [
                    {sessionId: bot.mainSessionId, main: true, title: english.value ? "Main chat" : "主聊天", at: bot.last.at, unread, activity: bot.activity, unavailable: null, open: false, works: []},
                ];
        return {
            key: bot.key,
            name: english.value ? bot.nameEn : bot.name,
            avatar: bot.avatar,
            unread,
            activity: bot.activity,
            status: bot.status,
            last: bot.last,
            pinnedAt: bot.id === "lyra" ? NOW : null,
            tree: {
                open: treeOpen.value[bot.key] === true,
                state: {kind: "ready"},
                creating: false,
                problem: null,
                files: null,
                chats: [
                    ...baseChats,
                    ...extras.map((item) => ({sessionId: item.sessionId, main: false, title: item.title, at: item.at, unread: 0, activity: "idle" as const, unavailable: null, open: false, works: []})),
                ],
            },
        };
    }),
}]);

const allContacts = computed(() => sections.value.flatMap((section) => section.contacts));
const waitingTotal = computed(() => allContacts.value.reduce((sum, item) => sum + (item.activity === "waiting" ? 1 : 0), 0));
const otherBotWaiting = computed(() => allContacts.value.some((item) => item.key !== activeBotKey.value && item.activity === "waiting"));
const quickSwitchVisibleKeys = computed(() => {
    if (quickSwitchLimit.value === 0) return new Set<string>();
    return new Set(pickQuickSwitchContacts(allContacts.value, activeBotKey.value, quickSwitchLimit.value, {includeCurrent: true}).map((item) => item.key));
});
const showNameplateWaiting = computed(() => waitingTotal.value > 0 && (quickSwitchLimit.value === 0 || allContacts.value.some((item) => item.activity === "waiting" && !quickSwitchVisibleKeys.value.has(item.key))));

const addBotState = computed<MessagesAddBot>(() => ({
    open: addBotOpen.value,
    presets: {kind: "ready", items: [{id: "editor", name: "审稿搭子"}, {id: "lore", name: "考据助手"}]},
    creating: null,
    problem: null,
}));

const faces = computed<readonly BotFaceOption[]>(() => [
    {value: "chat", label: english.value ? "Chat" : "聊天", iconClass: "i-lucide-message-square"},
    {value: "delegates", label: english.value ? "Tasks" : "委托单", iconClass: "i-lucide-clipboard-list", ...(activeBot.value.activity === "waiting" ? {count: 1} : {})},
    {value: "files", label: t("conversation.delegates.files"), title: t("conversation.delegates.filesTitle"), iconClass: "i-lucide-book-open"},
]);

/** 长短不一的真实对话：代码、表格、列表、出错与换模型轻痕同屏，看回复气泡与各种不进气泡的行怎么相处。 */
const rich = computed(() => props.scene.startsWith("rich") || props.scene === "fault");
const LONG_MODEL = {
    modelKey: "google/gemini-hydrogen",
    effectiveModel: null,
    models: [...RUNTIME.models, {key: "google/gemini-hydrogen", label: "Gemini 4 Hydrogen", supportsImages: true, group: "Google", groupId: "google", contextWindow: 1_000_000, reasoning: true}],
    groups: [...(RUNTIME.groups ?? []), {id: "google", name: "Google", icon: {kind: "key" as const, set: "provider" as const, key: "google", fallback: "Google"}}],
    effort: {kind: "levels" as const, levels: ["low", "medium", "high"], canOff: true, verified: true, value: "low", source: "session" as const},
};
const FAULT: NonNullable<AgentConversationContext["composer"]["fault"]> = {title: "Gemini 4 Hydrogen 暂时用不了", message: "密钥被拒绝，换一个模型或检查密钥。", tone: "warning", actions: [{id: "fix", label: "检查密钥"}, {id: "switch", label: "换模型"}]};
const RICH_MESSAGES: readonly MessageView[] = [
    {kind: "user", id: "r-u0", timestamp: NOW - 16 * 60_000, intent: "normal", blocks: [{kind: "text", text: "你好"}], contentOmitted: false},
    {kind: "assistant", id: "r-a0", timestamp: NOW - 15 * 60_000, status: "done", text: "你好呀，茶刚沏好。", thinking: "", model: "gemini-4-hydrogen", toolCalls: [], contentOmitted: false},
    {kind: "user", id: "r-u1", timestamp: NOW - 12 * 60_000, intent: "normal", blocks: [{kind: "text", text: "你能看到这本书现在有哪些设定吗？"}], contentOmitted: false},
    {
        kind: "assistant", id: "r-a1", timestamp: NOW - 11.5 * 60_000, status: "done", text: "", thinking: "先列目录，再看人物与地点。", model: "gemini-4-hydrogen",
        toolCalls: [{id: "r-t1", name: "read", status: "success", args: {path: "projects://xingxia/manuscripts.binder/binder.xml"}, result: {text: "<binder/>", truncated: false}}],
        contentOmitted: false,
    },
    {
        kind: "assistant", id: "r-a1b", timestamp: NOW - 11 * 60_000, status: "done",
        text: "目录在 `projects://xingxia`，目前翻到这几份：\n\n| 设定 | 类别 | 牵涉剧情 |\n| --- | --- | --- |\n| 星瑕 | 人物 | 24 处 |\n| 对策委员会 | 组织 | 8 处 |\n\n**断霜津**只在正文里提过，还没有单独的条目。要补的话，可以先记成这样：\n\n```yaml\nname: 断霜津\nkind: 地点\nfirst: 第 38 章\n```",
        thinking: "", model: "gemini-4-hydrogen",
        usage: {input: 14200, output: 680, cacheRead: 11800, cacheWrite: 0, cost: 0.0086},
        toolCalls: [],
        contentOmitted: false,
    },
    {kind: "user", id: "r-u2", timestamp: NOW - 6 * 60_000, intent: "normal", blocks: [{kind: "text", text: "那就先补上断霜津。"}], contentOmitted: false},
    {kind: "assistant", id: "r-a2", timestamp: NOW - 5 * 60_000, status: "error", text: "", error: "模型服务出错（400）。", thinking: "", model: "gemini-4-hydrogen", toolCalls: [], contentOmitted: false},
    {kind: "user", id: "r-u3", timestamp: NOW - 3 * 60_000, intent: "normal", blocks: [{kind: "text", text: "再试一次"}], contentOmitted: false},
    {kind: "assistant", id: "r-a3", timestamp: NOW - 2 * 60_000, status: "done", text: "补好了。**断霜津**现在是一条地点设定，第一次出现写在第 38 章。\n\n第 41 章结尾还写着“四日未眠”，和前面的三天两夜对不上，要我一起改掉吗？", thinking: "", model: "gemini-4-hydrogen", usage: {input: 15100, output: 240, cacheRead: 13900, cacheWrite: 0, cost: 0.0041}, toolCalls: [], contentOmitted: false},
];

const conversationCtx = computed<AgentConversationContext>(() => {
    const bot = activeBot.value;
    const conv = activeConv.value;
    const displayName = english.value ? bot.nameEn : bot.name;
    return createAgentContext({
        session: {
            id: activeSessionId.value,
            title: displayName,
            summary: bot.summary,
            profileName: displayName,
            profileIcon: "i-lucide-sparkles",
            avatar: bot.avatar,
            identity: {name: displayName, avatar: bot.avatar},
            archived: false,
            summaryState: "idle",
        },
        availability: {status: "ready", message: "", actions: []},
        interaction: {
            placement: "dock",
            canSend: true,
            canChangeRuntime: true,
            canChangeMode: true,
            canAnswer: true,
            canSteer: true,
            canQueue: true,
            canStop: true,
            canCreate: false,
            canMutateHistory: false,
            canManageModels: true,
            canRegisterAttachments: true,
            canInspectContext: true,
            triggers: ["@", "/", "$"],
            commands: ["compact", "model", "plan", "mode"],
        },
        run: conv.run.value,
        messages: [...(rich.value && bot.id === "lyra" ? RICH_MESSAGES : bot.messages), ...conv.sent.value],
        pendingInputs: [],
        dockState: {collapsed: false, index: 0, wizard: {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}}},
        activeCalls: [],
        composer: rich.value ? {...conv.composer.value, ...LONG_MODEL, ...(props.scene === "fault" ? {fault: FAULT} : {})} : conv.composer.value,
        panels: {},
        usage: {contextTokens: 18_400, contextLimit: 200_000, totalTokens: 32_100, input: 24_200, output: 1_800, cacheRead: 11_200, cacheWrite: 0, cacheHitRate: 0.71, cost: 0.02, currency: "USD"},
        now: NOW,
    });
});

// ─── 右栏面板头槽位绑定（与真机 WorkbenchPanelHead 同一合同） ────────────────

const headSlots = shallowRef<ViewHeadSlots | null>(null);
const headTitleSlot = computed(() => (headSlots.value?.title instanceof HTMLElement ? headSlots.value.title : null));
const headAfterSlot = computed(() => (headSlots.value?.afterTitle instanceof HTMLElement ? headSlots.value.afterTitle : null));
const headEndSlot = computed(() => (headSlots.value?.end instanceof HTMLElement ? headSlots.value.end : null));
const headAnchor = computed(() => (headSlots.value?.handle instanceof HTMLElement ? headSlots.value.handle : null));
const dockedHeadTargets = computed(() => {
    const slots = headSlots.value;
    if (isFloating.value || slots === null) return null;
    const {start, title, afterTitle, end, handle} = slots;
    return start instanceof HTMLElement && title instanceof HTMLElement && end instanceof HTMLElement && handle instanceof HTMLElement
        ? {start, title, ...(afterTitle instanceof HTMLElement ? {afterTitle} : {}), end, anchor: handle}
        : null;
});

/** 与真机同一组“⋯”菜单项（MessagesHost 的 `hostMenu`）；展示台没有整个工作台，最大化用把右栏拉到 920px 代替。 */
const hostMenu = computed<readonly DropdownMenuItemData[]>(() => [
    {id: "float", label: t("conversation.messages.float"), iconClass: "i-lucide-picture-in-picture-2"},
    railWidth.value >= WIDE_RAIL
        ? {id: "maximize", label: t("conversation.messages.restore"), iconClass: "i-lucide-minimize-2"}
        : {id: "maximize", label: t("conversation.messages.maximize"), iconClass: "i-lucide-maximize-2"},
]);

const auxiliaryEntries = computed<readonly AuxiliaryHeaderEntry[]>(() => [
    {id: "nbook.agent.conversation", viewId: "nbook.agent.conversation", role: "chat", label: english.value ? "Chat" : "对话", tooltip: english.value ? "Chat" : "对话", icon: "i-lucide-messages-square", current: true, pressed: true, pinned: false, waiting: waitingTotal.value, detail: null, external: false},
    {id: "nbook.canon.now", viewId: "nbook.canon.now", role: "tool", label: english.value ? "Now & Canon" : "此刻与设定", tooltip: english.value ? "Now & Canon" : "此刻与设定", icon: "i-lucide-book-marked", current: false, pressed: false, pinned: false, waiting: 0, detail: "第 42 章在场 3 项", external: false},
]);

const auxLabels = computed(() => ({
    group: "右栏视图",
    more: "更多",
    moreCurrent: (name: string) => `更多（${name}）`,
    moreWaiting: "更多视图有待处理事项",
    waiting: (name: string, count: number) => `${name}（${count} 件等你）`,
    menuLabel: "更多视图",
    searchPlaceholder: "筛选视图",
    builtinGroup: "内置工具",
    externalGroup: "扩展插件",
    empty: "没有匹配的视图",
    pin: "钉到顶上",
    unpin: "取消钉选",
    moreAction: "更多操作",
}));

function openContact(key: string): void {
    const bot = botByKey.get(key);
    if (bot === undefined) return;
    activeBotKey.value = bot.key;
    activeSessionId.value = bot.mainSessionId;
    activeFace.value = "chat";
    readBots.value = new Set([...readBots.value, bot.key]);
    rosterOpen.value = false;
    floatDrawerOpen.value = false;
}

function onTree(key: string, action: MessagesTreeAction): void {
    if (action.type === "tree.toggle") {
        treeOpen.value = {...treeOpen.value, [key]: action.open};
        return;
    }
    if (action.type === "chat.open") {
        const bot = botByKey.get(key);
        if (bot !== undefined) {
            activeBotKey.value = bot.key;
            activeSessionId.value = action.sessionId;
            activeFace.value = "chat";
            rosterOpen.value = false;
            floatDrawerOpen.value = false;
        }
        return;
    }
    if (action.type === "chat.create") {
        const list = extraChats.value[key] ?? [];
        const nextIndex = list.length + 1;
        const sessionId = `${key}-side-${nextIndex}`;
        extraChats.value = {...extraChats.value, [key]: [...list, {sessionId, title: `新副聊天 ${nextIndex}`, at: NOW}]};
        treeOpen.value = {...treeOpen.value, [key]: true};
        activeBotKey.value = key;
        activeSessionId.value = sessionId;
    }
}

function onHostMenu(id: string): void {
    rosterOpen.value = false;
    if (id === "float") isFloating.value = true;
    else railWidth.value = railWidth.value >= WIDE_RAIL ? 420 : WIDE_RAIL;
}

function dockBack(): void {
    floatDrawerOpen.value = false;
    isFloating.value = false;
    void nextTick(() => {
        rosterOpen.value = false;
    });
}

function onAction(action: AgentViewAction): void {
    activeConv.value.handle(action);
}

// 未使用，保留类型对齐。
const _headShape: ViewHead | null = null;
void _headShape;
</script>

<template>
    <div class="mb-host" data-multibot-showcase :data-showcase-scene="props.scene" :data-floating="isFloating ? '' : undefined">
        <!-- 完整工作台背景语境：左章节目录 + 暖纸稿面正文 -->
        <div class="mb-host__workbench">
            <aside class="mb-host__binder" aria-label="章节目录">
                <div class="mb-host__binder-head">
                    <span class="i-lucide-book-open-text mb-host__binder-ico" aria-hidden="true" />
                    <span>{{ english ? "Manuscript" : "星痕录 · 章节目录" }}</span>
                </div>
                <div class="mb-host__binder-list">
                    <div class="mb-host__chapter"><span>第 40 章</span><span>雪转冻雨</span></div>
                    <div class="mb-host__chapter"><span>第 41 章</span><span>半枚星玦</span></div>
                    <div class="mb-host__chapter is-active"><span>第 42 章</span><span>残炉 · 断霜津</span></div>
                    <div class="mb-host__chapter"><span>第 43 章</span><span>纤道夜行</span></div>
                </div>
                <div class="mb-host__controls">
                    <button
                        v-if="!isFloating"
                        type="button"
                        class="mb-host__demo-btn nb-ui-focus-ring"
                        data-demo-toggle-tier
                        @click="twoTierDemo = !twoTierDemo"
                    >
                        {{ twoTierDemo ? "切回单视图右栏" : "模拟多视图两层头" }}
                    </button>
                    <button
                        type="button"
                        class="mb-host__demo-btn nb-ui-focus-ring"
                        data-demo-toggle-float
                        @click="isFloating ? dockBack() : (isFloating = true)"
                    >
                        {{ isFloating ? "停靠回右栏" : "弹成 QQ 双栏浮窗" }}
                    </button>
                </div>
            </aside>

            <article class="mb-host__editor" aria-label="正文稿纸">
                <header class="mb-host__editor-head">
                    <span class="mb-host__editor-tab">第 42 章 · 残炉.md</span>
                    <span class="mb-host__editor-meta">2,840 字 · 已保存</span>
                </header>
                <div class="mb-host__paper">
                    <h1 class="mb-host__prose-title">第四十二章　残炉</h1>
                    <p class="mb-host__prose">子时前，断霜津的炭炉已经只剩最后一点橘红。渡口木桩上结了薄冰，潮气裹着细雪往门缝里钻，吹得油灯火苗往里一缩。</p>
                    <p class="mb-host__prose">沈砚用铁箸把灰面轻轻拨开，指节在炉沿停了一瞬，才慢条斯理扣好领口暗扣：“渡船明早也不会开，走上游旧纤道。”</p>
                    <p class="mb-host__prose">陆霜低头翻开怀里那半册旧账，纸页边缘还留着药铺炭火熏出的焦痕。她没接话，只把那半枚星玦按在泛黄的渡口图上，刚好压住断霜津三个字。</p>
                </div>
            </article>

            <!-- 停靠态右栏（420px 标准 / 320px 窄栏） -->
            <section
                v-if="!isFloating"
                class="mb-host__rail"
                :style="{width: `${railWidth}px`}"
                data-demo-right-rail
                :data-rail-width="railWidth"
            >
                <!-- 可切换的右栏第一层区域切换栏（严格只显示容器/工具名，零 Bot 人名或头像混入） -->
                <div v-if="twoTierDemo && props.workbench !== undefined" class="mb-host__tier1">
                    <component :is="props.workbench.auxiliaryHeader" :entries="auxiliaryEntries" :labels="auxLabels" />
                </div>

                <!-- 第二层：对话视图自己的头（含当前微抬名牌 + 高频 Bot 小头像快切 + 分区浮片 + 新建/更多） -->
                <div
                    v-if="props.workbench !== undefined"
                    class="mb-host__panel-head"
                    :style="{'--workbench-panel-head-height': twoTierDemo ? '34px' : '46px'}"
                >
                    <component
                        :is="props.workbench.panelHead"
                        panel-id="auxiliarybar"
                        :label="english ? 'Chat' : '对话'"
                        :tabs="[{id: 'view:nbook.agent.conversation', label: english ? 'Chat' : '对话', icon: 'i-lucide-messages-square'}]"
                        active="view:nbook.agent.conversation"
                        more-label="更多"
                        title-only
                        :view-head="{key: 'chat-head', popup: {expanded: rosterOpen}, align: 'start'}"
                        @activate="rosterOpen = !rosterOpen"
                        @head-slots="(slots: ViewHeadSlots) => (headSlots = slots)"
                    />
                </div>

                <div class="mb-host__chat-body">
                    <AgentConversationView
                        :key="`dock:${activeBotKey}:${activeSessionId}`"
                        class="h-full w-full"
                        :ctx="conversationCtx"
                        :services="services"
                        :registry="registry"
                        :renderers="props.renderers"
                        head-align="start"
                        :head-targets="dockedHeadTargets"
                        :host-menu="hostMenu"
                        @host-menu="onHostMenu"
                        @action="onAction"
                    >
                        <template #head-after>
                            <BotFaceSwitch
                                :model-value="activeFace"
                                :options="faces"
                                :label="t('conversation.delegates.switch')"
                                :host-el="headAfterSlot"
                                @update:model-value="(v) => (activeFace = v as 'chat' | 'delegates' | 'files')"
                            />
                        </template>
                    </AgentConversationView>

                    <Teleport v-if="headTitleSlot !== null" :to="headTitleSlot">
                        <span v-if="showNameplateWaiting" class="mb-host__waiting" aria-hidden="true" data-messages-waiting>{{ waitingTotal }}</span>
                        <span class="mb-host__chevron i-lucide-chevron-down" :class="{'is-open': rosterOpen}" aria-hidden="true" />
                    </Teleport>
                    <Teleport v-if="headAfterSlot !== null" :to="headAfterSlot">
                        <BotQuickSwitch
                            class="mb-host__quick-switch"
                            :contacts="allContacts"
                            :current-key="activeBotKey"
                            :include-current="false"
                            :host-el="headAfterSlot"
                            :container-width="railWidth"
                            :label="t('conversation.messages.quickSwitch')"
                            @select="openContact"
                            @update:limit="(limit: number) => (quickSwitchLimit = limit)"
                        />
                    </Teleport>
                    <Teleport v-if="headEndSlot !== null" :to="headEndSlot">
                        <Tooltip :text="t('conversation.messages.newChat')" side="bottom">
                            <IconButton class="mb-host__new" size="xs" icon-class="i-lucide-plus" :aria-label="t('conversation.messages.newChat')" data-messages-new-chat @click="onTree(activeBotKey, {type: 'chat.create'})" />
                        </Tooltip>
                    </Teleport>
                </div>

                <!-- 点当前名牌展开的完整三层名单浮层 -->
                <Popover
                    :open="rosterOpen && headAnchor !== null"
                    :anchor="headAnchor"
                    side="bottom"
                    align="start"
                    :side-offset="6"
                    :label="t('conversation.messages.floatSidebarTitle')"
                    content-class="mb-host__roster-popover"
                    @update:open="(open: boolean) => (rosterOpen = open)"
                >
                    <AgentMessagesList
                        v-model:bot-query="botQuery"
                        :sections="sections"
                        :selected-contact="activeBotKey"
                        :selected-session="activeSessionId"
                        :add-bot="addBotState"
                        :now="NOW"
                        @open-contact="openContact"
                        @tree="onTree"
                        @add-bot-open="(open) => (addBotOpen = open)"
                        @add-bot="() => (addBotOpen = false)"
                    />
                </Popover>
            </section>
        </div>

        <!-- 独立浮窗态：QQ 式双栏暖纸沟通浮窗（840×620 宽双栏 / 560×600 窄自动单栏） -->
        <div v-if="isFloating" class="mb-host__float-layer" data-demo-float-layer>
            <div
                class="mb-host__float-window"
                :style="{width: `${floatWidth}px`, height: floatWidth < 640 ? '600px' : '620px'}"
                role="dialog"
                :aria-label="t('conversation.messages.floatSidebarTitle')"
                data-demo-float-window
            >
                <BotFloatShell
                    v-model:drawer-open="floatDrawerOpen"
                    :sidebar-title="t('conversation.messages.floatSidebarTitle')"
                    :open-roster-label="t('conversation.messages.openRoster')"
                    :close-roster-label="t('conversation.messages.closeRoster')"
                    :waiting-others="otherBotWaiting"
                    :container-width="floatWidth"
                    dockable
                    :dock-label="t('conversation.messages.dockToRight')"
                    @dock="dockBack"
                >
                    <template #sidebar>
                        <AgentMessagesList
                            v-model:bot-query="botQuery"
                            :sections="sections"
                            :selected-contact="activeBotKey"
                            :selected-session="activeSessionId"
                            :add-bot="addBotState"
                            :now="NOW"
                            @open-contact="openContact"
                            @tree="onTree"
                            @add-bot-open="(open) => (addBotOpen = open)"
                            @add-bot="() => (addBotOpen = false)"
                        />
                    </template>
                    <AgentConversationView
                        :key="`float:${activeBotKey}:${activeSessionId}`"
                        class="h-full w-full"
                        :ctx="conversationCtx"
                        :services="services"
                        :registry="registry"
                        :renderers="props.renderers"
                        head-align="start"
                        head-window-drag
                        @action="onAction"
                    >
                        <template #head-after>
                            <BotFaceSwitch
                                :model-value="activeFace"
                                :options="faces"
                                :label="t('conversation.delegates.switch')"
                                @update:model-value="(v) => (activeFace = v as 'chat' | 'delegates' | 'files')"
                            />
                        </template>
                    </AgentConversationView>
                </BotFloatShell>
            </div>
        </div>
    </div>
</template>

<style scoped>
.mb-host {
    position: relative;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--shell-ground, var(--bg-main));
    color: var(--text-main);
}

.mb-host__workbench {
    display: flex;
    gap: 8px;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 8px;
}

.mb-host__binder {
    display: flex;
    flex: 0 0 216px;
    flex-direction: column;
    min-height: 0;
    padding: 12px 10px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 72%, transparent);
    border-radius: 12px;
    background: var(--bg-sidebar);
}

.mb-host__binder-head {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 4px 6px 10px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.mb-host__binder-ico {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.mb-host__binder-list {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    gap: 3px;
}

.mb-host__chapter {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 7px 8px;
    border-radius: 8px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.mb-host__chapter > span:first-child {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.mb-host__chapter.is-active {
    background: color-mix(in srgb, var(--bg-hover) 85%, var(--bg-sidebar));
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.mb-host__controls {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 10px;
    border-top: var(--border-w, 1px) solid var(--divider);
}

.mb-host__demo-btn {
    height: 30px;
    padding: 0 10px;
    border: var(--border-w, 1px) solid var(--border-color);
    border-radius: 8px;
    background: var(--panel-surface);
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.mb-host__demo-btn:hover {
    background: var(--bg-hover);
}

.mb-host__editor {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 78%, transparent);
    border-radius: 12px;
    background: var(--panel-surface);
}

.mb-host__editor-head {
    display: flex;
    flex: 0 0 42px;
    align-items: center;
    justify-content: space-between;
    padding: 0 16px;
    border-bottom: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 65%, transparent);
    background: color-mix(in srgb, var(--bg-subtle) 45%, var(--panel-surface));
}

.mb-host__editor-tab {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.mb-host__editor-meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.mb-host__paper {
    flex: 1 1 0;
    max-width: 680px;
    padding: 36px 40px;
    overflow: auto;
    font-family: var(--font-prose, var(--font-display));
}

.mb-host__prose-title {
    margin: 0 0 20px;
    color: var(--text-main);
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.04em;
}

.mb-host__prose {
    margin: 0 0 16px;
    color: var(--text-main);
    font-size: 15px;
    line-height: 1.9;
    text-indent: 2em;
}

.mb-host__rail {
    position: relative;
    display: flex;
    flex: 0 0 auto;
    flex-direction: column;
    min-height: 0;
    overflow: hidden;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: 12px;
    background: var(--panel-surface);
    box-shadow: var(--shell-island-shadow, 0 1px 3px color-mix(in srgb, var(--shadow-color) 7%, transparent));
}

.mb-host__tier1 {
    flex: 0 0 36px;
    height: 36px;
}

.mb-host__panel-head {
    flex: 0 0 auto;
}

.mb-host__chat-body {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
}

.mb-host__quick-switch {
    order: -2;
    padding-inline-end: 2px;
}

.mb-host__new {
    order: -1;
}

.mb-host__waiting {
    order: 10;
    flex-shrink: 0;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 10px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: center;
}

.mb-host__chevron {
    order: 11;
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.mb-host__chevron.is-open {
    transform: rotate(180deg);
}

/* 独立浮窗覆盖在工作台稿纸画布之上，呈现真实的 QQ 式双栏独立沟通浮窗层次。 */
.mb-host__float-layer {
    position: absolute;
    inset: 0;
    z-index: 30;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
    pointer-events: none;
}

.mb-host__float-window {
    max-width: calc(100% - 16px);
    max-height: calc(100% - 16px);
    overflow: hidden;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--text-main) 12%, transparent);
    border-radius: var(--radius-window, 14px);
    background: var(--panel-surface);
    box-shadow: var(--elevation-dialog);
    pointer-events: auto;
}

:root[data-nb-appearance="dark"] .mb-host__float-window {
    border-color: color-mix(in srgb, var(--text-main) 14%, transparent);
}
</style>

<style>
.mb-host__roster-popover {
    width: min(320px, calc(100vw - 24px));
    height: 460px;
    padding: 0;
    border-radius: var(--radius-dialog, 14px);
    overflow: hidden;
}

/* 与 MessagesHost 同样的几条：分区推到右边，细线挪到分区之后；名牌头像与快切头像同一档圆角。 */
.mb-host [data-panel-head-after] {
    flex: 1 1 auto;
    min-width: 0;
}

.mb-host [data-panel-head-after] [data-delegates-switch] {
    margin-left: auto;
}

.mb-host [data-panel-head-after] .acv-head__sep {
    order: 1;
    height: 14px;
}

.mb-host [data-panel-head]:has([data-bot-quick-switch]) [data-header-avatar] {
    border-radius: 6px;
}
</style>
