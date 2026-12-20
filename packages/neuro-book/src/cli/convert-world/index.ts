/**
 * 把一部作品的世界日志从格式 2 换成格式 3（docs/specs/canon/conversion.md）。命令行的参数与输出在 `../project-convert.ts`。
 */

import {join} from "node:path";

import {holdLock} from "@notnotype/nb-file-lock";
import type {HeldLock} from "@notnotype/nb-file-lock";
import type {LogFiles} from "@notnotype/nb-canon/node";

import {chapterText, chapterTitles, readBinder} from "nbook/plugins/canon/backend/binder";
import {WORLD_LOCK} from "nbook/plugins/canon/backend/world-host";

import {ConversionBug, convertLog} from "./convert";
import type {Converted} from "./convert";
import {OldLogProblem, parseLog, segmentNames} from "./format2";
import type {OldLog} from "./format2";
import {buildReport, reportText} from "./report";
import type {Report} from "./report";
import {diskFiles, KEEP, NEXT, sha256, STAGING, WorldStore} from "./store";
import type {ConvertFiles, Segment, SwapRecord} from "./store";
import {openConverted, verifyConverted} from "./verify";

export type ConvertFailureCode = "format-unsupported" | "log-invalid" | "binder-invalid" | "world-locked" | "verify-failed" | "write-failed" | "restore-failed";

export class ConvertFailure extends Error {
    constructor(readonly code: ConvertFailureCode, message: string, readonly fields: Readonly<Record<string, unknown>> = {}) {
        super(message);
        this.name = "ConvertFailure";
    }
}

export interface ConvertOptions {
    readonly dryRun?: boolean;
    readonly files?: ConvertFiles;
    readonly now?: () => Date;
}

export type ConvertResult =
    | {readonly state: "nothing-to-do"; /** 上一次换完没收尾、或换到一半停下，这次处理掉了。 */ readonly recovered: boolean; readonly log: "empty" | "current"}
    | {readonly state: "dry-run"; readonly report: Report; readonly text: string}
    | {readonly state: "converted"; readonly report: Report; readonly text: string; /** 转换目录，相对作品目录。 */ readonly directory: string; /** 换上以后没删掉的暂存文件。 */ readonly leftover: string | null};

const messageOf = (error: unknown): string => (error instanceof Error ? error.message : String(error));

export async function convertWorld(root: string, options: ConvertOptions = {}): Promise<ConvertResult> {
    const files = options.files ?? diskFiles;
    const store = new WorldStore(files, join(root, ".nbook", "world"));
    // 没有日志的作品不建锁目录：什么也不写。
    if (segmentNames(await files.list(store.log)).length === 0 && await store.record() === null) return {state: "nothing-to-do", recovered: false, log: "empty"};
    const locks = join(root, ".nbook", "locks");
    try {
        // 从别处复制来的作品没有锁目录，它不随作品走。
        await files.mkdirp(locks);
    } catch (error) {
        throw new ConvertFailure("write-failed", `建不了锁目录 ${locks}，世界没有改动：${messageOf(error)}`);
    }
    const held = await holdLock(join(locks, WORLD_LOCK), () => undefined);
    if (!held.ok) throw new ConvertFailure("world-locked", held.reason === "failed" ? `取不到世界日志的锁：${held.detail}` : "世界日志正被占用；关掉正开着这部作品的 NeuroBook 再运行一次");
    try {
        return await convertHeld(root, store, held.lock, options);
    } finally {
        await held.lock.release();
    }
}

async function convertHeld(root: string, store: WorldStore, lock: HeldLock, options: ConvertOptions): Promise<ConvertResult> {
    let recovered = await recover(store);
    // 清暂存目录只是打扫，清不掉不碍事。
    if (options.dryRun !== true) recovered = await store.sweep().catch(() => false) || recovered;
    const segments = await readSegments(store);
    const log = parse(segments);
    if (log.state !== "old") return {state: "nothing-to-do", recovered, log: log.state};

    const binder = await readBinder(root);
    if (!binder.ok) throw new ConvertFailure("binder-invalid", `活页夹清单读不出来，没法定各章的先后：${binder.detail}。修好它（nbook project check 会指出位置）再运行一次`);
    const chapters = binder.chapters.length > 0 ? binder.chapters : recordedChapters(log);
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
    const fresh = converted.segments.map(({name, revisions}): Segment => ({name, bytes: new TextEncoder().encode(revisions.map((revision) => `${JSON.stringify({format: 3, ...revision})}\n`).join(""))}));
    const stamp = (options.now?.() ?? new Date()).toISOString().replace(/[:.]/gu, "-");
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

    const directory = join("conversions", stamp);
    const record: SwapRecord = {
        schema: 1,
        backup: join(directory, "log"),
        staging: `${STAGING}${stamp}`,
        segments: segments.map(({name, bytes}, index) => ({name, before: sha256(bytes), after: sha256(fresh[index]!.bytes)})),
    };
    const report = buildReport(converted, log, titles, join(".nbook", "world", directory));
    const text = reportText(report);
    try {
        const staging = join(store.world, record.staging);
        await store.copyInto(join(staging, KEEP, "log"), segments);
        await store.copyInto(join(staging, NEXT), fresh);
        await check(store.files, join(staging, NEXT));
        await store.write(join(staging, KEEP, "report.md"), text);
        await store.write(join(staging, KEEP, "report.json"), `${JSON.stringify(report, null, 2)}\n`);
        // 备份写全了才出现在 `conversions/` 里：那里的每一份都是完整的。
        await store.files.mkdirp(join(store.world, "conversions"));
        await store.files.rename(join(staging, KEEP), join(store.world, directory));
        const lost = await lock.stillHeld();
        if (lost !== null) throw new ConvertFailure("world-locked", `换上新日志以前失去了世界日志的锁：${lost}；世界没有改动，关掉正开着这部作品的 NeuroBook 再运行一次`);
    } catch (error) {
        // 还没换上：旧日志没动过，这次写下的都删掉。删不掉也不盖过原来的原因，下一次运行用别的目录名。
        for (const path of [record.staging, directory]) await store.files.remove(join(store.world, path)).catch(() => undefined);
        if (error instanceof ConvertFailure) throw error;
        throw new ConvertFailure("write-failed", `写不下备份或新日志，世界没有改动：${messageOf(error)}`);
    }
    try {
        await store.swap(record);
    } catch (error) {
        const backup = join(root, ".nbook", "world", record.backup);
        try {
            await store.restore(record);
        } catch (failed) {
            throw new ConvertFailure("restore-failed", `换上新日志时失败（${messageOf(error)}），用备份还原也失败了（${messageOf(failed)}）。原来的世界完整地在 ${backup}；修好磁盘再运行一次，命令会先还原`, {backup});
        }
        throw new ConvertFailure("write-failed", `换上新日志时失败，已经用备份还原，世界没有改动：${messageOf(error)}`, {backup});
    }
    // 已经换完：收尾做不完不算失败，下一次运行会接着收。
    const leftover = await store.finish(record).then(() => null, (error: unknown) => messageOf(error));
    return {state: "converted", report, text, directory: join(".nbook", "world", directory), leftover};
}

/** 一段第一行的格式；空的、读不懂的是 null。 */
function formatOf(bytes: Uint8Array): unknown {
    try {
        return (JSON.parse(new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0x0a)))) as {format?: unknown}).format;
    } catch {
        return null;
    }
}

/**
 * 上一次停在换上期间（conversion.md“状态与转换”）。只看各段是什么格式，不看摘要：换完以后应用就能打开、往日志里写，内容与换上时
 * 不同了也照样是换完。第一段最后换，它是新的就全换完了；全是旧的就一段也没换；新旧都有才用备份还原。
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
        const formats = (await readSegments(store)).map(({bytes}) => formatOf(bytes));
        await (formats[0] === 3 || !formats.includes(3) ? store.finish(record) : store.restore(record));
    } catch (error) {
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
        if (!texts.has(chapter)) texts.set(chapter, chapterText(root, chapter));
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
