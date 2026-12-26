/**
 * 外部对话视图的数据与动作（docs/specs/agent/external-sessions.md）：列表、眼前这一场的记录、发话与停止、审批、草稿、各官方引擎（Codex、
 * Antigravity）能不能用与新对话引擎切换。整个窗口一份，视图卸载再挂上还在原处。画在页面上的是 `ExternalChatsHost.vue`。
 *
 * 用 `bun test` 能导入，所以不碰 `.vue` 与 DOM。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {createAgentContext} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentSessionListItem, AgentViewAction, AgentWelcomeView, AvailabilityView, JsonValue, MessageView, SessionPanelFilter} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {TextResolver} from "nbook/shared/localized-text";

import {CHAT_TEXT_LIMIT, externalRuntimes, resolveRuntime} from "../shared/external-chats";
import type {ChatFailure, ChatFailureCode, ChatItem, ChatRecordItem, externalChatsContract, ExternalRuntime, RuntimePick} from "../shared/external-chats";
import {agentText} from "../shared/text";
import {createCodexStatus} from "./codex-status";
import type {CodexStatus} from "./codex-status";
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

export interface ExternalDraftState {
    readonly runtime: ExternalRuntime;
    readonly picks: Partial<Record<ExternalRuntime, RuntimePick>>;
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
    /** 双引擎新对话状态：记住上次选中的引擎与每个引擎未发出去的模型、思考等级。 */
    readonly draftState?: {read(): Promise<Partial<ExternalDraftState> | null>; write(state: ExternalDraftState): void};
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
    readonly notify: (message: TextRef) => void;
    readonly report: (code: string, message: string) => void;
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
    const refresh = async (): Promise<void> => {
        asked += 1;
        const mine = asked;
        const result = await remote.list({});
        if (stopped || mine < adopted) return;
        adopted = mine;
        loading.value = false;
        listError.value = result.ok ? null : say("externalChats.listFailed", {code: result.code});
        if (!result.ok) return;
        chats.value = result.value.items;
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

    const codex = createCodexStatus(remote, deps.report, "codex");
    const antigravity = createCodexStatus(remote, deps.report, "antigravity");
    const runtimes: Readonly<Record<ExternalRuntime, CodexStatus>> = {codex, antigravity};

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
    const wizardState = shallowRef<JsonValue | undefined>(undefined);
    let draftText = "";
    /** 用户选过或写过：晚到的“上次开着的那一场”与存着的草稿不再盖上来。 */
    let touched = false;

    const runtimeOf = (chatId: string): ExternalRuntime => chats.value.find((chat) => chat.id === chatId)?.runtime ?? "codex";

    const catchUp = async (target: Open): Promise<void> => {
        target.waiting ??= [];
        if (target.reading) {
            target.again = true;
            return;
        }
        target.reading = true;
        try {
            do {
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
            } while (target.again);
            for (const record of target.waiting) target.transcript.apply(record);
            target.waiting = null;
            target.state.value = "ready";
            target.version.value += 1;
        } finally {
            target.reading = false;
        }
    };
    const load = async (target: Open): Promise<void> => {
        target.state.value = "loading";
        // 先订阅再读：反过来，两步之间写下的会漏掉。
        const subscription = await remote.events.log.subscribe({chat: target.id}, (record) => {
            if (target.waiting !== null) {
                target.waiting.push(record);
                return;
            }
            target.transcript.apply(record);
            target.version.value += 1;
        }, {onResync: () => void catchUp(target)});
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
        unsaved = {chat: selected.value ?? NEW_DRAFT, text: value};
        cancelSave ??= deps.schedule(flushDraft, DRAFT_SAVE_DELAY_MS);
    };
    const setDraft = (value: string): void => {
        draftText = value;
        draft.value = {text: value, version: draft.value.version + 1};
    };

    /** 换到一场对话；null 是新对话。`keepDraft`：刚从新对话里发出第一句，输入框里的字还没交出去。 */
    function select(id: string | null, {keepDraft = false}: {readonly keepDraft?: boolean} = {}): void {
        if (id === selected.value) return;
        flushDraft();
        open.value?.release();
        notice.value = null;
        stopRequestedAt.value = null;
        wizardState.value = undefined;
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
            if (drawn.value) runtimes[runtimeOf(target.id)].ensure();
            void load(target);
        } else if (drawn.value) {
            runtimes[draftRuntime.value].ensure();
        }
        if (keepDraft) return;
        setDraft("");
        void deps.drafts.read(id ?? NEW_DRAFT).then((value) => {
            if (value !== null && value !== "" && open.value === target && draftText === "") setDraft(value);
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
        const current = draftPicks.value;
        const codexPick = current.codex.model === null && current.codex.effort === null ? null : current.codex;
        deps.pick.write(codexPick);
        if (deps.draftState !== undefined) {
            const picks: Partial<Record<ExternalRuntime, RuntimePick>> = {};
            for (const engine of externalRuntimes) {
                const value = current[engine];
                if (value.model !== null || value.effort !== null) picks[engine] = value;
            }
            deps.draftState.write({runtime: draftRuntime.value, picks});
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
        if (drawn.value && selected.value === null) runtimes[next].ensure();
    };

    const openFor = (targetRuntime: ExternalRuntime): void => {
        runtimeDecided = true;
        draftRuntime.value = targetRuntime;
        persistDraftState();
        if (selected.value !== null && item.value?.runtime !== targetRuntime) {
            touched = true;
            select(null);
        } else if (drawn.value) {
            runtimes[targetRuntime].ensure();
        }
    };

    /** 刚换、列表里还没看到的：先按新的显示，接着再换也从它算起。 */
    const changing = shallowRef<{readonly chat: string; readonly pick: RuntimePick} | null>(null);
    const pick = computed((): RuntimePick => {
        if (selected.value === null) return draftPicks.value[draftRuntime.value];
        return changing.value?.chat === selected.value ? changing.value.pick : item.value?.pick ?? NO_PICK;
    });
    /** 下一轮实际用的，和服务端同一份算法。 */
    const resolvedPick = computed(() => {
        const catalog = currentStatus.value.catalog.value;
        return catalog === null ? NO_PICK : resolveRuntime(catalog, [pick.value, defaultsOf(activeRuntime.value)]);
    });
    const models = computed(() => currentStatus.value.catalog.value?.models ?? []);
    const choose = async (patch: Partial<RuntimePick>): Promise<void> => {
        touched = true;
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

    // ─── 动作 ───────────────────────────────────────────────────────────

    const failed = (key: "externalChats.sendFailed" | "externalChats.actionFailed", code: string): TextRef => {
        if (code === "agent-stopping") return agentText("externalChats.stopping");
        if (code === "project-not-found") return agentText("externalChats.projectGone");
        return agentText(key, {code});
    };
    /** 发出去的话确认受理了才清输入框：没成时字还在。 */
    const send = async (value: string): Promise<void> => {
        if (sending || value.trim() === "") return;
        if (value.length > CHAT_TEXT_LIMIT) {
            notice.value = agentText("conversation.reject.inputTooLarge");
            return;
        }
        sending = true;
        notice.value = null;
        try {
            const before = open.value;
            let chat = selected.value;
            if (chat === null) {
                const engine = draftRuntime.value;
                const chosen = draftPicks.value[engine];
                const created = await remote.create({project: deps.project, ...(engine === "codex" ? {} : {runtime: engine}), pick: chosen});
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
                    deps.drafts.write(NEW_DRAFT, "");
                }
            }
            const sent = await remote.send({chat, text: value});
            if (selected.value !== chat) return;
            if (!sent.ok) {
                notice.value = failed("externalChats.sendFailed", sent.code);
                return;
            }
            setDraft("");
            noteDraft("");
            flushDraft();
        } finally {
            sending = false;
        }
    };
    const run = async (work: Promise<{readonly ok: true} | {readonly ok: false; readonly code: string}>): Promise<void> => {
        const result = await work;
        if (!result.ok) deps.notify(failed("externalChats.actionFailed", result.code));
    };
    const messageText = (id: string): string => {
        const message = messages.value.find((candidate) => candidate.id === id);
        if (message?.kind === "assistant") return message.text;
        return message?.kind === "user" ? message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n") : "";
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
                    else void runtimes[engine].prepare();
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
        if (failure === null) return {};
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

    const ctx = computed((): AgentConversationContext => {
        const target = open.value;
        const since = running.value;
        const waiting = approvals.value.length > 0;
        const idle = since === null;
        const meta = EXTERNAL_RUNTIME_META[activeRuntime.value];
        const seen = new Set<string>();
        for (const message of messages.value.toReversed()) {
            if (message.kind === "user" && seen.size < RECALL_LIMIT) seen.add(messageText(message.id));
        }
        return createAgentContext({
            session: target === null ? null : {id: target.id, title: item.value?.title ?? "", summary: "", profileName: meta.name, profileIcon: meta.icon, archived: item.value?.archived === true, summaryState: "idle"},
            availability: availability.value,
            // 触发菜单、命令都不给：`@`、`$`、`/` 照原样发给外部引擎。
            interaction: {canSend: true, canStop: true, canAnswer: true, triggers: [], commands: [], placement: "wizard", canCreate: true, canChangeRuntime: blocked.value === null, canManageModels: true},
            run: idle ? {} : {status: stopRequestedAt.value !== null ? "stopping" : waiting ? "waiting" : "running", phase: phaseText.value, startedAt: since},
            messages: messages.value,
            ...(target === null ? {} : {runSpans: target.transcript.runSpans()}),
            pendingInputs: [...approvals.value],
            wizardState: wizardState.value,
            ...(stopRequestedAt.value === null ? {} : {stopRequestedAt: stopRequestedAt.value}),
            composer: {
                draft: draft.value,
                recall: [...seen],
                models: models.value.map(({id, name}) => ({key: id, label: name, supportsImages: true})),
                modelKey: resolvedPick.value.model,
                thinkingLevels: [...models.value.find(({id}) => id === resolvedPick.value.model)?.efforts ?? []],
                thinking: resolvedPick.value.effort,
                ...(notice.value === null ? {} : {notice: notice.value}),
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
            else if (saved !== null && saved !== "") setDraft(saved);
        }
        currentStatus.value.ensure();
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
        shown,
        setVisible(state) {
            const entering = state.drawn && !drawn.value;
            drawn.value = state.drawn;
            watched.value = state.drawn && state.watched;
            if (entering) void enter();
        },
        selectRuntime,
        openFor,
        runtimeOf,
        act,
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
                    if (since === null) stopRequestedAt.value = null;
                });
                // 眼前这场看到哪里了。在跑时不用报：没看过只按一轮结束算。
                const seq = computed(() => (watched.value && running.value === null && open.value?.state.value === "ready" ? {chat: open.value.id, seq: open.value.version.value === 0 ? 0 : open.value.transcript.lastSeq()} : null));
                watch(() => (seq.value === null ? null : `${seq.value.chat} ${String(seq.value.seq)}`), () => {
                    if (seq.value !== null && seq.value.seq > 0) void remote.seen(seq.value);
                });
                // 换了某个引擎的程序位置：问过该引擎的就接着问新的那个，设置页与对话里看到的一起变；没问过的不为这个去起子进程。
                for (const engine of externalRuntimes) {
                    watch(() => executableOf(engine), () => {
                        if (runtimes[engine].asked()) void runtimes[engine].load();
                    });
                }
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
            const subscription = await remote.events.changed.subscribe({}, () => void refresh(), {onResync: () => void refresh()});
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
