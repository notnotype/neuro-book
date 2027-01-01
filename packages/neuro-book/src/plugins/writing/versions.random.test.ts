/**
 * 多版本写作与换版的固定种子随机测试（docs/specs/writing/pipeline.md 验收场景 18）：写、停、另写、用、换、点头、接到后面、撤回、作者在各处
 * 改字、改章名、重启、写不进去、断电、两个窗口同时换，随机穿插。
 *
 * 作者的字由测试自己记账：正文是一份段落的清单，每一段由几截拼成，每一截记着是作者写的还是哪一版稿写的，磁盘上的文件由它画出来。
 * 被测代码怎么定位、怎么比较一概不用，断言只拿这本账和磁盘、返回值对：
 * 1. 没问就换的，作者的字一截不少，盘上正好是账上把那一版换掉的样子；
 * 2. 先问的，盘上一字未动；作者写在要删那段里的每一截，都在交出来给他看的原话里；
 * 3. 点头以后，少掉的正好是给他看过的那一段；
 * 4. 没换成的，盘上一字未动；
 * 5. 稿没被动过的，不许推说找不到。
 */

import {afterAll, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {streamed} from "nbook/plugins/workflow/testing/model";

import type {CommitDraftInput} from "./shared/contracts";
import {splitChapter} from "./shared/landing";
import {streamingHang, versionScene} from "./testing/versions";

/** `NB_VERSIONS_SEED` 重放一局；`NB_VERSIONS_GAMES` 与 `NB_VERSIONS_FIRST` 临时放大种子网。 */
const GAMES = Number(process.env["NB_VERSIONS_GAMES"] ?? 16);
const FIRST = Number(process.env["NB_VERSIONS_FIRST"] ?? 1);
const STEPS = 26;
const HEAD = "---\ntitle: 旧信浮现\n---\n\n";
const ID = "1";

function rng(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state + 0x6d2b79f5) >>> 0;
        let v = Math.imul(state ^ (state >>> 15), 1 | state);
        v = (v + Math.imul(v ^ (v >>> 7), 61 | v)) ^ v;
        return ((v ^ (v >>> 14)) >>> 0) / 4_294_967_296;
    };
}

/** 短句、对白、标题、列表、引用、注音都有；几版稿与作者会用到同样的话。 */
const COMMON = ["雨下了一整夜。", "她没有回头。", "“你走吧。”他说。", "“嗯。”", "## 夜路", "- 一把旧钥匙", "> 信上只有一行字。", "{漢字|かんじ}写在页脚。", "灯忽然灭了，走廊里一点声音也没有。"];
const SCENERY = "风云雷电霜雪雾露江河湖海松柏桃李门窗桥井灯船楼巷";

/** 一版稿写进正文一次；同一版撤回、接到后面以后可能又写进去一次，各算各的。 */
interface Print {
    readonly version: Version;
    /** 落进哪一组。 */
    readonly group: number;
}
/** 一截字：`by` 是哪一次写进来的稿，作者写的是 null。 */
interface Piece {
    readonly text: string;
    readonly by: Print | null;
}
type Paragraph = readonly Piece[];
interface Page {
    readonly paragraphs: readonly Paragraph[];
    /** 此刻用着的那一版：没用、撤回了的为 null。 */
    readonly active: Version | null;
}
interface Version {
    readonly run: string;
    readonly snapshotId: string;
    readonly paragraphs: readonly string[];
    /** 哪几版互相换：照着写、再写一版的同一组；另接在后面的自成一组，别的组的版换不到它头上。 */
    group: number;
}

const textOf = (paragraph: Paragraph): string => paragraph.map((piece) => piece.text).join("");
const draw = (page: Page): string => `${HEAD}${page.paragraphs.length === 0 ? "" : `${page.paragraphs.map(textOf).join("\n\n")}\n`}`;
const countOf = (text: string, part: string): number => text.split(part).length - 1;

const stats = {writes: 0, cut: 0, silent: 0, asked: 0, confirmed: 0, stale: 0, refused: 0, appended: 0, undone: 0, faults: 0, raced: 0, insideAuthored: 0};
let tmpRoot = "";

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("nbook-writing", "versions-random");
});
afterAll(async () => {
    await rm(tmpRoot, {recursive: true, force: true});
});

async function runGame(seed: number, dir: string): Promise<void> {
    const next = rng(seed);
    const roll = (n: number): number => Math.floor(next() * n);
    const pick = <T>(list: readonly T[]): T => list[roll(list.length)]!;
    const scene = await versionScene(dir);
    const {disk, workflow, host, clock} = scene;
    let pipeline = scene.pipeline;
    let path = "manuscripts.binder/00001-初稿.md";
    let serial = 0;

    const author = (text: string): Paragraph => [{text, by: null}];
    const scribble = (): string => `作者记${String(seed)}之${String(++serial)}：她把第${String(serial)}本账合上了。`;
    // 开局：空章、作者写过几段、作者写过的话和稿里常用的一样。
    let page: Page = {paragraphs: pick([[], [author("作者原章甲：河水很浅。"), author("作者原章乙：船还没来。")], [author(pick(COMMON)), author("作者原章丙：钟停了。")]]), active: null};
    const past: Page[] = [];
    const versions: Version[] = [];
    /** 章里原本有正文时，有的局照“换掉整章”开写。 */
    const placement = roll(4) === 0 ? undefined : "append" as const;

    const at = (label: string): string => `种子 ${String(seed)} ${label}`;
    const sync = async (): Promise<void> => await disk.writeRaw(path, draw(page));
    const turn = async (to: Page): Promise<void> => {
        past.push(page);
        page = to;
        await sync();
    };
    interface Segment {readonly version: Version; readonly group: number; readonly from: number; readonly to: number; readonly clean: boolean}
    /** 账上此刻有哪几版的字，各从哪段到哪段；`clean` 是每一段都原样挨着、里面没有作者的字。接到后面过的，两版会同时在。 */
    const segments = (of: Page): Segment[] => [...new Set(of.paragraphs.flat().flatMap(({by}) => (by === null ? [] : [by])))].map((print) => {
        const {version} = print;
        const mine = of.paragraphs.flatMap((paragraph, index) => (paragraph.some((piece) => piece.by === print) ? [index] : []));
        const [from, to] = [mine[0]!, mine.at(-1)!];
        const inside = of.paragraphs.slice(from, to + 1);
        return {version, group: print.group, from, to, clean: inside.every((paragraph) => paragraph.every((piece) => piece.by === print)) && inside.map(textOf).join("\n") === version.paragraphs.join("\n")};
    });
    /** 每一版先后落进过哪几组：同一版落进过两组、又撤回到头一次，此刻算哪一组两种说法都对。 */
    const groupsOf = new Map<Version, Set<number>>();
    const unclear = (version: Version): boolean => (groupsOf.get(version)?.size ?? 0) > 1;
    const join = (target: Version, group: number): Version => {
        groupsOf.set(target, (groupsOf.get(target) ?? new Set()).add(group));
        return Object.assign(target, {group});
    };
    /** 换进哪一段，就归那一段的组；那一段算哪一组说不死的，另记一组，少查一条也不查错。 */
    const inherit = (target: Version, {version, group}: Segment): Version => join(target, unclear(version) ? ++serial : group);
    const swap = (of: Page, {from, to}: Segment, target: Version): Page => ({paragraphs: [...of.paragraphs.slice(0, from), ...printed(target), ...of.paragraphs.slice(to + 1)], active: target});
    /** 每次写进去以后整份文件的样子。 */
    const landed = new Set<string>();
    /** 撤回过，产品还没看见撤回成了什么样：这时作者又动了旁边的字，认不出在用的是哪一版也只能由作者定，不算错。 */
    let returned = false;
    const blind = (): boolean => returned && !landed.has(draw(page));
    /**
     * 作者照着稿里的一句又抄了一遍，恰好把整版拼回一字不差：长到不会是碰巧的，分不出哪句是谁的，也算这一版。短的只在里面
     * 一个字都不是作者写的（删剩的几段正好是另一版），或整份文件和当初写进去以后一字不差时算。
     */
    const rebuilt = (of: Page): Segment[] => versions.flatMap((version) => of.paragraphs.flatMap((_, from) => {
        const to = from + version.paragraphs.length - 1;
        const inside = of.paragraphs.slice(from, to + 1);
        const sure = version.paragraphs.join("").length >= 40 || landed.has(draw(of)) || inside.every((paragraph) => paragraph.every((piece) => piece.by !== null));
        return sure && inside.map(textOf).join("\n") === version.paragraphs.join("\n") ? [{version, group: version.group, from, to, clean: true}] : [];
    }));
    const fitting = (after: string, target: Version): Segment[] => [...segments(page).filter((segment) => segment.clean), ...rebuilt(page)].filter((segment) => draw(swap(page, segment, target)) === after);
    /** 没问就换成的：一定正好是账上某一版没被动过的那一段换掉了。 */
    const silently = (after: string, target: Version, label: string): void => {
        const fits = fitting(after, target);
        expect(fits.length, `${label}：换掉的不是一段没动过的稿\n${ledger()}\n换之后：${JSON.stringify(after)}`).toBeGreaterThan(0);
        past.push(page);
        page = swap(page, fits[0]!, inherit(target, fits[0]!));
    };
    const ledger = (): string => `各版：${JSON.stringify(versions.map((version) => version.paragraphs))}\n账：${JSON.stringify(page.paragraphs.map((paragraph) => paragraph.map((piece) => `${piece.by === null ? "作者" : String(versions.indexOf(piece.by.version) + 1)}:${piece.text}`)))}`;
    /** 只有一版在，也没被动过，长到不会和别处的话混。 */
    const alone = (of: Page): Segment | null => {
        const [only, ...rest] = segments(of);
        const text = only?.version.paragraphs.join("\n\n") ?? "";
        return only !== undefined && rest.length === 0 && only.clean && text.length >= 60 && countOf(draw(of), text) === 1 ? only : null;
    };
    const printed = (version: Version): Paragraph[] => {
        const by: Print = {version, group: version.group};
        return version.paragraphs.map((text) => [{text, by}]);
    };

    const write = async (cut: boolean): Promise<void> => {
        clock.advance(1000);
        const paragraphs = Array.from({length: 1 + roll(5)}, (_, index) => (roll(3) === 0 ? pick(COMMON) : `版本${String(versions.length + 1)}之${String(index)}：${pick([...SCENERY])}色漫过${pick([...SCENERY])}边，谁也没有先开口。`));
        // 照着改的一版常常留着原来的头尾。
        const model = versions.length > 0 && roll(3) === 0 ? pick(versions) : undefined;
        if (model !== undefined) {
            paragraphs.unshift(model.paragraphs[0]!);
            if (roll(2) === 0) paragraphs.push(model.paragraphs.at(-1)!);
        }
        // 挨着的列表、引用落盘时中间不空行，账上一段就不是一段了：隔开。
        for (let index = paragraphs.length - 1; index > 0; index -= 1) if (/^[->]/u.test(paragraphs[index]!) && /^[->]/u.test(paragraphs[index - 1]!)) paragraphs.splice(index, 0, `隔开${String(index)}。`);
        const draft = paragraphs.join("\n\n");
        const pushed = Promise.withResolvers<void>();
        host.model.queue(cut ? streamingHang(draft, pushed.resolve) : streamed([draft]));
        const runs = await workflow.list("P");
        const stuck = runs.ok ? runs.value.find((run) => ["paused", "failed", "interrupted"].includes(run.state)) : undefined;
        const before = await disk.readRaw(path);
        const mate = model ?? page.active ?? versions[0];
        const started = await pipeline.start({
            project: "P", requestId: `r${String(++serial)}`, chapterId: ID, chapterPath: path, outline: "细纲", targetWords: 1000, placement,
            ...(stuck === undefined ? {} : {supersede: stuck.run}),
            ...(model !== undefined ? {revises: {run: model.run, snapshotId: model.snapshotId}, instruction: "照这版改"} : mate === undefined ? {} : {alternativeOf: {run: mate.run}}),
        });
        if (!started.ok) throw new Error(at(started.detail));
        const {run} = started.value;
        if (cut) {
            await pushed.promise;
            await workflow.stop(run);
        }
        const done = await workflow.settled(run, new AbortController().signal);
        if (!done.ok) throw new Error(at(done.detail));
        const snapshot = done.value.snapshots.findLast((item) => item.gatePassed);
        // 太短又来回是同样几句的过不了硬门，这一次当没写。
        if (snapshot === undefined) return;
        versions.push({run, snapshotId: snapshot.snapshotId, paragraphs, group: mate?.group ?? ++serial});
        stats[cut ? "cut" : "writes"] += 1;
        expect(await disk.readRaw(path), at("写稿不动正文")).toBe(before);
    };

    /** 收下、换、点头、接到后面，逐条对账。 */
    const commit = async (target: Version, mode: "adopt" | "switch" | "append"): Promise<void> => {
        clock.advance(1000);
        const label = at(`${mode} 第 ${String(versions.indexOf(target) + 1)} 版`);
        const before = await disk.readRaw(path);
        expect(before, label).toBe(draw(page));
        const send = async (extra: Partial<CommitDraftInput> = {}) => await pipeline.commitDraft({project: "P", runId: target.run, chapterId: ID, chapterPath: path, snapshotId: target.snapshotId, mode, expectedBaselineHash: await disk.hashOf(path), ...extra});
        let result = await send();
        let shown: string | null = null;
        if (!result.ok && result.code === "draft-edited") {
            stats.asked += 1;
            const {span} = result;
            if (span === undefined) throw new Error(`${label}：要问却没交出要删的原话`);
            expect(await disk.readRaw(path), `${label}：问的时候动了盘`).toBe(before);
            expect(before, `${label}：要删的不是正文里的原话`).toContain(span.removed);
            // 作者写在这一段里的每一截都给他看到。和稿里一字不差的话分不出是谁写的，多出来的几遍才算他的。
            const [from, to] = [before.indexOf(span.removed), before.indexOf(span.removed) + span.removed.length];
            const drafts = versions.map((version) => version.paragraphs.join("\n"));
            let offset = HEAD.length;
            const inside = page.paragraphs.flatMap((paragraph) => {
                const pieces = paragraph.map((piece) => ({...piece, start: offset, end: (offset += piece.text.length)}));
                offset += 2;
                return pieces.filter((piece) => piece.start < to && piece.end > from);
            });
            // 一截里可能有好几句，和稿里一样的那几句不算，其余的一句不能少。
            const sentences = inside.flatMap(({text, by}) => (by === null ? text.match(/[^。]+。?[”]?/gu) ?? [] : [])).map((sentence) => sentence.trim()).filter((sentence) => sentence !== "");
            for (const sentence of sentences) {
                if (!span.whole && countOf(span.removed, sentence) <= Math.max(...drafts.map((draft) => countOf(draft, sentence)))) continue;
                stats.insideAuthored += 1;
                expect(span.authored.some((part) => part.includes(sentence)), `${label}：没给作者看他写的“${sentence}”；给看的是 ${JSON.stringify(span.authored)}`).toBe(true);
            }
            const choice = roll(5);
            if (choice === 0) return;
            if (choice === 1) {
                // 点头之前那一段又变了。
                const changed = before.replace(span.removed, `${span.removed}作者又补了一句。`);
                await disk.writeRaw(path, changed);
                result = await send({confirmed: span.fingerprint});
                const stillThere = (await disk.readRaw(path)).includes("作者又补了一句。");
                expect(stillThere, `${label}：点头以后多出来的字没了`).toBe(true);
                stats.stale += 1;
                await sync();
                return;
            }
            shown = span.removed;
            result = await send({confirmed: span.fingerprint});
            expect(result.ok, `${label}：点了头却没换成 ${result.ok ? "" : result.code}`).toBe(true);
            stats.confirmed += 1;
        }
        const after = await disk.readRaw(path);
        if (result.ok) {
            landed.add(after);
            returned = false;
        }
        if (!result.ok) {
            stats.refused += 1;
            expect(after, `${label}：没换成却动了盘`).toBe(before);
            const only = alone(page);
            if (mode === "switch" && !blind() && only !== null && only.version === page.active && only.group === target.group && !unclear(only.version) && result.code !== "already-there") throw new Error(`${label}：稿没动过却说换不了（${result.code}）\n${ledger()}`);
            if (mode === "append") throw new Error(`${label}：接到后面不该不成（${result.code}）`);
            return;
        }
        expect(result.value.runId, label).toBe(target.run);
        if (after === before) {
            expect(countOf(before, target.paragraphs.join("\n")) + countOf(before.replaceAll("\n\n", "\n"), target.paragraphs.join("\n")), `${label}：什么都没换却说成了`).toBeGreaterThan(0);
            return;
        }
        if (mode === "append") join(target, ++serial);
        else if (after === draw({paragraphs: [...page.paragraphs, ...printed(target)], active: target})) join(target, target.group);
        const appended: Page = {paragraphs: [...page.paragraphs, ...printed(target)], active: target};
        const fresh = after === draw(appended);
        if (mode === "append" || (mode === "adopt" && fresh)) {
            expect(after, `${label}：该接在后面`).toBe(draw(appended));
            stats.appended += 1;
            past.push(page);
            page = appended;
            return;
        }
        if (shown !== null) {
            // 少掉的正好是给他看过的那一段，别处一个字没动。
            const part = shown;
            // 同样的话不止一处时，哪一处有稿写的字就该少哪一处，不能换掉作者自己抄的那一句。
            const places: number[] = [];
            for (let found = before.indexOf(part); found !== -1; found = before.indexOf(part, found + 1)) places.push(found);
            const pos = places.find((place) => before.slice(0, place) + target.paragraphs.join("\n\n") + before.slice(place + part.length) === after) ?? -1;
            expect(pos !== -1 || after === `${HEAD}${target.paragraphs.join("\n\n")}\n`, `${label}：点头以后动了别处，给他看的是 ${JSON.stringify(shown)}\n换之后：${JSON.stringify(after)}`).toBe(true);
            if (pos !== -1 && places.some((place) => draftedIn(page, place, place + part.length))) expect(draftedIn(page, pos, pos + part.length), `${label}：换掉的是作者自己抄的那一处\n${ledger()}`).toBe(true);
            past.push(page);
            // 几段稿都在场时，账上说不出换的是哪一段的组，也另记一组。
            const [inUse, ...others] = segments(page);
            if (inUse !== undefined) inherit(target, others.length === 0 ? inUse : {...inUse, group: ++serial});
            page = shown === page.paragraphs.map(textOf).join("\n\n") + "\n" ? {paragraphs: printed(target), active: target} : carve(page, pos, pos + shown.length, target);
            expect(after, `${label}：账和盘对不上`).toBe(draw(page));
            return;
        }
        stats.silent += 1;
        silently(after, target, label);
    };

    /** 盘上从 `from` 到 `to` 这一截里有没有稿写的字。 */
    const draftedIn = (of: Page, from: number, to: number): boolean => {
        let offset = HEAD.length;
        for (const paragraph of of.paragraphs) {
            for (const piece of paragraph) {
                const start = offset;
                offset += piece.text.length;
                if (piece.by !== null && start < to && offset > from) return true;
            }
            offset += 2;
        }
        return false;
    };

    /** 点头换过以后重新上账：给他看过的那一截（盘上从 `from` 到 `to`）换成新一版，别的段落照旧；同一行里没删的那几个字还是他的。 */
    const carve = (before: Page, from: number, to: number, target: Version): Page => {
        const paragraphs: Paragraph[] = [];
        let offset = HEAD.length;
        let placed = false;
        for (const paragraph of before.paragraphs) {
            const [start, end] = [offset, offset + textOf(paragraph).length];
            offset = end + 2;
            if (end <= from || start >= to) {
                paragraphs.push(paragraph);
                continue;
            }
            const text = textOf(paragraph);
            const [lead, rest] = [start < from ? text.slice(0, from - start) : "", end > to ? text.slice(to - start) : ""];
            if (!placed) paragraphs.push(...printed(target));
            placed = true;
            const head = paragraphs.length - target.paragraphs.length;
            if (lead !== "") paragraphs[head] = [{text: lead, by: null}, ...paragraphs[head]!];
            if (rest !== "") paragraphs[paragraphs.length - 1] = [...paragraphs.at(-1)!, {text: rest, by: null}];
        }
        return {paragraphs, active: target};
    };

    /** 作者动手：段外、段内、和稿里一样的话、删头删尾、大改、整段删掉再自己写。 */
    const edit = async (): Promise<void> => {
        const list = [...page.paragraphs];
        const drafted = list.flatMap((paragraph, index) => (paragraph.some((piece) => piece.by !== null) ? [index] : []));
        const quote = drafted.length === 0 ? pick(COMMON) : textOf(list[pick(drafted)]!);
        const kinds: (() => void)[] = [
            () => void list.splice(roll(list.length + 1), 0, author(scribble())),
            () => void list.push(author(scribble())),
            () => void list.unshift(author(scribble())),
            () => void list.splice(roll(list.length + 1), 0, author(quote)),
            () => void list.push(author(`很多年后她又想起那句${quote}`)),
        ];
        if (drafted.length > 0) {
            const [head, tail] = [drafted[0]!, drafted.at(-1)!];
            const one = (): number => pick(drafted);
            kinds.push(
                () => void list.splice(head + 1 + roll(tail - head + 1), 0, author(scribble())),
                () => void list.splice(roll(2) === 0 ? head : tail, 1),
                () => {
                    const index = one();
                    list[index] = [...list[index]!, {text: scribble(), by: null}];
                },
                () => {
                    const index = one();
                    list[index] = [{text: scribble(), by: null}, ...list[index]!];
                },
                () => {
                    for (const index of drafted) if (roll(4) !== 0) list[index] = author(scribble());
                },
                () => {
                    for (const index of [...drafted].reverse()) list.splice(index, 1);
                    if (roll(2) === 0) list.push(author(pick(COMMON)), author(scribble()));
                },
            );
        }
        pick(kinds)();
        const left = list.some((paragraph) => paragraph.some((piece) => piece.by !== null && piece.by.version === page.active));
        await turn({paragraphs: list, active: left ? page.active : null});
    };

    const restart = async (): Promise<void> => {
        pipeline.dispose();
        pipeline = scene.makePipeline();
        await pipeline.recover("P");
    };

    try {
        await sync();
        await write(false);
        await write(false);
        for (let step = 0; step < STEPS; step += 1) {
            clock.advance(1000);
            const r = next();
            const target = pick(versions);
            if (r < 0.1 && versions.length < 7) await write(roll(4) === 0);
            else if (r < 0.42) await commit(target, page.active === null && roll(3) !== 0 ? "adopt" : roll(12) === 0 ? "append" : "switch");
            else if (r < 0.74) await edit();
            else if (r < 0.84 && past.length > 0) {
                page = past.pop()!;
                returned = true;
                await sync();
                stats.undone += 1;
            } else if (r < 0.88) {
                const moved = `${pick(["manuscripts.binder", "manuscripts.binder/卷一"])}/00001-改名${String(step)}.md`;
                await disk.renameRaw(path, moved);
                path = moved;
            } else if (r < 0.94) {
                // 写不进去、写之前断电：盘上不动，也不算用过。写完断电：重开以后照盘上的认。
                const before = await disk.readRaw(path);
                disk.fault = pick(["fail", "die-before", "die-after"] as const);
                await pipeline.commitDraft({project: "P", runId: target.run, chapterId: ID, chapterPath: path, snapshotId: target.snapshotId, mode: "switch", expectedBaselineHash: await disk.hashOf(path)}).catch(() => undefined);
                const died = disk.fault;
                disk.fault = null;
                await restart();
                const after = await disk.readRaw(path);
                if (died !== "die-after") expect(after, at("没写成却动了盘")).toBe(before);
                else if (after !== before) silently(after, target, at("断电那次"));
                stats.faults += 1;
            } else if (r < 0.98) {
                // 两个窗口看着同一份正文，同时换成两版：至多写一次。
                const other = pick(versions);
                const expectedBaselineHash = await disk.hashOf(path);
                const before = disk.writes;
                const both = await Promise.all([target, other].map(async (version) => await pipeline.commitDraft({project: "P", runId: version.run, chapterId: ID, chapterPath: path, snapshotId: version.snapshotId, mode: "switch", expectedBaselineHash})));
                expect(disk.writes - before, at("两个窗口同时换")).toBeLessThanOrEqual(1);
                if (disk.writes > before) {
                    // 账上没动的那一次也会说成（本来就在用）：盘变了的是另一个。
                    const won = [target, other].filter((_, index) => both[index]!.ok);
                    const after = await disk.readRaw(path);
                    silently(after, won.find((version) => fitting(after, version).length > 0) ?? won[0]!, at("两个窗口同时换"));
                    stats.raced += 1;
                }
                expect(await disk.readRaw(path), at("两个窗口同时换")).toBe(draw(page));
            } else await restart();

            // 窗口随时会看一眼清单：看清单不动正文，稿没动过时标的就是账上用着的那一版。
            if (roll(3) !== 0) {
                const before = await disk.readRaw(path);
                const listed = await pipeline.listVersions("P", ID, path);
                if (!listed.ok) throw new Error(at(listed.detail));
                expect(await disk.readRaw(path), at("看清单动了盘")).toBe(before);
                if (!blind()) returned = false;
                const only = alone(page);
                if (!blind() && only !== null && only.version === page.active) {
                    const shown = listed.value.find((item) => item.runId === only.version.run);
                    expect(shown, at(`第 ${String(step)} 步：在用的没标出来\n${ledger()}`)).toMatchObject({active: true, editedInChapter: false});
                    // 稿纸照它藏起在用的那一段：正好是这一版的字，不多一个作者的。
                    const {start, text} = shown!.inProse!;
                    expect(splitChapter(before).body.slice(start, start + text.length), at("在用的那一段说错了地方")).toBe(text);
                    expect(text.replace(/\s+/gu, ""), at("在用的那一段不是这一版的字")).toBe(only.version.paragraphs.join("").replace(/\s+/gu, ""));
                }
            }
        }
    } finally {
        pipeline.dispose();
        await scene.close();
    }
}

describe("换版不丢作者的字（固定种子随机测试，场景 18）", () => {
    const single = process.env["NB_VERSIONS_SEED"];
    const seeds = single !== undefined ? [Number(single)] : Array.from({length: GAMES}, (_, index) => FIRST + index);
    for (const seed of seeds) {
        test(`种子 ${String(seed)}`, async () => {
            await runGame(seed, join(tmpRoot, `game-${String(seed)}`));
        }, 30_000);
    }
    if (single === undefined) {
        test("该碰到的情形都碰到过", () => {
            expect(Object.entries(stats).filter(([, count]) => count === 0)).toEqual([]);
        });
    }
});
