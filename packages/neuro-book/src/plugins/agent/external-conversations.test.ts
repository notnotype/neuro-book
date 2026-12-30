/**
 * 外部对话并进统一名单（docs/specs/agent/external-sessions.md“旧的外部对话”）：真实服务端、真实的会话与外部对话存储，断言会话面板、Bot 名单与
 * 未读拿到的内容。全程不发话，假的 `codex app-server` 与 `agy` 一次都不该被启动。
 */

import {afterAll, beforeAll, expect, test} from "bun:test";
import {readdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {shallowRef} from "vue";

import {definitionAt} from "nbook/manifest";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";

import {externalChatsContract} from "./shared/external-chats";
import type {ChatItem} from "./shared/external-chats";
import {MAIN_PROFILE} from "./shared/contracts";
import {installFakeAgy} from "./testing/fake-agy/install";
import {installFakeCodex} from "./testing/fake-codex/install";
import type {FakeCodex} from "./testing/fake-codex/install";
import {agentWorld} from "./testing/world";
import type {AgentWorld} from "./testing/world";
import {createExternalConversations, looseChats} from "./web/external-conversations";
import {createRecentSessions, createSessionList} from "./web/session-list";

let root = "";
let w: AgentWorld;
let codex: FakeCodex;
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-external-chats", "conversations");
    const agy = await installFakeAgy(join(root, "agy"), process.execPath);
    codex = await installFakeCodex(join(root, "codex"), process.execPath);
    w = await agentWorld(root, {withoutModels: true, plugins: [definitionAt("server", storageDescriptor, storageBackendPlugin)], userSettings: {"nbook.agent/codexPath": codex.executable, "nbook.agent/antigravityPath": agy.executable}});
});
afterAll(async () => {
    await w.close();
    await rm(root, {recursive: true, force: true});
});

test("旧外部对话与会话排在一起、各只有一行；有承载会话的不另列；读名单与未读不启动引擎", async () => {
    const before = [await readdir(join(root, "codex")), await readdir(join(root, "agy"))];
    const {client, remote} = await w.window("list");
    const chats = remote.use(externalChatsContract);
    const session = async (title: string, owner?: {readonly id: string}): Promise<string> => {
        const created = await w.service.create({profile: MAIN_PROFILE, ...(owner === undefined ? {} : {owner})});
        if (!created.ok) throw new Error(created.code);
        await created.value.setTitle({commandId: crypto.randomUUID(), title});
        return created.value.id;
    };
    const chat = async (title: string, options: {readonly runtime?: "antigravity"; readonly caller?: string} = {}): Promise<string> => {
        const created = await chats.create({project: null, ...options});
        if (!created.ok) throw new Error(created.code);
        expect((await chats.rename({chat: created.value.chat, title})).ok).toBe(true);
        return created.value.chat;
    };
    const plain = await session("只聊内置");
    const carrier = await session("换到 Codex 的");
    const bot = await session("星璃的主对话", {id: "lyra"});
    const old = await chat("旧的 Codex 对话");
    const oldAgy = await chat("旧的 Antigravity 对话", {runtime: "antigravity"});
    const leg = await chat("外部的一段", {caller: carrier});
    const botLeg = await chat("替星璃说的", {caller: bot});

    const items = shallowRef<readonly ChatItem[]>([]);
    const refresh = async (): Promise<void> => {
        const listed = await chats.list({});
        if (!listed.ok) throw new Error(listed.code);
        items.value = listed.value.items;
    };
    await refresh();
    const shown = shallowRef<readonly string[]>([]);
    const external = createExternalConversations({items: () => items.value, shown: () => shown.value});
    const list = createSessionList({remote: client, project: null, profileEntries: () => [], activity: () => [], failed: (code) => code, now: () => Date.now(), external});
    const recent = createRecentSessions({remote: client, project: null});
    await Promise.all([list.refresh(), recent.refresh()]);
    const ids = (): string[] => list.items.value.map((item) => item.id);

    expect(ids().toSorted()).toEqual([plain, carrier, old, oldAgy].toSorted());
    expect(ids()).not.toContain(leg);
    expect(ids()).not.toContain(botLeg);
    const times = list.items.value.map((item) => item.updatedAt);
    expect(times).toEqual(times.toSorted((a, b) => b - a));
    const row = (id: string) => list.items.value.find((item) => item.id === id);
    expect([row(old), row(oldAgy), row(carrier)].map((item) => [item?.iconTitle, item?.deletable === true])).toEqual([["Codex", true], ["Antigravity", true], ["Codex", false]]);
    expect(row(plain)?.iconTitle).not.toBe("Codex");

    list.query.value = "旧的";
    expect(ids().toSorted()).toEqual([old, oldAgy].toSorted());
    list.query.value = "";
    list.toggleProfile("external:codex");
    expect(ids().toSorted()).toEqual([old, carrier].toSorted());
    list.toggleProfile("external:codex");

    const roster = () => looseChats({external, project: null, sessions: recent.sessions.value, activity: [], profile: (key) => ({name: key})});
    expect(roster().map((item) => item.id).toSorted()).toEqual([old, oldAgy, carrier].toSorted());

    // 换回内置模型的那一场还在名单里，来源写回自己的 Profile。
    items.value = items.value.map((item) => (item.id === leg ? {...item, returned: true as const} : item));
    expect(roster().find((item) => item.id === carrier)).toMatchObject({title: "换到 Codex 的", source: MAIN_PROFILE});

    // 没看过的回复：算在自己那一行；画着的不算。
    items.value = items.value.map((item) => (item.id === old || item.id === botLeg ? {...item, unread: true} : item));
    expect(row(old)?.unread).toBe(true);
    expect(roster().filter((item) => item.unread).map((item) => item.id)).toEqual([old]);
    expect([external.sessionUnread(bot), external.sessionUnread(carrier)]).toEqual([true, false]);
    shown.value = [old];
    expect(row(old)?.unread).toBeUndefined();

    // 归档的只在“已归档”里。
    expect((await chats.archive({chat: old, archived: true})).ok).toBe(true);
    await refresh();
    expect(ids()).not.toContain(old);
    expect(roster().map((item) => item.id)).not.toContain(old);
    list.setShowArchived(true);
    await waitUntil("归档的列出来", () => !list.loading.value);
    expect(ids()).toEqual([old]);

    expect((await chats.remove({chat: old})).ok).toBe(true);
    await refresh();
    expect(ids()).toEqual([]);

    expect(await codex.requests("initialize")).toEqual([]);
    expect([await readdir(join(root, "codex")), await readdir(join(root, "agy"))]).toEqual(before);
});
