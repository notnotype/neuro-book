/**
 * 行下的两类提醒的贡献方（docs/specs/plot/author-ui.md 的“正文里的提醒”）。一章的提醒两类共用一份读取：经窗口的读取层读，世界变了、
 * 正文存了盘自己重读；读回来和手上的一样就什么都不做，不一样才叫编辑器重标。原句在编辑器此刻的文字里现找，没存盘的改动也跟得上。
 */

import {effectScope, watch} from "vue";
import type {EffectScope} from "vue";

import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {OPEN_ENTRY_COMMAND} from "nbook/plugins/canon/shared/contracts";
import type {AnnotationCardItem, AnnotationHit, AnnotationProvider, AnnotationReady, AnnotationResult} from "nbook/plugins/markdown/web/contracts";
import type {BoundText} from "nbook/shared/use-plugin-text";

import type zhCN from "../locales/zh-CN.json";
import type {ForeshadowNote, KnowingNote} from "../core/author/chapter-notes";
import {placesOf} from "../shared/note-anchor";
import type {NoteAnchor} from "../shared/note-anchor";
import {knowingTopic} from "../shared/note-marks";
import type {AuthorOutputs, PlotAuthorClient} from "./author";
import {parseBinderChapterId} from "./beats/chapter-address";

type Text = BoundText<typeof zhCN>;
type Notes = AuthorOutputs["chapterNotes"];
type Row = AnnotationCardItem["rows"][number];

export interface ChapterNoteOptions {
    readonly reads: Pick<CanonReads, "useExternal">;
    readonly client: Pick<PlotAuthorClient, "call">;
    readonly text: Text;
    /** 两类各自的开关：写进设置。 */
    readonly switchKnowing: (on: boolean) => Promise<boolean>;
    readonly switchForeshadow: (on: boolean) => Promise<boolean>;
}

/** 开着的一章：几个分屏、两类提醒共用，最后一个放开时停掉读取。 */
interface Held {
    readonly scope: EffectScope;
    users: number;
    notes: Notes | null;
    failed: string | null;
    /** 等第一次读完的。 */
    waiting: Array<() => void>;
}

/** 画在行下的一句。 */
interface Line {
    readonly anchor: NoteAnchor;
    readonly text: string;
    readonly short?: string;
    readonly detail: string;
    readonly topics: ReadonlyArray<string>;
}

export function createChapterNoteProviders(options: ChapterNoteOptions): {readonly knowing: AnnotationProvider; readonly foreshadow: AnnotationProvider; dispose(): void} {
    const {reads, client, text} = options;
    const listeners = new Set<() => void>();
    const chapters = new Map<string, Held>();
    const invalidate = (): void => {
        for (const listener of [...listeners]) listener();
    };
    // 小字是翻译好了交出去的，换了界面语言要重交。
    const language = effectScope(true);
    language.run(() => watch(() => text("annotations.knowing.title"), invalidate));

    const hold = (chapter: string): Held => {
        const known = chapters.get(chapter);
        if (known !== undefined) return known;
        const held: Held = {scope: effectScope(true), users: 0, notes: null, failed: null, waiting: []};
        chapters.set(chapter, held);
        held.scope.run(() => {
            const state = reads.useExternal("chapterNotes", () => ({chapter}), (input) => client.call("chapterNotes", input));
            watch(state, (read) => {
                if (read === null || (read.loading && read.data === undefined && read.error === null)) return;
                const before = held.notes;
                const failedBefore = held.failed;
                // 重读失败时留着上一次的，不把画着的撤掉。
                held.notes = read.data ?? before;
                held.failed = held.notes === null ? (read.error?.code ?? "unavailable") : null;
                const waiting = held.waiting.splice(0);
                for (const done of waiting) done();
                if (waiting.length === 0 && (failedBefore !== held.failed || contentOf(before) !== contentOf(held.notes))) invalidate();
            }, {immediate: true});
        });
        return held;
    };

    const providerOf = (linesOf: (notes: Notes) => ReadonlyArray<Line>, tone: AnnotationHit["tone"], describe: NonNullable<AnnotationProvider["describe"]>, turn: (on: boolean) => Promise<boolean>): AnnotationProvider => {
        /** 开着的文档：代号到它的章；不是章节的文件为 null。 */
        const bindings = new Map<string, string | null>();
        return {
            open: async ({binding, address}, closed): Promise<AnnotationResult<AnnotationReady>> => {
                const chapter = parseBinderChapterId(address);
                if (closed.aborted) return {ok: false, code: "aborted"};
                if (!bindings.has(binding)) {
                    bindings.set(binding, chapter);
                    const held = chapter === null ? null : hold(chapter);
                    if (held !== null) held.users += 1;
                    closed.addEventListener("abort", () => {
                        bindings.delete(binding);
                        if (held === null || chapter === null || --held.users > 0) return;
                        held.scope.stop();
                        for (const done of held.waiting.splice(0)) done();
                        if (chapters.get(chapter) === held) chapters.delete(chapter);
                    }, {once: true});
                }
                if (chapter === null) return {ok: true, value: {status: "ready"}};
                const held = hold(chapter);
                if (held.notes === null && held.failed === null) await new Promise<void>((resolve) => held.waiting.push(resolve));
                return held.notes === null ? {ok: false, code: held.failed ?? "aborted"} : {ok: true, value: {status: "ready"}};
            },
            scan: async ({binding, blocks}) => {
                const chapter = bindings.get(binding) ?? null;
                const notes = chapter === null ? null : (chapters.get(chapter)?.notes ?? null);
                if (notes === null) return {ok: true, value: []};
                const lines = linesOf(notes);
                return {ok: true, value: blocks.flatMap((block) => lines.flatMap(({anchor, ...line}): AnnotationHit[] => placesOf(block.text, anchor).slice(0, 1).map((from) => ({
                    block: block.key, from, to: from + anchor.quote.length, tone, detail: line.detail, topics: line.topics, note: {text: line.text, ...(line.short === undefined ? {} : {short: line.short})},
                }))))};
            },
            describe,
            enable: () => turn(true),
            disable: () => turn(false),
            onDidInvalidate: (listener) => {
                listeners.add(listener);
                return () => listeners.delete(listener);
            },
        };
    };

    const notesAt = (address: string): Notes | null => chapters.get(parseBinderChapterId(address) ?? "")?.notes ?? null;
    return {
        knowing: providerOf((notes) => notes.knowing.map((note, index) => knowingLine(note, index, nameIn(notes), text)), "caution", async ({address, detail}, signal) => {
            const notes = notesAt(address);
            const note = notes?.knowing[Number(detail)];
            const chapter = parseBinderChapterId(address);
            if (notes === null || note === undefined || chapter === null) return {ok: false, code: "gone"};
            const read = await client.call("point", {point: note.point, position: {kind: "chapter", chapter, edge: "end"}, mode: "actual"});
            if (signal.aborted) return {ok: false, code: "aborted"};
            return read.ok ? {ok: true, value: {items: [knowingCard(note, notes, read.value, text)]}} : {ok: false, code: read.failure.code};
        }, options.switchKnowing),
        foreshadow: providerOf((notes) => notes.foreshadows.map((note, index) => foreshadowLine(note, index, nameIn(notes), text)), "quiet", async ({address, detail}) => {
            const notes = notesAt(address);
            const note = notes?.foreshadows[Number(detail)];
            return notes === null || note === undefined ? {ok: false, code: "gone"} : {ok: true, value: {items: [foreshadowCard(note, nameIn(notes), text)]}};
        }, options.switchForeshadow),
        dispose: () => {
            language.stop();
            for (const held of chapters.values()) held.scope.stop();
            chapters.clear();
            listeners.clear();
        },
    };
}

/** 决定画什么的那几样；版本号与读取输入变了不算。 */
const contentOf = (notes: Notes | null): string => (notes === null ? "" : JSON.stringify([notes.knowing, notes.foreshadows, notes.names]));

const nameIn = (notes: Pick<Notes, "names">) => (id: string): string => notes.names[id]?.name ?? id;

/** 两个人都写名字，再多就写前两个加人数。 */
function peopleText(people: ReadonlyArray<string>, text: Text): string {
    const [one, other] = people;
    if (one === undefined || other === undefined) return one ?? "";
    return people.length === 2 ? text("notes.two", {one, other}) : text("notes.many", {one, other, count: people.length});
}

const bare = (sentence: string): string => sentence.replace(/\s+/gu, " ").trim().replace(/[。.]$/u, "");

export function knowingLine(note: KnowingNote, index: number, nameOf: (id: string) => string, text: Text): Line {
    const people = peopleText(note.people.map(nameOf), text);
    return {
        anchor: note.anchor,
        detail: String(index),
        topics: note.people.map((person) => knowingTopic(person, note.point)),
        text: note.degree === "misbelieves" ? text("notes.misbelieves", {people, belief: bare(note.belief ?? "")}) : text(`notes.${note.degree}`, {people, point: bare(nameOf(note.point))}),
    };
}

/** 名字里有两个连着的字就在这句话里：读得出说的是哪一条，不用再写名字。 */
function saysName(quote: string, name: string): boolean {
    const chars = [...name];
    return chars.some((char, at) => at > 0 && /\p{L}/u.test(chars[at - 1]!) && /\p{L}/u.test(char) && quote.includes(chars[at - 1]! + char));
}

/** “第 1 章埋下的彗的五条建议”读着绕：开头一两个字的“谁的”去掉，全名在卡片里。 */
const shortName = (name: string): string => name.replace(/^[^的]{1,2}的(?=.{2})/u, "");

export function foreshadowLine(note: ForeshadowNote, index: number, nameOf: (id: string) => string, text: Text): Line {
    const role = text(`notes.role.${note.role}`);
    const line = note.dropped ? text("notes.dropped", {role})
        : note.next !== null ? text("notes.next", {role, index: note.next.chapter, next: text(`notes.role.${note.next.role}`)})
            : note.planted !== null ? text("notes.planted", {role, index: note.planted, name: shortName(nameOf(note.foreshadow))}) : text("notes.alone", {role, name: nameOf(note.foreshadow)});
    const name = nameOf(note.foreshadow);
    // 这两种写法里已经有名字。
    const named = !note.dropped && note.next === null;
    return {anchor: note.anchor, detail: String(index), topics: [], short: role, text: named || saysName(note.anchor.quote, name) ? line : text("notes.named", {name, line})};
}

/** 停在知情小字上的卡片：先写清谁以为什么（或谁还不知道），再写有谁知道、读者知道了没有；小字写不全的名单写全。 */
function knowingCard(note: KnowingNote, notes: Notes, point: AuthorOutputs["point"], text: Text): AnnotationCardItem {
    const nameOf = nameIn(notes);
    const nameHere = (id: string): string => point.names[id]?.name ?? nameOf(id);
    const knows = point.people.filter(({degree}) => degree === "knows").map(({person}) => nameHere(person));
    const rows: Row[] = [
        ...(note.people.length > 2 ? [{label: text("notes.card.people"), text: note.people.map(nameOf).join("、")}] : []),
        ...(knows.length === 0 ? [] : [{label: text("notes.card.knows"), text: knows.join("、")}]),
        {label: text("notes.card.reader"), text: text(`notes.card.readerDegree.${point.reader.degree}`)},
    ];
    return {title: nameOf(note.point), tone: "caution", kind: text("notes.card.point"), lead: knowingLine(note, 0, nameOf, text).text, rows, open: {title: text("notes.card.open"), command: OPEN_ENTRY_COMMAND, args: {id: note.point}}};
}

/** 停在伏笔小字上的卡片：一句话（写给写手的话，没有就是条目的简介）、哪章埋的什么、哪章收。 */
function foreshadowCard(note: ForeshadowNote, nameOf: (id: string) => string, text: Text): AnnotationCardItem {
    const lead = note.note?.trim() || note.summary || "";
    return {
        title: nameOf(note.foreshadow),
        tone: "quiet",
        kind: text("notes.card.foreshadow"),
        ...(lead === "" ? {} : {lead}),
        rows: [
            ...(note.origin === null ? [] : [{label: text("notes.role.plant"), text: note.origin.quote === null ? text("notes.card.chapter", {index: note.origin.chapter}) : text("notes.card.chapterQuote", {index: note.origin.chapter, quote: note.origin.quote})}]),
            {label: text("notes.role.payoff"), text: note.dropped ? text("notes.card.dropped") : note.payoff === null ? text("notes.card.unplanned") : text(note.payoff.written ? "notes.card.chapter" : "notes.card.chapterPlanned", {index: note.payoff.chapter})},
        ],
        open: {title: text("notes.card.open"), command: OPEN_ENTRY_COMMAND, args: {id: note.foreshadow}},
    };
}
