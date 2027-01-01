/**
 * 刷新页面后还接得回来的那一份（docs/specs/workbench/inline-ai.md“一句话怎么从发出到画成草稿”）：说过的几句话各管正文里哪几处、写好的稿。
 * 对话本身在服务端；这里只记它认不出的：几处在正文里的位置、看到第几版、哪几处改动不要。放在 `sessionStorage`，跟着标签页走，所以两个窗口
 * 开着同一章时各接各的，不会把同一份稿收两遍。复制标签页会把这几格带过去，由 `inline-ai/web/window.ts` 在新的一页清掉。
 */
import type {CommentRef, InlineDraftPlace} from "@notnotype/nb-markdown/editor";

import {INLINE_KEPT_PREFIX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineDelivery, InlineRequest} from "nbook/plugins/inline-ai/shared/contracts";

import type {CommentTrack, Draft, InlineTask} from "./session";

export interface KeptDraft {
    /** 停下以后放回框里的那句话。 */
    readonly instruction: string;
    readonly spots: ReadonlyArray<{
        readonly id: number;
        readonly key: string;
        readonly number: number;
        readonly quote: string;
        readonly note?: string;
        readonly focus?: string;
        readonly comment?: CommentRef;
        readonly commentTrack?: CommentTrack;
        readonly asked: {readonly text: string; readonly task: InlineTask} | null;
        readonly drafts: readonly Draft[];
        readonly at: number;
        readonly place: InlineDraftPlace;
        readonly rejected: readonly number[];
    }>;
    readonly runs: ReadonlyArray<{
        readonly message: {readonly id: string; readonly address: string | null; readonly request: InlineRequest};
        readonly delivery: InlineDelivery;
        readonly ids: readonly number[];
        readonly shared: boolean;
    }>;
}

/** 改了存法就升它：旧的一份读不懂，不去猜。 */
const VERSION = 1;
const keyOf = (address: string): string => `${INLINE_KEPT_PREFIX}${address}`;

/**
 * 这个页面里哪一栏管着哪份文档的那一份。同一章分屏时只有它能存、能接：另一栏接过去就会画出两份稿、收两遍，也不能拿自己的盖掉它的。
 * 那一栏关掉（`releaseDrafts`）或都定了以后别人才能管。
 */
const owners = new Map<string, object>();
const taken = (address: string, owner: object): boolean => (owners.get(address) ?? owner) !== owner;
export function releaseDrafts(owner: object): void {
    for (const [address, one] of [...owners]) if (one === owner) owners.delete(address);
}

/** 存不了（隐私模式、满了）时只是刷新后接不回来，不打断写作。 */
export function keepDraft(address: string, draft: KeptDraft | null, owner: object): void {
    if (taken(address, owner)) return;
    if (draft === null) owners.delete(address);
    else owners.set(address, owner);
    try {
        if (draft === null || (draft.spots.length === 0 && draft.runs.length === 0)) sessionStorage.removeItem(keyOf(address));
        else sessionStorage.setItem(keyOf(address), JSON.stringify({version: VERSION, draft}));
    } catch {
        // 见上。
    }
}

export function keptDraft(address: string, owner: object): KeptDraft | null {
    if (taken(address, owner)) return null;
    try {
        const text = sessionStorage.getItem(keyOf(address));
        const kept = text === null ? null : JSON.parse(text) as {readonly version: number; readonly draft: KeptDraft};
        if (kept?.version !== VERSION) return null;
        owners.set(address, owner);
        return kept.draft;
    } catch {
        return null;
    }
}
