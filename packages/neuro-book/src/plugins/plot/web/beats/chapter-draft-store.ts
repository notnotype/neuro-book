/**
 * 窗口里每章的草稿、作用、目标字数与写作指示（docs/specs/plot/author-ui.md 输出 36）。跟着窗口的剧情客户端走，不跟组件：
 * “本章剧情”在一个窗口里可能同时开着两处，两处要是同一份字；组件关掉、换章时没存完的也要接着存完。
 *
 * 作者的字不能丢、不能串章：
 * - 每章一个槽，写入的内容在发出去那一刻从槽里取，不从输入框取，所以换章以后才落地的写入仍写进原来那一章。
 * - 读回来的结果只在这一章没有没存的改动时才换上去，慢到的读取盖不掉正在写的字。
 * - 没存到作品里的字，每改一下就在本机留一份（`draft-keep.ts`），存成了才删；刷新、关页以后再开由 `recover` 补存。
 * - 换作品时整份作废：两本书的章 id 会一样，没发出去的写入留到换完再发，就写进了另一本书。
 */

import {reactive} from "vue";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import {EMPTY_CHAPTER_DRAFT} from "../../shared/chapter-draft";
import type {ChapterDraft, ChapterDraftPatch} from "../../shared/chapter-draft";
import type {InstructionSnapshot} from "../../shared/instructions";
import type {PlotAuthorClient} from "../author";
import type {DraftKeep, KeptDraft} from "./draft-keep";

/** 停笔这么久就存。 */
export const DRAFT_SAVE_DELAY_MS = 600;
/** 一直不停笔时，第一个没存的字至多等这么久。 */
export const DRAFT_SAVE_MAX_MS = 2_000;
/** 写作指示被别处改了就重读再写，至多试这么多次。 */
const INSTRUCTION_ATTEMPTS = 3;

export type DraftPhase = "reading" | "ready" | "unreadable";
export type DraftSaving = "idle" | "waiting" | "saving" | "failed" | "conflict";

export interface DraftSlot {
    phase: DraftPhase;
    /** 屏幕上的这一份：作者改了就立刻是新的。 */
    draft: ChapterDraft;
    saving: DraftSaving;
    /** 读不出来或没存上的原因。 */
    failure: CanonFailure | null;
    /** 存过至少一次、此刻没有没存的改动。 */
    saved: boolean;
    /** 别处也改了同一项、等作者选的时候，那边的那一份；别的时候为 null。 */
    theirs: ChapterDraft | null;
    /** 读者惦记的、不能说破的，在写作指示里。 */
    wants: string;
    avoid: readonly string[];
    /** 纸卡停在哪一面；没翻过为 null，由这一章有没有条目定。 */
    leaf: "items" | "draft" | null;
    /** 草稿离开一处换到另一处画时的选区，接着用；从没画过为 null。 */
    caret: DraftCaret | null;
}

export interface DraftCaret {
    readonly start: number;
    readonly end: number;
}

/** 不给界面看的那一半。 */
interface Backing {
    version: string | null;
    /** 存储里的那一份，用来判断别处改没改同一项。 */
    stored: ChapterDraft;
    pending: ChapterDraftPatch;
    theirs: {readonly version: string | null; readonly draft: ChapterDraft} | null;
    /** 停笔的那一下，每打一个字重新数。 */
    timer: (() => void) | null;
    /** 不停笔的上限，从第一个没存的字数起，中途不重数。 */
    latest: (() => void) | null;
    /** 没存的字在本机留住了没有。 */
    kept: boolean;
    writing: Promise<void> | null;
    reading: number;
}

export interface ChapterDrafts {
    readonly available: boolean;
    slot(chapter: string): DraftSlot | null;
    /** 把纸卡翻到这一面；只在这个窗口里记着。 */
    turn(chapter: string, leaf: "items" | "draft"): void;
    keepCaret(chapter: string, caret: DraftCaret): void;
    /** 读这一章；读过的再读一次看别处改没改，有没存的改动时不换。 */
    open(chapter: string): Promise<void>;
    edit(chapter: string, patch: ChapterDraftPatch): void;
    /** 立刻存。没有没存的改动时什么都不做。 */
    flush(chapter: string): Promise<void>;
    flushAll(): Promise<void>;
    /** 别处也改了：留下这里的，或换成那边的。 */
    resolve(chapter: string, keep: "mine" | "theirs"): Promise<void>;
    /** 改写作指示里的几项，别的项原样；返回没写成的原因。 */
    instruct(chapter: string, patch: {readonly readerChange?: string; readonly avoid?: readonly string[]}): Promise<CanonFailure | null>;
    /** 有没存的字的章，与它在本机留住了没有。 */
    unsaved(): readonly {readonly chapter: string; readonly kept: boolean}[];
    /** 上次没存完就关掉的窗口留下的字：读到那一章、补存进去；别处改过同一项的照样等作者选。 */
    recover(): void;
    /** 换了作品：全部作废，没发出去的不再发。 */
    reset(): void;
}

const stores = new WeakMap<PlotAuthorClient, ChapterDrafts>();

/** 这个窗口的那一份；同一个客户端总是同一份。`keep` 由插件入口第一次调用时给。 */
export function chapterDraftsOf(client: PlotAuthorClient, keep: DraftKeep | null = null): ChapterDrafts {
    const known = stores.get(client);
    if (known !== undefined) return known;
    const made = createChapterDrafts(client, keep);
    stores.set(client, made);
    return made;
}

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const keysOf = (patch: ChapterDraftPatch): (keyof ChapterDraft)[] => Object.keys(patch) as (keyof ChapterDraft)[];
const pick = (draft: ChapterDraft, keys: readonly (keyof ChapterDraft)[]): ChapterDraftPatch => Object.fromEntries(keys.map((key) => [key, draft[key]]));
const thrown = (error: unknown): CanonFailure => ({code: "external-failed", detail: error instanceof Error ? error.message : String(error)});

export function createChapterDrafts(client: PlotAuthorClient, keep: DraftKeep | null = null, clock: RuntimeClock = systemClock): ChapterDrafts {
    const slots = reactive(new Map<string, DraftSlot>());
    let backings = new Map<string, Backing>();

    function ensure(chapter: string): {readonly slot: DraftSlot; readonly back: Backing} {
        if (!slots.has(chapter)) slots.set(chapter, {phase: "reading", draft: EMPTY_CHAPTER_DRAFT, saving: "idle", failure: null, saved: false, theirs: null, wants: "", avoid: [], leaf: null, caret: null});
        let back = backings.get(chapter);
        if (back === undefined) backings.set(chapter, back = {version: null, stored: EMPTY_CHAPTER_DRAFT, pending: {}, theirs: null, timer: null, latest: null, kept: false, writing: null, reading: 0});
        return {slot: slots.get(chapter)!, back};
    }
    const alive = (chapter: string, back: Backing): boolean => backings.get(chapter) === back;
    const dirty = (back: Backing): boolean => keysOf(back.pending).length > 0;

    /** 没存的有变化就重写本机那一份；都存了就删掉。 */
    const keepNow = (chapter: string, back: Backing): void => {
        back.kept = keep?.set(chapter, dirty(back) ? {base: back.version, before: pick(back.stored, keysOf(back.pending)), patch: back.pending} : null) ?? false;
    };
    const stopTimers = (back: Backing): void => {
        back.timer?.();
        back.latest?.();
        back.timer = null;
        back.latest = null;
    };

    async function call<T>(work: () => Promise<{readonly ok: true; readonly value: T} | {readonly ok: false; readonly failure: CanonFailure}>) {
        try {
            return await work();
        } catch (error) {
            return {ok: false as const, failure: thrown(error)};
        }
    }

    async function open(chapter: string): Promise<void> {
        if (client.draft === undefined) return;
        const {slot, back} = ensure(chapter);
        const asked = ++back.reading;
        const [read, instruction] = await Promise.all([
            call(() => client.draft!("read", {chapter})),
            client.instructions === undefined ? null : call(() => client.instructions!.get(chapter)),
        ]);
        if (!alive(chapter, back) || asked !== back.reading) return;
        if (instruction?.ok === true) show(slot, instruction.value.snapshot);
        if (dirty(back) || back.writing !== null) return;
        if (!read.ok) {
            // 读到过的留着：断开时作者还能看见自己的字。
            if (slot.phase !== "ready") {
                slot.phase = "unreadable";
                slot.failure = read.failure;
            }
            return;
        }
        back.version = read.value.version;
        back.stored = read.value.draft;
        slot.draft = read.value.draft;
        slot.phase = "ready";
        slot.failure = null;
        slot.saved = read.value.version !== null;
    }

    function show(slot: DraftSlot, snapshot: InstructionSnapshot | null): void {
        slot.wants = snapshot?.readerChange ?? "";
        slot.avoid = snapshot?.avoid ?? [];
    }

    function edit(chapter: string, patch: ChapterDraftPatch): void {
        const {slot, back} = ensure(chapter);
        if (slot.phase !== "ready") return;
        slot.draft = {...slot.draft, ...patch};
        slot.saved = false;
        back.pending = {...back.pending, ...patch};
        keepNow(chapter, back);
        // 等作者选留哪一份的时候接着写的字留着，选完一起存。
        if (slot.saving === "conflict") return;
        slot.saving = back.writing === null ? "waiting" : "saving";
        back.timer?.();
        back.timer = clock.schedule(() => void flush(chapter), DRAFT_SAVE_DELAY_MS);
        back.latest ??= clock.schedule(() => void flush(chapter), DRAFT_SAVE_MAX_MS);
    }

    function flush(chapter: string): Promise<void> {
        const back = backings.get(chapter);
        if (back === undefined) return Promise.resolve();
        stopTimers(back);
        // 等作者选留哪一份时不写：选完由 `resolve` 接着存。
        if (back.writing === null && (!dirty(back) || slots.get(chapter)?.saving === "conflict")) return Promise.resolve();
        // 正在写的那一轮写完会接着写后来的改动，等它就行。
        back.writing ??= write(chapter, back).finally(() => (back.writing = null));
        return back.writing;
    }

    async function write(chapter: string, back: Backing): Promise<void> {
        const slot = slots.get(chapter)!;
        while (dirty(back)) {
            const sent = back.pending;
            slot.saving = "saving";
            const put = await call(() => client.draft!("put", {chapter, base: back.version, patch: sent}));
            if (!alive(chapter, back)) return;
            if (put.ok) {
                back.version = put.value.version;
                back.stored = {...back.stored, ...sent};
                back.pending = Object.fromEntries(keysOf(back.pending).filter((key) => back.pending[key] !== sent[key]).map((key) => [key, back.pending[key]]));
                keepNow(chapter, back);
                continue;
            }
            const next = put.failure.code === "draft-conflict" ? await rebase(chapter, back, sent) : put.failure;
            if (!alive(chapter, back)) return;
            if (next === null) continue;
            if (next === "conflict") {
                slot.saving = "conflict";
                slot.failure = null;
                return;
            }
            slot.saving = "failed";
            slot.failure = next;
            return;
        }
        slot.saving = "idle";
        slot.failure = null;
        slot.saved = true;
    }

    /** 版本对不上：别处改的是别的项时换上新版本接着写；改的是同一项时交给作者选。 */
    async function rebase(chapter: string, back: Backing, sent: ChapterDraftPatch): Promise<null | "conflict" | CanonFailure> {
        const read = await call(() => client.draft!("read", {chapter}));
        if (!read.ok) return read.failure;
        const {version, draft} = read.value;
        if (keysOf(sent).some((key) => !same(draft[key], back.stored[key]) && !same(draft[key], sent[key]))) {
            back.theirs = read.value;
            const conflicted = slots.get(chapter);
            if (conflicted !== undefined) {
                conflicted.theirs = draft;
                // 这里没动过的几项跟着那边走，剩下不一样的就是要选的。
                conflicted.draft = {...draft, ...back.pending};
            }
            return "conflict";
        }
        back.version = version;
        back.stored = draft;
        const slot = slots.get(chapter);
        if (slot !== undefined) slot.draft = {...draft, ...back.pending};
        keepNow(chapter, back);
        return null;
    }

    async function resolve(chapter: string, choice: "mine" | "theirs"): Promise<void> {
        const {slot, back} = ensure(chapter);
        const theirs = back.theirs;
        if (theirs === null) return;
        back.theirs = null;
        back.version = theirs.version;
        back.stored = theirs.draft;
        slot.theirs = null;
        slot.saving = "idle";
        if (choice === "theirs") {
            back.pending = {};
            keepNow(chapter, back);
            slot.draft = theirs.draft;
            slot.saved = true;
            return;
        }
        slot.draft = {...theirs.draft, ...back.pending};
        keepNow(chapter, back);
        await flush(chapter);
    }

    /**
     * 接上关掉的窗口没存完的那一份：装成“刚打完、还没存”的样子再存，版本与原来的值用它写的时候的，所以别处改过同一项时照常停下来让
     * 作者选。读不出来、或这个窗口里正有没存上的字时先不接，返回 false，原来那份留到下次。
     */
    async function adopt(chapter: string, left: KeptDraft): Promise<boolean> {
        await open(chapter);
        await flush(chapter);
        const {slot, back} = ensure(chapter);
        if (slot.phase !== "ready" || dirty(back)) return false;
        back.version = left.base;
        back.stored = {...back.stored, ...left.before};
        back.pending = left.patch;
        slot.draft = {...slot.draft, ...left.patch};
        slot.saved = false;
        keepNow(chapter, back);
        void flush(chapter);
        return true;
    }

    async function instruct(chapter: string, patch: {readonly readerChange?: string; readonly avoid?: readonly string[]}): Promise<CanonFailure | null> {
        const service = client.instructions;
        if (service === undefined) return {code: "unavailable"};
        const {slot, back} = ensure(chapter);
        for (let attempt = 1; ; attempt += 1) {
            const read = await call(() => service.get(chapter));
            if (!read.ok) return read.failure;
            const next = instructed(chapter, read.value.snapshot, patch);
            const put = await call(() => service.put(chapter, next, read.value.dataVersion));
            if (put.ok) {
                if (alive(chapter, back)) show(slot, next);
                return null;
            }
            if (put.failure.code !== "instructions-conflict" || attempt === INSTRUCTION_ATTEMPTS) return put.failure;
        }
    }

    return {
        available: client.draft !== undefined,
        slot: (chapter) => slots.get(chapter) ?? null,
        turn: (chapter, leaf) => void (ensure(chapter).slot.leaf = leaf),
        // 组件拆掉时才来：作品换了、这一章已经不在时不再建一份。
        keepCaret: (chapter, caret) => {
            const slot = slots.get(chapter);
            if (slot !== undefined) slot.caret = caret;
        },
        open,
        edit,
        flush,
        flushAll: async () => void await Promise.all([...backings.keys()].map(flush)),
        resolve,
        instruct,
        unsaved: () => [...backings].filter(([, back]) => dirty(back)).map(([chapter, back]) => ({chapter, kept: back.kept})),
        recover: () => {
            if (client.draft !== undefined) keep?.recover(adopt);
        },
        reset: () => {
            backings.forEach(stopTimers);
            backings = new Map();
            slots.clear();
        },
    };
}

/** 改了几项以后的整份快照；一项都不剩时为 null（删掉，不留一份空的）。 */
function instructed(chapter: string, current: InstructionSnapshot | null, patch: {readonly readerChange?: string; readonly avoid?: readonly string[]}): InstructionSnapshot | null {
    const {readerChange = current?.readerChange ?? "", avoid = current?.avoid ?? []} = patch;
    const {readerChange: _wants, avoid: _avoid, version: _version, chapter: _chapter, ...others} = current ?? {chapter, version: ""};
    const next = {...others, ...(readerChange.trim() === "" ? {} : {readerChange: readerChange.trim()}), ...(avoid.length === 0 ? {} : {avoid: [...avoid]})};
    return Object.keys(next).length === 0 ? null : {chapter, version: crypto.randomUUID(), ...next};
}
