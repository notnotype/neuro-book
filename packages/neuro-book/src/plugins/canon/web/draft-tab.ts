/**
 * 条目页里一种稿的宿主逻辑（docs/specs/canon/author-ui.md 输出 39、44 到 46）：把一份稿会话（`draft-sessions.ts`）接到编辑视图
 * `EntryTextEditor` 与冲突对话框 `TextConflictDialog` 上。文字分页的主文字（`text-tab.ts`）与模块分页的版式（`layout-tab.ts`）各接一份，
 * 这里是两者相同的部分：提交的结局换成那一行的说明、冲突对话框或保存后的提示；冲突的选择怎么记；连上以后补存与再确认；放弃、
 * 别的窗口也在改时的两个选择。两种稿都按整篇改，至多一条整篇冲突（`WholeConflict`）。
 *
 * 会话不随页面卸载（标签不在前台时圆点还要问它），所以这里不持有稿，只持有这一页的界面状态：整批的说明、冲突对话框开没开、
 * 作者在对话框里选到一半的选择。
 */

import {computed, reactive, shallowRef, watch} from "vue";
import type {ComputedRef, ShallowRef} from "vue";

import type {ConflictChoice, ConflictItem} from "./components/text/text-conflict-dialog";
import type {DraftSession, DraftShape, DraftSubmitResult} from "./draft-sessions";
import {failureText} from "./failures";
import type {CanonNotices} from "./notices";
import type {WholeConflict} from "./text-whole";
import type {useCanonText} from "./text";
import type {CanonWorld} from "./world";

export interface DraftTabOptions<D extends DraftShape, R, Start, B extends string, C, Ch, P> {
    readonly session: DraftSession<D, R, Start, B, C, Ch, P>;
    readonly world: CanonWorld;
    /** 现在写不了的原因（按计划开着、只读、别人独占、断开），已经是界面文字；空串是能写。 */
    readonly blocked: () => string;
    readonly notices: Pick<CanonNotices, "show">;
    readonly text: ReturnType<typeof useCanonText>;
    /** 把窗口的翻译端口交来：失败原因是文字引用，要它译成界面文字。 */
    readonly translate: (value: ReturnType<typeof failureText>["text"]) => string;
    readonly hasChanges: (draft: D) => boolean;
    /** 这次修订的标题。 */
    readonly title: () => string;
    /** 读不出来的原因写成界面文字。 */
    readonly blockerText: (blocker: NoInfer<B> | "unavailable") => string;
    /** 一次写入装不下（主文字是块太多）。 */
    readonly tooMany: (count: number) => string;
    /** 会话里的冲突里那一条整篇冲突。 */
    readonly whole: (conflict: C) => WholeConflict | null;
    /** 现在只能照现在的来的冲突的原因（主文字：这些块不能整篇改了）；没有时为 null。 */
    readonly lockedReason: (conflict: WholeConflict) => string | null;
    /** 冲突里“我的”“现在的”两个选择在会话里的写法。 */
    readonly choices: {readonly mine: Ch; readonly theirs: Ch};
}

export interface DraftTab {
    /** 在编辑（有稿，可以没有改动）。 */
    readonly editing: ComputedRef<boolean>;
    /** 有没提交的内容。 */
    readonly dirty: ComputedRef<boolean>;
    /** 编辑视图里两种稿相同的几项。 */
    readonly status: ComputedRef<{
        readonly dirty: boolean;
        readonly saved: "none" | "saved" | "unsaved" | "failed" | "too-large" | "diverged";
        readonly phase: "idle" | "submitting" | "confirming";
        readonly submitBlocked: string;
        readonly message: string;
        readonly frozen: boolean;
    }>;
    readonly conflicts: ComputedRef<readonly ConflictItem[]>;
    /** 冲突对话框开着。 */
    readonly asking: ShallowRef<boolean>;
    /** 整批的说明；开始编辑读不出来时由接它的一层写。 */
    readonly message: ShallowRef<string>;
    /** 开始编辑前：清掉上一份稿留下的说明与选择。 */
    reset(): void;
    /** 一次编辑（收起整批的说明）。 */
    edit(change: () => void): void;
    flush(): void;
    leave(): Promise<void>;
    submit(): Promise<void>;
    retry(): Promise<void>;
    takeOver(): Promise<void>;
    adopt(): Promise<void>;
    choose(id: string, choice: ConflictChoice): void;
    confirmConflicts(): Promise<void>;
}

/** 对话框里那一条冲突的 id：整篇只有一条。 */
const WHOLE = "whole";

export function useDraftTab<D extends DraftShape, R, Start, B extends string, C, Ch, P>(options: DraftTabOptions<D, R, Start, B, C, Ch, P>): DraftTab {
    const {session, text} = options;
    const state = session.state;
    /** 整批的说明：最近一次提交没发出去的原因、开始编辑时读不出来的原因。作者再动一下就收起。 */
    const message = shallowRef("");
    const asking = shallowRef(false);
    /**
     * 作者在现在写不了的时候按了提交（多半是用键盘）：把原因照整批的说明显示。不存成 `message`：原因是随世界变的（独占放开、
     * 重新连上），它没了这句也跟着收起。
     */
    const blockedAsked = shallowRef(false);
    watch(() => options.blocked(), (now) => {
        if (now === "") blockedAsked.value = false;
    });
    /**
     * 作者在对话框里选到一半的选择，按“这一条冲突是什么”记（两边各是什么）：回去再改、再提交时同一条冲突还选着；两边的文字
     * 变了、换了一份稿（放弃再开始、换成那边的）就是另一条冲突，不带着上一次的选择。
     */
    const choices = reactive(new Map<string, ConflictChoice>());
    const signature = (conflict: WholeConflict): string => JSON.stringify([conflict.mine, conflict.theirs]);
    const conflict = computed((): {readonly item: C; readonly whole: WholeConflict} | null => {
        for (const item of state.conflicts) {
            const whole = options.whole(item as C);
            if (whole !== null) return {item: item as C, whole};
        }
        return null;
    });

    const dirty = computed(() => state.draft !== null && (options.hasChanges(state.draft as D) || state.draft.pending !== undefined));

    const conflictItem = (item: WholeConflict): ConflictItem => {
        // 现在只能照现在的来的只有一个选择，不用作者再点一次。
        const locked = options.lockedReason(item);
        if (locked !== null) return {id: WHOLE, kind: "locked", mine: item.mine, theirs: item.theirs, reason: locked, choice: "theirs"};
        return {id: WHOLE, kind: "changed", mine: item.mine, theirs: item.theirs, choice: choices.get(signature(item)) ?? null};
    };

    /** 一次提交没发出去、要整批写明的原因；别的结局是空串。 */
    const resultMessage = (result: DraftSubmitResult<B>): string => {
        switch (result.status) {
            case "too-many": return options.tooMany(result.count);
            case "too-large": return text("textEdit.resultTooLarge");
            case "not-saved": return text("textEdit.resultNotSaved");
            case "contended": return text("textEdit.resultContended");
            case "not-published": return text("textEdit.resultNotPublished");
            case "blocked": return options.blockerText(result.reason);
            case "failed": return options.translate(failureText(result.failure).text);
            // 发布了、要作者选、没有净变化、原因落在稿里某处、结局不明（那一行另有“正在确认”）、重复点击：没有整批的说明。
            default: return "";
        }
    };
    /** 提交（或再确认）的结局换成界面上的东西。 */
    const report = (result: DraftSubmitResult<B>, title: string): void => {
        message.value = resultMessage(result);
        if (result.status === "published" && result.revision !== undefined) options.notices.show({revision: result.revision, title});
        if (result.status === "conflicts") {
            // 上一轮选过、这一轮还是那一条冲突的留着选择；两边的文字变了就丢掉。
            const still = conflict.value === null ? null : signature(conflict.value.whole);
            for (const key of [...choices.keys()]) if (key !== still) choices.delete(key);
            asking.value = true;
        }
    };

    /** 发一次提交。`settled` 是作者刚在冲突里选完：这时即使已经没有改动也要走一遍，让会话收场、回到阅读视图。 */
    const submit = async (settled = false): Promise<void> => {
        if (state.draft === null || state.phase === "submitting") return;
        // 现在写不了（只读、别人独占、断开、条目已删除）：不发，原因照整批的说明显示。
        if (options.blocked() !== "") {
            message.value = "";
            blockedAsked.value = true;
            return;
        }
        if (!settled && !dirty.value) return;
        message.value = "";
        const sent = options.title();
        report(await session.submit(sent), sent);
    };
    const retry = async (): Promise<void> => {
        message.value = "";
        const sent = state.draft?.pending?.title ?? options.title();
        report(await session.confirm(), sent);
    };

    // 连上以后：断着的时候没读到暂存的现在读，没存上的稿补存，等着结局的再确认一次，读不出来的再读一次。
    watch(() => options.world.connection.value, (now) => {
        if (now !== "online") return;
        if (!state.loaded) {
            void session.reload();
            return;
        }
        if (state.draft === null) return;
        if (state.saved === "failed") void session.flush();
        if (state.phase === "confirming") void retry();
        else if (state.blocker === "unavailable") void session.reload();
    });

    return {
        editing: computed(() => state.draft !== null),
        dirty,
        status: computed(() => ({
            dirty: dirty.value,
            saved: state.saved,
            phase: state.phase,
            submitBlocked: options.blocked(),
            // 这一页自己发的提交的原因在先；其次是按了提交而现在写不了的原因；再是会话在没有页面时确认出来的结局（读进来就在等
            // 结局的稿）；最后是读不出来的原因。
            message: message.value !== "" ? message.value : blockedAsked.value && options.blocked() !== "" ? options.blocked() : state.resumed !== null && resultMessage(state.resumed) !== "" ? resultMessage(state.resumed) : state.blocker === null ? "" : options.blockerText(state.blocker),
            frozen: state.draft !== null && state.read === null,
        })),
        conflicts: computed(() => (conflict.value === null ? [] : [conflictItem(conflict.value.whole)])),
        asking,
        message,
        reset: () => {
            message.value = "";
            choices.clear();
        },
        edit: (change) => {
            message.value = "";
            change();
        },
        flush: () => void session.flush(),
        leave: async () => {
            message.value = "";
            blockedAsked.value = false;
            asking.value = false;
            // 存下来的稿删不掉时不离开（否则重开以后它又回来了）：留在编辑并写明。
            if (await session.discard()) choices.clear();
            else message.value = text("textEdit.resultDiscardFailed");
        },
        submit: () => submit(),
        retry,
        takeOver: async () => {
            message.value = "";
            if ((await session.takeOver()) === "pending") message.value = text("textEdit.takeOverPending");
        },
        adopt: () => {
            choices.clear();
            return session.adopt();
        },
        choose: (_id, choice) => {
            if (conflict.value !== null) choices.set(signature(conflict.value.whole), choice);
        },
        confirmConflicts: async () => {
            const picked = conflict.value;
            if (picked !== null) {
                const choice = options.lockedReason(picked.whole) !== null ? "theirs" : choices.get(signature(picked.whole)) ?? "theirs";
                session.choose(picked.item, choice === "mine" ? options.choices.mine : options.choices.theirs);
            }
            choices.clear();
            asking.value = false;
            // 选了“现在的”以后没有要发的：照样走一遍，让会话收场、回到阅读视图。
            await submit(true);
        },
    };
}
