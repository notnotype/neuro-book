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

import {nodeFiles} from "@notnotype/nb-canon/node";
import type {LogFiles} from "@notnotype/nb-canon/node";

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

/** 换上期间的记录：再运行命令时凭它还原或收尾。路径相对世界目录。 */
export interface SwapRecord {
    readonly schema: 1;
    readonly backup: string;
    readonly staging: string;
    readonly segments: readonly {readonly name: string; readonly before: string; readonly after: string}[];
}

export const sha256 = (bytes: Uint8Array): string => createHash("sha256").update(bytes).digest("hex");
const RECORD = "conversion.json";
/** 暂存目录的名字开头。 */
export const STAGING = "converting-";
/** 暂存目录里：等换上的新日志，与写全了才改名到 `conversions/` 的备份和报告。 */
export const NEXT = "next";
export const KEEP = "keep";
const encode = (text: string): Uint8Array => new TextEncoder().encode(text);

export class WorldStore {
    readonly log: string;

    constructor(readonly files: ConvertFiles, readonly world: string) {
        this.log = join(world, "log");
    }

    async record(): Promise<SwapRecord | null> {
        const path = join(this.world, RECORD);
        if (await this.files.size(path) === null) return null;
        return JSON.parse(new TextDecoder().decode(await this.files.read(path))) as SwapRecord;
    }

    /** 写一个文件；同名的残留（上一次写到一半断电）先删掉。 */
    async write(path: string, bytes: Uint8Array | string): Promise<void> {
        await this.files.remove(path);
        await this.files.create(path, typeof bytes === "string" ? encode(bytes) : bytes);
    }

    /**
     * 清掉以前留下的暂存目录，返回有没有清过。没有 `conversion.json` 时才调用：备份与报告也先写在暂存目录里、写全了才改名到
     * `conversions/`，所以这里删掉的都没有人在用。
     */
    async sweep(): Promise<boolean> {
        const names = (await this.files.list(this.world)).filter((name) => name.startsWith(STAGING));
        for (const name of names) await this.files.remove(join(this.world, name));
        return names.length > 0;
    }

    /** 把各段逐字节写进 `dir` 并读回来核对摘要。 */
    async copyInto(dir: string, segments: readonly Segment[]): Promise<void> {
        await this.files.mkdirp(dir);
        for (const {name, bytes} of segments) {
            await this.write(join(dir, name), bytes);
            if (sha256(await this.files.read(join(dir, name))) !== sha256(bytes)) throw new Error(`${join(dir, name)} 写下的内容与原来的不同`);
        }
    }

    /** 先落下记录，再从最后一段到第一段逐个换上。 */
    async swap(record: SwapRecord): Promise<void> {
        // 先写临时文件再改名：记录要么完整、要么不存在，再运行时不会读到半份。
        const temporary = join(this.world, `${RECORD}.tmp`);
        await this.write(temporary, `${JSON.stringify(record)}\n`);
        await this.files.rename(temporary, join(this.world, RECORD));
        for (const {name} of [...record.segments].reverse()) await this.files.rename(join(this.world, record.staging, NEXT, name), join(this.log, name));
    }

    /**
     * 用备份还原换到一半的日志，然后去掉记录。只覆盖换上时写下的那份新日志：内容既不是原来的、也不是换上的，说明有别的程序写过，
     * 停下来交给人处理，不拿旧备份盖掉它。备份先核对摘要，坏了的不拿来用。
     */
    async restore(record: SwapRecord): Promise<void> {
        for (const {name, before, after} of record.segments) {
            const path = join(this.log, name);
            const now = await this.files.size(path) === null ? null : sha256(await this.files.read(path));
            if (now === before) continue;
            if (now !== null && now !== after) throw new Error(`${path} 在转换以后又被改过，没有用备份覆盖它`);
            const bytes = await this.files.read(join(this.world, record.backup, name));
            if (sha256(bytes) !== before) throw new Error(`备份 ${join(record.backup, name)} 与换上以前记下的摘要不同`);
            const temporary = join(this.world, record.staging, `${name}.restore`);
            await this.files.mkdirp(dirname(temporary));
            await this.write(temporary, bytes);
            await this.files.rename(temporary, path);
        }
        await this.finish(record);
    }

    /** 收尾：先去掉记录，再去掉暂存目录。留下的记录会让下一次运行以为还没换完，留下的暂存目录没有坏处、`sweep` 会清。 */
    async finish(record: SwapRecord): Promise<void> {
        await this.files.remove(join(this.world, RECORD));
        await this.files.remove(join(this.world, `${RECORD}.tmp`));
        await this.files.remove(join(this.world, record.staging));
    }
}
