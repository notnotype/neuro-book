/**
 * 在主对话里用外部模型（docs/specs/agent/external-sessions.md“在主对话里用外部模型”）：真实服务端、真实的内置会话与假的 `codex app-server`、
 * `agy`，断言对话位置拿到的 ctx。模型服务不在场，内置那边的模型由测试给。
 */

import {afterAll, afterEach, beforeAll, beforeEach, expect, test} from "bun:test";
import {EventEmitter} from "node:events";
import {mkdir, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {ComposerModelView} from "@notnotype/nb-agent-ui";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {computed, shallowRef} from "vue";

import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";

import {externalApprovalsContract} from "./shared/external-approvals";
import {externalChatsContract, externalRuntimes} from "./shared/external-chats";
import type {ExternalRuntime} from "./shared/external-chats";
import {agentSessionsContract} from "./shared/remote";
import {installFakeAgy} from "./testing/fake-agy/install";
import type {FakeAgy} from "./testing/fake-agy/install";
import {installFakeCodex} from "./testing/fake-codex/install";
import type {FakeCodex} from "./testing/fake-codex/install";
import {createCodexStatus} from "./web/codex-status";
import {createExternalApprovals} from "./web/external-approvals";
import {createExternalChats, EXTERNAL_RUNTIME_META} from "./web/external-chats";
import type {ExternalEngine} from "./web/external-models";
import type {ModelPicks} from "./web/model-picks";
import {createSessionHost} from "./web/session-host";
import {createUnifiedHost} from "./web/unified-host";
import type {UnifiedHost} from "./web/unified-host";

let tmp = "";
let server: RunningServer;
let codex: FakeCodex;
let agy: FakeAgy;
const origin = (): string => new URL(server.url!).origin;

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
const BUILTIN: ComposerModelView = {key: "local/m", label: "M", supportsImages: true, groupId: "local"};
const live: (() => void)[] = [];
afterEach(() => {
    for (const close of live.splice(0)) close();
});

interface Position {
    readonly host: UnifiedHost;
    readonly picks: {starred: string[]; recent: string[]};
    readonly notices: string[];
    readonly setups: string[];
    /** 引擎问到能不能用、有哪些模型；产品里启动时读本机缓存。 */
    detect(runtime: ExternalRuntime): Promise<void>;
    login(runtime: ExternalRuntime): Promise<unknown>;
    archive(chat: string): Promise<unknown>;
    unhealthy(runtime: ExternalRuntime, code: "not-logged-in" | null): void;
}
let windows = 0;
/** 一个对话位置。`drafts` 传同一份就是重新打开页面。 */
async function position({builtin = true, drafts = new Map<string, string>(), imagesReady = Promise.resolve(), builtinUploads = () => true}: {readonly builtin?: boolean; readonly drafts?: Map<string, string>; readonly imagesReady?: Promise<void>; readonly builtinUploads?: () => boolean} = {}): Promise<Position> {
    windows += 1;
    const page = await openTestWindow(`${origin()}/`, `unified-${String(windows)}`);
    const stop = new AbortController();
    const notices: string[] = [];
    const setups: string[] = [];
    const fail = (code: string, message: string): never => {
        throw new Error(`${code}: ${message}`);
    };
    const text = {t: (value: unknown) => (typeof value === "string" ? value : (value as {key: string}).key), variants: () => []} as never;
    const draftStore = {read: async (id: string) => drafts.get(id) ?? null, write: (id: string, value: string) => void drafts.set(id, value)};
    const upload = async (path: string, file: File) => {
        const response = await fetch(`${origin()}/api/nbook.agent/${path}`, {method: "POST", body: file, headers: {"Content-Type": file.type, "X-Attachment-Name": encodeURIComponent(file.name)}});
        return response.ok ? {ok: true as const, value: await response.json() as never} : {ok: false as const, code: `http-${String(response.status)}`};
    };
    const chatsRemote = page.remote.use(externalChatsContract);
    const sessions = page.remote.use(agentSessionsContract);
    const statuses = {codex: createCodexStatus(chatsRemote, fail, "codex"), antigravity: createCodexStatus(chatsRemote, fail, "antigravity")};
    const broken = shallowRef<Partial<Record<ExternalRuntime, "not-logged-in">>>({});
    const engines = computed((): readonly ExternalEngine[] => externalRuntimes.map((runtime) => ({
        runtime,
        name: EXTERNAL_RUNTIME_META[runtime].name,
        enabled: true,
        failure: broken.value[runtime] === undefined ? statuses[runtime].failure.value : {code: broken.value[runtime]},
        catalog: statuses[runtime].catalog.value,
        overview: statuses[runtime].overview.value,
        loading: statuses[runtime].loading.value,
        loggingIn: false,
        installing: false,
        overrides: {},
    })));
    const record = shallowRef<{starred: string[]; recent: string[]}>({starred: [], recent: []});
    const picks: ModelPicks = {
        current: () => record.value,
        star: () => undefined,
        used: (key) => {
            record.value = {...record.value, recent: [key, ...record.value.recent.filter((item) => item !== key)]};
        },
    };
    const approvals = createExternalApprovals({
        remote: page.remote.use(externalApprovalsContract), sessions, card: () => undefined, translate: (ref) => ref.key,
        notify: (message) => void notices.push(message.key), report: (message) => fail("approvals", message),
        isShown: (chat) => host.external.shownChat.value === chat,
    });
    const schedule = (): (() => void) => () => undefined;
    const native = createSessionHost({
        remote: sessions, project: null, projectName: null, now: () => Date.now(), schedule, text, newId: () => crypto.randomUUID(),
        recent: {read: async () => null, write: () => undefined},
        warnCost: () => 0, resumeMode: () => "merge", rememberRules: async () => ({ok: true}),
        models: () => (builtin ? [BUILTIN] : []), roles: () => null, groups: () => [{id: "local", name: "本机"}], providers: () => null,
        drafts: draftStore,
        attachments: {upload: async (session, file) => (builtinUploads() ? await upload(`sessions/${encodeURIComponent(session)}/attachments`, file) : {ok: false, code: "http-500"})},
        profiles: () => [], copy: () => undefined, openSettings: () => undefined, openRequests: () => undefined, openAddress: () => undefined, openLink: () => undefined,
        skills: {selected: () => undefined, address: () => null}, ownerRoots: new Map(), picks,
        report: fail,
    });
    const host = createUnifiedHost({
        native,
        createLane: (lane) => createExternalChats({
            remote: chatsRemote, approvals, project: null, now: () => Date.now(), schedule, text, formatTime: String, drafts: draftStore, lane, runtimes: statuses,
            attachments: {upload: (scope, file) => upload(`external-chats/attachments/${encodeURIComponent(scope)}`, file)},
            recent: {read: async () => null, write: () => undefined}, pick: {read: async () => null, write: () => undefined},
            copy: () => undefined, openLink: () => undefined, openAddress: () => undefined, openManager: () => undefined,
            defaults: () => ({model: null, effort: null}), executable: () => "", notify: (message) => void notices.push(message.key), report: fail,
        }),
        draftKey: "external-new-test",
        engines: () => engines.value,
        builtinModel: () => builtin,
        picks, text, formatTime: String, now: () => Date.now(), newId: () => crypto.randomUUID(),
        readImage: async (uri) => {
            await imagesReady;
            const inside = /^sessions:\/\/([^/]+)\/home\/attachments\/(.+)$/u.exec(uri);
            const outside = /^extchat-media:\/\/([^/]+)\/(.+)$/u.exec(uri);
            const path = inside !== null ? `sessions/${inside[1]!}/attachments/${inside[2]!}` : `external-chats/media/${outside![1]!}/${outside![2]!}`;
            const response = await fetch(`${origin()}/api/nbook.agent/${path}`);
            return response.ok ? new File([await response.blob()], "image.png", {type: "image/png"}) : null;
        },
        setup: (runtime, action) => void setups.push(`${runtime}:${action}`),
        openExternalSettings: () => void setups.push("settings"),
        notify: (message) => void notices.push(message.key),
        report: fail,
        pageVisible: shallowRef(true),
    });
    await Promise.all([approvals.start(stop.signal), host.start(stop.signal)]);
    const giveBack = host.borrow();
    live.push(() => {
        giveBack();
        host.dispose();
        stop.abort();
        page.close();
    });
    return {
        host, notices, setups,
        get picks() {
            return record.value;
        },
        detect: (runtime) => statuses[runtime].load(),
        login: (runtime) => statuses[runtime].login(),
        archive: (chat) => chatsRemote.archive({chat, archived: true}),
        unhealthy: (runtime, code) => {
            broken.value = code === null ? {} : {[runtime]: code};
        },
    };
}

const until = <T>(what: string, check: () => T): Promise<T> => waitUntil(what, check, {timeoutMs: 20_000}) as Promise<T>;
const ctx = ({host}: Position) => host.ctx.value;
const model = (place: Position, key: string) => ctx(place).composer.models.find((item) => item.key === key);
const choose = async (place: Position, modelKey: string): Promise<void> => {
    place.host.act({type: "model.set", modelKey});
    await until(`换到 ${modelKey}`, () => ctx(place).composer.modelKey === modelKey);
};
const say = (place: Position, text: string): void => {
    place.host.act({type: "composer.draftChanged", text});
    place.host.act({type: "composer.submit", text, delivery: "prompt"});
};
const answered = (place: Position, count: number) => until(`答完 ${String(count)} 句`, () => ctx(place).run.status === "idle" && ctx(place).messages.filter((item) => item.kind === "assistant" && item.text !== "").length === count);
/** 清单里第一个外部模型。 */
const firstOf = (place: Position, runtime: ExternalRuntime): string => ctx(place).composer.models.find((item) => item.groupId === `external:${runtime}`)!.key;

test("新对话里选外部模型：就地开聊，消息、思考档、来源都是外部的；另一边的模型看得见、写着要新开一场；重开那个会话接回来", async () => {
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
    expect(model(place, "local/m")!.locked).toBe("externalChats.picker.needsNewChat");
    expect(model(place, key)!.locked).toBeUndefined();
    await until("会话跟着第一句叫", () => ctx(place).session?.title === "你好呀");
    // 换不过去的选了也不动。
    place.host.act({type: "model.set", modelKey: "local/m"});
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

test("内置对话说过话：外部模型看得见、选不了，选了也不换", async () => {
    const place = await position();
    await place.detect("codex");
    await place.host.create();
    say(place, "先跟内置的说");
    await until("内置会话里有这句话", () => ctx(place).messages.some((item) => item.kind === "user") && ctx(place).run.status === "idle");
    const key = firstOf(place, "codex");
    expect(model(place, key)!.locked).toBe("externalChats.picker.needsNewChat");
    place.host.act({type: "model.set", modelKey: key});
    expect(place.host.external.runtime.value).toBeNull();
    // “新开一场”走得通。
    await place.host.chooseOrStart(key);
    expect(place.host.external.runtime.value).toBe("codex");
    expect(ctx(place).messages).toHaveLength(0);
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
