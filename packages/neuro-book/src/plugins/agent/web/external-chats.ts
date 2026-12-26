/**
 * 外部对话视图的数据与动作（docs/specs/agent/external-sessions.md）：列表、眼前这一场的记录、发话与停止、审批、草稿、能不能用。整个窗口
 * 一份，视图卸载再挂上还在原处。画在页面上的是 `ExternalChatsHost.vue`。
 *
 * 用 `bun test` 能导入，所以不碰 `.vue` 与 DOM。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import {createAgentContext} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentSessionListItem, AgentViewAction, AgentWelcomeView, AvailabilityView, JsonValue, MessageView} from "@notnotype/nb-agent-ui";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {TextResolver} from "nbook/shared/localized-text";

import {CHAT_TEXT_LIMIT, resolveRuntime} from "../shared/external-chats";
import type {ChatFailure, ChatFailureCode, ChatItem, ChatRecordItem, externalChatsContract, RuntimePick} from "../shared/external-chats";
import {agentText} from "../shared/text";
import {createCodexStatus} from "./codex-status";
import type {CodexStatus} from "./codex-status";
import type {ExternalAnswer, ExternalApprovals} from "./external-approvals";
import {createChatTranscript} from "./external-chat-messages";
import type {ChatTranscript} from "./external-chat-messages";

export const CODEX_NAME = "Codex";
export const CODEX_ICON = "i-lucide-square-terminal";
/** 官方的安装与登录说明。 */
export const GUIDE_URL = "https://developers.openai.com/codex/cli";

const TICK_MS = 1000;
const DRAFT_SAVE_DELAY_MS = 500;
const RECENT_LIMIT = 3;
const RECALL_LIMIT = 50;
/** 还没有对话时写的草稿存在这个名字下。 */
const NEW_DRAFT = "chat-new";
const NO_PICK: RuntimePick = {model: null, effort: null};
/** 改程序位置能解决的失败：提示里给“填写程序位置”。 */
const LOCATABLE: ReadonlySet<ChatFailureCode> = new Set(["not-installed", "invalid-path", "start-failed"]);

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
    /** 新对话选好、还没发出去的模型与思考等级：和草稿一样存在本机，刷新之后还在；null 是没有选。 */
    readonly pick: {read(): Promise<RuntimePick | null>; write(pick: RuntimePick | null): void};
    readonly copy: (text: string) => void;
    readonly openLink: (href: string) => void;
    readonly openAddress: (address: string) => void;
    /** 打开设置里的 Codex 一段：程序的位置、默认的模型与额度都在那里。 */
    readonly openManager: () => void;
    /** 设置里新对话默认用的模型与思考等级；响应式。 */
    readonly defaults: () => RuntimePick;
    /** 设置里填的 Codex 程序位置；响应式。 */
    readonly executable: () => string;
    readonly notify: (message: TextRef) => void;
    readonly report: (code: string, message: string) => void;
}

export interface ExternalChats {
    readonly ctx: ComputedRef<AgentConversationContext>;
    readonly welcome: ComputedRef<AgentWelcomeView>;
    /** 正开着的那一场；还没有选（新对话）时为 null。 */
    readonly selected: Readonly<ShallowRef<string | null>>;
    readonly list: {
        readonly items: ComputedRef<readonly AgentSessionListItem[]>;
        readonly query: Ref<string>;
        /** 没有打开作品时为 null：没有范围可选。 */
        readonly scope: ComputedRef<{value: "project" | "all"} | null>;
        setScope(scope: "project" | "all"): void;
        readonly showArchived: Ref<boolean>;
        readonly loading: Readonly<ShallowRef<boolean>>;
        readonly error: Readonly<ShallowRef<string | null>>;
    };
    /** 能不能用、模型清单、账号与额度；设置页与额度弹层也看它。 */
    readonly codex: CodexStatus;
    /** 有几场有没看过的回复：视图入口的角标。 */
    readonly unread: ComputedRef<number>;
    /** 视图正画着哪一场；没画着时为 null。底部的审批卡据此让开。 */
    readonly shown: ComputedRef<string | null>;
    /** 视图此刻看不看得见（页面切到后台不算看得见）。 */
    setVisible(state: {readonly drawn: boolean; readonly watched: boolean}): void;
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

export function createExternalChats(deps: ExternalChatsDeps): ExternalChats {
    const {remote, text} = deps;
    const say = (key: Parameters<typeof agentText>[0], params?: Parameters<typeof agentText>[1]): string => text.t(agentText(key, params));

    // ─── 列表 ───────────────────────────────────────────────────────────

    const chats = shallowRef<readonly ChatItem[]>([]);
    const loading = shallowRef(true);
    const listError = shallowRef<string | null>(null);
    const query = shallowRef("");
    const showArchived = shallowRef(false);
    const scope = shallowRef<"project" | "all">(deps.project === null ? "all" : "project");
    const inScope = computed(() => (scope.value === "all" ? chats.value : chats.value.filter((chat) => chat.project?.id === deps.project)));

    // `changed` 连着来时先发的可能后到：比已采用的那次更早发出的不要。后面又发了一次不是丢掉这次的理由：等 `refresh` 的调用方
    // 接着就要看列表（回到上次那一场、刚建的那一场），读成功后 `chats` 至少和发出时一样新。
    let asked = 0;
    let adopted = 0;
    const refresh = async (): Promise<void> => {
        asked += 1;
        const mine = asked;
        const result = await remote.list({});
        if (mine < adopted) return;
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
        return inScope.value
            .filter((chat) => (showArchived.value || !chat.archived) && (needle === "" || chat.title.toLowerCase().includes(needle)))
            .map((chat) => ({
                id: chat.id,
                title: chat.title,
                ...(scope.value === "all" && chat.project?.name != null ? {description: chat.project.name} : {}),
                updatedAt: chat.updatedAt,
                status: chat.waiting ? "waiting" as const : chat.running ? "running" as const : chat.outcome === "failed" ? "error" as const : chat.outcome === "interrupted" ? "interrupted" as const : "idle" as const,
                icon: CODEX_ICON,
                iconTitle: CODEX_NAME,
                ...(chat.archived ? {archived: true} : {}),
                ...(chat.unread && chat.id !== shown.value ? {unread: true} : {}),
            }))
            .sort((a, b) => b.updatedAt - a.updatedAt);
    });

    // ─── 能不能用 ───────────────────────────────────────────────────────

    const codex = createCodexStatus(remote, deps.report);
    /** null 是还没问过或能用。没问完时照常能写能发：发出去还会再核对一次。 */
    const blocked = codex.failure;

    const failureTitle = (failure: ChatFailure): string => say(`externalChats.failure.${failure.code}.title`);
    const failureMessage = (failure: ChatFailure): string => (failure.code === "usage-limit" && failure.resetsAt !== undefined
        ? say("externalChats.resetsAt", {time: deps.formatTime(failure.resetsAt)})
        : say(`externalChats.failure.${failure.code}.message`));
    /** 消息流里的一句。没有归类的那些把 Codex 的原话写出来，别的只写怎么办。 */
    const failureText = (failure: ChatFailure): string => (failure.code === "failed" && failure.detail !== undefined
        ? `${failureTitle(failure)}：${failure.detail}`
        : `${failureTitle(failure)}。${failureMessage(failure)}`);

    // ─── 眼前这一场 ─────────────────────────────────────────────────────

    const open = shallowRef<Open | null>(null);
    const selected = computed(() => open.value?.id ?? null);
    const item = computed(() => chats.value.find((chat) => chat.id === selected.value) ?? null);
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
                    if (open.value !== target) return;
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
            if (open.value === target) target.state.value = "failed";
            deps.report("external-chat-subscribe-failed", `${target.id}: ${subscription.code}`);
            return;
        }
        if (open.value !== target) {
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
        const target: Open | null = id === null ? null : {id, transcript: createChatTranscript(failureText), waiting: [], reading: false, again: false, release: () => undefined, state: shallowRef("loading"), version: shallowRef(0)};
        open.value = target;
        deps.recent.write(id);
        if (target !== null) void load(target);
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

    // ─── 模型与思考等级 ─────────────────────────────────────────────────

    /** 新对话还没建时选的；建的时候带过去。和新对话的草稿一样，选了别的对话再回来还在。 */
    const draftPick = shallowRef<RuntimePick>(NO_PICK);
    /** 这个窗口里已经定过（选过，或带着它建了对话）：晚到的存着的那份不再盖上来。 */
    let pickDecided = false;
    const setDraftPick = (next: RuntimePick): void => {
        pickDecided = true;
        draftPick.value = next;
        deps.pick.write(next.model === null && next.effort === null ? null : next);
    };
    /** 刚换、列表里还没看到的：先按新的显示，接着再换也从它算起。 */
    const changing = shallowRef<{readonly chat: string; readonly pick: RuntimePick} | null>(null);
    const pick = computed((): RuntimePick => {
        if (selected.value === null) return draftPick.value;
        return changing.value?.chat === selected.value ? changing.value.pick : item.value?.pick ?? NO_PICK;
    });
    /** 下一轮实际用的，和服务端同一份算法。 */
    const runtime = computed(() => (codex.catalog.value === null ? NO_PICK : resolveRuntime(codex.catalog.value, [pick.value, deps.defaults()])));
    const models = computed(() => codex.catalog.value?.models ?? []);
    const choose = async (patch: Partial<RuntimePick>): Promise<void> => {
        touched = true;
        const next = {...pick.value, ...patch};
        const chat = selected.value;
        if (chat === null) {
            setDraftPick(next);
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
                const chosen = draftPick.value;
                const created = await remote.create({project: deps.project, pick: chosen});
                if (!created.ok) {
                    notice.value = failed("externalChats.sendFailed", created.code);
                    return;
                }
                chat = created.value.chat;
                if (draftPick.value === chosen) setDraftPick(NO_PICK);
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
            case "availability.act":
                if (action.action === "retry") {
                    if (open.value?.state.value === "failed") void load(open.value);
                    else void codex.prepare();
                } else if (action.action === "guide") deps.openLink(GUIDE_URL);
                else if (action.action === "locate") deps.openManager();
                else if (action.action === "restore" && selected.value !== null) act({type: "session.restore", sessionId: selected.value});
                return;
            case "model.set": void choose({model: action.modelKey}); return;
            case "thinking.set": void choose({effort: action.level}); return;
            case "model.manage": deps.openManager(); return;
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
        return {
            status: "profile-unavailable",
            title: failureTitle(failure),
            message: failureMessage(failure),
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
        const seen = new Set<string>();
        for (const message of messages.value.toReversed()) {
            if (message.kind === "user" && seen.size < RECALL_LIMIT) seen.add(messageText(message.id));
        }
        return createAgentContext({
            session: target === null ? null : {id: target.id, title: item.value?.title ?? "", summary: "", profileName: CODEX_NAME, profileIcon: CODEX_ICON, archived: item.value?.archived === true, summaryState: "idle"},
            availability: availability.value,
            // 触发菜单、命令都不给：`@`、`$`、`/` 照原样发给 Codex。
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
                modelKey: runtime.value.model,
                thinkingLevels: [...models.value.find(({id}) => id === runtime.value.model)?.efforts ?? []],
                thinking: runtime.value.effort,
                ...(notice.value === null ? {} : {notice: notice.value}),
            },
            now: now.value,
        });
    });

    const welcome = computed((): AgentWelcomeView => {
        const recent = inScope.value.filter((chat) => !chat.archived).toSorted((a, b) => b.updatedAt - a.updatedAt);
        return {
            title: say("externalChats.welcome"),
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
    /** 视图第一次画出来：问一次能不能用，回到上次开着的那一场。 */
    const enter = async (): Promise<void> => {
        codex.ensure();
        if (restoring) return;
        restoring = true;
        const [last, saved, picked] = await Promise.all([deps.recent.read(), deps.drafts.read(NEW_DRAFT), deps.pick.read(), refresh()]);
        // 不看 `touched`：用户先写了字，存着的选择照样要回来，不然发出去用的不是他选的那个。
        if (!pickDecided && picked !== null) draftPick.value = picked;
        if (touched) return;
        if (last !== null && chats.value.some((chat) => chat.id === last)) select(last);
        else if (saved !== null && saved !== "") setDraft(saved);
    };

    return {
        ctx,
        welcome,
        selected: selected as Readonly<ShallowRef<string | null>>,
        list: {
            items, query, showArchived, loading, error: listError,
            scope: computed(() => (deps.project === null ? null : {value: scope.value})),
            setScope: (value) => {
                scope.value = value;
            },
        },
        codex,
        unread: computed(() => inScope.value.filter((chat) => chat.unread && !chat.archived && chat.id !== shown.value).length),
        shown,
        setVisible(state) {
            const entering = state.drawn && !drawn.value;
            drawn.value = state.drawn;
            watched.value = state.drawn && state.watched;
            if (entering) void enter();
        },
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
                // 换了程序的位置：问过的就接着问新的那个，设置页与对话里看到的一起变。没问过的不为这个去起 Codex。
                watch(deps.executable, () => {
                    if (codex.asked()) void codex.load();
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
                effects.stop();
                cancelTick?.();
                flushDraft();
                open.value?.release();
            }, {once: true});
            const subscription = await remote.events.changed.subscribe({}, () => void refresh(), {onResync: () => void refresh()});
            if (!subscription.ok) {
                deps.report("external-chats-subscribe-failed", subscription.code);
                return;
            }
            if (signal.aborted) {
                subscription.value.release();
                return;
            }
            signal.addEventListener("abort", () => subscription.value.release(), {once: true});
            await refresh();
        },
    };
}
