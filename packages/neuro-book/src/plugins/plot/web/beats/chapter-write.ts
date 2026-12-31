/**
 * 细纲页底栏的“写正文”（docs/specs/plot/author-ui.md 输出 34）：此刻该不该有这个按钮、叫什么，与正在写、写好了时左边那句话。写、停、收下都在
 * 稿纸底部的框里，这里只从它开始。
 */

import {computed, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {ChapterDraft} from "nbook/plugins/inline-ai/shared/contracts";

import type {usePlotText} from "../text";
import {parseBinderChapterId} from "./chapter-address";

/** 从宿主拿“这一章的稿”；作者选了纯手搓时 `enabled` 为假，没有任何入口。 */
export interface ChapterWriting {
    readonly enabled: Readonly<Ref<boolean>>;
    /** 在组件的 `setup` 里调用；没装写作插件时一直为 null。 */
    open(address: Readonly<Ref<string | null>>): Readonly<Ref<ChapterDraft | null>>;
    /** 在稿纸上打开这一章；这一章还没有正文文件时交回 false。 */
    show(chapterId: string): Promise<boolean>;
}

export interface ChapterWriteInput {
    readonly text: ReturnType<typeof usePlotText>;
    readonly writing: ChapterWriting | null;
    readonly chapterId: Readonly<Ref<string | null>>;
    /** `draft` 说的是哪个文件：它不是这一章时先打开这一章。 */
    readonly address: Readonly<Ref<string | null>>;
    /** 细纲里算数的节拍，`written` 是正文里已经找得到它。还没读到为 null。 */
    readonly beats: Readonly<Ref<readonly {readonly id: string; readonly written: boolean}[] | null>>;
    /** 作者定过的本章字数。 */
    readonly target: Readonly<Ref<number | null>>;
}

export function useChapterWrite({text, writing, chapterId, address, beats, target}: ChapterWriteInput) {
    const opened = writing?.open(computed(() => (writing.enabled.value ? address.value : null)));
    const draft = computed(() => (writing?.enabled.value === true ? opened?.value ?? null : null));
    /** 稿纸上开着的就是这一章。 */
    const here = computed(() => (address.value !== null && parseBinderChapterId(address.value) === chapterId.value ? draft.value : null));
    /** 还没写到的几条；收下过、还在正文里的，与正文里认得出的，都算写到了。 */
    const left = computed(() => {
        const covered = here.value?.prose.value?.beats;
        return (beats.value ?? []).filter((beat) => !beat.written && covered?.has(beat.id) !== true).length;
    });
    /** 点了、正文还没打开：打开以后接着写。换看别的章就不写了。 */
    const waiting = shallowRef<{readonly chapter: string; readonly review: boolean} | null>(null);
    /** 打不开正文的那一章：说一句，换章就不说了。 */
    const unopened = shallowRef<string | null>(null);
    watch([here, () => here.value?.prose.value, chapterId], () => {
        const wanted = waiting.value;
        if (wanted === null) return;
        if (wanted.chapter !== chapterId.value) waiting.value = null;
        else if (here.value !== null && here.value.prose.value !== null) {
            waiting.value = null;
            void here.value.start({targetWords: target.value, review: wanted.review});
        }
    });

    function write(review = false): void {
        const chapter = chapterId.value;
        if (chapter === null) return;
        const wanted = {chapter, review};
        waiting.value = wanted;
        unopened.value = null;
        if (here.value === null) void writing?.show(chapter).then((shown) => {
            if (shown || waiting.value !== wanted) return;
            waiting.value = null;
            unopened.value = chapter;
        });
        else if (here.value.prose.value !== null) {
            waiting.value = null;
            void here.value.start({targetWords: target.value, review});
        }
    }

    return {
        write,
        /** 按钮上的字；没有要写的、已经在写、等着作者定时为 null。 */
        label: computed(() => {
            if (draft.value === null || (beats.value ?? []).length === 0 || left.value === 0 || here.value?.state.value != null) return null;
            const started = here.value?.prose.value?.empty === false || beats.value!.some((beat) => beat.written);
            return text(started ? "cheat.write.more" : "cheat.write.start");
        }),
        /** 左边那句话；没有可说的为 null，照旧写条数。 */
        status: computed((): {readonly id: string; readonly text: string; readonly tone: "busy" | "ok" | "warn"} | null => {
            const state = here.value?.state.value ?? null;
            if (state === null && unopened.value !== null && unopened.value === chapterId.value) return {id: "no-file", text: text("cheat.write.noFile"), tone: "warn"};
            if (state === null) return draft.value !== null && (beats.value ?? []).length > 0 && left.value === 0 ? {id: "done", text: text("cheat.write.done"), tone: "ok"} : null;
            if (state.phase === "writing") return {id: "writing", text: text("cheat.write.writing"), tone: "busy"};
            if (state.phase === "reviewing") return {id: "reviewing", text: text("cheat.write.reviewing"), tone: "busy"};
            return state.text === "" ? {id: "failed", text: text("cheat.write.failed"), tone: "warn"} : {id: "ready", text: text("cheat.write.ready"), tone: "ok"};
        }),
    };
}
