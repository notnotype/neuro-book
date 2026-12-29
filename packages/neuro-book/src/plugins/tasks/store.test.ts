/**
 * 窗口一侧的任务仓库（docs/specs/workbench/background-tasks.md 输出 12 到 14）：真实服务端入口、经 JSON 编解码的远程链路，
 * 每个窗口一份仓库。通知服务换成记录调用的替身：合同只有 `notify` 交回带 `dismiss` 的句柄（workbench/notifications.md 输入），
 * 这里断言的是发了什么、撤回了哪条。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Type} from "typebox";

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {definitionAt, productPlugins} from "nbook/manifest";
import {testTextPort} from "nbook/shared/testing/text-port";
import {contextTable} from "nbook/plugins/commands/shared/context-keys";
import {commandServiceKey, MenuItemRegistry} from "nbook/plugins/commands/shared/contracts";
import type {CommandResult, CommandService} from "nbook/plugins/commands/shared/contracts";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {createCommandRegistry} from "nbook/plugins/commands/shared/registry";
import {publicStateKey} from "nbook/plugins/state/shared/contracts";
import type {PublicStateService} from "nbook/plugins/state/shared/contracts";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {notificationsKey, WORKBENCH_STATUSBAR_ITEMS_POINT, WORKBENCH_VIEWS_POINT} from "nbook/plugins/workbench/shared/contracts";
import type {NotificationInput, Notifications} from "nbook/plugins/workbench/shared/contracts";
import {statusbarItemsPoint} from "nbook/plugins/workbench/shared/items";
import {viewsPoint} from "nbook/plugins/workbench/shared/views";
import type {ViewDeclaration} from "nbook/plugins/workbench/shared/views";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import {ItemRegistry} from "nbook/plugins/workbench/web/items/registry";
import {ActivityItemRegistry} from "nbook/plugins/workbench/web/items/activity-items";
import {createShellChrome} from "nbook/plugins/workbench/web/titlebar/titlebar-source";
import type {ShellChrome} from "nbook/plugins/workbench/web/titlebar/titlebar-source";

import {PUSH_INTERVAL_MS} from "./backend/remote";
import {tasksText} from "./shared/text";
import {tasksWorld} from "./testing/world";
import type {TasksClient, TasksWorld} from "./testing/world";
import type {ListedRow, ProvidedRow, RowsPayload, StopOutcome, TaskProvider} from "./shared/contracts";
import {createRowsStore, locateRow, shownOwnTasks} from "./web/rows";
import type {RowsStore} from "./web/rows";
import {createTasksStore} from "./web/store";
import type {TasksStore} from "./web/store";
import {TASKS_VIEW, TOGGLE_ALL_PROJECTS_COMMAND, tasksBrowserPlugin} from "./web/plugin";
import {tasksCatalogs} from "./web/text";

let root = "";
let counter = 0;
const worlds: TasksWorld[] = [];
const stops: AbortController[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-tasks", "store");
});
afterEach(async () => {
    for (const stop of stops.splice(0)) stop.abort();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

interface Sent {
    readonly input: NotificationInput;
    dismissed: boolean;
}

/** 记录发出的通知与撤回。 */
function recorder(): Notifications & {readonly sent: Sent[]} {
    const sent: Sent[] = [];
    return {
        sent,
        notify: (input) => {
            const entry: Sent = {input, dismissed: false};
            sent.push(entry);
            return {id: `n-${String(sent.length)}`, update: () => undefined, dismiss: () => void (entry.dismissed = true)};
        },
    };
}

async function world(): Promise<TasksWorld> {
    counter += 1;
    const created = await tasksWorld(join(root, `world-${String(counter)}`));
    worlds.push(created);
    return created;
}

/** 一个窗口的仓库，已经订阅并取到第一份清单。`client` 给了就用这个窗口（同一个窗口里另建分组行的仓库时）。 */
async function windowStore(w: TasksWorld, id: string, client?: TasksClient): Promise<{store: TasksStore; notifications: ReturnType<typeof recorder>; reports: string[]}> {
    const notifications = recorder();
    const reports: string[] = [];
    const store = createTasksStore(client ?? await w.window(id), notifications, (message) => reports.push(message));
    const stop = new AbortController();
    stops.push(stop);
    await store.start(stop.signal);
    return {store, notifications, reports};
}

/** 推着时钟等仓库看到某个状态：推送只在时钟到点时发。 */
async function settled(w: TasksWorld, description: string, check: () => boolean): Promise<void> {
    await waitUntil(description, () => {
        w.settings.clock.advance(PUSH_INTERVAL_MS);
        return check();
    });
}

describe("任务仓库", () => {
    test("窗口取到第一份清单时已经结束的算看过、不发通知（输出 13、14）", async () => {
        const w = await world();
        const failed = w.tasks.start({title: "初始化 Skill pdf-tools", retry: () => undefined});
        failed.fail({message: "超时"});
        const done = w.tasks.start({title: "导出"});
        done.succeed();
        const {store, notifications} = await windowStore(w, "a");
        expect(store.items.value).toHaveLength(2);
        expect(store.unseenFailure.value).toBe(false);
        expect(notifications.sent).toEqual([]);
    });

    test("连着时转为失败：发常驻的错误通知，带“重试”与原文；条目有没看过的失败，视图可见后算看过（输出 12 到 14）", async () => {
        const w = await world();
        const {store, notifications} = await windowStore(w, "a");
        const handle = w.tasks.start({title: "初始化 Skill pdf-tools", retry: () => undefined});
        await settled(w, "仓库看到在跑的任务", () => store.running.value.length === 1);
        handle.fail({message: "连不上 registry.npmjs.org（超时）", detail: `  ${"x".repeat(9000)}`});
        await settled(w, "发出失败通知", () => notifications.sent.length === 1);
        const sent = notifications.sent[0]!.input;
        expect(sent).toMatchObject({tone: "error", title: "初始化 Skill pdf-tools", message: "连不上 registry.npmjs.org（超时）", detailTruncated: true});
        expect(sent.detail).toHaveLength(8000);
        expect(sent.action?.label).toEqual(tasksText("list.retry"));
        expect(store.unseenFailure.value).toBe(true);
        store.setViewVisible(true);
        expect(store.unseenFailure.value).toBe(true);
        store.setShown(new Set([handle.id]));
        expect(store.unseenFailure.value).toBe(false);
    });

    test("成功发按时消失的通知，正文没有时写“完成”；已取消、已中断的不发（输出 14）", async () => {
        const w = await world();
        const {store, notifications} = await windowStore(w, "a");
        const ok = w.tasks.start({title: "导出《雾港》"});
        const cancelled = w.tasks.start({title: "导出 PDF", cancellable: true});
        await settled(w, "看到两件在跑", () => store.running.value.length === 2);
        ok.succeed();
        cancelled.cancelled();
        await settled(w, "两件都结束", () => store.running.value.length === 0);
        expect(notifications.sent.map((entry) => entry.input)).toEqual([{tone: "success", title: "导出《雾港》", message: tasksText("outcome.succeeded")}]);
        expect(store.finished.value.map((item) => item.state)).toEqual(expect.arrayContaining(["succeeded", "cancelled"]));
    });

    test("两个窗口各发一条；在一个窗口里重试，两边的失败通知都撤回，新任务顶替旧行（输出 6、14）", async () => {
        const w = await world();
        const a = await windowStore(w, "a");
        const b = await windowStore(w, "b");
        let again: string | null = null;
        const first = w.tasks.start({title: "初始化 Skill pdf-tools", retry: () => {
            again = w.tasks.start({title: "初始化 Skill pdf-tools"}).id;
        }});
        await settled(w, "两个窗口看到在跑", () => a.store.running.value.length === 1 && b.store.running.value.length === 1);
        first.fail({message: "超时"});
        await settled(w, "两个窗口各发一条", () => a.notifications.sent.length === 1 && b.notifications.sent.length === 1);
        await a.store.retry(first.id);
        await settled(w, "两边看到新任务", () => again !== null && [a, b].every((side) => side.store.running.value.some((item) => item.id === again)));
        expect(a.notifications.sent[0]!.dismissed).toBe(true);
        expect(b.notifications.sent[0]!.dismissed).toBe(true);
        expect(b.store.items.value.some((item) => item.id === first.id)).toBe(false);
    });

    test("两次推送之间开始又失败、没有原文的任务照样发失败通知（输出 14 的“上一份里没有它”）", async () => {
        const w = await world();
        const {notifications} = await windowStore(w, "a");
        const handle = w.tasks.start({title: "初始化 Skill docx"});
        handle.fail({message: "registry 拒绝连接"});
        await settled(w, "发出失败通知", () => notifications.sent.length === 1);
        expect(notifications.sent[0]!.input).toMatchObject({tone: "error", title: "初始化 Skill docx", message: "registry 拒绝连接"});
    });

    test("视图可见时，视图画成终态的那几件才算看过；页面不在前台时不算（输出 13、28）", async () => {
        const w = await world();
        const {store} = await windowStore(w, "a");
        store.setViewVisible(true);
        const handle = w.tasks.start({title: "初始化 Skill docx"});
        await settled(w, "看到在跑", () => store.running.value.length === 1);
        handle.fail({message: "超时"});
        await settled(w, "看到失败", () => store.finished.value.length === 1);
        // 分组行还画着它在跑：不算看过。
        expect(store.unseenFailure.value).toBe(true);
        store.setViewVisible(false);
        store.setShown(new Set([handle.id]));
        expect(store.unseenFailure.value).toBe(true);
        store.setViewVisible(true);
        expect(store.unseenFailure.value).toBe(false);
    });

    test("断线期间结束的任务：重连后重取到的清单只建基线、算看过，不发通知（输出 13、14）", async () => {
        const w = await world();
        const {store, notifications} = await windowStore(w, "a");
        const handle = w.tasks.start({title: "初始化 Skill docx"});
        await settled(w, "看到在跑", () => store.running.value.length === 1);
        w.link("a").disconnect();
        handle.fail({message: "超时"});
        expect(await w.link("a").reconnect()).toMatchObject({ok: true});
        await settled(w, "重连后看到失败", () => store.finished.value.length === 1);
        expect(notifications.sent).toEqual([]);
        expect(store.unseenFailure.value).toBe(false);
        // 基线建好以后照常比较：之后结束的发通知。
        w.tasks.start({title: "导出"}).succeed();
        await settled(w, "之后的成功发通知", () => notifications.sent.length === 1);
    });

    test("订阅建好之前入口就停了：退订，不取清单、不再接收推送", async () => {
        const w = await world();
        const client = await w.window("a");
        const store = createTasksStore(client, recorder(), () => undefined);
        const stop = new AbortController();
        stop.abort();
        await store.start(stop.signal);
        w.tasks.start({title: "导出"});
        for (let step = 0; step < 4; step += 1) w.settings.clock.advance(PUSH_INTERVAL_MS);
        // 同一条链路上的消息按序到达：这次调用的回应到了，之前排上的推送也都送到了。
        expect((await client.own({})).ok).toBe(true);
        expect(store.items.value).toEqual([]);
    });

    test("在跑的按开始时刻、结束的按结束时刻，各自新的在前；取消与移除交给服务端", async () => {
        const w = await world();
        const {store} = await windowStore(w, "a");
        const older = w.tasks.start({title: "早开始的", cancellable: true});
        w.settings.clock.advance(1_000);
        const newer = w.tasks.start({title: "晚开始的"});
        const ended = w.tasks.start({title: "先结束的"});
        ended.succeed();
        w.settings.clock.advance(1_000);
        const later = w.tasks.start({title: "后结束的"});
        later.succeed();
        await settled(w, "看到四件", () => store.items.value.length === 4);
        expect(store.running.value.map((item) => item.id)).toEqual([newer.id, older.id]);
        expect(store.finished.value.map((item) => item.id)).toEqual([later.id, ended.id]);
        await store.cancel(older.id);
        expect(older.signal.aborted).toBe(true);
        await store.remove(ended.id);
        await settled(w, "移除推到窗口", () => !store.items.value.some((item) => item.id === ended.id));
        await store.clearFinished();
        await settled(w, "清除推到窗口", () => store.finished.value.length === 0);
    });
});

describe("分组行的仓库（输出 22–26）", () => {
    const row = (id: string, over: Partial<ProvidedRow> = {}): ProvidedRow => ({id, title: `行 ${id}`, state: "running", kind: "work", kindLabel: "工作", form: "once", owner: {kind: "app"}, startedAt: 1_000, stoppable: true, ...over});

    /** 一家测试提供方：`answer` 定停止的结果。 */
    function provider(rows: readonly ProvidedRow[], answer: (id: string) => Promise<StopOutcome>): TaskProvider {
        return {rows: () => rows, subscribe: () => () => undefined, stop: (id) => answer(id)};
    }

    /** 一个窗口的分组行仓库。命令表缺省是空的真命令表；`remote` 给了就用它（同一条链路上做往返，或包一层改时序）。 */
    async function rowsStore(w: TasksWorld, project: string | null, options: {readonly remote?: TasksClient; readonly commands?: Pick<CommandService, "get" | "execute">; readonly signal?: AbortSignal} = {}) {
        const notifications = recorder();
        const reports: string[] = [];
        const rows = createRowsStore({
            remote: options.remote ?? await w.window("a"),
            project,
            commands: options.commands ?? createCommandRegistry({contextKeys: contextTable({}), report: () => undefined}),
            notifications,
            report: (message) => void reports.push(message),
        });
        const stop = new AbortController();
        stops.push(stop);
        rows.start(options.signal ?? stop.signal);
        return {rows, notifications, reports};
    }

    /** 推着时钟在同一条链路上往返几次：仓库要是订阅过、读过，结果这时都已送到（同一条链路上的消息按序到达）。 */
    async function drain(w: TasksWorld, client: TasksClient): Promise<void> {
        for (let step = 0; step < 3; step += 1) {
            w.settings.clock.advance(PUSH_INTERVAL_MS);
            expect((await client.own({})).ok).toBe(true);
        }
    }

    const keys = (payload: RowsPayload | null): string[] => (payload?.groups ?? []).flatMap((group) => [...(group.kind === "session" && group.head !== null ? [group.head.key] : []), ...group.rows.map((item) => item.key)]);

    async function payloadWhere(w: TasksWorld, rows: RowsStore, description: string, check: (payload: RowsPayload) => boolean): Promise<RowsPayload> {
        await settled(w, description, () => rows.payload.value !== null && check(rows.payload.value));
        return rows.payload.value!;
    }

    test("视图可见时才订阅；范围换成全部项目时换一代订阅，别的项目的行出现、elsewhere 归零", async () => {
        const w = await world();
        w.tasks.start({title: "雾港的", owner: {kind: "project", project: "p-fog", title: "雾港"}});
        w.tasks.start({title: "长夜的", owner: {kind: "project", project: "p-night", title: "长夜"}});
        const client = await w.window("a");
        const {rows} = await rowsStore(w, "p-fog", {remote: client});
        await drain(w, client);
        expect(rows.payload.value).toBeNull();
        rows.setVisible(true);
        const current = await payloadWhere(w, rows, "当前项目的行", (payload) => payload.groups.length === 1);
        expect(current).toMatchObject({elsewhere: 1, groups: [{kind: "project", project: "p-fog"}]});
        rows.setAll(true);
        const all = await payloadWhere(w, rows, "全部项目的行", (payload) => payload.groups.length === 2);
        expect(all.elsewhere).toBe(0);
        expect(all.groups.map((group) => (group as {project: string}).project)).toEqual(["p-fog", "p-night"]);
        rows.setAll(false);
        await payloadWhere(w, rows, "回到当前项目", (payload) => payload.groups.length === 1);
    });

    test("停止：被拒写提供方给的原因，结果未知与已不在各写一句；结果回来之前记在 stopping 里", async () => {
        const w = await world();
        let release: ((value: StopOutcome) => void) | null = null;
        (await w.owner("a")).tasks.provide(provider([row("no"), row("slow"), row("gone")], (id) => (id === "no" ? Promise.resolve({kind: "rejected", reason: "已经结束"}) : id === "slow" ? new Promise((resolve) => {
            release = resolve;
        }) : Promise.resolve({kind: "accepted"}))));
        const {rows, notifications} = await rowsStore(w, null);
        rows.setVisible(true);
        const payload = await payloadWhere(w, rows, "三行", (next) => keys(next).length === 3);
        const key = (id: string) => keys(payload).find((item) => item.endsWith(`:${id}`))!;
        await rows.stop(key("no"), "行 no");
        expect(notifications.sent.at(-1)!.input).toMatchObject({tone: "warning", title: "行 no", message: "已经结束"});
        // 提供方迟迟不给结果的那 10 秒由 providers.test.ts 测（这里推时钟会让测试场地的链路心跳到期）；这里让它自己交回未知。
        const slow = rows.stop(key("slow"), "行 slow");
        expect(rows.stopping.value.has(key("slow"))).toBe(true);
        await waitUntil("提供方收到停止", () => release !== null);
        release!({kind: "unknown"});
        await slow;
        expect(rows.stopping.value.has(key("slow"))).toBe(false);
        expect(notifications.sent.at(-1)!.input).toMatchObject({tone: "warning", message: tasksText("stop.unknown")});
        await rows.stop(key("gone").replace(/:gone$/u, ":missing"), "没有的行");
        expect(notifications.sent.at(-1)!.input).toMatchObject({tone: "info", message: tasksText("stop.gone")});
    });

    test("打开：只执行命令表里由这家提供方贡献的命令，没登记的、别家贡献的都不执行；命令失败写它给的原因", async () => {
        const w = await world();
        const executed: string[] = [];
        const commands = createCommandRegistry({contextKeys: contextTable({}), report: () => undefined});
        const define = (id: string, source: string, result: CommandResult<unknown> = {ok: true, value: null}) => {
            const registered = commands.register({id, source, declaration: {title: {"zh-CN": "测试", "en-US": "Test"}, description: "test command", args: Type.Object({sessionId: Type.Optional(Type.String())}, {additionalProperties: false}), effect: "read"}, run: () => {
                executed.push(id);
                return result;
            }});
            expect(registered).toMatchObject({ok: true});
        };
        define("nbook.agent.focus-session", "nbook.agent");
        define("nbook.agent.broken", "nbook.agent", {ok: false, code: "execution-error", reason: "会话打不开"});
        // 内置插件的命令 id 只要求 `nbook.<域>.<动作>`：别的内置插件能登记一条 `nbook.agent.` 开头的命令，前缀不证明归属。
        define("nbook.agent.spoofed", "nbook.editor");
        const {rows, notifications} = await rowsStore(w, null, {commands});
        await rows.open({command: "nbook.agent.spoofed"}, "nbook.agent", "冒名的");
        await rows.open({command: "nbook.agent.missing"}, "nbook.agent", "没登记的");
        expect(executed).toEqual([]);
        expect(notifications.sent.map((entry) => entry.input)).toEqual([
            {tone: "warning", title: "冒名的", message: tasksText("open.unavailable")},
            {tone: "warning", title: "没登记的", message: tasksText("open.unavailable")},
        ]);
        await rows.open({command: "nbook.agent.focus-session", args: {sessionId: "s1"}}, "nbook.agent", "第十二章修订");
        expect(executed).toEqual(["nbook.agent.focus-session"]);
        const before = notifications.sent.length;
        await rows.open({command: "nbook.agent.broken"}, "nbook.agent", "坏的");
        expect(notifications.sent.length).toBe(before + 1);
        expect(notifications.sent.at(-1)!.input).toMatchObject({tone: "warning", title: "坏的", message: "会话打不开"});
    });

    test("换范围之后，旧范围迟到的读不盖住新范围的行", async () => {
        const w = await world();
        w.tasks.start({title: "雾港的", owner: {kind: "project", project: "p-fog", title: "雾港"}});
        w.tasks.start({title: "长夜的", owner: {kind: "project", project: "p-night", title: "长夜"}});
        const client = await w.window("a");
        // 只把当前项目范围的读挂住：它在换成全部项目之后才回来。
        let hold: (() => void) | null = null;
        let lateDone = false;
        const slow = new Proxy(client, {get: (target, key, receiver) => (key === "rows" ? async (input: Parameters<TasksClient["rows"]>[0]) => {
            if (input.all) return target.rows(input);
            await new Promise<void>((resolve) => {
                hold = resolve;
            });
            const result = await target.rows(input);
            lateDone = true;
            return result;
        } : Reflect.get(target, key, receiver))});
        const {rows} = await rowsStore(w, "p-fog", {remote: slow});
        rows.setVisible(true);
        await waitUntil("当前项目的读挂住", () => hold !== null);
        rows.setAll(true);
        await payloadWhere(w, rows, "全部项目的行", (payload) => payload.groups.length === 2);
        hold!();
        await waitUntil("旧范围的读回来", () => lateDone);
        await drain(w, client);
        expect(rows.payload.value!.groups.map((group) => (group as {project: string}).project)).toEqual(["p-fog", "p-night"]);
    });

    test("视图隐藏时放掉订阅、不再更新，再显示时重新订阅并取到最新的；入口在 start 之前就停了的不订阅", async () => {
        const w = await world();
        w.tasks.start({title: "第一件"});
        const client = await w.window("a");
        const {rows} = await rowsStore(w, null, {remote: client});
        rows.setVisible(true);
        await payloadWhere(w, rows, "第一件", (payload) => keys(payload).length === 1);
        rows.setVisible(false);
        w.tasks.start({title: "第二件"});
        await drain(w, client);
        expect(keys(rows.payload.value)).toHaveLength(1);
        rows.setVisible(true);
        await payloadWhere(w, rows, "再显示时取到两件", (payload) => keys(payload).length === 2);

        const stopped = new AbortController();
        stopped.abort();
        const other = await w.window("b");
        const late = await rowsStore(w, null, {remote: other, signal: stopped.signal});
        late.rows.setVisible(true);
        await drain(w, other);
        expect(late.rows.payload.value).toBeNull();
    });

    test("输出 28：提供方的行从在跑变成失败，不发结束通知、不算没看过的失败；自己的任务照常发（对照）", async () => {
        const w = await world();
        const own = await windowStore(w, "a");
        let current: readonly ProvidedRow[] = [row("job")];
        let notify: () => void = () => undefined;
        (await w.owner("a")).tasks.provide({rows: () => current, subscribe: (listener) => {
            notify = listener;
            return () => undefined;
        }, stop: async () => ({kind: "accepted"})});
        // 提供方的行若混进了自己的任务，会在通知、`items` 与没看过的失败三处露出来。
        own.store.setViewVisible(true);
        await settled(w, "后台工作里数到提供方的这一行", () => own.store.background.value.count === 1);
        current = [row("job", {state: "failed", message: "出错了", endedAt: 5_000})];
        notify();
        await settled(w, "后台工作里不再有它", () => own.store.background.value.count === 0);
        expect(own.notifications.sent).toEqual([]);
        expect(own.store.items.value).toEqual([]);
        expect(own.store.unseenFailure.value).toBe(false);
        // 对照：自己的任务失败，同一个窗口同一条路上照常发通知、算没看过的失败。
        w.tasks.start({title: "自己的"}).fail({message: "超时"});
        await settled(w, "自己的失败发出通知", () => own.notifications.sent.length === 1);
        expect(own.store.unseenFailure.value).toBe(true);
    });

    test("验收 10：别的项目的失败在当前项目范围里画不出来，不算看过；切到全部项目画出来才算；来回切换不撤回它的失败通知", async () => {
        const w = await world();
        const client = await w.window("a");
        const own = await windowStore(w, "a", client);
        const {rows} = await rowsStore(w, "p-a", {remote: client});
        // 视图做的事：可见时把画成终态的自己的任务交给任务仓库（TasksView 的 `shown`）。
        const show = () => own.store.setShown(shownOwnTasks(rows.payload.value, rows.collapsed.value));
        own.store.setViewVisible(true);
        rows.setVisible(true);
        const handle = w.tasks.start({title: "导出《长夜》", owner: {kind: "project", project: "p-b", title: "长夜"}});
        await settled(w, "看到在跑", () => own.store.running.value.length === 1);
        handle.fail({message: "超时"});
        await settled(w, "发出失败通知", () => own.notifications.sent.length === 1);
        await payloadWhere(w, rows, "当前项目范围里什么都没有", (payload) => payload.groups.length === 0 && payload.elsewhere === 0);
        show();
        expect(own.store.unseenFailure.value).toBe(true);
        rows.setAll(true);
        await payloadWhere(w, rows, "全部项目里有长夜", (payload) => payload.groups.some((group) => group.kind === "project" && group.project === "p-b"));
        show();
        expect(own.store.unseenFailure.value).toBe(false);
        rows.setAll(false);
        await payloadWhere(w, rows, "回到当前项目", (payload) => payload.groups.length === 0);
        show();
        expect(own.store.unseenFailure.value).toBe(false);
        expect(own.notifications.sent[0]!.dismissed).toBe(false);
    });
});

describe("定位到一行", () => {
    const at = (minute: number): string => new Date(Date.UTC(2026, 0, 1, 10, minute)).toISOString();
    const row = (key: string, extra: Partial<ListedRow>): ListedRow => ({key, source: {kind: "own", id: key}, kind: "nbook.tasks.task", kindLabel: null, title: key, message: null, state: "running", progress: null, startedAt: at(0), endedAt: null, foreground: false, stoppable: false, open: null, own: null, ...extra});
    const own = {id: "x", cancellable: false, cancelRequested: false, retryable: false, hasDetail: false};

    test("在跑的取开始得最晚的后台工作，跳过前台的行；失败的只取自己的、结束得最晚的；没有时为 null", () => {
        const payload: RowsPayload = {version: 1, more: 0, elsewhere: 0, groups: [
            {kind: "session", session: "s", title: "会话", open: null, head: null, waiting: false, rows: [row("chat", {foreground: true, startedAt: at(50)}), row("captcha", {state: "waiting", startedAt: at(20)})]},
            {kind: "app", rows: [row("old", {startedAt: at(10)}), row("mine-early", {state: "failed", own, endedAt: at(30)}), row("mine-late", {state: "failed", own, endedAt: at(35)}), row("provider", {state: "failed", endedAt: at(40)})]},
        ]};
        expect(locateRow(payload, "running")).toEqual({group: "session:s", row: "captcha"});
        expect(locateRow(payload, "failed")).toEqual({group: "app", row: "mine-late"});
        expect(locateRow({...payload, groups: []}, "running")).toBeNull();
    });

    /** 手控的远程：订阅与读的结果由用例给，推送由用例发。 */
    function manualRows() {
        const subscriptions: Array<{push(payload: RowsPayload): void; end(): void}> = [];
        let readable = true;
        let current: RowsPayload = page([]);
        const remote = {
            rows: async () => (readable ? {ok: true, value: current} : {ok: false, code: "disconnected"}),
            events: {rowsChanged: {subscribe: async (_filter: unknown, push: (payload: RowsPayload) => void, options: {onEnd(reason: string): void}) => {
                if (!readable) return {ok: false, code: "disconnected"};
                subscriptions.push({push, end: () => options.onEnd("provider-stopped")});
                return {ok: true, value: {release: () => undefined}};
            }}},
        } as unknown as Parameters<typeof createRowsStore>[0]["remote"];
        const rows = createRowsStore({remote, project: null, commands: {} as Pick<CommandService, "get" | "execute">, notifications: recorder(), report: () => undefined});
        return {rows, subscriptions, setReadable: (next: boolean) => void (readable = next), setCurrent: (next: RowsPayload) => void (current = next)};
    }
    const page = (listed: ListedRow[]): RowsPayload => ({version: 1, groups: listed.length === 0 ? [] : [{kind: "app", rows: listed}], more: 0, elsewhere: 0});

    test("视图重新显示时不在隐藏之前的旧行里找：等这一代的行到了再定位，并展开它的组", async () => {
        const {rows, setCurrent} = manualRows();
        setCurrent(page([row("old", {})]));
        rows.setVisible(true);
        await waitUntil("第一次读到行", () => rows.payload.value !== null);
        rows.toggleGroup("app");
        rows.setVisible(false);
        rows.locate("running");
        setCurrent(page([row("old", {}), row("new", {startedAt: at(5)})]));
        rows.setVisible(true);
        expect(rows.located.value).toBeNull();
        await waitUntil("定位完成", () => rows.located.value !== null);
        expect(rows.located.value).toEqual({row: "new"});
        expect(rows.collapsed.value.has("app")).toBe(false);
    });

    test("订不上或订阅中途结束时报读取失败；重试读到后清掉", async () => {
        const {rows, subscriptions, setReadable} = manualRows();
        setReadable(false);
        rows.setVisible(true);
        await waitUntil("读取失败", () => rows.failed.value);
        expect(rows.payload.value).toBeNull();
        setReadable(true);
        rows.reload();
        await waitUntil("读到行", () => rows.payload.value !== null);
        expect(rows.failed.value).toBe(false);
        subscriptions[0]!.end();
        expect(rows.failed.value).toBe(true);
        expect(rows.payload.value).toBeNull();
    });
});

describe("窗口的范围开关与状态栏条目（输出 26、27）", () => {
    interface Shell {
        chrome: ShellChrome | null;
        declaration: ViewDeclaration | null;
        state: PublicStateService | null;
        commands: CommandService | null;
    }

    /** 窗口里的工作台替身：只定义“后台任务”要贡献进去的点、提供通知服务（记录调用），并用真的外壳 chrome 求值视图头的动作；视图与条目不挂页面。 */
    function workbenchStandIn(taken: Shell): PluginDefinition {
        const sink = {published: () => undefined, revoke: () => undefined};
        return {
            id: "nbook.workbench",
            contributionPoints: [viewsPoint, statusbarItemsPoint],
            entries: [defineEntry({
                id: "browser",
                location: "browser",
                activationEvents: ["onStartup"],
                dependencies: [{key: commandServiceKey}, {key: publicStateKey}],
                provides: [notificationsKey],
                receives: [WORKBENCH_VIEWS_POINT, WORKBENCH_STATUSBAR_ITEMS_POINT],
                activate: (context) => {
                    const state = context.services.require(publicStateKey);
                    const items = () => new ItemRegistry([], state, () => undefined, context.signal);
                    taken.state = state;
                    taken.commands = context.services.require(commandServiceKey);
                    taken.chrome = createShellChrome({commands: taken.commands, state, statusItems: items(), titleItems: items(), activityItems: new ActivityItemRegistry([], state, context.signal), titlebarMenu: new MenuItemRegistry([], context.signal), viewTitle: new MenuItemRegistry([], context.signal), platform: "other", signal: context.signal});
                    taken.declaration = context.declarations.list<ViewDeclaration>(WORKBENCH_VIEWS_POINT).find((entry) => entry.id === TASKS_VIEW)?.declaration ?? null;
                    return {services: [provideService(notificationsKey, recorder())], receivers: {[WORKBENCH_VIEWS_POINT]: sink, [WORKBENCH_STATUSBAR_ITEMS_POINT]: sink}};
                },
            })],
        };
    }

    /** 起一个装着真的状态、命令与“后台任务”浏览器入口的窗口。 */
    async function shellWindow(w: TasksWorld): Promise<{chrome: ShellChrome; declaration: ViewDeclaration; state: PublicStateService; commands: CommandService}> {
        const taken: Shell = {chrome: null, declaration: null, state: null, commands: null};
        const known = new Map(productPlugins.map((plugin) => [plugin.id, plugin]));
        const browser = (plugin: PluginDefinition): PluginDefinition => definitionAt("browser", known.get(plugin.id)!, plugin);
        await w.settings.window("a", [statePlugin, commandsPlugin, tasksBrowserPlugin].map(browser).concat([workbenchStandIn(taken)]));
        const {chrome, declaration, state, commands} = taken;
        if (chrome === null || declaration === null || state === null || commands === null) throw new Error("the window did not take shape");
        return {chrome, declaration, state, commands};
    }

    test("命令 nbook.tasks.toggle-all-projects：范围在当前项目与全部项目之间切换，视图头的开关跟着按下与松开", async () => {
        const w = await world();
        const {chrome, declaration, commands} = await shellWindow(w);
        const actions = declaration.actions ?? [];
        const toggle = async () => {
            const result = await commands.execute(TOGGLE_ALL_PROJECTS_COMMAND, {}, {source: "user"});
            expect(result).toMatchObject({ok: true});
        };
        const button = () => chrome.viewActions(TASKS_VIEW, actions, testTextPort("zh-CN", {"nbook.tasks": tasksCatalogs, "nbook.workbench": workbenchCatalogs}), {viewId: TASKS_VIEW, generation: 1}).buttons.find((entry) => entry.command === TOGGLE_ALL_PROJECTS_COMMAND);
        expect(button()).toMatchObject({title: "显示全部项目", pressed: false, disabledReason: null});
        await toggle();
        expect(button()).toMatchObject({pressed: true});
        await toggle();
        expect(button()).toMatchObject({pressed: false});
    });

    test("输出 27：状态栏条目在自己没有任务、只有提供方的后台在跑行时出现；只剩前台的行时不出现", async () => {
        const w = await world();
        const {state} = await shellWindow(w);
        const nonEmpty = () => {
            const read = state.read("nbook.tasks/nonEmpty");
            return read.status === "ready" ? read.value : undefined;
        };
        const row = (id: string, over: Partial<ProvidedRow> = {}): ProvidedRow => ({id, title: `行 ${id}`, state: "running", kind: "work", kindLabel: "工作", form: "once", owner: {kind: "app"}, startedAt: 1_000, stoppable: true, ...over});
        let current: readonly ProvidedRow[] = [row("fg", {foreground: true})];
        let notify: () => void = () => undefined;
        (await w.owner("a")).tasks.provide({rows: () => current, subscribe: (listener) => {
            notify = listener;
            return () => undefined;
        }, stop: async () => ({kind: "accepted"})});
        // 后台在跑的一行让条目出现（也说明提供方的行到了窗口）；它结束后只剩前台的在跑行，条目消失：前台的行不数。
        current = [row("fg", {foreground: true}), row("bg")];
        notify();
        await settled(w, "提供方的后台在跑行让条目出现", () => nonEmpty() === true);
        current = [row("fg", {foreground: true}), row("bg", {state: "succeeded", endedAt: 2_000})];
        notify();
        await settled(w, "只剩前台的行与提供方结束的行时条目消失", () => nonEmpty() === false);
    });
});
