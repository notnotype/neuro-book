/**
 * 聊到一半换模型在窗口里走到了哪一步（docs/specs/agent/external-sessions.md“换模型接着聊”）：画在选模型浮层里的那一页、“等说完再换”的
 * 排队，以及叫服务端去换。换成之前什么都不动，所以哪一步停下，原对话与草稿都还是原来的样子。
 *
 * 一次交接的先后：（等说完、停下或撤下）→ 草稿的图片搬到新的一边 → 服务端 `run` → 眼前换过去。前三步都能取消。
 */

import type {ComposerHandoffChoice, ComposerHandoffView, ComposerIcon} from "@notnotype/nb-agent-ui";
import type {Text, TextRef} from "@notnotype/nb-ui/text";
import type {RemoteClient} from "@notnotype/nb-runtime/remote";
import {computed, effectScope, shallowRef, watch} from "vue";
import type {ComputedRef} from "vue";

import type {modelSwitchContract, SwitchFailure, SwitchModel, SwitchStage} from "../shared/model-switch";
import {parseExternalModelKey} from "../shared/external-chats";
import type {ChatFailure, ExternalRuntime} from "../shared/external-chats";
import {agentText} from "../shared/text";
import {EXTERNAL_RUNTIME_META} from "./external-chats";

/** 搬到新一边的草稿。 */
export interface CarriedDraft {
    /** 换成了：把眼前换过去，草稿放好。`chat` 是接着聊的外部对话，换回内置时为 null。 */
    land(chat: string | null): Promise<void>;
    /** 没换成：丢掉搬过去的图片，原来的草稿没有动过。 */
    undo(): void;
}

export interface HandoffFailure {
    readonly title: Text;
    readonly reason: Text;
    /** 一步能修好它的动作；做完用户自己点“再试一次”。 */
    readonly fix?: {readonly label: TextRef; readonly run: () => void};
}

export interface HandoffTarget extends SwitchModel {
    readonly icon?: ComposerIcon;
}

export interface ModelHandoffDeps {
    readonly remote: Pick<RemoteClient<typeof modelSwitchContract>, "run" | "events">;
    /** 承载这场对话的内置会话。 */
    readonly caller: () => string | null;
    readonly from: () => SwitchModel;
    /** 有等批准的、正在说（含排着队、说完会自己接着说的），或都没有。响应式。 */
    readonly occupied: () => "approval" | "running" | null;
    /** 停下正在说的、撤下等批准的。只有马上要接着说的话、还没开口时没有东西可停，交回 false。 */
    readonly stop: () => boolean;
    /** 占着的那一轮真的说完了：停下、出错、中断都不算。`occupied` 归零之后读。 */
    readonly canRunQueued: () => boolean;
    readonly carry: (target: SwitchModel, signal: AbortSignal) => Promise<{readonly ok: true; readonly draft: CarriedDraft} | {readonly ok: false; readonly reason: TextRef}>;
    /** 这一页除了步骤以外的内容。 */
    readonly describe: (target: HandoffTarget) => Omit<ComposerHandoffView, "step">;
    readonly explain: (failure: SwitchFailure, target: SwitchModel) => HandoffFailure;
    /** 正在回复、等批准时的那一句。 */
    readonly occupiedText: (kind: "approval" | "running") => TextRef;
    /** 取消或没换成之后核对一次：中止的那一刻服务端可能刚好已经换成。 */
    readonly resync: () => Promise<void>;
    readonly schedule: (run: () => void, delay: number) => () => void;
    readonly report: (code: string, message: string) => void;
}

export interface ModelHandoff {
    readonly view: ComputedRef<ComposerHandoffView | null>;
    readonly queued: ComputedRef<{readonly model: string; readonly icon?: ComposerIcon} | null>;
    /** 正在换：不能发送，也不能再换别的。 */
    readonly moving: ComputedRef<boolean>;
    open(target: HandoffTarget): void;
    choose(choice: ComposerHandoffChoice): void;
    /** 眼前换了别的会话：没换成的都作罢。 */
    leave(): void;
    dispose(): void;
}

type Phase =
    | {readonly kind: "ask"}
    | {readonly kind: "settling"; readonly was: "approval" | "running"}
    | {readonly kind: "moving"; readonly stage: SwitchStage | "draft"; readonly cancelling: boolean; readonly controller: AbortController}
    | {readonly kind: "failed"; readonly failure: HandoffFailure};
interface Current {
    readonly target: HandoffTarget;
    /** 打开时就定下：换成的那一刻“现在的模型”已经变了，这一页还没收起。 */
    readonly page: Omit<ComposerHandoffView, "step">;
    readonly phase: Phase;
}

/** 服务端那边差一点才收口（上一轮刚说完、上一次交接刚取消）：隔一会儿再问，问几次还不行才算没换成。 */
const RETRY_MS = 300;
const RETRIES = 8;

export function createModelHandoff(deps: ModelHandoffDeps): ModelHandoff {
    const current = shallowRef<Current | null>(null);
    const queued = shallowRef<HandoffTarget | null>(null);
    const scope = effectScope(true);

    const enter = (phase: Phase): void => {
        if (current.value !== null) current.value = {...current.value, phase};
    };
    const pause = (): Promise<void> => new Promise((resolve) => void deps.schedule(resolve, RETRY_MS));

    const begin = async (target: HandoffTarget): Promise<void> => {
        const caller = deps.caller();
        if (caller === null) {
            current.value = null;
            return;
        }
        const controller = new AbortController();
        const {signal} = controller;
        const from = deps.from();
        const page = current.value?.page ?? deps.describe(target);
        const mine = (): boolean => current.value?.phase.kind === "moving" && current.value.phase.controller === controller;
        const at = (stage: SwitchStage | "draft"): void => {
            if (mine() && !signal.aborted) enter({kind: "moving", stage, cancelling: false, controller});
        };
        const close = (failure: HandoffFailure | null): void => {
            if (mine()) current.value = failure === null ? null : {target, page, phase: {kind: "failed", failure}};
        };
        queued.value = null;
        current.value = {target, page, phase: {kind: "moving", stage: "draft", cancelling: false, controller}};

        const carried = await deps.carry(target, signal);
        if (!carried.ok) {
            close(signal.aborted ? null : {title: agentText("externalChats.handoff.failed.title"), reason: carried.reason});
            return;
        }
        if (signal.aborted) {
            carried.draft.undo();
            close(null);
            return;
        }
        at("checking");
        // 阶段只是给人看的：订阅不上照样换。
        const stages = await deps.remote.events.stage.subscribe({caller}, ({stage}) => at(stage));
        try {
            for (let tries = 0; ; tries += 1) {
                const result = await deps.remote.run({caller, from: {key: from.key, name: from.name}, to: {key: target.key, name: target.name}}, {signal});
                if (result.ok && result.value.ok) {
                    await carried.draft.land(result.value.chat);
                    close(null);
                    return;
                }
                const failure: SwitchFailure | null = result.ok ? result.value as SwitchFailure : null;
                const soon = failure?.code === "busy" || failure?.code === "running" && deps.occupied() === null;
                if (soon && !signal.aborted && tries < RETRIES) {
                    await pause();
                    if (!signal.aborted) continue;
                }
                carried.draft.undo();
                await deps.resync();
                close(signal.aborted ? null : failure === null
                    ? {title: agentText("externalChats.handoff.failed.title"), reason: agentText("externalChats.handoff.failed.unreachable")}
                    : deps.explain(failure, target));
                return;
            }
        } finally {
            if (stages.ok) stages.value.release();
        }
    };
    const start = (target: HandoffTarget): void => void begin(target).catch((error: unknown) => {
        deps.report("model-handoff-failed", error instanceof Error ? error.message : String(error));
        enter({kind: "failed", failure: {title: agentText("externalChats.handoff.failed.title"), reason: agentText("externalChats.handoff.failed.unreachable")}});
    });

    /**
     * 停下，等它收口（下面的监听接着换）。上一句刚说完、待发的那句还没开口的空当里没有东西可停：等它开口再停。一直不开口就照样去换，
     * 由服务端说明为什么换不了，不停在“正在停下”上。
     */
    const settle = (target: HandoffTarget, was: "approval" | "running"): void => {
        const phase = {kind: "settling", was} as const;
        enter(phase);
        const attempt = (left: number): void => {
            if (current.value?.phase !== phase || deps.stop()) return;
            if (left === 0) start(target);
            else deps.schedule(() => attempt(left - 1), RETRY_MS);
        };
        attempt(RETRIES);
    };

    scope.run(() => {
        // 停下、撤下之后等它真的收口；“等说完再换”等到这一轮与排着队的都说完。
        watch(deps.occupied, (kind) => {
            if (kind !== null) return;
            if (current.value?.phase.kind === "settling") start(current.value.target);
            else if (current.value === null && queued.value !== null) {
                if (deps.canRunQueued()) start(queued.value);
                else queued.value = null;
            }
        });
    });

    const view = computed((): ComposerHandoffView | null => {
        if (current.value === null) return null;
        const {page, phase} = current.value;
        switch (phase.kind) {
            case "ask": {
                const kind = deps.occupied();
                return {...page, step: kind === null ? {kind: "confirm"} : {kind, text: deps.occupiedText(kind)}};
            }
            case "settling": return {...page, step: {kind: "settling", text: agentText(`externalChats.handoff.settling.${phase.was}`)}};
            case "moving": return {...page, step: {kind: "moving", text: agentText(`externalChats.handoff.stage.${phase.stage}`, {model: page.to.name}), ...(phase.cancelling ? {cancelling: true} : {})}};
            case "failed": return {...page, step: {kind: "failed", title: phase.failure.title, reason: phase.failure.reason, ...(phase.failure.fix === undefined ? {} : {fix: phase.failure.fix.label})}};
        }
    });

    const abort = (): void => {
        const phase = current.value?.phase;
        if (phase?.kind !== "moving" || phase.cancelling) return;
        enter({...phase, cancelling: true});
        phase.controller.abort();
    };

    return {
        view,
        queued: computed(() => (queued.value === null ? null : {model: queued.value.name, ...(queued.value.icon === undefined ? {} : {icon: queued.value.icon})})),
        moving: computed(() => current.value?.phase.kind === "moving"),
        open(target) {
            const phase = current.value?.phase.kind;
            if (phase === "moving" || phase === "settling") return;
            queued.value = null;
            current.value = {target, page: deps.describe(target), phase: {kind: "ask"}};
        },
        choose(choice) {
            if (choice === "unqueue") {
                queued.value = null;
                return;
            }
            const now = current.value;
            if (now === null) return;
            const {phase, target} = now;
            const kind = deps.occupied();
            switch (choice) {
                case "back":
                case "review":
                    if (phase.kind === "ask" || phase.kind === "failed") current.value = null;
                    return;
                case "confirm":
                case "retry":
                    if (phase.kind !== "ask" && phase.kind !== "failed") return;
                    // 点下去的当口又说起来了：回到三选一。
                    if (kind === null) start(target);
                    else enter({kind: "ask"});
                    return;
                case "wait":
                    if (phase.kind !== "ask") return;
                    current.value = null;
                    if (kind === null) start(target);
                    else queued.value = target;
                    return;
                case "stop":
                case "withdraw":
                    if (phase.kind !== "ask") return;
                    if (kind === null) {
                        start(target);
                        return;
                    }
                    settle(target, kind);
                    return;
                case "cancel":
                    if (phase.kind === "settling") current.value = null;
                    else abort();
                    return;
                case "fix":
                    if (phase.kind === "failed") phase.failure.fix?.run();
            }
        },
        leave() {
            queued.value = null;
            const phase = current.value?.phase;
            if (phase?.kind === "moving") phase.controller.abort();
            current.value = null;
        },
        dispose() {
            this.leave();
            scope.stop();
        },
    };
}

/** 这一页上除了步骤以外的内容；`identity` 是 Bot 的名字与头像，普通对话为 null。 */
export function handoffPage(from: HandoffTarget, to: HandoffTarget, identity: {readonly name: string; readonly avatar?: string} | null): Omit<ComposerHandoffView, "step"> {
    const outside = parseExternalModelKey(to.key) !== null;
    const end = ({key, name, icon}: HandoffTarget): ComposerHandoffView["from"] => ({
        name, origin: agentText(parseExternalModelKey(key) === null ? "externalChats.handoff.originBuiltin" : "externalChats.handoff.originExternal"), ...(icon === undefined ? {} : {icon}),
    });
    return {
        from: end(from),
        to: end(to),
        tag: agentText(outside ? "externalChats.handoff.tagExternal" : "externalChats.handoff.tagBuiltin"),
        companion: identity === null
            ? {still: agentText("externalChats.handoff.stillChat"), icon: "i-lucide-message-circle"}
            : {still: agentText("externalChats.handoff.stillBot", {name: identity.name}), ...(identity.avatar === undefined ? {} : {avatar: identity.avatar})},
        stays: identity === null ? agentText("externalChats.handoff.staysChat") : agentText("externalChats.handoff.staysBot", {name: identity.name}),
        carries: agentText(outside ? "externalChats.handoff.carriesExternal" : "externalChats.handoff.carriesBuiltin"),
    };
}

/** 一次没换成写成人话，加上一步能修好它的动作。 */
export function explainSwitch(failure: SwitchFailure, target: SwitchModel, deps: {
    readonly engineMessage: (failure: ChatFailure, engine: ExternalRuntime) => string;
    readonly setup: (engine: ExternalRuntime, action: "install" | "login" | "usage" | "manage") => void;
    readonly manageModels: () => void;
}): HandoffFailure {
    const engine = parseExternalModelKey(target.key)?.runtime;
    if (failure.code === "engine" && failure.failure !== undefined && engine !== undefined) {
        const reason = failure.failure;
        const {code} = reason;
        const action = code === "not-installed" ? "install" : code === "not-logged-in" ? "login" : code === "usage-limit" ? "usage" : "manage";
        // 人设读不出与账号用不了这个模型，去设置里都改不了：换一个或回来再试。
        const fixable = code !== "persona-unavailable" && code !== "model-unavailable";
        return {
            title: agentText(`externalChats.failure.${code}.title`, {agent: EXTERNAL_RUNTIME_META[engine].name}),
            reason: code === "failed" && reason.detail !== undefined ? reason.detail : deps.engineMessage(reason, engine),
            ...(fixable ? {fix: {label: action === "manage" ? agentText("externalChats.handoff.checkConnection") : agentText(`externalChats.picker.action.${action}`), run: () => deps.setup(engine, action)}} : {}),
        };
    }
    const {code} = failure;
    if (code === "engine-disabled" && engine !== undefined) {
        return {
            title: agentText("externalChats.handoff.disabled.title", {agent: EXTERNAL_RUNTIME_META[engine].name}),
            reason: agentText("externalChats.handoff.disabled.reason"),
            fix: {label: agentText("externalChats.handoff.disabled.enable"), run: () => deps.setup(engine, "manage")},
        };
    }
    return {
        title: agentText("externalChats.handoff.failed.title"),
        reason: agentText(`externalChats.handoff.failed.${code === "engine" || code === "engine-disabled" || code === "cancelled" ? "unreachable" : code}`),
        ...(code === "builtin-model" ? {fix: {label: agentText("externalChats.picker.action.manage"), run: deps.manageModels}} : {}),
    };
}
