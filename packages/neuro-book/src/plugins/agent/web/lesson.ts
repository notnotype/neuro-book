/**
 * “学一遍”（docs/specs/agent/conversation.md 输出 80）：接上模型后在消息视图的对话里带用户走一遍发送、批准、（撤回、）接下来做什么。
 *
 * 只读宿主的视图状态（会话 id、运行状态、等用户的事项、继续态），只发两种视图动作：`composer.fill`（替用户写那一句用 `transient`，不存成
 * 草稿；放回原草稿用普通的）与最后一步的 `composer.submit`。不改运行时，也不知道自己画在哪：`state`、`visible`、`attention` 交给对话位置去画。
 *
 * 时序：
 * - `start` 之后等宿主开着一个会话再填那一句，并记下这个会话 id，之后换了会话就收起。接好模型的那一刻会话还没打开，所以要等，不能当场记。
 *   原草稿从草稿存储读（`readDraft`），不取输入框里的字：会话刚打开时存着的草稿可能还没读回来，那时输入框是空的。
 * - 发出的判断是运行开始（状态离开 `idle`）。发出时宿主清掉了存着的草稿，所以这时用普通填入放回原草稿。
 * - 运行结束看继续态：为空是正常结束，到撤回（有撤回能力时）或最后一步；出错、被停止收起。
 */
import {computed, shallowRef, watch} from "vue";
import type {ComputedRef, Ref, ShallowRef} from "vue";

import type {AgentConversationContext, AgentViewAction} from "@notnotype/nb-agent-ui";

export type LessonStep = "send" | "approve" | "undo" | "next";

/** 宿主能撤回 AI 对正文的改动时给（w00048）；现在没有，传 null，这一步不出现、不计步数。 */
export interface LessonUndoPort {
    /** 此刻能不能撤回刚才那次改动；读宿主的状态，变成 false（撤回了或不能撤回了）时离开这一步。 */
    available(): boolean;
    /** 要点的按钮的选择器（光画在它上面）。 */
    readonly target: string;
}

export type LessonState =
    | {readonly kind: "off"}
    | {readonly kind: "on"; readonly step: LessonStep; readonly index: number; readonly total: number}
    /** 跳过之后的一行“想再学一遍，在‘帮助’里”，可以关掉。 */
    | {readonly kind: "skipped"};

export interface LessonHost {
    readonly ctx: Readonly<Ref<AgentConversationContext>>;
    readonly sessionId: Readonly<Ref<string | null>>;
    act(action: AgentViewAction): void;
}

export interface Lesson {
    readonly state: Readonly<ShallowRef<LessonState>>;
    /** 这一刻画不画：回话期间不画，等你批准时除外。 */
    readonly visible: ComputedRef<boolean>;
    /** 要点的按钮（对话视图的 `attention`）；不画时为 null。 */
    readonly attention: ComputedRef<"send" | "approve" | null>;
    /**
     * 开始（或重来）：`sentence` 是填进输入框的那一句；`chapter` 为假时那一句里是自带样例，没有批准与撤回两步。
     * 宿主还没开着会话时等它开着。
     */
    start(options: {readonly sentence: string; readonly chapter: boolean}): void;
    skip(): void;
    /** 关掉最后一步或跳过后的那一行。 */
    close(): void;
    /** 最后一步的开场白：发出并结束。 */
    starter(text: string): void;
    dispose(): void;
}

const OFF: LessonState = {kind: "off"};

export function createLesson(options: {
    readonly host: LessonHost;
    readonly undo: LessonUndoPort | null;
    /** 读这个会话存着的草稿（没有为 null）。 */
    readonly readDraft: (session: string) => Promise<string | null>;
}): Lesson {
    const {host, undo} = options;
    const state = shallowRef<LessonState>(OFF);
    /** 本次的步骤表、会话、原草稿与是否已发出；不在 `state` 里，界面不用。 */
    let steps: readonly LessonStep[] = [];
    let session: string | null = null;
    let original = "";
    let sent = false;
    let waiting: {readonly sentence: string} | null = null;
    /** 每次 `start` 加一：读草稿回来时已经换了一轮就不再填。 */
    let round = 0;

    const go = (step: LessonStep): void => {
        state.value = {kind: "on", step, index: steps.indexOf(step) + 1, total: steps.length};
    };
    const end = (next: LessonState = OFF): void => {
        state.value = next;
        session = null;
        waiting = null;
        sent = false;
    };
    /** 发出之后输入框已被宿主清空，原草稿为空时不用动；没发出就跳过时要换掉那一句，空的也放回。 */
    const restoreDraft = (always: boolean): void => {
        if (always || original !== "") host.act({type: "composer.fill", text: original});
    };

    const ownApproval = computed(() => host.ctx.value.pendingInputs.some((item) => item.kind === "approval" && item.source === undefined));
    const running = computed(() => host.ctx.value.run.status !== "idle");

    const begin = (sentence: string, id: string): void => {
        const mine = ++round;
        session = id;
        waiting = null;
        const typed = host.ctx.value.composer.draft.text;
        void options.readDraft(id).then((saved) => saved, () => null).then((saved) => {
            if (mine !== round || session !== id) return;
            original = typed !== "" ? typed : (saved ?? "");
            host.act({type: "composer.fill", text: sentence, transient: true});
            go("send");
        });
    };

    const stops = [
        watch(host.sessionId, (id) => {
            if (waiting !== null && id !== null) begin(waiting.sentence, id);
            else if (session !== null && id !== session) end();
        }),
        watch(running, (now) => {
            const current = state.value;
            if (current.kind !== "on") return;
            if (now) {
                if (!sent) {
                    sent = true;
                    restoreDraft(false);
                }
                return;
            }
            if (!sent) return;
            // 运行结束：正常结束才往下走，出错或被停止收起（继续态不为空）。
            if (host.ctx.value.composer.resume !== null) {
                end();
                return;
            }
            if (current.step === "send" || current.step === "approve") go(steps.includes("undo") && undo?.available() === true ? "undo" : "next");
        }),
        watch(ownApproval, (now) => {
            const current = state.value;
            if (now && current.kind === "on" && sent && current.step === "send" && steps.includes("approve")) go("approve");
        }),
        // `available()` 读的是宿主的状态，不是响应式的：跟着视图状态（宿主每次变化都换一份）重新问。
        watch(() => (state.value.kind === "on" && state.value.step === "undo" && host.ctx.value !== null ? undo?.available() ?? false : null), (now) => {
            if (now === false) go("next");
        }),
    ];

    const visible = computed(() => {
        const current = state.value;
        if (current.kind === "skipped") return true;
        if (current.kind !== "on") return false;
        if (current.step === "approve" && ownApproval.value) return true;
        return !running.value;
    });

    return {
        state,
        visible,
        attention: computed(() => {
            const current = state.value;
            if (!visible.value || current.kind !== "on") return null;
            if (current.step === "send") return "send";
            return current.step === "approve" && ownApproval.value ? "approve" : null;
        }),
        start({sentence, chapter}) {
            end();
            round += 1;
            steps = chapter ? ["send", "approve", ...(undo === null ? [] : ["undo" as const]), "next"] : ["send", "next"];
            const id = host.sessionId.value;
            if (id === null) waiting = {sentence};
            else begin(sentence, id);
        },
        skip() {
            const current = state.value;
            if (current.kind !== "on") return;
            if (!sent) restoreDraft(true);
            end({kind: "skipped"});
        },
        close() {
            end();
        },
        starter(text) {
            if (state.value.kind !== "on") return;
            end();
            host.act({type: "composer.submit", text, delivery: "prompt"});
        },
        dispose() {
            for (const stop of stops) stop();
            end();
        },
    };
}
