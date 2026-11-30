/**
 * 条目页文字分页的宿主逻辑（docs/specs/canon/author-ui.md 输出 39、44 到 46）：把这个条目的主文字稿会话（`text-drafts.ts`）接到编辑
 * 视图上。作者改的是整篇（`text-whole.ts`），每次输入换成整篇的一次改写。提交的结局、冲突的选择、连上以后的再确认与放弃同模块的
 * 版式，在 `draft-tab.ts`；这里只有主文字自己的：整篇怎么取、按块改的旧稿换算成整篇、哪些块不能整篇改。
 */

import {computed, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {ReadPosition} from "@notnotype/nb-canon/schema";

import type {CanonClient} from "../shared/contracts";
import type {ConflictChoice, ConflictItem} from "./components/text/text-conflict-dialog";
import {useDraftTab} from "./draft-tab";
import type {failureText} from "./failures";
import type {CanonNotices} from "./notices";
import {hasChanges, SUBMIT_OPS_MAX} from "./text-draft";
import type {BlockProblem, Blocker, TextDraftSession} from "./text-drafts";
import {setWhole, toWhole, wholeProblem} from "./text-whole";
import type {WholeConflict, WholeProblem} from "./text-whole";
import type {useCanonText} from "./text";
import type {CanonWorld} from "./world";

export interface TextTabOptions {
    readonly entry: string;
    readonly session: TextDraftSession;
    readonly world: CanonWorld;
    readonly call: CanonClient["call"];
    /** 条目的名字（修订的标题里用）。 */
    readonly name: () => string;
    /** 没有稿时这一页的读取位置：开始编辑用它。 */
    readonly position: () => ReadPosition;
    /** 现在写不了的原因（按计划开着、只读、别人独占、断开），已经是界面文字；空串是能写。 */
    readonly blocked: () => string;
    readonly notices: Pick<CanonNotices, "show">;
    readonly text: ReturnType<typeof useCanonText>;
    /** 把窗口的翻译端口交来：失败原因是文字引用，要它译成界面文字。 */
    readonly translate: (value: ReturnType<typeof failureText>["text"]) => string;
}

export interface TextTab {
    /** 在编辑（有稿，可以没有改动）。 */
    readonly editing: ComputedRef<boolean>;
    /** 有没提交的内容。 */
    readonly dirty: ComputedRef<boolean>;
    /** 编辑视图的属性。 */
    readonly editor: ComputedRef<{
        /** 作者的整篇；读不出块时是稿里存着的那一份。 */
        readonly text: string;
        /** 输入框下面要写的原因（内核说写得不对）；空串没有。 */
        readonly problem: string;
        readonly dirty: boolean;
        readonly saved: TextDraftSession["state"]["saved"];
        readonly phase: TextDraftSession["state"]["phase"];
        readonly submitBlocked: string;
        readonly message: string;
        readonly frozen: boolean;
    }>;
    readonly conflicts: ComputedRef<readonly ConflictItem[]>;
    /** 冲突对话框开着。 */
    readonly asking: ShallowRef<boolean>;
    /** 进编辑；返回没进去的原因（读不出块、这个条目不能整篇改），空串是进去了。没进去时人还在阅读视图，由宿主写在那里。 */
    start(): Promise<string>;
    update(text: string): void;
    flush(): void;
    leave(): Promise<void>;
    submit(): Promise<void>;
    retry(): Promise<void>;
    takeOver(): Promise<void>;
    adopt(): Promise<void>;
    choose(id: string, choice: ConflictChoice): void;
    confirmConflicts(): Promise<void>;
}

export function useTextTab(options: TextTabOptions): TextTab {
    const {session, text} = options;
    const state = session.state;
    const blockerText = (blocker: Blocker): string => text(blocker === "chapter-not-found" ? "textEdit.blockerChapter" : blocker === "line-not-found" ? "textEdit.blockerLine" : blocker === "entry-missing" ? "textEdit.blockerEntry" : blocker === "too-large" ? "textEdit.blockerTooLarge" : "textEdit.blockerUnavailable");
    const wholeReason = (problem: WholeProblem): string => (problem.kind === "too-many" ? text("textEdit.wholeTooMany", {count: problem.count, max: SUBMIT_OPS_MAX}) : text("textEdit.wholeStory"));
    const problemText = (problem: BlockProblem | undefined): string => {
        if (problem === undefined) return "";
        return problem.kind === "rejected" ? text("textEdit.problemRejected", {message: problem.message}) : text("textEdit.wholeStory");
    };
    const tab = useDraftTab({
        session,
        world: options.world,
        blocked: options.blocked,
        notices: options.notices,
        text,
        translate: options.translate,
        hasChanges,
        title: () => text("textEdit.title", {name: options.name()}),
        blockerText,
        tooMany: (count) => text("textEdit.resultTooMany", {count, max: SUBMIT_OPS_MAX}),
        // 整篇的稿至多一条冲突。按块的冲突只会出自还没换算的旧稿，这一页不提交那样的稿（见下面的 `watch`）。
        whole: (conflict) => (conflict.kind === "whole" ? conflict : null),
        // 现在不能整篇改了的只有一个选择。
        lockedReason: (conflict) => (conflict.locked === undefined ? null : wholeReason(conflict.locked)),
        choices: {mine: "mine", theirs: "theirs"} as const,
    });

    /**
     * 按块改出来的旧稿（没有 `whole`）一见到就换算成整篇：这一页只会改、只会提交整篇的稿。等着上一次提交结局的不动（冻结着
     * 的请求要原样重发），它确认完以后稿要么收掉、要么解冻再走到这里。
     */
    watch(() => [state.draft, state.read, state.phase] as const, ([draft, read, phase]) => {
        if (draft === null || read === null || phase !== "idle" || draft.whole !== undefined || draft.pending !== undefined) return;
        session.edit((old, from) => (old.whole === undefined ? toWhole(old, from) : old));
    }, {immediate: true});

    const whole = computed((): string => {
        const [draft, read] = [state.draft, state.read];
        if (draft === null) return "";
        if (draft.whole !== undefined) return draft.whole.text;
        // 还没换算的旧稿：读得出块时照换算的结果显示，读不出时只有稿里动过的文字。
        return read !== null ? toWhole(draft, read).whole?.text ?? "" : Object.values(draft.texts).join("\n\n");
    });

    return {
        editing: tab.editing,
        dirty: tab.dirty,
        editor: computed(() => ({text: whole.value, problem: problemText(Object.values(state.problems)[0]), ...tab.status.value})),
        conflicts: tab.conflicts,
        asking: tab.asking,
        start: async () => {
            tab.reset();
            const failed = await session.begin(options.position());
            if (state.draft === null) return blockerText(failed ?? "unavailable");
            // 这些块不能整篇改（有随剧情变的段落、块太多）：没有要保住的改动时不进编辑。带着改动的稿照常进，提交时再问。
            const problem = state.read === null || hasChanges(state.draft) || state.draft.pending !== undefined ? null : wholeProblem(state.read);
            if (problem === null) return "";
            await session.discard();
            return wholeReason(problem);
        },
        update: (value) => tab.edit(() => session.edit((draft, read) => setWhole(draft, read, value))),
        flush: tab.flush,
        leave: tab.leave,
        submit: tab.submit,
        retry: tab.retry,
        takeOver: tab.takeOver,
        adopt: tab.adopt,
        choose: tab.choose,
        confirmConflicts: tab.confirmConflicts,
    };
}
