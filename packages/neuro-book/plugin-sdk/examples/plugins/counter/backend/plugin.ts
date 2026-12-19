/**
 * `example.counter` 的后端定义：一份定义，两个入口。服务端（`server`）与项目子进程（`project`）都是后端，共用这份
 * 代码；内核只激活与本实例运行位置相同的入口，另一个入口在这个实例里是“别处的入口”，不激活也不受阻。
 *
 * 服务端入口演示：
 * 1. **插件状态 store**：`defineStore` 在一处声明计数（持久化进 `nbook.storage`）与派生的公开键，只经 action 写
 *    （docs/specs/state/store.md）。
 * 2. **公开状态与命令**：公开键 `example.counter/nonzero` 绑定到 store 的派生值；命令 `example.counter.reset` 的
 *    `when` 引用它，计数为 0 时命令不可用（docs/specs/state/public-state.md、docs/specs/workbench/commands.md）。
 * 3. **远程服务**：合同、订阅、提供方看到的调用方（docs/specs/runtime/plugin-channel.md）。
 *
 * 项目入口演示：每个项目实例一份的远程服务，第一次有调用到达时才激活（docs/specs/runtime/projects.md）。
 *
 * 对应的场景：`scenarios/04-remote-service.test.ts`。
 */

import {computed, watch} from "@vue/reactivity";
import {Type} from "typebox";

import {diagnosticsKey, eventSource, fail, ok, provideRemote} from "@notnotype/nb-plugin-sdk";
import {defineStore} from "@notnotype/nb-plugin-sdk/state";
import {defineRecord, storageKey} from "@notnotype/nb-plugin-sdk/storage";

import {counterContract, counterState, plugin, projectCounterContract, reset} from "../shared/contracts";

/**
 * 计数在 `nbook.storage` 里的记录：user 分区、不分客户端（服务端没有客户端身份，`local` 记录在这里打不开）。记录的
 * 拥有者是 counter 自己，别的插件读不到。
 */
const countRecord = defineRecord({key: "count", scope: "user", locality: "shared", version: 1, schema: Type.Object({value: Type.Integer()}, {additionalProperties: false})});

/**
 * store 的定义是常量，和插件定义一样；`create` 在入口的 `activate` 里调用，每次激活一份，随这一代入口释放。
 *
 * setup 里能做的只有两件外部的事：`persist` 一条记录、`publish` 公开键（docs/specs/state/store.md 输出第 1–4 条）。
 * 状态都交出去，写只经 `actions`：读取方拿到的 `state` 是只读视图，字段的写方法留在这个闭包里。
 */
const counterStore = defineStore("counter", ({persist, publish}) => {
    // 持久化字段：`display` 是当前显示的值（还没收到首个快照时是 `initial`），`commit` 把修改排进队列并保存。保存
    // 用条件写，别处先写了会读最新值重放一次（同文输出第 9–11 条），所以 `change` 拿当前值算新值，不要捕获旧值。
    const count = persist(countRecord, {initial: {value: 0}});
    // 派生值：`computed` 随 `display` 变化。公开键直接绑定它，命令表求 `when` 时同步读到最新的值，不用另外通知。
    const nonzero = computed(() => count.display.value !== 0);
    publish(counterState, {nonzero});
    return {
        state: {count},
        actions: {
            increment: (by: number) => count.commit((current) => ({value: current.value + by})),
            reset: () => count.commit(() => ({value: 0})),
        },
    };
});

/**
 * 等持久化字段第一次就绪：拿到了首个快照，或者打开失败（失败也算“结果已定”，`failure` 里有原因）。在 `@vue/reactivity`
 * 的 `watch` 里读 `ready`，它变化时回调运行。
 */
function untilReady(field: {readonly ready: boolean}): Promise<void> {
    if (field.ready) return Promise.resolve();
    return new Promise((resolve) => {
        const handle = watch(() => field.ready, (ready) => {
            if (!ready) return;
            handle.stop();
            resolve();
        });
    });
}

export const counterBackendPlugin = plugin.definition([
    plugin.entry({
        location: "server",
        // 启动即激活：命令要等贡献方入口激活、交出实现才进命令表，现在还没有按命令触发的激活事件，贡献命令的入口
        // 只能随启动激活（packages/neuro-book/AGENTS.md 的“命令”）。按需激活见下面的项目入口与 `notes`。
        activationEvents: ["onStartup"],
        dependencies: [{key: storageKey}, {key: diagnosticsKey}],
        remoteProvides: [counterContract],
        // 两种贡献：命令用助手（`contributions` 的键 `reset`，产出里用同一个键交实现）；公开键的声明来自
        // `definePublicState`，不是助手管的，写在 `rawContributions`。声明在激活前就进目录，由各自的贡献点
        // （`commands.definitions`、`state.public`）逐条校验。
        contributions: {reset},
        rawContributions: counterState.contributions,
        activate: async (context) => {
            const store = counterStore.create(context, {storage: context.services.require(storageKey), diagnostics: context.services.require(diagnosticsKey)});
            // 字段打开、读出首个快照是异步的（docs/specs/state/store.md 输出第 5 条）。等它就绪再完成激活：否则刚
            // 启动时 `current` 读到的是 `initial`（0），不是存着的计数，公开键也是 false。服务端的分区就在本进程里，
            // 首个快照通常转眼就到；在窗口或项目里用远程分区时，这段时间长得多。入口在 `activate` 完成之前不接受调用。
            await untilReady(store.state.count);
            // 订阅者的登记：`eventSource` 管订阅集合（订阅结束时自动移出），这里只管 `emit`。在激活函数里建：所有调用方
            // 共享一份，入口下一次激活时是新的一份（建在模块顶层会跨代次留下旧的订阅）。
            const changed = eventSource<number>();
            // 已确认的计数：store 的 `base` 只随 Storage 的订阅更新。服务端的 Storage 先通知订阅者、再返回保存
            // 结果，所以提交结算为 `saved` 时，`base` 已经是刚写下的值。
            const confirmed = (): number => {
                const base = store.state.count.base;
                return base?.status === "ok" ? base.value.value : 0;
            };
            // 每次写入成功就推送一次。推送早于返回结果：调用方拿到结果时，同一条链路上的事件已经先到了。
            const write = async (action: () => Promise<string>): Promise<string> => {
                const result = await action();
                if (result === "saved") changed.emit(confirmed());
                return result;
            };
            return {
                contributions: {
                    reset: reset.implement(async () => {
                        const result = await write(() => store.actions.reset());
                        if (result === "saved") return {ok: true, value: null};
                        // `reason` 给用户看，写语言映射（服务端不翻译目录里的键，见 `../shared/contracts.ts` 的 `counterState`）；
                        // store 的提交结果是给开发者看的，放 `detail`，不拼进句子。
                        return {ok: false, code: "execution-error", reason: {"zh-CN": "计数没有保存", "en-US": "The count was not saved"}, detail: result};
                    }),
                },
                // `store.contributions` 是公开键的绑定（`state.public` 那一项），对应上面的 `rawContributions`。
                rawContributions: store.contributions,
                remote: [
                    // 工厂收到调用方身份（插件、入口、所在实例），与按调用方门面是同一个机制。计数是全局一份，身份
                    // 只经 `caller` 演示提供方看得到谁在调。
                    provideRemote(counterContract, (consumer) => ({
                        methods: {
                            increment: async ({by}) => {
                                const result = await write(() => store.actions.increment(by));
                                // 业务失败用 `fail(码, 详情)`：码要是合同声明的，详情按合同里这个码的 schema 核对。
                                if (result !== "saved") return fail("not-saved", {result});
                                return ok(confirmed());
                            },
                            current: async () => ok(confirmed()),
                            caller: async () => ok({plugin: consumer.plugin, instance: consumer.instanceId}),
                        },
                        events: {changed},
                    })),
                ],
            };
        },
    }),
    plugin.entry({
        location: "project",
        // 不写激活事件：有 `remoteProvides`，第一次有调用到达这个项目实例时内核按 `onRemote` 激活它
        // （docs/specs/runtime/plugin-channel.md 输出第 5 条）。没人用的项目不为它付出任何东西。
        remoteProvides: [projectCounterContract],
        activate: () => {
            // 计数放在内存里：只活在这个项目实例里，项目关掉就没了。要留到下次打开，就用 `nbook.storage` 的
            // project 记录（`scope: "project"`，库在项目目录的 `.nbook/storage.sqlite`）。
            let count = 0;
            const changed = eventSource<number>();
            return {
                remote: [
                    provideRemote(projectCounterContract, () => ({
                        methods: {
                            increment: ({by}) => {
                                count += by;
                                changed.emit(count);
                                return ok(count);
                            },
                            current: () => ok(count),
                        },
                        events: {changed},
                    })),
                ],
            };
        },
    }),
]);
