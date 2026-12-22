---
code: B1
title: 插件架构导览：微内核与三类运行位置
description: 理解 NeuroBook 的插件微内核设计、内置与第三方插件平等原则、三类运行位置边界以及入口与服务装配机制。
section: build
order: 1
stable: true
---

# 插件架构导览：微内核与三类运行位置

NeuroBook 的所有核心能力（编辑器、文件服务、设置、Agent、Bot）与第三方插件跑在**同一套插件微内核**上。内置插件与第三方插件能力完全相等，区别仅在于：

- **ID 前缀**：内置插件保留发布者 `nbook`（内核诊断插件保留 `runtime`），第三方插件 ID 为 `<publisher>.<name>`，不得以 `nbook.` 或 `runtime.` 开头；
- **分发与版本**：内置插件随产品打包、默认启用、版本号等于产品版本；第三方插件由用户安装、升级与启停。

> [!NOTE] 完全信任模型
> NeuroBook **不设插件沙箱与权限弹窗**，所有已启用的插件以完全信任方式运行。清单字段（`requires`、`remoteProvides`、`contributes` 等）是结构声明与装配契约，而不是安全权限边界。

---

## 核心三层：插件、入口与协作原语

写代码前先分清微内核里的三个层次：

| 层次 | 标识形式 | 职责与粒度 |
|---|---|---|
| **插件（Plugin）** | `<publisher>.<name>`（如 `acme.hello`） | 安装、升级、启用、禁用、卸载的单位；一份清单（`package.json`）对应一个插件 |
| **入口（Entry）** | 插件内唯一 ID（缺省取运行位置名） | 运行、激活与依赖解析的单位；一个插件可以在多个运行位置各有一个入口，单个入口受阻或失败不牵连同一插件的其他入口 |
| **服务 / 远程服务 / 贡献点** | `<pluginId>/<name>` 或 `<pluginId>.<name>` | 入口之间的协作边界（见下表） |

不同场景下如何选择协作方式：

| 协作需求 | 选用原语 | 说明 |
|---|---|---|
| 跨运行实例通信，只传纯数据 | **远程服务**（`remoteService` / `provideRemote`） | 跨浏览器、服务端、项目子进程唯一通信方式；同实例调用也直接走合同（本地直连不序列化），**不构成依赖，不使调用方受阻** |
| 同一运行实例内共享 API | **本地服务**（`defineServiceKey` / `provideService`） | 必须写入入口 `dependencies`，构成依赖图；提供方缺失或位置不匹配会导致调用方入口受阻 |
| 多插件向同一个宿主能力扩展 | **贡献点**（如 `workbench.views`、`settings.properties`、`agent.tools`） | 声明与实现解耦，不构成入口依赖；拥有者未启用时贡献进入「待校验」状态 |

---

## 三类运行位置与隔离红线

NeuroBook 是多实例运行时拓扑。不同运行位置跑在不同的进程或窗口中，内核按当前实例的运行位置装配对应的入口（其他位置的入口标记为 `foreign-location`，不激活也不报错）：

| 运行位置 | 实例数量 | 代码存放约定 | 典型职责 |
|---|---|---|---|
| `server` | 服务端进程全局 **1 份** | `backend/` | 全局状态、`user` 分区存储与配置、HTTP 路由、Agent 工具/Profile/扩展、跨客户端协调 |
| `project` | 每个打开的作品子进程 **1 份** | `backend/` | 单部作品的 `project` 分区存储与配置、作品级文件操作与计算（按项目代次隔离） |
| `browser` | 每个浏览器窗口 **1 份** | `web/` | Vue 视图、状态栏条目、设置页、命令面板交互、`local` 存储 |

> [!TIP] 开放的运行位置集合
> 清单中还存在 `tui` 位置（例如 `nbook` 命令行工具以 `tui` 调用方连接服务端）。若插件包含当前宿主不支持的运行位置，该入口自动为 `foreign-location`，不影响插件其他入口。

### 运行位置导入隔离红线表

`@notnotype/nb-plugin-sdk` 按运行位置切分子路径。**构建期会执行纯度检查**，一旦服务端或项目入口（或其导入的任何文件）触碰了浏览器子路径或 `.vue`，`nbooke build` 会直接报「该入口未共享」并拒绝构建。

| SDK 导入路径 | `server` | `project` | `browser` | 用途 |
|---|:---:|:---:|:---:|---|
| `@notnotype/nb-plugin-sdk` | 允许 | 允许 | 允许 | `definePlugin`、远程服务、`eventSource`、`ok`/`fail`、`provideService`、`diagnosticsKey`、`hostClockKey` |
| `@notnotype/nb-plugin-sdk/text` | 允许 | 允许 | 允许 | `Text`、`TextRef`、`LocaleMap`、`pluginText` |
| `@notnotype/nb-plugin-sdk/state` | 允许 | 允许 | 允许 | `defineStore`、`definePublicState` |
| `@notnotype/nb-plugin-sdk/storage` | 允许 | 允许 | 允许 | `defineRecord`、`storageKey` |
| `@notnotype/nb-plugin-sdk/settings` | 允许 | 允许 | 允许 | `section`、`setting`、`settingsKey` |
| `@notnotype/nb-plugin-sdk/commands` | 允许 | 允许 | 允许 | `command`、`commandServiceKey` |
| `@notnotype/nb-plugin-sdk/files` | 允许 | 允许 | **禁止** | `workspaceFilesKey`、`baselineOf` |
| `@notnotype/nb-plugin-sdk/agent` | 允许 | **禁止** | **禁止** | `agentTool`、`agentProfile`、`agentExtension`、`agentSkills`、`evalObject`、斜杠命令效果 |
| `@notnotype/nb-plugin-sdk/bots` | 允许 | **禁止** | **禁止** | `botPreset`、`BOT_PRESETS_POINT` |
| `@notnotype/nb-plugin-sdk/text/browser` | **禁止** | **禁止** | 允许 | `usePluginText`、`useText`、`TextPort` |
| `@notnotype/nb-plugin-sdk/settings/browser` | **禁止** | **禁止** | 允许 | `settingsPage`、`choices`、`SettingsRow` 等设置页组件 |
| `@notnotype/nb-plugin-sdk/workbench` | **禁止** | **禁止** | 允许 | `view`、`statusItem`、`OPEN_VIEW_COMMAND` |
| `@notnotype/nb-plugin-sdk/components` | **禁止** | **禁止** | 允许 | nb-ui 界面组件（严禁直接 import `@notnotype/nb-ui`） |
| `@notnotype/nb-plugin-sdk/build` | 仅构建脚本 | 仅构建脚本 | 仅构建脚本 | `buildPlugin`（Bun 构建/测试脚本用） |

---

## 最小双端插件结构（可编译示例）

一个同时拥有 `server` 与 `browser` 入口的插件，代码严格按 `shared/`（纯数据与合同）、`plugin.ts`（顶层描述）、`backend/`（后端入口）、`web/`（浏览器入口）拆分：

```ts
// shared/contracts.ts —— 两端共用，只写纯数据、身份与 TypeBox schema
import {definePlugin, remoteService} from "@notnotype/nb-plugin-sdk";
import {Type} from "typebox";

export const plugin = definePlugin({
    id: "acme.word-pulse",
    version: "0.1.0",
    locations: ["server", "browser"],
});

export const pulseContract = remoteService(plugin, {
    name: "pulse",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        ping: {
            input: Type.Object({}, {additionalProperties: false}),
            output: Type.Object({now: Type.Number()}, {additionalProperties: false}),
            effect: "read",
        },
    },
    events: {},
});
```

```ts
// plugin.ts —— 顶层描述，构建期执行一次生成清单，禁止副作用
import {plugin} from "./shared/contracts";

export const descriptor = plugin.descriptor([]);
```

```ts
// backend/plugin.ts —— 服务端入口（默认不写 activationEvents，首次远程调用按 onRemote 懒激活）
import {hostClockKey, provideRemote} from "@notnotype/nb-plugin-sdk";
import {plugin, pulseContract} from "../shared/contracts";

export const serverPlugin = plugin.definition([
    plugin.entry({
        location: "server",
        dependencies: [{key: hostClockKey}],
        remoteProvides: [pulseContract],
        activate: (context) => {
            const clock = context.services.require(hostClockKey);
            return {
                remote: [
                    provideRemote(pulseContract, () => ({
                        methods: {
                            ping: async (_input, {ok}) => ok({now: clock.now()}),
                        },
                        events: {},
                    })),
                ],
            };
        },
    }),
]);
```

```ts
// web/plugin.ts —— 浏览器入口
import {command} from "@notnotype/nb-plugin-sdk/commands";
import {plugin, pulseContract} from "../shared/contracts";

const checkPulse = command(plugin, {
    name: "check",
    title: "检测服务端脉搏",
    description: "Ping the acme.word-pulse server entry",
    effect: "read",
});

export const browserPlugin = plugin.definition([
    plugin.entry({
        location: "browser",
        // 视图、状态栏与命令入口必须声明 onStartup，否则面板无法触发激活
        activationEvents: ["onStartup"],
        contributions: {checkPulse},
        activate: (context) => {
            const pulse = context.remote.use(pulseContract);
            return {
                contributions: {
                    checkPulse: checkPulse.implement(async () => {
                        const result = await pulse.ping({});
                        if (!result.ok) {
                            return {
                                ok: false,
                                code: result.code,
                                reason: {"zh-CN": "服务端暂不可用", "en-US": "Server unavailable"},
                                detail: String(result.detail ?? ""),
                            };
                        }
                        return {ok: true, value: result.value.now};
                    }),
                },
            };
        },
    }),
]);
```

---

## 激活事件、依赖受阻与生命周期

### 激活事件机制

内核本身只原生识别 `onStartup` 与保留前缀 `onRemote:<合同 id>`，其余激活事件前缀由各贡献点拥有者声明：

| 激活事件 | 触发时机 | 是否需手写 |
|---|---|---|
| `onStartup` | 所在实例启动时立即激活 | **需要手写**（视图、状态栏、命令入口必填） |
| `onRemote:<合同 id>` | 首次有远程调用到达 `remoteProvides` 时自动激活 | 内核保留，无需手写 |
| `onSettingsPage:<分区 id>` | 用户打开该设置页时由 `nbook.settings` 触发 | `settingsPage` 助手自动合并 |
| `onSettingsChoices:<提供者 id>` | 设置窗口首次拉取动态选项时触发 | `choices` 助手自动合并 |
| `onAgentTool:<工具 id>` | 首次执行该工具（或审批需取判定对象）时触发 | 写入 `agentTool(...).activationEvent` |
| `onAgentProfile:<Profile key>` | 解析该 Profile 时触发 | 写入 `agentProfile(...).activationEvent` |
| `onAgentSession:open` | 新建或打开 Agent 会话前触发 | 写入 `agentExtension(...).activationEvent` |

### 依赖解析与受阻推导

内核在登记全部清单后、**不执行任何插件代码**即可推导出每个入口的状态：

- **依赖仅在同一运行实例内解析**：浏览器入口依赖服务端服务会直接判定为 `location-mismatch`。
- **受阻原因码**：`missing-service`（无提供方）、`location-mismatch`（运行位置不符）、`version-mismatch`（不满足 `pluginVersions`）、`provider-blocked` / `provider-failed`（上游入口受阻或失败）、`dependency-cycle`（依赖成环）。
- **插件汇总状态**：全部入口正常为「可用」；部分受阻/失败为「部分可用」；全部受阻/失败为「受阻」；无入口的纯声明式插件（如主题、纯 Skill 包）登记即「可用」。
- **启停顺序**：激活严格按**依赖先于依赖者**，关闭严格按**依赖者先于提供者**。

### 激活上下文（`context`）与清理规则

入口停止时，由 `context` 建立的资源会按作用域自动回收，但你自己的定时器和外部句柄必须登记到 `context.onStop`：

| `context` 成员 | 职责 | 释放方式 |
|---|---|---|
| `context.plugin` | 当前插件 `id`、`version` 与 `previousVersion`（升级迁移用） | 只读 |
| `context.services.require(key)` | 获取 `dependencies` 中的必需依赖（未声明编译报错） | 随入口释放 |
| `context.services.resolve(key)` | 获取必需或可选依赖，返回结构化结果 | 随入口释放 |
| `context.remote` | `use(合同)` 调用/订阅远程服务、`lookup(合同)` 探测可用性、`instances()` 查在线实例 | 订阅随入口自动结束 |
| `context.signal` | 入口开始停止时触发的 `AbortSignal` | 只读 |
| `context.onStop(fn)` | 登记停止清理回调（取消 `hostClockKey.schedule`、定时器、外部连接等）；激活失败也会执行 | 停止时并行调用 |
| `context.diagnostics` | 写入按本插件归类的脱敏诊断记录 | 随入口释放 |
| `context.workers.run(mod, input, opts)` | 在 Worker 池执行预构建纯计算模块（单插件上限 2 个并发 Worker） | 停止时结算为 `interrupted` |

> [!WARNING] 禁止在模块顶层保存运行期状态
> 状态、事件源（`eventSource()`）与缓存必须在 `activate` 内创建，切勿放在模块顶层。构建期会执行一次模块顶层以收集声明，顶层副作用或持久状态会导致构建异常或跨代次泄漏。

---

## 作者工具 `nbooke` 一览

插件开发全流程通过 SDK 自带的 `nbooke`（需 Bun 运行，类型检查 `vue-tsc` 需 Node）完成：

```sh
nbooke create <目录> [--publisher <段>] [--name <段>] [--sdk <依赖写法>]
nbooke build  [作者目录] [--out <目录>] [--clean] [--dev] [--verbose]
nbooke pack   [构建目录] [--out <目录>]
nbooke dev    [作者目录] [--state-root <目录>] [--no-open]
nbooke market keygen [--out <文件>]
nbooke market sign <索引文件> --key <私钥文件>
```

---

## 常见构建与运行报错速查

| 报错现象 / 关键词 | 根本原因 | 解决方案 |
|---|---|---|
| `插件描述与 package.json 不一致` | `package.json`、`definePlugin`、入口模块三处的 `id`/`version`/`locations` 未同步 | 检查并同步三处声明 |
| `引用了宿主没有共享的模块` / `该入口未共享` | `backend/` 导入了 `.vue`、`/workbench`、`/settings/browser`、`/components` 或未共享子路径 | 把纯数据抽到 `shared/`，UI 代码留在 `web/`；组件一律从 `@notnotype/nb-plugin-sdk/components` 导入 |
| `打进了 vue 的实现` | 某个依赖自带了一份 Vue，或经相对路径绕过包名导入 | 从包名导入 Vue；移除或替换自带 Vue 的第三方包 |
| `不支持顶层 await` | 浏览器入口打包为同步登记工厂，顶层不允许 `await` | 把异步初始化逻辑移入 `activate()` 内 |
| `必须是单个小写 id 段` | `publisher` 或 `name` 以数字开头、含大写或下划线 | 改为小写字母开头，仅含 `a-z`、`0-9`、`-` |
| 侧栏视图一直转圈、命令无响应 | 浏览器入口漏写 `activationEvents: ["onStartup"]` | 补上 `onStartup` 并重新构建、重启 |
| `nbook plugin install` 报「已安装相同版本」 | 正式构建版本号与已安装版本相同 | 开发调试改用 `nbooke dev` 或 `nbooke build --clean --dev`（自动附 `+dev.<时间戳>`）；正式发版请提高版本号 |
