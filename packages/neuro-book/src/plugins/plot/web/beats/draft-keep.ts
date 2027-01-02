/**
 * 没存到作品里的草稿在本机留的一份（docs/specs/plot/author-ui.md 输出 36“没存的字不丢”），与离开页面之前的那一问。
 *
 * 用 `localStorage` 而不用插件存储：插件存储也要经服务端，断线与关页时恰好写不进去；`localStorage` 写完就在盘上。
 *
 * 每个窗口写自己的一份，键里带窗口的号：两个窗口同改一章时，一边存好了删掉自己的，不能把另一边没存的也删了。窗口开着时一直占着
 * 以自己的号命名的锁（Web Locks），页面没了浏览器替它放开；别的窗口拿到这把锁才认领它留下的，所以不会抢还在写的字。
 */

import {Value} from "typebox/value";
import {Type} from "typebox";
import type {Static} from "typebox";

import type {WindowClose} from "nbook/shared/host";

import {ChapterDraftSchema} from "../../shared/chapter-draft";
import type {ChapterDrafts} from "./chapter-draft-store";

const Patch = Type.Partial(ChapterDraftSchema);
/** `base` 与 `before` 是写这些字的时候读到的版本与原来的值：补存时靠它们判断别处改没改过同一项。 */
const KeptSchema = Type.Object({base: Type.Union([Type.String(), Type.Null()]), before: Patch, patch: Patch});
export type KeptDraft = Static<typeof KeptSchema>;

/** 每章一份的 `T`。 */
export interface WindowKeep<T> {
    /** 记下本窗口这一章没存的；null 是存好了，删掉。返回留没留住（隐私模式、配额满时留不住）。 */
    set(chapter: string, kept: T | null): boolean;
    /** 把已经关掉的窗口留下的交给 `adopt`，还开着的等它关了再交；`adopt` 返回 true（认领了）才删掉原来那份。可以反复调。 */
    recover(adopt: (chapter: string, kept: T) => Promise<boolean>): void;
    close(): void;
}
export type DraftKeep = WindowKeep<KeptDraft>;

export type KeepStorage = Pick<Storage, "getItem" | "setItem" | "removeItem" | "key" | "length">;
/** 只写用到的两种调法：这个文件也在没有 DOM 类型的检查范围里，用不了 `LockManager`。 */
export interface KeepLocks {
    request(name: string, held: () => Promise<void>): Promise<unknown>;
    request(name: string, options: {readonly signal: AbortSignal}, held: () => Promise<void>): Promise<unknown>;
}

/** `project` 是作品的 id：两本书的章号会一样。 */
export const localDraftKeep = (project: string, storage?: KeepStorage | null, locks?: KeepLocks | null): DraftKeep => windowKeep(`nbook.plot.draft:${project}:`, (value) => Value.Check(KeptSchema, value), storage, locks);

/** `prefix` 里要带作品的 id；`known` 认得出是不是这一种，别的版本写下的不认。 */
export function windowKeep<T>(prefix: string, known: (value: unknown) => value is T, storage: KeepStorage | null = globalThis.localStorage ?? null, locks: KeepLocks | null = globalThis.navigator?.locks ?? null): WindowKeep<T> {
    const owner = crypto.randomUUID();
    const lockOf = (window: string): string => `nbook.plot.draft-window:${window}`;
    const closed = new AbortController();
    const waiting = new Set<string>();
    const released = new Promise<void>((resolve) => closed.signal.addEventListener("abort", () => resolve(), {once: true}));
    // 非安全来源（用局域网地址打开）没有 Web Locks：分不出窗口还在不在，宁可认领重了也不丢字。
    void locks?.request(lockOf(owner), () => released);
    const keys = (): string[] => {
        try {
            return Array.from({length: storage?.length ?? 0}, (_none, at) => storage!.key(at)).filter((key): key is string => key?.startsWith(prefix) === true);
        } catch {
            return [];
        }
    };
    const read = (key: string): T | null => {
        try {
            const parsed: unknown = JSON.parse(storage?.getItem(key) ?? "null");
            return known(parsed) ? parsed : null;
        } catch {
            return null;
        }
    };
    return {
        set: (chapter, kept) => {
            try {
                const key = `${prefix}${owner}:${chapter}`;
                if (kept === null) storage?.removeItem(key);
                else storage?.setItem(key, JSON.stringify(kept));
                return storage !== null;
            } catch {
                return false;
            }
        },
        recover: (adopt) => {
            for (const key of keys()) {
                const [window = "", ...rest] = key.slice(prefix.length).split(":");
                if (window === owner || waiting.has(key)) continue;
                const take = async (): Promise<void> => {
                    // 等锁的时候可能已经被别的窗口认领了。
                    const kept = read(key);
                    if (kept !== null && await adopt(rest.join(":"), kept)) storage?.removeItem(key);
                };
                waiting.add(key);
                void (locks === null ? take() : locks.request(lockOf(window), {signal: closed.signal}, take)).catch(() => undefined).finally(() => waiting.delete(key));
            }
        },
        close: () => closed.abort(),
    };
}

/** 桌面版关窗时等存盘至多这么久：连不上时不让窗口一直关不掉。 */
const CLOSE_WAIT_MS = 3_000;

/**
 * 离开前的最后一道：有没存的字时，浏览器刷新、关页先问一句，同时马上存。桌面壳关窗没有浏览器的那一问：先存，存不上、本机又没留住的不
 * 同意关，用 `reveal` 翻到那一章的草稿。返回取消函数。
 */
export function guardDrafts(drafts: ChapterDrafts, page: Pick<EventTarget, "addEventListener" | "removeEventListener">, closing: WindowClose | null, reveal: (chapter: string) => void): () => void {
    const beforeUnload = (event: Event): void => {
        if (closing?.agreed() === true || drafts.unsaved().length === 0) return;
        void drafts.flushAll();
        event.preventDefault();
    };
    page.addEventListener("beforeunload", beforeUnload);
    const leave = closing?.participate(async () => {
        await Promise.race([drafts.flushAll(), new Promise((resolve) => setTimeout(resolve, CLOSE_WAIT_MS))]);
        const lost = drafts.unsaved().find((item) => !item.kept);
        if (lost === undefined) return "allow";
        reveal(lost.chapter);
        return "deny";
    });
    return () => {
        page.removeEventListener("beforeunload", beforeUnload);
        leave?.();
    };
}
