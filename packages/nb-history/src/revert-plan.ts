import {diff3Merge} from "node-diff3";

import {sha256Hex} from "./hash";
import {afterStateHash, beforeStateHash, operationPath, type OperationLogEntry} from "./types";

/**
 * 撤回的计算(纯计算,不写盘不写账):给定要撤回的条目与每个文件现在的内容,算出每个文件撤回后应是什么。
 *
 * 撤回就是 `git revert`:对每个条目做一次三方合并,基准是它的改后,我方是现在,对方是它的改前。没被选中的改动(作者、
 * 别的会话、外部工具在中间或之后的修改)因此保留;选中的改动与之后的修改落在同一行或相邻行时算冲突,这个文件不写。
 * 合并按行(段)进行,行保留自己的换行符,合并结果逐字节拼回。
 */

/** 一个文件撤回后的样子。 */
export type RevertStep =
    /** 写成 `bytes`;`current` 是计算所依据的现在内容的哈希(null = 现在不存在),宿主按它做条件写。 */
    | {readonly kind: "restore"; readonly path: string; readonly bytes: Uint8Array; readonly current: string | null}
    /** 删除这个文件(撤回一次新建);`current` 是核对过的现在内容的哈希。 */
    | {readonly kind: "delete"; readonly path: string; readonly current: string}
    /** 已经是撤回后的样子,不用写。 */
    | {readonly kind: "unchanged"; readonly path: string}
    /** 撤不了:`conflict` 选中的改动之后又被改过同一处;`missing` 文件现在不在(多半被改名或删除);`unavailable` 需要的版本没存内容,或需要合并而不是 UTF-8 文本。 */
    | {readonly kind: "conflict" | "missing" | "unavailable"; readonly path: string};

export type BodyLoader = (hash: string) => Promise<Uint8Array | null>;

const decoder = new TextDecoder("utf-8", {fatal: true, ignoreBOM: true});
const encoder = new TextEncoder();

/** 按行切分并保留每行的换行符(CRLF 与末行有无换行原样保留)。 */
function lines(text: string): string[] {
    return text === "" ? [] : text.split(/(?<=\n)/u);
}

function decode(bytes: Uint8Array): string | null {
    try {
        return decoder.decode(bytes);
    } catch {
        return null;
    }
}

function sameBytes(a: Uint8Array, b: Uint8Array): boolean {
    if (a.byteLength !== b.byteLength) return false;
    for (let i = 0; i < a.byteLength; i += 1) if (a[i] !== b[i]) return false;
    return true;
}

/**
 * 算一个文件的撤回。`entries` 是这个文件上要撤回的条目(按 id 升序),`current` 是现在的内容(null = 不存在),
 * `contiguous` 表示账上这个文件在这几条之间没有别的条目。
 */
export async function planFileRevert(path: string, entries: ReadonlyArray<OperationLogEntry>, current: Uint8Array | null, contiguous: boolean, load: BodyLoader): Promise<RevertStep> {
    const earliest = entries[0]!;
    const latest = entries[entries.length - 1]!;
    const currentHash = current === null ? null : sha256Hex(current);
    const target = beforeStateHash(earliest.operation);

    // 选中的改动之间与之后都没人动过:直接换回最早一条的改前,逐字节相同(BOM、二进制都不经解码)。中间夹着别人的
    // 改动时不能走这条路,否则会把夹在中间的改动一起抹掉。
    if (contiguous && currentHash === afterStateHash(latest.operation)) {
        if (target === null) {
            return currentHash === null ? {kind: "unchanged", path} : {kind: "delete", path, current: currentHash};
        }
        if (target === currentHash) return {kind: "unchanged", path};
        const bytes = await load(target);
        return bytes === null ? {kind: "unavailable", path} : {kind: "restore", path, bytes, current: currentHash};
    }
    // 最晚的选中条目是删除、文件现在也不在:撤回这次删除就是按它的改前重建,再从这份内容往前撤其余的选中条目。
    // 删除的改前已经含着夹在中间的别人的改动,合并照常保留它们。
    let text: string;
    let last = entries.length - 1;
    if (current === null && afterStateHash(latest.operation) === null) {
        const deletedHash = beforeStateHash(latest.operation);
        if (deletedHash === null) return {kind: "unchanged", path};
        const deleted = await load(deletedHash);
        if (deleted === null) return {kind: "unavailable", path};
        if (entries.length === 1) return {kind: "restore", path, bytes: deleted, current: null};
        const decodedDeleted = decode(deleted);
        if (decodedDeleted === null) return {kind: "unavailable", path};
        text = decodedDeleted;
        last -= 1;
    } else if (current === null) {
        return target === null ? {kind: "unchanged", path} : {kind: "missing", path};
    } else {
        // 之后又被改过:从最新一条往前逐条三方合并。
        const decoded = decode(current);
        if (decoded === null) return {kind: "unavailable", path};
        text = decoded;
    }
    for (let index = last; index >= 0; index -= 1) {
        const op = entries[index]!.operation;
        const afterHash = afterStateHash(op);
        const beforeHash = beforeStateHash(op);
        // 中间夹着删除:删除之后文件又出现了(别人重建),这次撤回说不清该怎么并,交作者处理。
        if (afterHash === null) return {kind: "conflict", path};
        const after = await load(afterHash);
        if (after === null) return {kind: "unavailable", path};
        if (beforeHash === null) {
            // 新建:只有撤回到新建那一刻的内容与新建时逐字节相同(新建后没人往里写过),才能删掉这个文件。
            if (index !== 0) return {kind: "conflict", path};
            if (!sameBytes(encoder.encode(text), after)) return {kind: "conflict", path};
            // 新建之后又被删掉、两条都选中:撤回后不存在,现在也不存在。
            return currentHash === null ? {kind: "unchanged", path} : {kind: "delete", path, current: currentHash};
        }
        const before = await load(beforeHash);
        if (before === null) return {kind: "unavailable", path};
        const base = decode(after);
        const theirs = decode(before);
        if (base === null || theirs === null) return {kind: "unavailable", path};
        const regions = diff3Merge(lines(text), lines(base), lines(theirs), {excludeFalseConflicts: true});
        if (regions.some((region) => region.conflict !== undefined)) return {kind: "conflict", path};
        text = regions.flatMap((region) => region.ok ?? []).join("");
    }
    const bytes = encoder.encode(text);
    return current !== null && sameBytes(bytes, current) ? {kind: "unchanged", path} : {kind: "restore", path, bytes, current: currentHash};
}

/** 按文件分组(按条目 id 升序),交给 planFileRevert。 */
export function entriesByPath(entries: ReadonlyArray<OperationLogEntry>): Map<string, OperationLogEntry[]> {
    const byPath = new Map<string, OperationLogEntry[]>();
    for (const entry of [...entries].sort((a, b) => a.id - b.id)) {
        const path = operationPath(entry.operation);
        byPath.set(path, [...(byPath.get(path) ?? []), entry]);
    }
    return byPath;
}
