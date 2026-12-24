/**
 * 备份、写新日志、换上与还原（docs/specs/canon/conversion.md“状态与转换”“副作用与数据”）。
 *
 * 换上是逐段改名覆盖，不是换整个目录：两次目录改名之间日志目录不在，应用这时打开会当成新建的空世界。从最后一段往第一段换，
 * 中途停下时第一段总还是格式 2，应用照旧拒绝打开；`conversion.json` 在第一次改名以前落盘，记着备份在哪。
 */

import {createHash} from "node:crypto";
import {constants} from "node:fs";
import {open, rename, rm} from "node:fs/promises";
import {dirname, join} from "node:path";

import {schemaProblems} from "@notnotype/nb-canon";
import {nodeFiles} from "@notnotype/nb-canon/node";
import type {LogFiles} from "@notnotype/nb-canon/node";
import {Type} from "typebox";
import type {Static} from "typebox";

/** 转换用到的文件操作：日志那几样加改名与删除。收成接口是为了在每一处注入磁盘失败。 */
export interface ConvertFiles extends LogFiles {
    /** 改名覆盖并落盘所在目录。 */
    rename(from: string, to: string): Promise<void>;
    /** 删文件或整个目录；不存在也算成功。 */
    remove(path: string): Promise<void>;
}

async function syncDir(path: string): Promise<void> {
    // Windows 打不开目录的句柄，改名由文件系统自己的日志保证。
    if (process.platform === "win32") return;
    const handle = await open(path, constants.O_RDONLY);
    try {
        await handle.sync();
    } finally {
        await handle.close();
    }
}

export const diskFiles: ConvertFiles = {
    ...nodeFiles,
    async rename(from, to) {
        await rename(from, to);
        await syncDir(dirname(to));
    },
    async remove(path) {
        await rm(path, {recursive: true, force: true});
    },
};

export interface Segment {
    readonly name: string;
    readonly bytes: Uint8Array;
}

/**
 * 换上期间的记录：再运行命令时凭它还原或收尾。路径相对世界目录；各段记前后的摘要，`after` 是 null 的段换上时去掉。收尾会删 `staging`，
 * 所以路径也要合乎这个命令自己的写法。
 */
const SwapRecordSchema = Type.Object({
    schema: Type.Literal(1),
    backup: Type.String({pattern: "^conversions[\\\\/][0-9TZ-]+[\\\\/]log$"}),
    staging: Type.String({pattern: "^converting-[0-9TZ-]+$"}),
    segments: Type.Array(Type.Object({name: Type.String({pattern: "^\\d{6,}\\.jsonl$"}), before: Type.String(), after: Type.Union([Type.String(), Type.Null()])})),
});
export type SwapRecord = Static<typeof SwapRecordSchema>;

/** 换上或还原期间失去了世界日志的锁：别的进程可能已经接着写，一个字节也不能再动，交给下一次运行。 */
export class LockLost extends Error {}

/** 一段第一行的格式；空的、读不懂的是 null。 */
export function formatOf(bytes: Uint8Array): unknown {
    try {
        return (JSON.parse(new TextDecoder().decode(bytes.subarray(0, bytes.indexOf(0x0a)))) as {format?: unknown}).format;
    } catch {
        return null;
    }
}

export const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const RECORD = "conversion.json";
/** 暂存目录的名字开头，后面是这次转换的名字。 */
export const STAGING = "converting-";
/** 一次转换的名字：时间，同名的已经在时加序号。清暂存目录只认完整合乎它的，作者自己起的相近名字不碰。 */
const RUN_NAME = /^\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z(?:-\d+)?$/u;
/** 写全了的备份与报告放在这个目录下，一次转换一个子目录。 */
export const CONVERSIONS = "conversions";
/** 暂存目录里：等换上的新日志，与写全了才改名到 `conversions/` 的备份和报告。 */
export const NEXT = "next";
export const KEEP = "keep";
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

export class WorldStore {
    readonly log: string;

    /** `held` 给出失去锁的原因，仍持有时是 null；动日志与记录的每一步之前都问它。 */
    constructor(readonly files: ConvertFiles, readonly world: string, private readonly held: () => Promise<string | null>) {
        this.log = join(world, "log");
    }

    async #stillHeld(): Promise<void> {
        const lost = await this.held();
        if (lost !== null) throw new LockLost(lost);
    }

    async #digest(path: string): Promise<string | null> {
        return await this.files.size(path) === null ? null : sha256(await this.files.read(path));
    }

    /** 给这次转换起名：同一时刻的备份或暂存目录已经在时加序号，不与它们共用目录。 */
    async runName(now: Date): Promise<string> {
        const taken = new Set([...await this.files.list(join(this.world, CONVERSIONS)), ...(await this.files.list(this.world)).flatMap((name) => (name.startsWith(STAGING) ? [name.slice(STAGING.length)] : []))]);
        const stamp = now.toISOString().replace(/[:.]/gu, "-");
        for (let index = 1; ; index += 1) {
            const name = index === 1 ? stamp : `${stamp}-${String(index)}`;
            if (!taken.has(name)) return name;
        }
    }

    async hasRecord(): Promise<boolean> {
        return await this.files.size(join(this.world, RECORD)) !== null;
    }

    async record(): Promise<SwapRecord | null> {
        const path = join(this.world, RECORD);
        if (!await this.hasRecord()) return null;
        const value: unknown = JSON.parse(new TextDecoder().decode(await this.files.read(path)));
        if (schemaProblems(SwapRecordSchema, value) !== null) throw new Error("内容不是转换写下的样子");
        return value as SwapRecord;
    }

    /** 写一个文件并读回来核对；同名的残留（上一次写到一半断电）先删掉。核对过的才改名到位，磁盘只写进一部分时不会被当成写好了。 */
    async write(path: string, content: Uint8Array | string): Promise<void> {
        const bytes = typeof content === "string" ? encode(content) : content;
        await this.files.remove(path);
        await this.files.create(path, bytes);
        if (sha256(await this.files.read(path)) !== sha256(bytes)) throw new Error(`${path} 写下的内容与原来的不同`);
    }

    /** 以前留下的暂存目录的名字。 */
    async leftovers(): Promise<string[]> {
        return (await this.files.list(this.world)).filter((name) => name.startsWith(STAGING) && RUN_NAME.test(name.slice(STAGING.length)));
    }

    /**
     * 清掉以前留下的暂存目录，返回有没有清过。没有 `conversion.json` 时才调用：备份与报告也先写在暂存目录里、写全了才改名到
     * `conversions/`，所以这里删掉的都没有人在用。
     */
    async sweep(): Promise<boolean> {
        const names = await this.leftovers();
        for (const name of names) await this.files.remove(join(this.world, name));
        return names.length > 0;
    }

    /** 把各段逐字节写进 `dir`。 */
    async copyInto(dir: string, segments: readonly Segment[]): Promise<void> {
        await this.files.mkdirp(dir);
        for (const {name, bytes} of segments) await this.write(join(dir, name), bytes);
    }

    /** 先落下记录，再从最后一段到第一段逐个换上。换之前那一段要还是备份里的样子。 */
    async swap(record: SwapRecord): Promise<void> {
        // 先写临时文件再改名：记录要么完整、要么不存在，再运行时不会读到半份。临时文件放在这次独有的暂存目录里，失锁以后别的转换命令
        // 正在写它自己的记录时，两边碰不到一起。
        const temporary = join(this.world, record.staging, `${RECORD}.tmp`);
        await this.write(temporary, `${JSON.stringify(record)}\n`);
        await this.#stillHeld();
        await this.files.rename(temporary, join(this.world, RECORD));
        for (const {name, before, after} of [...record.segments].reverse()) {
            const path = join(this.log, name);
            if (await this.#digest(path) !== before) throw new Error(`${path} 在转换期间被别的程序改过`);
            await this.#stillHeld();
            if (after === null) await this.files.remove(path);
            else await this.files.rename(join(this.world, record.staging, NEXT, name), path);
        }
    }

    /**
     * 是不是全换完了：第一段最后换，它是新的就是。换完以后应用就能打开、往日志里写，所以不核内容，只要求换上的段都还在。
     */
    async swapped(record: SwapRecord): Promise<boolean> {
        const replaced = record.segments.filter(({after}) => after !== null).map(({name}) => join(this.log, name));
        const missing: string[] = [];
        for (const path of replaced) if (await this.files.size(path) === null) missing.push(path);
        if (missing.length > 0) throw new Error(`日志少了 ${missing.join("、")}`);
        return formatOf(await this.files.read(replaced[0]!)) === 3;
    }

    /**
     * 用备份还原换到一半的日志，然后去掉记录。按记录逐段比，空的段与去掉的段也一样：
     * - 还是原来的，或原来的完整行一行不少（没换上，锁丢了以后旧版应用在后面接着写过、截掉过半行）：不动；
     * - 是换上的那一份：用备份换回来；
     * - 都不是：有别的程序写过，或少了行，停下来交给人处理，不拿旧备份盖掉它，也不把剩下的当成完整的日志。
     * 备份先核对摘要，坏了的不拿来用。
     */
    async restore(record: SwapRecord): Promise<void> {
        for (const {name, before, after} of record.segments) {
            const path = join(this.log, name);
            const now = await this.#digest(path);
            if (now === before) continue;
            const bytes = await this.files.read(join(this.world, record.backup, name));
            if (sha256(bytes) !== before) throw new Error(`备份 ${join(record.backup, name)} 与换上以前记下的摘要不同`);
            if (now !== after) {
                const lines = bytes.subarray(0, bytes.lastIndexOf(0x0a) + 1);
                if (now !== null && Buffer.compare((await this.files.read(path)).subarray(0, lines.length), lines) === 0) continue;
                throw new Error(`${path} 在转换以后又被改过或少了内容，没有用备份覆盖它`);
            }
            const temporary = join(this.world, record.staging, `${name}.restore`);
            await this.files.mkdirp(dirname(temporary));
            await this.write(temporary, bytes);
            await this.#stillHeld();
            await this.files.rename(temporary, path);
        }
        await this.finish(record);
    }

    /** 收尾：先去掉记录，再去掉暂存目录。留下的记录会让下一次运行以为还没换完，留下的暂存目录没有坏处、`sweep` 会清。 */
    async finish(record: SwapRecord): Promise<void> {
        await this.#stillHeld();
        await this.files.remove(join(this.world, RECORD));
        await this.files.remove(join(this.world, record.staging));
    }
}
