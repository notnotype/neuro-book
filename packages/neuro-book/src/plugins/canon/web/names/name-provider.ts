/**
 * 设定名词的贡献方（docs/specs/workbench/prose-marks.md 的“设定名词”）：给正在写的那一章备好词表，再交给 `name-index.ts` 认。
 *
 * 词表按章取，读的是这一章开头的名字，不是全书末尾的：后面才改的名、才出场的人不会提前标出来。世界变了先在后台重取，和手上的一样就
 * 什么都不做；不一样才叫编辑器重标。正文保存（`textChanged`）不影响名字，不重取。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import type {AnnotationProvider, AnnotationResult} from "nbook/plugins/markdown/web/contracts";

import type {CanonClient, CanonEvent, EntriesItem, EntryCautionSource} from "../../shared/contracts";
import {chapterOfAddress} from "../components/chapters/chapters-outline";
import {nameCard, sameNameItem} from "./name-card";
import {buildNameIndex} from "./name-index";
import type {NamedEntry, NameIndex, NameRules} from "./name-index";
import {nameKindOf} from "../../shared/name-marks";

const PAGE = 500;
/** 一页页读的中途世界变了就从头来；一直在变时放弃这一次，等下一个变化。 */
const MAX_RESTARTS = 5;
/** 一阵连着的变化合成一次重取。 */
const REFRESH_MS = 150;

export interface NameProviderOptions {
    readonly client: CanonClient;
    readonly clock: RuntimeClock;
    readonly rules: () => NameRules;
    /** 剧情自己用的条目（不在设定树里列的种类）不算名字。 */
    readonly hiddenKinds: () => readonly string[];
    /** 剧情给的提醒，小卡片里的一行。 */
    readonly cautions: EntryCautionSource;
    /** 打开自己那个开关。 */
    readonly enable: () => Promise<boolean>;
    readonly disable: () => Promise<boolean>;
    readonly onRulesChange: (listener: () => void) => () => void;
    /** 插件停下时触发：放开世界的订阅。 */
    readonly signal: AbortSignal;
}

type ChapterStart = {readonly kind: "chapter"; readonly chapter: string; readonly edge: "start"; readonly line?: string};

interface Names {
    /** 名字取自哪里；这一章分不清时为 null。小卡片从同一处读。 */
    readonly position: ChapterStart | null;
    /** 这部作品一个条目也没有。 */
    readonly empty: boolean;
    readonly entries: readonly NamedEntry[];
    /** 内容的指纹：重取回来一样就不用重标。 */
    readonly digest: string;
}

type Loaded = AnnotationResult<Names>;

export function createNameProvider(options: NameProviderOptions): AnnotationProvider {
    const {client, clock, signal} = options;
    const listeners = new Set<() => void>();
    /** 每一章一份；同一章开在两个分屏里共用。 */
    const chapters = new Map<string, Promise<Loaded>>();
    /** 开着的文档：代号到它的章与认名字用的索引；不是章节的文件 `chapter` 为 null。 */
    const bindings = new Map<string, {readonly chapter: string | null; readonly index: NameIndex | null}>();
    let subscription: Promise<boolean> | null = null;
    let cancelRefresh: (() => void) | null = null;

    const invalidate = (): void => {
        for (const listener of [...listeners]) listener();
    };

    const load = async (chapter: string): Promise<Loaded> => {
        const table = await client.call("chapters", {});
        if (!table.ok) return {ok: false, code: table.failure.code};
        const lines = table.value.items.find((item) => item.id === chapter)?.lines ?? [];
        // 写到一半换了世界线的章：前后两截的名字可能不同，分不清哪一截之前先不标。
        if (new Set(lines.map(({line}) => line)).size > 1) return {ok: true, value: {position: null, empty: false, entries: [], digest: ""}};
        const position: ChapterStart = {kind: "chapter", chapter, edge: "start", ...(lines[0] === undefined ? {} : {line: lines[0].line})};
        for (let attempt = 0; attempt < MAX_RESTARTS; attempt += 1) {
            const read = await entriesAt(position);
            if (read === "stale") continue;
            if (!read.ok) return read;
            const hidden = new Set(options.hiddenKinds());
            const entries = read.value.filter((entry) => entry.appeared && !hidden.has(entry.kind)).map(({id, name, aliases, kind, sameAs}): NamedEntry => ({id, name, aliases, kind, ...(sameAs === undefined ? {} : {sameAs})}));
            return {ok: true, value: {position, empty: read.value.every((entry) => hidden.has(entry.kind)), entries, digest: JSON.stringify([read.value.length, entries])}};
        }
        return {ok: false, code: "cursor-stale"};
    };

    /** 全部页属于同一个版本才算数，不把两个版本的名字拼在一起。 */
    const entriesAt = async (position: ChapterStart): Promise<AnnotationResult<readonly EntriesItem[]> | "stale"> => {
        const items: EntriesItem[] = [];
        let cursor: string | undefined;
        do {
            const page = await client.call("entries", {position, mode: "actual", limit: PAGE, ...(cursor === undefined ? {} : {cursor})});
            if (!page.ok) return page.failure.code === "cursor-stale" ? "stale" : {ok: false, code: page.failure.code};
            items.push(...page.value.items);
            cursor = page.value.cursor;
        } while (cursor !== undefined);
        return {ok: true, value: items};
    };

    const namesOf = (chapter: string): Promise<Loaded> => {
        const held = chapters.get(chapter);
        if (held !== undefined) return held;
        const started = load(chapter);
        chapters.set(chapter, started);
        // 没取到的不留着，下一次再取。
        void started.then((names) => {
            if (!names.ok && chapters.get(chapter) === started) chapters.delete(chapter);
        }, () => {
            if (chapters.get(chapter) === started) chapters.delete(chapter);
        });
        return started;
    };

    /** 重取开着的几章；关掉的章丢掉。有一章不一样就叫编辑器重标。 */
    const refresh = async (): Promise<void> => {
        const open = new Set([...bindings.values()].flatMap(({chapter}) => (chapter === null ? [] : [chapter])));
        const before = new Map(chapters);
        chapters.clear();
        const changed = await Promise.all([...open].map(async (chapter) => {
            const [old, now] = await Promise.all([before.get(chapter) ?? null, namesOf(chapter)].map((names) => Promise.resolve(names).catch(() => null)));
            return !(old?.ok === true && now?.ok === true && old.value.digest === now.value.digest);
        }));
        if (changed.includes(true) && !signal.aborted) invalidate();
    };

    const onEvent = (event: CanonEvent): void => {
        if (event.kind === "exclusive" || event.kind === "textChanged" || event.kind === "reduced") return;
        if (event.kind === "inputChanged" && event.what !== "chapters" && event.what !== "components") return;
        // 订阅断了，下一次打开时重新订。
        if (event.kind === "ended") subscription = null;
        cancelRefresh ??= clock.schedule(() => {
            cancelRefresh = null;
            void refresh();
        }, REFRESH_MS);
    };

    const subscribe = (): Promise<boolean> => (subscription ??= client.subscribe(onEvent).then((result) => {
        if (!result.ok) {
            subscription = null;
            return false;
        }
        if (signal.aborted) result.value.release();
        else signal.addEventListener("abort", () => result.value.release(), {once: true});
        return true;
    }, () => {
        subscription = null;
        return false;
    }));
    signal.addEventListener("abort", () => cancelRefresh?.(), {once: true});

    return {
        open: async ({binding, address}, closed) => {
            closed.addEventListener("abort", () => bindings.delete(binding), {once: true});
            const chapter = chapterOfAddress(address);
            bindings.set(binding, {chapter, index: null});
            // 不是章节的文件（笔记、大纲）没有“这一章开头”，不标。
            if (chapter === null) return {ok: true, value: {status: "ready"}};
            // 先订阅再取，中间的变化才不会漏。
            if (!(await subscribe())) return {ok: false, code: "disconnected"};
            const names = await namesOf(chapter);
            if (!names.ok) return names;
            if (!closed.aborted) bindings.set(binding, {chapter, index: buildNameIndex(names.value.entries, options.rules())});
            return {ok: true, value: {status: names.value.empty ? "empty" : "ready"}};
        },
        scan: async ({binding, blocks}) => {
            const index = bindings.get(binding)?.index ?? null;
            if (index === null || index.size === 0) return {ok: true, value: []};
            return {ok: true, value: blocks.flatMap(({key, text}) => index.find(text).map(({from, to, tone, entries}) => ({block: key, from, to, tone, detail: entries.join(" ")})))};
        },
        describe: async ({binding, detail}, closed) => {
            const chapter = bindings.get(binding)?.chapter ?? null;
            const names = chapter === null ? null : await namesOf(chapter);
            if (names === null || !names.ok) return names ?? {ok: false, code: "gone"};
            const {position, entries} = names.value;
            const all = new Map(entries.map((entry) => [entry.id, entry]));
            const wanted = detail.split(" ").flatMap((id) => all.get(id) ?? []);
            if (position === null || wanted.length === 0) return {ok: false, code: "gone"};
            const only = wanted.length === 1 ? wanted[0]! : null;
            // 提醒读不到不耽误卡片：少一行，不写“没读到”。
            const caution = only === null || only.sameAs !== undefined || nameKindOf(only.kind) !== "person" ? null : options.cautions.caution(only.id, position).catch(() => null);
            const reads = await Promise.all(wanted.map(async (entry) => ({entry, read: await client.call("entry", {id: entry.id, position, mode: "actual"})})));
            if (closed.aborted) return {ok: false, code: "aborted"};
            const failed = reads.find(({read}) => !read.ok);
            if (failed?.read.ok === false) return {ok: false, code: failed.read.failure.code};
            const found = reads.flatMap(({entry, read}) => (read.ok && read.value.view !== null && !read.value.view.deleted ? [{entry, read: {view: read.value.view, refNames: read.value.refNames}}] : []));
            if (found.length === 0) return {ok: false, code: "gone"};
            const reminder = await caution;
            return {ok: true, value: {items: found.length === 1 ? [nameCard(found[0]!.read, found[0]!.entry, all, reminder)] : found.map(({entry, read}) => sameNameItem(read, entry))}};
        },
        enable: options.enable,
        disable: options.disable,
        onDidInvalidate: (listener) => {
            const stop = options.onRulesChange(listener);
            listeners.add(listener);
            return () => {
                listeners.delete(listener);
                stop();
            };
        },
    };
}
