/**
 * 粗纲的底栏与它上面那一条要的拆分状态（docs/specs/plot/split.md 输出 8 到 12）：叠着的与单独摆着的粗纲同一套。在组件的 `setup` 里调用。
 */

import {computed, onScopeDispose, ref, shallowRef, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {ChapterPatch} from "../../core/author/chapter-changes";
import type {PlotAuthorClient} from "../author";
import {chapterDraftsOf} from "./chapter-draft-store";
import {chapterSplitsOf} from "./chapter-split";
import type {SplitDone, SplitPlan, SplitState} from "./chapter-split";

/** 拆完的那一句没人理就收起。 */
export const SPLIT_SAID_MS = 8_000;
const IDLE: SplitState = {kind: "idle"};
const NOTHING: SplitPlan = {pending: 0, passed: 0, gone: [], before: false, emptied: false};

export interface ChapterSplitUi {
    /** 这个窗口拆得了；拆不了时粗纲照旧只管写。 */
    readonly available: boolean;
    readonly state: ComputedRef<SplitState>;
    readonly plan: ComputedRef<SplitPlan>;
    /** 拆完的那一句；收起了为 null。 */
    readonly done: ComputedRef<SplitDone | null>;
    /** 清单展开着。 */
    readonly open: Ref<boolean>;
    readonly gone: ComputedRef<SplitPlan["gone"]>;
    /** 粗纲里有节拍还没跟上的：点“更新节拍”有用。正问着留不留的几条不算，那一问自己会答。 */
    readonly behind: ComputedRef<boolean>;
    /** 清单里、问留不留里没写成的原因。 */
    readonly failure: Readonly<Ref<string | null>>;
    readonly working: Readonly<Ref<boolean>>;
    start(again?: boolean): void;
    stop(): void;
    useHalf(): void;
    retryWrite(): void;
    /** 收起“还没接模型”那块说明。 */
    fold(): void;
    drop(beat: string, patch: ChapterPatch): Promise<void>;
    settle(choice: "keep" | "remove"): Promise<void>;
    /** 指着、聚焦着那一句时先不收。 */
    hold(on: boolean): void;
}

export function useChapterSplit(client: PlotAuthorClient, chapterId: Readonly<Ref<string | null>>, line: Readonly<Ref<string | null>>, clock: RuntimeClock = systemClock): ChapterSplitUi {
    const splits = chapterSplitsOf(client);
    const drafts = chapterDraftsOf(client);
    const at = <T>(run: (chapter: string, line: string) => T): T | null => (splits === null || chapterId.value === null || line.value === null ? null : run(chapterId.value, line.value));
    const state = computed(() => (chapterId.value === null ? IDLE : splits?.state(chapterId.value) ?? IDLE));
    const plan = computed(() => at((chapter, on) => splits!.plan(chapter, on)) ?? NOTHING);
    const gone = computed(() => at((chapter, on) => splits!.gone(chapter, on)) ?? []);
    const behind = computed(() => plan.value.pending > 0 || (plan.value.gone.length > 0 && gone.value.length === 0));
    const done = computed(() => (state.value.kind === "done" ? state.value.done : null));
    const open = ref(false);
    const held = ref(false);
    const failure = shallowRef<string | null>(null);
    const working = ref(false);
    if (splits !== null) onScopeDispose(splits.show(chapterId));

    watch(chapterId, () => {
        open.value = false;
        failure.value = null;
    });
    // 清单读回来、去掉一处会换一份 `done`，不是又拆完了一次：按修订号认。
    let cancel: (() => void) | null = null;
    watch([() => done.value?.revision, () => done.value !== null, chapterId, open, held], ([, shown, chapter, opened, holding]) => {
        cancel?.();
        cancel = null;
        if (!shown) open.value = false;
        else if (!opened && !holding && chapter !== null) cancel = clock.schedule(() => splits?.dismiss(chapter), SPLIT_SAID_MS);
    }, {immediate: true});
    onScopeDispose(() => cancel?.());
    // 拆完、没拆成、停下了的那句，作者接着写就不用再看：留着会挡住“更新节拍”。`dismiss` 不动正在拆的。
    watch(() => (chapterId.value === null ? null : [chapterId.value, drafts.slot(chapterId.value)?.draft.text] as const), (now, before) => {
        if (now !== null && before != null && now[0] === before[0] && now[1] !== before[1] && state.value.kind !== "idle") splits?.dismiss(now[0]);
    });

    const during = async (work: () => Promise<string | null> | null): Promise<void> => {
        if (working.value) return;
        working.value = true;
        try {
            failure.value = await work();
        } finally {
            working.value = false;
        }
    };
    return {
        available: splits !== null,
        state, plan, done, open, gone, behind, failure, working,
        start: (again = false) => void at((chapter, on) => splits!.start(chapter, on, again)),
        stop: () => void at((chapter) => splits!.stop(chapter)),
        useHalf: () => at((chapter) => splits!.useHalf(chapter)),
        retryWrite: () => at((chapter) => splits!.retryWrite(chapter)),
        fold: () => at((chapter) => splits!.dismiss(chapter)),
        drop: (beat, patch) => during(() => at((chapter) => splits!.drop(chapter, beat, patch))),
        settle: (choice) => during(() => at((chapter, on) => splits!.settle(chapter, on, choice))),
        hold: (on) => (held.value = on),
    };
}
