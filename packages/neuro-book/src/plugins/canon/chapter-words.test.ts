/**
 * “章节”视图的字数（组件文档 `web/components/chapters/ChaptersView.md` 的“字数”）：真实 Files 场地上，只读看得见的章、读到的缓存、
 * 文件变了再读、读不出来的写占位而不报错。文件服务用真实的（真实磁盘与变更订阅），只在外面套一层记录读过哪些地址。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {watch} from "vue";

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {BATCH_DELAY_MS} from "nbook/plugins/files/backend/changes";
import type {FilesService} from "nbook/plugins/files/shared/contracts";
import {files, filesScene} from "nbook/plugins/files/testing/scene";
import type {Layout, Scene} from "nbook/plugins/files/testing/scene";

import {createChapterWords} from "./web/chapter-words";
import type {ChapterWords} from "./web/chapter-words";

let tmp = "";
let counter = 0;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "chapter-words");
});

afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const TEXT_ONE = "第一章的正文，一共有这么些字。";
const TEXT_TWO = "Second chapter has five words.";
const WORDS_TWO = 5;
const chapterFile = (id: number, name: string): string => `manuscripts.binder/${String(id).padStart(5, "0")}-${name}.md`;

interface Setup {
    readonly scene: Scene;
    readonly words: ChapterWords;
    /** 读过的正文文件地址，按先后。 */
    readonly reads: string[];
    /** 同一时刻在读的文件数的最大值。 */
    readonly peak: () => number;
    /** 变更订阅就绪（提供方推了 `ready`）：在这之前改的文件不会有事件。 */
    readonly listening: Promise<void>;
}

async function setup(project: Layout): Promise<Setup> {
    counter += 1;
    const scene = await filesScene(join(tmp, `case-${String(counter)}`), {project});
    const real = files(scene.window);
    const reads: string[] = [];
    let open = 0;
    let peak = 0;
    let listen: () => void = () => undefined;
    const listening = new Promise<void>((resolve) => {
        listen = resolve;
    });
    const counted: Pick<FilesService, "list" | "read" | "watch"> = {
        list: (address, options) => real.list(address, options),
        watch: (unit, listener) => real.watch(unit, (message) => {
            if (message.kind === "ready") listen();
            listener(message);
        }),
        read: async (address, options) => {
            reads.push(address);
            open += 1;
            peak = Math.max(peak, open);
            try {
                return await real.read(address, options);
            } finally {
                open -= 1;
            }
        },
    };
    const words = createChapterWords({files: counted, dialects: BUILTIN_DIALECT_TABLE});
    closers.push(async () => {
        words.dispose();
        await scene.world.close();
        await rm(scene.root, {recursive: true, force: true});
    });
    return {scene, words, reads, peak: () => peak, listening};
}

/** 等某一章的字数读到。 */
const ready = (words: ChapterWords, chapter: string) => waitUntil(`第 ${chapter} 章读到字数`, () => {
    const count = words.counts.value.get(chapter);
    return count?.kind === "ready" ? count.words : null;
});

describe("字数按需读取", () => {
    it("只读 want 里的章，数的是正文的字数", async () => {
        const {words, reads} = await setup({[chapterFile(1, "入学")]: TEXT_ONE, [chapterFile(2, "打工")]: TEXT_TWO, [chapterFile(3, "回家")]: "第三章"});
        words.want(["1", "2"]);
        expect(await ready(words, "1")).toBe(countWords(TEXT_ONE, BUILTIN_DIALECT_TABLE));
        expect(await ready(words, "2")).toBe(WORDS_TWO);
        expect(words.counts.value.has("3")).toBe(false);
        expect(reads.sort()).toEqual(["project://manuscripts.binder/00001-入学.md", "project://manuscripts.binder/00002-打工.md"]);
    });

    it("读到的缓存着：再次看到同一章不重读，滚进新的章只读新的", async () => {
        const {words, reads} = await setup({[chapterFile(1, "入学")]: TEXT_ONE, [chapterFile(2, "打工")]: TEXT_TWO});
        words.want(["1"]);
        await ready(words, "1");
        words.want(["2"]);
        await ready(words, "2");
        words.want(["1", "2"]);
        expect(reads).toHaveLength(2);
        expect(words.counts.value.get("1")).toMatchObject({kind: "ready"});
    });

    it("两个调用方各要各的：一方换掉或撤掉自己的，另一方要的照读，文件变了也照样更新", async () => {
        const {scene, words, reads, listening} = await setup({[chapterFile(1, "入学")]: TEXT_ONE, [chapterFile(2, "打工")]: TEXT_ONE});
        words.want(["1"]);
        words.want(["1", "2"], "nbook.plot");
        words.want([]);
        await ready(words, "2");
        await ready(words, "1");
        expect(reads).toHaveLength(2);
        await listening;
        await writeFile(join(scene.project, chapterFile(1, "入学")), TEXT_TWO);
        await waitUntil("字数更新", () => {
            scene.world.clock.advance(BATCH_DELAY_MS);
            const count = words.counts.value.get("1");
            return count?.kind === "ready" && count.words === WORDS_TWO;
        });
    });

    it("一次带进很多章时，同时在读的文件不超过四个", async () => {
        const layout: Record<string, string> = {};
        const ids: string[] = [];
        for (let id = 1; id <= 12; id += 1) {
            layout[chapterFile(id, `章${String(id)}`)] = TEXT_ONE;
            ids.push(String(id));
        }
        const {words, reads, peak} = await setup(layout);
        words.want(ids);
        await waitUntil("十二章都读到", () => words.counts.value.size === 12);
        expect(reads).toHaveLength(12);
        expect(peak()).toBeGreaterThan(1);
        expect(peak()).toBeLessThanOrEqual(4);
    });
});

describe("文件变了", () => {
    it("看得见的章保存后字数跟着变", async () => {
        const {scene, words, listening} = await setup({[chapterFile(1, "入学")]: TEXT_ONE});
        words.want(["1"]);
        await ready(words, "1");
        await listening;
        await writeFile(join(scene.project, chapterFile(1, "入学")), TEXT_TWO);
        await waitUntil("字数更新", () => {
            scene.world.clock.advance(BATCH_DELAY_MS);
            const count = words.counts.value.get("1");
            return count?.kind === "ready" && count.words === WORDS_TWO;
        });
    });

    it("没在看的章变了丢掉缓存，再看到时读新的", async () => {
        const {scene, words, reads, listening} = await setup({[chapterFile(1, "入学")]: TEXT_ONE, [chapterFile(2, "打工")]: TEXT_TWO});
        words.want(["1", "2"]);
        await ready(words, "1");
        await ready(words, "2");
        await listening;
        words.want(["2"]);
        await writeFile(join(scene.project, chapterFile(1, "入学")), "改");
        await waitUntil("缓存丢掉", () => {
            scene.world.clock.advance(BATCH_DELAY_MS);
            return !words.counts.value.has("1");
        });
        expect(reads).toHaveLength(2);
        words.want(["1", "2"]);
        expect(await ready(words, "1")).toBe(1);
    });
});

describe("目录变了", () => {
    it("列过一遍以后才有的章：再要它时重新列，不先说读不出来", async () => {
        const {scene, words} = await setup({[chapterFile(1, "入学")]: TEXT_ONE});
        words.want(["1"]);
        await ready(words, "1");
        const seen: string[] = [];
        const stop = watch(words.counts, (counts) => seen.push(counts.get("2")?.kind ?? "none"), {flush: "sync"});
        // 时钟不走，变化事件还没送到：新建一章时目录先回来，文件的事件在后面。
        await writeFile(join(scene.project, chapterFile(2, "新的一章")), "");
        words.want(["1", "2"]);
        expect(await ready(words, "2")).toBe(0);
        stop();
        expect(seen).not.toContain("unavailable");
    });

    it("子文件夹里的章也数", async () => {
        const {words, reads} = await setup({"manuscripts.binder/第二卷/00003-远行.md": TEXT_TWO});
        words.want(["3"]);
        expect(await ready(words, "3")).toBe(WORDS_TWO);
        expect(reads).toEqual(["project://manuscripts.binder/第二卷/00003-远行.md"]);
    });
});

describe("读不出来", () => {
    it("没有这一章的文件时是 unavailable，文件出现后补上", async () => {
        const {scene, words, listening} = await setup({[chapterFile(1, "入学")]: TEXT_ONE});
        words.want(["7"]);
        await waitUntil("标为读不出来", () => words.counts.value.get("7")?.kind === "unavailable");
        await listening;
        await writeFile(join(scene.project, chapterFile(7, "补写")), TEXT_TWO);
        await waitUntil("补上字数", () => {
            scene.world.clock.advance(BATCH_DELAY_MS);
            return words.counts.value.get("7")?.kind === "ready";
        });
        expect(words.counts.value.get("7")).toEqual({kind: "ready", words: WORDS_TWO});
    });

    it("活页夹目录不存在也只是 unavailable；retry 把读不出来的再试一次", async () => {
        const {scene, words} = await setup({"other.md": "x"});
        words.want(["1"]);
        await waitUntil("标为读不出来", () => words.counts.value.get("1")?.kind === "unavailable");
        await writeFile(join(scene.project, "other.md"), "y");
        words.retry();
        // 目录仍然没有：再试的结果还是 unavailable，不抛错。
        await waitUntil("再试后仍是读不出来", () => words.counts.value.get("1")?.kind === "unavailable");
    });
});

describe("合批交出", () => {
    /** 只有目录与正文的文件服务与手动的计时：这里数交出几次，文件服务的行为在上面用真实的测。 */
    function manual(count: number, hold = false) {
        let run: (() => void) | null = null;
        const reads: string[] = [];
        const held: Array<() => void> = [];
        const names = Array.from({length: count}, (_, at) => chapterFile(at + 1, "章").split("/")[1]!);
        const words = createChapterWords({
            dialects: BUILTIN_DIALECT_TABLE,
            after: (callback) => {
                run = callback;
                return () => (run = null);
            },
            files: {
                list: () => Promise.resolve({ok: true, value: {folder: "binder", contentRoot: null, entries: names.map((name) => ({name, kind: "file" as const}))}}),
                read: async (address) => {
                    reads.push(address);
                    if (hold) await new Promise<void>((resolve) => held.push(resolve));
                    return {ok: true, value: {text: "字".repeat(Number(/(\d{5})-/u.exec(address)![1]))}} as Awaited<ReturnType<FilesService["read"]>>;
                },
                watch: () => () => undefined,
            },
        });
        let published = 0;
        const stop = watch(words.counts, () => (published += 1), {flush: "sync"});
        closers.push(async () => {
            stop();
            words.dispose();
        });
        return {
            words, reads,
            published: () => published,
            waiting: () => run !== null,
            /** 间隔到了。 */
            elapse: () => {
                const due = run;
                run = null;
                due?.();
            },
            release: () => held.splice(0).forEach((resolve) => resolve()),
        };
    }

    it("500 章接连读到：第一章立刻交出，其余攒到间隔到了一次交出；还没交出的不会再读一遍", async () => {
        const ids = Array.from({length: 500}, (_, at) => String(at + 1));
        const {words, reads, published, elapse, waiting} = manual(500);
        words.want(ids);
        await waitUntil("都读过了", () => reads.length === 500);
        await waitUntil("第一章交出", () => published() === 1);
        expect(words.counts.value.size).toBe(1);
        words.want([...ids].reverse());
        // 最后几章的结果还在微任务里：间隔到一次交一批，攒齐为止。
        await waitUntil("全部交出", () => {
            elapse();
            return words.counts.value.size === 500;
        });
        expect(reads).toHaveLength(500);
        expect(published()).toBeLessThanOrEqual(4);
        expect(words.counts.value.get("321")).toEqual({kind: "ready", words: 321});
        elapse();
        expect(waiting()).toBe(false);
    });

    it("停掉以后撤掉计时，途中读到的不再写回；另一部作品的字数不受影响", async () => {
        const old = manual(3, true);
        old.words.want(["1", "2", "3"]);
        await waitUntil("旧作品在读", () => old.reads.length === 3);
        old.words.dispose();
        old.release();
        const next = manual(1);
        next.words.want(["1"]);
        await waitUntil("新作品读到", () => next.words.counts.value.size === 1);
        expect(old.published()).toBe(0);
        expect(next.waiting()).toBe(true);
        next.words.dispose();
        expect(next.waiting()).toBe(false);
    });
});

describe("dispose", () => {
    it("之后文件变了不再读", async () => {
        const {scene, words, reads, listening} = await setup({[chapterFile(1, "入学")]: TEXT_ONE});
        words.want(["1"]);
        await ready(words, "1");
        await listening;
        // 另一个订阅者收到这次变化，说明事件已经送到过窗口；释放了的字数服务不会因此去读文件。订阅要在写文件之前就绪。
        let subscribed = false;
        let delivered = false;
        const stop = files(scene.window).watch({kind: "local", scheme: "project"}, (message) => {
            if (message.kind === "ready") subscribed = true;
            if (message.kind === "batch") delivered = true;
        });
        await waitUntil("另一个订阅就绪", () => subscribed);
        words.dispose();
        await writeFile(join(scene.project, chapterFile(1, "入学")), TEXT_TWO);
        await waitUntil("变化送到窗口", () => {
            scene.world.clock.advance(BATCH_DELAY_MS);
            return delivered;
        });
        stop();
        // 要读的话请求在几轮微任务内就发出了。
        for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
        expect(reads).toHaveLength(1);
    });
});
