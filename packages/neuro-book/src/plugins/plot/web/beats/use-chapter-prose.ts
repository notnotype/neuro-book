/**
 * “稿子”页（docs/specs/plot/author-ui.md 输出 41）：把写作插件交来的 `ChapterDraft` 整理成一行一版、一条提示与底栏要的几样，几个动作也从这里发。
 * 稿的事实都在 `ChapterDraft` 里，这里只记这个窗口的两样：换章时先留着的上一章那份，与那句“要不要换”是不是从这里点出来的。
 */

import {computed, onScopeDispose, shallowRef, watch} from "vue";
import type {ComputedRef, Ref} from "vue";

import {useText} from "@notnotype/nb-ui/text-port";

import type {ChapterDraft, ChapterDraftAsking, ChapterDraftState, ChapterDraftVersion} from "nbook/plugins/inline-ai/shared/contracts";

import type {PlotText} from "../text";

/** 一章的清单还没读到时，上一章的页签先留这么久，免得收掉又马上冒出来。 */
const HOLD_MS = 400;
/** 停在“稿子”页时最多等这么久：再读不到就当这一章没有稿子。 */
const GIVE_UP_MS = 5000;
/** 正在写的那一行只露开头一行，不把整章塞进去。 */
const OPENING_CHARS = 80;

export interface ProseFlag {
    readonly id: "active" | "edited" | "cut" | "unchecked" | "polished";
    readonly text: string;
}

/** 一版一行，高矮都一样：正在写的那一版也是这三行，写完换字不换地方。 */
export interface ProseRow {
    /** 版号：正在写的那一版写完以后还是同一行。 */
    readonly version: number;
    readonly run: string;
    readonly phase: ChapterDraftState["phase"];
    readonly title: string;
    readonly words: number;
    readonly flags: readonly ProseFlag[];
    /** 开头一句；还没写出字时为空。 */
    readonly opening: string;
    readonly origin: string;
    /** 那句交代没有给写手看。 */
    readonly withheld: boolean;
    /** 写完的时刻；正在写的为空。 */
    readonly time: string;
    /** 稿纸上画着它。 */
    readonly viewing: boolean;
    readonly active: boolean;
    /** 正文里有别的版在用时，不先翻看就能换过来。 */
    readonly swap: string | null;
}

export interface ProseNotice {
    /** `first`：一版都没有，整张卡说这件事；`again`：新的一版没写出来；`plain`：别的动作没成。 */
    readonly kind: "first" | "again" | "plain";
    readonly title: string;
    readonly text: string;
    /** 刚才那句交代，还留着。 */
    readonly kept: string;
    /** 去设置里才解决得了。 */
    readonly settings: "roles" | "providers" | null;
    /** `settings === "roles"` 时要定位到的角色 id（例如 `prose`、`fast`、`main`）。 */
    readonly focus: string | null;
    /** 还没给角色选模型；其余需要去设置的失败（额度用完、模型不可用等）仍显示真实原因。 */
    readonly unbound: boolean;
    /** 稿子放不进正文了，能整份拿走。 */
    readonly copy: string | null;
}

interface ProseView {
    readonly chapter: string;
    readonly rows: readonly ProseRow[];
    readonly live: ProseRow | null;
    readonly notice: ProseNotice | null;
}

export interface ChapterProseInput {
    readonly text: PlotText;
    readonly chapterId: Readonly<Ref<string | null>>;
    /** 看着的这一章的稿；没有写作能力、还没找到它的文件时为 null。 */
    readonly draft: Readonly<Ref<ChapterDraft | null>>;
    /** 还在找这一章的文件。 */
    readonly searching: Readonly<Ref<boolean>>;
    /** 用了一版、决定接着用在用的那一版以后：回到节拍，底栏在那里说对上了哪些。 */
    readonly onUsed: () => void;
}

export interface ChapterProseUi {
    /** 有没有“稿子”这一页：写过一版、正在写、没写出来都算。 */
    readonly available: ComputedRef<boolean>;
    /** 知道这一章有没有稿子了。 */
    readonly known: ComputedRef<boolean>;
    /** 画着的就是这一章的；换章时先留着上一章的那一小会儿为假。 */
    readonly settled: ComputedRef<boolean>;
    /** 写成了几版。 */
    readonly count: ComputedRef<number>;
    readonly rows: ComputedRef<readonly ProseRow[]>;
    readonly live: ComputedRef<ProseRow | null>;
    readonly notice: ComputedRef<ProseNotice | null>;
    readonly viewed: ComputedRef<ProseRow | null>;
    /** 写好了还没定的。 */
    readonly undecided: ComputedRef<boolean>;
    /** 正在写进正文、退回或停下：几个按钮都先停用。 */
    readonly busy: ComputedRef<boolean>;
    /** 正在写进正文的那一版。 */
    readonly using: ComputedRef<boolean>;
    /** 这一页唯一的主按钮；一版都没看着、正在写时为 null。 */
    readonly primary: ComputedRef<{readonly label: string; readonly run: () => void} | null>;
    /** 换之前要作者拿主意的那件事，只有在这里点出来的才由这里问。 */
    readonly asking: ComputedRef<(ChapterDraftAsking & {readonly version: number}) | null>;
    readonly answer: (go: boolean) => Promise<void>;
    readonly view: (run: string) => void;
    readonly use: (run: string) => Promise<void>;
    readonly again: (instruction: string) => void;
    readonly stop: () => void;
    readonly reject: () => void;
    readonly dismiss: () => void;
    readonly details: () => void;
    /** 作者离开这一页：有一版在用时，稿纸回到正文，他能接着改字。 */
    readonly leave: () => void;
}

/** 稿里的字数按去掉空白的字算，同写作插件数版本字数时一样。 */
const countWords = (text: string): number => [...text.replace(/\s+/gu, "")].length;
const openingOf = (text: string): string => [...(text.split("\n").find((line) => line.trim() !== "") ?? "").trim()].slice(0, OPENING_CHARS).join("");

/** 露一句原文时加上引号；它自己就是一句对白、带着引号的不再套一层。 */
export const quoteWords = (words: string, text: PlotText): string => (/[“”「『]/u.test(words.slice(0, 1)) ? words : text("cheat.prose.opening", {text: words}));

/** 今天的只写几点几分，早先的带上日期。 */
function timeOf(at: number, locale: string, now: Date): string {
    const date = new Date(at);
    const clock = new Intl.DateTimeFormat(locale, {hour: "2-digit", minute: "2-digit", hourCycle: "h23"}).format(date);
    return date.toDateString() === now.toDateString() ? clock : `${new Intl.DateTimeFormat(locale, {month: "numeric", day: "numeric"}).format(date)} ${clock}`;
}

export function useChapterProse({text, chapterId, draft, searching, onUsed}: ChapterProseInput): ChapterProseUi {
    const port = useText();

    const originOf = (version: ChapterDraftVersion): string => {
        const {origin, request} = version;
        if (origin.kind === "refine") return origin.version === null ? text("cheat.prose.refineUnknown") : text("cheat.prose.refine", {no: origin.version});
        if (origin.kind === "beats") return request === "" ? text("cheat.prose.byBeats") : text("cheat.prose.byBeatsAsked", {text: request});
        if (request === "") return origin.version === null ? text("cheat.prose.reviseUnknownPlain") : text("cheat.prose.revisePlain", {no: origin.version});
        return origin.version === null ? text("cheat.prose.reviseUnknown", {text: request}) : text("cheat.prose.revise", {no: origin.version, text: request});
    };
    const flagsOf = (version: ChapterDraftVersion): readonly ProseFlag[] => [
        ...(version.active ? [{id: "active", text: text("cheat.prose.active")} as const] : []),
        ...(version.edited ? [{id: "edited", text: text("cheat.prose.edited")} as const] : []),
        ...(version.cut ? [{id: "cut", text: text("cheat.prose.cut")} as const] : []),
        ...(version.unchecked ? [{id: "unchecked", text: text("cheat.prose.unchecked")} as const] : []),
        ...(version.polished ? [{id: "polished", text: text("cheat.prose.polished")} as const] : []),
    ];
    const swapOf = (version: ChapterDraftVersion): string | null => (version.lands === null ? null : text(version.lands.kind === "swap" ? "cheat.prose.swap" : version.lands.kind === "whole" ? "cheat.prose.swapWhole" : "cheat.prose.swapAppend"));

    /** 正在写的，与刚写完、清单还没读回来的那一版：清单里还没有它，照稿子自己画。 */
    function pendingRow(state: ChapterDraftState | null, versions: readonly ChapterDraftVersion[]): ProseRow | null {
        if (state === null || (state.phase === "ready" && (state.text === "" || versions.some((version) => version.run === state.id)))) return null;
        return {
            version: state.version, run: state.id, phase: state.phase,
            title: text(state.phase === "writing" ? "cheat.prose.writingNo" : state.phase === "reviewing" ? "cheat.prose.reviewingNo" : "cheat.prose.version", {no: state.version}),
            words: countWords(state.text),
            flags: state.phase === "ready" && state.cut ? [{id: "cut", text: text("cheat.prose.cut")}] : [],
            opening: openingOf(state.text),
            origin: state.request === "" ? text("cheat.prose.byBeats") : text("cheat.prose.asked", {text: state.request}),
            withheld: state.requestWithheld, time: "", viewing: state.phase === "ready", active: false, swap: null,
        };
    }

    function noticeOf(state: ChapterDraftState | null, any: boolean): ProseNotice | null {
        if (state === null || state.failure === null || state.phase !== "ready") return null;
        const reason = port.t(state.failure.text);
        const {settings} = state.failure;
        const unbound = state.failure.unbound === true;
        const unwritten = state.text === "";
        const shared = {settings, focus: state.failure.focus ?? null, unbound, kept: unwritten ? state.request : "", copy: state.failure.copy && !unwritten ? state.text : null};
        if (!unwritten) return {...shared, kind: "plain", title: "", text: reason};
        if (any) return {...shared, kind: "again", title: "", text: text("cheat.prose.againFailed", {reason})};
        return unbound
            ? {...shared, kind: "first", title: text("cheat.prose.noModel"), text: text("cheat.prose.noModelNext")}
            : {...shared, kind: "first", title: text("cheat.prose.firstFailed"), text: reason};
    }

    const now = computed((): ProseView | null => {
        const [id, source] = [chapterId.value, draft.value];
        const versions = source?.versions.value ?? null;
        if (id === null || source === null) return null;
        const state = source.state.value;
        // 清单还没读到，可是已经有稿在写、刚写完：先画它。
        if (versions === null && state === null) return null;
        const listed = versions ?? [];
        const pending = pendingRow(state, listed);
        const viewing = source.viewing.value;
        const anyActive = listed.some((version) => version.active);
        const free = (pending === null || pending.phase === "ready") && !source.applied.value?.undoing;
        const rows = listed.filter((version) => version.run !== pending?.run).map((version): ProseRow => ({
            version: version.version, run: version.run, phase: "ready",
            title: text("cheat.prose.version", {no: version.version}),
            words: version.words, flags: flagsOf(version), opening: version.opening, origin: originOf(version), withheld: version.requestWithheld,
            time: timeOf(version.createdAt, port.locale.value, new Date()),
            viewing: version.run === viewing, active: version.active,
            swap: free && anyActive && version.run !== viewing && !version.active ? swapOf(version) : null,
        }));
        const all = pending === null ? rows : [...rows, pending];
        return {chapter: id, rows: all, live: pending !== null && pending.phase !== "ready" ? pending : null, notice: noticeOf(state, all.length > 0)};
    });

    const waited = shallowRef(false);
    const gaveUp = shallowRef(false);
    let timers: ReturnType<typeof setTimeout>[] = [];
    const clear = (): void => timers.forEach(clearTimeout);
    watch([() => now.value === null, chapterId], ([unknown]) => {
        clear();
        waited.value = false;
        gaveUp.value = false;
        timers = unknown ? [setTimeout(() => void (waited.value = true), HOLD_MS), setTimeout(() => void (gaveUp.value = true), GIVE_UP_MS)] : [];
    }, {immediate: true, flush: "sync"});
    onScopeDispose(clear);
    const shown = computed<ProseView | null>((before) => now.value ?? (waited.value ? null : before ?? null));

    const rows = computed(() => shown.value?.rows ?? []);
    const settled = computed(() => shown.value !== null && shown.value.chapter === chapterId.value);
    const viewed = computed(() => rows.value.find((row) => row.viewing) ?? null);
    const undecided = computed(() => draft.value?.undecided.value === true);
    const busy = computed(() => draft.value?.state.value?.busy === true || draft.value?.using.value != null);
    const versionOf = (run: string): ChapterDraftVersion | null => draft.value?.versions.value?.find((version) => version.run === run) ?? null;

    /** 那一问是在这个面板里点出来的：同一章另开着一处时不画两个框。 */
    const asked = shallowRef<string | null>(null);
    const asking = computed(() => {
        const about = draft.value?.asking.value ?? null;
        if (about === null || asked.value !== about.run) return null;
        return {...about, version: versionOf(about.run)?.version ?? 0};
    });
    const settle = (used: Awaited<ReturnType<ChapterDraft["use"]>> | null, run: string): void => {
        asked.value = used?.status === "asking" ? run : null;
        if (used?.status === "used") onUsed();
    };
    async function use(run: string): Promise<void> {
        const source = draft.value;
        if (source === null || busy.value) return;
        // 先翻到它：问的时候、没用成的时候，稿纸上画的就是要用的这一版。
        if (source.viewing.value !== run) source.view(run);
        settle(await source.use(run), run);
    }
    async function answer(go: boolean): Promise<void> {
        const run = asked.value;
        if (draft.value === null || run === null) return;
        settle(await draft.value.answer(go), run);
    }
    async function keep(): Promise<void> {
        if (undecided.value) await draft.value?.reject();
        onUsed();
    }
    const primary = computed(() => {
        const row = viewed.value;
        if (row === null || !settled.value || shown.value?.live != null) return null;
        if (row.active) return {label: text("cheat.prose.keep"), run: () => void keep()};
        const lands = versionOf(row.run)?.lands ?? null;
        const empty = draft.value?.prose.value?.empty !== false;
        const label = lands?.kind === "swap" ? text("cheat.prose.useSwap", {no: row.version}) : lands?.kind === "whole" ? text("cheat.prose.useWhole") : lands?.kind === "append" && !empty ? text("cheat.prose.useAppend") : text("cheat.prose.use");
        return {label, run: () => void use(row.run)};
    });

    return {
        available: computed(() => shown.value !== null && (shown.value.rows.length > 0 || shown.value.notice !== null)),
        settled,
        known: computed(() => now.value !== null || gaveUp.value || (draft.value === null && !searching.value)),
        count: computed(() => rows.value.filter((row) => row.phase === "ready").length),
        rows, viewed, undecided, busy, primary, asking, answer, use,
        live: computed(() => shown.value?.live ?? null),
        notice: computed(() => shown.value?.notice ?? null),
        using: computed(() => draft.value?.using.value != null),
        view: (run) => {
            if (!busy.value) draft.value?.view(run);
        },
        again: (instruction) => void draft.value?.again(instruction),
        stop: () => void draft.value?.stop(),
        reject: () => void draft.value?.reject(),
        dismiss: () => void draft.value?.dismiss(),
        details: () => draft.value?.details(),
        leave: () => {
            const active = draft.value?.versions.value?.findLast((version) => version.active);
            if (active !== undefined && draft.value?.viewing.value !== active.run) draft.value?.view(active.run);
        },
    };
}
