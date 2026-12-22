---
code: B4
title: 跨进程远程服务 RPC、存储与插件状态
description: 掌握跨实例远程服务合同（RPC 与事件订阅）、nbook.storage 私有记录持久化、defineStore 插件状态管理以及工作区文件写入接口。
section: build
order: 4
stable: true
---

# 跨进程远程服务 RPC、存储与插件状态

当插件不再只是单窗口小工具，而是需要**跨窗口共享数据、在服务端常驻逻辑、持久化用户或作品状态**时，NeuroBook 提供了四套配合紧密的官方设施：

1. **远程服务（Remote Service）**：跨 `browser` / `server` / `project` 实例的唯一通信通道；
2. **私有存储（`nbook.storage`）**：按插件隔离、带乐观锁 `revision` 的结构化记录库；
3. **插件状态（`defineStore` & `definePublicState`）**：把内存态、持久化队列、派生值与公开状态键收拢在一处；
4. **工作区文件写入接口（`workspaceFilesKey`）**：服务端与项目入口读写书稿和 `user://` 资产的标准门面。

---

## 一、跨进程远程服务（RPC 与事件订阅）

### 1. 在 `shared/contracts.ts` 定义合同

合同必须放在两端共用的 `shared/` 模块里，且所有 schema 必须是**纯 JSON Schema**（禁用 TypeBox `Refine`、`Codec` 与自定义 `format`）。方法的 `input` 与事件的 `filter` 若未写 `additionalProperties`，`remoteService` 会自动补成 `false`。

```ts
// shared/contracts.ts
import {definePlugin, remoteService} from "@notnotype/nb-plugin-sdk";
import {Type} from "typebox";

export const plugin = definePlugin({
    id: "acme.counter",
    version: "0.1.0",
    locations: ["server", "project", "browser"],
});

const Empty = Type.Object({}, {additionalProperties: false});

export const counterContract = remoteService(plugin, {
    name: "counter", // 合同完整 ID 为 acme.counter/counter
    version: 1,
    provider: "server",
    callers: ["browser", "project"],
    methods: {
        increment: {
            input: Type.Object({by: Type.Integer({minimum: 1})}, {additionalProperties: false}),
            output: Type.Integer(),
            effect: "write",
            errors: {
                "too-many": Type.Object({max: Type.Integer()}, {additionalProperties: false}),
                "not-saved": Type.Object({result: Type.String()}, {additionalProperties: false}),
            },
        },
        current: {input: Empty, output: Type.Integer(), effect: "read"},
    },
    events: {
        changed: {filter: Empty, payload: Type.Integer()},
    },
});
```

### 2. 在提供方实现并推送事件

提供方在入口声明 `remoteProvides: [counterContract]`，激活时通过 `provideRemote` 交出实现。**无需手写激活事件**——首次调用到达时，内核会自动按 `onRemote:<合同 id>` 懒激活该入口。

```ts
// backend/plugin.ts
import {eventSource, provideRemote} from "@notnotype/nb-plugin-sdk";
import {counterContract, plugin} from "../shared/contracts";

export const serverPlugin = plugin.definition([
    plugin.entry({
        location: "server",
        remoteProvides: [counterContract],
        activate: () => {
            let value = 0;
            // eventSource 必须在 activate 或 provideRemote 工厂内创建，严禁放模块顶层
            const changed = eventSource<number>({
                onSubscribe: (_filter, sink) => {
                    sink.emit(value); // 新订阅建立时立即推送当前基线
                },
            });

            return {
                remote: [
                    provideRemote(counterContract, (_consumer) => ({
                        methods: {
                            // 第二参数自带按本方法定型的 ok / fail 与终止信号 signal
                            increment: async ({by}, {ok, fail}) => {
                                if (value + by > 1000) return fail("too-many", {max: 1000});
                                value += by;
                                changed.emit(value);
                                return ok(value);
                            },
                            current: async (_input, {ok}) => ok(value),
                        },
                        events: {changed},
                    })),
                ],
            };
        },
    }),
]);
```

### 3. 在调用方调用与订阅

调用目标写法由合同的 `provider` 决定：

| 合同 `provider` | 可用 `.at(...)` 目标 | 省略 `.at()` 时 |
|---|---|---|
| `"server"` | `"server"` | 等同 `.at("server")` |
| `"project"` | `"project"`（本窗口绑定作品）或 `{project: id}` | 等同 `.at("project")` |
| `"client"` | `{client: instanceId}` | **不可省略** |
| `"any"` | 全部目标 | **不可省略** |

```ts
// web/plugin.ts 的 activate 内
const remote = context.remote.use(counterContract); // provider 是 server，可省略 .at("server")

// 1. 不激活提供方地探测是否可用
const probe = await context.remote.lookup(counterContract);

// 2. 发起调用，失败按码自动收窄类型
const res = await remote.increment({by: 1});
if (!res.ok) {
    if (res.code === "too-many") {
        console.warn(`超过上限 ${res.detail.max}`);
    } else if (res.code === "unknown-outcome") {
        // 写请求发出后链路中断/超时，结果未知，严禁盲目自动重试！
    }
}

// 3. 订阅事件：入口停止时自动退订；同一服务端进程断线重连后自动重建并回调 onResync
const sub = await remote.events.changed.subscribe(
    {},
    (next) => {
        console.log("最新计数：", next);
    },
    {
        onResync: async () => {
            const latest = await remote.current({});
            if (latest.ok) console.log("重连同步：", latest.value);
        },
    },
);
// 如需提前退订：if (sub.ok) sub.value.release();
```

### 4. 请求阶段与失败语义红线

远程调用不抛出业务失败，一律返回 `{ok: true, value}` 或 `{ok: false, code, cause?, detail?}`（若仅需取值可用 `orThrow(await call)`，失败抛 `RemoteCallError`）：

- **未派发阶段确定失败**：`invalid-input`、`denied`、`target-gone`、`unavailable`、`not-provided`、`version-changed`、`cancelled`。其中 `not-provided` 表示目标实例未装/未启用提供方，`unavailable` 表示存在但此刻不可用（如激活失败、受阻或正在停止）。
- **已发出 / 已确认阶段中断**：
  - `effect: "read"` 方法：返回 `unavailable` / `target-gone` / `timeout` / `cancelled`，可安全重试；
  - `effect: "write"` 方法：**一律返回 `unknown-outcome`**（附 `cause`），因为帧已交给链路后服务端可能已落盘，调用方必须重读状态或按幂等键核对，**不得自动重试**。

---

## 二、私有存储（`nbook.storage`）

插件自己的持久化数据必须写入 `nbook.storage`，不要自行拼接文件路径写盘。数据按插件 ID 自动隔离命名空间，底层落点为：
- `scope: "user"` → `<状态根>/storage/user.sqlite`（由 `server` 拥有）
- `scope: "project"` → `<项目目录>/.nbook/storage.sqlite`（由对应 `project` 子进程拥有）

### 记录定义与运行位置矩阵

`locality` **必填**，没有默认值：

| 调用方所在位置 | `scope: "user"` | `scope: "project"` | `locality: "local"` |
|---|---|---|---|
| `server` 入口 | 可打开 | `no-project`（请改由 `project` 入口访问） | `no-client`（服务端无客户端身份） |
| `project` 入口 | 可打开（转发服务端） | 本项目代次 | `no-client` |
| `browser` 窗口 | 可打开（转发服务端） | 绑定作品代次（书架无绑定时报 `no-project`） | 本浏览器客户端身份专属份 |

### 读写、条件更新与版本升级

```ts
import {defineRecord, storageKey} from "@notnotype/nb-plugin-sdk/storage";
import {Type} from "typebox";

// 放在 shared/contracts.ts 或模块顶层
export const progressRecord = defineRecord({
    key: "progress",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: Type.Object({words: Type.Integer({minimum: 0})}, {additionalProperties: false}),
    // keyed: true 时按 resourceId 寻址；maxBytes 缺省 64 KiB，上限 1 MiB
});

// 入口 dependencies 声明 [{key: storageKey}]，在 activate 内打开：
const storage = context.services.require(storageKey);
const opened = await storage.open(progressRecord);
if (!opened.ok) throw new Error(`Cannot open progress record: ${opened.detail}`);

// 推荐用 update：自动 read → 计算 → 带 revision 条件保存，冲突最多重试 attempts 次（缺省 5）
const updated = await opened.handle.update((current) => ({
    words: (current?.words ?? 0) + 500,
}));

// 订阅：先推一次当前快照，之后每次写入按序推送；入口停止时自动结束
await opened.handle.subscribe((snapshot) => {
    if (snapshot.status === "ok") {
        console.log("当前字数：", snapshot.value.words);
    }
});
```

> [!IMPORTANT] 修改记录结构时必须升 `version`
> 升级 `version` 后，老用户磁盘上的旧数据读出为 `status: "unsupported-version"`（坏 JSON 或 schema 不符为 `"corrupt"`）。这两种状态下普通的 `save` / `remove` 会被拒绝并返回 `protected`，你必须按旧结构迁移或调用 `handle.reset(newValue, {expect: snapshot.revision})` 覆盖（原件会保留在分区原件区，单分区最多 64 份 / 4 MiB）。

---

## 三、插件状态 Store 与公开状态

当入口同时包含内存响应式状态、持久化记录、派生值与需要给命令 `when` 判断的布尔标志时，用 `@notnotype/nb-plugin-sdk/state` 的 `defineStore` 与 `definePublicState` 统一收口，**不要引入 Pinia**。

```ts
// shared/contracts.ts
import {definePublicState} from "@notnotype/nb-plugin-sdk/state";
import {plugin} from "./contracts";

export const counterPublic = definePublicState(plugin.id, {
    nonzero: {
        type: "boolean",
        unready: false,
        reason: {"zh-CN": "计数当前为 0，无需重置", "en-US": "Count is already 0"},
    },
});
```

```ts
// backend/plugin.ts
import {computed} from "@vue/reactivity";
import {diagnosticsKey} from "@notnotype/nb-plugin-sdk";
import {defineStore} from "@notnotype/nb-plugin-sdk/state";
import {defineRecord, storageKey} from "@notnotype/nb-plugin-sdk/storage";
import {Type} from "typebox";
import {counterPublic, plugin} from "../shared/contracts";

const countRecord = defineRecord({
    key: "count",
    scope: "user",
    locality: "shared",
    version: 1,
    schema: Type.Object({value: Type.Integer()}, {additionalProperties: false}),
});

const counterStore = defineStore("counter", ({persist, publish}) => {
    // 持久化字段必须放在 state 的第一层，不得嵌套进对象或数组
    const count = persist(countRecord, {initial: {value: 0}});
    const nonzero = computed(() => count.display.value !== 0);
    publish(counterPublic, {nonzero});

    return {
        state: {count, nonzero},
        actions: {
            increment: (by: number) => count.commit((cur) => ({value: cur.value + by})),
            reset: () => count.commit(() => ({value: 0})),
        },
    };
});

// 入口声明 rawContributions: counterPublic.contributions
// activate 内创建实例并交出公开绑定：
// const store = counterStore.create(context, {
//     storage: context.services.require(storageKey),
//     diagnostics: context.services.require(diagnosticsKey),
// });
// return { rawContributions: store.contributions };
```

`PersistedField` 的核心保障：
- **`base` 与 `display` 分离**：`show(v)` 只改界面显示不发请求；`commit(change)` 立即更新 `display` 并按序排队写入，外部并发写入冲突时自动基于最新快照**重放一次**，仍失败则队列暂停由调用方决定 `retry()`、`discard()`、`discardAll()` 或 `adopt()`；
- **`unknown-outcome` 绝不重复应用**：写结果不确定时保留当次具体值与 `expect`，`retry()` 原样重发；
- **读配置**：setup 回调也支持 `setting(定义)` 返回响应式只读配置 Ref（此时 `create` 需传入 `settings`）。

---

## 四、服务端与项目入口读写书稿（`workspaceFilesKey`）

需要在后端读写 `projects://<书>/...`、`project://...` 或 `user://...` 时，声明依赖 `@notnotype/nb-plugin-sdk/files` 的 `workspaceFilesKey`：

```ts
import {workspaceFilesKey} from "@notnotype/nb-plugin-sdk/files";

const files = context.services.require(workspaceFilesKey);

// 跨多文件的逻辑操作包进 group，变更事件与历史审计归为同一组（不保证原子）
await files.group({title: "生成章节封面并插入正文"}, async (g) => {
    // 大文件或流式生成用 stage：回调正常结束才原子提交，抛错或取消自动丢弃暂存
    await g.stage(
        "projects://my-book/插图/封面.png",
        async (sink) => {
            await sink.write(pngBytes);
        },
        {expect: "absent", createParents: true},
    );
    // 文本读改写用 update：冲突时自动重读重算（最多 3 次）
    await g.update("projects://my-book/第一章.md", (text) => `![](插图/封面.png)\n\n${text}`);
});
```

- `read(address)` 返回 `{bytes, baseline}`（32 MB 上限）；超大文件或需交外部程序时用 `readPath(address)` 取只读本机路径（严禁往该路径直接写入）。
- `write` 与 `stage` 的 `expect` **必填**：传基线做条件写、`"absent"` 仅新建、`"any"` 强制覆盖。

---

## 运行位置隔离红线表

| 能力 | `server` | `project` | `browser` | 特别注意 |
|---|:---:|:---:|:---:|---|
| `remoteService` / `context.remote` | 支持 | 支持 | 支持 | 合同写 `shared/`，禁止非纯 JSON Schema |
| `storageKey`（`user` + `shared`） | 支持 | 支持 | 支持 | 跨端读写同一份用户级共享记录 |
| `storageKey`（`project` + `shared`） | **禁止**（`no-project`） | 支持 | 绑定作品窗口支持 | 服务端要改作品数据需调用 `project` 入口 |
| `storageKey`（`locality: "local"`） | **禁止**（`no-client`） | **禁止**（`no-client`） | 支持 | 仅客户端有稳定客户端身份 |
| `defineStore` / `definePublicState` | 支持 | 支持 | 支持 | 持久化字段只能放在 `state` 第一层 |
| `workspaceFilesKey` | 支持 | 支持 | **禁止** | 浏览器文件读写不经此子路径 |

---

## 常见报错速查表

| 报错 / 失败码 | 常见原因 | 修复方式 |
|---|---|---|
| `no-client` | 在 `server` 或 `project` 入口打开了 `locality: "local"` 的记录 | 改为 `locality: "shared"`，或移至 `browser` 入口打开 |
| `no-project` | 在 `server` 入口或未绑定作品的书架窗口打开了 `scope: "project"` 记录 | 改由 `project` 入口处理，或在浏览器判断窗口绑定 |
| `protected` | 对 `corrupt` 或 `unsupported-version` 状态的记录调用了 `save`/`remove` | 迁移数据后改调 `handle.reset(nextValue, {expect: snapshot.revision})` |
| `definition-conflict` | 同一运行期对同一 `(owner, key)` 用了不同 `version`/`schema`/`locality` 打开 | 保持定义常量唯一；升级开发版后刷新浏览器窗口 |
| `provider-error`（含 `error-detail-invalid`） | 远程方法抛未捕获异常、返回值或 `fail(code, detail)` 不符合合同 schema | 用方法第二参数的定型 `ok`/`fail` 构造结果，核对 schema |
| `unavailable`（`cause: activation-cycle`） | 入口 A 激活期间远程调用入口 B，B 激活期间又反向调用 A | 把远程调用移出 `activate` 或异步延迟执行，打破同步等待环 |
| `unknown-outcome` | 写请求帧发出后链路断开、超时或取消 | **禁止直接重试写操作**；重读当前状态或由领域幂等键核对 |
| `create` 抛 `TypeError` | `defineStore` 中把 `persist(...)` 字段放进了嵌套对象或数组 | 将持久化字段提升到 `state` 的第一层 |
