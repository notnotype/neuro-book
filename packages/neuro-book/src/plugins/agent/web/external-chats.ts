/**
 * 外部对话视图的数据与动作（docs/specs/agent/external-sessions.md）：列表、眼前这一场的记录、发话与停止、审批、草稿、各官方引擎（Codex、
 * Antigravity）能不能用与新对话引擎切换。整个窗口一份，视图卸载再挂上还在原处。画在页面上的是 `ExternalChatsHost.vue`。
 *
 * 用 `bun test` 能导入，所以不碰 `.vue` 与 DOM。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {createAgentContext} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentSessionListItem, AgentViewAction, AgentWelcomeView, AvailabilityView, JsonValue, MessageView, PromptAttachment, SessionPanelFilter} from "@notnotype/nb-agent-ui";
import {findPromptLinks} from "@notnotype/nb-markdown";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {TextResolver} from "nbook/shared/localized-text";

import {ATTACHMENT_LIMIT_BYTES} from "../shared/attachments";
import {applyExternalModelSettings, CHAT_IMAGE_LIMIT, CHAT_TEXT_LIMIT, EXTERNAL_MEDIA_SCHEME, externalRuntimes, resolveRuntime} from "../shared/external-chats";
import type {ChatFailure, ChatFailureCode, ChatImageAttachment, ChatItem, ChatRecordItem, externalChatsContract, ExternalRuntime, RuntimePick} from "../shared/external-chats";
import type {ExternalModelsMap} from "../shared/settings";
import {agentText} from "../shared/text";
import {createCodexStatus} from "./codex-status";
import type {CodexStatus} from "./codex-status";
import {faultCodes} from "./external-models";
import type {ExternalRuntimeCache} from "./external-runtime-cache";
import type {ExternalAnswer, ExternalApprovals} from "./external-approvals";
import {createChatTranscript} from "./external-chat-messages";
import type {ChatTranscript} from "./external-chat-messages";

export const CODEX_NAME = "Codex";
export const CODEX_ICON = "i-lucide-square-terminal";
/** Codex 官方的安装与登录说明。 */
export const GUIDE_URL = "https://developers.openai.com/codex/cli";

export const ANTIGRAVITY_NAME = "Antigravity";
export const ANTIGRAVITY_ICON = "i-lucide-rocket";
/** Antigravity CLI 官方的安装与登录说明。 */
export const ANTIGRAVITY_GUIDE_URL = "https://antigravity.google/docs/getting-started?tab=cli";

export interface ExternalRuntimeMeta {
    readonly name: string;
    readonly icon: string;
    readonly guideUrl: string;
    readonly loginCommand: string;
}

export const EXTERNAL_RUNTIME_META: Readonly<Record<ExternalRuntime, ExternalRuntimeMeta>> = {
    codex: {name: CODEX_NAME, icon: CODEX_ICON, guideUrl: GUIDE_URL, loginCommand: "codex login"},
    antigravity: {name: ANTIGRAVITY_NAME, icon: ANTIGRAVITY_ICON, guideUrl: ANTIGRAVITY_GUIDE_URL, loginCommand: "agy login"},
};

const TICK_MS = 1000;
const DRAFT_SAVE_DELAY_MS = 500;
const RECENT_LIMIT = 3;
const RECALL_LIMIT = 50;
/** 还没有对话时写的草稿存在这个名字下。 */
const NEW_DRAFT = "chat-new";
const NO_PICK: RuntimePick = {model: null, effort: null};
/** 改程序位置能解决的失败：提示里给“填写程序位置”。 */
const LOCATABLE: ReadonlySet<ChatFailureCode> = new Set(["not-installed", "invalid-path", "start-failed"]);

const DRAFT_SCOPE_CHECK = /^draft-[A-Za-z0-9_-]{8,80}$/u;
const MEDIA_PREFIX = `${EXTERNAL_MEDIA_SCHEME}://`;

export interface ExternalDraftState {
    readonly runtime: ExternalRuntime;
    readonly picks: Partial<Record<ExternalRuntime, RuntimePick>>;
    readonly draftScope?: string;
}

export interface ExternalChatsDeps {
    readonly remote: RemoteClient<typeof externalChatsContract>;
    readonly approvals: Pick<ExternalApprovals, "forChat" | "answer">;
    /** 窗口打开的作品；新对话绑它。 */
    readonly project: string | null;
    readonly now: () => number;
    readonly schedule: (run: () => void, delay: number) => () => void;
    readonly text: TextResolver;
    /** 时刻写成人看的样子（额度几点恢复）。 */
    readonly formatTime: (at: number) => string;
    readonly drafts: {read(chat: string): Promise<string | null>; write(chat: string, text: string): void};
    readonly recent: {read(): Promise<string | null>; write(chat: string | null): void};
    /** 单引擎旧入口：新对话选好、还没发出去的 Codex 模型与思考等级；提供 `draftState` 时以 `draftState` 为准。 */
    readonly pick: {read(): Promise<RuntimePick | null>; write(pick: RuntimePick | null): void};
    /** 双引擎新对话状态：记住上次选中的引擎、各引擎未发出去的模型与思考等级、以及新对话图片暂存域。 */
    readonly draftState?: {read(): Promise<Partial<ExternalDraftState> | null>; write(state: ExternalDraftState): void};
    /** 上传与清理外部对话的图片附件；未提供时添加图片按不可用报错。 */
    readonly attachments?: {
        upload(scope: string, file: File): Promise<{readonly ok: true; readonly value: ChatImageAttachment} | {readonly ok: false; readonly code: string}>;
        removeDraft?(scope: string, file: string): Promise<void>;
    };
    readonly newId?: () => string;
    readonly copy: (text: string) => void;
    readonly openLink: (href: string) => void;
    readonly openAddress: (address: string) => void;
    /** 打开设置里的 Codex 一段（提供 `openManagerFor` 时按当前引擎打开对应分段）。 */
    readonly openManager: () => void;
    readonly openManagerFor?: (runtime: ExternalRuntime) => void;
    /** 设置里 Codex 新对话默认用的模型与思考等级；响应式。 */
    readonly defaults: () => RuntimePick;
    readonly defaultsFor?: (runtime: ExternalRuntime) => RuntimePick;
    /** 设置里填的 Codex 程序位置；响应式。 */
    readonly executable: () => string;
    readonly executableFor?: (runtime: ExternalRuntime) => string;
    /** 逐模型开关与默认思考档覆盖；响应式。 */
    readonly modelOverridesFor?: (runtime: ExternalRuntime) => ExternalModelsMap;
    /** 本机脱敏缓存：用于启动零冷启额度与设置页首屏清单水合。 */
    readonly runtimeCache?: ExternalRuntimeCache | null;
    /** 几份对话数据共用的引擎状态；不给就自建。刷新与换程序位置由独立视图那一份管，各条通道只读。 */
    readonly runtimes?: Readonly<Record<ExternalRuntime, CodexStatus>>;
    /** 承载在内置对话位置里（`unified-host.ts`）时给。 */
    readonly lane?: ExternalLane;
    readonly notify: (message: TextRef) => void;
    readonly report: (code: string, message: string) => void;
}

/**
 * 内置对话位置里的外部通道。与独立视图的不同：画出来时不起外部进程（读缓存，发话或用户点重试才起）；新对话的引擎与模型由选择器定，
 * 不另存；用不了的原因不占可用性的位置，由 `problem` 交给输入框上方的故障纸签。
 */
export interface ExternalLane {
    /** 没有对话时草稿存在哪个名字下；承载的内置会话有了就是它的 id，回到那个会话时字还在。 */
    draftKey(): string;
    /** 发出第一句时承载它的内置会话与 Bot；没有会话时先建一个。交回 null 是没建成，字留在输入框里。 */
    carrier(): Promise<{readonly caller: string; readonly botId: string | null} | null>;
}

export interface ExternalChats {
    readonly ctx: ComputedRef<AgentConversationContext>;
    readonly welcome: ComputedRef<AgentWelcomeView>;
    /** 正开着的那一场；还没有选（新对话）时为 null。 */
    readonly selected: Readonly<ShallowRef<string | null>>;
    /** 新对话当前选中的外部引擎。 */
    readonly draftRuntime: Readonly<ShallowRef<ExternalRuntime>>;
    /** 当前视图实际对应的外部引擎：已选对话取对话的 `runtime`，新对话取 `draftRuntime`。 */
    readonly activeRuntime: ComputedRef<ExternalRuntime>;
    readonly list: {
        readonly items: ComputedRef<readonly AgentSessionListItem[]>;
        readonly query: Ref<string>;
        /** 没有打开作品时为 null：没有范围可选。 */
        readonly scope: ComputedRef<{value: "project" | "all"} | null>;
        setScope(scope: "project" | "all"): void;
        readonly profiles: ComputedRef<readonly SessionPanelFilter[]>;
        toggleProfile(runtime: string): void;
        readonly showArchived: Ref<boolean>;
        readonly loading: Readonly<ShallowRef<boolean>>;
        readonly error: Readonly<ShallowRef<string | null>>;
    };
    /** 各引擎能不能用、模型清单、账号与额度；设置页与额度弹层看同一份。 */
    readonly codex: CodexStatus;
    readonly antigravity: CodexStatus;
    readonly runtimes: Readonly<Record<ExternalRuntime, CodexStatus>>;
    /** 有几场有没看过的回复：视图入口的角标。 */
    readonly unread: ComputedRef<number>;
    /** 视图此刻是否正在绘制。 */
    readonly drawn: Readonly<ShallowRef<boolean>>;
    /** 视图正画着哪一场；没画着时为 null。底部的审批卡据此让开。 */
    readonly shown: ComputedRef<string | null>;
    /** 视图此刻看不看得见（页面切到后台不算看得见）。 */
    setVisible(state: {readonly drawn: boolean; readonly watched: boolean}): void;
    /** 在新对话下切换引擎。 */
    selectRuntime(runtime: ExternalRuntime): void;
    /** 命令“和 Codex / Antigravity 说话”调用：当前开着别的引擎时切到目标引擎的新对话。 */
    openFor(runtime: ExternalRuntime): void;
    runtimeOf(chat: string): ExternalRuntime;
    act(action: AgentViewAction): void;
    /** 全部外部对话；承载它的内置会话在 `caller` 里。 */
    readonly items: Readonly<ShallowRef<readonly ChatItem[]>>;
    /** 下一轮实际用的模型与思考等级。 */
    readonly picked: ComputedRef<RuntimePick>;
    /** 这场对话明确选的思考等级；跟着默认时为 null。 */
    readonly chosenEffort: ComputedRef<string | null>;
    /** 此刻拦着这场对话的原因：已知用不了，或上一轮因此失败；换过模型、重试成功后撤下。 */
    readonly problem: ComputedRef<ChatFailure | null>;
    /** 不写引擎就是眼前这个。 */
    failureTitle(failure: ChatFailure, runtime?: ExternalRuntime): string;
    failureMessage(failure: ChatFailure, runtime?: ExternalRuntime): string;
    /** 新对话，或发过话但引擎一个字都没回就失败了：这时还换得到别处的模型。 */
    readonly fresh: ComputedRef<boolean>;
    choose(patch: Partial<RuntimePick>): Promise<void>;
    /** 重取一次列表；取到之后才交回。 */
    refresh(): Promise<void>;
    /** 换模型带过来的图片：存进一个新的草稿名下，和眼前的草稿无关；有一张没成就整批清掉、交回 null。 */
    stash(files: readonly File[]): Promise<{readonly uris: readonly string[]; readonly drop: () => void} | null>;
    /** 换到这一场，输入框里放上这些字。 */
    adopt(chat: string, text: string): void;
    readDraft(key: string): Promise<string | null>;
    writeDraft(key: string, text: string): void;
    /** 开始一段还没发出去的新对话。 */
    begin(runtime: ExternalRuntime, pick: RuntimePick, text: string): void;
    /** 离开眼前这一场（没发的字先存下）。 */
    leave(): void;
    /** 清掉存在这个名字（对话 id 或新对话的草稿名）下的草稿。 */
    forgetDraft(key: string): void;
    /** 输入框里此刻的字。 */
    draftText(): string;
    archive(chat: string): Promise<void>;
    remove(chat: string): Promise<void>;
    start(signal: AbortSignal): Promise<void>;
}

interface Open {
    readonly id: string;
    readonly transcript: ChatTranscript;
    /** 没补齐之前到的先放这里，补齐再收：直接收下会跳过中间缺的那段。补齐之后为 null。 */
    waiting: ChatRecordItem[] | null;
    /** 正在补读；这时又要求补读，记进 `again`，读完再来一遍。 */
    reading: boolean;
    again: boolean;
    release: () => void;
    readonly state: ShallowRef<"loading" | "ready" | "failed">;
    readonly version: ShallowRef<number>;
}

const isRuntime = (value: unknown): value is ExternalRuntime => value === "codex" || value === "antigravity";

export function createExternalChats(deps: ExternalChatsDeps): ExternalChats {
    const {remote, text} = deps;
    const say = (key: Parameters<typeof agentText>[0], params?: Parameters<typeof agentText>[1]): string => text.t(agentText(key, params));

    const defaultsOf = (runtime: ExternalRuntime): RuntimePick => (deps.defaultsFor !== undefined ? deps.defaultsFor(runtime) : runtime === "codex" ? deps.defaults() : NO_PICK);
    const executableOf = (runtime: ExternalRuntime): string => (deps.executableFor !== undefined ? deps.executableFor(runtime) : runtime === "codex" ? deps.executable() : "");
    const openManagerOf = (runtime: ExternalRuntime): void => {
        if (deps.openManagerFor !== undefined) deps.openManagerFor(runtime);
        else deps.openManager();
    };

    // ─── 列表 ───────────────────────────────────────────────────────────

    const chats = shallowRef<readonly ChatItem[]>([]);
    const loading = shallowRef(true);
    const listError = shallowRef<string | null>(null);
    const query = shallowRef("");
    const showArchived = shallowRef(false);
    const runtimeFilters = shallowRef<ReadonlySet<ExternalRuntime>>(new Set());
    const scope = shallowRef<"project" | "all">(deps.project === null ? "all" : "project");
    const inScope = computed(() => (scope.value === "all" ? chats.value : chats.value.filter((chat) => chat.project?.id === deps.project)));

    const profileFilters = computed((): readonly SessionPanelFilter[] => externalRuntimes.map((id) => ({
        id,
        label: EXTERNAL_RUNTIME_META[id].name,
        icon: EXTERNAL_RUNTIME_META[id].icon,
        active: runtimeFilters.value.has(id),
    })));
    const toggleProfile = (id: string): void => {
        if (!isRuntime(id)) return;
        const next = new Set(runtimeFilters.value);
        if (next.has(id)) next.delete(id);
        else next.add(id);
        runtimeFilters.value = next;
    };

    let stopped = false;
    let asked = 0;
    let adopted = 0;
    const runningChats = new Map<string, ExternalRuntime>();
    const refresh = async (): Promise<void> => {
        asked += 1;
        const mine = asked;
        const result = await remote.list({});
        if (stopped || mine < adopted) return;
        adopted = mine;
        loading.value = false;
        listError.value = result.ok ? null : say("externalChats.listFailed", {code: result.code});
        if (!result.ok) return;
        const finishedRuntimes = new Set<ExternalRuntime>();
        const nextRunning = new Map<string, ExternalRuntime>();
        for (const entry of result.value.items) {
            if (entry.running) {
                nextRunning.set(entry.id, entry.runtime);
            } else if (runningChats.has(entry.id)) {
                finishedRuntimes.add(entry.runtime);
            }
        }
        runningChats.clear();
        for (const [id, engine] of nextRunning) runningChats.set(id, engine);
        chats.value = result.value.items;
        // 某个外部程序刚说完一轮：此时引擎进程正温热在线，静默刷一次额度与本机缓存。
        if (lane === undefined) {
            for (const engine of finishedRuntimes) void runtimes[engine].load();
        }
        // 别的窗口删掉了眼前这一场：回到新对话。
        if (open.value !== null && !result.value.items.some((chat) => chat.id === open.value?.id)) select(null);
    };

    const items = computed((): readonly AgentSessionListItem[] => {
        const needle = query.value.trim().toLowerCase();
        const activeFilter = runtimeFilters.value;
        return inScope.value
            .filter((chat) => (showArchived.value || !chat.archived) && (activeFilter.size === 0 || activeFilter.has(chat.runtime)) && (needle === "" || chat.title.toLowerCase().includes(needle)))
            .map((chat) => {
                const meta = EXTERNAL_RUNTIME_META[chat.runtime];
                return {
                    id: chat.id,
                    title: chat.title,
                    ...(scope.value === "all" && chat.project?.name != null ? {description: chat.project.name} : {}),
                    updatedAt: chat.updatedAt,
                    status: chat.waiting ? "waiting" as const : chat.running ? "running" as const : chat.outcome === "failed" ? "error" as const : chat.outcome === "interrupted" ? "interrupted" as const : "idle" as const,
                    icon: meta.icon,
                    iconTitle: meta.name,
                    ...(chat.archived ? {archived: true} : {}),
                    ...(chat.unread && chat.id !== shown.value ? {unread: true} : {}),
                };
            })
            .sort((a, b) => b.updatedAt - a.updatedAt);
    });

    // ─── 各引擎能不能用 ─────────────────────────────────────────────────

    const statusOpts = {cache: deps.runtimeCache ?? null, now: deps.now};
    const runtimes: Readonly<Record<ExternalRuntime, CodexStatus>> = deps.runtimes ?? {
        codex: createCodexStatus(remote, deps.report, "codex", statusOpts),
        antigravity: createCodexStatus(remote, deps.report, "antigravity", statusOpts),
    };
    const {codex, antigravity} = runtimes;
    const {lane} = deps;
    /** 画出来就核对引擎能不能用：只有独立视图这样做，通道里等发话或重试。 */
    const ensureOf = (engine: ExternalRuntime): void => {
        if (lane === undefined) runtimes[engine].ensure();
    };
    const newDraftKey = (): string => lane?.draftKey() ?? NEW_DRAFT;

    const failureTitle = (failure: ChatFailure, engine: ExternalRuntime): string => say(`externalChats.failure.${failure.code}.title`, {agent: EXTERNAL_RUNTIME_META[engine].name});
    const failureMessage = (failure: ChatFailure, engine: ExternalRuntime): string => (failure.code === "usage-limit" && failure.resetsAt !== undefined
        ? say("externalChats.resetsAt", {time: deps.formatTime(failure.resetsAt)})
        : say(`externalChats.failure.${failure.code}.message`, {agent: EXTERNAL_RUNTIME_META[engine].name, loginCommand: EXTERNAL_RUNTIME_META[engine].loginCommand}));
    /** 消息流里的一句。没有归类的那些把外部程序的原话写出来，别的只写怎么办。 */
    const failureTextFor = (engine: () => ExternalRuntime) => (failure: ChatFailure): string => {
        const current = engine();
        return failure.code === "failed" && failure.detail !== undefined
            ? `${failureTitle(failure, current)}：${failure.detail}`
            : `${failureTitle(failure, current)}。${failureMessage(failure, current)}`;
    };

    // ─── 眼前这一场 ─────────────────────────────────────────────────────

    const open = shallowRef<Open | null>(null);
    const selected = computed(() => open.value?.id ?? null);
    const item = computed(() => chats.value.find((chat) => chat.id === selected.value) ?? null);
    const draftRuntime = shallowRef<ExternalRuntime>("codex");
    const activeRuntime = computed<ExternalRuntime>(() => item.value?.runtime ?? draftRuntime.value);
    const currentStatus = computed(() => runtimes[activeRuntime.value]);
    /** null 是还没问过或能用。没问完时照常能写能发：发出去还会再核对一次。 */
    const blocked = computed(() => currentStatus.value.failure.value);

    const drawn = shallowRef(false);
    const watched = shallowRef(false);
    const shown = computed(() => (drawn.value ? selected.value : null));
    const notice = shallowRef<TextRef | null>(null);
    const stopRequestedAt = shallowRef<number | null>(null);
    let sending = false;
    const draft = shallowRef({text: "", version: 0});
    /** 同步镜像最新草稿文字供响应式图片检测使用，不改动 `draft.value` 引用以免编辑器重载光标。 */
    const liveDraftText = shallowRef("");
    const wizardState = shallowRef<JsonValue | undefined>(undefined);
    let draftText = "";
    /** 用户选过或写过：晚到的“上次开着的那一场”与存着的草稿不再盖上来。 */
    let touched = false;
    const newId = deps.newId ?? (() => crypto.randomUUID());
    const makeDraftScope = (): string => `draft-${newId()}`;
    let draftScope = makeDraftScope();

    interface Uploading {
        readonly localId: string;
        readonly scope: string;
        readonly file: File;
        state: "uploading" | "failed" | "ready";
        error?: string;
        uploaded?: ChatImageAttachment;
    }
    const uploads = shallowRef<ReadonlyMap<string, Uploading>>(new Map());

    const runtimeOf = (chatId: string): ExternalRuntime => chats.value.find((chat) => chat.id === chatId)?.runtime ?? "codex";

    const catchUp = async (target: Open): Promise<void> => {
        target.waiting ??= [];
        if (target.reading) {
            target.again = true;
            return;
        }
        target.reading = true;
        try {
            for (;;) {
                target.again = false;
                for (let done = false; !done;) {
                    const page = await remote.read({chat: target.id, after: target.transcript.lastSeq()});
                    if (stopped || open.value !== target) return;
                    if (!page.ok) {
                        target.state.value = "failed";
                        deps.report("external-chat-read-failed", `${target.id}: ${page.code}`);
                        return;
                    }
                    for (const record of page.value.items) target.transcript.apply(record);
                    done = page.value.done;
                }
                if (target.again) continue;
                const buffered = (target.waiting ?? []).toSorted((a, b) => a.seq - b.seq);
                let gap = false;
                for (const record of buffered) {
                    if (record.seq <= target.transcript.lastSeq()) continue;
                    if (record.seq > target.transcript.lastSeq() + 1) {
                        gap = true;
                        break;
                    }
                    target.transcript.apply(record);
                }
                if (!gap) {
                    target.waiting = null;
                    break;
                }
            }
            target.state.value = "ready";
            target.version.value += 1;
        } finally {
            target.reading = false;
        }
    };
    const load = async (target: Open): Promise<void> => {
        target.state.value = "loading";
        // 先订阅再读：反过来，两步之间写下的会漏掉。遇到跳号转入暂存并补读中间漏掉的一段。
        const subscription = await remote.events.log.subscribe({chat: target.id}, (record) => {
            if (target.waiting !== null) {
                target.waiting.push(record);
                return;
            }
            if (record.seq > target.transcript.lastSeq() + 1) {
                target.waiting = [record];
                void catchUp(target);
                return;
            }
            target.transcript.apply(record);
            target.version.value += 1;
        }, {
            onResync: () => void catchUp(target),
            onEnd: (reason) => {
                if (stopped || open.value !== target) return;
                if (reason !== "server-restarted") {
                    target.state.value = "failed";
                    deps.report("external-chat-stream-ended", `${target.id}: ${String(reason)}`);
                }
            },
        });
        if (!subscription.ok) {
            if (stopped) return;
            if (open.value === target) target.state.value = "failed";
            deps.report("external-chat-subscribe-failed", `${target.id}: ${subscription.code}`);
            return;
        }
        if (stopped || open.value !== target) {
            subscription.value.release();
            return;
        }
        target.release();
        target.release = () => subscription.value.release();
        await catchUp(target);
    };

    let cancelSave: (() => void) | null = null;
    let unsaved: {readonly chat: string; readonly text: string} | null = null;
    const flushDraft = (): void => {
        cancelSave?.();
        cancelSave = null;
        if (unsaved !== null) deps.drafts.write(unsaved.chat, unsaved.text);
        unsaved = null;
    };
    const noteDraft = (value: string): void => {
        draftText = value;
        liveDraftText.value = value;
        unsaved = {chat: selected.value ?? newDraftKey(), text: value};
        cancelSave ??= deps.schedule(flushDraft, DRAFT_SAVE_DELAY_MS);
    };
    const setDraft = (value: string): void => {
        draftText = value;
        liveDraftText.value = value;
        draft.value = {text: value, version: draft.value.version + 1};
    };

    const adoptDraftScopeFromText = (value: string): void => {
        for (const link of findPromptLinks(value)) {
            if (!link.image || !link.destination.startsWith(MEDIA_PREFIX)) continue;
            const rest = link.destination.slice(MEDIA_PREFIX.length);
            const slash = rest.indexOf("/");
            const candidate = slash < 0 ? "" : rest.slice(0, slash);
            if (DRAFT_SCOPE_CHECK.test(candidate)) {
                draftScope = candidate;
                return;
            }
        }
    };

    /** 换到一场对话；null 是新对话。`keepDraft`：刚从新对话里发出第一句，输入框里的字还没交出去。 */
    function select(id: string | null, {keepDraft = false}: {readonly keepDraft?: boolean} = {}): void {
        if (id === selected.value) return;
        flushDraft();
        open.value?.release();
        notice.value = null;
        stopRequestedAt.value = null;
        wizardState.value = undefined;
        if (!keepDraft) uploads.value = new Map();
        const target: Open | null = id === null ? null : {
            id,
            transcript: createChatTranscript(failureTextFor(() => chats.value.find((chat) => chat.id === id)?.runtime ?? draftRuntime.value)),
            waiting: [],
            reading: false,
            again: false,
            release: () => undefined,
            state: shallowRef("loading"),
            version: shallowRef(0),
        };
        open.value = target;
        deps.recent.write(id);
        if (target !== null) {
            if (drawn.value) ensureOf(runtimeOf(target.id));
            void load(target);
        } else if (drawn.value) {
            ensureOf(draftRuntime.value);
        }
        if (keepDraft) return;
        setDraft("");
        // 通道的新对话由 `begin` 给字。
        if (id === null && lane !== undefined) return;
        void deps.drafts.read(id ?? NEW_DRAFT).then((value) => {
            if (value !== null && value !== "" && open.value === target && draftText === "") {
                if (id === null) adoptDraftScopeFromText(value);
                setDraft(value);
            }
        });
    }

    const messages = computed((): readonly MessageView[] => {
        const target = open.value;
        return target === null || target.version.value === 0 ? [] : target.transcript.messages();
    });
    const running = computed(() => {
        const target = open.value;
        return target === null || target.version.value === 0 ? null : target.transcript.runningSince();
    });
    const approvals = computed(() => (selected.value === null ? [] : deps.approvals.forChat(selected.value)));

    // ─── 新对话引擎、模型与思考等级 ─────────────────────────────────────

    /** 每个引擎在新对话里还没建对话时选的；建的时候带过去。 */
    const draftPicks = shallowRef<Readonly<Record<ExternalRuntime, RuntimePick>>>({codex: NO_PICK, antigravity: NO_PICK});
    const pickDecided: Record<ExternalRuntime, boolean> = {codex: false, antigravity: false};
    let runtimeDecided = false;

    const persistDraftState = (): void => {
        if (lane !== undefined) return;
        const current = draftPicks.value;
        const codexPick = current.codex.model === null && current.codex.effort === null ? null : current.codex;
        deps.pick.write(codexPick);
        if (deps.draftState !== undefined) {
            const picks: Partial<Record<ExternalRuntime, RuntimePick>> = {};
            for (const engine of externalRuntimes) {
                const value = current[engine];
                if (value.model !== null || value.effort !== null) picks[engine] = value;
            }
            deps.draftState.write({runtime: draftRuntime.value, picks, draftScope});
        }
    };

    const setDraftPick = (engine: ExternalRuntime, next: RuntimePick): void => {
        pickDecided[engine] = true;
        draftPicks.value = {...draftPicks.value, [engine]: next};
        persistDraftState();
    };

    const selectRuntime = (next: ExternalRuntime): void => {
        runtimeDecided = true;
        touched = true;
        if (draftRuntime.value === next) return;
        draftRuntime.value = next;
        notice.value = null;
        persistDraftState();
        if (drawn.value && selected.value === null) ensureOf(next);
    };

    const openFor = (targetRuntime: ExternalRuntime): void => {
        runtimeDecided = true;
        draftRuntime.value = targetRuntime;
        persistDraftState();
        if (selected.value !== null && item.value?.runtime !== targetRuntime) {
            touched = true;
            select(null);
        } else if (drawn.value) {
            ensureOf(targetRuntime);
        }
    };

    /** 刚换、列表里还没看到的：先按新的显示，接着再换也从它算起。 */
    const changing = shallowRef<{readonly chat: string; readonly pick: RuntimePick} | null>(null);
    const pick = computed((): RuntimePick => {
        if (selected.value === null) return draftPicks.value[draftRuntime.value];
        return changing.value?.chat === selected.value ? changing.value.pick : item.value?.pick ?? NO_PICK;
    });
    /** 下一轮实际用的，和服务端同一份算法（尊重逐模型启用开关与默认思考档覆盖）。 */
    const effectiveCatalog = computed(() => {
        const raw = currentStatus.value.catalog.value;
        if (raw === null) return null;
        const overrides = deps.modelOverridesFor?.(activeRuntime.value);
        return overrides === undefined ? raw : applyExternalModelSettings(raw, overrides);
    });
    const resolvedPick = computed(() => {
        const catalog = effectiveCatalog.value;
        return catalog === null ? NO_PICK : resolveRuntime(catalog, [pick.value, defaultsOf(activeRuntime.value)]);
    });
    const models = computed(() => effectiveCatalog.value?.models ?? []);
    const choose = async (patch: Partial<RuntimePick>): Promise<void> => {
        touched = true;
        settledFailure.value = open.value?.transcript.failure() ?? null;
        const next = {...pick.value, ...patch};
        const chat = selected.value;
        if (chat === null) {
            setDraftPick(draftRuntime.value, next);
            return;
        }
        const mine = {chat, pick: next};
        changing.value = mine;
        const result = await remote.configure(mine);
        if (result.ok) await refresh();
        else deps.notify(failed("externalChats.actionFailed", result.code));
        if (changing.value === mine) changing.value = null;
    };

    /** 上一轮的失败已经处理过（换了模型、重试成功）：同一次失败不再提。 */
    const settledFailure = shallowRef<ChatFailure | null>(null);
    const problem = computed((): ChatFailure | null => {
        if (blocked.value !== null) return blocked.value;
        const target = open.value;
        if (target === null || target.version.value === 0 || running.value !== null) return null;
        const failure = target.transcript.failure();
        if (failure === null || failure === settledFailure.value || !faultCodes.has(failure.code)) return null;
        // 过了官方说的恢复时刻就不再拦着发送。
        return failure.code === "usage-limit" && failure.resetsAt !== undefined && failure.resetsAt <= now.value ? null : failure;
    });
    const fresh = computed(() => {
        if (open.value === null) return true;
        if (open.value.state.value !== "ready" || running.value !== null || open.value.version.value === 0) return false;
        // 说了一句就被停下的不算新对话：那句话没有放回输入框，只在这一场里。
        const {transcript} = open.value;
        return !transcript.answered() && (transcript.failure() !== null || !transcript.messages().some((message) => message.kind === "user"));
    });

    // ─── 图片附件与发图门禁 ─────────────────────────────────────────────

    const hasDraftImages = computed(() => findPromptLinks(liveDraftText.value).some((link) => link.image && link.destination.startsWith(MEDIA_PREFIX)));
    const activeModelSupportsImages = computed((): boolean => {
        const list = models.value;
        if (list.length === 0) return true;
        const currentId = resolvedPick.value.model;
        const matched = currentId === null ? list[0] : list.find((model) => model.id === currentId);
        return (matched ?? list[0])?.supportsImages !== false;
    });
    const imageBlockedReason = computed((): TextRef | null => (
        hasDraftImages.value && !activeModelSupportsImages.value
            ? agentText("externalChats.imageUnsupportedNotice", {agent: EXTERNAL_RUNTIME_META[activeRuntime.value].name})
            : null
    ));

    const attachmentErrorText = (code: string): string => {
        switch (code) {
            case "too-large": return say("externalChats.attachment.tooLarge");
            case "unsupported-image": return say("externalChats.attachment.unsupported");
            case "invalid-image": return say("externalChats.attachment.invalid");
            default: return say("externalChats.attachment.failed", {code});
        }
    };

    const draftTargetOfUri = (uri: string): {readonly scope: string; readonly name: string} | null => {
        if (!uri.startsWith(MEDIA_PREFIX)) return null;
        const rest = uri.slice(MEDIA_PREFIX.length);
        const slash = rest.indexOf("/");
        if (slash <= 0 || rest.indexOf("/", slash + 1) >= 0) return null;
        const scope = rest.slice(0, slash);
        const name = rest.slice(slash + 1);
        return DRAFT_SCOPE_CHECK.test(scope) && name !== "" ? {scope, name} : null;
    };

    const setUpload = (entry: Uploading): void => {
        uploads.value = new Map(uploads.value).set(entry.localId, entry);
    };

    const startUpload = async (localId: string, file: File): Promise<void> => {
        touched = true;
        const targetChat = selected.value;
        const targetScope = targetChat ?? draftScope;
        const inTextLinks = findPromptLinks(draftText).filter((link) => link.image && link.destination.startsWith(MEDIA_PREFIX));
        const inTextUris = new Set(inTextLinks.map((link) => link.destination));
        const pendingCount = [...uploads.value.values()].filter((item) => (
            item.localId !== localId
            && (item.state === "uploading" || (item.state === "ready" && item.uploaded !== undefined && !inTextUris.has(item.uploaded.uri)))
        )).length;
        if (inTextLinks.length + pendingCount >= CHAT_IMAGE_LIMIT) {
            setUpload({localId, scope: targetScope, file, state: "failed", error: say("externalChats.attachment.tooMany", {max: CHAT_IMAGE_LIMIT})});
            return;
        }
        if (file.size > ATTACHMENT_LIMIT_BYTES) {
            setUpload({localId, scope: targetScope, file, state: "failed", error: say("externalChats.attachment.tooLarge")});
            return;
        }
        if (deps.attachments === undefined) {
            setUpload({localId, scope: targetScope, file, state: "failed", error: attachmentErrorText("unavailable")});
            return;
        }
        const pending: Uploading = {localId, scope: targetScope, file, state: "uploading"};
        setUpload(pending);
        const result = await deps.attachments.upload(targetScope, file);
        if (stopped || selected.value !== targetChat || uploads.value.get(localId) !== pending) {
            if (result.ok && !draftText.includes(result.value.uri)) {
                const draftTarget = draftTargetOfUri(result.value.uri);
                if (draftTarget !== null) void deps.attachments.removeDraft?.(draftTarget.scope, draftTarget.name);
            }
            return;
        }
        if (result.ok) {
            setUpload({...pending, state: "ready", uploaded: result.value});
            if (targetChat === null) persistDraftState();
        } else {
            setUpload({...pending, state: "failed", error: attachmentErrorText(result.code)});
        }
    };

    const removeUpload = (localId: string): void => {
        const entry = uploads.value.get(localId);
        if (entry === undefined) return;
        const next = new Map(uploads.value);
        next.delete(localId);
        uploads.value = next;
        if (entry.uploaded !== undefined && !draftText.includes(entry.uploaded.uri)) {
            const draftTarget = draftTargetOfUri(entry.uploaded.uri);
            if (draftTarget !== null) void deps.attachments?.removeDraft?.(draftTarget.scope, draftTarget.name);
        }
    };

    // ─── 动作 ───────────────────────────────────────────────────────────

    const failed = (key: "externalChats.sendFailed" | "externalChats.actionFailed", code: string): TextRef => {
        if (code === "agent-stopping") return agentText("externalChats.stopping");
        if (code === "project-not-found") return agentText("externalChats.projectGone");
        if (code === "invalid-attachment") return agentText("externalChats.invalidAttachment");
        if (code === "write-failed") return agentText("externalChats.writeFailed");
        return agentText(key, {code});
    };
    /** 发出去的话确认受理了才清输入框：没成时字与图片都在。 */
    const send = async (value: string): Promise<void> => {
        if (sending || value.trim() === "") return;
        if (value.length > CHAT_TEXT_LIMIT) {
            notice.value = agentText("conversation.reject.inputTooLarge");
            return;
        }
        if (imageBlockedReason.value !== null) {
            notice.value = imageBlockedReason.value;
            return;
        }
        const byUri = new Map<string, ChatImageAttachment>();
        for (const entry of uploads.value.values()) {
            if (entry.state === "ready" && entry.uploaded !== undefined) byUri.set(entry.uploaded.uri, entry.uploaded);
        }
        const attachments: ChatImageAttachment[] = findPromptLinks(value)
            .filter((link) => link.image && link.destination.startsWith(MEDIA_PREFIX))
            .map((link) => {
                const known = byUri.get(link.destination);
                return known === undefined
                    ? {uri: link.destination, from: link.start, to: link.end}
                    : {
                        uri: known.uri,
                        ...(known.name === undefined ? {} : {name: known.name}),
                        ...(known.mime === undefined ? {} : {mime: known.mime}),
                        ...(known.bytes === undefined ? {} : {bytes: known.bytes}),
                        ...(known.width === undefined ? {} : {width: known.width}),
                        ...(known.height === undefined ? {} : {height: known.height}),
                        from: link.start,
                        to: link.end,
                    };
            });
        if (attachments.length > CHAT_IMAGE_LIMIT) {
            notice.value = agentText("externalChats.attachment.tooMany", {max: CHAT_IMAGE_LIMIT});
            return;
        }
        sending = true;
        notice.value = null;
        try {
            const before = open.value;
            const startedFromNew = selected.value === null;
            const usedDraftScope = attachments.some((item) => item.uri.startsWith(`${MEDIA_PREFIX}${draftScope}/`));
            let chat = selected.value;
            const draftKey = newDraftKey();
            if (chat === null) {
                const engine = draftRuntime.value;
                const chosen = draftPicks.value[engine];
                const carrier = await lane?.carrier();
                if (carrier === null) {
                    notice.value = agentText("externalChats.noSession");
                    return;
                }
                const created = await remote.create({
                    project: deps.project,
                    ...(engine === "codex" ? {} : {runtime: engine}),
                    pick: chosen,
                    ...(carrier === undefined ? {} : {caller: carrier.caller, ...(carrier.botId === null ? {} : {botId: carrier.botId})}),
                });
                if (!created.ok) {
                    notice.value = failed("externalChats.sendFailed", created.code);
                    return;
                }
                chat = created.value.chat;
                if (draftPicks.value[engine] === chosen) setDraftPick(engine, NO_PICK);
                // 建的时候用户换到了别的对话：话照发，眼前的不动。
                if (open.value === before) {
                    await refresh();
                    select(chat, {keepDraft: true});
                }
            }
            const saidBefore = open.value?.transcript.messages().filter((message) => message.kind === "user").length ?? 0;
            const sent = await remote.send({chat, text: value, ...(attachments.length === 0 ? {} : {attachments})});
            if (!sent.ok) {
                if (startedFromNew && selected.value === chat) {
                    deps.drafts.write(chat, value);
                    deps.drafts.write(draftKey, "");
                }
                if (selected.value === chat) notice.value = failed("externalChats.sendFailed", sent.code);
                return;
            }
            if (startedFromNew) deps.drafts.write(draftKey, "");
            if (usedDraftScope) {
                draftScope = makeDraftScope();
                persistDraftState();
            }
            if (selected.value !== chat) return;
            uploads.value = new Map();
            setDraft("");
            noteDraft("");
            flushDraft();
            // 失败可能比发送的回应先到：那时输入框里还是这句话，没有放回，到这里补上。只认这次发出去的那一轮。
            const saidNow = open.value?.transcript.messages().filter((message) => message.kind === "user").length ?? 0;
            if (lane !== undefined && saidNow > saidBefore && running.value === null) giveBack();
        } finally {
            sending = false;
        }
    };
    const run = async (work: Promise<{readonly ok: true} | {readonly ok: false; readonly code: string}>): Promise<void> => {
        const result = await work;
        if (!result.ok) deps.notify(failed("externalChats.actionFailed", result.code));
    };
    const textOfUserMessage = (message: MessageView): string => (
        message.kind === "user" ? message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n") : ""
    );
    const messageText = (id: string): string => {
        const message = messages.value.find((candidate) => candidate.id === id);
        if (message === undefined) return "";
        return message.kind === "assistant" ? message.text : textOfUserMessage(message);
    };
    const toolText = (id: string): string => {
        const call = messages.value.flatMap((message) => (message.kind === "assistant" ? message.toolCalls : [])).find((candidate) => candidate.id === id);
        return call === undefined ? "" : JSON.stringify({args: call.args, result: call.result?.text ?? call.error}, null, 2);
    };
    /** `project://` 指对话绑的作品，不拿窗口的作品顶替。 */
    const openAddress = (address: string): void => {
        if (address.startsWith("project://") && item.value !== null && item.value.project?.id !== deps.project) notice.value = agentText("externalChats.otherProject");
        else deps.openAddress(address);
    };

    const act = (action: AgentViewAction): void => {
        switch (action.type) {
            case "session.create": touched = true; select(null); return;
            case "session.select": touched = true; select(action.sessionId); return;
            case "session.rename": void run(remote.rename({chat: action.sessionId, title: action.title})); return;
            case "session.archive": void run(remote.archive({chat: action.sessionId, archived: true})); return;
            case "session.restore": void run(remote.archive({chat: action.sessionId, archived: false})); return;
            case "composer.draftChanged":
                if (action.text !== "") touched = true;
                // 原地改、版本不变：已挂着的输入框不重载，之后新挂的从这里取到最新的字。
                draft.value.text = action.text;
                noteDraft(action.text);
                return;
            case "composer.fill": touched = true; setDraft(action.text); noteDraft(action.text); return;
            case "composer.attachmentAdded": void startUpload(action.localId, action.file); return;
            case "composer.attachmentRetry": {
                const entry = uploads.value.get(action.localId);
                if (entry !== undefined) void startUpload(action.localId, entry.file);
                return;
            }
            case "composer.attachmentRemoved": removeUpload(action.localId); return;
            case "composer.submit": touched = true; void send(action.text); return;
            case "composer.stop":
                if (selected.value === null || stopRequestedAt.value !== null) return;
                stopRequestedAt.value = deps.now();
                void run(remote.stop({chat: selected.value}));
                return;
            case "input.submit": {
                if (action.resolutions.kind !== "approval") return;
                const {decision, note} = action.resolutions;
                void deps.approvals.answer(action.batchKey, {decision, ...(note === undefined ? {} : {note})} satisfies ExternalAnswer);
                return;
            }
            case "wizard.state": wizardState.value = action.state; return;
            case "availability.act": {
                const engine = activeRuntime.value;
                if (action.action === "retry") {
                    if (open.value?.state.value === "failed") void load(open.value);
                    else {
                        const failure = open.value?.transcript.failure() ?? null;
                        const status = runtimes[engine];
                        if (failure?.code === "usage-limit") {
                            void status.prepare().then(() => {
                                if (status.failure.value === null) settledFailure.value = failure;
                            });
                            return;
                        }
                        // 重连着查：装好、登录都发生在程序外面，温着的旧进程不知道。查过了由 `verified` 放开；没过就说一声，否则点了像没反应。
                        void status.load({reconnect: true}).then(() => {
                            if (stopped || lane === undefined) return;
                            if (status.unreachable.value !== null) deps.notify(failed("externalChats.actionFailed", status.unreachable.value));
                            else if (status.failure.value !== null) deps.notify(agentText(`externalChats.failure.${status.failure.value.code}.title`, {agent: EXTERNAL_RUNTIME_META[engine].name}));
                        });
                    }
                } else if (action.action === "guide") deps.openLink(EXTERNAL_RUNTIME_META[engine].guideUrl);
                else if (action.action === "locate") openManagerOf(engine);
                else if (action.action === "restore" && selected.value !== null) act({type: "session.restore", sessionId: selected.value});
                return;
            }
            case "model.set": void choose({model: action.modelKey}); return;
            case "thinking.set": void choose({effort: action.level}); return;
            case "model.manage": openManagerOf(activeRuntime.value); return;
            case "message.copy": deps.copy(messageText(action.messageId)); return;
            case "tool.copy": deps.copy(toolText(action.toolCallId)); return;
            case "reference.open": openAddress(action.target); return;
            case "file.openDiff": openAddress(action.path); return;
            case "link.open": deps.openLink(action.href); return;
        }
    };

    // ─── 视图 ───────────────────────────────────────────────────────────

    const now = shallowRef(deps.now());

    const availability = computed((): Partial<AvailabilityView> => {
        const target = open.value;
        const retry = {id: "retry", label: say("externalChats.retry")};
        if (target?.state.value === "loading" && messages.value.length === 0) return {status: "loading"};
        if (target?.state.value === "failed") return {status: "load-error", message: say("externalChats.loadFailed"), actions: [retry]};
        if (item.value?.archived === true) return {status: "archived", message: say("externalChats.archived"), actions: [{id: "restore", label: say("externalChats.restore")}]};
        const failure = blocked.value;
        if (failure === null || lane !== undefined) return {};
        const engine = activeRuntime.value;
        return {
            status: "profile-unavailable",
            title: failureTitle(failure, engine),
            message: failureMessage(failure, engine),
            icon: "i-lucide-plug-zap",
            actions: [retry, ...(failure.code === "not-installed" ? [{id: "guide", label: say("externalChats.guide")}] : []), ...(LOCATABLE.has(failure.code) ? [{id: "locate", label: say("externalChats.locate")}] : [])],
        };
    });
    const phaseText = computed(() => {
        const phase = open.value?.version.value === undefined ? "requesting" : open.value.transcript.phase();
        return say(phase === "requesting" ? "conversation.phase.requesting" : phase === "tools" ? "conversation.phase.tools" : "conversation.phase.streaming");
    });

    const recall = computed((): string[] => {
        const list = messages.value;
        const seen = new Set<string>();
        for (let index = list.length - 1; index >= 0 && seen.size < RECALL_LIMIT; index -= 1) {
            const message = list[index]!;
            if (message.kind !== "user") continue;
            const text = textOfUserMessage(message);
            if (text !== "") seen.add(text);
        }
        return [...seen];
    });

    const attachmentStates = computed((): PromptAttachment[] => [...uploads.value.values()].map((entry) => (
        entry.state === "ready"
            ? {localId: entry.localId, state: "ready" as const, target: entry.uploaded!.uri}
            : entry.state === "failed"
                ? {localId: entry.localId, state: "failed" as const, error: entry.error ?? ""}
                : {localId: entry.localId, state: "uploading" as const}
    )));

    const ctx = computed((): AgentConversationContext => {
        const target = open.value;
        const since = running.value;
        const waiting = approvals.value.length > 0;
        const idle = since === null;
        const meta = EXTERNAL_RUNTIME_META[activeRuntime.value];
        const activeNotice = notice.value ?? imageBlockedReason.value;
        return createAgentContext({
            session: target === null ? null : {id: target.id, title: item.value?.title ?? "", summary: "", profileName: meta.name, profileIcon: meta.icon, archived: item.value?.archived === true, summaryState: "idle"},
            availability: availability.value,
            // 触发菜单、命令都不给：`@`、`$`、`/` 照原样发给外部引擎；图片附件支持粘贴、拖拽与选择。
            interaction: {
                canSend: true,
                canStop: true,
                canAnswer: true,
                canRegisterImages: true,
                triggers: [],
                commands: [],
                placement: "wizard",
                canCreate: true,
                canChangeRuntime: blocked.value === null,
                canManageModels: true,
            },
            run: idle ? {} : {status: stopRequestedAt.value !== null ? "stopping" : waiting ? "waiting" : "running", phase: phaseText.value, startedAt: since},
            messages: messages.value,
            ...(target === null ? {} : {runSpans: target.transcript.runSpans()}),
            pendingInputs: [...approvals.value],
            wizardState: wizardState.value,
            ...(stopRequestedAt.value === null ? {} : {stopRequestedAt: stopRequestedAt.value}),
            composer: {
                draft: draft.value,
                recall: recall.value,
                attachments: attachmentStates.value,
                models: models.value.map(({id, name, supportsImages}) => ({key: id, label: name, supportsImages: supportsImages !== false})),
                modelKey: resolvedPick.value.model,
                thinkingLevels: [...models.value.find(({id}) => id === resolvedPick.value.model)?.efforts ?? []],
                thinking: resolvedPick.value.effort,
                ...(imageBlockedReason.value === null ? {} : {sendBlockedReason: imageBlockedReason.value}),
                ...(activeNotice === null ? {} : {notice: activeNotice}),
            },
            now: now.value,
        });
    });

    const welcome = computed((): AgentWelcomeView => {
        const recent = inScope.value.filter((chat) => !chat.archived).toSorted((a, b) => b.updatedAt - a.updatedAt);
        const meta = EXTERNAL_RUNTIME_META[activeRuntime.value];
        return {
            title: say("externalChats.welcome", {agent: meta.name}),
            recent: recent.slice(0, RECENT_LIMIT).map((chat) => ({id: chat.id, title: chat.title, at: chat.updatedAt})),
            total: recent.length,
            // 指令都是对着作品说的；用不了时不摆。
            starters: deps.project === null || blocked.value !== null ? [] : [
                {text: say("externalChats.starters.read"), icon: "i-lucide-book-open-text"},
                {text: say("externalChats.starters.fix"), icon: "i-lucide-search-check"},
                {text: say("externalChats.starters.list"), icon: "i-lucide-list-checks"},
            ],
        };
    });

    let restoring = false;
    /** 视图第一次画出来：恢复上次选着的引擎与对话，只对当前活动引擎问能不能用（不平白启动没用的另一个进程）。 */
    const enter = async (): Promise<void> => {
        if (restoring) {
            currentStatus.value.ensure();
            return;
        }
        restoring = true;
        const [last, saved, legacyPicked, savedState] = await Promise.all([
            deps.recent.read(),
            deps.drafts.read(NEW_DRAFT),
            deps.pick.read(),
            deps.draftState?.read() ?? Promise.resolve(null),
            refresh(),
        ]);
        if (!runtimeDecided && isRuntime(savedState?.runtime)) draftRuntime.value = savedState.runtime;
        if (!touched && typeof savedState?.draftScope === "string" && DRAFT_SCOPE_CHECK.test(savedState.draftScope)) {
            draftScope = savedState.draftScope;
        }
        const nextPicks = {...draftPicks.value};
        if (!pickDecided.codex) {
            const storedCodex = savedState?.picks?.codex ?? legacyPicked;
            if (storedCodex != null) nextPicks.codex = storedCodex;
        }
        if (!pickDecided.antigravity && savedState?.picks?.antigravity != null) {
            nextPicks.antigravity = savedState.picks.antigravity;
        }
        draftPicks.value = nextPicks;
        if (!touched) {
            const matched = last === null ? undefined : chats.value.find((chat) => chat.id === last);
            if (matched !== undefined) select(matched.id);
            else if (saved !== null && saved !== "") {
                adoptDraftScopeFromText(saved);
                setDraft(saved);
            }
        }
        ensureOf(activeRuntime.value);
    };

    /** 一轮失败、一个字都没回：把那句话放回输入框，改好原因就能再发。用户已经在写别的时不动。 */
    const giveBack = (): void => {
        const target = open.value;
        if (target === null || target.transcript.failure() === null || target.transcript.answered("last") || draftText !== "") return;
        const said = target.transcript.messages().findLast((message) => message.kind === "user");
        const value = said === undefined ? "" : textOfUserMessage(said);
        if (value === "") return;
        setDraft(value);
        noteDraft(value);
    };

    return {
        ctx,
        welcome,
        selected: selected as Readonly<ShallowRef<string | null>>,
        draftRuntime: draftRuntime as Readonly<ShallowRef<ExternalRuntime>>,
        activeRuntime,
        list: {
            items, query, showArchived, loading, error: listError,
            scope: computed(() => (deps.project === null ? null : {value: scope.value})),
            setScope: (value) => {
                scope.value = value;
            },
            profiles: profileFilters,
            toggleProfile,
        },
        codex,
        antigravity,
        runtimes,
        unread: computed(() => inScope.value.filter((chat) => chat.unread && !chat.archived && chat.id !== shown.value).length),
        drawn,
        shown,
        setVisible(state) {
            const entering = state.drawn && !drawn.value;
            drawn.value = state.drawn;
            watched.value = state.drawn && state.watched;
            // 通道开哪一场由承载它的内置会话定，不恢复上次的。
            if (entering && lane === undefined) void enter();
        },
        selectRuntime,
        openFor,
        runtimeOf,
        act,
        items: chats,
        picked: resolvedPick,
        chosenEffort: computed(() => pick.value.effort),
        problem,
        failureTitle: (failure, engine = activeRuntime.value) => failureTitle(failure, engine),
        failureMessage: (failure, engine = activeRuntime.value) => failureMessage(failure, engine),
        fresh,
        choose,
        refresh,
        async stash(files) {
            if (files.length === 0) return {uris: [], drop: () => undefined};
            const upload = deps.attachments?.upload;
            if (upload === undefined) return null;
            const place = makeDraftScope();
            const saved = await Promise.all(files.map((file) => upload(place, file)));
            const uris = saved.flatMap((entry) => (entry.ok ? [entry.value.uri] : []));
            const drop = (): void => {
                for (const target of new Set(uris).values()) {
                    const found = draftTargetOfUri(target);
                    if (found !== null) void deps.attachments?.removeDraft?.(found.scope, found.name);
                }
            };
            if (uris.length === files.length) return {uris, drop};
            drop();
            return null;
        },
        adopt(chat, value) {
            touched = true;
            select(chat);
            uploads.value = new Map();
            setDraft(value);
            noteDraft(value);
        },
        readDraft: (key) => deps.drafts.read(key),
        writeDraft: (key, value) => deps.drafts.write(key, value),
        begin(runtime, next, value) {
            touched = true;
            if (selected.value !== null) select(null);
            else flushDraft();
            uploads.value = new Map();
            notice.value = null;
            draftScope = makeDraftScope();
            draftRuntime.value = runtime;
            draftPicks.value = {...draftPicks.value, [runtime]: next};
            setDraft(value);
            noteDraft(value);
        },
        leave() {
            if (selected.value !== null) select(null);
            flushDraft();
            setDraft("");
            uploads.value = new Map();
            notice.value = null;
        },
        forgetDraft: (key) => deps.drafts.write(key, ""),
        draftText: () => draftText,
        async archive(chat) {
            await run(remote.archive({chat, archived: true}));
            await refresh();
        },
        async remove(chat) {
            const result = await remote.remove({chat});
            if (!result.ok) {
                deps.notify(failed("externalChats.actionFailed", result.code));
                return;
            }
            if (selected.value === chat) select(null);
            await refresh();
        },
        async start(signal) {
            const effects = effectScope(true);
            let cancelTick: (() => void) | null = null;
            effects.run(() => {
                // 一轮收口：停止的等待结束。
                watch(running, (since) => {
                    if (since !== null) return;
                    stopRequestedAt.value = null;
                    if (lane !== undefined && open.value?.state.value === "ready") giveBack();
                });
                // 眼前这场看到哪里了。在跑时不用报：没看过只按一轮结束算。
                const seq = computed(() => (watched.value && running.value === null && open.value?.state.value === "ready" ? {chat: open.value.id, seq: open.value.version.value === 0 ? 0 : open.value.transcript.lastSeq()} : null));
                watch(() => (seq.value === null ? null : `${seq.value.chat} ${String(seq.value.seq)}`), () => {
                    if (seq.value !== null && seq.value.seq > 0) void remote.seen(seq.value);
                });
                // 换了某个引擎的程序位置：问过该引擎的就接着问新的那个，设置页与对话里看到的一起变；没问过的不为这个去起子进程。
                for (const engine of lane === undefined ? externalRuntimes : []) {
                    watch(() => executableOf(engine), () => {
                        if (runtimes[engine].asked()) void runtimes[engine].load();
                    });
                }
                // 登录好了、程序又能用了：上一轮因为它没成的不再拦着发送。额度不在此列，能登录不等于有额度。
                // 没装、位置无效是核对本身就能断定的，通过一次就是好了；别的要看 `recovered`，否则每轮说完的自动刷新会把刚出的纸签收走。
                watch(() => [activeRuntime.value, currentStatus.value.verified.value] as const, ([engine, passed], [lastEngine]) => {
                    const failure = open.value?.transcript.failure() ?? null;
                    if (engine !== lastEngine || passed === null || failure === null || failure.code === "usage-limit") return;
                    if (passed.recovered || failure.code === "not-installed" || failure.code === "invalid-path") settledFailure.value = failure;
                });
                // 用时与列表的时间跟着走；没有画着、没有在跑时不走。
                watch([drawn, running] as const, ([visible, since]) => {
                    cancelTick?.();
                    cancelTick = null;
                    now.value = deps.now();
                    if (!visible) return;
                    const every = since === null ? 30 * TICK_MS : TICK_MS;
                    const tick = (): void => {
                        now.value = deps.now();
                        cancelTick = deps.schedule(tick, every);
                    };
                    cancelTick = deps.schedule(tick, every);
                }, {immediate: true});
            });
            signal.addEventListener("abort", () => {
                stopped = true;
                effects.stop();
                cancelTick?.();
                flushDraft();
                open.value?.release();
            }, {once: true});
            const subscription = await remote.events.changed.subscribe({}, () => void refresh(), {
                onResync: () => void refresh(),
                onEnd: (reason) => {
                    if (!stopped && reason !== "server-restarted") deps.report("external-chats-stream-ended", String(reason));
                },
            });
            if (!subscription.ok) {
                if (stopped) return;
                deps.report("external-chats-subscribe-failed", subscription.code);
                return;
            }
            if (signal.aborted) {
                stopped = true;
                subscription.value.release();
                return;
            }
            signal.addEventListener("abort", () => subscription.value.release(), {once: true});
            await refresh();
        },
    };
}
