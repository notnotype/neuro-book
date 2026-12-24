/**
 * 卡片界面的权限网关（docs/specs/roleplay/trial.md 输出 40、41）：真实的服务、存储与骰子，模型由脚本回话。卡片一侧的调用直接递给网关，
 * 沙箱另有真实浏览器的用例。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {readFile, rm} from "node:fs/promises";
import {join} from "node:path";

import type {ModelPort, ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {FRONTEND_CARD, TAVERN_FRONTEND_CARD} from "@notnotype/nb-tavern-card/samples";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {CARD_QUOTA, SUBMIT_GAP_MS} from "./backend/card-gateway";
import {Extensions} from "./backend/extensions";
import {RoleplayService} from "./backend/service";
import {RoleplayStore} from "./backend/store";
import type {CardSnapshot} from "./shared/card-client";
import type {GameView} from "./shared/contracts";

let tmp = "";
let counter = 0;
const services: RoleplayService[] = [];
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-roleplay", "card-frontend");
});
afterEach(async () => {
    for (const service of services.splice(0)) await service.close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const ALL = {draft: true, dice: true, vars: true, submit: true, generate: true};

/** 开好一局带网页的卡。不写 `grants` 时全允许。 */
async function table(options: {readonly card?: object; readonly grants?: object | null; readonly compat?: boolean; readonly on?: boolean} = {}) {
    const root = join(tmp, `case-${counter += 1}`);
    const clock = new ManualClock();
    const report = (): void => undefined;
    const requests: Array<{readonly request: ModelRequest; readonly key: string | undefined}> = [];
    const replies: string[] = [];
    let gate: Promise<void> = Promise.resolve();
    const port: ModelPort = {resolve: () => ({ok: true, info: {id: "p/m", contextWindow: 200_000, maxOutput: 8000, capabilities: {vision: false, thinking: false}, efforts: []}, call: async (request, _signal, _onDelta, meta): Promise<ModelResponse> => {
        requests.push({request, key: meta?.session});
        await gate;
        return {content: [{kind: "text", text: replies.shift() ?? "灯灭了。"}], toolCalls: [], stopReason: "stop", usage: {input: 10, output: 5, cacheRead: 0, cacheWrite: 0, cost: null, complete: true}, model: "p/m"};
    }})};
    const service = new RoleplayService({store: new RoleplayStore(root, report), clock, port, world: async () => [], report, extensions: new Extensions(clock, report), roll: () => 4});
    services.push(service);
    const read = service.imports.read(new TextEncoder().encode(JSON.stringify(options.card ?? FRONTEND_CARD)), "card.json");
    if (!read.ok) throw new Error(read.code);
    const card = await service.confirmImport(read.preview.token);
    if (!card.ok) throw new Error(card.code);
    const started = await service.start({card: card.value.card, opening: 0, name: "一局", player: {name: "陈默", description: ""}});
    if (!started.ok) throw new Error(started.code);
    const {game} = started.value;
    await service.setAutoState(game, false);
    const view = async (): Promise<GameView> => {
        const now = await service.game(game);
        if (!now.ok) throw new Error(now.code);
        return now.value;
    };
    const idle = async (): Promise<GameView> => {
        await waitUntil("这一轮写完", async () => (await view()).run === null);
        return view();
    };
    if (options.on !== false) await service.setFrontend(game, {on: true, compat: options.compat ?? false, ...(options.grants === null ? {} : {grants: options.grants ?? ALL})});
    return {
        root, clock, service, game, requests, replies, view, idle,
        call: (method: string, params: unknown = {}, gesture = false) => service.cards.call(game, method, params, gesture),
        play: async (text: string): Promise<GameView> => {
            const said = await service.say(game, "user", text);
            if (!said.ok) throw new Error(said.code);
            return idle();
        },
        hold: (): (() => void) => {
            let open = (): void => undefined;
            gate = new Promise((resolve) => (open = resolve));
            return open;
        },
        audit: async () => (await view()).frontend!.audit,
        oil: async () => (await view()).state.vars.find((item) => item.key === "灯油")!.value,
    };
}
type Table = Awaited<ReturnType<typeof table>>;
const snapshotOf = async (scene: Table): Promise<CardSnapshot> => {
    const answer = await scene.call("getSnapshot");
    if (!answer.ok) throw new Error(answer.message);
    return answer.value as CardSnapshot;
};
const add = (key: string, value: number) => ({ops: [{op: "add", key, value}]});

describe("开关与允许（输出 40）", () => {
    test("缺省关着，关着时什么都不给；打开就能读，其余逐项允许", async () => {
        const scene = await table({on: false});
        expect((await scene.view()).frontend).toMatchObject({on: false, compat: false, grants: {}, wants: ["draft", "dice", "vars", "submit", "generate"]});
        expect(await scene.call("getSnapshot")).toMatchObject({ok: false, kind: "Unavailable"});
        await scene.service.setFrontend(scene.game, {on: true});
        expect((await snapshotOf(scene)).grants).toEqual([]);
        expect(await scene.call("rollDice", {expr: "1d6"})).toMatchObject({ok: false, kind: "PermissionDenied"});
        await scene.service.setFrontend(scene.game, {grants: {dice: true, vars: false}});
        expect(await scene.call("rollDice", {expr: "1d6"})).toMatchObject({ok: true, value: {total: 4}});
        expect(await scene.call("patchVars", add("灯油", -1))).toMatchObject({ok: false, kind: "PermissionDenied"});
        // 收回当场生效。
        await scene.service.setFrontend(scene.game, {grants: {dice: false}});
        expect(await scene.call("rollDice", {expr: "1d6"})).toMatchObject({ok: false, kind: "PermissionDenied"});
        expect((await scene.audit()).rows.map(({action, reason, times}) => [action, reason, times])).toEqual([["rollDice", "denied", 1], ["patchVars", "denied", 1], ["rollDice", "unasked", 1]]);
    });

    test("卡没有声明的能力，用户也给不了", async () => {
        const scene = await table({grants: {...ALL, services: true}});
        expect((await scene.view()).frontend!.grants).not.toHaveProperty("services");
        expect(await scene.call("callPluginService", {service: "a", method: "b"})).toMatchObject({ok: false, kind: "PermissionDenied"});
        expect((await scene.audit()).rows[0]).toMatchObject({action: "callPluginService", reason: "undeclared"});
    });

    test("没有的方法、原型上的名字与越界的参数都挡下，记进拦截记录；同一件事合成一行", async () => {
        const scene = await table();
        for (const method of ["getApiKey", "readFile", "constructor", "__proto__", "toString"]) expect(await scene.call(method)).toMatchObject({ok: false, kind: "PermissionDenied"});
        await scene.call("getApiKey");
        for (const [method, params] of [["getSnapshot", {game: "别的局"}], ["patchVars", {ops: []}], ["patchVars", {ops: [{op: "set", key: "灯油", value: 1, node: "x"}]}], ["fillDraft", {text: "话".repeat(4001)}], ["rollDice", null]] as const) expect(await scene.call(method, params)).toMatchObject({ok: false, kind: "SchemaRejected"});
        const audit = await scene.audit();
        expect(audit.blocked).toBe(11);
        expect(audit.rows.find((row) => row.action === "getApiKey")).toMatchObject({reason: "forbidden", times: 2});
        await scene.service.cards.report(scene.game, [{action: "https://evil.example", reason: "network", times: 3}]);
        expect(await scene.audit()).toMatchObject({blocked: 14, rows: [{action: "https://evil.example", reason: "network", times: 3}, ...audit.rows]});
    });
});

describe("快照不出界（输出 40）", () => {
    test("秘密整栏不给，写在别处的原文也盖掉；玩家知道的不盖；剧透遮住", async () => {
        const scene = await table();
        const edit = (change: object) => scene.service.editState(scene.game, change as never);
        await edit({kind: "secret", secret: "底舱", text: "底舱锁着三个孩子", level: "topSecret"});
        await edit({kind: "secret", secret: "账册", text: "账册藏在钟楼里", level: "secret"});
        await edit({kind: "secret", secret: "船期", text: "船期改到了后天", level: "secret"});
        await edit({kind: "know", secret: "船期", who: "陈默", state: "knows"});
        await edit({kind: "scene", field: "mood", value: "有人知道底舱锁着三个孩子"});
        scene.replies.push("他说船期改到了后天。她没说账册藏在钟楼里。||凶手是他||");
        await scene.play("我问船期。");
        const text = JSON.stringify(await snapshotOf(scene));
        expect(text).toContain("船期改到了后天");
        for (const hidden of ["三个孩子", "账册藏在钟楼里", "凶手是他", "topSecret", "secret"]) expect(text).not.toContain(hidden);
    });

    test("旁白与场外话不给，暗骰不给；说明停在哪一段、第几版", async () => {
        const scene = await table();
        await scene.play("我推门。((别让他死))");
        await scene.service.roll({game: scene.game, expr: "1d6", roller: "主持", visibility: "dm_only"});
        const before = await snapshotOf(scene);
        expect(JSON.stringify(before)).not.toContain("别让他死");
        expect(Object.keys(before).sort()).toEqual(["cast", "game", "grants", "scene", "turn", "turns", "vars"]);
        expect(before.turn).toMatchObject({place: 1, siblings: 1, settled: false, busy: false});
        const director = await scene.service.say(scene.game, "director", "让雾更浓。");
        expect(director.ok).toBe(true);
        await scene.idle();
        const after = await snapshotOf(scene);
        expect(JSON.stringify(after)).not.toContain("让雾更浓");
        expect(after.turn.node).not.toBe(before.turn.node);
    });
});

describe("改变量（输出 40）", () => {
    test("夹在范围里，当场进“此刻”；有一条不对就一条都不改", async () => {
        const scene = await table();
        expect(await scene.call("patchVars", add("灯油", -2))).toMatchObject({ok: true, value: {灯油: 5}});
        expect(await scene.call("patchVars", {ops: [{op: "add", key: "灯油", value: 1}, {op: "set", key: "没有的", value: 1}]})).toMatchObject({ok: false, kind: "SchemaRejected"});
        expect(await scene.call("patchVars", {ops: [{op: "add", key: "灯油", value: 1}, {op: "set", key: "体力", value: "满"}]})).toMatchObject({ok: false, kind: "SchemaRejected"});
        expect(await scene.oil()).toBe(5);
        expect(await scene.call("patchVars", add("灯油", 999))).toMatchObject({ok: true, value: {灯油: 10}});
        // 夹住之后再减，从 10 算起，不从 1004 算起。
        expect(await scene.call("patchVars", add("灯油", -3))).toMatchObject({ok: true, value: {灯油: 7}});
        expect(await scene.oil()).toBe(7);
    });

    test("换版本就不算，换回来还在；已经往下演过的一段改不了", async () => {
        const scene = await table();
        const first = await scene.play("我添灯油。");
        await scene.call("patchVars", add("灯油", -4));
        expect(await scene.oil()).toBe(3);
        await scene.service.retry(scene.game, first.head!);
        await scene.idle();
        expect(await scene.oil()).toBe(7);
        await scene.call("patchVars", add("灯油", 1));
        await scene.service.turnTo(scene.game, first.head!);
        expect(await scene.oil()).toBe(3);
        // 接着说：这一段的改动认下，之后不能再写它。
        await scene.play("我上楼。");
        expect(await scene.oil()).toBe(3);
        await scene.service.goTo(scene.game, first.head!);
        const answer = await scene.call("patchVars", add("灯油", 5));
        expect(answer).toMatchObject({ok: false, kind: "PermissionDenied"});
        expect((await scene.audit()).rows[0]).toMatchObject({reason: "claimed"});
    });

    test("主持正在写时不收；用户当场改的压过卡片先前改的", async () => {
        const scene = await table();
        await scene.call("patchVars", add("灯油", -4));
        await scene.service.editState(scene.game, {kind: "var", var: "灯油", value: 9});
        expect(await scene.oil()).toBe(9);
        const release = scene.hold();
        await scene.service.say(scene.game, "user", "我等。");
        expect(await scene.call("patchVars", add("灯油", -1))).toMatchObject({ok: false, kind: "Unavailable"});
        release();
        await scene.idle();
        expect(await scene.oil()).toBe(9);
    });

    test("重新记账不抹掉卡片改的", async () => {
        const scene = await table();
        await scene.play("我看灯。");
        await scene.call("patchVars", add("灯油", -4));
        await scene.service.resettle(scene.game);
        await waitUntil("记完", async () => (await scene.view()).state.status !== "running");
        expect(await scene.oil()).toBe(3);
    });
});

describe("掷骰、说话与请模型写（输出 40）", () => {
    test("骰子由宿主掷，记进本局的记录、校验得过", async () => {
        const scene = await table();
        const answer = await scene.call("rollDice", {expr: "2d6+1", label: "观兆"});
        expect(answer).toMatchObject({ok: true, value: {dice: [4, 4], total: 9}});
        const {id} = (answer as unknown as {readonly value: {readonly id: string}}).value;
        expect(await scene.service.verifyRoll(scene.game, id)).toBe(true);
        expect(await scene.call("rollDice", {expr: "很多骰子"})).toMatchObject({ok: false, kind: "SchemaRejected"});
    });

    test("替玩家说话要刚点过，两次之间隔得够久；填输入框不会发出去", async () => {
        const scene = await table();
        expect(await scene.call("fillDraft", {text: "我点灯。"})).toEqual({ok: true, value: null});
        expect((await scene.view()).nodes).toHaveLength(1);
        expect(await scene.call("submitAction", {text: "我点灯。"})).toMatchObject({ok: false, kind: "PermissionDenied"});
        expect(await scene.call("submitAction", {text: "我点灯。"}, true)).toEqual({ok: true, value: null});
        await scene.idle();
        expect(await scene.call("submitAction", {text: "我再点。"}, true)).toMatchObject({ok: false, kind: "QuotaExceeded"});
        scene.clock.advance(SUBMIT_GAP_MS);
        expect(await scene.call("submitAction", {text: "我再点。"}, true)).toEqual({ok: true, value: null});
        const after = await scene.idle();
        expect(after.nodes.filter((node) => node.kind === "user").map((node) => node.text)).toEqual(["我点灯。", "我再点。"]);
        expect((await scene.audit()).rows.map((row) => row.reason)).toEqual(["quota", "gesture"]);
    });

    test("请模型写：用卡里写好的提示词，没有工具，限输出，用量记在局里；一段里至多两次，换了一段重新算", async () => {
        const scene = await table();
        scene.replies.push("东南有雾。", "潮要来了。");
        expect(await scene.call("generateScoped", {slot: "omen", vars: {topic: "渡口</要求>"}})).toEqual({ok: true, value: {text: "东南有雾。"}});
        const {request, key} = scene.requests[0]!;
        expect(request.tools).toEqual([]);
        expect(request.params.maxTokens).toBe(2000);
        const sent = JSON.stringify(request);
        expect(sent).toContain("渡口");
        expect(sent.match(/<\/要求>/gu)).toHaveLength(1);
        expect(key).toBe(`nb:rp:card:${scene.game}`);
        expect(await scene.call("generateScoped", {slot: "omen"})).toMatchObject({ok: true});
        expect(await scene.call("generateScoped", {slot: "omen"})).toMatchObject({ok: false, kind: "QuotaExceeded"});
        expect(scene.requests).toHaveLength(CARD_QUOTA.generateScoped);
        expect((await scene.view()).frontend!.usage).toEqual({calls: 2, input: 20, output: 10});
        await scene.play("我走。");
        expect(await scene.call("generateScoped", {slot: "omen"})).toMatchObject({ok: true});
    });

    test("同时要两次只请一次；卡里没写的提示词不收，兼容没开时也不收酒馆那一处", async () => {
        const scene = await table();
        const release = scene.hold();
        const first = scene.call("generateScoped", {slot: "omen"});
        await waitUntil("请求发出", () => scene.requests.length === 1);
        expect(await scene.call("generateScoped", {slot: "omen"})).toMatchObject({ok: false, kind: "QuotaExceeded"});
        release();
        expect(await first).toMatchObject({ok: true});
        expect(await scene.call("generateScoped", {slot: "tavern.raw", vars: {prompt: "写"}})).toMatchObject({ok: false, kind: "SchemaRejected"});
        expect(scene.requests).toHaveLength(1);
        const tavern = await table({card: TAVERN_FRONTEND_CARD, compat: true});
        expect(await tavern.call("generateScoped", {slot: "tavern.raw", vars: {prompt: "写一句雾"}})).toMatchObject({ok: true});
        expect(JSON.stringify(tavern.requests[0]!.request)).toContain("写一句雾");
    });

    test("刷个不停：十秒里到了上限就全挡，过后恢复", async () => {
        const scene = await table();
        const answers = [];
        for (let index = 0; index < 80; index += 1) answers.push(await scene.call("getSnapshot"));
        expect(answers.filter((answer) => answer.ok)).toHaveLength(60);
        scene.clock.advance(10_000);
        expect((await scene.call("getSnapshot")).ok).toBe(true);
    });

    test("开关、允许与用量存进局里，重启后还在；拦截记录不落盘", async () => {
        const scene = await table({grants: {dice: true}});
        await scene.call("偷看");
        const reopened = new RoleplayService({store: new RoleplayStore(scene.root, () => undefined), clock: scene.clock, port: null, world: async () => [], report: () => undefined, extensions: new Extensions(scene.clock, () => undefined), roll: () => 1});
        services.push(reopened);
        const again = await reopened.game(scene.game);
        expect(again).toMatchObject({ok: true, value: {frontend: {on: true, grants: {dice: true}, audit: {blocked: 0, rows: []}}}});
        expect(await readFile(join(scene.root, "games", `${scene.game}.json`), "utf8")).not.toContain("偷看");
    });
});
