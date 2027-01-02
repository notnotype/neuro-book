/**
 * 标签页的号（`window.ts`，docs/specs/workbench/inline-ai.md“边界与兼容”）：刷新认回原号，复制出来的一页换号、丢掉带过来的稿。Web Locks 用照
 * 规范 `ifAvailable` 语义写的替身：同名的锁有人拿着时回调收到 null，回调交回的 Promise 完成时放锁。
 */
import {describe, expect, test} from "bun:test";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {claimWindow} from "./window";
import type {WindowLocks, WindowStorage} from "./window";

const PREFIX = "nbook.inline-ai/draft:";

/** 一个标签页的 `sessionStorage`；`copy` 是浏览器复制标签页时原样带过去的那一份。 */
function storage(entries: Readonly<Record<string, string>> = {}): WindowStorage & {readonly entries: Map<string, string>; copy(): ReturnType<typeof storage>} {
    const map = new Map(Object.entries(entries));
    return {
        entries: map,
        get length() {
            return map.size;
        },
        key: (index) => [...map.keys()][index] ?? null,
        getItem: (key) => map.get(key) ?? null,
        setItem: (key, value) => void map.set(key, value),
        removeItem: (key) => void map.delete(key),
        copy: () => storage(Object.fromEntries(map)),
    };
}
/** 整个浏览器共用的一份锁。 */
function locks(): WindowLocks & {readonly held: Set<string>} {
    const held = new Set<string>();
    return {
        held,
        request: async (name, _options, callback) => {
            if (held.has(name)) return callback(null);
            held.add(name);
            try {
                return await callback({name});
            } finally {
                held.delete(name);
            }
        },
    };
}
const open = (store: WindowStorage | undefined, shared: WindowLocks | undefined, signal = new AbortController().signal): Promise<string> => claimWindow({storage: store, locks: shared, keptPrefix: PREFIX, signal});

describe("标签页的号", () => {
    test("新开的一页取新号并记下；刷新（旧的一页已经关掉）认回原号，没收下的稿留着", async () => {
        const shared = locks();
        const store = storage();
        const page = new AbortController();
        const first = await open(store, shared, page.signal);
        expect(store.getItem("nbook.inline-ai/window")).toBe(first);
        store.setItem(`${PREFIX}project://a.md`, "稿");
        page.abort();
        await waitUntil("旧的一页放了锁", () => shared.held.size === 0);
        expect(await open(store, shared)).toBe(first);
        expect(store.getItem(`${PREFIX}project://a.md`)).toBe("稿");
    });

    test("复制出来的一页：原来那一页还开着，换一个新号，带过来的稿丢掉，别的记录不动；原来那一页照旧", async () => {
        const shared = locks();
        const original = storage();
        const first = await open(original, shared);
        original.setItem(`${PREFIX}project://a.md`, "稿");
        original.setItem("nbook.other/key", "别的");
        const copied = original.copy();
        const second = await open(copied, shared);
        expect(second).not.toBe(first);
        expect(Object.fromEntries(copied.entries)).toEqual({"nbook.inline-ai/window": second, "nbook.other/key": "别的"});
        expect(original.getItem(`${PREFIX}project://a.md`)).toBe("稿");
        // 两页各拿着自己的号。
        expect([...shared.held].toSorted()).toEqual([`nbook.inline-ai/window:${first}`, `nbook.inline-ai/window:${second}`].toSorted());
    });

    test("浏览器没有 Web Locks：照旧认号、稿留着，不出错；存不了时每次取新号", async () => {
        const store = storage({"nbook.inline-ai/window": "tab-1234", [`${PREFIX}project://a.md`]: "稿"});
        expect(await open(store, undefined)).toBe("tab-1234");
        expect(store.getItem(`${PREFIX}project://a.md`)).toBe("稿");
        const broken: WindowStorage = {...storage(), getItem: () => { throw new Error("不让存"); }};
        const [one, two] = [await open(broken, locks()), await open(broken, locks())];
        expect(one).not.toBe(two);
        expect(await open(undefined, locks())).toMatch(/^[0-9a-f-]{36}$/u);
    });
});
