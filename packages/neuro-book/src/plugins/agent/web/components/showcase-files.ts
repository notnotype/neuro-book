/**
 * 展示台与单测用的内存文件服务：只有“记忆与文件”要的五个方法，行为照 `nbook.files` 的合同（带基线的条件写、只新建不覆盖、写完推变化）。
 */

import type {FileChange, FilesService, Listing, WatchMessage} from "nbook/plugins/files/shared/contracts";

type Files = Pick<FilesService, "list" | "watch" | "read" | "write" | "create">;

export interface MemoryFiles extends Files {
    /** 磁盘上此刻的字，给测试核对。 */
    text(address: string): string | undefined;
    /** 别处改了、新建了；`null` 是删掉。 */
    change(address: string, text: string | null): void;
}

export function createMemoryFiles(initial: Readonly<Record<string, {readonly text: string; readonly at: number}>>, now: () => number): MemoryFiles {
    const files = new Map(Object.entries(initial).map(([address, file]) => [address, {...file, revision: 0}]));
    const listeners = new Set<(message: WatchMessage) => void>();
    const push = (type: "created" | "changed" | "deleted", address: string): void => {
        const event: FileChange = {type, path: address.slice(address.indexOf("://") + 3), source: {kind: "user", plugin: null}};
        for (const listener of listeners) listener({kind: "batch", events: [event]});
    };
    const missing = {ok: false, code: "not-found", detail: "not-found"} as const;
    /** 同一份字改来改去也算新的一版：与真实的内容哈希相比更严，测试里不会碰巧对上。 */
    const hash = (file: {readonly revision: number; readonly text: string}): string => `${String(file.revision)}:${file.text}`;
    const store = (address: string, text: string): void => {
        const before = files.get(address);
        files.set(address, {text, at: now(), revision: (before?.revision ?? -1) + 1});
        push(before === undefined ? "created" : "changed", address);
    };
    return {
        text: (address) => files.get(address)?.text,
        change: (address, text) => {
            if (text !== null) {
                store(address, text);
                return;
            }
            files.delete(address);
            push("deleted", address);
        },
        list: async (address) => {
            const entries = new Map<string, Listing["entries"][number]>();
            for (const path of files.keys()) {
                if (!path.startsWith(`${address}/`)) continue;
                const [name, ...rest] = path.slice(address.length + 1).split("/");
                entries.set(name!, {name: name!, kind: rest.length === 0 ? "file" : "directory"});
            }
            return entries.size === 0 ? missing : {ok: true, value: {folder: "plain", contentRoot: null, entries: [...entries.values()]}};
        },
        read: async (address) => {
            const file = files.get(address);
            return file === undefined ? missing : {ok: true, value: {text: file.text, baseline: {hash: hash(file)}, modifiedAt: file.at}};
        },
        write: async (address, text, baseline) => {
            const file = files.get(address);
            if (file === undefined) return missing;
            if (hash(file) !== baseline.hash) return {ok: false, code: "conflict", detail: "conflict"};
            store(address, text);
            return {ok: true, value: {baseline: {hash: hash(files.get(address)!)}}};
        },
        create: async (address) => {
            if (files.has(address)) return {ok: false, code: "conflict", detail: "conflict"};
            store(address, "");
            return {ok: true, value: {}};
        },
        watch: (_unit, listener) => {
            listeners.add(listener);
            return () => listeners.delete(listener);
        },
    };
}
