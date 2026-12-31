/** 写到一半的字刷新以后还在（docs/specs/plot/author-ui.md 输出 27、35、39）：一个窗口写着没了，另一个打开时接上。 */

import {describe, expect, test} from "bun:test";
import {ref} from "vue";

import type {CheatSession} from "./chapter-cheat-session";
import type {KeepStorage} from "./draft-keep";
import {keepTypedWords, localTypingKeep} from "./typing-keep";

function disk(): KeepStorage & {readonly size: () => number} {
    const all = new Map<string, string>();
    return {
        getItem: (key) => all.get(key) ?? null,
        setItem: (key, value) => void all.set(key, value),
        removeItem: (key) => void all.delete(key),
        key: (at) => [...all.keys()][at] ?? null,
        get length() { return all.size; },
        size: () => all.size,
    };
}
/** 没有 Web Locks 时分不出那个窗口关没关，一律当关了。 */
function open(storage: KeepStorage, project = "book") {
    const session: Pick<CheatSession, "adding" | "editing" | "typing" | "notes"> = {adding: ref({}), editing: ref({}), typing: ref({}), notes: ref({})};
    const on = ref(true);
    return {session, on, words: keepTypedWords(session, localTypingKeep(project, storage, null), () => on.value)};
}
const settle = (): Promise<void> => new Promise((resolve) => queueMicrotask(resolve));

describe("写到一半的字", () => {
    test("作者注释：打了字的接得上，改到一半的连动手时看到的那一版一起；没打字的、已经存下的不留", async () => {
        const storage = disk();
        const first = open(storage);
        const fresh = {on: {kind: "group" as const, scene: null, beats: ["c1", "c2"]}, edit: null, text: "半句注释"};
        const edited = {on: {kind: "chapter" as const}, edit: {id: "n1", seen: "原来的"}, text: "改到一半"};
        first.session.notes.value = {
            "2/group/c1": {chapter: "2", ...fresh},
            n1: {chapter: "3", ...edited},
            "2/chapter": {chapter: "2", on: {kind: "chapter"}, edit: null, text: ""},
            n2: {chapter: "2", on: {kind: "chapter"}, edit: {id: "n2", seen: "没动"}, text: "没动"},
            n3: {chapter: "2", on: {kind: "chapter"}, edit: null, text: "存下了", stored: {id: "n3", version: 4}},
        };
        const again = open(storage);
        again.words.recover();
        await settle();
        expect(again.session.notes.value).toEqual({"2/group/c1": {chapter: "2", ...fresh}, n1: {chapter: "3", ...edited}});
        again.session.notes.value = {};
        expect(storage.size()).toBe(0);
    });

    test("记一条、正在改的那句、读者惦记与不能说破都接得上，各回各的章；存下、放弃以后不再留", async () => {
        const storage = disk();
        const first = open(storage);
        first.session.adding.value = {"2": {text: "半条节拍", failure: "上次没写进去"}};
        first.session.editing.value = {c1: {chapter: "2", text: "改到一半"}};
        first.session.typing.value = {"wants:3": "半句惦记", "avoid:2": "半条忌讳"};

        const again = open(storage);
        again.words.recover();
        await settle();
        expect(again.session.adding.value).toEqual({"2": {text: "半条节拍", failure: null}});
        expect(again.session.editing.value).toEqual({c1: {chapter: "2", text: "改到一半"}});
        expect(again.session.typing.value).toEqual({"wants:3": "半句惦记", "avoid:2": "半条忌讳"});

        again.session.adding.value = {"2": {text: "", failure: null}};
        again.session.editing.value = {};
        again.session.typing.value = {};
        expect(storage.size()).toBe(0);
    });

    test("那一格已经在写别的：不盖掉，留着下次接；别的书的不接；换作品时整份作废，留下的不跟着删", async () => {
        const storage = disk();
        open(storage).session.adding.value = {"2": {text: "上次的", failure: null}};
        const busy = open(storage);
        busy.session.adding.value = {"2": {text: "这次的", failure: null}};
        busy.words.recover();
        await settle();
        expect(busy.session.adding.value["2"]?.text).toBe("这次的");
        const other = open(storage, "other");
        other.words.recover();
        await settle();
        expect(other.session.adding.value).toEqual({});

        busy.on.value = false;
        busy.session.adding.value = {};
        expect(storage.size()).toBe(2);
    });
});
