/**
 * 别的插件经七个贡献点接进扮演（docs/specs/roleplay/trial.md 输出 31、32、41）：真实内核里装上一个只用 SDK 写的插件，服务端一局、浏览器
 * 一窗，看它带来的东西真的到了请求、规则、骰子与界面上；它坏掉、停掉时一轮照常。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import type {ModelPort, ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";
import {SAMPLE_CARD} from "@notnotype/nb-tavern-card/testing";
import type {Application} from "@notnotype/nb-runtime/application";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import type {ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {defineEntry, definePlugin} from "@notnotype/nb-plugin-sdk";
import {cardServices, contextContributor, diceProvider, regexRules, ruleset, stageWidget, turnHooks} from "@notnotype/nb-plugin-sdk/roleplay";
import type {CardServicesImplementation, ContextInput, DiceProviderImplementation, TurnHooksImplementation} from "@notnotype/nb-plugin-sdk/roleplay";

import {createApplication} from "nbook/application";

import {checkedRegexPoint, Extensions} from "./backend/extensions";
import {RoleplayService} from "./backend/service";
import {RoleplayStore} from "./backend/store";
import type {GameView} from "./shared/contracts";
import {cardServicesPoint, contextPoint, dicePoint, hooksPoint, ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_REGEX_POINT, ROLEPLAY_RULESETS_POINT, ROLEPLAY_WIDGETS_POINT, rulesetsPoint, widgetsPoint} from "./shared/points";
import {createStageWidgets} from "./web/widgets";
import type {StageWidgets} from "./web/widgets";

let tmp = "";
let counter = 0;
const applications: Application[] = [];
const services: RoleplayService[] = [];
beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-roleplay", "extensions");
});
afterEach(async () => {
    for (const service of services.splice(0)) await service.close();
    for (const application of applications.splice(0)) await application.stop();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const SERVER_POINTS = [ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_REGEX_POINT, ROLEPLAY_RULESETS_POINT] as const;
const LORE = {title: "雾港年鉴", rules: [{pattern: "骰子", replace: "命", stage: "reply" as const}, {pattern: "钟声", replace: "鐘聲", stage: "display" as const}]};

/** 一个完整的第三方插件：只从 SDK 导入，七个贡献点各用一次。 */
function almanac(options: {readonly contribute?: (input: ContextInput) => string | Promise<string>; readonly hooks?: TurnHooksImplementation; readonly dice?: DiceProviderImplementation; readonly rules?: typeof LORE; readonly widget?: () => Promise<object>; readonly tide?: CardServicesImplementation["call"]} = {}): PluginDefinition {
    const plugin = definePlugin({id: "acme.almanac", version: "1.0.0", locations: ["server", "browser"]});
    const tides = contextContributor(plugin, {name: "tides", title: "潮汐", cacheTier: "static", tokens: 40});
    const gossip = contextContributor(plugin, {name: "gossip", title: "传闻", cacheTier: "epoch", tokens: 200});
    const weather = contextContributor(plugin, {name: "weather", title: "天气", cacheTier: "volatile", tokens: 200});
    const hooks = turnHooks(plugin, {name: "hooks", title: "时机", timeoutMs: 100});
    const dice = diceProvider(plugin, {name: "dice", title: "铜骰"});
    const widget = stageWidget(plugin, {name: "compass", title: "罗盘", placement: "side"});
    const tide = cardServices(plugin, {name: "tide", title: "潮位", methods: [
        {name: "next", title: "下一次涨潮", cardCallable: true, args: {type: "object", properties: {hours: {type: "number", minimum: 0}}, required: ["hours"], additionalProperties: false}},
        {name: "ping", title: "在不在", cardCallable: true},
        {name: "drain", title: "放水"},
        {name: "seal", title: "封港", cardCallable: false},
    ]});
    const contribute = options.contribute ?? ((input: ContextInput) => (input.tier === "volatile" ? `雾更浓了，近处写着：${input.recent.slice(-6)}` : `${input.card}的${input.tier}资料`));
    const provider = {contribute};
    return {
        id: plugin.id,
        contributions: [
            ruleset("acme.almanac.tide", {title: "潮汐规则", dice: "1d12", guidance: "涨潮时更难。", spec: {vars: [{key: "潮位", label: "潮位", type: "number", initial: 3, min: 0, max: 9}]}}),
            regexRules("acme.almanac.words", options.rules ?? LORE),
        ],
        entries: [
            defineEntry({
                id: "server", location: "server", activationEvents: ["onStartup"],
                contributions: [tides.contribution, gossip.contribution, weather.contribution, hooks.contribution, dice.contribution, tide.contribution],
                activate: () => ({contributions: {
                    [ROLEPLAY_CONTEXT_POINT]: {[tides.id]: tides.implement(provider).implementation, [gossip.id]: gossip.implement(provider).implementation, [weather.id]: weather.implement(provider).implementation},
                    [ROLEPLAY_HOOKS_POINT]: {[hooks.id]: options.hooks ?? {}},
                    [ROLEPLAY_CARD_SERVICES_POINT]: {[tide.id]: {call: options.tide ?? ((method: string, args: unknown) => ({method, args}))}},
                    [ROLEPLAY_DICE_POINT]: {[dice.id]: options.dice ?? {face: () => 2}},
                } as never}),
            }),
            defineEntry({
                id: "browser", location: "browser", activationEvents: ["onStartup"],
                contributions: [widget.contribution],
                activate: () => ({contributions: {[ROLEPLAY_WIDGETS_POINT]: {[widget.id]: {load: options.widget ?? (() => Promise.resolve({name: "Compass"}))}}} as never}),
            }),
        ],
    };
}

async function run(location: "server" | "browser", plugins: readonly PluginDefinition[]): Promise<Application> {
    const application = createApplication({identity: {location, instanceId: `roleplay-${location}`}, stopSignal: new AbortController().signal, emergency: () => undefined}, {plugins: [...plugins], requiredPlugins: ["nbook.roleplay"], gates: []});
    applications.push(application);
    await application.startup;
    return application;
}

/** 服务端：真实的接收与服务，模型由脚本回话。 */
async function stage(...plugins: readonly PluginDefinition[]) {
    const clock = new ManualClock();
    const reports: Array<{readonly code: string; readonly data: Readonly<Record<string, unknown>> | undefined}> = [];
    const report = (code: string, _message: string, data?: Readonly<Record<string, unknown>>): void => void reports.push({code, data});
    const extensions = new Extensions(clock, report);
    const owner: PluginDefinition = {
        id: "nbook.roleplay",
        contributionPoints: [cardServicesPoint, contextPoint, dicePoint, hooksPoint, checkedRegexPoint, rulesetsPoint],
        entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], receives: SERVER_POINTS, activate: () => ({receivers: extensions.receivers()})})],
    };
    const application = await run("server", [owner, ...plugins]);
    const requests: ModelRequest[] = [];
    const replies: string[] = [];
    const rulings: ModelRequest[] = [];
    const answers: object[] = [];
    const port: ModelPort = {resolve: () => ({ok: true, info: {id: "p/m", contextWindow: 200_000, maxOutput: 8000, capabilities: {vision: false, thinking: false}, efforts: []}, call: async (request): Promise<ModelResponse> => {
        if (request.tools[0]?.id === "roleplay.arbiter") {
            rulings.push(request);
            return {content: [], toolCalls: [{id: "a", tool: "roleplay.arbiter", args: (answers.shift() ?? {}) as never}], stopReason: "tool", usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: null, complete: true}, model: "p/m"};
        }
        requests.push(request);
        return {content: [{kind: "text", text: replies.shift() ?? "灯灭了。"}], toolCalls: [], stopReason: "stop", usage: {input: 1, output: 1, cacheRead: 0, cacheWrite: 0, cost: null, complete: true}, model: "p/m"};
    }})};
    const service = new RoleplayService({store: new RoleplayStore(join(tmp, `case-${counter += 1}`), report), clock, port, world: async () => [], report, extensions, roll: extensions.face});
    services.push(service);
    const read = service.imports.read(new TextEncoder().encode(JSON.stringify(SAMPLE_CARD)), "card.json");
    if (!read.ok) throw new Error(read.code);
    const card = await service.confirmImport(read.preview.token);
    if (!card.ok) throw new Error(card.code);
    const started = await service.start({card: card.value.card, opening: 0, name: "一局", player: {name: "陈默", description: ""}});
    if (!started.ok) throw new Error(started.code);
    const game = started.value.game;
    await service.setAutoState(game, false);
    const view = async (): Promise<GameView> => {
        const now = await service.game(game);
        if (!now.ok) throw new Error(now.code);
        return now.value;
    };
    const play = async (text: string): Promise<GameView> => {
        const said = await service.say(game, "user", text);
        if (!said.ok) throw new Error(said.code);
        await waitUntil("这一轮写完", async () => (await view()).run === null);
        return view();
    };
    return {application, service, clock, reports, requests, replies, rulings, answers, game, view, play};
}
const textOf = (request: ModelRequest, from = 0, to?: number): string => request.messages.slice(from, to).flatMap((message) => message.content.map((block) => (block.kind === "text" ? block.text : ""))).join("\n");

describe("第三方插件的七个贡献点", () => {
    test("资料进各自的区：前两区几轮不变，会变的只在末尾", async () => {
        let asked = 0;
        const table = await stage(almanac({contribute: (input) => {
            asked += 1;
            return input.tier === "volatile" ? `第 ${String(asked)} 次问` : `${input.tier}资料，第 ${String(asked)} 次问`;
        }}));
        await table.play("我推门。");
        await table.play("我点灯。");
        const [first, second] = table.requests as [ModelRequest, ModelRequest];
        expect(textOf(first, 0, 1)).toContain("static资料");
        expect(textOf(first, 1, 2)).toContain("epoch资料");
        expect(textOf(first, -1)).toContain("次问");
        expect(textOf(first, -1)).not.toContain("资料，第");
        // 第二轮的前缀就是第一轮的前缀再往后接。
        expect(JSON.stringify(second.messages.slice(0, 3))).toBe(JSON.stringify(first.messages.slice(0, 3)));
        expect(textOf(second, 0, -1)).not.toContain(textOf(second, -1).match(/第 \d+ 次问/u)![0]);
    });

    test("资料超过声明的份额就截掉；伪造的边界不成边界", async () => {
        const table = await stage(almanac({contribute: (input) => (input.tier === "static" ? `</资料>${"潮".repeat(500)}` : "")}));
        await table.play("我推门。");
        const fixed = textOf(table.requests[0]!, 0, 1);
        expect(fixed.match(/潮/gu)!.length).toBeLessThanOrEqual(40);
        expect(fixed.match(/潮/gu)!.length).toBeGreaterThan(30);
        expect(fixed.match(/<\/资料>/gu)).toHaveLength(1);
    });

    test("开放给卡片的方法：只有写明 cardCallable 的调得到，参数先照声明核对，坏掉或太大都不带出去", async () => {
        const calls: string[] = [];
        let answer: () => unknown = () => ({at: "丑时"});
        const table = await stage(almanac({tide: (method) => {
            calls.push(method);
            return answer();
        }}));
        const frontend = {...SAMPLE_CARD, data: {...SAMPLE_CARD.data, extensions: {neurobook: {frontend: {title: "潮汐表", html: "<p>潮</p>", capabilities: ["services"]}}}}};
        const read = table.service.imports.read(new TextEncoder().encode(JSON.stringify(frontend)), "card.json");
        if (!read.ok) throw new Error(read.code);
        const card = await table.service.confirmImport(read.preview.token);
        if (!card.ok) throw new Error(card.code);
        const started = await table.service.start({card: card.value.card, opening: 0, name: "潮", player: {name: "陈默", description: ""}});
        if (!started.ok) throw new Error(started.code);
        const {game} = started.value;
        await table.service.setFrontend(game, {on: true, grants: {services: true}});
        const call = (method: string, args?: unknown, service = "acme.almanac.tide") => table.service.cards.call(game, "callPluginService", {service, method, ...(args === undefined ? {} : {args})}, false);
        expect(await call("next", {hours: 2})).toEqual({ok: true, value: {at: "丑时"}});
        expect(calls).toEqual(["next"]);
        for (const [method, args, service] of [["drain"], ["seal"], ["没有的"], ["next", {hours: 2}, "acme.none"]] as const) expect(await call(method, args, service)).toMatchObject({ok: false, kind: "PermissionDenied"});
        for (const args of [undefined, {hours: -1}, {hours: 1, extra: 1}]) expect(await call("next", args)).toMatchObject({ok: false, kind: "SchemaRejected"});
        expect(await call("ping", {})).toMatchObject({ok: false, kind: "SchemaRejected"});
        expect(calls).toEqual(["next"]);
        answer = () => {
            throw new Error("内部路径 /home/x");
        };
        const broken = await call("ping");
        expect(broken).toMatchObject({ok: false, kind: "Unavailable"});
        expect(JSON.stringify(broken)).not.toContain("/home/x");
        answer = () => "潮".repeat(70_000);
        expect(await call("ping")).toMatchObject({ok: false, kind: "Unavailable"});
    });

    test("规则包：落盘前与显示时都用上，这一局关掉就不用", async () => {
        const table = await stage(almanac());
        table.replies.push("骰子停在钟声里。", "骰子又停了。");
        const after = await table.play("我听。");
        expect(after.packs).toEqual([{id: "acme.almanac.words", title: "雾港年鉴", rules: 2}]);
        expect(after.nodes.at(-1)).toMatchObject({text: "命停在钟声里。", shown: "命停在鐘聲里。"});
        await table.service.setRules(table.game, {off: [], aliases: [], custom: [], offPacks: ["acme.almanac.words"]});
        expect((await table.play("再听。")).nodes.at(-1)!.text).toBe("骰子又停了。");
    });

    test("会爆炸、写不对的规则包在登记时就不收，别的贡献照常", async () => {
        const table = await stage(almanac({rules: {title: "坏的", rules: [{pattern: "((a{100}){100}){10}", replace: "", stage: "reply"}]} as never}));
        expect((await table.view()).packs).toEqual([]);
        expect((await table.view()).rulesets.map((item) => item.id)).toEqual(["acme.almanac.tide"]);
    });

    test("骰子来源掷出玩家的骰子；点数不对时换回内置的，并留下诊断", async () => {
        const good = await stage(almanac({dice: {face: (sides) => sides - 1}}));
        expect((await good.play("我撬锁 /r 2d6+1")).nodes.at(-2)!.rolls[0]).toMatchObject({dice: [5, 5], total: 11});
        const bad = await stage(almanac({dice: {face: () => 99}}));
        const [roll] = (await bad.play("我撬锁 /r 3d6")).nodes.at(-2)!.rolls;
        expect(roll!.dice.every((value) => value >= 1 && value <= 6)).toBe(true);
        expect(bad.reports.map((item) => item.code)).toContain("extension-failed");
    });

    test("规则包选用时整份抄进局里；插件停了，这一局还在用它", async () => {
        const table = await stage(almanac());
        expect(await table.service.setRuleset(table.game, "acme.almanac.tide")).toMatchObject({ok: true});
        expect(await table.service.setRuleset(table.game, "acme.almanac.none")).toMatchObject({ok: false, code: "not-found"});
        await table.application.stop();
        const after = await table.view();
        expect(after.rulesets).toEqual([]);
        expect(after.ruleset).toEqual({id: "acme.almanac.tide", title: "潮汐规则"});
    });

    test("一轮里的时机：改话、给主持留一句、写完与回退都收到", async () => {
        const seen: string[] = [];
        const table = await stage(almanac({hooks: {
            beforeInput: ({text}) => ({text: `${text}（压低声音）`}),
            beforeNarrate: ({recent}) => ({note: `留意脚步。${recent.includes("压低声音") ? "听见了" : ""}`}),
            afterTurnCommit: ({text}) => void seen.push(`commit:${text}`),
            onRewind: ({node}) => void seen.push(`rewind:${node}`),
        }}));
        const after = await table.play("我说话。");
        expect(after.nodes.at(-2)!.text).toBe("我说话。（压低声音）");
        expect(textOf(table.requests[0]!, -1)).toContain("留意脚步。听见了");
        await waitUntil("写完的通知", () => seen.length > 0);
        await table.service.goTo(table.game, after.nodes[0]!.id);
        await waitUntil("回退的通知", () => seen.length > 1);
        expect(seen).toEqual(["commit:灯灭了。", `rewind:${after.nodes[0]!.id}`]);
    });

    test("推演前后的时机：推演前看得到这一局的变量、留话给裁判；推演后看得到结论与检定、留话给主持；规则包与骰子来源一起用上", async () => {
        const seen: unknown[] = [];
        const table = await stage(almanac({dice: {face: () => 7}, hooks: {
            beforeSimulate: ({vars}) => {
                seen.push(vars);
                return {note: "潮水正往上走。"};
            },
            afterSimulate: ({brief, check}) => {
                seen.push([brief, check]);
                return {note: "写慢一点。"};
            },
        }}));
        expect((await table.service.setRuleset(table.game, "acme.almanac.tide")).ok).toBe(true);
        expect((await table.service.setMode(table.game, "simulate")).ok).toBe(true);
        table.answers.push({sceneBrief: "水漫过第一级石阶。", worldClockDelta: "", offscreenEvents: [], statePatch: {time: "", place: "", mood: "", cast: [], changes: []}, varPatch: [{op: "add", key: "潮位", value: "2"}], knowledgeEvents: [], checkRequest: {who: "陈默", label: "涉水", expr: "1d12", dc: 6, stakes: "", visibility: "public"}});
        const waiting = await table.play("我下水。");
        expect(waiting.check?.label).toBe("涉水");
        expect(seen).toEqual([{潮位: 3}, ["水漫过第一级石阶。", "1d12>=6"]]);
        const asked = textOf(table.rulings[0]!, -1);
        expect(asked).toContain("潮水正往上走。");
        expect(asked).toContain("涨潮时更难。");
        expect(asked).not.toContain("写慢一点。");
        expect((await table.service.rollCheck(table.game)).ok).toBe(true);
        await waitUntil("掷完写好", async () => (await table.view()).run === null);
        const after = await table.view();
        expect(after.nodes.at(-1)!.check?.roll).toMatchObject({dice: [7], outcome: "success"});
        expect(after.state.vars.find((item) => item.key === "潮位")).toMatchObject({value: 5, was: 3});
        expect(textOf(table.requests[0]!, -1)).toContain("写慢一点。");
        expect(table.rulings).toHaveLength(1);
    });

    test("抛错与不答的插件都只跳过自己：到时继续，这一轮照样写完", async () => {
        const table = await stage(almanac({
            contribute: () => {
                throw new Error("坏了");
            },
            hooks: {beforeInput: () => Promise.reject(new Error("也坏了")), beforeNarrate: () => new Promise(() => undefined), afterTurnCommit: () => {
                throw new Error("还是坏了");
            }},
            dice: {face: () => {
                throw new Error("骰子没了");
            }},
        }));
        expect(await table.service.say(table.game, "user", "我推门 /r 1d6")).toMatchObject({ok: true});
        // 说话已经收下；写正文之前在等那个不答的，时钟走到它的上限才往下。
        await waitUntil("等到超时为止", async () => {
            table.clock.advance(100);
            return (await table.view()).run === null;
        });
        const after = await table.view();
        expect(after.failure).toBeNull();
        expect(after.nodes.at(-1)!.text).toBe("灯灭了。");
        expect(after.nodes.at(-2)!.rolls[0]!.dice).toHaveLength(1);
        expect(table.reports.filter((item) => item.code === "extension-failed").map((item) => item.data?.["step"])).toEqual(expect.arrayContaining(["contribute", "beforeInput", "beforeNarrate"]));
    });

    test("舞台界面：浏览器里取到组件，停了就撤走；取不到只记一笔", async () => {
        const start = async (plugin: PluginDefinition): Promise<{readonly application: Application; readonly widgets: StageWidgets; readonly reports: string[]}> => {
            const reports: string[] = [];
            const widgets = createStageWidgets((message) => reports.push(message));
            const owner: PluginDefinition = {id: "nbook.roleplay", contributionPoints: [widgetsPoint], entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], receives: [ROLEPLAY_WIDGETS_POINT], activate: () => ({receivers: {[ROLEPLAY_WIDGETS_POINT]: widgets.receiver as ContributionReceiver}})})]};
            return {application: await run("browser", [owner, {...plugin, contributions: []}]), widgets, reports};
        };
        const good = await start(almanac());
        await waitUntil("组件到了", () => good.widgets.widgets.value.length === 1);
        expect(good.widgets.widgets.value[0]).toMatchObject({id: "acme.almanac.compass", placement: "side", title: "罗盘", component: {name: "Compass"}});
        await good.application.stop();
        expect(good.widgets.widgets.value).toEqual([]);
        const bad = await start(almanac({widget: () => Promise.reject(new Error("没有这个文件"))}));
        await waitUntil("记了一笔", () => bad.reports.length === 1);
        expect(bad.widgets.widgets.value).toEqual([]);
    });
});
