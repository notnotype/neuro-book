/**
 * “章节”视图的字数：读视图点名的章，读到的结果缓存，文件变了再读。
 *
 * 视图用 `want` 按先后给出要字数的章（当前章与展开着的卷在前，卷头与底栏的合计要全部的章），没缓存、也没在读的按这个次序去读，
 * 同时至多 `CONCURRENCY` 个；不再点名的章留着缓存。字数用编辑器状态栏同一个 `countWords`，
 * 数的是磁盘上的文件，编辑器里还没保存的改动不在里面（保存后文件变了，订阅会补上）。
 *
 * 章 id 到文件的对应与“打开这一章”（`web/plugin.ts` 的 `openChapter`）认同一个规则：列活页夹目录（`binder-listing.ts`），按编号找
 * `<五位编号>-…md`。目录列表缓存着，文件的增删改名（`created`、`deleted`、`renamed`）作废它；新的章表可能先于文件变化到，缓存里
 * 找不到这一章时先重列一次，免得刚建的章闪一下“没有读到”。读不出来的章（没有文件、读失败）记成 `unavailable`，
 * 行尾写占位，不报错；文件出现或目录变了时再试一次。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {DialectTable} from "@notnotype/nb-markdown-core";
import {countWords} from "@notnotype/nb-markdown-core";

import type {FilesService, WatchMessage} from "nbook/plugins/files/shared/contracts";

import {BINDER_DIR, chapterFileName, chapterOfFile} from "../shared/binder-files";
import type {ChapterWordCount} from "../shared/contracts";
import {binderAddress, listBinder} from "./binder-listing";

export type WordCount = ChapterWordCount;

/** 同时在读的文件数上限：一本书几百章，不一口气全发出去。 */
const CONCURRENCY = 4;

/**
 * 读到的字数至多这么久交出一次（毫秒）。几百章陆续读到时，每一章都交出去的话，订阅的界面（章节目录、编排页的节奏带）要跟着重算几百遍，
 * 主线程一直腾不出来。隔了这么久没交过时，新的一章立刻交出：改完一章保存，字数不等。
 */
export const PUBLISH_INTERVAL_MS = 150;

export interface ChapterWordsOptions {
    readonly files: Pick<FilesService, "list" | "read" | "watch">;
    readonly dialects: DialectTable;
    /** 过一段时间后跑一次，返回取消；测试注入，缺省是 `setTimeout`。 */
    readonly after?: (run: () => void, ms: number) => () => void;
}

const afterTimeout = (run: () => void, ms: number): (() => void) => {
    const timer = setTimeout(run, ms);
    return () => clearTimeout(timer);
};

export interface ChapterWords {
    /** 按章 id；没有这一项就是还没读过（读着或不在 `want` 里），或刚读到、还没到交出的时候（至多晚 `PUBLISH_INTERVAL_MS`）。 */
    readonly counts: Readonly<ShallowRef<ReadonlyMap<string, WordCount>>>;
    /** 要字数的章，按先读的次序；替换同一个 `owner` 上一次给的，几个调用方的合在一起读。没缓存的开始读。 */
    want(chapters: readonly string[], owner?: string): void;
    /** 作者点“重试”：把读不出来的章再试一次。 */
    retry(): void;
    dispose(): void;
}

/** 活页夹下的变化路径：返回相对活页夹的路径；不在活页夹里的路径是 null，活页夹目录自己（整个被删、被改名）是空串。 */
function binderEntry(path: string): string | null {
    if (path === BINDER_DIR) return "";
    const prefix = `${BINDER_DIR}/`;
    return path.startsWith(prefix) ? path.slice(prefix.length) : null;
}

export function createChapterWords(options: ChapterWordsOptions): ChapterWords {
    const after = options.after ?? afterTimeout;
    const counts = shallowRef<ReadonlyMap<string, WordCount>>(new Map());
    /** 最新的结果，自己判断读没读过都看它；`counts` 是交给界面的那一份，合批跟上。 */
    const latest = new Map<string, WordCount>();
    /** `latest` 有还没交出的改动。 */
    let dirty = false;
    /** 刚交出过、间隔还没过：取消它的计时。 */
    let cooling: (() => void) | null = null;
    const wantedBy = new Map<string, readonly string[]>();
    let wanted: ReadonlySet<string> = new Set();
    /** 在读的章与读它的那一次：读的途中文件又变了，旧的那次作废（结果回来时对不上）。 */
    const inflight = new Map<string, number>();
    /** 缓存里有但已过期、要重读的章（重读期间仍显示旧值）。 */
    const stale = new Set<string>();
    let sequence = 0;
    let running = 0;
    let names: Promise<readonly string[] | null> | null = null;
    let disposed = false;

    const put = (chapter: string, count: WordCount | null): void => {
        const before = latest.get(chapter);
        if (count === null) {
            if (!latest.delete(chapter)) return;
        } else {
            latest.set(chapter, count);
            if (before !== undefined && before.kind === count.kind && (count.kind !== "ready" || before.kind !== "ready" || before.words === count.words)) return;
        }
        dirty = true;
        if (cooling === null) publish();
    };

    const publish = (): void => {
        if (!dirty) return;
        dirty = false;
        counts.value = new Map(latest);
        cooling = after(() => {
            cooling = null;
            publish();
        }, PUBLISH_INTERVAL_MS);
    };

    const directory = (): Promise<readonly string[] | null> => {
        if (names === null) {
            const listing = listBinder(options.files).then((listed) => {
                // 没列出来的不缓存：下一次读再试。
                if (listed === null && names === listing) names = null;
                return listed;
            });
            names = listing;
        }
        return names;
    };

    const load = async (chapter: string): Promise<WordCount> => {
        const cached = names;
        let name = chapterFileName(await directory() ?? [], chapter);
        // 这次用的是早先列的目录：它可能比章表旧（刚建的章）。几章同时发现时，重列的那一次大家共用。
        if (name === undefined && cached !== null) {
            if (names === cached) names = null;
            name = chapterFileName(await directory() ?? [], chapter);
        }
        if (name === undefined) return {kind: "unavailable"};
        const read = await options.files.read(binderAddress(name));
        return read.ok ? {kind: "ready", words: countWords(read.value.text, options.dialects)} : {kind: "unavailable"};
    };

    const schedule = (): void => {
        if (disposed) return;
        for (const chapter of wanted) {
            if (running >= CONCURRENCY) return;
            if (inflight.has(chapter) || (latest.has(chapter) && !stale.has(chapter))) continue;
            const ticket = ++sequence;
            inflight.set(chapter, ticket);
            stale.delete(chapter);
            running += 1;
            void load(chapter).then((count) => {
                running -= 1;
                if (!disposed && inflight.get(chapter) === ticket) {
                    inflight.delete(chapter);
                    put(chapter, count);
                }
                schedule();
            });
        }
    };

    /**
     * 这一章的文件变了：在看的重读（旧值先留着），没在看的丢掉缓存，下次看到再读。外部新建的文件也只报 `changed`（路径现在
     * 存在，见 Files 合同的变更消息），所以没读到过字数的章变了，目录列表也作废：新文件可能就是它。
     */
    const touch = (chapter: string): void => {
        if (latest.get(chapter)?.kind !== "ready") names = null;
        inflight.delete(chapter);
        if (wanted.has(chapter)) {
            stale.add(chapter);
        } else {
            stale.delete(chapter);
            put(chapter, null);
        }
    };

    /** 目录结构变了（增删改名）或可能漏了事件：目录列表作废，读不出来的再试，读到的核对一遍。 */
    const touchAll = (): void => {
        names = null;
        for (const [chapter, count] of [...latest]) {
            if (count.kind === "unavailable") {
                if (wanted.has(chapter)) stale.add(chapter);
                else put(chapter, null);
            } else touch(chapter);
        }
        for (const chapter of inflight.keys()) touch(chapter);
    };

    const onChange = (message: WatchMessage): void => {
        if (message.kind === "resync") {
            touchAll();
        } else if (message.kind === "batch") {
            let structural = false;
            const changed = new Set<string>();
            for (const event of message.events) {
                const entry = binderEntry(event.path);
                const from = event.type === "renamed" ? binderEntry(event.from) : null;
                if (entry === null && from === null) continue;
                if (event.type === "changed" && entry !== null && entry !== "") {
                    const chapter = chapterOfFile(entry);
                    if (chapter !== null) changed.add(chapter);
                    // 外部新建、挪动的子文件夹只报“变了”，里面可能有章节文件。
                    else if (!entry.endsWith(".md") && !entry.endsWith(".xml")) structural = true;
                } else {
                    structural = true;
                }
            }
            if (structural) touchAll();
            else for (const chapter of changed) touch(chapter);
        } else return;
        schedule();
    };
    const unwatch = options.files.watch({kind: "local", scheme: "project"}, onChange);

    return {
        counts,
        want(chapters, owner = "") {
            if (chapters.length === 0) wantedBy.delete(owner);
            else wantedBy.set(owner, chapters);
            wanted = new Set([...wantedBy.values()].flat());
            schedule();
        },
        retry() {
            names = null;
            for (const [chapter, count] of [...latest]) {
                if (count.kind !== "unavailable") continue;
                if (wanted.has(chapter)) stale.add(chapter);
                else put(chapter, null);
            }
            schedule();
        },
        dispose() {
            disposed = true;
            cooling?.();
            cooling = null;
            unwatch();
        },
    };
}
