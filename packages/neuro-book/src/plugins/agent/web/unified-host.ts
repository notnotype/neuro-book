/**
 * 一个对话位置的统一宿主（docs/specs/agent/external-sessions.md“在主对话里用外部模型”）：外面看到的还是一个 `SessionHost`，里面是内置会话的
 * 宿主加一条外部通道（`external-chats.ts` 的 `lane`）。选了外部模型时，消息、发话、停止、审批、草稿换成通道的，会话的身份（标题、Bot 的
 * 名字与头像、在列表里的位置）仍是内置会话的：外部对话记着承载它的会话（`caller`），再打开那个会话就接回来。
 *
 * 两边的日志各存各的，这里不合并：一场对话要么全在内置会话里，要么全在一场外部对话里。所以说过话之后另一边的模型看得见、选不了。
 */

import {computed, effectScope, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {AgentConversationContext, AgentViewAction, ComposerGroupView, ComposerModelFaultView, ComposerModelView} from "@notnotype/nb-agent-ui";
import {findPromptLinks} from "@notnotype/nb-markdown";
import type {TextRef} from "@notnotype/nb-ui/text";

import type {TextResolver} from "nbook/shared/localized-text";

import {BOT_OWNER_PLUGIN, EXTERNAL_MEDIA_SCHEME} from "../shared/external-chats";
import type {ChatFailure, ChatItem, ExternalRuntime, RuntimePick} from "../shared/external-chats";
import {agentText} from "../shared/text";
import {EXTERNAL_RUNTIME_META} from "./external-chats";
import type {ExternalChats, ExternalLane} from "./external-chats";
import {engineConnected, engineNotice, externalEffort, externalGroupId, externalGroups, externalModelKey, externalModels, levelToEffort, parseExternalModelKey, runtimeOfGroup} from "./external-models";
import type {ExternalEngine, ExternalTexts} from "./external-models";
import type {ModelPicks} from "./model-picks";
import type {SessionHost} from "./session-host";

const NO_PICK: RuntimePick = {model: null, effort: null};
/** 内置会话的附件地址（`sessions://<会话>/home/attachments/<文件>`）。 */
const BUILTIN_ATTACHMENT = /^sessions:\/\/[^/]+\/home\/attachments\//u;

export type ExternalSetupAction = "install" | "retry" | "login" | "usage" | "manage";

export interface UnifiedHostDeps {
    readonly native: SessionHost;
    readonly createLane: (lane: ExternalLane) => ExternalChats;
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
    readonly notify: (message: TextRef) => void;
    readonly report: (code: string, message: string) => void;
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
    /** 新开一场并选好模型（内置或外部的键）。 */
    startWith(modelKey: string): Promise<void>;
    /** 眼前是新对话就地换成这个模型，已经说过话的另开一场。 */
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

    // ─── 选模型浮层的数据 ───────────────────────────────────────────────

    const groupsOf = computed(() => externalGroups(deps.engines(), texts));
    const modelsOf = computed(() => externalModels(deps.engines(), texts));
    const engineOf = (target: ExternalRuntime): ExternalEngine | undefined => deps.engines().find((engine) => engine.runtime === target);

    /** 说过话之后只能在同一边里换；外部那边还要是同一个引擎。 */
    const locked = computed(() => say("externalChats.picker.needsNewChat"));
    const lockedFor = (key: string): boolean => {
        const target = parseExternalModelKey(key);
        if (external.value) return !lane.fresh.value && target?.runtime !== lane.activeRuntime.value;
        return target !== null && !nativeEmpty.value;
    };
    const withLocks = (models: readonly ComposerModelView[]): ComposerModelView[] => models.map((model) => (lockedFor(model.key) ? {...model, locked: locked.value} : model));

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

    const faultOf = (failure: ChatFailure, models: readonly ComposerModelView[]): ComposerModelFaultView => {
        const target = lane.activeRuntime.value;
        const {code} = failure;
        const action: ExternalSetupAction = code === "not-installed" ? "install" : code === "invalid-path" ? "manage" : code === "not-logged-in" ? "login" : code === "usage-limit" ? "usage" : "retry";
        // 同一家整个用不了时，换同一家的别的模型没有用。
        const wholeEngine = code !== "model-unavailable";
        const elsewhere = models.some((model) => model.key !== "" && model.groupId !== externalGroupId(target) && model.unavailable === undefined && model.locked === undefined);
        const next = !wholeEngine ? "" : !lane.fresh.value ? say("externalChats.picker.elsewhere") : elsewhere ? say("externalChats.picker.orSwitch") : "";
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

    const ctx = computed((): AgentConversationContext => {
        const outer = native.ctx.value;
        const groups = [...outer.composer.groups ?? [], ...groupsOf.value];
        const interaction = {canChangeRuntime: true, canManageModels: true, canManageExternal: true};
        const lock = external.value && !lane.fresh.value ? locked.value : null;
        const roles = (outer.composer.roles ?? []).map((role) => (lock === null ? role : {...role, locked: lock}));
        if (!external.value) {
            const models = withLocks([...outer.composer.models, ...modelsOf.value]);
            return {
                ...outer,
                interaction: {...outer.interaction, ...interaction},
                composer: {...outer.composer, models, roles, groups, draft: draftOf(outer.composer.draft, false)},
            };
        }
        const inner = lane.ctx.value;
        const target = lane.activeRuntime.value;
        const meta = EXTERNAL_RUNTIME_META[target];
        // 没有内置模型时没有“默认”可回，不给那一步。
        const builtins = deps.builtinModel() === false ? outer.composer.models.filter((model) => model.key !== "") : outer.composer.models;
        const models = withLocks([...builtins, ...modelsOf.value, ...missingCurrent.value]);
        const engine = engineOf(target);
        const failure = lane.problem.value;
        const {fault: _none, ...composer} = inner.composer;
        const carried = outer.session !== null && nativeReady.value;
        return {
            ...inner,
            session: !carried
                ? inner.session
                : {...outer.session!, ...(outer.session!.identity === undefined ? {title: outer.session!.title === "" ? inner.session?.title ?? "" : outer.session!.title, profileName: meta.name, profileIcon: meta.icon} : {})},
            availability: outer.availability.status === "archived" ? outer.availability : inner.availability,
            interaction: {
                ...inner.interaction,
                ...interaction,
                canCreate: outer.interaction.canCreate ?? true,
                canArchive: outer.interaction.canArchive,
                canRestore: outer.interaction.canRestore,
                ...(outer.interaction.placement === undefined ? {} : {placement: outer.interaction.placement}),
            },
            composer: {
                ...composer,
                models,
                roles,
                groups,
                modelKey: currentKey.value,
                effectiveModel: null,
                thinkingLevels: [],
                thinking: null,
                ...(engine === undefined ? {} : {effort: externalEffort(engine, lane.picked.value, lane.chosenEffort.value)}),
                handy: deps.picks.current(),
                ...(outer.composer.thinkingStyle === undefined ? {} : {thinkingStyle: outer.composer.thinkingStyle}),
                ...(outer.composer.thinkingLush === undefined ? {} : {thinkingLush: outer.composer.thinkingLush}),
                draft: draftOf(inner.composer.draft, true),
                ...(failure === null ? {} : {fault: faultOf(failure, models)}),
            },
            ...(outer.dividers === undefined ? {} : {dividers: {...outer.dividers, unreadFrom: null}}),
            ...(outer.reminders === undefined ? {} : {reminders: outer.reminders}),
        };
    });

    // ─── 换边 ───────────────────────────────────────────────────────────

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
            const localId = `moved-${deps.newId()}`;
            added.set(uri, localId);
            to.act({type: "composer.attachmentAdded", localId, kind: "image", file: file!});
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
                return true;
            });
            if (moved && abandoned !== null) await lane.archive(abandoned);
        });
    };

    const setModel = async (modelKey: string): Promise<void> => {
        if (lockedFor(modelKey)) return;
        const target = parseExternalModelKey(modelKey);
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
        // 键里没写模型时（“用这一家”）记实际落到的那一个；清单里没有的不记。
        const used = target.model === null ? currentKey.value : modelKey;
        if (modelsOf.value.some((model) => model.key === used)) deps.picks.used(used);
    };

    // ─── 跟着内置会话走 ─────────────────────────────────────────────────

    /** 承载在这个会话里的外部对话。归了档的不算，除非引擎回过话：用户在别处归档的那场仍要看得到，换模型时丢下的空场不要。 */
    const attached = computed((): ChatItem | null => {
        const id = native.sessionId.value;
        if (id === null || !nativeEmpty.value) return null;
        const mine = lane.items.value.filter((chat) => chat.caller === id && (!chat.archived || chat.answered));
        return mine.toSorted((a, b) => b.updatedAt - a.updatedAt)[0] ?? null;
    });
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

    const scope = effectScope(true);
    scope.run(() => {
        watch(lane.selected, (chat) => {
            if (chat !== null) drafting.value = false;
        }, {flush: "sync"});
        // 换了会话：先离开外部那一场。同步做，视图不会把上一场的消息画到这个会话名下。
        watch(native.opened, () => {
            if (moving > 0) return;
            drafting.value = false;
            lane.leave();
        }, {flush: "sync"});
        watch(native.sessionId, (id) => {
            if (moving > 0 || id !== null) return;
            drafting.value = false;
            lane.leave();
        }, {flush: "sync"});
        watch(() => attached.value?.id ?? null, (chat) => {
            if (chat === null || moving > 0 || lane.selected.value === chat || drafting.value && lane.draftText() !== "") return;
            drafting.value = false;
            lane.act({type: "session.select", sessionId: chat});
        }, {immediate: true});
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
        watch([borrowed, external, deps.pageVisible] as const, ([count, on, visible]) => lane.setVisible({drawn: count > 0 && on, watched: count > 0 && on && visible}), {immediate: true, flush: "sync"});
    });

    // ─── 动作 ───────────────────────────────────────────────────────────

    const background = (work: Promise<unknown>, type: string): void => void work.catch((error: unknown) => {
        deps.report("unified-host-failed", `${type}: ${error instanceof Error ? error.message : String(error)}`);
    });

    const startWith = async (modelKey: string): Promise<void> => {
        await idle();
        if (await native.create() === null) return;
        // 没有内置模型时，新会话一建出来就会自己落到外部模型上：等它落好再换成要的这个。
        await idle();
        await setModel(modelKey);
    };

    function act(action: AgentViewAction): void {
        switch (action.type) {
            // 字还在输入框里，搬完再按。
            case "composer.submit":
                if (frozen > 0) return;
                break;
            // 还在换上一个：两次换会互相盖掉草稿。
            case "model.set":
                if (moving === 0) background(setModel(action.modelKey), action.type);
                return;
            case "model.star": deps.picks.star(action.modelKey, action.starred); return;
            case "model.manage": native.act(action); return;
            case "model.manageExternal": deps.openExternalSettings(); return;
            case "model.groupAct": {
                const target = runtimeOfGroup(action.groupId);
                if (target !== null) deps.setup(target, action.action as ExternalSetupAction);
                return;
            }
            // 会话的列表、改名、归档都是内置会话的。
            case "session.create":
            case "session.select":
            case "session.rename":
            case "session.archive":
            case "session.restore":
            case "reminder.act":
                native.act(action);
                return;
        }
        if (!external.value) {
            native.act(action);
            return;
        }
        switch (action.type) {
            case "thinking.set": background(lane.choose({effort: levelToEffort(action.level)}), action.type); return;
            case "thinking.reset": background(lane.choose({effort: null}), action.type); return;
            case "availability.act":
                if (action.action === "restore") native.act(action);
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
            lane.leave();
            native.dispose();
        },
        external: {runtime, shownChat: lane.shown},
        startWith,
        async chooseOrStart(modelKey) {
            await idle();
            await (lockedFor(modelKey) ? startWith(modelKey) : setModel(modelKey));
        },
        start: (signal) => lane.start(signal),
    };
}
