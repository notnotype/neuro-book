/**
 * 模块分页“编辑版式”的宿主逻辑（w00055 t08；author-ui.md 的编辑版式）：把这个条目的版式稿会话（`layout-drafts.ts`）接到编辑视图上。
 * 提交的结局、冲突的选择、连上以后的再确认与放弃同主文字，在 `draft-tab.ts`；这里只有版式自己的：开始编辑时按模块挑稿（同一条目
 * 另一个模块有改动的稿时不开）、被拒的几条问题怎么写、读不出来的原因。
 */

import {computed} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {ConflictChoice, ConflictItem} from "./components/text/text-conflict-dialog";
import {useDraftTab} from "./draft-tab";
import type {DraftTabOptions} from "./draft-tab";
import {beginLayout} from "./layout-drafts";
import type {LayoutBlocker, LayoutDraft, LayoutDraftSession, LayoutProblem, LayoutRead, LayoutStart} from "./layout-drafts";
import type {WholeConflict} from "./text-whole";

type Shared = Pick<DraftTabOptions<LayoutDraft, LayoutRead, LayoutStart, LayoutBlocker, WholeConflict, "mine" | "theirs", readonly LayoutProblem[]>, "world" | "blocked" | "notices" | "text" | "translate">;

export interface LayoutTabOptions extends Shared {
    readonly session: LayoutDraftSession;
    /** 条目的名字（修订的标题里用）。 */
    readonly name: () => string;
    /** 一个命名空间的模块显示名（“人物”）。 */
    readonly label: (namespace: string) => string;
}

export interface LayoutTab {
    /** 这个条目的版式稿是哪个模块的；没有稿时为 null。 */
    readonly namespace: ComputedRef<string | null>;
    readonly dirty: ComputedRef<boolean>;
    readonly editor: ComputedRef<{
        readonly text: string;
        readonly problem: string;
        readonly dirty: boolean;
        readonly saved: LayoutDraftSession["state"]["saved"];
        readonly phase: LayoutDraftSession["state"]["phase"];
        readonly submitBlocked: string;
        readonly message: string;
        readonly frozen: boolean;
    }>;
    /** 编辑器的本地检查放行的没登记标签（内核写入检查的基线）。 */
    readonly allowed: ComputedRef<ReadonlySet<string>>;
    readonly conflicts: ComputedRef<readonly ConflictItem[]>;
    readonly asking: ShallowRef<boolean>;
    /** 进这个模块的编辑；返回没进去的原因（读不出来、另一个模块的版式稿有改动），空串是进去了。 */
    start(namespace: string): Promise<string>;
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

const hasChanges = (draft: LayoutDraft): boolean => draft.text !== draft.base;

export function useLayoutTab(options: LayoutTabOptions): LayoutTab {
    const {session, text} = options;
    const state = session.state;
    const blockerText = (blocker: LayoutBlocker): string => text(blocker === "deleted" ? "textEdit.blockedDeleted" : blocker === "component-missing" ? "layoutEdit.blockerModule" : blocker === "entry-missing" ? "textEdit.blockerEntry" : "textEdit.blockerUnavailable");
    const tab = useDraftTab({
        session,
        world: options.world,
        blocked: options.blocked,
        notices: options.notices,
        text,
        translate: options.translate,
        hasChanges,
        title: () => text("layoutEdit.title", {name: options.name(), module: state.draft === null ? "" : options.label(state.draft.namespace)}),
        blockerText,
        // 一次只发一项版式操作，装得下。
        tooMany: () => "",
        whole: (conflict) => conflict,
        lockedReason: () => null,
        choices: {mine: "mine", theirs: "theirs"} as const,
    });
    return {
        namespace: computed(() => state.draft?.namespace ?? null),
        dirty: tab.dirty,
        editor: computed(() => ({
            text: state.draft?.text ?? "",
            // 内核拒收时一项版式操作可以有几条问题（每条带行号），都写出来。
            problem: (state.problems.layout ?? []).map((problem) => text("textEdit.problemRejected", {message: problem.message})).join("\n"),
            ...tab.status.value,
        })),
        allowed: computed(() => new Set(state.read?.allowed ?? [])),
        conflicts: tab.conflicts,
        asking: tab.asking,
        start: async (namespace) => {
            tab.reset();
            const result = await beginLayout(session, {namespace});
            if (result === "other-module") return text("layoutEdit.otherModule", {module: options.label(state.draft?.namespace ?? "")});
            // 没进去就写原因：读不出来，或另一个模块没改动的稿丢不掉（存储删不掉）、正在提交，这时会话里还是那份稿。
            if (state.draft?.namespace !== namespace) return blockerText(result ?? "unavailable");
            return "";
        },
        update: (value) => tab.edit(() => session.edit((draft) => ({...draft, text: value}))),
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
