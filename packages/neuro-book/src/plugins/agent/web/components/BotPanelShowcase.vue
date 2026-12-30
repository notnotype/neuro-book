<script setup lang="ts">
/**
 * 完整 Bot 面板整体大画布验收视图（同名 .md）：
 * 把左侧三层可展开 Bot 名单、面板头“星璃 | 聊天 / 委托单 / 记忆与文件”、中间真实对话流与 3 路派活批活条、
 * 副聊天 35px 极轻标题流、委托单、记忆与文件页、底部派活汇总条与展开态批准卡 / 提问卡装在同一块整屏画布里。
 * 全部挂载真实产品组件，供 Component Lab 与 `nbdev` 直嵌评审板整块点测。
 */
import {computed, onScopeDispose, provide, ref, shallowRef, watch} from "vue";
import {Button} from "@notnotype/nb-ui/components";
import {
    createAgentContext,
    createAgentViewRegistry,
    formatListTime,
    type AgentConversationContext,
    type AgentConversationServices,
    type AgentDelegatesAction,
    type AgentDelegatesView,
    type AgentDelegateView,
    type AgentViewAction,
    type AgentWorkTrayView,
    type AgentWorkView,
    type MessageView,
    type MessagesAddBot,
    type MessagesContactSection,
    type MessagesTreeAction,
    type PendingInputView,
    type ToolCallView,
} from "@notnotype/nb-agent-ui";
import {
    AgentConversationView,
    AgentDelegates,
    AgentMessagesList,
    builtinContributions,
    type AgentViewRenderers,
} from "@notnotype/nb-agent-ui/vue";

import {AGENT_MODE_NAMES} from "../../shared/permissions";
import type {TreeItem} from "../../shared/subagents";
import {createBotFiles} from "../bot-files";
import type {BotFiles, BotFilesAction, BotFilesDeps} from "../bot-files";
import type {OwnerProvider} from "../owner-providers";
import {APPROVAL_OPTIONS} from "../session-settings";
import {subagentContribution} from "../subagent-renderers";
import {subagentStoreKey, toolActionKey, toolActionOf, type SubagentStore} from "../subagent-store";
import type {SubchatBarView} from "../subchat-bar";
import {useAgentPageText} from "../text";
import BotFaceSwitch, {type BotFaceOption} from "./BotFaceSwitch.vue";
import BotFilesPane from "./BotFilesPane.vue";
import SubagentBatchCard from "./SubagentBatchCard.vue";
import SubagentCard from "./SubagentCard.vue";
import SubchatBar from "./SubchatBar.vue";
import {useShowcaseConversation} from "./showcase-conversation";
import {createMemoryFiles} from "./showcase-files";
import {
    APPROVAL_LONG_DIFF,
    APPROVAL_THIRD_PARTY,
    AVATAR_AYAN,
    AVATAR_LYRA,
    AVATAR_NOVA,
    AVATAR_XIAOMAN,
    botFileSamples,
    DELEGATE_STEPS,
    LOOKUP_CALLS,
    NOW,
    QUESTION_ENDING,
    RUNTIME,
    triggerMenu,
} from "./showcase-samples";

export type BotPanelShowcaseScene = "approval" | "approval-third-party" | "question" | "running" | "files" | "files-empty" | "subchat";

const props = withDefaults(defineProps<{
    scene?: BotPanelShowcaseScene;
    renderers?: AgentViewRenderers;
}>(), {
    scene: "approval",
    renderers: undefined,
});

const t = useAgentPageText();

// ─── 注册表与子代理存储（供真实 SubagentBatchCard 渲染 3 路派活条） ──────────

const registry = createAgentViewRegistry([
    ...builtinContributions,
    subagentContribution({card: SubagentCard, batch: SubagentBatchCard}),
]);

/** 每场聊天各一份输入框：换聊天时没发出去的字、排队的话都留在原来那场。 */
const newConversation = () => useShowcaseConversation({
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
        recall: ["把第 41 章结尾的“四日未眠”改成“三日未眠”。"],
        draft: {text: "", version: 0},
    }),
});
const mainConversation = newConversation();
const subConversation = newConversation();

const services: AgentConversationServices = {
    resolveTriggerMenu: triggerMenu,
    resolveAttachmentUrl: (target) => mainConversation.attachmentUrl(target) ?? subConversation.attachmentUrl(target),
};

// ─── 场景交互状态 ──────────────────────────────────────────────────────────

const sidebarOpen = ref(true);
const botQuery = ref("");
const activeFace = ref<"chat" | "delegates" | "files">("chat");
const activeSessionId = ref("session-lyra-main");
const subchatTitle = ref("第二卷时间线核对");
const selectedDelegateId = ref<string | null>(null);
const addBotOpen = ref(false);
const actionNotice = ref<string | null>(null);
/** 盖着一页时的短提示：输入框上面那条被盖住了，几秒后自己收起。 */
const coverNotice = ref<string | null>(null);
const resetSeq = ref(0);

const lyraTreeOpen = ref(true);
const lyraMainWorksOpen = ref(true);
const otherTreeOpen = ref<Record<string, boolean>>({});
const extraLyraChats = shallowRef<readonly {readonly sessionId: string; readonly title: string; readonly at: number}[]>([]);
const pendingItems = shallowRef<PendingInputView[]>([]);

// ─── 记忆与文件：真实的 createBotFiles，磁盘换成内存 ─────────────────────────

const NOTICE_MS = 2_400;
const timers = new Set<ReturnType<typeof setTimeout>>();
function later(run: () => void): () => void {
    const timer = setTimeout(() => {
        timers.delete(timer);
        run();
    }, NOTICE_MS);
    timers.add(timer);
    return () => {
        clearTimeout(timer);
        timers.delete(timer);
    };
}
let clearNotice = (): void => undefined;
function flash(text: string): void {
    clearNotice();
    coverNotice.value = text;
    clearNotice = later(() => {
        coverNotice.value = null;
    });
}

const filesProvider = {
    contacts: ref([{id: "lyra", name: "星璃", avatar: AVATAR_LYRA}]),
    files: () => ({persona: "bots://lyra/persona.md", memory: "bots://lyra", memories: "bots://lyra/memory"}),
    reminders: () => [],
} as unknown as OwnerProvider;
const filesHost: BotFilesDeps["host"] = {sessionId: activeSessionId, owner: ref({plugin: "nbook.bots", id: "lyra"})} as unknown as BotFilesDeps["host"];

function newBotFiles(scene: BotPanelShowcaseScene): BotFiles {
    return createBotFiles({
        host: filesHost,
        providerOf: () => filesProvider,
        files: createMemoryFiles(botFileSamples(scene === "files-empty"), () => NOW),
        t,
        locale: () => "zh-CN",
        now: () => NOW,
        later,
        openFile: (file, address) => {
            flash(file === "memory" ? "真机里会在资源管理器定位到这位 Bot 的目录" : `真机里会在主编辑器打开 ${address.split("/").at(-1) ?? address}`);
        },
    });
}
const botFiles = shallowRef<BotFiles>(newBotFiles(props.scene));
const botFilesView = computed(() => botFiles.value.view.value);
onScopeDispose(() => {
    botFiles.value.dispose();
    for (const timer of timers) clearTimeout(timer);
});

function initForScene(scene: BotPanelShowcaseScene): void {
    const files = scene === "files" || scene === "files-empty";
    botFiles.value.dispose();
    botFiles.value = newBotFiles(scene);
    if (files) botFiles.value.show();
    activeFace.value = files ? "files" : "chat";
    activeSessionId.value = scene === "subchat" ? "session-lyra-sub1" : "session-lyra-main";
    subchatTitle.value = "第二卷时间线核对";
    selectedDelegateId.value = null;
    addBotOpen.value = false;
    actionNotice.value = null;
    coverNotice.value = null;
    lyraTreeOpen.value = true;
    lyraMainWorksOpen.value = true;
    extraLyraChats.value = [];
    mainConversation.reset(scene === "running" ? {status: "running", phase: "等子代理回来", startedAt: NOW - 102_000} : {status: "idle", phase: ""});
    subConversation.reset({status: "idle", phase: ""});
    if (scene === "approval") {
        pendingItems.value = [APPROVAL_LONG_DIFF];
    } else if (scene === "approval-third-party") {
        pendingItems.value = [APPROVAL_THIRD_PARTY];
    } else if (scene === "question") {
        pendingItems.value = [QUESTION_ENDING];
    } else {
        pendingItems.value = [];
    }
    resetSeq.value += 1;
}

watch(() => props.scene, (next) => {
    initForScene(next);
}, {immediate: true});

const isRunningScene = computed(() => props.scene === "running");

// ─── 子代理树与批活工具调用（真实注入 SubagentBatchCard） ────────────────────

const subagentTree = computed<ReadonlyMap<string, TreeItem>>(() => {
    const items: TreeItem[] = [
        {
            id: "sub-place",
            parent: "session-lyra-main",
            callId: "tc-spawn-1",
            invocation: "inv-place",
            forked: false,
            profile: "nbook.agent.adhoc",
            name: "核对第 42 章霜渡地名",
            profileIcon: "i-lucide-map-pin",
            state: isRunningScene.value ? "running" : "idle",
            ...(isRunningScene.value
                ? {runId: "r-place", runInvocation: "inv-place", tools: 4, startedAt: NOW - 46_000, step: {tool: "nbook.agent.read", target: "projects://starflaw/正文/第07章_渡口.md"}, runs: []}
                : {runs: [{runId: "r-place", reason: "completed", endedAt: NOW - 52_000}]}),
        },
        {
            id: "sub-foreshadow",
            parent: "session-lyra-main",
            callId: "tc-spawn-2",
            invocation: "inv-foreshadow",
            forked: false,
            profile: "nbook.agent.adhoc",
            name: "检索第一卷炉灰伏笔",
            profileIcon: "i-lucide-search",
            state: "running",
            runId: "r-foreshadow",
            runInvocation: "inv-foreshadow",
            tools: 6,
            startedAt: NOW - 102_000,
            step: {tool: "nbook.agent.read", target: "projects://starflaw/正文/第14章_灰烬.md"},
            runs: [],
        },
        {
            id: "sub-voice",
            parent: "session-lyra-main",
            callId: "tc-spawn-3",
            invocation: "inv-voice",
            forked: false,
            profile: "nbook.agent.adhoc",
            name: "整理沈砚对白口吻",
            profileIcon: "i-lucide-feather",
            state: "idle",
            runs: [{runId: "r-voice", reason: "completed", endedAt: NOW - 90_000}],
        },
    ];
    return new Map(items.map((item) => [item.id, item]));
});

const subagentData = shallowRef({sessionId: "session-lyra-main", tree: subagentTree.value, jobs: new Map()});
watch(subagentTree, (tree) => {
    subagentData.value = {sessionId: "session-lyra-main", tree, jobs: new Map()};
});

const subagentStore: SubagentStore = {
    data: subagentData,
    now: ref(NOW),
    tail: async () => null,
    status: async () => null,
    kill: async () => undefined,
    stopRun: async () => undefined,
    runResult: async () => null,
};

provide(subagentStoreKey, subagentStore);
provide(toolActionKey, (tool, toolId) => toolActionOf(registry, tool, toolId));

// ─── 主聊天与副聊天消息流 ──────────────────────────────────────────────────

const batchToolCalls = computed<ToolCallView[]>(() => [
    {
        id: "tc-spawn-1",
        name: "agent_spawn",
        status: "success",
        invocation: "inv-place",
        args: {name: "核对第 42 章霜渡地名", prompt: "检索第一卷关于北岸渡口的地名写法"},
        result: {
            text: isRunningScene.value ? "仍在后台核对" : "第一卷均作“断霜津”，第 42 章误写为“霜渡”。",
            truncated: false,
            details: {
                sessionId: "sub-place",
                runId: "r-place",
                jobId: "job-place",
                async: true,
                status: isRunningScene.value ? "running" : "completed",
                line: isRunningScene.value ? "" : "第一卷统一作“断霜津”，第 42 章有 2 处误作“霜渡”。",
            },
        },
    },
    {
        id: "tc-spawn-2",
        name: "agent_spawn",
        status: "success",
        invocation: "inv-foreshadow",
        args: {name: "检索第一卷炉灰伏笔", prompt: "对照第 14 章银簪与炉灰描写"},
        result: {
            text: "正在检索第一卷第 14 章",
            truncated: false,
            details: {
                sessionId: "sub-foreshadow",
                runId: "r-foreshadow",
                jobId: "job-foreshadow",
                async: true,
                status: "running",
                line: "",
            },
        },
    },
    {
        id: "tc-spawn-3",
        name: "agent_spawn",
        status: "success",
        invocation: "inv-voice",
        args: {name: "整理沈砚对白口吻", prompt: "提炼沈砚前四十章的句长与动作习惯"},
        result: {
            text: "已整理 6 条口吻准则",
            truncated: false,
            details: {
                sessionId: "sub-voice",
                runId: "r-voice",
                jobId: "job-voice",
                async: true,
                status: "completed",
                line: "已整理 6 条口吻准则，建议删去直白心理抒情并压短台词。",
            },
        },
    },
]);

const mainMessages = computed<MessageView[]>(() => {
    const replyText = props.scene === "approval"
        ? "地名与口吻两路核查已经回来了：**第一卷统一写作“断霜津”**，沈砚对白也更适合收紧到动作和短句。我按这两条把《第42章_残炉.md》的 6 处段落改好了，清样放在下面等你点头。"
        : props.scene === "approval-third-party"
            ? "本地资料里只记了断霜津的轮廓，想顺便去你的外部资料库检索一下“铜铃三声”那组旧草稿。这一步要调第三方插件，完整工具名和参数已经列在下面。"
            : props.scene === "question"
                ? "中段六处已经压紧，地名也统一成“断霜津”了。落笔收尾前想先定一下第 42 章最后一段的去向，你选一个方向我就接着写。"
                : "已经分三路并行查第一卷地名、炉灰伏笔和沈砚口吻。口吻准则刚出结果，另外两路还在读正文，进度在下面这条里实时更新。";
    return [
        {
            kind: "user",
            id: "m-u1",
            timestamp: NOW - 4 * 60_000,
            intent: "normal",
            blocks: [{kind: "text", text: "第 42 章《残炉》总觉得霜渡那段太直白了，先帮我核一下第一卷地名、炉灰伏笔和沈砚口吻，顺手把中段改紧。"}],
            contentOmitted: false,
        },
        {
            kind: "assistant",
            id: "m-a0",
            timestamp: NOW - 220_000,
            status: "done",
            text: "",
            thinking: "先看清第 42 章现稿里地名出现了几处，再决定要不要翻第一卷。地名、伏笔、口吻三件事互不依赖，可以分开查。",
            model: "claude-sonnet-4-5",
            toolCalls: [...LOOKUP_CALLS],
            contentOmitted: false,
        },
        {
            kind: "assistant",
            id: "m-a1",
            timestamp: NOW - 3 * 60_000,
            status: "done",
            text: "",
            thinking: "",
            model: "claude-sonnet-4-5",
            toolCalls: batchToolCalls.value,
            contentOmitted: false,
        },
        {
            kind: "assistant",
            id: "m-a2",
            timestamp: NOW - 2 * 60_000,
            status: "done",
            text: replyText,
            thinking: "",
            model: "claude-sonnet-4-5",
            usage: {input: 14200, output: 680, cacheRead: 11800, cacheWrite: 0, cost: 0.0086},
            toolCalls: [],
            contentOmitted: false,
        },
        ...mainConversation.sent.value,
    ];
});

const subchatMessages = computed<MessageView[]>(() => [
    {
        kind: "user",
        id: "sm-u1",
        timestamp: NOW - 24 * 60_000,
        intent: "normal",
        blocks: [{kind: "text", text: "帮我单独拉一条时间线：第 38 章下雪到第 42 章过断霜津，中间到底隔了几天？"}],
        contentOmitted: false,
    },
    {
        kind: "assistant",
        id: "sm-a1",
        timestamp: NOW - 19 * 60_000,
        status: "done",
        text: "按现稿逐章顺下来，中间正好隔了 **三天两夜**：\n\n1. **第 38 章亥时**：北岸初雪，沈砚押下半枚星玦。\n2. **第 40 章午后**：陆霜带着半册旧账在药铺会合，雪转冻雨。\n3. **第 42 章子时前**：残炉炭熄，渡船停运，两人准备改走上游废弃纤道。\n\n第 41 章结尾写了一句“四日未眠”，和上面的三天两夜差了一天，要不要顺手改成“三日未眠”？",
        thinking: "",
        model: "claude-sonnet-4-5",
        usage: {input: 9600, output: 420, cacheRead: 7800, cacheWrite: 0, cost: 0.0054},
        toolCalls: [],
        contentOmitted: false,
    },
    ...subConversation.sent.value,
]);

// ─── 派出去的活与委托单视图 ────────────────────────────────────────────────

const workItems = computed<AgentWorkView[]>(() => [
    {
        id: "sub-place",
        title: "核对第 42 章霜渡地名",
        state: isRunningScene.value ? "run" : "wait",
        line: isRunningScene.value ? "正在读《第07章_渡口.md》" : "发现第 7 章有 1 处旧注，等你确认是否同步改为“断霜津”",
        time: isRunningScene.value ? "0:46" : formatListTime(NOW - 60_000, NOW, "zh-CN"),
    },
    {
        id: "sub-foreshadow",
        title: "检索第一卷炉灰伏笔",
        state: "run",
        line: "正在读《第14章_灰烬.md》",
        time: "1:42",
    },
    {
        id: "sub-voice",
        title: "整理沈砚对白口吻",
        state: "done",
        line: "已整理 6 条口吻准则，建议删去直白抒情并压短台词",
        time: formatListTime(NOW - 2 * 60_000, NOW, "zh-CN"),
    },
]);

const workTray = computed<AgentWorkTrayView | null>(() => (activeSessionId.value === "session-lyra-main"
    ? {works: workItems.value, dismissed: false, open: false, detail: null}
    : null));

const delegateWorks = computed<AgentDelegateView[]>(() => workItems.value.map((work) => ({
    ...work,
    chat: {sessionId: "session-lyra-main", title: "主聊天"},
})));

const delegatesView = computed<AgentDelegatesView>(() => {
    const id = selectedDelegateId.value;
    const hit = id === null ? null : delegateWorks.value.find((item) => item.id === id) ?? null;
    return {
        state: {kind: "ready"},
        works: delegateWorks.value,
        detail: hit === null
            ? null
            : {
                id: hit.id,
                steps: DELEGATE_STEPS[hit.id] ?? [],
                result: hit.state === "done" ? (DELEGATE_STEPS[hit.id]?.at(-1)?.text ?? null) : null,
                actions: {stop: hit.state === "run", again: hit.state === "done" ? "continue" : null, viewInSessions: false, openSession: true},
                busy: false,
                problem: null,
                asks: [],
            },
    };
});

// ─── 左侧三层名单（4 位 Bot，星璃展开到第 3 层） ────────────────────────────

const sections = computed<MessagesContactSection[]>(() => [{
    key: "nbook.bots",
    state: {kind: "ready"},
    contacts: [
        {
            key: "nbook.bots/lyra",
            name: "星璃",
            avatar: AVATAR_LYRA,
            unread: 0,
            activity: pendingItems.value.length > 0 ? "waiting" : "running",
            status: pendingItems.value.length > 0
                ? {kind: "waiting", text: props.scene === "question" ? "等你挑结尾方向" : "等你批准改稿"}
                : {kind: "running", text: isRunningScene.value ? "在做 2 件事" : "在做 1 件事"},
            last: {text: "清样放在下面等你点头。", at: NOW - 2 * 60_000},
            pinnedAt: NOW,
            tree: {
                open: lyraTreeOpen.value,
                state: {kind: "ready"},
                creating: false,
                problem: null,
                files: null,
                chats: [
                    {
                        sessionId: "session-lyra-main",
                        main: true,
                        title: "主聊天",
                        at: NOW - 2 * 60_000,
                        unread: 0,
                        activity: pendingItems.value.length > 0 ? "waiting" : "running",
                        unavailable: null,
                        open: lyraMainWorksOpen.value,
                        works: workItems.value,
                    },
                    {
                        sessionId: "session-lyra-sub1",
                        main: false,
                        title: subchatTitle.value,
                        at: NOW - 19 * 60_000,
                        unread: activeSessionId.value === "session-lyra-sub1" ? 0 : 1,
                        activity: "idle",
                        unavailable: null,
                        open: false,
                        works: [],
                    },
                    {
                        sessionId: "session-lyra-sub2",
                        main: false,
                        title: "第 42 章打斗口吻拆解",
                        at: NOW - 2 * 3_600_000,
                        unread: 0,
                        activity: "idle",
                        unavailable: null,
                        open: false,
                        works: [],
                    },
                    ...extraLyraChats.value.map((item) => ({
                        sessionId: item.sessionId,
                        main: false,
                        title: item.title,
                        at: item.at,
                        unread: 0,
                        activity: "idle" as const,
                        unavailable: null,
                        open: false,
                        works: [],
                    })),
                ],
            },
        },
        {
            key: "nbook.bots/ayan",
            name: "阿砚",
            avatar: AVATAR_AYAN,
            unread: 0,
            activity: "running",
            status: {kind: "running", text: "在做 1 件事"},
            last: {text: "正在按你的批注核对北岸渡口的时间线。", at: NOW - 12 * 60_000},
            tree: {
                open: otherTreeOpen.value["nbook.bots/ayan"] === true,
                state: {kind: "ready"},
                creating: false,
                problem: null,
                files: null,
                chats: [
                    {sessionId: "session-ayan-main", main: true, title: "主聊天", at: NOW - 12 * 60_000, unread: 0, activity: "running", unavailable: null, open: false, works: []},
                ],
            },
        },
        {
            key: "nbook.bots/xiaoman",
            name: "小满",
            avatar: AVATAR_XIAOMAN,
            unread: 2,
            activity: "idle",
            last: {text: "这周新书榜前二十里，慢热日常类多了四本。", at: NOW - 48 * 60_000},
            tree: {
                open: otherTreeOpen.value["nbook.bots/xiaoman"] === true,
                state: {kind: "ready"},
                creating: false,
                problem: null,
                files: null,
                chats: [
                    {sessionId: "session-xiaoman-main", main: true, title: "主聊天", at: NOW - 48 * 60_000, unread: 2, activity: "idle", unavailable: null, open: false, works: []},
                ],
            },
        },
        {
            key: "nbook.bots/nova",
            name: "新星",
            avatar: AVATAR_NOVA,
            unread: 0,
            activity: "idle",
            last: {text: "第二卷大纲三幕转折草稿已经放进记忆了。", at: NOW - 5 * 3_600_000},
            tree: {
                open: otherTreeOpen.value["nbook.bots/nova"] === true,
                state: {kind: "ready"},
                creating: false,
                problem: null,
                files: null,
                chats: [
                    {sessionId: "session-nova-main", main: true, title: "主聊天", at: NOW - 5 * 3_600_000, unread: 0, activity: "idle", unavailable: null, open: false, works: []},
                ],
            },
        },
    ],
}]);

const addBotState = computed<MessagesAddBot>(() => ({
    open: addBotOpen.value,
    presets: {kind: "ready", items: [{id: "default", name: "通用助手"}, {id: "researcher", name: "资料员"}, {id: "editor", name: "审稿人"}]},
    creating: null,
    problem: null,
}));

// ─── 面板头切换、记忆文件与副聊天条 ────────────────────────────────────────

const faces = computed<readonly BotFaceOption[]>(() => [
    {value: "chat", label: t("conversation.delegates.chat"), iconClass: "i-lucide-message-square"},
    {value: "delegates", label: t("conversation.delegates.delegates"), iconClass: "i-lucide-clipboard-list", ...(pendingItems.value.length > 0 ? {count: pendingItems.value.length} : {})},
    {value: "files", label: t("conversation.delegates.files"), title: t("conversation.delegates.filesTitle"), iconClass: "i-lucide-book-open", attention: botFiles.value.attention.value},
]);

const subchatView = computed<SubchatBarView | null>(() => (activeSessionId.value === "session-lyra-sub1"
    ? {
        sessionId: "session-lyra-sub1",
        botName: "星璃",
        mainSessionId: "session-lyra-main",
        title: subchatTitle.value,
        canRename: true,
        problem: null,
    }
    : null));

// ─── 对话视图 ctx ──────────────────────────────────────────────────────────

const conversationCtx = computed<AgentConversationContext>(() => {
    const isSubchat = activeSessionId.value === "session-lyra-sub1";
    const conversation = isSubchat ? subConversation : mainConversation;
    const activePending = isSubchat ? [] : pendingItems.value;
    return createAgentContext({
        session: {
            id: activeSessionId.value,
            title: "星璃",
            summary: isSubchat ? subchatTitle.value : "长篇统筹与润色搭档",
            profileName: "星璃",
            profileIcon: "i-lucide-sparkles",
            avatar: AVATAR_LYRA,
            identity: {name: "星璃", avatar: AVATAR_LYRA},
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
            commands: ["compact", "model", "plan", "mode", "reload", "clear"],
        },
        run: conversation.run.value,
        messages: isSubchat ? subchatMessages.value : mainMessages.value,
        pendingInputs: activePending,
        dockState: {collapsed: false, index: 0, wizard: {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}}},
        activeCalls: isRunningScene.value ? ["inv-place", "inv-foreshadow"] : ["inv-foreshadow"],
        composer: conversation.composer.value,
        panels: {
            contextInspection: {
                state: "ready",
                estimated: 28_400,
                window: 200_000,
                threshold: 160_000,
                areas: [{key: "system", tokens: 5_200}, {key: "tools", tokens: 6_900}, {key: "opening", tokens: 3_100}, {key: "history", tokens: 9_800}, {key: "turn", tokens: 3_400}],
                slots: [],
                diagnostics: [],
            },
        },
        usage: {contextTokens: 28_400, contextLimit: 200_000, totalTokens: 64_900, input: 46_200, output: 3_100, cacheRead: 15_600, cacheWrite: 0, cacheHitRate: 0.72, cost: 0.04, currency: "USD"},
        now: NOW,
    });
});

// ─── 真实交互事件处理 ──────────────────────────────────────────────────────

function onAction(action: AgentViewAction): void {
    if (action.type === "input.submit") {
        pendingItems.value = pendingItems.value.filter((item) => item.id !== action.batchKey);
        if (action.resolutions.kind === "approval") {
            const labelMap = {allow: "已批准本次调用", "allow-session": "已在本会话放行", "allow-always": "已加入永久放行规则", deny: "已拒绝本次调用"} as const;
            const noteText = action.resolutions.note ? `（附言：${action.resolutions.note}）` : "";
            actionNotice.value = `${labelMap[action.resolutions.decision]}${noteText}`;
        } else if (action.resolutions.kind === "question") {
            actionNotice.value = `已提交选择：${action.resolutions.answer.text.split("\n")[0] ?? ""}`;
        }
        return;
    }
    if (action.type === "work.show") {
        selectedDelegateId.value = action.id;
        activeFace.value = "delegates";
        return;
    }
    if (action.type === "model.manage") {
        actionNotice.value = "真机里会打开设置的“模型”页";
        return;
    }
    if (action.type === "message.copy") {
        const message = conversationCtx.value.messages.find((item) => item.id === action.messageId);
        if (message?.kind === "assistant") void navigator.clipboard?.writeText(message.text);
        return;
    }
    (activeSessionId.value === "session-lyra-sub1" ? subConversation : mainConversation).handle(action);
}

function onDelegatesAction(action: AgentDelegatesAction): void {
    if (action.type === "work.show") {
        selectedDelegateId.value = action.id;
    } else if (action.type === "delegates.openChat") {
        activeSessionId.value = action.sessionId;
        activeFace.value = "chat";
        selectedDelegateId.value = null;
    }
}

function onFilesAction(action: BotFilesAction): void {
    void botFiles.value.handle(action);
}

function onTreeAction(key: string, action: MessagesTreeAction): void {
    if (action.type === "tree.toggle") {
        if (key === "nbook.bots/lyra") lyraTreeOpen.value = action.open;
        else otherTreeOpen.value = {...otherTreeOpen.value, [key]: action.open};
        return;
    }
    if (action.type === "chat.toggle" && action.sessionId === "session-lyra-main") {
        lyraMainWorksOpen.value = action.open;
        return;
    }
    if (action.type === "chat.open") {
        if (action.sessionId === "session-lyra-main" || action.sessionId === "session-lyra-sub1") {
            activeSessionId.value = action.sessionId;
            activeFace.value = "chat";
        }
        return;
    }
    if (action.type === "chat.create") {
        if (key === "nbook.bots/lyra") {
            const index = extraLyraChats.value.length + 1;
            extraLyraChats.value = [
                ...extraLyraChats.value,
                {sessionId: `session-lyra-new-${index}`, title: `新聊天 ${index}`, at: NOW},
            ];
            lyraTreeOpen.value = true;
            actionNotice.value = `已为星璃新建聊天（新聊天 ${index}）`;
        } else {
            otherTreeOpen.value = {...otherTreeOpen.value, [key]: true};
            actionNotice.value = "已新建聊天";
        }
        return;
    }
    if (action.type === "work.show") {
        selectedDelegateId.value = action.id;
        activeFace.value = "delegates";
    }
}

function onOpenContact(key: string): void {
    if (key === "nbook.bots/lyra") {
        activeSessionId.value = "session-lyra-main";
        activeFace.value = "chat";
    }
}

function showFace(face: string): void {
    if (face === "delegates" || face === "files" || face === "chat") {
        if (face === "files") botFiles.value.show();
        else botFiles.value.hide();
        activeFace.value = face;
        if (face !== "delegates") selectedDelegateId.value = null;
    }
}

function restoreScene(): void {
    initForScene(props.scene);
}
</script>

<template>
    <div class="bp-showcase" data-bot-panel-showcase :data-showcase-scene="props.scene">
        <aside v-show="sidebarOpen" class="bp-showcase__sidebar" aria-label="Bot 名单" data-showcase-sidebar>
            <AgentMessagesList
                v-model:bot-query="botQuery"
                :sections="sections"
                selected-contact="nbook.bots/lyra"
                :selected-session="activeSessionId"
                :add-bot="addBotState"
                :now="NOW"
                @open-contact="onOpenContact"
                @tree="onTreeAction"
                @add-bot-open="(open) => (addBotOpen = open)"
                @add-bot="() => (addBotOpen = false)"
            />
        </aside>

        <main class="bp-showcase__paper" data-showcase-paper>
            <AgentConversationView
                :key="`${props.scene}:${activeSessionId}:${resetSeq}`"
                class="h-full w-full"
                :ctx="conversationCtx"
                :services="services"
                :registry="registry"
                :renderers="props.renderers"
                head-align="start"
                :tray="workTray"
                :covered="activeFace !== 'chat'"
                @action="onAction"
            >
                <template #head-after>
                    <BotFaceSwitch
                        :model-value="activeFace"
                        :options="faces"
                        :label="t('conversation.delegates.switch')"
                        @update:model-value="showFace"
                    />
                </template>
                <template v-if="subchatView !== null" #stream-top>
                    <SubchatBar
                        :view="subchatView"
                        @open-main="activeSessionId = 'session-lyra-main'"
                        @rename="(title) => (subchatTitle = title)"
                    />
                </template>
                <template v-if="actionNotice !== null" #composer-top>
                    <div class="bp-showcase__notice" role="status" data-showcase-notice>
                        <span class="i-lucide-check-circle-2 bp-showcase__notice-ico" aria-hidden="true" />
                        <span class="bp-showcase__notice-text">{{ actionNotice }}</span>
                        <Button size="xs" variant="secondary" data-showcase-restore @click="restoreScene">恢复演示卡片</Button>
                    </div>
                </template>
                <template #cover>
                    <Transition name="bp-cover-fade">
                        <div v-if="activeFace === 'delegates'" class="bp-showcase__cover">
                            <AgentDelegates :view="delegatesView" :renderers="props.renderers" @action="onDelegatesAction" />
                        </div>
                        <div v-else-if="activeFace === 'files'" class="bp-showcase__cover">
                            <BotFilesPane v-if="botFilesView !== null" :view="botFilesView" :renderers="props.renderers" @action="onFilesAction" />
                            <Transition name="bp-cover-fade">
                                <p v-if="coverNotice !== null" class="bp-showcase__toast" role="status">{{ coverNotice }}</p>
                            </Transition>
                        </div>
                    </Transition>
                </template>
            </AgentConversationView>
        </main>
    </div>
</template>

<style scoped>
.bp-showcase {
    --radius-panel: 16px;
    --radius-control: 12px;
    --radius-button-md: 10px;
    --radius-button-sm: 8px;
    --radius-tag: 6px;
    container-type: inline-size;
    display: flex;
    gap: 8px;
    width: 100%;
    height: 100%;
    min-height: 0;
    padding: 8px;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
}

/* 左栏与右纸面构成对称 16px 圆角双岛，中间 8px 案台呼吸缝（P1-4）。 */
.bp-showcase__sidebar {
    display: flex;
    flex: 0 0 268px;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 72%, transparent);
    border-radius: var(--radius-panel);
    background: var(--bg-sidebar);
}

.bp-showcase__paper {
    position: relative;
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

:root[data-nb-appearance="dark"] .bp-showcase__paper {
    border-color: var(--border-color);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--shadow-color) 28%, transparent);
}

.bp-showcase__cover {
    position: absolute;
    inset: 0;
    z-index: 10;
    isolation: isolate;
    background: var(--panel-surface);
}

.bp-showcase__notice {
    display: flex;
    align-items: center;
    gap: 8px;
    margin: 0 12px 6px;
    padding: 6px 10px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 55%, var(--panel-surface));
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.bp-showcase__toast {
    position: absolute;
    bottom: 16px;
    left: 50%;
    z-index: 20;
    max-width: calc(100% - 32px);
    margin: 0;
    padding: 7px 12px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow: var(--shadow-float);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    transform: translateX(-50%);
}

.bp-showcase__notice-ico {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--accent-text);
}

.bp-showcase__notice-text {
    flex: 1 1 0;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bp-cover-fade-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bp-cover-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-dialog-leave);
}

.bp-cover-fade-enter-from,
.bp-cover-fade-leave-to {
    opacity: 0;
}

@container (max-width: 760px) {
    .bp-showcase {
        padding: 6px;
    }

    .bp-showcase__sidebar {
        display: none;
    }
}
</style>
