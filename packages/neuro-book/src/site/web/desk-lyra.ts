/**
 * 第四幕“星璃与 Agent”的样本、受控状态机与量测（w00056 t06 第 17 轮）：
 * 全部用真实的 nb-agent-ui 类型（`MessageView`、`PendingInputView`、`CompactionView`、`MessagesContactSection`）与
 * 插件组件的数据结构（`SubagentStore`、`TreeItem`、`ProfileEntry`），不造假视图。
 * 演示指针点的每一个按钮（模式切换、批准计划、批准改稿 Diff、展开压缩详情）都经组件自己的 `@action` 驱动这里的状态。
 */
import type {
    AgentConversationContext,
    AgentViewAction,
    AssistantMessageView,
    CompactionView,
    MessageView,
    MessagesContactSection,
    MessagesRecentSession,
    PendingApprovalView,
    PendingModeSwitchView,
    ToolCallView,
    UsageSummaryView,
    UserMessageView,
} from "@notnotype/nb-agent-ui";
import type {StickerResolver} from "@notnotype/nb-markdown";
import type {Ref, ShallowRef} from "vue";
import {nextTick, ref, shallowRef} from "vue";

import type {ProfileEntry} from "nbook/plugins/agent/shared/contracts";
import type {TreeItem} from "nbook/plugins/agent/shared/subagents";
import type {SubagentStore} from "nbook/plugins/agent/web/subagent-store";

import LYRA_KAIXIN from "./assets/lyra-kaixin.webp";
import type {LyraDeskState} from "./desk";

const DAY_MS = 24 * 60 * 60 * 1000;
/** 第四幕故事里的“今天”：前两天留着写一到四章的前史，让按天分隔线与拍 4 的上下文压缩自然成立。 */
export const ACT_FOUR_NOW = Date.UTC(2026, 10, 29, 22, 15, 0);
const at = (seconds: number): number => ACT_FOUR_NOW + seconds * 1000;

/** 拍 3 经审批补进第五章末尾的两句伏笔（左边打开的第五章正文实时长出它）。 */
export const ACT_FOUR_APPEND = "纸条背面用炭笔补了半圈楼梯，像硬生生多出的第八圈。";
export const ACT_FOUR_BEFORE_TAIL = "第四下一直没有响。门缝底下塞进来一张纸条，是守门人的字：霜港的钟，今夜停了。";

const APPROVAL_OPTIONS = [
    {key: "ask", label: "每次询问", description: "读取与只写会话自己目录的调用不问，其余每次都要批准", icon: "i-lucide-shield-question"},
    {key: "allow-writes", label: "放行写入", description: "修改文件无需批准，运行命令仍需批准", icon: "i-lucide-pencil-line"},
    {key: "yolo", label: "全部放行", description: "所有调用都无需批准，仅拒绝规则可拦截", icon: "i-lucide-triangle-alert", danger: true},
] as const;

export const ACT_FOUR_PROFILES: readonly ProfileEntry[] = [
    {key: "nbook.agent.adhoc", name: "临时帮手", description: "只读核对前文与设定", source: "builtin", status: "ok", icon: "i-lucide-book-open-check"},
];

const user = (id: string, timestamp: number, text: string): UserMessageView => ({
    kind: "user", id, timestamp, intent: "normal", contentOmitted: false, blocks: [{kind: "text", text}],
});
const assistant = (id: string, timestamp: number, patch: Partial<AssistantMessageView>): AssistantMessageView => ({
    kind: "assistant", id, timestamp, status: "done", thinking: "", text: "", model: "deepseek-chat", toolCalls: [], contentOmitted: false, ...patch,
});

/** 前两天的写稿前史：占在消息流上方，产生真实“按天分隔线”，并让拍 4 触发上下文压缩显得顺理成章。 */
export const ACT_FOUR_HISTORY: readonly MessageView[] = [
    user("a4-h-u1", ACT_FOUR_NOW - 2 * DAY_MS, "第一章钟声那场戏定稿了，灰塔的七层按测绘塔记下来。"),
    assistant("a4-h-a1", ACT_FOUR_NOW - 2 * DAY_MS + 8_000, {
        text: "记下了：霜港的钟只在国王驾崩时敲，艾莉丝藏起银钥匙。第三章写“画上去的第八圈”时我会提醒你前后对上。",
        usage: {input: 18_400, output: 110, cacheRead: 12_000, cacheWrite: 0, cost: 0.018},
    }),
    user("a4-h-u2", ACT_FOUR_NOW - DAY_MS, "前四章连着改了两稿，第五章纸条写到“霜港的钟，今夜停了”。"),
    assistant("a4-h-a2", ACT_FOUR_NOW - DAY_MS + 9_000, {
        text: "收尾留得很准。等准备进第六章，我们先翻一遍前五章确认伏笔没打架，再定提纲。",
        usage: {input: 52_600, output: 95, cacheRead: 38_000, cacheWrite: 0, cost: 0.044},
    }),
];

/** 拍 1：分头查证（讨论模式：只读不改）。先派临时帮手子代理翻前五章，再错开调一次 web_search 查石灯塔螺旋梯。 */
export const ACT_FOUR_RESEARCH_ASK = user("a4-r-u", at(10), "查一下前五章里灰塔和钟声的细节有没有打架，再查查中世纪石灯塔的螺旋楼梯怎么建。");
export const ACT_FOUR_SUBAGENT_ID = "a4-sub-1";
export const ACT_FOUR_SUBAGENT_INV = "a4-inv-sub";
export const ACT_FOUR_WEB_INV = "a4-inv-web";
export const ACT_FOUR_EDIT_INV = "a4-inv-edit";

export function researchSubagentTree(stage: "step1" | "step2" | "done"): readonly TreeItem[] {
    const base = {
        id: ACT_FOUR_SUBAGENT_ID,
        parent: "hp-lyra",
        callId: "a4-c-sub",
        invocation: ACT_FOUR_SUBAGENT_INV,
        forked: false,
        profile: "nbook.agent.adhoc",
        name: "前文伏笔核对",
        profileIcon: "i-lucide-book-open-check",
    } as const;
    if (stage === "step1") return [{...base, state: "running", runId: "r1", runInvocation: ACT_FOUR_SUBAGENT_INV, tools: 2, startedAt: at(12), step: {tool: "nbook.agent.read", target: "project://正文/第一章 霜港的钟.md"}, runs: []}];
    if (stage === "step2") return [{...base, state: "running", runId: "r1", runInvocation: ACT_FOUR_SUBAGENT_INV, tools: 4, startedAt: at(12), step: {tool: "nbook.agent.read", target: "project://正文/第三章 灰塔.md"}, runs: []}];
    return [{...base, state: "idle", runs: [{runId: "r1", reason: "completed", endedAt: at(19)}]}];
}

export function researchSubagentCall(done: boolean): ToolCallView {
    const args = {profile: "nbook.agent.adhoc", name: "前文伏笔核对", prompt: "核对前五章关于灰塔层数与钟声的描写是否一致"};
    if (!done) return {id: "a4-c-sub", invocation: ACT_FOUR_SUBAGENT_INV, name: "agent_spawn", status: "running", args, startedAt: at(12)};
    return {
        id: "a4-c-sub",
        invocation: ACT_FOUR_SUBAGENT_INV,
        name: "agent_spawn",
        status: "success",
        args,
        startedAt: at(12),
        result: {
            text: "已核对前五章，3 处线索全部自洽：\n1. 第一章：钟只在国王驾崩时敲；\n2. 第二章：灰塔只有七层，银钥匙传言开第八层；\n3. 第三章：第八圈台阶是画上去的。",
            truncated: false,
            details: {sessionId: ACT_FOUR_SUBAGENT_ID, runId: "r1", status: "completed", line: "前五章 3 处灰塔与钟声线索全部自洽"},
        },
    };
}

export function researchWebCall(done: boolean): ToolCallView {
    const args = {query: "中世纪石灯塔 钟楼 螺旋楼梯 结构"};
    if (!done) return {id: "a4-c-web", invocation: ACT_FOUR_WEB_INV, name: "web_search", status: "running", args, startedAt: at(16)};
    return {
        id: "a4-c-web",
        invocation: ACT_FOUR_WEB_INV,
        name: "web_search",
        status: "success",
        args,
        startedAt: at(16),
        approvedBy: "放行：只读",
        result: {
            text: "1. 石砌灯塔多沿内壁逆时针盘旋上行，外侧以厚石壁与扶壁承重；\n2. 钟绳经中心竖井垂直穿过钟绳间直达灯室下方。",
            truncated: false,
        },
    };
}

export function researchToolsMessage(subDone: boolean, web: "none" | "running" | "done"): AssistantMessageView {
    const toolCalls: ToolCallView[] = [researchSubagentCall(subDone)];
    if (web !== "none") toolCalls.push(researchWebCall(web === "done"));
    return assistant("a4-r-tools", at(12), {toolCalls});
}

export const ACT_FOUR_RESEARCH_REPLY = assistant("a4-r-reply", at(22), {
    text: "前五章三处线索都对得上：七层测绘塔、国王驾崩才敲钟、第八圈台阶是画上去的。现实里石灯塔多沿内壁盘旋、钟绳走中心竖井，写艾莉丝摸黑登塔很有实感。",
    usage: {input: 64_200, output: 112, cacheRead: 49_000, cacheWrite: 0, cost: 0.022},
});

/** 拍 2：先定提纲（计划模式 → 交出真实计划卡 → 点“批准并进入普通模式”）。 */
export const ACT_FOUR_PLAN_ASK = user("a4-p-u", at(40), "第六章写艾莉丝半夜登灰塔，先别改稿，拟个三场戏的提纲。");

export const ACT_FOUR_PLAN_TEXT = [
    "1. **钟停起雾**：露出背面炭笔楼梯，带银钥匙出门。",
    "2. **数到第八圈**：盘上七层石壁，听见竖井钟绳轻晃。",
    "3. **塔顶遇守门人**：灯室无火，揭开画出的第八层。",
].join("\n");

export const ACT_FOUR_PLAN_PENDING: PendingModeSwitchView = {
    kind: "mode-switch",
    id: "a4-plan-switch",
    toolCallId: "a4-c-plan",
    fromLabel: "计划",
    toLabel: "普通",
    plan: ACT_FOUR_PLAN_TEXT,
    approval: {value: "ask", options: [...APPROVAL_OPTIONS]},
};

export const ACT_FOUR_PLAN_APPROVED_REPLY = assistant("a4-p-reply", at(55), {
    text: "提纲已批准并存进 `session://plan.md`，已切回普通模式。随时可以落笔。",
    usage: {input: 72_800, output: 86, cacheRead: 58_000, cacheWrite: 0, cost: 0.019},
});

/** 拍 3：改稿先问（普通模式 + 每次询问 → 停靠区红绿 Diff 审批 → 批准后左栏第五章实时长出两句）。 */
export const ACT_FOUR_APPROVE_ASK = user("a4-a-u", at(75), "先照提纲在第五章纸条那段补两句，把背面画着半圈楼梯的引子埋进去。");

export const ACT_FOUR_APPROVAL_PENDING: PendingApprovalView = {
    kind: "approval",
    id: "a4-edit-approval",
    toolCallId: "a4-c-edit",
    tool: "edit",
    args: {path: "project://正文/第五章 第四下.md"},
    reason: "审批模式是「每次询问」，修改作品文件需要你批准",
    remember: {label: "正文/*.md"},
    preview: {
        state: "ready",
        files: [{
            address: "project://正文/第五章 第四下.md",
            kind: "diff",
            before: ACT_FOUR_BEFORE_TAIL,
            after: `${ACT_FOUR_BEFORE_TAIL}\n\n${ACT_FOUR_APPEND}`,
        }],
    },
};

export function editToolMessage(approved: boolean): AssistantMessageView {
    const call: ToolCallView = {
        id: "a4-c-edit",
        invocation: ACT_FOUR_EDIT_INV,
        name: "edit",
        status: approved ? "success" : "running",
        startedAt: at(78),
        args: {
            path: "project://正文/第五章 第四下.md",
            // 与审批停靠区 diff 保持同一增删计数（+2 -0：原段末尾补入空行与两句伏笔，不重复把原句计成 -1）。
            edits: [{oldText: "", newText: `\n${ACT_FOUR_APPEND}`}],
        },
        ...(approved ? {approvedBy: "放行：你批准的", result: {text: "已修改 1 处。", truncated: false}} : {}),
    };
    return assistant("a4-a-edit", at(78), {toolCalls: [call]});
}

export const ACT_FOUR_APPROVE_REPLY = assistant("a4-a-reply", at(86), {
    text: "已补在第五章末尾，刚好接上第六章开场的暗梯。",
    usage: {input: 89_600, output: 42, cacheRead: 71_000, cacheWrite: 0, cost: 0.025},
});

/** 拍 4：久写不忘（状态栏占用与费用 + 上下文压缩分隔线与留住的三份文件）。 */
export const ACT_FOUR_COMPACTION: CompactionView = {
    method: "nbook.agent.summary",
    tokensBefore: 89_600,
    tokensAfter: 11_400,
    model: {name: "deepseek-chat", input: 84_000, output: 1_100, cacheRead: 62_000, cacheWrite: 0, cost: 0.014},
    require: ["保留灰塔七层与第八圈伏笔"],
    restored: [
        {kind: "file", target: "project://正文/第五章 第四下.md", tokens: 1_850, truncated: false},
        {kind: "file", target: "project://设定/灰塔.md", tokens: 620, truncated: false},
        {kind: "plan", target: "session://plan.md", tokens: 480, truncated: false},
    ],
    omitted: 12,
    keptTurns: 3,
};

export const ACT_FOUR_COMPACTION_MSG: MessageView = {
    kind: "system",
    id: "a4-compaction",
    timestamp: at(105),
    source: "compaction",
    label: "上下文已压缩",
    text: "已收束前四章的零散讨论，保留灰塔七层、钟声规矩与第六章三场戏提纲。",
    compaction: ACT_FOUR_COMPACTION,
};

/** 拍 5：桌边星璃（120px 星璃表情大图 + 独立浮窗 IM 态）。 */
export const ACT_FOUR_COMPANION_ASK = user("a4-c-u", at(125), "这句伏笔接得刚好，今晚就写到这儿。");
export const ACT_FOUR_COMPANION_REPLY = assistant("a4-c-reply", at(130), {
    text: "交给我看着啦，明天直接进灰塔！\n\n:lyra/开心:",
    usage: {input: 14_800, output: 32, cacheRead: 11_400, cacheWrite: 0, cost: 0.004},
});

export const ACT_FOUR_USAGE_START: Partial<UsageSummaryView> = {
    contextTokens: 52_600, contextLimit: 128_000, totalTokens: 108_400, input: 71_000, output: 2_400, cacheRead: 50_000, cacheWrite: 0, cacheHitRate: 0.7, cost: 0.062, currency: "USD",
};
export const ACT_FOUR_USAGE_PEAK: Partial<UsageSummaryView> = {
    contextTokens: 89_600, contextLimit: 128_000, totalTokens: 158_200, input: 112_400, output: 3_100, cacheRead: 82_000, cacheWrite: 0, cacheHitRate: 0.73, cost: 0.128, currency: "USD",
};
export const ACT_FOUR_USAGE_AFTER_COMPACT: Partial<UsageSummaryView> = {
    contextTokens: 14_350, contextLimit: 128_000, totalTokens: 162_400, input: 115_100, output: 3_400, cacheRead: 84_600, cacheWrite: 0, cacheHitRate: 0.74, cost: 0.142, currency: "USD",
};

/** 第四幕刚进场时星璃的初始状态：讨论模式、带前两天前史与按天分隔线、底部状态栏开着。 */
export const ACT_FOUR_START_STATE: LyraDeskState = {
    messages: ACT_FOUR_HISTORY,
    mode: "discuss",
    pendingInputs: [],
    subagents: [],
    activeCalls: [],
    usage: ACT_FOUR_USAGE_START,
    statusBar: true,
    dividers: {day: true},
    processDisclosure: "live",
    runStatus: "idle",
    now: ACT_FOUR_NOW,
};

/** 独立浮窗 IM 态（`AgentMessages`）右边缘的联系人与最近会话列表。 */
export function lyraMessagesSections(avatar: string): readonly MessagesContactSection[] {
    return [{
        key: "nbook.bots",
        state: {kind: "ready"},
        contacts: [{
            key: "nbook.bots/lyra",
            name: "星璃",
            avatar,
            unread: 0,
            activity: "idle",
            last: {text: "交给我看着啦，明天翻开第六章，咱们直接进灰塔！[表情]", at: at(130)},
        }],
    }];
}

export const LYRA_RECENT_SESSIONS: readonly MessagesRecentSession[] = [
    {id: "hp-s1", title: "第六章暗梯提纲", icon: "i-lucide-clipboard-list"},
    {id: "hp-s2", title: "前五章伏笔核对", icon: "i-lucide-book-open-check"},
];

/** 首页草稿里的星璃表情解析器：只认副本里的 `:lyra/开心:`（不跨插件导入 stickers 内置素材）。 */
export const createDeskStickers = (): StickerResolver => async (ref) => {
    if (ref.name !== "开心") return null;
    if (ref.pack !== null && ref.pack !== "lyra" && ref.pack !== "builtin.lyra") return null;
    return {url: LYRA_KAIXIN, width: 512, height: 512, pack: "builtin.lyra", packTitle: "星璃", release: () => undefined};
};

/** 把 `LyraDeskState` 拼成 `AgentConversationContext`（第一、二幕不给 `state` 时走原 `makeContext`）。 */
export function buildLyraContext(
    avatar: string,
    state: LyraDeskState,
    makeContext: (avatar: string, messages: readonly MessageView[]) => AgentConversationContext,
): AgentConversationContext {
    const base = makeContext(avatar, state.messages);
    return {
        ...base,
        run: {status: state.runStatus ?? "idle", phase: state.runStatus === "running" ? "思考中" : "", ...(state.runStatus === "running" ? {startedAt: (state.now ?? ACT_FOUR_NOW) - 4_000} : {})},
        pendingInputs: [...(state.pendingInputs ?? [])],
        composer: {
            ...base.composer,
            mode: state.mode,
            approval: {options: [...APPROVAL_OPTIONS], value: "ask"},
        },
        usage: {...base.usage, ...(state.usage ?? {})},
        dividers: state.dividers,
        now: state.now ?? ACT_FOUR_NOW,
    };
}

export interface DeskLyraSources {
    readonly host: () => HTMLElement | null;
    readonly avatar: string;
    readonly initial: LyraDeskState | null;
    readonly fallbackMessages: readonly MessageView[];
    readonly makeContext: (avatar: string, messages: readonly MessageView[]) => AgentConversationContext;
    /** 拍 3 点下“批准”时把新两句真正写进内存里的第五章文件。 */
    readonly onApproveEdit: () => Promise<void> | void;
}

export function createDeskLyra(sources: DeskLyraSources) {
    const initialState = sources.initial;
    const ctx: ShallowRef<AgentConversationContext> = shallowRef(
        initialState !== null
            ? buildLyraContext(sources.avatar, initialState, sources.makeContext)
            : sources.makeContext(sources.avatar, sources.fallbackMessages),
    );
    const statusBar: Ref<boolean> = ref(initialState?.statusBar === true);
    const processDisclosure: Ref<"collapsed" | "live"> = ref(initialState?.processDisclosure ?? "collapsed");

    const subagentData = shallowRef({
        sessionId: "hp-lyra",
        tree: new Map<string, TreeItem>((initialState?.subagents ?? []).map((item) => [item.id, item])),
        jobs: new Map(),
    });
    const subagentNow = ref(initialState?.now ?? ACT_FOUR_NOW);
    const subagentStore: SubagentStore = {
        data: subagentData,
        now: subagentNow,
        tail: async () => null,
        status: async () => null,
        kill: async () => undefined,
        stopRun: async () => undefined,
        runResult: async () => null,
    };

    function currentState(): LyraDeskState {
        const value = ctx.value;
        const mode = value.composer.mode === "normal" || value.composer.mode === "plan" ? value.composer.mode : "discuss";
        return {
            messages: value.messages,
            mode,
            pendingInputs: value.pendingInputs,
            subagents: [...subagentData.value.tree.values()],
            activeCalls: value.activeCalls,
            usage: value.usage,
            statusBar: statusBar.value,
            dividers: value.dividers,
            processDisclosure: processDisclosure.value,
            runStatus: value.run.status === "running" || value.run.status === "waiting" ? value.run.status : "idle",
            now: value.now,
        };
    }

    function setState(next: LyraDeskState): void {
        ctx.value = buildLyraContext(sources.avatar, next, sources.makeContext);
        statusBar.value = next.statusBar === true;
        processDisclosure.value = next.processDisclosure ?? "collapsed";
        subagentData.value = {
            sessionId: "hp-lyra",
            tree: new Map((next.subagents ?? []).map((item) => [item.id, item])),
            jobs: new Map(),
        };
        subagentNow.value = next.now ?? ACT_FOUR_NOW;
    }

    function patchState(patch: Partial<LyraDeskState>): void {
        setState({...currentState(), ...patch});
    }

    function post(message: MessageView): void {
        const messages = ctx.value.messages;
        const atIndex = messages.findIndex((item) => item.id === message.id);
        ctx.value = {
            ...ctx.value,
            messages: atIndex < 0 ? [...messages, message] : messages.map((item, index) => (index === atIndex ? message : item)),
        };
    }

    function has(id: string): boolean {
        return ctx.value.messages.some((item) => item.id === id);
    }

    /** 响应组件发出的真实 `@action`：演示指针点按钮、访客自己动手都走同一条路。 */
    function handleAction(action: AgentViewAction): void {
        if (action.type === "mode.set") {
            const next = action.mode === "normal" || action.mode === "plan" ? action.mode : "discuss";
            patchState({mode: next});
            return;
        }
        if (action.type === "approval.set") {
            const current = ctx.value.composer.approval;
            if (current !== undefined) {
                ctx.value = {...ctx.value, composer: {...ctx.value.composer, approval: {...current, value: action.mode}}};
            }
            return;
        }
        if (action.type === "input.submit") {
            const remaining = ctx.value.pendingInputs.filter((item) => item.id !== action.batchKey);
            if (action.resolutions.kind === "mode-switch") {
                const approved = action.resolutions.answer.approved;
                patchState({
                    pendingInputs: remaining,
                    mode: approved ? "normal" : "plan",
                    runStatus: "idle",
                });
                if (approved) post(ACT_FOUR_PLAN_APPROVED_REPLY);
                return;
            }
            if (action.resolutions.kind === "approval") {
                const allowed = action.resolutions.decision !== "deny";
                patchState({pendingInputs: remaining, runStatus: "idle"});
                if (allowed) {
                    post(editToolMessage(true));
                    post(ACT_FOUR_APPROVE_REPLY);
                    void sources.onApproveEdit();
                }
            }
        }
    }

    function scrollBottom(): void {
        const stream = sources.host()?.querySelector<HTMLElement>("[data-agent-stream]") ?? null;
        if (stream !== null) stream.scrollTop = stream.scrollHeight;
    }

    const rectOf = (element: Element | null | undefined): DOMRectReadOnly | null => {
        if (!(element instanceof HTMLElement)) return null;
        const rect = element.getBoundingClientRect();
        return rect.width < 2 || rect.height < 2 ? null : rect;
    };

    const queryInLyra = <T extends Element = HTMLElement>(selector: string): T | null =>
        sources.host()?.querySelector<T>(selector) ?? null;

    /** 星璃流里的可见矩形（裁进消息流，不超出对话视口）。 */
    function inStream(rect: DOMRectReadOnly | null): DOMRectReadOnly | null {
        if (rect === null) return null;
        const stream = rectOf(queryInLyra("[data-agent-stream]"));
        if (stream === null) return rect;
        const left = Math.max(rect.left, stream.left);
        const top = Math.max(rect.top, stream.top);
        const right = Math.min(rect.right, stream.right);
        const bottom = Math.min(rect.bottom, stream.bottom);
        return right - left > 4 && bottom - top > 4 ? new DOMRectReadOnly(left, top, right - left, bottom - top) : null;
    }

    function lyraModeButton(): DOMRectReadOnly | null {
        return rectOf(queryInLyra('[data-composer-action="mode"]'));
    }

    function lyraModeValue(): string {
        return ctx.value.composer.mode ?? "discuss";
    }

    function lyraSubagentCard(): DOMRectReadOnly | null {
        return inStream(rectOf(queryInLyra("[data-subagent-card]")));
    }

    function lyraSubagentsEntry(): DOMRectReadOnly | null {
        return rectOf(queryInLyra(".sa-entry"));
    }

    function lyraToolCard(keyword: string): DOMRectReadOnly | null {
        const root = sources.host();
        if (root === null) return null;
        const byDetail = root.querySelector<HTMLElement>(`[data-tool-call-id="${CSS.escape(keyword)}"]`);
        if (byDetail !== null) {
            const card = byDetail.closest<HTMLElement>(".nb-collapsible-row, .nb-collapsible-card") ?? byDetail;
            return inStream(rectOf(card));
        }
        const nodes = [...root.querySelectorAll<HTMLElement>("[data-agent-stream] .nb-collapsible-row, [data-agent-stream] .nb-collapsible-card, [data-agent-stream] .acv-turn-end")];
        const hit = nodes.findLast((node) => node.textContent?.includes(keyword) === true);
        return inStream(rectOf(hit));
    }

    /** 逐层展开最新一轮的过程、思维链与指定工具详情（每层挂载后让出一帧，避开 Vue 3 同时间戳事件拦截）。 */
    async function lyraExpandLatest(toolKeyword?: string): Promise<void> {
        const root = sources.host();
        if (root === null) return;
        const frame = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => resolve()));
        const clickAndSettle = async (button: HTMLButtonElement | null | undefined): Promise<void> => {
            if (button === null || button === undefined) return;
            button.click();
            await nextTick();
            await frame();
            if (button.isConnected && button.getAttribute("aria-expanded") === "false") {
                button.click();
                await nextTick();
                await frame();
            }
        };
        const turnSummaries = [...root.querySelectorAll<HTMLButtonElement>("[data-agent-stream] [data-turn-summary][aria-expanded='false']")];
        if (turnSummaries.length > 0) await clickAndSettle(turnSummaries.at(-1));
        const chains = [...root.querySelectorAll<HTMLButtonElement>("[data-agent-stream] [data-chain-summary][aria-expanded='false']")];
        if (chains.length > 0) await clickAndSettle(chains.at(-1));
        if (toolKeyword === undefined) return;
        const rows = [...root.querySelectorAll<HTMLElement>("[data-agent-stream] .nb-collapsible-row")];
        const targetRow = rows.findLast((row) => row.textContent?.includes(toolKeyword) === true);
        await clickAndSettle(targetRow?.querySelector<HTMLButtonElement>("button[aria-expanded='false']"));
    }

    /** 最新一条助手文字回复气泡在消息流里的可见矩形（用于精确聚光，替代硬编码像素偏移）。 */
    function lyraLastReply(): DOMRectReadOnly | null {
        const nodes = [...(sources.host()?.querySelectorAll<HTMLElement>("[data-agent-stream] [data-role='assistant'], [data-agent-stream] .acv-assistant__body, [data-agent-stream] .acv-markdown") ?? [])];
        for (let idx = nodes.length - 1; idx >= 0; idx -= 1) {
            const rect = inStream(rectOf(nodes[idx]));
            if (rect !== null) return rect;
        }
        return null;
    }

    function lyraDock(): DOMRectReadOnly | null {
        return rectOf(queryInLyra("[data-agent-dock]"));
    }

    function lyraPlanApprove(): DOMRectReadOnly | null {
        const button = queryInLyra<HTMLElement>("[data-mode-switch-approve]");
        const scroll = queryInLyra<HTMLElement>("[data-agent-dock] .acv-wizard-frame__scroll");
        if (scroll !== null && scroll.scrollHeight > scroll.clientHeight) scroll.scrollTop = scroll.scrollHeight;
        return rectOf(button);
    }
    function lyraApprovalAllow(): DOMRectReadOnly | null {
        return rectOf(queryInLyra('[data-approval-decision="allow"]'));
    }

    function lyraStatusBar(): DOMRectReadOnly | null {
        return rectOf(queryInLyra("[data-agent-status]"));
    }

    function lyraCompactionToggle(): DOMRectReadOnly | null {
        const button = queryInLyra<HTMLElement>("[data-divider] .acv-divider__toggle");
        return inStream(rectOf(button));
    }

    function lyraCompactionOpen(): boolean {
        return queryInLyra("[data-compaction-detail]") !== null;
    }
    function lyraOpenCompaction(): boolean {
        if (lyraCompactionOpen()) return true;
        const button = queryInLyra<HTMLButtonElement>("[data-divider] .acv-divider__toggle");
        if (button === null) return false;
        button.click();
        return true;
    }

    function lyraCompactionDetail(): DOMRectReadOnly | null {
        const detail = queryInLyra("[data-compaction-detail]");
        if (detail === null) return null;
        return inStream(rectOf(detail.closest("[data-divider]") ?? detail));
    }

    function lyraCompactionTargets(): DOMRectReadOnly[] {
        const nodes = [...(sources.host()?.querySelectorAll<HTMLElement>("[data-compaction-detail] .acv-compaction__target") ?? [])];
        return nodes.map((node) => inStream(rectOf(node))).filter((rect): rect is DOMRectReadOnly => rect !== null);
    }

    function lyraSticker(): DOMRectReadOnly | null {
        const node = queryInLyra<HTMLElement>("[data-agent-stream] .nb-sticker-block .nb-sticker__image, [data-agent-stream] [data-sticker] img, [data-agent-stream] [data-sticker]");
        return inStream(rectOf(node));
    }

    return {
        ctx,
        statusBar,
        processDisclosure,
        subagentStore,
        currentState,
        setState,
        patchState,
        post,
        has,
        handleAction,
        scrollBottom,
        lyraModeButton,
        lyraModeValue,
        lyraSubagentCard,
        lyraSubagentsEntry,
        lyraToolCard,
        lyraExpandLatest,
        lyraLastReply,
        lyraDock,
        lyraPlanApprove,
        lyraApprovalAllow,
        lyraStatusBar,
        lyraCompactionToggle,
        lyraCompactionOpen,
        lyraOpenCompaction,
        lyraCompactionDetail,
        lyraCompactionTargets,
        lyraSticker,
    };
}
