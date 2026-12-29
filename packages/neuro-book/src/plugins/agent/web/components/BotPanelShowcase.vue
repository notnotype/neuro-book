<script setup lang="ts">
/**
 * 完整 Bot 面板整体大画布验收视图（同名 .md）：
 * 把左侧三层可展开 Bot 名单、面板头“星璃 | 聊天 / 委托单 / 记忆与文件”、中间真实对话流与 3 路派活批活条、
 * 副聊天 35px 极轻标题流、委托单、记忆与文件页、底部派活汇总条与展开态批准卡 / 提问卡装在同一块整屏画布里。
 * 全部挂载真实产品组件，供 Component Lab 与 `nbdev` 直嵌评审板整块点测。
 */
import {computed, provide, ref, shallowRef, watch} from "vue";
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
    type AgentWorkStepView,
    type AgentWorkTrayView,
    type AgentWorkView,
    type MessageView,
    type MessagesAddBot,
    type MessagesContactSection,
    type MessagesTreeAction,
    type PendingApprovalView,
    type PendingInputView,
    type PendingQuestionsView,
    type ToolCallView,
} from "@notnotype/nb-agent-ui";
import {
    AgentConversationView,
    AgentDelegates,
    AgentMessagesList,
    builtinContributions,
    type AgentViewRenderers,
} from "@notnotype/nb-agent-ui/vue";

import type {TreeItem} from "../../shared/subagents";
import type {BotFileEntry, BotFilesView} from "../bot-files";
import {subagentContribution} from "../subagent-renderers";
import {subagentStoreKey, toolActionKey, toolActionOf, type SubagentStore} from "../subagent-store";
import type {SubchatBarView} from "../subchat-bar";
import {useAgentPageText} from "../text";
import BotFaceSwitch, {type BotFaceOption} from "./BotFaceSwitch.vue";
import BotFilesPane from "./BotFilesPane.vue";
import SubagentBatchCard from "./SubagentBatchCard.vue";
import SubagentCard from "./SubagentCard.vue";
import SubchatBar from "./SubchatBar.vue";

export type BotPanelShowcaseScene = "approval" | "approval-third-party" | "question" | "running" | "files" | "subchat";

const props = withDefaults(defineProps<{
    scene?: BotPanelShowcaseScene;
    renderers?: AgentViewRenderers;
}>(), {
    scene: "approval",
    renderers: undefined,
});

const t = useAgentPageText();

// ─── 固定本地基准时间与几何矢量徽记（确定性视觉验收，不随宿主时区错位，也不用单字方块凑数） ──

const NOW = new Date(2026, 11, 28, 10, 30, 0).getTime();

function makeEmblem(bg: string, innerSvg: string): string {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" fill="none"><rect width="40" height="40" rx="12" fill="${bg}"/>${innerSvg}</svg>`;
    return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

// 星璃：暖紫宣纸底 + 四角星芒与微光点
const AVATAR_LYRA = makeEmblem(
    "#ece4f4",
    `<path d="M20 8.5L22.7 17.3L31.5 20L22.7 22.7L20 31.5L17.3 22.7L8.5 20L17.3 17.3Z" fill="#5e4282"/><circle cx="29.5" cy="11.5" r="1.8" fill="#8b6db0"/>`,
);
// 阿砚：暖赭宣纸底 + 镂空方印
const AVATAR_AYAN = makeEmblem(
    "#f3e6d8",
    `<rect x="11" y="11" width="18" height="18" rx="4" stroke="#7c4b23" stroke-width="2.2"/><path d="M16 17.5H24M16 22.5H21.5" stroke="#7c4b23" stroke-width="2.2" stroke-linecap="round"/>`,
);
// 小满：竹青宣纸底 + 双叶枝芽
const AVATAR_XIAOMAN = makeEmblem(
    "#e1ede3",
    `<path d="M20 30V16" stroke="#2f6644" stroke-width="2.2" stroke-linecap="round"/><path d="M20 21C14.5 21 12 17.5 12 13C16.5 13 20 15.5 20 21Z" fill="#2f6644"/><path d="M20 18.5C25 18.5 28 15.5 28 11C23.5 11 20 13.5 20 18.5Z" fill="#4f8b63"/>`,
);
// 新星：浅青宣纸底 + 轨道星核
const AVATAR_NOVA = makeEmblem(
    "#e0eaf4",
    `<circle cx="20" cy="20" r="4.2" fill="#2c567d"/><ellipse cx="20" cy="20" rx="11.5" ry="5.5" transform="rotate(-28 20 20)" stroke="#2c567d" stroke-width="1.8"/><circle cx="29.2" cy="14.6" r="1.8" fill="#4f7ea8"/>`,
);

// ─── 写实《星瑕》第 42 章《残炉》清样对比文本（多段，专验展开滚动高度与渐隐） ───

const CHAPTER_BEFORE = [
    "# 第四十二章 残炉",
    "",
    "霜渡北岸的灯火一盏接一盏熄了，只剩码头边半截石碑浸在薄雾里。",
    "他低头看着掌心，觉得心里非常后悔，早知道就不该把半枚星玦留在北岸，如今连累陆霜也陷入险境，一时竟不知该往哪边走。",
    "残炉里的灰还剩半点余温，隔着焦木映在他的眉骨上。",
    "风从破窗灌进来，吹得案头的灯火晃动了一下。沈砚站起身来说：“我们必须天亮前赶到霜渡，否则一切都晚了。”",
    "廊下的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里，传不到对岸。",
    "陆霜把包袱里的半册旧账收进怀里，抬头看了他一眼，似乎想问那枚星玦的下落，却又把话咽了回去。",
    "“北岸的渡船子时就停了，”她说，“真要过去，只能走上游那段废弃的纤道。”",
    "沈砚没有立刻答应，只是伸手拨了拨炉底快要熄灭的炭灰，心里盘算着这一路可能碰上的巡夜。",
    "窗外的雾越压越低，连瓦檐滴水的声响都变得格外清晰。",
    "他合上衣襟，回头又望了残炉一眼，迈步踏上南向的石阶。",
].join("\n");

const CHAPTER_AFTER = [
    "# 第四十二章 残炉",
    "",
    "断霜津北岸的灯火一盏接一盏熄了，只剩码头边半截石碑浸在薄雾里。",
    "他摊开掌心，指缝里还粘着北岸带回的冷霜。半枚星玦既已押在渡口，此刻再想退路，只剩炉灰里那截烧断的银簪。",
    "残炉里的灰还剩半点余温，隔着焦木映在他的眉骨上。",
    "穿堂风掠过残垣，炉底最后一星余烬明灭两下，映亮他半侧眉骨。沈砚收指入袖，只吐出五个字：“天亮前，过津。”",
    "廊下的铜铃隔着雾气响了三声，声音闷在湿冷的水汽里，传不到对岸。",
    "陆霜把半册旧账按进襟内，目光在他空荡荡的腕间停了一瞬，终究没问星玦去了哪里。",
    "“北岸的渡船子时就停了，”她收紧披风系带，“真要过去，只能走上游那段废弃的纤道。”",
    "沈砚弯腰捻熄炉边最后一截残香，火光收尽，屋里只余门缝漏进的一线霜色。",
    "窗外的雾越压越低，连瓦檐滴水的声响都变得格外清晰。",
    "他合上衣襟，没有回头，转身踏上南向的石阶。",
].join("\n");

const APPROVAL_LONG_DIFF: PendingApprovalView = {
    kind: "approval",
    id: "ap-ch42-edit",
    toolCallId: "tc-ap-edit",
    tool: "edit",
    toolId: "nbook.agent.edit",
    args: {path: "projects://starflaw/正文/第42章_残炉.md"},
    preview: {
        state: "ready",
        files: [{address: "projects://starflaw/正文/第42章_残炉.md", kind: "diff", before: CHAPTER_BEFORE, after: CHAPTER_AFTER}],
    },
};

const APPROVAL_THIRD_PARTY: PendingApprovalView = {
    kind: "approval",
    id: "ap-mcp-find",
    toolCallId: "tc-ap-mcp",
    tool: "find",
    toolId: "mcp__github__find",
    reason: "第三方插件工具执行前须由你核对完整名称与参数",
    args: {
        repository: "starflaw/research-notes",
        query: "断霜津 渡口 铜铃",
        branch: "vol2-draft",
        includeArchived: false,
    },
    preview: {state: "ready", files: []},
};

const QUESTION_ENDING: PendingQuestionsView = {
    kind: "question",
    id: "q-ch42-ending",
    toolCallId: "tc-q-ending",
    questions: [
        {
            question: "第 42 章《残炉》结尾怎么收，更贴第二卷的主线节奏？",
            options: [
                {label: "留暗线：南向石阶尽头响起第四声铜铃", description: "呼应第一卷渡口旧账，把追兵压在幕后不点破。"},
                {label: "干脆收束：沈砚踏入雾中，章末不再加新意象", description: "情绪落稳，把悬念留到第 43 章开篇的纤道对峙。"},
                {label: "补陆霜半句独白：点明银簪与北岸旧约的关系", description: "让读者提前看清两人并非初次联手，降低前文理解门槛。"},
                {label: "切一笔北岸反视角：炉灰熄尽时有人推开破门", description: "加快第二卷后半段追逃张力，节奏更像悬疑群像。"},
            ],
        },
    ],
};

// ─── Bot 记忆与文件预设内容 ────────────────────────────────────────────────

const BOT_FILE_CONTENTS: Readonly<Record<string, string>> = {
    "bots://lyra/PERSONA.md": [
        "# 星璃 · 长篇统筹与润色搭档",
        "",
        "负责《星瑕》全书设定一致性、人物口吻把关与章节精修。",
        "",
        "## 工作习惯",
        "- 动笔改正文前先核对第一卷与设定集里的地名、称谓与器物归属。",
        "- 沈砚的心理描写偏克制，少用“觉得心里非常后悔”这类直白抒情，多落到手指、器物与停顿。",
        "- 多路核查任务优先派子代理并行跑，回执汇总后一次性给清样。",
    ].join("\n"),
    "bots://lyra/memory/星瑕词表与地名.md": [
        "# 星瑕词表与地名校对",
        "",
        "- **断霜津**：第一卷第 7 章、第 14 章均写作“断霜津”（勿误作“霜渡”）。",
        "- **半枚星玦**：沈砚在北岸押下的信物，与残炉中烧断的银簪互为对照。",
        "- **北岸渡船**：子时停渡，此后仅能走上游废弃纤道。",
    ].join("\n"),
    "bots://lyra/memory/沈砚对白口吻笔记.md": [
        "# 沈砚对白与动作口吻",
        "",
        "1. 句长偏短，危急处常以四至六字收住（如“天亮前，过津。”）。",
        "2. 情绪外化依靠手部小动作：收指入袖、捻熄残香、按住剑柄。",
        "3. 对陆霜留有三分余地，不把底牌在对话里一次说透。",
    ].join("\n"),
    "bots://lyra/memory/第二卷伏笔追踪.md": [
        "# 第二卷待回收伏笔",
        "",
        "- [x] 第 14 章炉灰银簪 → 已在第 42 章中段照应。",
        "- [ ] 廊下铜铃三声与第四声余响 → 视第 42 章结尾定稿决定是否提前。",
        "- [ ] 陆霜怀里的半册旧账 → 留待第 44 章对质时摊开。",
    ].join("\n"),
};

const BOT_MEMORY_FILES: readonly BotFileEntry[] = [
    {kind: "memory-file", id: "星瑕词表与地名.md", name: "星瑕词表与地名.md", address: "bots://lyra/memory/星瑕词表与地名.md"},
    {kind: "memory-file", id: "沈砚对白口吻笔记.md", name: "沈砚对白口吻笔记.md", address: "bots://lyra/memory/沈砚对白口吻笔记.md"},
    {kind: "memory-file", id: "第二卷伏笔追踪.md", name: "第二卷伏笔追踪.md", address: "bots://lyra/memory/第二卷伏笔追踪.md"},
];

// ─── 注册表与子代理存储（供真实 SubagentBatchCard 渲染 3 路派活条） ──────────

const registry = createAgentViewRegistry([
    ...builtinContributions,
    subagentContribution({card: SubagentCard, batch: SubagentBatchCard}),
]);

const services: AgentConversationServices = {
    resolveTriggerMenu: () => ({items: []}),
};

// ─── 场景交互状态 ──────────────────────────────────────────────────────────

const sidebarOpen = ref(true);
const botQuery = ref("");
const activeFace = ref<"chat" | "delegates" | "files">("chat");
const activeSessionId = ref("session-lyra-main");
const subchatTitle = ref("第二卷时间线核对");
const selectedFileAddress = ref("bots://lyra/PERSONA.md");
const selectedDelegateId = ref<string | null>(null);
const addBotOpen = ref(false);
const draftVersion = ref(0);
const actionNotice = ref<string | null>(null);
const resetSeq = ref(0);

const lyraTreeOpen = ref(true);
const lyraMainWorksOpen = ref(true);
const otherTreeOpen = ref<Record<string, boolean>>({});
const extraLyraChats = shallowRef<readonly {readonly sessionId: string; readonly title: string; readonly at: number}[]>([]);
const pendingItems = shallowRef<PendingInputView[]>([]);
const mainExtraMessages = shallowRef<MessageView[]>([]);
const subchatExtraMessages = shallowRef<MessageView[]>([]);

function initForScene(scene: BotPanelShowcaseScene): void {
    activeFace.value = scene === "files" ? "files" : "chat";
    activeSessionId.value = scene === "subchat" ? "session-lyra-sub1" : "session-lyra-main";
    subchatTitle.value = "第二卷时间线核对";
    selectedFileAddress.value = "bots://lyra/PERSONA.md";
    selectedDelegateId.value = null;
    addBotOpen.value = false;
    actionNotice.value = null;
    lyraTreeOpen.value = true;
    lyraMainWorksOpen.value = true;
    extraLyraChats.value = [];
    mainExtraMessages.value = [];
    subchatExtraMessages.value = [];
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
        ...mainExtraMessages.value,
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
    ...subchatExtraMessages.value,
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

const DELEGATE_STEPS: Readonly<Record<string, readonly AgentWorkStepView[]>> = {
    "sub-place": [
        {id: "s1", kind: "tool", text: "读取《第07章_渡口.md》", now: false, failed: false},
        {id: "s2", kind: "tool", text: "检索“霜渡 / 断霜津”出现位置", now: false, failed: false},
        {id: "s3", kind: "reply", text: "第一卷统一写作“断霜津”，第 42 章有 2 处误作“霜渡”。", now: false, failed: false},
    ],
    "sub-foreshadow": [
        {id: "s1", kind: "tool", text: "检索设定集：银簪与炉灰条目", now: false, failed: false},
        {id: "s2", kind: "tool", text: "读取《第14章_灰烬.md》", now: true, failed: false},
    ],
    "sub-voice": [
        {id: "s1", kind: "tool", text: "抽样第 1–40 章沈砚对白 38 处", now: false, failed: false},
        {id: "s2", kind: "reply", text: "已整理 6 条口吻准则，建议删去直白心理抒情并压短台词。", now: false, failed: false},
    ],
};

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
    {value: "files", label: t("conversation.delegates.files"), iconClass: "i-lucide-book-open", attention: props.scene === "files"},
]);

const botFilesView = computed<BotFilesView>(() => {
    const address = selectedFileAddress.value;
    const text = BOT_FILE_CONTENTS[address] ?? BOT_FILE_CONTENTS["bots://lyra/PERSONA.md"]!;
    return {
        persona: {kind: "persona", id: "persona", name: t("conversation.botFiles.personaFile"), address: "bots://lyra/PERSONA.md"},
        memoriesAddress: "bots://lyra/memory",
        memoriesState: {kind: "ready", files: BOT_MEMORY_FILES},
        selectedAddress: address,
        preview: {kind: "ready", text},
        reminders: props.scene === "files" ? [{id: "persona-dirty", text: "星璃的人设说明刚更新，保存后会自动应用到下一轮对话"}] : [],
    };
});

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
            canAnswer: true,
            canSteer: true,
            canQueue: true,
            canCreate: false,
            canMutateHistory: false,
        },
        run: {status: "idle", phase: ""},
        messages: isSubchat ? subchatMessages.value : mainMessages.value,
        pendingInputs: activePending,
        dockState: {collapsed: false, index: 0, wizard: {collapsed: false, step: 0, approvals: {}, notes: {}, answers: {}}},
        activeCalls: isRunningScene.value ? ["inv-place", "inv-foreshadow"] : ["inv-foreshadow"],
        composer: {
            models: [{key: "claude-sonnet-4-5", label: "Claude Sonnet 4.5", supportsImages: true, group: "Anthropic"}],
            modelKey: "claude-sonnet-4-5",
            effectiveModel: "Claude Sonnet 4.5",
            thinkingLevels: ["low", "medium", "high"],
            thinking: "medium",
            modes: [{key: "normal", label: "普通"}, {key: "plan", label: "计划"}],
            mode: "normal",
            approval: {
                value: "ask",
                options: [
                    {key: "ask", label: "执行前先问", description: "改文件和运行命令前先等你批准", icon: "i-lucide-shield-question"},
                    {key: "yolo", label: "都放手", description: "读写文件、运行命令直接执行", icon: "i-lucide-zap", danger: true},
                ],
            },
            resume: null,
            queued: [],
            attachments: [],
            recall: [],
            draft: {text: "", version: draftVersion.value},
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
    if (action.type === "composer.submit") {
        const text = action.text.trim();
        if (text === "") return;
        const msg: MessageView = {
            kind: "user",
            id: `u-live-${Date.now()}`,
            timestamp: NOW + 10_000,
            intent: "normal",
            blocks: [{kind: "text", text}],
            contentOmitted: false,
        };
        if (activeSessionId.value === "session-lyra-sub1") subchatExtraMessages.value = [...subchatExtraMessages.value, msg];
        else mainExtraMessages.value = [...mainExtraMessages.value, msg];
        draftVersion.value += 1;
    }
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
                            <BotFilesPane
                                :view="botFilesView"
                                :renderers="props.renderers"
                                @select="(address) => (selectedFileAddress = address)"
                                @open="(_kind, address) => (actionNotice = `已在编辑器打开 ${address.split('/').at(-1) ?? address}`)"
                                @reveal="actionNotice = '已在资源管理器定位星璃目录'"
                            />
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
