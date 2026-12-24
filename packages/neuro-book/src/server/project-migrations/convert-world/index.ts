/**
 * 把一部作品的世界日志从格式 2 换成格式 3（docs/specs/canon/conversion.md）。作为第 1 条作品迁移由 `../0001-world-log-v3.ts` 调用。
 */

import {existsSync} from "node:fs";
import {join} from "node:path";

import {holdLock} from "@notnotype/nb-file-lock";
import type {HeldLock} from "@notnotype/nb-file-lock";
import type {LogFiles} from "@notnotype/nb-canon/node";

import {chapterText, chapterTitles, readBinder} from "nbook/plugins/canon/backend/binder";
import {WORLD_LOCK} from "nbook/plugins/canon/backend/world-host";
import {BINDER_DIR, BINDER_MANIFEST} from "nbook/plugins/canon/shared/binder-files";

import {ConversionBug, convertLog} from "./convert";
import type {Converted} from "./convert";
import {OldLogProblem, parseLog, segmentNames} from "./format2";
import type {OldLog} from "./format2";
import {buildReport, reportText, tooLarge} from "./report";
import type {Report} from "./report";
import {CONVERSIONS, diskFiles, KEEP, LockLost, NEXT, sha256, STAGING, WorldStore} from "./store";
import type {ConvertFiles, Segment, SwapRecord} from "./store";
import {openConverted, verifyConverted} from "./verify";

export type ConvertFailureCode = "format-unsupported" | "log-invalid" | "binder-invalid" | "world-locked" | "verify-failed" | "read-failed" | "write-failed" | "restore-failed" | "confirmation-required";

export class ConvertFailure extends Error {
    constructor(readonly code: ConvertFailureCode, message: string, readonly fields: Readonly<Record<string, unknown>> = {}) {
        super(message);
        this.name = "ConvertFailure";
    }
}

export interface ConvertOptions {
    readonly dryRun?: boolean;
    /** 作者已经知道有几次改动转换后不能再整次还原，照样转换；不给时遇到这种改动就停下，什么也不写。 */
    readonly acceptUnrevertable?: boolean;
    /** 第一次改动世界目录之前等它完成；它抛出的错原样往外抛，世界没有改动。试运行不调用。 */
    readonly beforeWrite?: () => Promise<void>;
    readonly files?: ConvertFiles;
    readonly now?: () => Date;
}

export type ConvertResult =
    | {readonly state: "nothing-to-do"; /** 上一次换完没收尾、或换到一半停下，这次处理掉了。 */ readonly recovered: boolean; readonly log: "empty" | "current"}
    | {readonly state: "dry-run"; readonly report: Report; readonly text: string}
    | {readonly state: "converted"; readonly report: Report; readonly text: string; /** 转换目录，相对作品目录。 */ readonly directory: string; /** 换上以后没删掉的暂存文件。 */ readonly leftover: string | null};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export type WorldInspection =
    | {readonly state: "empty" | "current" | "old"}
    /** 上一次停在换上期间，或留下了暂存目录：再转换一次会收拾。 */
    | {readonly state: "unfinished"}
    | {readonly state: "unreadable"; readonly code: ConvertFailureCode; readonly detail: string};

/** 只读：世界日志要不要转换。不取锁，所以应用开着这部作品时也能看。 */
export async function inspectWorld(root: string): Promise<WorldInspection> {
    const store = new WorldStore(diskFiles, join(root, ".nbook", "world"), () => Promise.resolve("只读"));
    try {
        if (await store.hasRecord()) return {state: "unfinished"};
        const segments = await readSegments(store);
        if (segments.length === 0) return {state: "empty"};
        if ((await store.leftovers()).length > 0) return {state: "unfinished"};
        return {state: parse(segments).state};
    } catch (error) {
        if (error instanceof ConvertFailure) return {state: "unreadable", code: error.code, detail: error.message};
        return {state: "unreadable", code: "read-failed", detail: `读不出世界目录 ${store.world}：${messageOf(error)}`};
    }
}

/** 试运行时锁目录不存在：没有谁能持着锁，不为预演建目录。 */
const NO_LOCK: HeldLock = {stillHeld: () => Promise.resolve(null), release: () => Promise.resolve()};

export async function convertWorld(root: string, options: ConvertOptions = {}): Promise<ConvertResult> {
    const files = options.files ?? diskFiles;
    let lock: HeldLock | null = null;
    const store = new WorldStore(files, join(root, ".nbook", "world"), () => lock?.stillHeld() ?? Promise.resolve("还没取得锁"));
    // 没有日志的作品不建锁目录：什么也不写。
    const empty = await (async () => segmentNames(await files.list(store.log)).length === 0 && !await store.hasRecord())().catch((error: unknown) => {
        throw new ConvertFailure("read-failed", `读不出世界目录 ${store.world}，世界没有改动：${messageOf(error)}`);
    });
    if (empty) return {state: "nothing-to-do", recovered: false, log: "empty"};
    const locks = join(root, ".nbook", "locks");
    if (options.dryRun === true && !existsSync(locks) && !await store.hasRecord()) return convertHeld(root, store, NO_LOCK, options);
    try {
        // 从别处复制来的作品没有锁目录，它不随作品走。
        await files.mkdirp(locks);
    } catch (error) {
        throw new ConvertFailure("write-failed", `建不了锁目录 ${locks}，世界没有改动：${messageOf(error)}`);
    }
    const held = await holdLock(join(locks, WORLD_LOCK), () => undefined);
    if (!held.ok) throw new ConvertFailure("world-locked", held.reason === "failed" ? `取不到世界日志的锁：${held.detail}` : "世界日志正被占用；关掉正开着这部作品的 NeuroBook 再运行一次");
    lock = held.lock;
    try {
        return await convertHeld(root, store, held.lock, options);
    } finally {
        await held.lock.release();
    }
}

async function convertHeld(root: string, store: WorldStore, lock: HeldLock, options: ConvertOptions): Promise<ConvertResult> {
    const beforeWrite = async (): Promise<void> => {
        if (options.dryRun !== true) await options.beforeWrite?.();
    };
    // 问不出来时按有算：收拾它们也是改动。
    if (await store.hasRecord().catch(() => true) || await store.leftovers().then((names) => names.length > 0, () => true)) await beforeWrite();
    let recovered = await recover(store);
    // 清暂存目录只是打扫，清不掉不碍事。
    if (options.dryRun !== true) recovered = await store.sweep().catch(() => false) || recovered;
    const segments = await readSegments(store).catch((error: unknown) => {
        throw new ConvertFailure("read-failed", `读不出世界日志，世界没有改动：${messageOf(error)}`);
    });
    const log = parse(segments);
    if (log.state !== "old") return {state: "nothing-to-do", recovered, log: log.state};

    const binder = await readBinder(root);
    if (!binder.ok) throw new ConvertFailure("binder-invalid", `活页夹清单读不出来，没法定各章的先后：${binder.detail}。修好它（nbook project check 会指出位置）再运行一次`);
    // 清单在、一章也没有是作者删光了章；清单不在才用日志里记下的。
    const chapters = existsSync(join(root, BINDER_DIR, BINDER_MANIFEST)) ? binder.chapters : recordedChapters(log);
    const titles = chapterTitles(root);
    const textOf = textReader(root);
    let converted: Converted;
    try {
        converted = convertLog({log, chapters, chapterText: textOf});
    } catch (error) {
        if (error instanceof OldLogProblem) throw new ConvertFailure(error.code, error.message, {segment: error.segment, line: error.line});
        if (error instanceof ConversionBug) throw new ConvertFailure("verify-failed", `转换结果没有通过核对，世界没有改动：${error.message}`);
        throw error;
    }
    const unrevertable = options.dryRun === true || options.acceptUnrevertable === true ? [] : tooLarge(converted).flatMap(({undone, ...item}) => (undone ? [] : [item]));
    if (unrevertable.length > 0) {
        const listed = unrevertable.map(({revision, title, reason}) => `  ${revision}「${title}」：${reason}`).join("\n");
        throw new ConvertFailure("confirmation-required", `有 ${String(unrevertable.length)} 次改动转换以后不能再整次还原，因为超过了新版一次写入的上限；内容不会少，只是以后要撤掉就得逐条改：\n${listed}\n世界还没有改动。可能要还原它们的话，先在旧版 NeuroBook 里还原，再来转换；不需要就加 --yes 再运行一次`, {unrevertable});
    }
    const fresh = converted.segments.flatMap(({name, revisions}, index): Segment[] => {
        // 只有半行的末段换完是空的，不留：旧版应用还开着时，会把它当成自己刚开的空段接着写。
        if (revisions.length === 0) return [];
        return [{name, bytes: distinguishable(new TextEncoder().encode(revisions.map((revision) => `${JSON.stringify({format: 3, ...revision})}\n`).join("")), segments[index]!.bytes)}];
    });
    const check = async (from: LogFiles, dir: string): Promise<void> => {
        const revisions = await openConverted(from, dir, dir);
        const problems = typeof revisions === "string" ? [revisions] : verifyConverted(converted, revisions, textOf);
        if (problems.length > 0) throw new ConvertFailure("verify-failed", `转换结果没有通过核对，世界没有改动：${problems[0]!}`, {problems});
    };

    if (options.dryRun === true) {
        await check(inMemory(fresh), "log");
        const report = buildReport(converted, log, titles, null);
        return {state: "dry-run", report, text: reportText(report)};
    }

    const run = await store.runName(options.now?.() ?? new Date());
    const directory = join(CONVERSIONS, run);
    const record: SwapRecord = {
        schema: 1,
        backup: join(directory, "log"),
        staging: `${STAGING}${run}`,
        segments: segments.map(({name, bytes}) => {
            const after = fresh.find((segment) => segment.name === name);
            return {name, before: sha256(bytes), after: after === undefined ? null : sha256(after.bytes)};
        }),
    };
    const report = buildReport(converted, log, titles, join(".nbook", "world", directory));
    const text = reportText(report);
    await beforeWrite();
    let kept = false;
    try {
        const staging = join(store.world, record.staging);
        await store.copyInto(join(staging, KEEP, "log"), segments);
        await store.copyInto(join(staging, NEXT), fresh);
        await check(store.files, join(staging, NEXT));
        await store.write(join(staging, KEEP, "report.md"), text);
        await store.write(join(staging, KEEP, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
        // 备份写全了才出现在 `conversions/` 里：那里的每一份都是完整的。
        await store.files.mkdirp(join(store.world, CONVERSIONS));
        await store.files.rename(join(staging, KEEP), join(store.world, directory));
        kept = true;
        const lost = await lock.stillHeld();
        if (lost !== null) throw new ConvertFailure("world-locked", `换上新日志以前失去了世界日志的锁：${lost}；世界没有改动，关掉正开着这部作品的 NeuroBook 再运行一次`);
    } catch (error) {
        // 还没换上：旧日志没动过，这次写下的都删掉。删不掉也不盖过原来的原因，下一次运行用别的目录名。
        for (const path of [record.staging, ...(kept ? [directory] : [])]) await store.files.remove(join(store.world, path)).catch(() => undefined);
        if (error instanceof ConvertFailure) throw error;
        throw new ConvertFailure("write-failed", `写不下备份或新日志，世界没有改动：${messageOf(error)}`);
    }
    try {
        await store.swap(record);
    } catch (error) {
        const backup = join(root, ".nbook", "world", record.backup);
        const taken = (lost: LockLost) => new ConvertFailure("world-locked", `换上新日志期间失去了世界日志的锁：${lost.message}；停在这里，没有再动日志。关掉正开着这部作品的 NeuroBook 再运行一次，命令会先收拾好再转换。开始转换时的世界完整地在 ${backup}`, {backup});
        try {
            await store.restore(record);
        } catch (failed) {
            if (failed instanceof LockLost) throw taken(failed);
            // 最后一次改名已经生效、只是落盘时报了错，接着还原也写不进：世界其实换完了，应用打得开，说成“还原失败”会让人拿备份盖回去。
            if (await store.swapped(record).catch(() => false)) return {state: "converted", report, text, directory: join(".nbook", "world", directory), leftover: messageOf(error)};
            throw new ConvertFailure("restore-failed", `换上新日志时失败（${messageOf(error)}），用备份还原也失败了（${messageOf(failed)}）。原来的世界完整地在 ${backup}；修好磁盘再运行一次，命令会先还原`, {backup});
        }
        throw new ConvertFailure("write-failed", `换上新日志时失败，已经用备份还原，世界没有改动：${messageOf(error)}`, {backup});
    }
    // 已经换完：收尾做不完不算失败，下一次运行会接着收。
    const leftover = await store.finish(record).then(() => null, (error: unknown) => messageOf(error));
    return {state: "converted", report, text, directory: join(".nbook", "world", directory), leftover};
}

/**
 * 让换上的一段与旧的那一段长短不同。旧版应用还开着时，写之前只比最后一段的名字与长度，一样长就接着往后写格式 2 的行；不一样长它会去读
 * 多出来的部分，读不懂就转成只读。它记下的长度总是旧日志某一行的末尾，所以避开的是全部行尾。补的空格在最后一行的换行之前，JSON 照样读得出。
 */
function distinguishable(fresh: Uint8Array, old: Uint8Array): Uint8Array {
    let length = fresh.length;
    while (length <= old.length && old[length - 1] === 0x0a) length += 1;
    if (length === fresh.length) return fresh;
    const padded = new Uint8Array(length).fill(0x20);
    padded.set(fresh.subarray(0, -1));
    padded[length - 1] = 0x0a;
    return padded;
}

/**
 * 上一次停在换上期间（conversion.md“状态与转换”）。全换完了的只收尾；否则按记录逐段看有没有换过，换过的用备份还原。记录里有的段
 * 现在不在，两种情形都停下：留着记录与备份交给人处理，不把剩下的当成完整的日志。
 */
async function recover(store: WorldStore): Promise<boolean> {
    let record: SwapRecord | null;
    try {
        record = await store.record();
    } catch (error) {
        throw new ConvertFailure("restore-failed", `读不出上一次转换的记录 conversion.json：${messageOf(error)}`);
    }
    if (record === null) return false;
    try {
        await (await store.swapped(record) ? store.finish(record) : store.restore(record));
    } catch (error) {
        if (error instanceof LockLost) throw new ConvertFailure("world-locked", `收拾上一次转换期间失去了世界日志的锁：${error.message}；关掉正开着这部作品的 NeuroBook 再运行一次`);
        throw new ConvertFailure("restore-failed", `上一次转换停在一半，这次还原失败：${messageOf(error)}。原来的世界完整地在 ${join(store.world, record.backup)}`, {backup: join(store.world, record.backup)});
    }
    return true;
}

async function readSegments(store: WorldStore): Promise<Segment[]> {
    const found: Segment[] = [];
    for (const name of segmentNames(await store.files.list(store.log))) found.push({name, bytes: await store.files.read(join(store.log, name))});
    return found;
}

function parse(segments: readonly Segment[]): OldLog {
    try {
        return parseLog(segments);
    } catch (error) {
        if (error instanceof OldLogProblem) throw new ConvertFailure(error.code, error.message, {segment: error.segment, line: error.line});
        throw error;
    }
}

/** 日志里最近一次记下的章序：活页夹没有清单时用它。 */
function recordedChapters(log: OldLog): readonly string[] {
    return log.segments.flatMap((segment) => segment.revisions).flatMap((revision) => revision.ops).findLast((op) => op.kind === "chapters")?.after ?? [];
}

/** 各章正文只读一次：定位讲述与核对要用同一份，转换期间作者改了正文也不会前后不一。 */
function textReader(root: string): (chapter: string) => string | undefined {
    const texts = new Map<string, string | undefined>();
    return (chapter) => {
        if (!texts.has(chapter)) {
            try {
                texts.set(chapter, chapterText(root, chapter));
            } catch (error) {
                throw new ConvertFailure("read-failed", `读不出编号 ${chapter} 的章的正文，世界没有改动：${messageOf(error)}`);
            }
        }
        return texts.get(chapter);
    };
}

/** 试运行时把新日志放在内存里核对，不碰磁盘。 */
function inMemory(segments: readonly Segment[]): LogFiles {
    const refuse = (): Promise<never> => Promise.reject(new Error("试运行不写文件"));
    return {
        list: () => Promise.resolve(segments.map(({name}) => name)),
        read: (path) => Promise.resolve(segments.find(({name}) => path.endsWith(name))!.bytes),
        size: (path) => Promise.resolve(segments.find(({name}) => path.endsWith(name))?.bytes.length ?? null),
        append: refuse,
        truncate: refuse,
        create: refuse,
        mkdirp: refuse,
    };
}
