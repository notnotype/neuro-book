/**
 * 节拍、细纲两页底栏的“写正文”（docs/specs/plot/author-ui.md 输出 40）：此刻该不该有这个按钮、叫什么，与正在写、写好了、用了一版时左边那句话。
 * 这里只管开始写；翻几版、再改、用哪一版都在“稿子”页（`use-chapter-prose.ts`）。
 */

import {computed, onScopeDispose, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import type {BeatInProse, ChapterDraft} from "nbook/plugins/inline-ai/shared/contracts";

import type {usePlotText} from "../text";
import {parseBinderChapterId} from "./chapter-address";

/** 从宿主拿“这一章的稿”；作者选了纯手搓时 `enabled` 为假，没有任何入口。 */
export interface ChapterWriting {
    readonly enabled: Readonly<Ref<boolean>>;
    /** 在组件的 `setup` 里调用；没装写作插件时一直为 null。`dock` 答此刻底栏说不说得出这一章对上了几条。 */
    open(address: Readonly<Ref<string | null>>, dock: () => boolean): Readonly<Ref<ChapterDraft | null>>;
    /** 这一章的正文文件在哪；没有时为 null。 */
    addressOf(chapterId: string): Promise<string | null>;
    /** 在稿纸上打开这一章；这一章还没有正文文件时交回 false。 */
    show(chapterId: string): Promise<boolean>;
    /** 去设置里选写作用的模型，或看模型服务。 */
    openSettings(which: "roles" | "providers", focus?: string | null): void;
}

export interface ChapterWriteInput {
    readonly text: ReturnType<typeof usePlotText>;
    readonly writing: ChapterWriting | null;
    readonly chapterId: Readonly<Ref<string | null>>;
    /** 编辑器里此刻开着的文件：不是这一章时，写之前先打开它。 */
    readonly activeDocument: Readonly<Ref<string>>;
    /** 细纲里算数的节拍；写没写到只看节拍自己。还没读到为 null。 */
    readonly beats: Readonly<Ref<readonly BeatInProse[] | null>>;
    /** 底栏此刻露着、没被别的话占着。 */
    readonly dock: () => boolean;
    /** 作者定过的本章字数。 */
    readonly target: Readonly<Ref<number | null>>;
    /** 真的开始写了：翻到“稿子”页看着它写。 */
    readonly onStart: () => void;
}

/** 开写之前交代的：一句话，写完要不要再润一遍。 */
export interface WriteAsk {
    readonly instruction: string;
    readonly review: boolean;
}

export type WriteAction = "write" | "match" | "retry";

export interface WriteStatus {
    readonly id: string;
    readonly text: string;
    readonly tone: "busy" | "ok" | "warn";
    readonly undo?: (() => Promise<void>) | null;
    readonly undoing?: boolean;
    /** 刚用了一版：旁边给一条去换别的版的路。 */
    readonly swap?: boolean;
}
/** 对上正文的几句，粗纲页也要说：作者停在哪一页都不另弹通知。 */
export const MATCH_STATUS: ReadonlySet<string> = new Set(["matching", "matched", "match-failed", "stuck"]);

export function useChapterWrite({text, writing, chapterId, activeDocument, beats, dock, target, onStart}: ChapterWriteInput) {
    const port = useText();
    const open = computed(() => parseBinderChapterId(activeDocument.value) === chapterId.value);
    /** 看着的这一章的文件：稿的状态跟着章，不跟着编辑器停在哪（停在运行图、别的章时照样认得出有稿在等）。 */
    const address = shallowRef<string | null>(null);
    /** 正在找这一章的文件：找到以前不知道它有没有稿。 */
    const searching = shallowRef(false);
    let asked = 0;
    onScopeDispose(() => void (asked += 1));
    watch([chapterId, activeDocument], async ([chapter, document]) => {
        const mine = ++asked;
        searching.value = false;
        if (chapter === null || writing === null) address.value = null;
        else if (open.value) address.value = document;
        else if (parseBinderChapterId(address.value) !== chapter) {
            address.value = null;
            searching.value = true;
            const found = await writing.addressOf(chapter);
            if (mine !== asked) return;
            address.value = found;
            searching.value = false;
        }
    }, {immediate: true});
    const opened = writing?.open(computed(() => (writing.enabled.value ? address.value : null)), dock);
    const draft = computed(() => (writing?.enabled.value === true ? opened?.value ?? null : null));
    /** 说的是看着的这一章：换章以后、找到它的文件以前为 null。 */
    const here = computed(() => (address.value !== null && parseBinderChapterId(address.value) === chapterId.value ? draft.value : null));
    /** 写到了、设定变化还没生效的有几条：再对一次就再试。 */
    const stuck = computed(() => (beats.value ?? []).filter((beat) => beat.stuck).length);
    const left = computed(() => (beats.value ?? []).filter((beat) => !beat.written).length);
    /** 正文里有没对过的字：先对上再接着写，不然写过的会再写一遍（docs/specs/writing/record.md 输出 7）。 */
    const matching = computed(() => (beats.value === null ? null : here.value?.matching(beats.value) ?? null));
    /** 点了、正文还没打开：打开以后接着写。换看别的章就不写了。 */
    const waiting = shallowRef<(WriteAsk & {readonly chapter: string}) | null>(null);
    /** 打不开正文的那一章：说一句，换章就不说了。 */
    const unopened = shallowRef<string | null>(null);
    watch([open, here, () => here.value?.prose.value, chapterId], () => {
        const wanted = waiting.value;
        if (wanted === null) return;
        if (wanted.chapter !== chapterId.value) waiting.value = null;
        else begin();
    });
    /** 稿纸上开着这一章、它的正文也读到了，就开始。 */
    function begin(): void {
        const wanted = waiting.value;
        if (wanted === null || !open.value || here.value === null || here.value.prose.value === null) return;
        waiting.value = null;
        void here.value.start({targetWords: target.value, review: wanted.review, instruction: wanted.instruction});
        onStart();
    }

    function write(ask: WriteAsk): void {
        const chapter = chapterId.value;
        if (chapter === null) return;
        const wanted = {...ask, chapter};
        waiting.value = wanted;
        unopened.value = null;
        if (open.value) begin();
        else void writing?.show(chapter).then((shown) => {
            if (shown || waiting.value !== wanted) return;
            waiting.value = null;
            unopened.value = chapter;
        });
    }

    const started = computed(() => here.value?.prose.value?.empty === false || (beats.value ?? []).some((beat) => beat.written));
    /** 有稿子等作者去看：正在写、写好了还没定、这一次没写出来。 */
    const waitsInProse = computed(() => {
        const now = here.value;
        if (now === null) return false;
        const state = now.state.value;
        return now.undecided.value || (state !== null && (state.phase !== "ready" || state.failure !== null));
    });
    /** 此刻能做的，第一个是主按钮，其余在旁边的下拉里；没有要写的、正在对、有稿子等着看时一个都没有。 */
    const actions = computed((): readonly WriteAction[] => {
        if (draft.value === null || (beats.value ?? []).length === 0 || waitsInProse.value) return [];
        const phase = matching.value?.phase ?? null;
        if (phase === "reading" || phase === "running") return [];
        if (left.value === 0) return stuck.value > 0 ? ["retry"] : [];
        if (phase === "needed") return ["match", "write"];
        // 对过了、还有没认出来的：作者觉得写过，也能再对一次。
        return here.value?.prose.value?.empty === false ? ["write", "match"] : ["write"];
    });

    /** 刚用了一版：说用的是哪一版、对上了哪些节拍，能一起撤回。 */
    const used = computed((): WriteStatus | null => {
        const applied = here.value?.applied.value ?? null;
        if (applied === null) return null;
        if (applied.failure !== null) return {id: "undo-failed", text: text("cheat.prose.undoFailed", {reason: port.t(applied.failure)}), tone: "warn", undo: applied.undo, undoing: applied.undoing};
        const matched = here.value?.matched.value ?? null;
        const said = matched !== null ? port.t(matched.text) : matching.value?.phase === "running" ? text("cheat.write.matching") : matching.value?.failure != null ? text("cheat.write.matchFailed", {reason: port.t(matching.value.failure.text)}) : null;
        const name = text("cheat.prose.used", {no: applied.version});
        return {
            // 对完了就只说对上了哪些：那一句最要紧，底栏这一格放不下两件事。
            id: "used", text: matched !== null ? said! : said === null ? name : [name, said].join(text("fmt.dot")), tone: matched?.stuck === true ? "warn" : "ok", swap: true,
            undoing: applied.undoing || matched?.undoing === true,
            undo: applied.undo === null ? null : async () => {
                // 正文一退回，这一次对上的就不算数了，先记住怎么撤它；正文没退成时不动它。
                const unmatch = matched?.undo ?? null;
                await applied.undo?.();
                if (here.value?.applied.value == null) await unmatch?.();
            },
        };
    });

    return {
        actions,
        /** 看着的这一章的稿；“稿子”页从它画。 */
        draft: here,
        searching,
        waitsInProse,
        run: (action: WriteAction, ask: WriteAsk): void => {
            if (action === "match" || action === "retry") void here.value?.match();
            else write(ask);
        },
        labelOf: (action: WriteAction): string => text(action === "match" ? "cheat.write.match" : action === "retry" ? "cheat.write.retry" : started.value ? "cheat.write.more" : "cheat.write.start"),
        /** 左边那句话；没有可说的为 null，照旧写条数。`undo` 是把这一次对上的撤回。 */
        status: computed((): WriteStatus | null => {
            const state = here.value?.state.value ?? null;
            if (!waitsInProse.value && used.value === null && unopened.value !== null && unopened.value === chapterId.value) return {id: "no-file", text: text("cheat.write.noFile"), tone: "warn"};
            if (state?.phase === "writing") return {id: "writing", text: text("cheat.write.writing"), tone: "busy"};
            if (state?.phase === "reviewing") return {id: "reviewing", text: text("cheat.write.reviewing"), tone: "busy"};
            if (used.value !== null) return used.value;
            if (here.value?.undecided.value === true) {
                const no = here.value.versions.value?.at(-1)?.version ?? state?.version;
                return {id: "ready", text: no === undefined ? text("cheat.write.ready") : text("cheat.prose.waiting", {no}), tone: "ok"};
            }
            if (state !== null && state.failure !== null) return {id: "failed", text: text("cheat.prose.firstFailed"), tone: "warn"};
            if (matching.value?.phase === "running") return {id: "matching", text: text("cheat.write.matching"), tone: "busy"};
            if (matching.value?.phase === "needed") {
                const why = matching.value.failure;
                return why === null ? {id: "unmatched", text: text("cheat.write.unmatched"), tone: "warn"} : {id: "match-failed", text: text("cheat.write.matchFailed", {reason: port.t(why.text)}), tone: "warn"};
            }
            const matched = here.value?.matched.value ?? null;
            if (matched !== null) return {id: "matched", text: port.t(matched.text), tone: matched.stuck ? "warn" : "ok", undo: matched.undo, undoing: matched.undoing};
            if (stuck.value > 0) return {id: "stuck", text: text("cheat.write.stuck", {count: stuck.value}), tone: "warn"};
            return draft.value !== null && (beats.value ?? []).length > 0 && left.value === 0 ? {id: "done", text: text("cheat.write.done"), tone: "ok"} : null;
        }),
    };
}
