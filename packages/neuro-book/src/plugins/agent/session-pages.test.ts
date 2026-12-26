/**
 * 会话分页与变化事件经真实的远程链路（docs/specs/agent/sessions.md 输出 34、35）：服务端写过日志之后 `page`、`list` 看得到，
 * 订阅方收到 `sessionsChanged`。范围与顺序的细则在 `backend/session-catalog.test.ts`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {prepareTempContainer} from "./backend/temps";
import {MAIN_PROFILE} from "./shared/contracts";
import type {SessionPage} from "./shared/remote";
import {agentWorld} from "./testing/world";
import type {AgentWorld, SessionsClient} from "./testing/world";

let root = "";
let counter = 0;
const worlds: AgentWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-agent", "session-pages");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

async function world(): Promise<AgentWorld> {
    counter += 1;
    const created = await agentWorld(join(root, `w${String(counter)}`), {withoutModels: true});
    worlds.push(created);
    return created;
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T; readonly code?: string}): T {
    if (!result.ok) throw new Error(`remote call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

let commands = 0;
const cid = () => `p-${String((commands += 1))}`;
const create = async (client: SessionsClient): Promise<string> => ok(await client.create({profile: MAIN_PROFILE})).sessionId;
const page = async (client: SessionsClient, input: Parameters<SessionsClient["page"]>[0] = {}): Promise<SessionPage> => ok(await client.page(input));
const titles = (found: SessionPage): (string | null)[] => found.items.map((item) => item.title);

describe("会话分页经远程", () => {
    test("新建、改名、归档之后 page 与 list 看得到最新的；改名过的排到前面", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const first = await create(client);
        const second = await create(client);
        ok(await client.setTitle({sessionId: first, commandId: cid(), title: "甲"}));
        ok(await client.setTitle({sessionId: second, commandId: cid(), title: "乙"}));
        expect((await page(client)).total).toBe(2);
        // 会话的时间取自注入的时钟：拨一下，改名这一次才比别的新。
        w.settings.clock.advance(1000);
        ok(await client.setTitle({sessionId: first, commandId: cid(), title: "甲改"}));
        expect(titles(await page(client, {limit: 1}))).toEqual(["甲改"]);
        expect(titles(await page(client, {query: "乙"}))).toEqual(["乙"]);
        ok(await client.archive({sessionId: second, commandId: cid(), archived: true}));
        expect(titles(await page(client))).toEqual(["甲改"]);
        expect(ok(await client.list({})).map((session) => session.id)).toEqual([first]);
        // 按 id 取不受范围限制；临时目录还没有。
        expect((await page(client, {ids: [second]})).items).toMatchObject([{id: second, archived: true, hasTemps: false}]);
        // 按树取同样到得了；没有这个会话时是空的。
        expect((await page(client, {tree: first})).items.map((item) => item.id)).toEqual([first]);
        expect(await page(client, {tree: "missing"})).toEqual({items: [], nextCursor: null, total: 0});
        expect(await client.page({cursor: "nonsense"})).toMatchObject({ok: false, code: "invalid-cursor"});
    });

    test("条目的 hasTemps 跟临时目录在不在走", async () => {
        const w = await world();
        const {client} = await w.window("a");
        const sessionId = await create(client);
        const container = await prepareTempContainer(w.stateRoot, () => undefined);
        await mkdir(join(container!, sessionId), {recursive: true});
        expect((await page(client)).items).toMatchObject([{id: sessionId, hasTemps: true}]);
    });

    test("订阅 sessionsChanged：会话新增与改名之后推到，推到时取得到", async () => {
        const w = await world();
        const {client} = await w.window("a");
        let pushes = 0;
        const watching = ok(await client.events.sessionsChanged.subscribe({}, () => {
            pushes += 1;
        }));
        // 推送限频用注入的时钟：边拨钟边等。
        const pushedBeyond = (count: number) => waitUntil("sessionsChanged", () => {
            w.settings.clock.advance(1000);
            return pushes > count;
        });
        const sessionId = await create(client);
        await pushedBeyond(0);
        expect((await page(client)).total).toBe(1);
        const seen = pushes;
        ok(await client.setTitle({sessionId, commandId: cid(), title: "改过"}));
        await pushedBeyond(seen);
        expect(titles(await page(client))).toEqual(["改过"]);
        watching.release();
    });
});
