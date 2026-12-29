/**
 * Lab 里聊到一半换模型（docs/specs/agent/external-sessions.md“换模型接着聊”）：折页走哪一步、写什么，由产品的 `model-handoff.ts` 算，
 * 这里只假装服务端，并把换成的结果写回场景的 ctx。
 */

import {onBeforeUnmount} from "vue";
import {agentRef} from "@notnotype/nb-agent-ui";
import type {AgentConversationContext, AgentViewAction, ComposerHandoffChoice, ComposerHandoffView, MessageView, PendingInputView} from "@notnotype/nb-agent-ui";
import {isTextRef} from "@notnotype/nb-ui/text";
import type {Text} from "@notnotype/nb-ui/text";

import {switchView} from "nbook/plugins/agent/web/external-legs";
import {originIcon} from "nbook/plugins/agent/web/external-models";
import {createModelHandoff, explainSwitch, handoffPage} from "nbook/plugins/agent/web/model-handoff";
import type {ModelHandoffDeps} from "nbook/plugins/agent/web/model-handoff";

import {BOT_AVATAR} from "./data";
import {externalTexts} from "./external-samples";
import type {SampleLocale} from "./external-samples";

export interface LabHandoff {
    /** 换到哪个模型键。 */
    readonly to: string;
    readonly bot?: boolean;
    readonly talk?: "running" | "approval";
    /** 假的服务端怎么收场；缺省走完各阶段、换成。`hold` 停在整理前情。 */
    readonly outcome?: "ok" | "hold" | "login" | "write";
    /** 翻到那一页之后自动点哪个。 */
    readonly choose?: ComposerHandoffChoice;
    /** 已经换过去了。 */
    readonly landed?: boolean;
}

const STAGE_MS = 1_400;
const at = (seconds: number): number => Date.UTC(2026, 11, 29, 14, 0, seconds);
const ask = (id: string, seconds: number, text: string): MessageView => ({kind: "user", id, timestamp: at(seconds), intent: "normal", blocks: [{kind: "text", text}], contentOmitted: false});
const reply = (id: string, seconds: number, text: string, model: string, status: "done" | "streaming" = "done"): MessageView => ({kind: "assistant", id, timestamp: at(seconds), status, text, thinking: "", model, toolCalls: [], contentOmitted: false});
const TALK = {
    "zh-CN": {bot: "星璃", first: "第六章开头想写得更有悬念，从哪里起笔？", second: "从钟声起笔。门外的钟敲了十三下，陈砚数到第十三下才想起来，镇上的钟楼三年前就塌了。", third: "好，那陈砚接下来的反应写短一点。", fourth: "他没有回头，只把门闩又按紧了一寸。钟声停了，屋里的灯也跟着矮下去。"},
    "en-US": {bot: "Xingli", first: "I want chapter six to open with more suspense. Where should it start?", second: "Start with the bell. It strikes thirteen, and only then does Chen Yan remember the clock tower fell three years ago.", third: "Good. Keep his reaction short.", fourth: "He doesn't turn around. He only presses the bolt another inch home."},
} as const;
const APPROVAL: PendingInputView = {kind: "approval", id: "ho-1", toolCallId: "call-ho-1", tool: "edit", args: {path: "project://正文/第六章.md"}, preview: {state: "ready", files: [{address: "project://正文/第六章.md", kind: "diff", before: "客栈的早晨来得很迟。\n陈砚推开窗。", after: "门外的钟敲了十三下。\n陈砚推开窗。"}]}};

export function useLabHandoff({handoff: scene, locale, ctx, write}: {
    readonly handoff: LabHandoff;
    readonly locale: SampleLocale;
    readonly ctx: () => AgentConversationContext;
    readonly write: (patch: Partial<AgentConversationContext>) => void;
}) {
    const {say} = externalTexts(locale);
    const talk = TALK[locale];
    const timers = new Set<ReturnType<typeof setTimeout>>();
    const later = (run: () => void, delay: number): (() => void) => {
        const timer = setTimeout(() => {
            timers.delete(timer);
            run();
        }, delay);
        timers.add(timer);
        return () => clearTimeout(timer);
    };
    const nameOf = (key: string): string => ctx().composer.models.find((model) => model.key === key)?.label ?? key;
    const target = (key: string) => {
        const icon = originIcon(key, ctx().composer.models, ctx().composer.groups ?? []);
        return {key, name: nameOf(key), ...(icon === undefined ? {} : {icon})};
    };
    const from = () => target(ctx().composer.modelKey ?? "");
    const isOutside = (key: string): boolean => key.startsWith("external:");
    const settle = (): void => write({
        run: {status: "idle", phase: ""}, pendingInputs: [],
        messages: ctx().messages.map((message) => (message.kind === "assistant" && message.status === "streaming" ? {...message, status: "stopped"} : message)),
    });
    /** 换成：最后一道轻痕能换回，前面的不能（产品的 `tidyTraces`）。 */
    const land = (before: ReturnType<typeof target>, now: ReturnType<typeof target>): void => {
        const earlier = ctx().messages.map((message) => {
            if (message.kind !== "system" || message.modelSwitch === undefined) return message;
            const {back: _gone, ...modelSwitch} = message.modelSwitch;
            return {...message, modelSwitch};
        });
        write({messages: [...earlier, trace(before, now, 300 + earlier.length)], composer: {...ctx().composer, modelKey: now.key, effectiveModel: isOutside(now.key) ? null : now.name}});
    };
    const trace = (before: ReturnType<typeof target>, now: ReturnType<typeof target>, seconds: number): MessageView => {
        const {note, ...view} = switchView(before, now, !isOutside(now.key) ? null : scene.bot === true ? "bot" : "chat", now.icon);
        return {kind: "system", id: `ho-switch-${String(seconds)}`, timestamp: at(seconds), source: "model_switch", label: agentRef("stream.switchedTo", {model: now.name}), text: "", modelSwitch: {...view, ...(note === undefined ? {} : {note: plain(note)})}};
    };
    /** Lab 的翻译端口只有视图自己的目录，产品的句子在这里先写成字。 */
    const plain = (value: Text): string => (isTextRef(value) ? say(value.key as never, value.params) : String(value));

    let listenStage: (value: {stage: string}) => void = () => undefined;
    const remote: ModelHandoffDeps["remote"] = {
        events: {stage: {subscribe: async (_filter: unknown, listen: (value: {stage: string}) => void) => {
            listenStage = listen;
            return {ok: true, value: {release: () => undefined}};
        }}},
        run: async (input: {to: {key: string}}, {signal}: {signal: AbortSignal}) => {
            const stopped = new Promise<"stopped">((resolve) => signal.addEventListener("abort", () => resolve("stopped"), {once: true}));
            const pause = (): Promise<"stopped" | "passed"> => Promise.race([stopped, new Promise<"passed">((resolve) => void later(() => resolve("passed"), STAGE_MS))]);
            const failed = (value: object) => ({ok: true, value: {ok: false, ...value}});
            for (const stage of isOutside(input.to.key) ? ["checking", "digest", "creating"] : ["checking", "importing"]) {
                listenStage({stage});
                if (stage === "digest" && scene.outcome === "hold") {
                    await stopped;
                    return failed({code: "cancelled"});
                }
                if (await pause() === "stopped") return failed({code: "cancelled"});
                if (stage === "checking" && scene.outcome === "login") return failed({code: "engine", failure: {code: "not-logged-in"}});
            }
            return scene.outcome === "write" ? failed({code: "write-failed"}) : {ok: true, value: {ok: true, chat: null}};
        },
    } as never;

    const engine = createModelHandoff({
        remote,
        caller: () => "lab",
        from,
        occupied: () => (ctx().pendingInputs.length > 0 ? "approval" : ctx().run.status === "idle" ? null : "running"),
        // 停下不是一瞬间的事：等它收口的那一步看得见。
        stop: () => {
            later(settle, 900);
            return true;
        },
        canRunQueued: () => true,
        carry: async ({key}) => ({ok: true, draft: {land: async () => land(from(), target(key)), undo: () => undefined}}),
        describe: (to) => handoffPage(from(), to, scene.bot === true ? {name: talk.bot, avatar: BOT_AVATAR} : null),
        explain: (failure, to) => explainSwitch(failure, to, {
            engineMessage: (reason) => say(reason.code === "not-logged-in" ? "externalChats.picker.loginHint" : `externalChats.failure.${reason.code}.message`),
            setup: () => undefined,
            manageModels: () => undefined,
        }),
        occupiedText: (kind) => ({kind: "text", ns: "nbook.agent", key: `externalChats.handoff.${kind}`, params: {name: talk.bot}}),
        resync: async () => undefined,
        schedule: later,
        report: (code, message) => {
            throw new Error(`${code}: ${message}`);
        },
    });
    onBeforeUnmount(() => {
        engine.dispose();
        for (const timer of timers) clearTimeout(timer);
    });

    const opening = [ask("ho-u1", 0, talk.first), reply("ho-a1", 20, talk.second, "")];
    const middle = ask("ho-u2", 90, talk.third);
    const [now, other] = [from(), target(scene.to)];
    write({
        ...(scene.bot === true ? {session: {...ctx().session!, title: talk.bot, profileName: talk.bot, avatar: BOT_AVATAR, identity: {name: talk.bot, avatar: BOT_AVATAR}}} : {}),
        ...(scene.talk === undefined ? {run: {status: "idle", phase: ""}} : {run: {status: scene.talk === "running" ? "running" : "waiting", phase: "", startedAt: at(95)}}),
        pendingInputs: scene.talk === "approval" ? [APPROVAL] : [],
        now: at(120),
        runSpans: [{from: at(0), to: at(20)}, ...(scene.talk === undefined ? [] : [{from: at(90), to: null}])],
        messages: scene.landed === true
            ? isOutside(scene.to) ? opening : [...opening, trace(other, now, 60), middle, reply("ho-a2", 95, talk.fourth, "")]
            : scene.talk === undefined ? opening : [...opening, middle, ...(scene.talk === "running" ? [reply("ho-a2", 95, talk.fourth.slice(0, 14), "", "streaming")] : [])],
    });
    if (scene.landed === true) land(now, other);

    return {
        /** 要翻到那一页的翻过去；交回 true 时不再走一般的处理。 */
        handle(action: AgentViewAction): boolean {
            if (action.type === "model.handoff") engine.choose(action.choice);
            else if (action.type === "model.set" && isOutside(action.modelKey) !== isOutside(ctx().composer.modelKey ?? "")) engine.open(target(action.modelKey));
            else return false;
            return true;
        },
        shown(value: AgentConversationContext): AgentConversationContext {
            const view = engine.view.value;
            return {
                ...value,
                interaction: {...value.interaction, canChangeRuntime: !engine.moving.value, canSend: !engine.moving.value},
                composer: {...value.composer, handoff: view === null ? null : written(view, plain), handoffQueued: engine.queued.value},
            };
        },
        start(): void {
            if (scene.landed === true) return;
            engine.open(target(scene.to));
            if (scene.choose !== undefined) engine.choose(scene.choose);
        },
    };
}

function written(view: ComposerHandoffView, plain: (value: Text) => string): ComposerHandoffView {
    const {step} = view;
    return {
        ...view,
        from: {...view.from, origin: plain(view.from.origin)},
        to: {...view.to, origin: plain(view.to.origin)},
        tag: plain(view.tag),
        companion: {...view.companion, still: plain(view.companion.still)},
        stays: plain(view.stays),
        carries: plain(view.carries),
        step: step.kind === "confirm" ? step
            : step.kind === "failed" ? {...step, title: plain(step.title), reason: plain(step.reason), ...(step.fix === undefined ? {} : {fix: plain(step.fix)})}
                : {...step, text: plain(step.text)},
    };
}
