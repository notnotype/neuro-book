/**
 * 名单里就地列出的记忆文件（docs/specs/bots/delegates.md 输出 5）：跟着的目录各读一遍（含子目录），之后文件变了重读；不再跟着就退订。
 */

import {shallowRef} from "vue";

import type {MessagesMemoryList} from "@notnotype/nb-agent-ui";

import {parseFileAddress, watchUnitOf} from "nbook/plugins/files/shared/contracts";
import type {FilesService} from "nbook/plugins/files/shared/contracts";

type ListState = MessagesMemoryList["state"];

export interface MemoryLists {
    /** 换成跟着这几个目录；已经跟着的不重读。 */
    follow(addresses: readonly string[]): void;
    /** 响应式；还没跟过的是加载中。 */
    of(address: string): ListState;
    reload(address: string): void;
    dispose(): void;
}

interface Following {
    readonly stop: () => void;
    /** 正在读的那一遍；又有变化时作废它、重读。 */
    reading: AbortController | null;
}

export function createMemoryLists(deps: {readonly files: Pick<FilesService, "list" | "watch">; readonly failedText: (code: string) => string}): MemoryLists {
    const states = shallowRef<ReadonlyMap<string, ListState>>(new Map());
    const following = new Map<string, Following>();
    const put = (address: string, state: ListState): void => {
        states.value = new Map(states.value).set(address, state);
    };

    /** 目录下全部 Markdown 文件，路径相对 `address`，同一层里文件在前、子目录在后；读不到时交回失败码。 */
    async function markdownIn(address: string, prefix: string, signal: AbortSignal): Promise<readonly string[] | {readonly code: string}> {
        const listed = await deps.files.list(address, {signal});
        // 目录还没建，或列到一半被删了：没有记忆。
        if (!listed.ok) return listed.code === "not-found" ? [] : {code: listed.code};
        const found = listed.value.entries.filter((entry) => entry.kind === "file" && entry.name.toLowerCase().endsWith(".md")).map((entry) => `${prefix}${entry.name}`);
        for (const entry of listed.value.entries) {
            if (entry.kind !== "directory" || signal.aborted) continue;
            const below = await markdownIn(`${address}/${entry.name}`, `${prefix}${entry.name}/`, signal);
            if ("code" in below) return below;
            found.push(...below);
        }
        return found;
    }
    async function read(address: string): Promise<void> {
        const current = following.get(address);
        if (current === undefined) return;
        current.reading?.abort();
        const reading = new AbortController();
        current.reading = reading;
        const found = await markdownIn(address, "", reading.signal);
        if (reading.signal.aborted) return;
        put(address, "code" in found ? {kind: "failed", message: deps.failedText(found.code)} : {kind: "ready", files: found});
    }
    function start(address: string): void {
        const parsed = parseFileAddress(address);
        const unit = parsed.ok ? watchUnitOf(parsed.address) : null;
        // 变化按整个 bot 目录推来；`ended` 之后不再有变化，列着的留着，重新展开会再读。
        const stop = unit === null ? () => undefined : deps.files.watch(unit, (message) => {
            if (message.kind === "batch" || message.kind === "resync") void read(address);
        });
        following.set(address, {stop, reading: null});
        void read(address);
    }
    function leave(address: string): void {
        const current = following.get(address);
        current?.stop();
        current?.reading?.abort();
        following.delete(address);
    }
    return {
        follow: (addresses) => {
            for (const address of [...following.keys()]) if (!addresses.includes(address)) leave(address);
            for (const address of addresses) if (!following.has(address)) start(address);
        },
        of: (address) => states.value.get(address) ?? {kind: "loading"},
        reload: (address) => {
            put(address, {kind: "loading"});
            void read(address);
        },
        dispose: () => {
            for (const address of [...following.keys()]) leave(address);
        },
    };
}
