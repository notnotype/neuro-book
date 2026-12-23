/**
 * 作者打开“带上作品设定”以后带哪些条目（docs/specs/roleplay/trial.md 输出 8）：名字或别名出现在最近几段里的。只读，读不到就不带。
 */

import type {PluginRemoteAccess} from "@notnotype/nb-runtime/plugins";

import {canonWorldContract, fromRemote} from "nbook/plugins/canon/shared/contracts";
import type {CanonOutputs, EntriesItem, RemoteRaw} from "nbook/plugins/canon/shared/contracts";

import type {WorldNote} from "./prompt";
import type {Report} from "./store";

const PAGES_MAX = 5;
const PAGE = 200;
const NOTES_MAX = 12;
const NOTE_CHARS = 1200;
/** 作品的进程没在跑或卡住时不拖着这一轮。 */
const READ_MS = 5000;
/** 一个字的名字到处都撞得上，不按它触发。 */
const NAME_MIN = 2;

export type ReadWorld = (project: string, signal: AbortSignal) => Promise<readonly EntriesItem[] | null>;

export function worldReader(remote: PluginRemoteAccess, report: Report): ReadWorld {
    return async (project, signal) => {
        const client = remote.use(canonWorldContract).at({project});
        const limited = AbortSignal.any([signal, AbortSignal.timeout(READ_MS)]);
        const items: EntriesItem[] = [];
        let cursor: string | undefined;
        for (let page = 0; page < PAGES_MAX; page += 1) {
            const result = fromRemote<CanonOutputs["entries"]>((await client.entries({include: {text: true}, limit: PAGE, ...(cursor === undefined ? {} : {cursor})}, {signal: limited})) as RemoteRaw);
            if (!result.ok) {
                if (!signal.aborted) report("world-unavailable", "读不到作品设定，这一轮没有带", {project, code: result.failure.code});
                return null;
            }
            items.push(...result.value.items);
            cursor = result.value.cursor;
            if (cursor === undefined) break;
        }
        return items;
    };
}

const blockText = (block: unknown): string => {
    const text = (block as {readonly text?: unknown} | null)?.text;
    return typeof text === "string" ? text : "";
};

export interface WorldHit extends WorldNote {
    readonly id: string;
    readonly words: readonly string[];
}

export function matchWorld(items: readonly EntriesItem[], text: string): WorldHit[] {
    const lower = text.toLowerCase();
    const hits: WorldHit[] = [];
    for (const item of items) {
        const words = [item.name, ...item.aliases].filter((word) => [...word].length >= NAME_MIN && lower.includes(word.toLowerCase()));
        if (words.length === 0) continue;
        const body = [item.summary, ...(item.blocks ?? []).map(blockText)].filter((part) => part.trim() !== "").join("\n").slice(0, NOTE_CHARS);
        if (body !== "") hits.push({id: item.id, name: item.name, text: body, words});
        if (hits.length >= NOTES_MAX) break;
    }
    return hits;
}
