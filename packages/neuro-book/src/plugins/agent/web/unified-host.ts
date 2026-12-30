/**
 * 一个对话位置的统一宿主（docs/specs/agent/external-sessions.md“在主对话里用外部模型”）：外面看到的还是一个 `SessionHost`，里面是内置会话的
 * 宿主加一条外部通道（`external-chats.ts` 的 `lane`）。选了外部模型时，消息、发话、停止、审批、草稿换成通道的，会话的身份（标题、Bot 的
 * 名字与头像、在列表里的位置）仍是内置会话的：外部对话记着承载它的会话（`caller`），再打开那个会话就接回来。
 *
 * 没有承载会话的旧外部对话（`caller` 为空）也在这里打开：内置那边一个会话都不开，`sessionId` 就是外部对话的 id，直到换到另一边时才建一个
 * 内置会话接住它。
 *
 * 聊到一半换到另一边：内置会话后面接着一段或几段外部对话（`activeChain`），两边的日志仍各存各的，这里只在画的时候接成一条时间线
 * （`external-legs.ts`）。还没说过话时换边只搬草稿；说过话的走 `model-handoff.ts`。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {AgentConversationContext, AgentViewAction, ComposerModelFaultView, ComposerModelView, MessageView, RunSpanView} from "@notnotype/nb-agent-ui";
import {findPromptLinks} from "@notnotype/nb-markdown";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import type {TextRef} from "@notnotype/nb-ui/text";

import {roleOfReference} from "nbook/plugins/models/shared/contracts";
import type {TextResolver} from "nbook/shared/localized-text";

import {activeChain, BOT_OWNER_PLUGIN, EXTERNAL_MEDIA_SCHEME, isChatId} from "../shared/external-chats";
import type {ChatFailure, ChatItem, ExternalRuntime, RuntimePick} from "../shared/external-chats";
import type {modelSwitchContract, SwitchFailure, SwitchModel} from "../shared/model-switch";
import {agentText} from "../shared/text";
import {EXTERNAL_RUNTIME_META} from "./external-chats";
import type {ExternalChats, ExternalLane} from "./external-chats";
import {joinTimeline, switchTrace, tidyTraces} from "./external-legs";
import type {LegReader} from "./external-legs";
import {engineConnected, engineNotice, externalEffort, externalGroupId, externalGroups, externalModelKey, externalModels, levelToEffort, originIcon, parseExternalModelKey, runtimeOfGroup} from "./external-models";
import type {ExternalEngine, ExternalTexts} from "./external-models";
import {createModelHandoff, explainSwitch, handoffPage} from "./model-handoff";
import type {CarriedDraft, HandoffTarget} from "./model-handoff";
import type {ModelPicks} from "./model-picks";
import type {SessionHost} from "./session-host";

/** 换回内置后等迁进来的历史到齐，最多这么久。 */
const ARRIVAL_MS = 3_000;
const NO_PICK: RuntimePick = {model: null, effort: null};
/** 内置会话的附件地址（`sessions://<会话>/home/attachments/<文件>`）。 */
const BUILTIN_ATTACHMENT = /^sessions:\/\/[^/]+\/home\/attachments\//u;

export type ExternalSetupAction = "install" | "retry" | "login" | "usage" | "manage";

export interface UnifiedHostDeps {
    readonly native: SessionHost;
    readonly createLane: (lane: ExternalLane) => ExternalChats;
    readonly switches: Pick<RemoteClient<typeof modelSwitchContract>, "run" | "adopt" | "events">;
    /** 这个位置最近开着的一场，和内置会话的宿主写同一条记录；这里只管记录是外部对话的时候。 */
    readonly recent: {read(): Promise<string | null>; write(id: string | null): void};
    /** 读接着的前几段；几个位置共用一份。 */
    readonly legs: LegReader;
    readonly schedule: (run: () => void, delay: number) => () => void;
    /** 还没有会话时，外部草稿存在哪个名字下（按位置分开）。 */
    readonly draftKey: string;
    /** 两个引擎此刻的样子；响应式。 */
    readonly engines: () => readonly ExternalEngine[];
    /** 内置那一边有没有模型；还没读到为 null。响应式。 */
    readonly builtinModel: () => boolean | null;
    readonly picks: ModelPicks;
    readonly text: TextResolver;
    readonly formatTime: (at: number) => string;
    readonly now: () => number;
    readonly newId: () => string;
    /** 读回一张已经上传的图片，换到另一边时重新上传。 */
    readonly readImage: (uri: string) => Promise<File | null>;
    /** 外部 Agent 的一步动作：去安装、重试、登录、看额度、打开设置。 */
    readonly setup: (runtime: ExternalRuntime, action: ExternalSetupAction) => void;
    /** 设置里“外部 Agent”那一页。 */
    readonly openExternalSettings: () => void;
    readonly copy: (text: string) => void;
    readonly notify: (message: TextRef) => void;
    readonly report: (code: string, message: string) => void;
    /**
     * 这个位置的对话此刻画没画在屏幕上。视图收起、切到别的视图、搭子收成胶囊时组件不卸载，借用数看不出来；没画着时回复算没看过，
     * 等批准的事项改由页面底部的兜底卡接。
     */
    readonly viewVisible: Readonly<Ref<boolean>>;
    /** 页面此刻看不看得见：看着时一轮说完就算看过。 */
    readonly pageVisible: Readonly<Ref<boolean>>;
}

export interface UnifiedHost extends SessionHost {
    readonly external: {
        /** 这个位置正用着哪个引擎；用着内置模型时为 null。 */
        readonly runtime: Readonly<Ref<ExternalRuntime | null>>;
        /** 正画着哪一场外部对话。 */
        readonly shownChat: Readonly<Ref<string | null>>;
    };
    /** 新开一场并选好模型（内置或外部的键）；眼前就是一场没说过话的普通对话时用它。没开成为 false。 */
    startWith(modelKey: string): Promise<boolean>;
    /** 就地换用这个模型：新对话直接换，说过话的先在输入框上方问“换用它接着聊”。 */
    chooseOrStart(modelKey: string): Promise<void>;
    start(signal: AbortSignal): Promise<void>;
}

const spoken = (ctx: AgentConversationContext): boolean => (
    ctx.history.hasMore || ctx.run.status !== "idle" || ctx.composer.queued.length > 0
    || ctx.messages.some((message) => message.kind === "user" || message.kind === "assistant")
);

export function createUnifiedHost(deps: UnifiedHostDeps): UnifiedHost {
    const {native} = deps;
    const say = (key: Parameters<typeof agentText>[0], params?: Parameters<typeof agentText>[1]): string => deps.text.t(agentText(key, params));
    const texts: ExternalTexts = {say, formatTime: deps.formatTime, now: deps.now};

    /** 选了外部模型、还没发出第一句。 */
    const drafting = shallowRef(false);
    /** 正在两边之间搬草稿：这期间内置会话因此被建出来，不当作用户换了会话。 */
    let moving = 0;
    const settled: (() => void)[] = [];
    const whileMoving = async <T>(work: () => Promise<T>): Promise<T> => {
        moving += 1;
        try {
            return await work();
        } finally {
            moving -= 1;
            if (moving === 0) for (const wake of settled.splice(0)) wake();
        }
    };
    /** 草稿还没搬完（图片在换地址、会话在建）：这时发出去的是没改写完的字，或发错一边。比 `moving` 短，不含搬完之后的归档。 */
    let frozen = 0;
    const freeze = async <T>(work: () => Promise<T>): Promise<T> => {
        frozen += 1;
        try {
            return await work();
        } finally {
            frozen -= 1;
        }
    };
    /** 程序发起的换模型（“新开一场”、开始聊）排在正在换的后面，不像点击那样丢掉。 */
    const idle = async (): Promise<void> => {
        while (moving > 0) await new Promise<void>((resolve) => settled.push(resolve));
    };

    const nativeReady = computed(() => native.ctx.value.availability.status !== "loading" && native.owner.value !== undefined);
    const nativeEmpty = computed(() => nativeReady.value && !spoken(native.ctx.value));

    const lane: ExternalChats = deps.createLane({
        draftKey: () => native.sessionId.value ?? deps.draftKey,
        carrier: () => whileMoving(async () => {
            const caller = native.sessionId.value ?? await native.create();
            if (caller === null) return null;
            const owner = native.owner.value;
            return {caller, botId: owner?.plugin === BOT_OWNER_PLUGIN ? owner.id : null};
        }),
    });
    const external = computed(() => drafting.value || lane.selected.value !== null);
    const runtime = computed(() => (external.value ? lane.activeRuntime.value : null));
    /** 正开着的、没有承载会话的外部对话。 */
    const standalone = computed(() => (native.sessionId.value === null ? lane.selected.value : null));
    const sessionId = computed(() => native.sessionId.value ?? standalone.value);

    // ─── 选模型浮层的数据 ───────────────────────────────────────────────

    const groupsOf = computed(() => externalGroups(deps.engines(), texts));
    const modelsOf = computed(() => externalModels(deps.engines(), texts));
    const engineOf = (target: ExternalRuntime): ExternalEngine | undefined => deps.engines().find((engine) => engine.runtime === target);

    /** 内置会话后面接着的几段外部对话，从早到晚；正聊着的是最后一段。 */
    const chain = computed((): readonly ChatItem[] => (native.sessionId.value === null ? [] : activeChain(lane.items.value, native.sessionId.value)));
    /** 这场对话还没说过话：换边只要搬草稿。第一句就失败的不算说过，那一场丢掉就是。 */
    const unspoken = computed(() => nativeEmpty.value && chain.value.length <= 1 && chain.value[0]?.switched === undefined && lane.fresh.value);

    /** 这场对话用着的外部模型不在清单里（清单没取到、这个模型被关掉了）：补一行，触发器上才有名字。 */
    const currentKey = computed(() => externalModelKey(lane.activeRuntime.value, lane.picked.value.model));
    const missingCurrent = computed((): ComposerModelView[] => {
        const key = currentKey.value;
        if (modelsOf.value.some((model) => model.key === key)) return [];
        const target = lane.activeRuntime.value;
        const name = lane.picked.value.model ?? EXTERNAL_RUNTIME_META[target].name;
        const known = engineOf(target)?.catalog?.models.find((model) => model.id === lane.picked.value.model);
        return [{
            key,
            label: known?.name ?? name,
            supportsImages: known?.supportsImages !== false,
            group: EXTERNAL_RUNTIME_META[target].name,
            groupId: externalGroupId(target),
            contextWindow: null,
            unavailable: say("conversation.model.unavailable"),
        }];
    });

    /** 有没有别家的模型可以换过去。 */
    const elsewhere = (models: readonly ComposerModelView[]): boolean => models.some((model) => model.key !== "" && model.groupId !== externalGroupId(lane.activeRuntime.value) && model.unavailable === undefined);
    /** 正用着的引擎在设置里关着：发话会启动它的进程，所以拦在发送之前。 */
    const engineOff = computed(() => external.value && engineOf(lane.activeRuntime.value)?.enabled === false);
    const offFault = (models: readonly ComposerModelView[]): ComposerModelFaultView => ({
        tone: "warning",
        title: say("externalChats.handoff.disabled.title", {agent: EXTERNAL_RUNTIME_META[lane.activeRuntime.value].name}),
        message: `${say("externalChats.picker.disabledHint")}${elsewhere(models) ? say("externalChats.picker.orSwitch") : ""}`,
        icon: "i-lucide-plug-zap",
        actions: [{id: "manage" satisfies ExternalSetupAction, label: say("externalChats.handoff.disabled.enable")}],
    });
    const faultOf = (failure: ChatFailure, models: readonly ComposerModelView[]): ComposerModelFaultView => {
        const target = lane.activeRuntime.value;
        const {code} = failure;
        const action: ExternalSetupAction = code === "not-installed" ? "install" : code === "invalid-path" ? "manage" : code === "not-logged-in" ? "login" : code === "usage-limit" ? "usage" : "retry";
        // 同一家整个用不了时，换同一家的别的模型没有用。
        const wholeEngine = code !== "model-unavailable";
        const next = wholeEngine && elsewhere(models) ? say("externalChats.picker.orSwitch") : "";
        const primary = {id: action, label: say(`externalChats.picker.action.${action}`)};
        // 在外面（终端、安装页、设置）弄好的，回来点它就能接着发。打开过安装页的，多半已经装好，放在前面。
        const recheck = {id: "retry", label: say("externalChats.picker.action.recheck")};
        const actions = code === "model-unavailable" ? []
            // 官方不一定给恢复时刻，恢复了我们也不知道：由用户说一声，核对过程序能用就放开发送。
            : code === "usage-limit" ? [primary, {id: "retry", label: say("conversation.notice.dismissFault")}]
                : code === "not-installed" && engineOf(target)?.installing === true ? [recheck, primary]
                    : action === "retry" ? [primary] : [primary, recheck];
        const message = code === "not-logged-in" ? say("externalChats.picker.loginHint") : lane.failureMessage(failure);
        return {
            tone: "warning",
            title: lane.failureTitle(failure),
            message: `${message}${next}`,
            icon: code === "usage-limit" ? "i-lucide-gauge" : code === "not-logged-in" ? "i-lucide-log-in" : "i-lucide-plug-zap",
            actions,
        };
    };

    // ─── 合成视图要的数据 ───────────────────────────────────────────────

    /**
     * 两边的草稿版本各数各的，换边时可能碰巧相等，输入框就不换字：一边用偶数、一边用奇数。文字经 getter 现读：用户打的字原地写进
     * 那一边的草稿、不换版本，之后新挂的输入框要取到最新的。
     */
    const draftOf = (draft: AgentConversationContext["composer"]["draft"], odd: boolean): AgentConversationContext["composer"]["draft"] => ({
        get text() {
            return draft.text;
        },
        version: draft.version * 2 + (odd ? 1 : 0),
    });

    /** 正在换的时候停在换之前的样子：历史先写进新的一边、旧的一边随后才让位，中间那一下两边都有。 */
    let steady: readonly MessageView[] = [];
    const messages = computed((): readonly MessageView[] => {
        if (handoff.moving.value) return steady;
        const inner = native.ctx.value.messages;
        const parts = chain.value.map((chat, index) => ({
            trace: switchTrace(chat, originIcon(chat.switched?.to.key ?? "", [], [])),
            messages: chat.id === lane.selected.value ? lane.ctx.value.messages : index < chain.value.length - 1 ? deps.legs.of(chat).messages : [],
        }));
        // 还没有会话的外部新对话不在链上。
        const joined = chain.value.length === 0 && external.value ? lane.ctx.value.messages : joinTimeline(inner, parts);
        steady = tidyTraces(joined, external.value ? currentKey.value : native.ctx.value.composer.modelKey ?? "");
        return steady;
    });
    const runSpans = computed((): readonly RunSpanView[] => [
        ...native.ctx.value.runSpans ?? [],
        ...chain.value.slice(0, -1).flatMap((chat) => deps.legs.of(chat).spans),
        ...lane.ctx.value.runSpans ?? [],
    ].toSorted((a, b) => a.from - b.from));
    const reading = computed(() => external.value && chain.value.slice(0, -1).some((chat) => deps.legs.of(chat).state === "loading"));

    const ctx = computed((): AgentConversationContext => {
        const outer = native.ctx.value;
        const groups = [...outer.composer.groups ?? [], ...groupsOf.value];
        // 交接时不收新话、新图：字照样能写，换过去时一起带走。
        const interaction = {canChangeRuntime: !handoff.moving.value, canManageModels: true, canManageExternal: true, ...(handoff.moving.value ? {canSend: false, canRegisterAttachments: false, canRegisterImages: false} : {})};
        const switching = {handoff: handoff.view.value, handoffQueued: handoff.queued.value};
        if (!external.value) {
            const models = [...outer.composer.models, ...modelsOf.value];
            return {
                ...outer,
                messages: messages.value,
                interaction: {...outer.interaction, ...interaction},
                composer: {
                    ...outer.composer, ...switching, models, groups, draft: draftOf(outer.composer.draft, false),
                    ...(imagesStuck.value ? {sendBlockedReason: agentText("externalChats.handoff.noImages")} : {}),
                },
            };
        }
        const inner = lane.ctx.value;
        const target = lane.activeRuntime.value;
        const meta = EXTERNAL_RUNTIME_META[target];
        // 没有内置模型时没有“默认”可回，不给那一步。
        const builtins = deps.builtinModel() === false ? outer.composer.models.filter((model) => model.key !== "") : outer.composer.models;
        const models = [...builtins, ...modelsOf.value, ...missingCurrent.value];
        const engine = engineOf(target);
        const failure = lane.problem.value;
        const {fault: _none, ...composer} = inner.composer;
        const carried = outer.session !== null && nativeReady.value;
        return {
            ...inner,
            messages: messages.value,
            runSpans: runSpans.value,
            history: outer.history,
            session: !carried
                ? inner.session
                : {...outer.session!, ...(outer.session!.identity === undefined ? {title: outer.session!.title === "" ? inner.session?.title ?? "" : outer.session!.title, profileName: meta.name, profileIcon: meta.icon} : {})},
            availability: standalone.value === null && outer.availability.status === "archived" ? outer.availability : reading.value ? {...inner.availability, status: "loading"} : inner.availability,
            interaction: {
                ...inner.interaction,
                ...interaction,
                canCreate: outer.interaction.canCreate ?? true,
                canArchive: standalone.value !== null || outer.interaction.canArchive,
                canRestore: standalone.value !== null || outer.interaction.canRestore,
                ...(outer.interaction.placement === undefined ? {} : {placement: outer.interaction.placement}),
            },
            composer: {
                ...composer,
                ...switching,
                models,
                roles: outer.composer.roles ?? [],
                groups,
                modelKey: currentKey.value,
                effectiveModel: null,
                thinkingLevels: [],
                thinking: null,
                recall: [...new Set([...composer.recall, ...outer.composer.recall])],
                ...(engine === undefined ? {} : {effort: externalEffort(engine, lane.picked.value, lane.chosenEffort.value)}),
                handy: deps.picks.current(),
                ...(outer.composer.thinkingStyle === undefined ? {} : {thinkingStyle: outer.composer.thinkingStyle}),
                ...(outer.composer.thinkingLush === undefined ? {} : {thinkingLush: outer.composer.thinkingLush}),
                draft: draftOf(inner.composer.draft, true),
                // 正在说的那一轮让它说完，说完再写。
                ...(engineOff.value && inner.run.status === "idle" ? {fault: offFault(models)} : failure === null ? {} : {fault: faultOf(failure, models)}),
            },
            ...(outer.dividers === undefined ? {} : {dividers: {...outer.dividers, unreadFrom: null}}),
            ...(outer.reminders === undefined ? {} : {reminders: outer.reminders}),
        };
    });

    // ─── 换边 ───────────────────────────────────────────────────────────

    /** 经那一边的输入框传一张图，等到它有结果。 */
    const uploadInto = async (file: File, to: {readonly act: (action: AgentViewAction) => void; readonly ctx: Readonly<Ref<AgentConversationContext>>}): Promise<{readonly localId: string; readonly target: string | null}> => {
        const localId = `moved-${deps.newId()}`;
        to.act({type: "composer.attachmentAdded", localId, kind: "image", file});
        const target = await new Promise<string | null>((resolve) => {
            // 立即的那次回调里 `stop` 还没有赋值：已经有结果时由后面那一句停。
            let done = false;
            const stop = watch(() => to.ctx.value.composer.attachments.find((item) => item.localId === localId), (entry) => {
                if (done || entry === undefined || entry.state === "uploading") return;
                done = true;
                queueMicrotask(() => stop());
                resolve(entry.state === "ready" ? entry.target : null);
            }, {immediate: true, flush: "sync"});
        });
        return {localId, target};
    };

    /**
     * 把草稿里的图片换到另一边：读回来、在那边重新上传、改写地址。有一张没成就整个不换，两边的草稿都不动。
     * `ready` 在全部读回之后、上传之前调用，交回 false 就不换。
     */
    const carry = async (value: string, to: {readonly act: (action: AgentViewAction) => void; readonly ctx: Readonly<Ref<AgentConversationContext>>}, ready: () => Promise<boolean> = async () => true): Promise<string | null> => {
        const links = findPromptLinks(value).filter((link) => link.destination.startsWith(`${EXTERNAL_MEDIA_SCHEME}://`) || BUILTIN_ATTACHMENT.test(link.destination));
        if (links.some((link) => !link.image)) {
            deps.notify(agentText("externalChats.picker.filesStay"));
            return null;
        }
        const files = await Promise.all([...new Set(links.map((link) => link.destination))].map(async (uri) => ({uri, file: await deps.readImage(uri)})));
        if (files.some(({file}) => file === null)) {
            deps.notify(agentText("externalChats.picker.imageStays"));
            return null;
        }
        if (!await ready()) return null;
        const added = new Map<string, string>();
        const moved = await Promise.all(files.map(async ({uri, file}): Promise<readonly [string, string] | null> => {
            const {localId, target} = await uploadInto(file!, to);
            added.set(uri, localId);
            return target === null ? null : [uri, target];
        }));
        if (moved.some((pair) => pair === null)) {
            for (const localId of added.values()) to.act({type: "composer.attachmentRemoved", localId});
            deps.notify(agentText("externalChats.picker.imageStays"));
            return null;
        }
        const targets = new Map(moved.map((pair) => pair!));
        return links.toReversed().reduce((text, link) => {
            const target = targets.get(link.destination)!;
            const source = text.slice(link.start, link.end);
            return `${text.slice(0, link.start)}${source.replace(link.destination, () => target)}${text.slice(link.end)}`;
        }, value);
    };
    const uploading = (): boolean => ctx.value.composer.attachments.some((item) => item.state === "uploading");

    /** 换到外部模型。手上是另一个引擎里失败了的新对话时，那场收进归档：话已经在草稿里。 */
    const toExternal = async (target: ExternalRuntime, pick: RuntimePick): Promise<boolean> => {
        if (uploading()) {
            deps.notify(agentText("externalChats.picker.stillUploading"));
            return false;
        }
        const abandoned = lane.selected.value;
        // 还没发过话、只是换一个引擎：草稿与图片都在外部这一边，不用搬。
        if (external.value && abandoned === null) {
            lane.selectRuntime(target);
            await lane.choose(pick);
            return true;
        }
        return whileMoving(async () => {
            const place = native.sessionId.value;
            const from = external.value;
            const value = from ? lane.draftText() : native.ctx.value.composer.draft.text;
            drafting.value = true;
            lane.begin(target, pick, value);
            // 没有图片时草稿已经整份在外部那边，不用拦。
            const moved = findPromptLinks(value).length === 0 ? value : await freeze(() => carry(value, {act: lane.act, ctx: lane.ctx}));
            // 图片还在搬时用户去了别的会话。
            if (native.sessionId.value !== place) {
                drafting.value = false;
                lane.leave();
                return false;
            }
            if (moved === null) {
                drafting.value = false;
                if (abandoned === null) lane.leave();
                else lane.act({type: "session.select", sessionId: abandoned});
                return false;
            }
            if (moved !== value) lane.act({type: "composer.fill", text: moved});
            // 两边的草稿存在同一个名字（会话 id）下：内置那边只清输入框、不写盘，留下的是搬过来的这一份。
            if (!from) native.act({type: "composer.fill", text: "", transient: true});
            if (abandoned !== null) await lane.archive(abandoned);
            return true;
        });
    };

    /** 从外部换回内置模型；`modelKey` 是模型、角色或跟随默认的键。 */
    const toBuiltin = async (modelKey: string): Promise<void> => {
        if (uploading()) {
            deps.notify(agentText("externalChats.picker.stillUploading"));
            return;
        }
        await whileMoving(async () => {
            const abandoned = lane.selected.value;
            const moved = await freeze(async () => {
                let place = native.sessionId.value;
                // 还没有会话时，外部那边的字存在“还没有会话”的名字下。
                const unplaced = place === null;
                const value = await carry(lane.draftText(), {act: native.act, ctx: native.ctx}, async () => {
                    if (native.sessionId.value !== place) return false;
                    // 在这里建好并记下是哪个：留给加附件去建的话，分不清会话是它建的还是用户切过去的。
                    if (place === null) place = await native.create();
                    return place !== null && native.sessionId.value === place;
                });
                // 图片还在搬时用户去了别的会话。
                if (native.sessionId.value !== place) {
                    drafting.value = false;
                    lane.leave();
                    return false;
                }
                if (value === null) {
                    // 会话建好了、图片却没传上去：字还在外部这边，改存到这个会话名下，重开时才找得到。
                    if (unplaced && place !== null) {
                        lane.act({type: "composer.fill", text: lane.draftText()});
                        lane.forgetDraft(deps.draftKey);
                    }
                    return false;
                }
                const stale = abandoned ?? (unplaced ? deps.draftKey : null);
                lane.leave();
                // 两边共用会话 id 这个草稿名时不清：内置那边隔一会儿才写盘，先写空串的话这期间刷新就丢了。
                if (stale !== null) lane.forgetDraft(stale);
                drafting.value = false;
                native.act({type: "composer.fill", text: value});
                native.act({type: "model.set", modelKey});
                carriedImages.value = new Set(findPromptLinks(value).flatMap((link) => (link.image && BUILTIN_ATTACHMENT.test(link.destination) ? [link.destination] : [])));
                return true;
            });
            if (moved && abandoned !== null) await lane.archive(abandoned);
        });
    };

    // ─── 说过话之后换边 ─────────────────────────────────────────────────

    /** 内置那边输入框里此刻的字：打字时原地写进草稿、不换版本，看不到变化，所以另记一份。 */
    const typed = shallowRef("");
    const draftText = (): string => (external.value ? lane.draftText() : native.ctx.value.composer.draft.text);
    /** 换模型带到内置那边的图片：选的模型看不了图时拦着发送，图留在草稿里。 */
    const carriedImages = shallowRef<ReadonlySet<string>>(new Set());
    const imagesStuck = computed((): boolean => {
        if (carriedImages.value.size === 0) return false;
        // 角色与“跟随默认”本身说不出看不看得了图，看它落到的那个模型。
        if (native.seesImages.value !== false) return false;
        const {draft} = native.ctx.value.composer;
        void typed.value;
        return findPromptLinks(draft.text).some((link) => link.image && carriedImages.value.has(link.destination));
    });

    const labelOf = (key: string): string => {
        const {models, roles, effectiveModel} = native.ctx.value.composer;
        const outside = parseExternalModelKey(key);
        if (outside !== null) {
            // 引擎停用了、模型关掉了就不在清单里：从没过滤的清单、换过来时记下的名字里找，不把内部的键写给用户。
            const listed = [...modelsOf.value, ...missingCurrent.value].find((model) => model.key === key)?.label;
            const engine = engineOf(outside.runtime);
            const known = (engine?.catalog ?? engine?.overview?.catalog)?.models.find(({id}) => id === outside.model)?.name;
            const back = messages.value.findLast((message) => message.kind === "system" && message.modelSwitch?.back?.modelKey === key);
            const noted = back?.kind === "system" ? back.modelSwitch?.back?.label : undefined;
            return listed ?? known ?? noted ?? outside.model ?? EXTERNAL_RUNTIME_META[outside.runtime].name;
        }
        if (!external.value && key === (native.ctx.value.composer.modelKey ?? "") && effectiveModel != null) return effectiveModel;
        const role = roles?.find((item) => item.key === key);
        return role !== undefined ? role.modelLabel ?? role.name : models.find((model) => model.key === key)?.label ?? key;
    };
    const iconOf = (key: string) => {
        const {models, groups, roles} = native.ctx.value.composer;
        return roles?.find((role) => role.key === key)?.modelIcon ?? originIcon(key, models, groups ?? []);
    };
    const here = (): SwitchModel => {
        const key = external.value ? currentKey.value : native.ctx.value.composer.modelKey ?? "";
        return {key, name: labelOf(key)};
    };

    /** 草稿里要搬的图片在新的一边存好。眼前的草稿一个字不动，`land` 才换过去。 */
    const carryDraft = async (target: SwitchModel, signal: AbortSignal): Promise<{readonly ok: true; readonly draft: CarriedDraft} | {readonly ok: false; readonly reason: TextRef}> => {
        if (uploading()) return {ok: false, reason: agentText("externalChats.picker.stillUploading")};
        const outside = parseExternalModelKey(target.key) !== null;
        const [place, wasExternal, oldChat] = [native.sessionId.value!, external.value, lane.selected.value];
        const oldKey = oldChat ?? place;
        const links = findPromptLinks(draftText()).filter((link) => link.destination.startsWith(`${EXTERNAL_MEDIA_SCHEME}://`) || outside && BUILTIN_ATTACHMENT.test(link.destination));
        if (links.some((link) => !link.image)) return {ok: false, reason: agentText("externalChats.picker.filesStay")};
        const uris = [...new Set(links.map((link) => link.destination))];
        const files = await Promise.all(uris.map(deps.readImage));
        const stays = {ok: false, reason: agentText("externalChats.picker.imageStays")} as const;
        if (files.some((file) => file === null) || signal.aborted) return stays;
        const stored = await (outside ? lane.stash(files as File[]) : attach(files as File[]));
        if (stored === null) return stays;
        const moved = new Map(uris.map((uri, index) => [uri, stored.uris[index]!]));
        const rewrite = (value: string): string => findPromptLinks(value).toReversed().reduce((text, link) => {
            const address = moved.get(link.destination);
            return address === undefined ? text : text.slice(0, link.start) + text.slice(link.start, link.end).replace(link.destination, () => address) + text.slice(link.end);
        }, value);
        const land = async (chat: string | null): Promise<void> => {
            await lane.refresh();
            // 换的时候用户去了别的会话：字存到新的一边名下，回来就在。
            if (native.sessionId.value !== place) {
                const value = rewrite(await lane.readDraft(oldKey) ?? "");
                lane.writeDraft(oldKey, "");
                lane.writeDraft(chat ?? place, value);
                return;
            }
            if (chat === null) await arrived();
            // 换走的那一场一句没说就丢掉了，列表刷新时它已经合上，输入框跟着空了：字在合上那一刻存在它的名下。
            const value = rewrite(oldChat !== null && lane.selected.value !== oldChat ? await lane.readDraft(oldKey) ?? "" : draftText());
            drafting.value = false;
            if (chat !== null) {
                if (!wasExternal) native.act({type: "composer.fill", text: ""});
                lane.adopt(chat, value);
            } else {
                lane.leave();
                native.act({type: "composer.fill", text: value});
                carriedImages.value = new Set(moved.values());
            }
            if (oldChat !== null && oldChat !== chat) lane.forgetDraft(oldChat);
            remember(target.key);
        };
        return {ok: true, draft: {land: (chat) => whileMoving(() => land(chat)), undo: stored.drop}};
    };
    /** 经内置那边的输入框传图：它要在发送时认得这几张，光有地址不够。 */
    const attach = async (files: readonly File[]): Promise<{readonly uris: readonly string[]; readonly drop: () => void} | null> => {
        const uploaded = await Promise.all(files.map((file) => uploadInto(file, native)));
        const drop = (): void => {
            for (const {localId} of uploaded) native.act({type: "composer.attachmentRemoved", localId});
        };
        if (uploaded.every((entry) => entry.target !== null)) return {uris: uploaded.map((entry) => entry.target!), drop};
        drop();
        return null;
    };
    /** 迁进来的历史经日志订阅到达，可能比回话晚：等看得见了再把外部那几段撤下，免得中间空一下。 */
    const arrived = async (): Promise<void> => {
        const before = steady.filter((message) => message.kind === "user").length;
        await new Promise<void>((resolve) => {
            const enough = computed(() => native.ctx.value.history.hasMore || native.ctx.value.messages.filter((message) => message.kind === "user").length >= before);
            if (enough.value) {
                resolve();
                return;
            }
            const stop = watch(enough, () => finish(), {flush: "sync"});
            const cancel = deps.schedule(() => finish(), ARRIVAL_MS);
            const finish = (): void => {
                stop();
                cancel();
                resolve();
            };
        });
    };
    const remember = (key: string): void => {
        if (parseExternalModelKey(key) === null) {
            if (key !== "" && roleOfReference(key) === null) deps.picks.used(key);
            return;
        }
        // 键里没写模型时（“用这一家”）记实际落到的那一个；清单里没有的不记。
        const used = parseExternalModelKey(key)!.model === null ? currentKey.value : key;
        if (modelsOf.value.some((model) => model.key === used)) deps.picks.used(used);
    };

    /** 没有承载会话的先请服务端建一个接住它，再在原处换到那个会话名下：眼前的消息、草稿都不动。 */
    const adoptStandalone = async (): Promise<string | SwitchFailure | null> => {
        const chat = standalone.value;
        if (chat === null) return native.sessionId.value;
        const adopted = await deps.switches.adopt({chat});
        if (!adopted.ok) return {code: "write-failed", detail: adopted.code};
        if (!adopted.value.ok) return adopted.value;
        await lane.refresh();
        // 建的时候用户去了别的对话：会话已经接住它，这次就不换了。
        if (standalone.value !== chat) return null;
        const {session} = adopted.value;
        await whileMoving(() => native.open(session));
        return native.sessionId.value === session ? session : {code: "session-gone"};
    };

    const handoff = createModelHandoff({
        remote: deps.switches,
        caller: adoptStandalone,
        from: here,
        occupied: () => {
            const [outer, inner] = [native.ctx.value, lane.ctx.value];
            if (outer.run.status === "waiting" || external.value && inner.run.status === "waiting") return "approval";
            // 排着队的说完会自己接着说；留着的要用户放行，不算。服务端用同一个口径（`switch.ts` 的 `#resting`）。
            const busy = outer.run.status !== "idle" || outer.composer.queued.some((item) => item.held === undefined) || external.value && inner.run.status !== "idle";
            return busy ? "running" : null;
        },
        stop: () => {
            const busy = [native, ...(external.value ? [lane] : [])].filter((side) => side.ctx.value.run.status !== "idle");
            for (const side of busy) side.act({type: "composer.stop"});
            return busy.length > 0;
        },
        // 外部那边看记录里的最后一条，不看列表里的结局：列表另外推送，会比记录晚到。
        canRunQueued: () => (external.value
            ? !lane.fresh.value && lane.ctx.value.messages.findLast((message) => message.kind === "assistant")?.status === "done"
            : native.turnCompleted()),
        carry: carryDraft,
        describe: (target) => handoffPage(target, native.ctx.value.session?.identity ?? null),
        explain: (failure, target) => explainSwitch(failure, target, {
            engineMessage: (reason, engine) => (reason.code === "not-logged-in" ? say("externalChats.picker.loginHint") : lane.failureMessage(reason, engine)),
            setup: deps.setup,
            manageModels: () => native.act({type: "model.manage"}),
        }),
        occupiedText: (kind) => {
            const name = native.ctx.value.session?.identity?.name ?? (external.value ? EXTERNAL_RUNTIME_META[lane.activeRuntime.value].name : native.ctx.value.session?.profileName ?? "");
            return agentText(kind === "approval" ? "externalChats.handoff.approval" : "externalChats.handoff.running", {name});
        },
        resync: () => lane.refresh(),
        schedule: deps.schedule,
        report: deps.report,
    });

    /** 换用一个模型。要先问一句时同步给出 `handoff`：选模型浮层收起、焦点交给浮签，都在同一拍。 */
    const setModel = async (modelKey: string): Promise<void> => {
        const target = parseExternalModelKey(modelKey);
        const sameSide = external.value ? target?.runtime === lane.activeRuntime.value : target === null;
        if (!sameSide && !unspoken.value && sessionId.value !== null) {
            const icon = iconOf(modelKey);
            handoff.open({key: modelKey, name: labelOf(modelKey), ...(icon === undefined ? {} : {icon})} satisfies HandoffTarget);
            return;
        }
        // 同一边里换了别的，原来排着的那次就不作数了。
        handoff.choose("unqueue");
        if (target === null) {
            if (external.value) await toBuiltin(modelKey);
            else {
                if (native.sessionId.value === null && await whileMoving(() => native.create()) === null) return;
                native.act({type: "model.set", modelKey});
            }
            return;
        }
        if (external.value && lane.activeRuntime.value === target.runtime) await lane.choose({model: target.model});
        else if (!await toExternal(target.runtime, {model: target.model, effort: null})) return;
        remember(modelKey);
    };

    // ─── 跟着内置会话走 ─────────────────────────────────────────────────

    /** 接着内置会话的最后一段：打开这个会话就接着它聊。归了档的不算，除非引擎回过话（`activeChain`）。 */
    const attached = computed((): ChatItem | null => (nativeReady.value ? chain.value.at(-1) ?? null : null));
    /** 只有外部 Agent 能用时，新对话直接用它：上次用的那一家在前。 */
    const fallback = computed((): {readonly runtime: ExternalRuntime; readonly model: string | null} | null => {
        if (deps.builtinModel() !== false) return null;
        const usable = modelsOf.value;
        const {starred, recent} = deps.picks.current();
        const found = [...recent, ...starred].map((key) => usable.find((model) => model.key === key)).find((model) => model !== undefined);
        if (found !== undefined) return parseExternalModelKey(found.key);
        const connected = deps.engines().filter(engineConnected);
        const engine = connected.find((item) => engineNotice(item, texts) === null) ?? connected[0];
        return engine === undefined ? null : {runtime: engine.runtime, model: null};
    });

    const leaveSession = (): void => {
        handoff.leave();
        deps.legs.forget();
        carriedImages.value = new Set();
        drafting.value = false;
        lane.leave();
    };
    /** 每次要打开、新建一场时加一：路上又要了别的，晚到的那一次就不再抢。 */
    let visits = 0;
    const ownOpens = shallowRef(0);
    const gone = (code: string): false => {
        deps.notify(agentText("externalChats.actionFailed", {code}));
        return false;
    };
    /** 打开一场外部对话；有承载会话的打开那个会话。`quiet`：找不到时不说（恢复上次开着的）。 */
    const openChat = async (id: string, {quiet = false}: {readonly quiet?: boolean} = {}): Promise<boolean> => {
        const mine = visits += 1;
        const find = (): ChatItem | undefined => lane.items.value.find((chat) => chat.id === id);
        if (find() === undefined) await lane.refresh();
        await idle();
        if (mine !== visits) return true;
        const chat = find();
        if (chat === undefined) return quiet || lane.list.error.value !== null ? false : gone("not-found");
        if (chat.caller !== undefined) {
            await native.open(chat.caller);
            return true;
        }
        if (standalone.value !== id) {
            leaveSession();
            native.detach();
            lane.act({type: "session.select", sessionId: id});
        }
        deps.recent.write(id);
        ownOpens.value += 1;
        return true;
    };
    const removeChat = async (id: string): Promise<void> => {
        await lane.remove(id);
        if (!lane.items.value.some((chat) => chat.id === id)) lane.forgetDraft(id);
    };

    /** 这场对话在别处换了模型：跟过去，写了一半的字留着。带图的字存在原来那一段名下，不拿一张发不出去的图过去。 */
    const followAway = (chat: string | null): void => {
        const value = lane.draftText();
        const plain = findPromptLinks(value).every((link) => !link.destination.startsWith(`${EXTERNAL_MEDIA_SCHEME}://`));
        if (chat !== null) {
            if (value !== "" && plain) lane.adopt(chat, value);
            else lane.act({type: "session.select", sessionId: chat});
            return;
        }
        lane.leave();
        if (value !== "" && plain) native.act({type: "composer.fill", text: value});
    };

    const scope = effectScope(true);
    scope.run(() => {
        watch(lane.selected, (chat) => {
            if (chat !== null) drafting.value = false;
        }, {flush: "sync"});
        // 换了会话：先离开外部那一场。同步做，视图不会把上一场的消息画到这个会话名下。
        watch(native.opened, () => {
            if (moving > 0) return;
            leaveSession();
        }, {flush: "sync"});
        watch(native.sessionId, (id) => {
            if (moving > 0 || id !== null) return;
            leaveSession();
        }, {flush: "sync"});
        watch(() => (handoff.moving.value ? undefined : attached.value?.id ?? null), (chat) => {
            if (chat === undefined || moving > 0 || lane.selected.value === chat) return;
            if (chat === null) {
                // 别的窗口把它换回了内置模型。
                if (lane.items.value.find(({id}) => id === lane.selected.value)?.returned === true) followAway(null);
                return;
            }
            if (drafting.value && lane.draftText() !== "") return;
            drafting.value = false;
            if (lane.selected.value === null) lane.act({type: "session.select", sessionId: chat});
            else followAway(chat);
        }, {immediate: true});
        // 别的窗口给眼前这场建了承载会话：跟着归到它名下，换模型、列表里的那一行都从它算。
        watch(() => (moving > 0 || handoff.moving.value || standalone.value === null ? null : lane.items.value.find(({id}) => id === standalone.value)?.caller ?? null), (caller) => {
            if (caller !== null) background(whileMoving(() => native.open(caller)), "session.select");
        });
        // 没有内置模型：新对话落到外部模型上。等外部对话的列表读到再定，免得盖住要接回来的那一场。
        watch(() => {
            const next = fallback.value;
            return next === null || external.value || !nativeEmpty.value || lane.list.loading.value || attached.value !== null ? null : externalModelKey(next.runtime, next.model);
        }, (key) => {
            const target = key === null ? null : parseExternalModelKey(key);
            if (target !== null) void toExternal(target.runtime, {model: target.model, effort: null});
        }, {immediate: true});
        // 草稿里有外部那边的图片：上次在外部模型下写的，回到外部。
        watch(() => {
            if (external.value || moving > 0 || !nativeEmpty.value || attached.value !== null) return null;
            const link = findPromptLinks(native.ctx.value.composer.draft.text).find((item) => item.image && item.destination.startsWith(`${EXTERNAL_MEDIA_SCHEME}://`));
            return link === undefined ? null : native.sessionId.value ?? "";
        }, (place) => {
            const usable = modelsOf.value;
            const recent = deps.picks.current().recent.find((key) => usable.some((model) => model.key === key)) ?? usable[0]?.key;
            const target = recent === undefined ? null : parseExternalModelKey(recent);
            if (place !== null && target !== null) void toExternal(target.runtime, {model: target.model, effort: null});
        }, {immediate: true});
        // 承载它的会话还没有名字：跟着外部对话的第一句叫，会话列表里认得出来。Bot 的聊天有自己的命名，不动。
        const named = new Set<string>();
        watch(() => {
            const session = native.ctx.value.session;
            const chat = lane.items.value.find((item) => item.id === lane.selected.value);
            return session !== null && nativeReady.value && native.owner.value === null && session.title === "" && chat?.caller === session.id && chat.title !== "" ? {id: session.id, title: chat.title} : null;
        }, (next) => {
            if (next === null || named.has(next.id)) return;
            named.add(next.id);
            native.act({type: "session.rename", sessionId: next.id, title: next.title});
        }, {immediate: true});
    });

    const borrowed = shallowRef(0);
    scope.run(() => {
        watch([borrowed, external, deps.viewVisible, deps.pageVisible] as const, ([count, on, shown, visible]) => {
            const drawn = count > 0 && on && shown;
            lane.setVisible({drawn, watched: drawn && visible});
        }, {immediate: true, flush: "sync"});
    });

    // ─── 动作 ───────────────────────────────────────────────────────────

    const background = (work: Promise<unknown>, type: string): void => void work.catch((error: unknown) => {
        deps.report("unified-host-failed", `${type}: ${error instanceof Error ? error.message : String(error)}`);
    });

    const startWith = async (modelKey: string): Promise<boolean> => {
        visits += 1;
        await idle();
        const blank = native.sessionId.value !== null && native.ownedTree.value === false && !["archived", "load-error"].includes(native.ctx.value.availability.status) && unspoken.value && chain.value.length === 0;
        if (!blank && await native.create() === null) return false;
        // 没有内置模型时，新会话一建出来就会自己落到外部模型上：等它落好再换成要的这个。
        await idle();
        await setModel(modelKey);
        return true;
    };

    /** 这条消息在眼前这一边（外部是正聊着的那一段）自己的记录里。 */
    const owned = (id: string): boolean => (external.value ? lane.ctx.value : native.ctx.value).messages.some((message) => message.id === id);

    function act(action: AgentViewAction): void {
        switch (action.type) {
            // 字还在输入框里，搬完再按。
            case "composer.submit":
                if (frozen > 0 || handoff.moving.value || engineOff.value) return;
                break;
            case "composer.draftChanged":
            case "composer.fill":
                if (!external.value) typed.value = action.text;
                break;
            case "model.handoff": handoff.choose(action.choice); return;
            // 自己喊停的不是“说完了”。
            case "composer.stop":
            case "input.cancelRun":
                handoff.choose("unqueue");
                break;
            // 还在换上一个：两次换会互相盖掉草稿。
            case "model.set":
                if (moving === 0 && !handoff.moving.value) background(setModel(action.modelKey), action.type);
                return;
            case "model.star": deps.picks.star(action.modelKey, action.starred); return;
            case "model.manage": native.act(action); return;
            case "model.manageExternal": deps.openExternalSettings(); return;
            case "model.groupAct": {
                const target = runtimeOfGroup(action.groupId);
                if (target !== null) deps.setup(target, action.action as ExternalSetupAction);
                return;
            }
            // 会话的列表、改名、归档都是内置会话的；没有承载会话的外部对话自己管自己。
            case "session.select":
                if (isChatId(action.sessionId)) background(openChat(action.sessionId), action.type);
                else {
                    visits += 1;
                    native.act(action);
                }
                return;
            case "session.rename":
            case "session.archive":
            case "session.restore":
                if (isChatId(action.sessionId)) lane.act(action);
                else native.act(action);
                return;
            case "session.delete":
                if (isChatId(action.sessionId)) background(removeChat(action.sessionId), action.type);
                return;
            case "session.create":
                visits += 1;
                native.act(action);
                return;
            case "reminder.act":
            case "history.loadPrevious":
                native.act(action);
                return;
            // 时间线上几段的消息编号各归各的：按眼前这一份取字。
            case "message.copy": {
                const message = messages.value.find((item) => item.id === action.messageId);
                if (message !== undefined && !owned(action.messageId)) {
                    deps.copy(message.kind === "assistant" ? message.text : message.kind === "user" ? message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("\n") : "");
                    return;
                }
                break;
            }
            case "tool.copy": {
                const holder = messages.value.find((item) => item.kind === "assistant" && item.toolCalls.some((call) => call.id === action.toolCallId));
                if (external.value && holder !== undefined && !owned(holder.id)) {
                    if (native.ctx.value.messages.includes(holder)) native.act(action);
                    else {
                        const call = holder.kind === "assistant" ? holder.toolCalls.find(({id}) => id === action.toolCallId) : undefined;
                        deps.copy(JSON.stringify({args: call?.args, result: call?.result?.text ?? call?.error}, null, 2));
                    }
                    return;
                }
                break;
            }
        }
        if (!external.value) {
            native.act(action);
            return;
        }
        switch (action.type) {
            case "thinking.set": background(lane.choose({effort: levelToEffort(action.level)}), action.type); return;
            case "thinking.reset": background(lane.choose({effort: null}), action.type); return;
            case "availability.act":
                if (action.action === "restore" && standalone.value === null) native.act(action);
                else if (lane.ctx.value.availability.status !== "ready" || action.action === "retry") lane.act(action);
                else deps.setup(lane.activeRuntime.value, action.action as ExternalSetupAction);
                return;
            default: lane.act(action);
        }
    }

    return {
        ...native,
        ctx,
        act,
        sessionId,
        opened: computed(() => native.opened.value + ownOpens.value),
        async open(id) {
            if (isChatId(id)) {
                await openChat(id);
                return;
            }
            visits += 1;
            await native.open(id);
        },
        create(profile) {
            visits += 1;
            return native.create(profile);
        },
        async restore() {
            if (sessionId.value !== null) return;
            const asked = visits;
            const id = await deps.recent.read();
            if (asked !== visits || sessionId.value !== null) return;
            if (id === null || !isChatId(id)) await native.restore();
            // 不在了：显示未选择，记录一并清掉；只是没读到列表时记录留着。
            else if (!await openChat(id, {quiet: true}) && lane.list.error.value === null) deps.recent.write(null);
        },
        detach() {
            visits += 1;
            if (standalone.value !== null) leaveSession();
            native.detach();
        },
        borrow() {
            const giveBack = native.borrow();
            borrowed.value += 1;
            let returned = false;
            return () => {
                if (returned) return;
                returned = true;
                borrowed.value -= 1;
                giveBack();
            };
        },
        dispose() {
            scope.stop();
            handoff.dispose();
            lane.leave();
            native.dispose();
        },
        external: {runtime, shownChat: lane.shown},
        startWith,
        async chooseOrStart(modelKey) {
            await idle();
            await setModel(modelKey);
        },
        start: (signal) => lane.start(signal),
    };
}
