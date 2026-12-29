/**
 * 人设与常驻记忆（docs/specs/bots/memory.md 输出 5–9）：两个自动扩展。
 *
 * - `nbook.bots.memory` 在四个时刻（会话建立、压缩之后、`reloaded`、`contextCleared`）取一次快照，存进自己的 path 片，交给官方槽位
 *   `persona` 与 `memory`；摆在哪由 Profile 的模板定。重开、fork 与回退按日志归约，不再读盘。
 * - `nbook.bots.memory-limit` 拦写入工具：写进这个 bot 的人设或记忆之后按磁盘重算常驻部分的大小，超了在结果文字末尾提示。
 *
 * 两个扩展装在每个会话里（不写 `install`）。只有 `bot://` 改写得了的会话（归属某个 bot，agent/resources.md 输出 22）才读盘；别的会话只做
 * 一次改写判断：交槽的那个把片 `set` 成 null（片的初值就是 null，内核按值比较不写日志；fork 出的会话第一次重取时从旧快照清成 null）。
 *
 * 读都经文件服务、按 `bots://` 的读授权（`nbook.bots` 以服务端插件的身份调，不代表会话）：列出与取本机读路径；文件内容按读路径只读
 * 开头与剩余额度，不整份读。
 */

import {open} from "node:fs/promises";

import {parse as parseYaml} from "yaml";

import {defineExtension, implement, slice} from "@notnotype/nb-harness/kernel";
import {escapeAttribute} from "@notnotype/nb-harness/prompt";
import type {Resources, ToolResult} from "@notnotype/nb-harness/kernel/contracts";

import {BUILTIN_WRITE_TOOLS} from "nbook/plugins/agent/shared/contracts";
import type {AgentExtensionImplementation} from "nbook/plugins/agent/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";

import {MEMORY_LIMIT_EXTENSION} from "../shared/contracts";
import type {PersonaFingerprints} from "./health";
import {memoryContract} from "./memory-contract";

/** 上限（memory.md“输入与前置条件”的表）。 */
export const RESIDENT_LIMIT = 32 * 1024;
export const LABELS_LIMIT = 8 * 1024;
export const TAIL_LIMIT = 2 * 1024;
export const SCAN_LIMIT = 1000;
export const HEAD_BYTES = 8 * 1024;

const SCHEME = "bots://";
const PERSONA = "persona.md";
const MEMORY = "memory";

/** 写诊断（`bots.<code>`，warning）。 */
export type MemoryReport = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

/**
 * 这一次不取：bot 目录本身读不到、列不出，或人设读失败（不是不在）（输出 9）。抛出它，内核丢掉这次的输出、片不变、写 `extensionFailed`；
 * 超限提示那边同样抛出，内核按 `onFailure: {tool: "ignore"}` 交回原结果。
 */
export class MemoryUnavailable extends Error {
    constructor(readonly code: string, message: string) {
        super(message);
        this.name = "MemoryUnavailable";
    }
}

/** 一份常驻内容（人设或一个常驻文件）在磁盘上的位置与已读的开头。 */
interface Resident {
    /** 给模型看的地址（`bot://persona.md`、`bot://memory/<路径>`；经链接找到的写链接的地址）。 */
    readonly source: string;
    /** 全局地址（`bots://<bot id>/…`），诊断里写它。 */
    readonly address: string;
    /** 本机读路径。 */
    readonly path: string;
    /** 正文在文件里的起点（字节）；人设是 0。 */
    readonly offset: number;
    /** 正文在磁盘上的字节数。 */
    readonly size: number;
    /** 已读开头里属于正文的部分。 */
    readonly head: Uint8Array;
}

/** 一份常驻内容这次怎么放：全部、只放开头、没放进来。`text` 只在取快照时有。 */
export interface Placed {
    readonly source: string;
    readonly size: number;
    readonly placed: "full" | "partial" | "none";
    readonly text: string | null;
}

export interface Collected {
    /** 常驻部分合计（不为空的人设与常驻文件的正文字节数）。 */
    readonly total: number;
    readonly persona: Placed | null;
    /** 常驻文件，按 `memory/` 下的路径以码元顺序。 */
    readonly files: readonly Placed[];
}

const byCodeUnit = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const isMarkdown = (name: string): boolean => name.toLowerCase().endsWith(".md");
const utf8Length = (text: string): number => new TextEncoder().encode(text).length;

/** 从 `position` 起读至多 `length` 个字节（不足时读到文件末尾为止）。 */
async function readRange(path: string, position: number, length: number): Promise<{readonly bytes: Uint8Array; readonly fileSize: number}> {
    const handle = await open(path, "r");
    try {
        const fileSize = (await handle.stat()).size;
        const buffer = new Uint8Array(Math.max(0, Math.min(length, fileSize - position)));
        let filled = 0;
        while (filled < buffer.length) {
            const {bytesRead} = await handle.read(buffer, filled, buffer.length - filled, position + filled);
            if (bytesRead === 0) break;
            filled += bytesRead;
        }
        return {bytes: buffer.subarray(0, filled), fileSize};
    } finally {
        await handle.close();
    }
}

const LF = 0x0a;
const CR = 0x0d;
const DASH = 0x2d;

/** `[start, end)` 这一行（不含行末的 `\r`）是不是恰为 `---`。 */
function isFence(bytes: Uint8Array, start: number, end: number): boolean {
    const stop = end > start && bytes[end - 1] === CR ? end - 1 : end;
    return stop - start === 3 && bytes[start] === DASH && bytes[start + 1] === DASH && bytes[start + 2] === DASH;
}

/**
 * 按字节切 frontmatter（输入与前置条件的常驻写法）。`complete`：`head` 已到文件末尾。没到末尾时只看最后一个换行之前的完整行：截在
 * `---x` 的 `---` 之后的半行不能当结束行。结果：`none` 不是 frontmatter（第一行不是 `---`）；`invalid` 读不懂（输出 9）；`ok` 带映射与
 * 正文的起点（结束行末的字节位置）。
 */
export function splitFrontmatterBytes(head: Uint8Array, complete: boolean): {readonly kind: "none"} | {readonly kind: "invalid"} | {readonly kind: "ok"; readonly data: Readonly<Record<string, unknown>>; readonly offset: number} {
    const start = head[0] === 0xef && head[1] === 0xbb && head[2] === 0xbf ? 3 : 0;
    const limit = complete ? head.length : head.lastIndexOf(LF) + 1;
    const firstEnd = head.indexOf(LF, start);
    // 第一行还没结束：没到末尾时它可能是任何东西的开头，到末尾了就只有一行。两种都不是能结束的 frontmatter。
    if (firstEnd === -1 || firstEnd >= limit) return complete && isFence(head, start, head.length) ? {kind: "invalid"} : {kind: "none"};
    if (!isFence(head, start, firstEnd)) return {kind: "none"};
    let line = firstEnd + 1;
    while (line < limit) {
        const newline = head.indexOf(LF, line);
        const end = newline === -1 || newline >= limit ? limit : newline;
        if (isFence(head, line, end)) {
            let text: string;
            try {
                text = new TextDecoder("utf-8", {fatal: true}).decode(head.subarray(firstEnd + 1, line));
            } catch {
                return {kind: "invalid"};
            }
            let data: unknown;
            try {
                data = parseYaml(text);
            } catch {
                return {kind: "invalid"};
            }
            if (typeof data !== "object" || data === null || Array.isArray(data)) return {kind: "invalid"};
            return {kind: "ok", data: data as Record<string, unknown>, offset: end === limit ? limit : end + 1};
        }
        if (end === limit) break;
        line = end + 1;
    }
    return {kind: "invalid"};
}

/** 正文为空（输出 5）：全部落在已读的开头之内、去掉首尾空白后为空。伸到开头之外的按不空算，不读后面。 */
function emptyBody(resident: {readonly head: Uint8Array; readonly size: number}): boolean {
    return resident.head.length >= resident.size && new TextDecoder().decode(resident.head).trim() === "";
}

/** 读文件开头的 `HEAD_BYTES` 个字节与文件大小；frontmatter 的切分与正文的起点由调用方定。 */
async function readHead(path: string): Promise<{readonly head: Uint8Array; readonly fileSize: number}> {
    const {bytes, fileSize} = await readRange(path, 0, HEAD_BYTES);
    return {head: bytes, fileSize};
}

interface Candidate {
    /** `memory/` 下的路径。 */
    readonly path: string;
    /** 链接已经取过读路径（文件）；普通文件为 null，到时再取。 */
    readonly local: string | null;
}

/**
 * 找候选（输出 6）：深度优先地列 `memory/`，每一层按名字的码元顺序、遇到子目录先进去看完，跳过 `.` 开头的，看过 `SCAN_LIMIT` 个目录项就停；
 * 最后按路径的码元顺序排给调用方（输出 5 的顺序）。链接不进去：指向文件且名字是
 * `.md` 的算候选，读不到的写诊断。指到挂载点外的链接文件服务本来就不列出。
 */
async function scan(files: WorkspaceFiles, root: string, bot: string, signal: AbortSignal, report: MemoryReport): Promise<Candidate[]> {
    const found: Candidate[] = [];
    let seen = 0;
    let truncated = false;
    const walk = async (directory: string): Promise<void> => {
        const address = `${root}/${MEMORY}${directory === "" ? "" : `/${directory}`}`;
        const listed = await files.list(address, {signal});
        signal.throwIfAborted();
        if (!listed.ok || "kind" in listed.value) {
            const code = listed.ok ? "not-a-directory" : listed.code;
            report("memory-unreadable", `列不出 ${address}（${code}），跳过`, {bot, address, code});
            return;
        }
        const entries = listed.value.entries.filter((entry) => !entry.name.startsWith(".")).sort((a, b) => byCodeUnit(a.name, b.name));
        for (const entry of entries) {
            if (truncated) return;
            if (seen === SCAN_LIMIT) {
                truncated = true;
                report("memory-scan-truncated", `${root}/${MEMORY} 下的目录项超过 ${String(SCAN_LIMIT)} 个，后面的没看`, {bot});
                return;
            }
            seen += 1;
            const path = directory === "" ? entry.name : `${directory}/${entry.name}`;
            if (entry.kind === "directory") await walk(path);
            else if (entry.kind === "file" && isMarkdown(entry.name)) found.push({path, local: null});
            else if (entry.kind === "link") {
                const target = await files.readPath(`${root}/${MEMORY}/${path}`, {signal});
                signal.throwIfAborted();
                if (!target.ok) report("memory-unreadable", `读不了 ${root}/${MEMORY}/${path}（${target.code}），跳过`, {bot, address: `${root}/${MEMORY}/${path}`, code: target.code});
                else if (target.value.kind === "file" && isMarkdown(entry.name)) found.push({path, local: target.value.path});
            }
        }
    };
    await walk("");
    return found.sort((a, b) => byCodeUnit(a.path, b.path));
}

/**
 * 列 bot 目录时没有 `memory` 一项：是真的不在，还是指到挂载点外的链接（文件服务不列出它们，输出 6）。再取一次读路径，按错误码判：只有
 * `not-found` 算不在，别的失败（例如 `outside-root`）都按“是链接”处理。
 */
async function isHiddenLink(files: WorkspaceFiles, address: string, signal: AbortSignal): Promise<boolean> {
    const located = await files.readPath(address, {signal});
    signal.throwIfAborted();
    return !located.ok && located.code !== "not-found";
}

/** 人设（输出 9）：不在为 null；`not-found` 以外的失败与不是文件都算 bot 目录读不到。 */
async function readPersona(files: WorkspaceFiles, root: string, signal: AbortSignal): Promise<Resident | null> {
    const address = `${root}/${PERSONA}`;
    const located = await files.readPath(address, {signal});
    signal.throwIfAborted();
    if (!located.ok) {
        if (located.code === "not-found") return null;
        throw new MemoryUnavailable(located.code, `读不了 ${address}：${located.detail}`);
    }
    if (located.value.kind !== "file") throw new MemoryUnavailable("not-a-file", `${address} 不是文件`);
    let read: Awaited<ReturnType<typeof readHead>>;
    try {
        read = await readHead(located.value.path);
    } catch (error) {
        throw new MemoryUnavailable("io-failed", `读不了 ${address}：${error instanceof Error ? error.message : String(error)}`);
    }
    return {source: `bot://${PERSONA}`, address, path: located.value.path, offset: 0, size: read.fileSize, head: read.head};
}

/** 候选是不是常驻文件；读不了、frontmatter 读不懂的写诊断（输出 9）。 */
async function readResident(files: WorkspaceFiles, root: string, bot: string, candidate: Candidate, signal: AbortSignal, report: MemoryReport): Promise<Resident | null> {
    const address = `${root}/${MEMORY}/${candidate.path}`;
    let local = candidate.local;
    if (local === null) {
        const located = await files.readPath(address, {signal});
        signal.throwIfAborted();
        if (!located.ok || located.value.kind !== "file") {
            const code = located.ok ? "not-a-file" : located.code;
            report("memory-unreadable", `读不了 ${address}（${code}），跳过`, {bot, address, code});
            return null;
        }
        local = located.value.path;
    }
    let read: Awaited<ReturnType<typeof readHead>>;
    try {
        read = await readHead(local);
    } catch (error) {
        report("memory-unreadable", `读不了 ${address}（io-failed）：${error instanceof Error ? error.message : String(error)}，跳过`, {bot, address, code: "io-failed"});
        return null;
    }
    signal.throwIfAborted();
    const split = splitFrontmatterBytes(read.head, read.head.length >= read.fileSize);
    if (split.kind === "none") return null;
    if (split.kind === "invalid") {
        report("memory-frontmatter-invalid", `${address} 的 frontmatter 读不懂，按不常驻算`, {bot, address});
        return null;
    }
    if (split.data.alwaysLoad !== true) return null;
    return {source: `bot://${MEMORY}/${candidate.path}`, address, path: local, offset: split.offset, size: read.fileSize - split.offset, head: read.head.subarray(split.offset)};
}

/** 前 `take` 个字节退到完整字符的边界（`bytes` 至少多读到 `take` 之后的那个字节才判得出）。 */
function cutAtCharacter(bytes: Uint8Array, take: number): Uint8Array {
    let end = Math.min(take, bytes.length);
    while (end > 0 && end < bytes.length && (bytes[end]! & 0xc0) === 0x80) end -= 1;
    return bytes.subarray(0, end);
}

/** 正文的前 `take` 个字节（截在完整字符上）严格解码；坏字节为 null。 */
async function bodyText(resident: Resident, take: number): Promise<string | null> {
    // UTF-8 一个字符至多 4 字节：多读 3 个字节判断截断处是不是在字符中间。
    const want = Math.min(resident.size, take + 3);
    const bytes = want <= resident.head.length ? resident.head.subarray(0, want) : (await readRange(resident.path, resident.offset, want)).bytes;
    const cut = take >= resident.size ? bytes : cutAtCharacter(bytes, take);
    try {
        return new TextDecoder("utf-8", {fatal: true}).decode(cut);
    } catch {
        return null;
    }
}

/**
 * 槽里一份内容的起始标签。地址照内核 `<Tag>` 的规则转义（文件名里可以有 `"`、`&`，不转义时属性在引号处断开，输出 5）；标签的额度按转义后的
 * 字节算，同一个函数拼出标签与算额度，两边不会对不上。
 */
const openTag = (name: "persona" | "memory", source: string): string => `<${name} source="${escapeAttribute(source)}">`;
const labelOf = (source: string): string => `${openTag("memory", source)}\n\n</memory>`;

/**
 * 找出人设与常驻文件，按额度排好（输出 6、7）。`sizes` 只读开头与大小（输出 8）；`snapshot` 再按剩余额度读正文，坏字节的那一份跳过、
 * 写诊断（所以写入提示可能比快照多算这样的文件，提示偏多不偏少）。抛出 `MemoryUnavailable` 时这一次不取。
 */
export async function collect(files: WorkspaceFiles, root: string, signal: AbortSignal, report: MemoryReport, mode: "snapshot" | "sizes"): Promise<Collected> {
    const bot = root.slice(SCHEME.length);
    // 先取 bot 目录本身：目录不在时挂载点根列出为空且成功，只看列出认不出“读不到”。
    const directory = await files.readPath(root, {signal});
    signal.throwIfAborted();
    if (!directory.ok) throw new MemoryUnavailable(directory.code, `读不了 bot 目录 ${root}：${directory.detail}`);
    if (directory.value.kind !== "directory") throw new MemoryUnavailable("not-a-directory", `${root} 不是目录`);
    const listed = await files.list(root, {signal});
    signal.throwIfAborted();
    if (!listed.ok) throw new MemoryUnavailable(listed.code, `列不出 bot 目录 ${root}：${listed.detail}`);
    if ("kind" in listed.value) throw new MemoryUnavailable("not-a-directory", `${root} 不是挂载点里的目录`);
    const entries = new Map(listed.value.entries.map((entry) => [entry.name, entry]));

    // 人设不看列出：指到挂载点外的链接文件服务不列出（输出 6），只看列出会把它当成不在、悄悄换掉上一份快照。按读路径的错误码判。
    const persona = await readPersona(files, root, signal);
    const memory = entries.get(MEMORY);
    let candidates: Candidate[] = [];
    if (memory?.kind === "directory") candidates = await scan(files, root, bot, signal, report);
    else if (memory !== undefined || await isHiddenLink(files, `${root}/${MEMORY}`, signal)) report("memory-unreadable", `${root}/${MEMORY} 不是目录（是链接或文件），不找常驻文件`, {bot, address: `${root}/${MEMORY}`, code: "not-a-directory"});

    const residents: Resident[] = [];
    const seen = new Set<string>();
    for (const candidate of candidates) {
        const resident = await readResident(files, root, bot, candidate, signal, report);
        if (resident === null || seen.has(resident.path)) continue;
        seen.add(resident.path);
        if (!emptyBody(resident)) residents.push(resident);
    }

    const ordered: Array<{readonly resident: Resident; readonly persona: boolean}> = [
        ...(persona === null || emptyBody(persona) ? [] : [{resident: persona, persona: true}]),
        ...residents.map((resident) => ({resident, persona: false})),
    ];
    let remaining = RESIDENT_LIMIT;
    let labels = 0;
    let labelsFull = false;
    let total = 0;
    let placedPersona: Placed | null = null;
    const placedFiles: Placed[] = [];
    for (const {resident, persona: isPersona} of ordered) {
        const record = (placed: Placed["placed"], text: string | null): void => {
            const item: Placed = {source: resident.source, size: resident.size, placed, text};
            if (isPersona) placedPersona = item;
            else placedFiles.push(item);
        };
        // 标签只算放进来的常驻文件：从放不下标签的那一份起都不放。
        const label = isPersona ? 0 : utf8Length(labelOf(resident.source));
        if (!isPersona && (labelsFull || labels + label > LABELS_LIMIT)) labelsFull = true;
        if (remaining === 0 || (!isPersona && labelsFull)) {
            total += resident.size;
            record("none", null);
            continue;
        }
        const take = Math.min(resident.size, remaining);
        let text: string | null = null;
        if (mode === "snapshot") {
            try {
                text = await bodyText(resident, take);
            } catch (error) {
                report("memory-unreadable", `读不了 ${resident.address}（io-failed）：${error instanceof Error ? error.message : String(error)}，跳过`, {bot, address: resident.address, code: "io-failed"});
                continue;
            }
            signal.throwIfAborted();
            if (text === null) {
                report("memory-unreadable", `${resident.address} 的正文不是合法的 UTF-8，跳过`, {bot, address: resident.address, code: "not-text"});
                continue;
            }
        }
        total += resident.size;
        remaining -= take;
        labels += label;
        record(take < resident.size ? "partial" : "full", text);
    }
    return {total, persona: placedPersona, files: placedFiles};
}

/** 只放了开头、没放进来的地址（输出 7）：按顺序列到 2 KiB 为止，其余写“另有 N 份”。没有时为 null。 */
function shortfall(collected: Collected): string | null {
    const all = [...(collected.persona === null ? [] : [collected.persona]), ...collected.files];
    const cut = all.filter((item) => item.placed === "partial");
    const left = all.filter((item) => item.placed === "none");
    if (cut.length === 0 && left.length === 0) return null;
    let used = 0;
    let more = 0;
    const take = (items: readonly Placed[]): string[] => items.flatMap((item) => {
        const size = utf8Length(item.source);
        if (more > 0 || used + size > TAIL_LIMIT) {
            more += 1;
            return [];
        }
        used += size;
        return [item.source];
    });
    const cutNames = take(cut);
    const leftNames = take(left);
    const parts = [
        ...(cutNames.length === 0 ? [] : [`只放了开头：${cutNames.join("、")}`]),
        ...(leftNames.length === 0 ? [] : [`没放进来：${leftNames.join("、")}`]),
        ...(more === 0 ? [] : [`另有 ${String(more)} 份`]),
    ];
    return `${parts.join("；")}。`;
}

/** 常驻部分有没有放不全（超上限、标签超额度，输出 7）：状态提醒用，判据同槽末行的列表。 */
export const isIncomplete = (collected: Collected): boolean => shortfall(collected) !== null;

const formatKib = (bytes: number): string => `${(bytes / 1024).toFixed(1)} KiB`;
/** 上限在文字里的写法（整数 KiB）。 */
const LIMIT_TEXT = `${String(RESIDENT_LIMIT / 1024)} KiB`;
const LABELS_TEXT = `${String(LABELS_LIMIT / 1024)} KiB`;

/**
 * 放不全的原因：正文合计超过 32 KiB，或者正文没超、只是常驻文件太多、标签先超出了 8 KiB 的额度（正文合计是磁盘字节，与放进来多少无关）。
 * 两种的补救不同：后一种改短正文没有用，只能去掉不必常驻文件的 `alwaysLoad`。
 */
const exceeded = (collected: Collected): string => (collected.total > RESIDENT_LIMIT ? `常驻部分超出 ${LIMIT_TEXT} 的上限` : `常驻文件太多，标签合计超出 ${LABELS_TEXT} 的额度`);

/** 槽 `memory` 开头的说明（输出 5）；`refresh` 说改动什么时候才进到这里。 */
const guide = (refresh: string): string => `<memory_guide>
你的人设在 bot://persona.md，记忆在 bot://memory/ 下（Markdown 文件，可以分子目录）。
frontmatter 写了 alwaysLoad: true 的记忆文件常驻：和人设一起放在这里，常驻部分合计上限 ${LIMIT_TEXT}。其余记忆不在这里，需要时用 read、grep、glob 在 bot://memory/ 里找。
要记下的事写进 bot://memory/。几场聊天共用这些文件，改已有的用 edit。改了人设或常驻记忆，${refresh}才进到这里。
</memory_guide>`;
const GUIDE = guide("要到下一次压缩、/reload 或 /clear ");
const EXTERNAL_GUIDE = guide("要到引擎重新打开这场对话");

/**
 * 两个槽的内容（输出 5、7）。人设槽的文字格式（`openTag` 的标签、转义、前后换行）同时是 `health.ts` 里“人设已变”指纹的输入：重启后的指纹取自
 * 日志里存的这段文字，检查时用本函数现渲染再比。改这个格式会让已有会话的指纹全部对不上（升级后每个 bot 都报“人设改过了”），要同时处理，
 * 见 `health.ts` 的 `fingerprintOf`；`memory.test.ts` 的固定字符串用例会先失败。
 */
export function render(collected: Collected, intro: string = GUIDE): {readonly persona: string | null; readonly memory: string} {
    const shown = collected.persona;
    const persona = shown === null || shown.text === null ? null : `${openTag("persona", shown.source)}\n${shown.text}\n</persona>`;
    const files = collected.files.filter((item) => item.placed !== "none" && item.text !== null).map((item) => `${openTag("memory", item.source)}\n${item.text!}\n</memory>`);
    const missing = shortfall(collected);
    const tail = missing === null ? [] : [`[${exceeded(collected)}，${missing}全文用 read 读。]`];
    return {persona, memory: [intro, ...files, ...tail].join("\n\n")};
}

/**
 * 交给外部引擎的人设与常驻记忆（docs/specs/agent/external-sessions.md“Bot 的外部对话”）：口径与内核的两个槽相同，合成一段。
 * `fallback` 是岗位自带的人设，Bot 没写人设时用它（bots.md 输出 3）。
 */
export function externalContext(collected: Collected, fallback: string | null): string {
    const {persona, memory} = render(collected, EXTERNAL_GUIDE);
    const own = persona ?? (fallback === null ? null : `<persona>\n${fallback}\n</persona>`);
    return [...(own === null ? [] : [own]), memory].join("\n\n");
}

/** 写入之后的提示（输出 8）；没超过时为 null。 */
export function limitNotice(collected: Collected): string | null {
    const missing = shortfall(collected);
    if (missing === null) return null;
    const reason = collected.total > RESIDENT_LIMIT
        ? `常驻部分合计 ${formatKib(collected.total)}，上限 ${LIMIT_TEXT}`
        : `常驻部分合计 ${formatKib(collected.total)}（没超过 ${LIMIT_TEXT}），但常驻文件太多，标签合计超出 ${LABELS_TEXT} 的额度`;
    const advice = collected.total > RESIDENT_LIMIT ? "把不必常驻的文件的 alwaysLoad 去掉，或改短。" : "把不必常驻的文件的 alwaysLoad 去掉。";
    return `\n\n[常驻记忆超出上限：${reason}。下一次取快照时放不全：${missing}${advice}]`;
}

/** 这个会话的 bot 目录（`bots://<bot id>`）；不归属 bot 的会话改写不了 `bot://`，为 null。 */
function botRoot(resources: Resources): string | null {
    const root = resources.resolve("bot://");
    return root.startsWith(SCHEME) ? root : null;
}

type Snapshot = {readonly persona: string | null; readonly memory: string};

export interface MemoryExtensionOptions {
    readonly files: WorkspaceFiles;
    readonly report: MemoryReport;
    /** 登记每个会话取快照时的人设指纹（输出 11）；不给时不登记（只测取快照的测试）。 */
    readonly fingerprints?: PersonaFingerprints;
    /** 归属 bot 的会话装上了，交回摘下时要调的：副聊天开着时才有状态（输出 11）。 */
    readonly mounted?: (botId: string, sessionId: string) => () => void;
}

/** 交槽的扩展 `nbook.bots.memory`（输出 5）。 */
export function memoryExtension(options: MemoryExtensionOptions): AgentExtensionImplementation {
    const take = async (ctx: {readonly resources: Resources; readonly signal: AbortSignal; readonly session: {readonly sessionId: string}; set(slice: "snapshot", value: Snapshot | null): void}): Promise<void> => {
        const root = botRoot(ctx.resources);
        if (root === null) {
            ctx.set("snapshot", null);
            return;
        }
        // collect 抛出时不 set：片保持上一份，内核写 extensionFailed（输出 9）。
        const snapshot = render(await collect(options.files, root, ctx.signal, options.report, "snapshot"));
        ctx.set("snapshot", snapshot);
        options.fingerprints?.record(ctx.session.sessionId, snapshot.persona);
    };
    return implement(memoryContract, {
        version: "1",
        state: {snapshot: slice.path<Snapshot | null>(null)},
        on: {
            sessionCreated: (_event, ctx) => take(ctx),
            compaction: (_event, ctx) => take(ctx),
            reloaded: (_event, ctx) => take(ctx),
            contextCleared: (_event, ctx) => take(ctx),
        },
        // 重启后打开已有会话：取快照的四个时刻都没有发生，指纹表是空的，按日志里的片补登记（输出 11）。刚取过快照的会话已经有了，`adopt` 不盖它。
        mount: (ctx) => {
            const root = botRoot(ctx.resources);
            if (options.fingerprints === undefined || root === null) return;
            const {sessionId} = ctx.session;
            options.fingerprints.adopt(sessionId, ctx.state.snapshot?.persona ?? null);
            const unmounted = options.mounted?.(root.slice(SCHEME.length), sessionId);
            return () => {
                unmounted?.();
                options.fingerprints?.forget(sessionId);
            };
        },
        // 键序就是缺省布局里两块的先后：人设在前。两个槽都不写 shared：官方槽位只由这里交，别人也交时内核报 slot-collision。
        contribute: {
            persona: {value: ({state}) => state.snapshot?.persona ?? null},
            memory: {value: ({state}) => state.snapshot?.memory ?? null},
        },
        // 导出与两个槽的 `value` 读同一个片，所以“导出为真”与“槽有内容”恒等。导出是不进日志的纯投影，不改事件与片：扩展的 `version`
        // 不升（装在每个会话里，升了会让所有会话下次打开时各写一条 `code-updated`）。
        exports: {
            persona: (state) => state.snapshot?.persona != null,
            memory: (state) => state.snapshot?.memory != null,
        },
    });
}

/**
 * 内置写入工具（输出 8）：只有它们的 `details.files` 是这一次逐文件的写入结果，别的工具交出同形的 `details` 也不算写入。`eval` 里的调用
 * 同样经拦截链、带的是这几个 id，不必另认 `eval`。
 */
const WRITE_TOOLS: ReadonlySet<string> = new Set([BUILTIN_WRITE_TOOLS.write, ...BUILTIN_WRITE_TOOLS.edits]);

/** 这一次写成的、这个 bot 的人设与 `memory/` 下的文件的全局地址（`write`、`edit` 的 `details.files`）。 */
export function writtenIn(details: unknown, root: string): string[] {
    const files = (details as {readonly files?: unknown} | null | undefined)?.files;
    if (!Array.isArray(files)) return [];
    return files.flatMap((file: unknown) => {
        if (typeof file !== "object" || file === null) return [];
        const {address, status} = file as {readonly address?: unknown; readonly status?: unknown};
        return status === "written" && typeof address === "string" && (address === `${root}/${PERSONA}` || address.startsWith(`${root}/${MEMORY}/`)) ? [address] : [];
    });
}

/** 超限提示的上限（输出 8）：过了就不加提示。 */
export const LIMIT_TIMEOUT_MS = 3000;

export interface MemoryLimitExtensionOptions {
    readonly files: WorkspaceFiles;
    readonly report: MemoryReport;
    /** 会话 `sessionId` 写成了 bot 目录 `root` 里的这几个文件（输出 12）：立即交回，不占这次调用的时限，也不抛错。 */
    readonly wrote: (sessionId: string, root: string, addresses: readonly string[]) => void;
}

/** 写入时提示超出的扩展 `nbook.bots.memory-limit`（输出 8）；写成的文件同时交给 `wrote`，由它提醒别的聊天。 */
export function memoryLimitExtension(options: MemoryLimitExtensionOptions): AgentExtensionImplementation {
    return defineExtension({
        id: MEMORY_LIMIT_EXTENSION,
        version: "1",
        // 只有拦截，时限只管它；重算失败、超时或取消时内核交回里层的结果，状态与 details 不变（输出 8）。
        timeoutMs: LIMIT_TIMEOUT_MS,
        onFailure: {tool: "ignore"},
        intercept: {
            tool: async (call, next, ctx) => {
                const result = await next(call);
                if (!WRITE_TOOLS.has(call.tool)) return result;
                const root = botRoot(ctx.resources);
                if (root === null) return result;
                const written = writtenIn(result.details, root);
                if (written.length === 0) return result;
                if (ctx.session !== undefined) options.wrote(ctx.session.sessionId, root, written);
                // 抛出交给内核：记 extensionFailed 与诊断，结果用里层的。
                const notice = limitNotice(await collect(options.files, root, ctx.signal, options.report, "sizes"));
                return notice === null ? result : {...result, text: result.text + notice};
            },
        },
    });
}
