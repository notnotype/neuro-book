/**
 * 在主对话里用外部模型（docs/specs/agent/external-sessions.md“在主对话里用外部模型”）：真实服务端、真实的内置会话与假的 `codex app-server`、
 * `agy`，断言对话位置拿到的 ctx。模型服务不在场，内置那边的模型由测试给。
 */

import {afterAll, afterEach, beforeAll, beforeEach, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";

import {installFakeAgy} from "./testing/fake-agy/install";
import type {FakeAgy} from "./testing/fake-agy/install";
import {installFakeCodex} from "./testing/fake-codex/install";
import type {FakeCodex} from "./testing/fake-codex/install";
import {answered, choose, ctx, firstOf, legacy, model, openPosition, say, sessionCount, until} from "./testing/unified-position";
import type {Position} from "./testing/unified-position";

let tmp = "";
let server: RunningServer;
let codex: FakeCodex;
let agy: FakeAgy;

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-external-chats", "unified");
    const stateRoot = join(tmp, "state");
    await mkdir(stateRoot, {recursive: true});
    [codex, agy] = await Promise.all([installFakeCodex(join(tmp, "codex"), process.execPath), installFakeAgy(join(tmp, "agy"), process.execPath)]);
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
        "nbook.network/catalogAutoUpdate": false,
        "nbook.agent/codexPath": codex.executable,
        "nbook.agent/antigravityPath": agy.executable,
    }));
    server = await startClaimedServer({
        config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restartStatusFile: null, ...PROJECT_LIMIT_DEFAULTS} as never,
        plugins: (context) => manifestServerPlugins(context),
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await server.ready;
}, 60_000);
afterAll(async () => {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);
beforeEach(async () => {
    await Promise.all([codex.behave({limits: SPARE}), agy.behave({})]);
});

/** 假 Codex 缺省把 5 小时窗口用满；这里多数用例要有余量。 */
const SPARE = {primary: {usedPercent: 10, windowDurationMins: 300, resetsAt: 4_000_000_000}, secondary: null};
const live: (() => void)[] = [];
afterEach(() => {
    for (const close of live.splice(0)) close();
});

async function position(options: Parameters<typeof openPosition>[1] = {}): Promise<Position> {
    const place = await openPosition(server.url!, options);
    live.push(() => place.close());
    return place;
}

test("新对话里选外部模型：就地开聊，消息、思考档、来源都是外部的；重开那个会话接回来", async () => {
    const drafts = new Map<string, string>();
    const place = await position({drafts});
    await place.detect("codex");
    await place.host.create();
    const session = place.host.sessionId.value!;
    await until("会话读完", () => ctx(place).availability.status !== "loading");
    const key = firstOf(place, "codex");
    expect(model(place, key)).toMatchObject({priceText: "externalChats.picker.included", contextWindow: null});
    expect(model(place, key)!.locked).toBeUndefined();

    place.host.act({type: "composer.draftChanged", text: "写了一半"});
    await choose(place, key);
    expect(ctx(place).composer.draft.text).toBe("写了一半");
    expect(ctx(place).composer.effort).toMatchObject({kind: "levels"});
    await until("记进最近用过", () => place.picks.recent[0] === key);
    expect(place.host.external.runtime.value).toBe("codex");

    say(place, "你好呀");
    await answered(place, 1);
    expect(place.host.sessionId.value).toBe(session);
    expect(ctx(place).session).toMatchObject({id: session, profileName: "Codex"});
    expect(ctx(place).composer.draft.text).toBe("");
    await until("会话跟着第一句叫", () => ctx(place).session?.title === "你好呀");
    say(place, "再来");
    await answered(place, 2);

    // 去别的会话再回来：别处是空的内置对话，回来是同一场。
    await place.host.create();
    await until("别处是空的", () => ctx(place).availability.status !== "loading" && ctx(place).messages.length === 0);
    expect(place.host.external.runtime.value).toBeNull();
    place.host.act({type: "session.select", sessionId: session});
    await answered(place, 2);

    const again = await position({drafts});
    await again.host.open(session);
    await answered(again, 2);
    expect(again.host.external.runtime.value).toBe("codex");
}, 90_000);

test("还没有会话时选外部模型：发出第一句才建会话，选择与字都留着", async () => {
    const place = await position();
    await place.detect("antigravity");
    const key = firstOf(place, "antigravity");
    await choose(place, key);
    expect(place.host.sessionId.value).toBeNull();
    say(place, "你好");
    await answered(place, 1);
    expect(place.host.sessionId.value).not.toBeNull();
    expect(ctx(place).composer.modelKey).toBe(key);
}, 60_000);

test("没有内置模型：新对话直接落到外部模型上", async () => {
    const place = await position({builtin: false});
    expect(place.host.external.runtime.value).toBeNull();
    await place.detect("codex");
    await until("落到 Codex", () => place.host.external.runtime.value === "codex");
    // 没有“默认”可以用回。
    expect(model(place, "")).toBeUndefined();
    say(place, "你好");
    await answered(place, 1);
}, 60_000);

test("说过话的对话额度用完：恢复后点“已恢复，继续”就能接着发，不必换模型；登录过期的登录好了自己放开", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    await choose(place, firstOf(place, "codex"));
    say(place, "你好");
    await answered(place, 1);
    say(place, "额度用完了怎么说");
    await until("纸签出来", () => ctx(place).composer.fault != null && ctx(place).run.status === "idle");
    expect(ctx(place).composer.fault!.actions.map((action) => action.label)).toEqual(["externalChats.picker.action.usage", "conversation.notice.dismissFault"]);
    place.host.act({type: "availability.act", action: ctx(place).composer.fault!.actions[1]!.id});
    await until("纸签收起", () => ctx(place).composer.fault == null);

    say(place, "登录过期了吗");
    await until("又一张纸签", () => ctx(place).composer.fault?.title === "externalChats.failure.not-logged-in.title");
    await place.login("codex");
    await until("登录好就放开", () => ctx(place).composer.fault == null);
    say(place, "接着说");
    await answered(place, 2);
}, 90_000);

test("第一句就失败：话还在输入框里，纸签给一步动作；能换到内置模型或另一家，失败的那场不再接回", async () => {
    const place = await position();
    await Promise.all([place.detect("codex"), place.detect("antigravity")]);
    await place.host.create();
    await choose(place, firstOf(place, "codex"));
    say(place, "额度用完了怎么说");
    await until("纸签出来，话还回来", () => ctx(place).composer.fault != null && ctx(place).composer.draft.text === "额度用完了怎么说" && ctx(place).run.status === "idle");
    expect(ctx(place).composer.fault).toMatchObject({title: "externalChats.failure.usage-limit.title", actions: [{id: "usage"}, {id: "retry"}]});
    expect(ctx(place).composer.fault!.message).toContain("externalChats.picker.orSwitch");
    place.host.act({type: "availability.act", action: "usage"});
    expect(place.setups).toEqual(["codex:usage"]);

    await choose(place, firstOf(place, "antigravity"));
    expect(ctx(place).composer.draft.text).toBe("额度用完了怎么说");
    expect(ctx(place).composer.fault ?? null).toBeNull();
    say(place, "帮我想个名字");
    await answered(place, 1);
    const session = place.host.sessionId.value!;
    await place.host.create();
    place.host.act({type: "session.select", sessionId: session});
    await answered(place, 1);
    expect(place.host.external.runtime.value).toBe("antigravity");
}, 90_000);

test("在外面弄好的：点“重新检测”就放开，接着发得出去；每轮说完的自动刷新不收走纸签，没弄好时说明白", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    await choose(place, firstOf(place, "codex"));
    say(place, "你好");
    await answered(place, 1);
    const recheck = (): void => {
        expect(ctx(place).composer.fault!.actions).toContainEqual({id: "retry", label: "externalChats.picker.action.recheck"});
        place.host.act({type: "availability.act", action: "retry"});
    };

    say(place, "登录过期了吗");
    await until("登录过期的纸签", () => ctx(place).composer.fault?.title === "externalChats.failure.not-logged-in.title");
    // 登录过期时，刷新额度照样可能通过：不能算修好了。
    await place.detect("codex");
    expect(ctx(place).composer.fault?.title).toBe("externalChats.failure.not-logged-in.title");
    recheck();
    await until("终端里登录好了，放开", () => ctx(place).composer.fault == null);
    say(place, "接着说");
    await answered(place, 2);

    const away = `${codex.executable}.away`;
    await rename(codex.executable, away);
    try {
        process.kill((await codex.pids()).at(-1)!);
        // 进程没了要等服务端看见；在那之前发的会按中断收口，再发一次。
        await until("程序不在了", () => {
            if (ctx(place).composer.fault != null) return true;
            if (ctx(place).run.status === "idle") say(place, "还在吗");
            return false;
        });
        expect(ctx(place).composer.fault!.title).toBe("externalChats.failure.invalid-path.title");
        recheck();
        await until("还没弄好，说一声", () => place.notices.includes("externalChats.failure.invalid-path.title"));
        expect(ctx(place).composer.fault).not.toBeNull();
    } finally {
        await rename(away, codex.executable);
    }
    recheck();
    await until("装回来了，放开", () => ctx(place).composer.fault == null);
    say(place, "再说一句");
    await answered(place, 3);
}, 90_000);

test("归了档的外部对话：引擎回过话的仍接回，哪怕最后一轮失败；换模型丢下的空场不接回", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    const kept = place.host.sessionId.value!;
    await choose(place, firstOf(place, "codex"));
    say(place, "你好");
    await answered(place, 1);
    say(place, "断网了怎么办");
    await until("最后一轮失败", () => ctx(place).composer.fault != null && ctx(place).run.status === "idle");
    await place.archive(place.host.external.shownChat.value!);

    await place.host.create();
    const dropped = place.host.sessionId.value!;
    await choose(place, firstOf(place, "codex"));
    say(place, "慢慢断网");
    await until("一个字没回就失败", () => ctx(place).composer.fault != null && ctx(place).run.status === "idle");
    await choose(place, "local/m");

    const reopened = await position();
    reopened.host.act({type: "session.select", sessionId: kept});
    await answered(reopened, 1);
    expect(reopened.host.external.runtime.value).toBe("codex");
    reopened.host.act({type: "session.select", sessionId: dropped});
    await until("空场的会话读完", () => reopened.host.sessionId.value === dropped && ctx(reopened).availability.status !== "loading");
    expect(reopened.host.external.runtime.value).toBeNull();
}, 60_000);

test("换回内置模型：共用的草稿名下始终留着字；会话还没建时存的那一份清掉", async () => {
    const drafts = new Map<string, string>();
    const place = await position({drafts});
    await place.detect("codex");
    await choose(place, firstOf(place, "codex"));
    place.host.act({type: "composer.draftChanged", text: "还没有会话"});
    await choose(place, "local/m");
    expect(ctx(place).composer.draft.text).toBe("还没有会话");
    expect(drafts.get("external-new-test") ?? "").toBe("");

    // 这个场地不走定时：内置那边的定时保存还没到，此刻刷新读到的就是 `drafts`。
    const session = place.host.sessionId.value!;
    await choose(place, firstOf(place, "codex"));
    place.host.act({type: "composer.draftChanged", text: "写了一半"});
    await choose(place, "local/m");
    expect(ctx(place).composer.draft.text).toBe("写了一半");
    expect(drafts.get(session)).toBe("写了一半");
}, 60_000);

test("还没有会话、草稿带图：换回内置模型时图和字都跟过去，选的模型生效，旧草稿清掉；读不回图时不建会话、草稿不动", async () => {
    const drafts = new Map<string, string>();
    const place = await position({drafts});
    await place.detect("codex");
    const key = firstOf(place, "codex");
    await choose(place, key);
    const broken = "![image #1](extchat-media://draft-nowhere/gone.png)";
    place.host.act({type: "composer.fill", text: broken});
    place.host.act({type: "model.set", modelKey: "local/m"});
    await until("说明没有换", () => place.notices.includes("externalChats.picker.imageStays"));
    expect(place.host.sessionId.value).toBeNull();
    expect(place.host.external.runtime.value).toBe("codex");
    expect(ctx(place).composer.draft.text).toBe(broken);

    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    place.host.act({type: "composer.attachmentAdded", localId: "a", kind: "image", file: new File([png], "图.png", {type: "image/png"})});
    const uploaded = await until("外部那边传完", () => {
        const entry = ctx(place).composer.attachments.find((item) => item.localId === "a");
        return entry?.state === "ready" ? entry.target : null;
    });
    place.host.act({type: "composer.fill", text: `看这张 ![image #1](${uploaded})`});
    expect(uploaded).toStartWith("extchat-media://");
    expect(place.host.sessionId.value).toBeNull();

    place.host.act({type: "model.set", modelKey: "local/m"});
    await until("换回内置", () => place.host.external.runtime.value === null);
    const session = place.host.sessionId.value!;
    expect(ctx(place).composer.draft.text).toStartWith(`看这张 ![image #1](sessions://${session}/`);
    await until("模型换成选的那个", () => ctx(place).composer.modelKey === "local/m");
    expect(drafts.get("external-new-test") ?? "").toBe("");
}, 60_000);

test("还没有会话、图片传不进内置那边：字留在外部，只剩一份草稿；再换一次就成", async () => {
    const drafts = new Map<string, string>();
    let works = false;
    const place = await position({drafts, builtinUploads: () => works});
    await place.detect("codex");
    await choose(place, firstOf(place, "codex"));
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    place.host.act({type: "composer.attachmentAdded", localId: "a", kind: "image", file: new File([png], "图.png", {type: "image/png"})});
    const uploaded = await until("外部那边传完", () => {
        const entry = ctx(place).composer.attachments.find((item) => item.localId === "a");
        return entry?.state === "ready" ? entry.target : null;
    });
    const text = `看这张 ![image #1](${uploaded})`;
    place.host.act({type: "composer.fill", text});
    // 等同于停笔后已经存过一次。
    drafts.set("external-new-test", text);

    place.host.act({type: "model.set", modelKey: "local/m"});
    await until("说明没有换", () => place.notices.includes("externalChats.picker.imageStays"));
    expect(place.host.external.runtime.value).toBe("codex");
    expect(ctx(place).composer.draft.text).toBe(text);
    await until("旧名字下的草稿清掉", () => drafts.get("external-new-test") === "");
    const session = place.host.sessionId.value!;

    works = true;
    place.host.act({type: "model.set", modelKey: "local/m"});
    await until("换回内置", () => place.host.external.runtime.value === null);
    expect(place.host.sessionId.value).toBe(session);
    expect(ctx(place).composer.draft.text).toStartWith(`看这张 ![image #1](sessions://${session}/`);
}, 60_000);

test("图片还在两边之间搬：发送和再换模型都不起作用，搬完照常", async () => {
    const images = Promise.withResolvers<void>();
    const place = await position({imagesReady: images.promise});
    await Promise.all([place.detect("codex"), place.detect("antigravity")]);
    await place.host.create();
    await until("会话读完", () => ctx(place).availability.status !== "loading");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    place.host.act({type: "composer.attachmentAdded", localId: "a", kind: "image", file: new File([png], "图.png", {type: "image/png"})});
    const uploaded = await until("传完", () => {
        const entry = ctx(place).composer.attachments.find((item) => item.localId === "a");
        return entry?.state === "ready" ? entry.target : null;
    });
    const draft = `看这张 ![image #1](${uploaded})`;
    place.host.act({type: "composer.fill", text: draft});
    const [first, second] = [firstOf(place, "codex"), firstOf(place, "antigravity")];
    place.host.act({type: "model.set", modelKey: first});
    expect(place.host.external.runtime.value).toBe("codex");
    place.host.act({type: "composer.submit", text: draft, delivery: "prompt"});
    place.host.act({type: "model.set", modelKey: second});
    images.resolve();
    await until("搬完", () => ctx(place).composer.draft.text.includes("extchat-media://"));
    expect(ctx(place).composer.modelKey).toBe(first);
    expect(place.host.external.shownChat.value).toBeNull();
    say(place, ctx(place).composer.draft.text);
    await answered(place, 1);
    expect(ctx(place).messages.filter((item) => item.kind === "user")).toHaveLength(1);
}, 60_000);

test("草稿带图换边：图片在另一边重新上传、发得出去；图片读不回来就不换，草稿不动", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    await until("会话读完", () => ctx(place).availability.status !== "loading");
    const png = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
    place.host.act({type: "composer.attachmentAdded", localId: "a", kind: "image", file: new File([png], "图.png", {type: "image/png"})});
    const uploaded = await until("内置那边传完", () => {
        const entry = ctx(place).composer.attachments.find((item) => item.localId === "a");
        return entry?.state === "ready" ? entry.target : null;
    });
    const draft = `看这张 ![image #1](${uploaded})`;
    place.host.act({type: "composer.fill", text: draft});
    await choose(place, firstOf(place, "codex"));
    const moved = await until("图片换了地址", () => (ctx(place).composer.draft.text.includes("extchat-media://") ? ctx(place).composer.draft.text : null));
    expect(moved).toStartWith("看这张 ![image #1](extchat-media://");

    await choose(place, "local/m").catch(() => undefined);
    await until("换回内置", () => place.host.external.runtime.value === null);
    expect(ctx(place).composer.draft.text).toContain("sessions://");

    const broken = "![image #1](sessions://nowhere/home/attachments/gone.png)";
    place.host.act({type: "composer.fill", text: broken});
    place.host.act({type: "model.set", modelKey: firstOf(place, "codex")});
    await until("说明没有换", () => place.notices.includes("externalChats.picker.imageStays"));
    expect(place.host.external.runtime.value).toBeNull();
    expect(ctx(place).composer.draft.text).toBe(broken);
}, 60_000);

test("打开没有承载会话的旧外部对话：在原处接着聊、改名、归档、恢复，不为它建会话；重新打开页面还在", async () => {
    const recent = {current: null as string | null};
    const place = await position({recent});
    const chat = await legacy(place, "从前的话");
    const before = await sessionCount(place);
    const opened = place.host.opened.value;
    await place.host.open(chat);
    expect(place.host.sessionId.value).toBe(chat);
    expect(place.host.opened.value).toBe(opened + 1);
    await answered(place, 1);
    expect(ctx(place)).toMatchObject({session: {id: chat, title: "从前的话", profileName: "Codex"}, interaction: {canArchive: true, canRestore: true}});

    say(place, "接着说");
    await answered(place, 2);
    place.host.act({type: "session.rename", sessionId: chat, title: "旧稿"});
    await until("改了名", () => ctx(place).session?.title === "旧稿");
    place.host.act({type: "session.archive", sessionId: chat});
    await until("归了档", () => ctx(place).availability.status === "archived");
    place.host.act({type: "availability.act", action: "restore"});
    await until("恢复了", () => ctx(place).availability.status === "ready");
    expect(await sessionCount(place)).toBe(before);

    const again = await position({recent});
    await again.host.restore();
    expect(again.host.sessionId.value).toBe(chat);
    await answered(again, 2);
});

test("旧外部对话与内置会话来回打开：各是各的消息，晚到的不抢后来的", async () => {
    const place = await position();
    const chat = await legacy(place, "外面的话");
    const session = (await place.host.create())!;
    await place.host.open(chat);
    await answered(place, 1);
    place.host.act({type: "session.select", sessionId: session});
    await until("回到内置会话", () => place.host.sessionId.value === session && ctx(place).availability.status !== "loading");
    expect(ctx(place).messages).toEqual([]);

    // 同一拍里先要会话、再要旧对话：停在后要的那一场。
    const slow = place.host.open(session);
    await place.host.open(chat);
    await slow;
    await answered(place, 1);
    expect(place.host.sessionId.value).toBe(chat);
});

test("删掉正开着的旧外部对话：回到没有选择，最近开着的记录找不到它时静默清掉", async () => {
    const recent = {current: null as string | null};
    const place = await position({recent});
    const chat = await legacy(place, "不要了");
    await place.host.open(chat);
    place.host.act({type: "session.delete", sessionId: chat});
    await until("回到没有选择", () => place.host.sessionId.value === null);
    const list = await place.chats.list({});
    expect(list.ok && list.value.items.some((item) => item.id === chat)).toBe(false);

    recent.current = chat;
    const again = await position({recent});
    await again.host.restore();
    expect(again.host.sessionId.value).toBeNull();
    expect(recent.current).toBeNull();
    expect(again.notices).toEqual([]);
    await again.host.open(chat);
    expect(again.notices).toEqual(["externalChats.actionFailed"]);
});

test("按引擎新开一场：眼前是没说过话的普通对话就用它，说过话的另开一场", async () => {
    const place = await position();
    await place.detect("codex");
    const blank = await place.host.create();
    await until("会话读完", () => ctx(place).availability.status !== "loading");
    expect(await place.host.startWith("external:codex/")).toBe(true);
    expect(place.host.sessionId.value).toBe(blank);
    expect(place.host.external.runtime.value).toBe("codex");
    say(place, "第一句");
    await answered(place, 1);
    expect(await place.host.startWith("external:codex/")).toBe(true);
    expect(place.host.sessionId.value).not.toBe(blank);
    expect(ctx(place).messages).toEqual([]);
});

test("对话藏着时答完：不算看过，未读留着，也不算画在屏幕上（等批准的事项由底部的卡接）；露出来就算看过", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    await choose(place, firstOf(place, "codex"));
    say(place, "你好");
    await answered(place, 1);
    const chat = place.host.external.shownChat.value!;
    const listed = async () => {
        const list = await place.chats.list({});
        return list.ok ? list.value.items.find((item) => item.id === chat) : undefined;
    };
    await until("看着时答完的算看过", async () => (await listed())?.unread === false);

    place.show(false);
    expect(place.host.external.shownChat.value).toBeNull();
    say(place, "再说一句");
    await answered(place, 2);
    await until("服务端也收口了", async () => (await listed())?.running === false);
    // 露出来的那一下才报看过：藏着时先等一个来回，误报的那次会赶在前面到。
    await place.chats.list({});
    expect((await listed())?.unread).toBe(true);

    place.show(true);
    expect(place.host.external.shownChat.value).toBe(chat);
    await until("看过了", async () => (await listed())?.unread === false);
});

test("引擎在设置里关着：新对话与说过话的都拦住发送、字留着、给一步去开启，不启动它的进程", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    await choose(place, firstOf(place, "codex"));
    say(place, "你好");
    await answered(place, 1);
    const asked = (await codex.requests("turn/start")).length;

    place.turnOff("codex");
    say(place, "还在吗");
    const {composer} = ctx(place);
    expect(composer.fault).toMatchObject({title: "externalChats.handoff.disabled.title", actions: [{id: "manage", label: "externalChats.handoff.disabled.enable"}]});
    expect(composer.draft.text).toBe("还在吗");
    place.host.act({type: "availability.act", action: "manage"});
    expect(place.setups).toEqual(["codex:manage"]);

    // 命令“和 Antigravity 说话”打开的新对话：从没问过它，也不去问。
    place.turnOff("antigravity");
    const launched = (await agy.requests()).length;
    expect(await place.host.startWith("external:antigravity/")).toBe(true);
    const before = await sessionCount(place);
    say(place, "在吗");
    expect(ctx(place).composer).toMatchObject({fault: {actions: [{id: "manage"}]}, draft: {text: "在吗"}});
    const list = await place.chats.list({});
    expect(list.ok && list.value.items.some((item) => item.caller === place.host.sessionId.value)).toBe(false);
    expect(await sessionCount(place)).toBe(before);
    expect(await agy.requests()).toHaveLength(launched);
    expect(await codex.requests("turn/start")).toHaveLength(asked);
});
