/**
 * 换回内置时的两处并发与失败（docs/specs/agent/external-sessions.md 输出 40、42）：真的会话给不出“正好在这一刻多了内容”“写到一半抛错”，
 * 所以会话与外部对话用替身。走得通的路径在 `../../model-switch.test.ts`，用真的服务端。
 */

import {expect, test} from "bun:test";

import {ModelSwitcher} from "./switch";
import type {ModelSwitcherOptions} from "./switch";

function place(options: {readonly leaves: readonly string[]; readonly importHistory: () => Promise<unknown>}) {
    const marks: string[] = [];
    const leaves = [...options.leaves];
    let imports = 0;
    const leg = {id: "x-1", runtime: "codex", createdAt: 1, answered: true, outcome: "completed"};
    const switcher = new ModelSwitcher({
        chats: {
            stopping: false, chain: () => [leg], hold: () => () => undefined, records: async () => [],
            markReturn: async (_id: string, mark: string) => {
                marks.push(mark);
                return true;
            },
        },
        chatsRoot: "/nowhere", sessionsRoot: "/nowhere",
        session: () => ({
            snapshot: async () => ({status: {state: "idle"}, buffer: [], leaf: leaves.length > 1 ? leaves.shift() : leaves[0], settings: {}, profile: {id: "p"}}),
            importHistory: () => {
                imports += 1;
                return options.importHistory();
            },
        }),
        models: {resolve: () => ({ok: true})},
        clock: {now: () => 1},
        report: () => undefined,
    } as unknown as ModelSwitcherOptions);
    const run = () => switcher.run({caller: "s", from: {key: "external:codex/a", name: "A"}, to: {key: "local/m", name: "M"}}, new AbortController().signal);
    return {run, marks, imports: () => imports};
}

test("读外部记录的时候会话里多了新内容：不接在它后面，外部那一段没有动过", async () => {
    const {run, marks, imports} = place({leaves: ["a", "b"], importHistory: async () => ({ok: true})});
    expect(await run()).toEqual({ok: false, code: "changed"});
    expect(marks).toEqual([]);
    expect(imports()).toBe(0);
});

test("写历史时抛错：外部那一段还接着，再试一次就成", async () => {
    let broken = true;
    const {run, marks} = place({leaves: ["a"], importHistory: async () => {
        if (broken) throw new Error("session unavailable");
        return {ok: true};
    }});
    expect(await run()).toMatchObject({ok: false, code: "import-failed"});
    expect(marks).toEqual(["returning", "kept"]);
    broken = false;
    expect(await run()).toEqual({ok: true, chat: null});
    expect(marks.slice(2)).toEqual(["returning", "returned"]);
});

test("建好了承载会话、外部那场却写不进去：刚建的会话撤掉，不留空会话", async () => {
    const discarded: string[] = [];
    let released = 0;
    const switcher = new ModelSwitcher({
        chats: {
            stopping: false, headerOf: () => ({id: "chat-1", title: "旧的", project: null}), carryBy: async () => ({ok: false, code: "write-failed"}),
            hold: () => () => {
                released += 1;
            },
        },
        createSession: async () => ({ok: true, id: "s-new"}),
        discardSession: async (id: string) => {
            discarded.push(id);
        },
    } as unknown as ModelSwitcherOptions);
    expect(await switcher.adopt("chat-1")).toEqual({ok: false, code: "write-failed"});
    expect(discarded).toEqual(["s-new"]);
    expect(released).toBe(1);
});
