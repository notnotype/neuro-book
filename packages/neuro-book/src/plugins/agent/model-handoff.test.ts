/**
 * 聊到一半换模型的窗口一侧（docs/specs/agent/external-sessions.md“换模型接着聊”）：真实服务端、本机的模型端点、假的 `codex app-server` 与
 * `agy`，断言对话位置拿到的 ctx：浮签走到哪一步、时间线、草稿。服务端怎么交接在 `model-switch.test.ts`。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {ComposerHandoffChoice, ComposerHandoffView, ComposerModelView, MessageView} from "@notnotype/nb-agent-ui";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";

import {fakeEndpoint, localModelSettings} from "./testing/endpoint";
import type {FakeEndpoint} from "./testing/endpoint";
import {installFakeAgy} from "./testing/fake-agy/install";
import type {FakeAgy} from "./testing/fake-agy/install";
import {installFakeCodex} from "./testing/fake-codex/install";
import type {FakeCodex} from "./testing/fake-codex/install";
import {answered, choose, ctx, firstOf, legacy, openPosition, say, sessionCount, until} from "./testing/unified-position";
import type {Position} from "./testing/unified-position";
import {userSettingsContract} from "../settings/shared/contracts";
import {createModelHandoff} from "./web/model-handoff";

let tmp = "";
let server: RunningServer;
let endpoint: FakeEndpoint;
let codex: FakeCodex;
let agy: FakeAgy;
const live: Position[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-model-switch", "window");
    const stateRoot = join(tmp, "state");
    await mkdir(stateRoot, {recursive: true});
    endpoint = fakeEndpoint();
    [codex, agy] = await Promise.all([installFakeCodex(join(tmp, "codex"), process.execPath), installFakeAgy(join(tmp, "agy"), process.execPath)]);
    const local = localModelSettings(endpoint.baseUrl);
    const [provider] = local["nbook.models/providers"] as {models: object[]}[];
    provider!.models.push({id: "blind", enabled: true, contextWindow: 32_000});
    const {items: roles} = local["nbook.models/roles"] as {items: {id: string; model: string | null}[]};
    roles.find(({id}) => id === "fast")!.model = "local/blind";
    await writeFile(join(stateRoot, "settings.json"), JSON.stringify({
        "nbook.network/catalogAutoUpdate": false,
        "nbook.agent/externalApprovalMode": "ask",
        "nbook.agent/codexPath": codex.executable,
        "nbook.agent/antigravityPath": agy.executable,
        ...local,
    }));
    server = await startClaimedServer({
        config: {host: "127.0.0.1", port: 0, stateRoot, logDirectory: join(stateRoot, "logs"), webRoot: null, stopStdin: false, rpcPort: 0, shiftPorts: false, allowedOrigins: [], restartSupervised: false, restarted: false, projects: PROJECT_LIMIT_DEFAULTS},
        plugins: (context) => manifestServerPlugins(context),
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    await server.ready;
}, 60_000);
beforeEach(async () => {
    await Promise.all([codex.behave({limits: SPARE, delayMs: 1}), agy.behave({delayMs: 1})]);
});
afterEach(() => {
    for (const place of live.splice(0)) place.close();
    endpoint.reset();
});
afterAll(async () => {
    server.requestStop("test");
    expect(await server.stopped).toMatchObject({exitCode: 0});
    endpoint.stop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
}, 60_000);

const SPARE = {primary: {usedPercent: 10, windowDurationMins: 300, resetsAt: 4_000_000_000}, secondary: null};
const LOCAL = "local/m";
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");

async function open(options: Parameters<typeof openPosition>[1] = {}): Promise<Position> {
    const place = await openPosition(server.url!, options);
    live.push(place);
    await Promise.all([place.detect("codex"), place.detect("antigravity")]);
    return place;
}
/** 一场跟内置模型说过一句的对话。 */
async function talked(options: Parameters<typeof openPosition>[1] = {}): Promise<Position> {
    const place = await open(options);
    await place.host.create();
    await until("会话读完", () => ctx(place).availability.status !== "loading");
    await choose(place, LOCAL);
    endpoint.scriptFor("主角叫林小满", "记住了。");
    say(place, "主角叫林小满");
    await answered(place, 1);
    return place;
}
const step = (place: Position) => ctx(place).composer.handoff?.step.kind ?? null;
const pick = (place: Position, choice: ComposerHandoffChoice): void => place.host.act({type: "model.handoff", choice});
const settled = (place: Position, key: string) => until(`换到 ${key}`, () => ctx(place).composer.modelKey === key && ctx(place).composer.handoff == null);
/** 时间线写成一行一条；轻痕写成 `→模型`。 */
const lines = (messages: readonly MessageView[]): string[] => messages.flatMap((message) => {
    if (message.kind === "user") return [`用户：${message.blocks.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("")}`];
    if (message.kind === "assistant") return message.text === "" ? [] : ["回复"];
    return message.kind === "system" && message.modelSwitch !== undefined ? [`→${message.modelSwitch.model}${message.modelSwitch.back === undefined ? "" : `（换回 ${message.modelSwitch.back.label}）`}`] : [];
});
const draft = (place: Position): string => ctx(place).composer.draft.text;
const type = (place: Position, text: string): void => place.host.act({type: "composer.draftChanged", text});
async function attach(place: Position): Promise<string> {
    place.host.act({type: "composer.attachmentAdded", localId: "a", kind: "image", file: new File([PNG], "图.png", {type: "image/png"})});
    return until("传完", () => {
        const entry = ctx(place).composer.attachments.find((item) => item.localId === "a");
        return entry?.state === "ready" ? entry.target : null;
    }) as Promise<string>;
}

describe("换过去接着聊", () => {
    test("选了另一边先问一句、什么都不动；确认之后一条时间线接着走，再换一家、再换回来都在；重开还是这样", async () => {
        const place = await talked();
        const session = place.host.sessionId.value!;
        const [codexKey, agyKey] = [firstOf(place, "codex"), firstOf(place, "antigravity")];
        type(place, "写了一半");

        place.host.act({type: "model.set", modelKey: codexKey});
        // 同一刻就给出：选模型浮层收起时浮签已经在。
        expect(ctx(place).composer.handoff).toMatchObject({to: {name: ctx(place).composer.models.find(({key}) => key === codexKey)!.label}, step: {kind: "confirm"}, note: {key: "externalChats.handoff.noteExternal"}});
        expect(ctx(place).composer.modelKey).toBe(LOCAL);
        pick(place, "back");
        expect(ctx(place).composer.handoff).toBeNull();
        expect(ctx(place).composer.modelKey).toBe(LOCAL);

        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        await settled(place, codexKey);
        expect(place.host.sessionId.value).toBe(session);
        expect(draft(place)).toBe("写了一半");
        expect(lines(ctx(place).messages).at(-1)).toEndWith("（换回 M）");
        say(place, "她住在哪？");
        await answered(place, 2);
        expect(lines(ctx(place).messages).map((line) => line.replace(/^→.*/u, "→"))).toEqual(["用户：主角叫林小满", "回复", "→", "用户：她住在哪？", "回复"]);
        expect(new Set(ctx(place).messages.map(({id}) => id)).size).toBe(ctx(place).messages.length);

        place.host.act({type: "model.set", modelKey: agyKey});
        expect(step(place)).toBe("confirm");
        pick(place, "confirm");
        await settled(place, agyKey);
        say(place, "再说一句");
        await answered(place, 3);

        place.host.act({type: "model.set", modelKey: LOCAL});
        expect(ctx(place).composer.handoff!.note).toMatchObject({key: "externalChats.handoff.noteBuiltin"});
        pick(place, "confirm");
        await settled(place, LOCAL);
        expect(place.host.external.runtime.value).toBeNull();
        const whole = ["用户：主角叫林小满", "回复", "→", "用户：她住在哪？", "回复", "→", "用户：再说一句", "回复", "→M"];
        const shown = () => lines(ctx(place).messages).map((line, index, all) => (index === all.length - 1 ? line.replace(/（.*/u, "") : line.replace(/^→.*/u, "→")));
        await until("整场都在", () => shown().length === whole.length);
        expect(shown()).toEqual(whole);
        // 只有最后一道能换回。
        expect(lines(ctx(place).messages).filter((line) => line.includes("换回"))).toHaveLength(1);
        endpoint.scriptFor("主角叫林小满", "接着写。");
        say(place, "接着写");
        await answered(place, 4);

        const again = await open();
        await again.host.open(session);
        await answered(again, 4);
        expect(again.host.external.runtime.value).toBeNull();
        expect(lines(ctx(again).messages).map((line) => line.replace(/^→.*/u, "→"))).toEqual([...whole.map((line) => line.replace(/^→.*/u, "→")), "用户：接着写", "回复"]);
    }, 90_000);

    test("正用着外部时重开：前面内置的、早先几段外部的都在，接着最后一段说；复制得到早先那段的原话", async () => {
        const place = await talked();
        const session = place.host.sessionId.value!;
        for (const [runtime, text] of [["codex", "第二句"], ["antigravity", "第三句"]] as const) {
            const key = firstOf(place, runtime);
            place.host.act({type: "model.set", modelKey: key});
            pick(place, "confirm");
            await settled(place, key);
            say(place, text);
            await answered(place, runtime === "codex" ? 2 : 3);
        }
        const again = await open();
        await again.host.open(session);
        await answered(again, 3);
        expect(again.host.external.runtime.value).toBe("antigravity");
        expect(lines(ctx(again).messages).filter((line) => line.startsWith("用户"))).toEqual(["用户：主角叫林小满", "用户：第二句", "用户：第三句"]);
        const middle = ctx(again).messages.filter((message) => message.kind === "user")[1]!;
        again.host.act({type: "message.copy", messageId: middle.id});
        expect(again.copied).toEqual(["第二句"]);
        say(again, "第四句");
        await answered(again, 4);
    }, 60_000);

    test("连着试几个、一句没说：只留最后一道痕；换回原来的就一道都不留；草稿一直跟着", async () => {
        const place = await talked();
        const traces = () => lines(ctx(place).messages).filter((line) => line.startsWith("→"));
        type(place, "写了一半");
        for (const key of [firstOf(place, "codex"), firstOf(place, "antigravity")]) {
            place.host.act({type: "model.set", modelKey: key});
            pick(place, "confirm");
            await settled(place, key);
        }
        expect(traces()).toHaveLength(1);
        expect(traces()[0]).toEndWith("（换回 M）");
        place.host.act({type: "model.set", modelKey: LOCAL});
        pick(place, "confirm");
        await settled(place, LOCAL);
        expect(traces()).toEqual([]);
        expect(draft(place)).toBe("写了一半");
    }, 60_000);

    test("草稿里的图跟着过去、再跟着回来，都发得出去；换回的模型看不了图时只拦发送，图留着", async () => {
        const blind: ComposerModelView = {key: "local/blind", label: "看不了图", supportsImages: false, groupId: "local"};
        const place = await talked({models: [{key: LOCAL, label: "M", supportsImages: true, groupId: "local"}, blind]});
        const codexKey = firstOf(place, "codex");
        type(place, `看这张 ![image #1](${await attach(place)})`);
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        await settled(place, codexKey);
        expect(draft(place)).toStartWith("看这张 ![image #1](extchat-media://");
        say(place, draft(place));
        await answered(place, 2);

        type(place, `再看 ![image #1](${await attach(place)})`);
        place.host.act({type: "model.set", modelKey: blind.key});
        pick(place, "confirm");
        await settled(place, blind.key);
        expect(draft(place)).toStartWith(`再看 ![image #1](sessions://${place.host.sessionId.value!}/`);
        expect(ctx(place).composer.sendBlockedReason).toMatchObject({key: "externalChats.handoff.noImages"});
        await choose(place, LOCAL);
        await until("放开发送", () => ctx(place).composer.sendBlockedReason === undefined);
        endpoint.scriptFor("主角叫林小满", "看到了。");
        say(place, draft(place));
        await answered(place, 3);
    }, 60_000);
});

describe("换回看不了图的内置角色", () => {
    const blind: ComposerModelView = {key: "local/blind", label: "看不了图", supportsImages: false, groupId: "local"};
    const options = {
        models: [{key: LOCAL, label: "M", supportsImages: true, groupId: "local"}, blind],
        roles: [{key: "role:fast", id: "fast", name: "快", axis: "gradient", modelLabel: "看不了图", status: "ok", effort: null}],
    } as const;

    test("说过话的与还没说过话的都只拦发送；换成看得了图的就放开", async () => {
        for (const spoken of [true, false]) {
            const place = spoken ? await talked(options) : await open(options);
            if (!spoken) {
                await place.host.create();
                await until("会话读完", () => ctx(place).availability.status !== "loading");
            }
            const codexKey = firstOf(place, "codex");
            place.host.act({type: "model.set", modelKey: codexKey});
            if (spoken) pick(place, "confirm");
            await settled(place, codexKey);
            type(place, `看 ![image #1](${await attach(place)})`);
            place.host.act({type: "model.set", modelKey: "role:fast"});
            if (spoken) pick(place, "confirm");
            await settled(place, "role:fast");
            await until("拦着发送", () => ctx(place).composer.sendBlockedReason !== undefined);
            expect(ctx(place).composer.sendBlockedReason).toMatchObject({key: "externalChats.handoff.noImages"});
            expect(draft(place)).toStartWith("看 ![image #1](sessions://");
            // 跟随默认落到的模型看得了图。
            place.host.act({type: "model.set", modelKey: ""});
            await until("放开", () => ctx(place).composer.sendBlockedReason === undefined);
        }
    }, 60_000);
});

describe("还没说完", () => {
    /** 等到这一轮收口、“等说完再换”也撤了；那一刻没有开始换。 */
    const dropped = async (place: Position, key: string): Promise<void> => {
        await until("收口", () => ctx(place).run.status === "idle" && ctx(place).composer.handoffQueued === null);
        expect(ctx(place).composer).toMatchObject({handoff: null, modelKey: key});
    };

    test("等说完再换：内置那一轮出错、被停下都不算说完，不换", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        for (const ending of ["出错", "停下"]) {
            endpoint.scriptFor("主角叫林小满", {status: 401});
            const held = endpoint.holdFor("主角叫林小满");
            say(place, ending);
            await held.arrived;
            await until("在回复", () => ctx(place).run.status === "running");
            place.host.act({type: "model.set", modelKey: codexKey});
            pick(place, "wait");
            expect(ctx(place).composer.handoffQueued).not.toBeNull();
            if (ending === "停下") {
                place.host.act({type: "composer.stop"});
                expect(ctx(place).composer.handoffQueued).toBeNull();
            } else held.release();
            await dropped(place, LOCAL);
            held.release();
        }
        expect(place.host.external.runtime.value).toBeNull();
    }, 60_000);

    test("等说完再换：外部那一轮中断、被别处停下都不算说完，不换", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        await settled(place, codexKey);
        say(place, "先说一句");
        await answered(place, 2);
        await codex.behave({limits: SPARE, delayMs: 200});
        for (const text of ["崩溃", "慢慢说"]) {
            say(place, text);
            await until("在回复", () => ctx(place).run.status === "running");
            place.host.act({type: "model.set", modelKey: LOCAL});
            pick(place, "wait");
            expect(ctx(place).composer.handoffQueued).not.toBeNull();
            if (text === "慢慢说") await place.chats.stop({chat: place.host.external.shownChat.value!});
            await dropped(place, codexKey);
        }
    }, 60_000);

    test("后面还有待发的话时停下马上换：换得过去，待发的留着，换回来还在", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        const held = endpoint.holdFor("主角叫林小满");
        say(place, "慢慢说");
        await held.arrived;
        await until("在回复", () => ctx(place).run.status === "running");
        place.host.act({type: "composer.submit", text: "再写一段", delivery: "followup"});
        await until("待发", () => ctx(place).composer.queued.length === 1);
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "stop");
        await settled(place, codexKey);
        held.release();
        say(place, "在外面说的");
        await answered(place, 2);
        place.host.act({type: "model.set", modelKey: LOCAL});
        pick(place, "confirm");
        await settled(place, LOCAL);
        expect(ctx(place).composer.queued).toMatchObject([{text: "再写一段", held: {}}]);
        expect(lines(ctx(place).messages)).not.toContain("用户：再写一段");
    }, 60_000);

    test("上一句刚说完、待发的还没开口时点停下：等它开口再停；一直不开口也不停在“正在停下”，去问服务端", async () => {
        for (const opens of [true, false]) {
            const waits: (() => void)[] = [];
            const asked: string[] = [];
            let [running, stops] = [false, 0];
            const handoff = createModelHandoff({
                caller: async () => "s", from: () => ({key: LOCAL, name: "M"}), occupied: () => "running",
                stop: () => {
                    if (running) stops += 1;
                    return running;
                },
                canRunQueued: () => true,
                carry: async () => ({ok: true, draft: {land: async () => undefined, undo: () => undefined}}),
                describe: () => ({to: {name: "A"}}) as Omit<ComposerHandoffView, "step">,
                explain: ({code}) => ({title: code, reason: code}),
                occupiedText: () => ({kind: "text", key: "x"}), resync: async () => undefined,
                schedule: (run) => {
                    waits.push(run);
                    return () => undefined;
                },
                report: () => undefined,
                remote: {
                    run: async ({to}: {to: {key: string}}) => {
                        asked.push(to.key);
                        return {ok: true, value: {ok: false, code: "queued"}};
                    },
                    events: {stage: {subscribe: async () => ({ok: false})}},
                } as never,
            });
            handoff.open({key: "external:codex/a", name: "A"});
            handoff.choose("stop");
            expect(handoff.view.value?.step.kind).toBe("settling");
            waits.shift()!();
            running = opens;
            while (waits.length > 0) waits.shift()!();
            if (opens) {
                expect(stops).toBe(1);
                expect(handoff.view.value?.step.kind).toBe("settling");
            } else {
                await until("说明原因", () => handoff.view.value?.step.kind === "failed");
                expect(asked).toEqual(["external:codex/a"]);
            }
            handoff.dispose();
        }
    });

    test("正在回复：等说完再换会排着、能取消；停下马上换等它收口再换", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        endpoint.scriptFor("主角叫林小满", "慢慢说完了。");
        const held = endpoint.holdFor("主角叫林小满");
        say(place, "慢慢说");
        await held.arrived;
        await until("在回复", () => ctx(place).run.status === "running");
        place.host.act({type: "model.set", modelKey: codexKey});
        expect(step(place)).toBe("running");
        pick(place, "wait");
        expect(ctx(place).composer).toMatchObject({handoff: null, handoffQueued: {model: expect.any(String)}});
        pick(place, "unqueue");
        expect(ctx(place).composer.handoffQueued).toBeNull();
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "wait");
        expect(ctx(place).composer.modelKey).toBe(LOCAL);
        held.release();
        await settled(place, codexKey);
        expect(lines(ctx(place).messages).filter((line) => line === "回复")).toHaveLength(2);

        say(place, "你也慢慢说");
        await until("外部在回复", () => ctx(place).run.status === "running");
        place.host.act({type: "model.set", modelKey: LOCAL});
        expect(step(place)).toBe("running");
        pick(place, "stop");
        await settled(place, LOCAL);
        expect(ctx(place).run.status).toBe("idle");
        expect(lines(ctx(place).messages)).toContain("用户：你也慢慢说");
    }, 60_000);

    test("有等批准的：先去处理就收起浮签、审批还在；撤下并换先撤掉审批再换", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        endpoint.scriptFor("主角叫林小满", {tool: "shell", args: {command: "touch made.txt"}});
        place.host.act({type: "approval.set", mode: "ask"});
        await until("改成逐个问", () => ctx(place).composer.approval?.value === "ask");
        say(place, "建个文件");
        await until("等批准", () => ctx(place).pendingInputs.length > 0 && ctx(place).run.status === "waiting");
        place.host.act({type: "model.set", modelKey: codexKey});
        expect(step(place)).toBe("approval");
        pick(place, "review");
        expect(ctx(place).composer.handoff).toBeNull();
        expect(ctx(place).pendingInputs).toHaveLength(1);
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "withdraw");
        await settled(place, codexKey);
        expect(ctx(place).pendingInputs).toHaveLength(0);
    }, 60_000);
});

describe("没换成", () => {
    test("引擎后来在设置里关了，再点“换回”：写的是模型的名字，换不过去并给一步去开启", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        const label = ctx(place).composer.models.find(({key}) => key === codexKey)!.label;
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        await settled(place, codexKey);
        say(place, "在外面说的");
        await answered(place, 2);
        place.host.act({type: "model.set", modelKey: LOCAL});
        pick(place, "confirm");
        await settled(place, LOCAL);

        const settings = await openTestWindow(`${new URL(server.url!).origin}/`, "settings", "nbook.settings");
        const enable = async (value: boolean) => expect(await settings.remote.use(userSettingsContract).edit({key: "nbook.agent/codexEnabled", value})).toMatchObject({ok: true});
        await enable(false);
        place.turnOff("codex");
        expect(ctx(place).composer.models.some(({key}) => key === codexKey)).toBe(false);
        place.host.act({type: "model.set", modelKey: codexKey});
        expect(ctx(place).composer.handoff!.to.name).toBe(label);
        pick(place, "confirm");
        await until("失败了", () => step(place) === "failed");
        expect(ctx(place).composer.handoff!.step).toMatchObject({title: {key: "externalChats.handoff.disabled.title"}, fix: {key: "externalChats.handoff.disabled.enable"}});
        expect(ctx(place).composer.modelKey).toBe(LOCAL);
        pick(place, "fix");
        expect(place.setups).toEqual(["codex:manage"]);
        await enable(true);
        settings.close();
        pick(place, "retry");
        await until("换过去了", () => place.host.external.runtime.value === "codex");
    }, 60_000);

    test("引擎没登录：写明原因、给一步修复，原对话与草稿都没动；修好了再试一次就成", async () => {
        const place = await talked();
        const codexKey = firstOf(place, "codex");
        await codex.behave({limits: SPARE, delayMs: 1, loggedOut: true});
        type(place, "写了一半");
        const before = lines(ctx(place).messages);
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        await until("失败了", () => step(place) === "failed");
        expect(ctx(place).composer.handoff!.step).toMatchObject({title: {key: "externalChats.failure.not-logged-in.title"}, fix: {key: "externalChats.picker.action.login"}});
        expect(ctx(place).composer.modelKey).toBe(LOCAL);
        expect(draft(place)).toBe("写了一半");
        expect(lines(ctx(place).messages)).toEqual(before);
        pick(place, "fix");
        expect(place.setups).toEqual(["codex:login"]);
        await codex.behave({limits: SPARE, delayMs: 1});
        pick(place, "retry");
        await settled(place, codexKey);
        expect(draft(place)).toBe("写了一半");
    }, 60_000);

    test("整理前情时取消：退回原样，交接中发不出话、也换不了别的", async () => {
        const place = await talked();
        endpoint.scriptFor("主角叫林小满", "好。");
        say(place, "长".repeat(13_000));
        await answered(place, 2);
        const [codexKey, agyKey] = [firstOf(place, "codex"), firstOf(place, "antigravity")];
        const summary = endpoint.holdFor("下面是要写成摘要的对话");
        type(place, "写了一半");
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        await summary.arrived;
        await until("写着真的在做的事", () => {
            const now = ctx(place).composer.handoff?.step;
            return now?.kind === "moving" && (now.text as {key: string}).key === "externalChats.handoff.stage.digest";
        });
        expect(ctx(place).interaction).toMatchObject({canSend: false, canChangeRuntime: false});
        const count = ctx(place).messages.length;
        place.host.act({type: "composer.submit", text: "写了一半", delivery: "prompt"});
        place.host.act({type: "model.set", modelKey: agyKey});
        expect(ctx(place).messages).toHaveLength(count);
        pick(place, "cancel");
        expect(ctx(place).composer.handoff!.step).toMatchObject({kind: "moving", cancelling: true});
        await until("退回原样", () => ctx(place).composer.handoff == null);
        summary.release();
        expect(ctx(place).composer.modelKey).toBe(LOCAL);
        expect(draft(place)).toBe("写了一半");
        // 取消之后马上能再来。
        place.host.act({type: "model.set", modelKey: agyKey});
        pick(place, "confirm");
        await settled(place, agyKey);
        expect(draft(place)).toBe("写了一半");
    }, 60_000);

    test("换的时候去了别的会话：不抢眼前的，写了一半的字留在原来那场", async () => {
        const place = await talked();
        const session = place.host.sessionId.value!;
        const codexKey = firstOf(place, "codex");
        type(place, "写了一半");
        place.host.act({type: "model.set", modelKey: codexKey});
        pick(place, "confirm");
        const other = await place.host.create();
        await until("别处是空的", () => ctx(place).availability.status !== "loading" && ctx(place).messages.length === 0);
        expect(place.host.sessionId.value).toBe(other);
        expect(ctx(place).composer.handoff).toBeNull();
        expect(place.host.external.runtime.value).toBeNull();
        place.host.act({type: "session.select", sessionId: session});
        await until("字还在", () => draft(place) === "写了一半");
    }, 60_000);
});

test("旧外部对话说过话之后换到另一边：先问，确认后才建会话接住它，历史一起过去", async () => {
    const recent = {current: null as string | null};
    const place = await open({recent});
    const chat = await legacy(place, "写了一半的场景");
    await place.host.open(chat);
    await answered(place, 1);
    const before = await sessionCount(place);
    place.host.act({type: "model.set", modelKey: LOCAL});
    expect(ctx(place).composer.handoff?.step.kind).toBe("confirm");
    expect(await sessionCount(place)).toBe(before);

    place.host.act({type: "composer.draftChanged", text: "没写完的字"});
    place.host.act({type: "model.handoff", choice: "confirm"});
    await until("换完了", () => ctx(place).composer.handoff == null && place.host.sessionId.value !== chat);
    const session = place.host.sessionId.value!;
    expect(place.host.external.runtime.value).toBeNull();
    expect(ctx(place).composer.draft.text).toBe("没写完的字");
    expect(ctx(place).messages.filter((item) => item.kind === "user").length).toBe(1);
    expect(ctx(place).session?.title).toBe("写了一半的场景");
    expect(await sessionCount(place)).toBe(before + 1);
    expect(recent.current).toBe(session);
    const list = await place.chats.list({});
    expect(list.ok && list.value.items.find((item) => item.id === chat)).toMatchObject({caller: session, returned: true});

    // 从别处按旧的 id 打开：到接住它的会话。
    await place.host.create();
    await place.host.open(chat);
    expect(place.host.sessionId.value).toBe(session);
});

test("旧外部对话换到另一个外部引擎：同一场对话接着聊", async () => {
    const place = await open();
    const chat = await legacy(place, "先问 Codex");
    await place.host.open(chat);
    await answered(place, 1);
    place.host.act({type: "model.set", modelKey: firstOf(place, "antigravity")});
    place.host.act({type: "model.handoff", choice: "confirm"});
    await until("换到 Antigravity", () => place.host.external.runtime.value === "antigravity" && ctx(place).composer.handoff == null);
    await until("前一段读回来", () => ctx(place).messages.filter((item) => item.kind === "user").length === 1);
    say(place, "再问一句");
    await answered(place, 2);
});
