/**
 * bot 换岗位（docs/specs/bots/bots.md 输出 27，main-conversation.md 输出 11）：真实服务端内核、真实 `nbook.agent` 与插件存储、经 JSON
 * 编解码的远程链路，模型是本机的假端点。
 */

import {describe, expect, test} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {dirname, join} from "node:path";

import {MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {COMPANION_PROFILE} from "./shared/contracts";
import {bot, botsWorlds, chats, events, isOpen, ok, record, say, untilClosed} from "./testing/bots-world";
import type {Opened} from "./testing/bots-world";

const world = botsWorlds("bot-profile");
const {open, withMain, close} = world;

interface StoredBots {
    readonly bots: readonly {readonly id: string; readonly name: string; readonly profile: string}[];
}
const storedProfile = (path: string): string | undefined => record<StoredBots>(path, "bots")?.bots.find((item) => item.id === "lyra")?.profile;
const profileOf = async (at: Opened, sessionId: string): Promise<string> => (await at.w.service.session(sessionId).snapshot()).profile.id;
/** 写下用户级岗位 `user.writer`，等它进目录；交回源文件。 */
async function writeProfile({w}: Opened): Promise<string> {
    const file = join(w.stateRoot, "user", "profiles", "writer.profile.tsx");
    await mkdir(dirname(file), {recursive: true});
    await writeFile(file, `import {defineProfile} from "@notnotype/nb-plugin-sdk/agent";\nexport default defineProfile({id: "user.writer", version: "1", name: "我的写手", description: "测试用", system: "你是我的写手。"});\n`);
    await waitUntil("目录里有 user.writer", () => w.service.profiles().some((profile) => profile.key === "user.writer" && profile.status === "ok"));
    return file;
}

describe("换岗位（输出 27）", () => {
    test("主聊天、开着的副聊天当场换，关着的下次打开时在第一条指令之前换；历史与名字不动，下一句用新岗位的提示词", async () => {
        const at = await withMain();
        const {client, w} = at;
        await writeProfile(at);
        ok(await client.createChat({botId: "lyra"}));
        ok(await client.createChat({botId: "lyra"}));
        world.endpoint.script("主聊天的第一句");
        await say(w.service.session("bot-lyra"), "你好");
        expect(world.endpoint.requests.at(-1)?.system).not.toContain("你是我的写手");
        await untilClosed(at, "bot-lyra.c1");
        await w.service.session("bot-lyra.c2").snapshot();
        expect(await isOpen(at.path, "bot-lyra.c2")).toBe(true);

        expect(ok(await client.setProfile({botId: "lyra", profile: "user.writer"}))).toEqual({profile: "user.writer"});
        expect(await bot(client)).toMatchObject({name: "星璃", profile: "user.writer", main: {state: "held"}});
        expect(await profileOf(at, "bot-lyra")).toBe("user.writer");
        expect(await profileOf(at, "bot-lyra.c2")).toBe("user.writer");
        expect(await isOpen(at.path, "bot-lyra.c1")).toBe(false);

        world.endpoint.script("换岗之后");
        await say(w.service.session("bot-lyra"), "再说一句");
        const request = world.endpoint.requests.at(-1)!;
        expect(request.system).toContain("你是我的写手");
        expect(JSON.stringify(request.messages)).toContain("主聊天的第一句");

        // 关着的那一场：第一条指令就是发话，用的已是新岗位。
        world.endpoint.script("副聊天的回复");
        await say(w.service.session("bot-lyra.c1"), "在吗");
        expect(world.endpoint.requests.at(-1)?.system).toContain("你是我的写手");
    });

    test("重启之后还是新岗位；岗位的文件没了、bot 不能用时，换回内置岗位就恢复", async () => {
        const at = await withMain();
        const file = await writeProfile(at);
        ok(await at.client.setProfile({botId: "lyra", profile: "user.writer"}));
        await close(at.w);
        expect(storedProfile(at.path)).toBe("user.writer");
        const again = await open(at.path);
        await waitUntil("重新持有", async () => (await bot(again.client)).main.state === "held");
        expect((await bot(again.client)).profile).toBe("user.writer");
        expect(await profileOf(again, "bot-lyra")).toBe("user.writer");

        await rm(file);
        await waitUntil("不能用了", async () => (await bot(again.client)).main.state === "unavailable");
        expect(ok(await again.client.setProfile({botId: "lyra", profile: COMPANION_PROFILE}))).toEqual({profile: COMPANION_PROFILE});
        expect((await bot(again.client)).main).toEqual({state: "held"});
        expect(await profileOf(again, "bot-lyra")).toBe(COMPANION_PROFILE);
        expect((await chats(again.client)).map((item) => item.unavailable)).toEqual([null]);
    });

    test("还没有主聊天的 bot 换岗位不建会话，之后建出来就是新岗位", async () => {
        const at = await open(world.fresh());
        expect(ok(await at.client.setProfile({botId: "lyra", profile: MAIN_PROFILE}))).toEqual({profile: MAIN_PROFILE});
        expect((await bot(at.client)).main).toEqual({state: "none"});
        expect(await at.w.service.header("bot-lyra")).toMatchObject({ok: false, code: "session-not-found"});
        ok(await at.client.ensureMain({botId: "lyra"}));
        expect(await profileOf(at, "bot-lyra")).toBe(MAIN_PROFILE);
    });

    test("换不了的什么都不变：没有这个 bot、岗位不在、某一场正在回复；这一轮结束之后就能换", async () => {
        const at = await withMain();
        const {client, w} = at;
        ok(await client.createChat({botId: "lyra"}));
        expect(await client.setProfile({botId: "nobody", profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "unknown-bot"});
        expect(await client.setProfile({botId: "lyra", profile: "user.nobody"})).toMatchObject({ok: false, code: "bot-unavailable", detail: {code: "unknown-profile", profile: "user.nobody"}});

        const hold = world.endpoint.hold();
        world.endpoint.script("慢慢回");
        const side = w.service.session("bot-lyra.c1");
        const running = say(side, "在吗");
        await hold.arrived;
        expect(await client.setProfile({botId: "lyra", profile: MAIN_PROFILE})).toMatchObject({ok: false, code: "busy"});
        expect((await bot(client)).profile).toBe(COMPANION_PROFILE);
        expect((await bot(client)).main).toEqual({state: "held"});
        expect(await profileOf(at, "bot-lyra")).toBe(COMPANION_PROFILE);
        hold.release();
        await running;
        expect(ok(await client.setProfile({botId: "lyra", profile: MAIN_PROFILE}))).toEqual({profile: MAIN_PROFILE});
        expect(await profileOf(at, "bot-lyra.c1")).toBe(MAIN_PROFILE);
    });

    test("main-conversation 输出 11：记录与会话里的岗位不一致（换到一半进程被杀）：下次启动持有时按记录换，不写诊断", async () => {
        const first = await withMain();
        await close(first.w);
        record<StoredBots>(first.path, "bots", (value) => ({bots: value.bots.map((item) => ({...item, profile: MAIN_PROFILE}))}));
        const second = await open(first.path);
        await waitUntil("重新持有", async () => (await bot(second.client)).main.state === "held");
        expect(await profileOf(second, "bot-lyra")).toBe(MAIN_PROFILE);
        expect(events(second.w, "bots.main-profile-not-switched")).toEqual([]);
    });
});
