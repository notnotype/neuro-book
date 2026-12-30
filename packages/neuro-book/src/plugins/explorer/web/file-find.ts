/**
 * 文件视图头上的查找（docs/specs/workbench/files-explorer.md 的“按名称找文件”）：在作品与用户资产两个根里按名字与路径找，结果替换树，
 * 关掉就回到原来的树。用的是文件服务现成的 `find`（`@` 引用同一个），没展开过的文件夹里的也找得到。
 */

import {shallowRef} from "vue";
import type {ShallowRef} from "vue";

import type {FilesService} from "nbook/plugins/files/shared/contracts";

export interface FileMatch {
    readonly address: string;
    readonly name: string;
    /** 所在的文件夹（不含根）；就在根下时是空串。 */
    readonly folder: string;
}

export interface FileFindState {
    readonly open: boolean;
    readonly query: string;
    /** 还没有结果（没输入、第一次在找）时为 null。 */
    readonly matches: readonly FileMatch[] | null;
    /** 命中的比列出来的多。 */
    readonly truncated: boolean;
    readonly failed: boolean;
}

export interface FileFind {
    readonly state: Readonly<ShallowRef<FileFindState>>;
    setOpen(open: boolean): void;
    setQuery(query: string): void;
    dispose(): void;
}

const ROOTS = ["project://", "user://"] as const;
const LIMIT = 60;
/** 停手这么久才问一次服务端。 */
const DELAY_MS = 120;
const CLOSED: FileFindState = {open: false, query: "", matches: null, truncated: false, failed: false};

const folderOf = (address: string): string => {
    const path = address.slice(address.indexOf("://") + 3);
    const at = path.lastIndexOf("/");
    return at < 0 ? "" : path.slice(0, at);
};

export function createFileFind(files: Pick<FilesService, "find">): FileFind {
    const state = shallowRef<FileFindState>(CLOSED);
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running: AbortController | null = null;
    const stop = (): void => {
        if (timer !== null) clearTimeout(timer);
        timer = null;
        running?.abort();
        running = null;
    };
    const run = async (query: string): Promise<void> => {
        const mine = new AbortController();
        running = mine;
        const found = await Promise.all(ROOTS.map((root) => files.find(root, query, {limit: LIMIT, signal: mine.signal})));
        // 字又变了、关掉了：晚到的结果不要。
        if (mine.signal.aborted) return;
        running = null;
        const read = found.flatMap((result) => (result.ok ? [result.value] : []));
        state.value = {
            ...state.value,
            matches: read.flatMap(({items}) => items.map(({address, name}) => ({address, name, folder: folderOf(address)}))),
            truncated: read.some((result) => result.truncated),
            // 只开着书架、没有作品时作品根本来就找不了：有一个根读得出就不算失败。
            failed: read.length === 0,
        };
    };
    return {
        state,
        setOpen(open) {
            stop();
            state.value = {...CLOSED, open};
        },
        setQuery(query) {
            stop();
            const wanted = query.trim();
            // 上一次的结果留到新的到了再换：边打字边闪空读不下去。
            state.value = {...state.value, query, ...(wanted === "" ? {matches: null, truncated: false, failed: false} : {})};
            if (wanted !== "") timer = setTimeout(() => void run(wanted), DELAY_MS);
        },
        dispose: stop,
    };
}
