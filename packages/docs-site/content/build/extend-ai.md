---
code: B7
title: 扩展 AI 能力：贡献 Skill、eval 对象与自定义工具
description: 通过 @notnotype/nb-plugin-sdk/agent 为 NeuroBook Agent 贡献 Skill、自定义工具、eval 全局对象与带模式的 Profile。
section: build
order: 7
stable: true
---

# 扩展 AI 能力：贡献 Skill、`eval` 对象与自定义工具

内置插件 `nbook.agent` 把 AI 能力的扩展全部建立在标准贡献点上，所有 API 集中在 **`@notnotype/nb-plugin-sdk/agent`**（**仅服务端与顶层描述可用**，浏览器宿主模块表不包含此子路径）。

按扩展复杂度，有四种主流方式：

| 方式 | 贡献点 | 需要服务端入口？ | 适用场景 |
|---|---|:---:|---|
| **打包 Skill** | `agent.skills` | 否（纯声明） | 交付可复用工作流指令（`SKILL.md`）与附带脚本，用户在对话里用 `$` 选用 |
| **自定义工具** | `agent.tools` | 是（`server`） | 给模型新增直接调用的能力（如查外部词典、生图、自定义文风检查） |
| **`eval` 全局对象** | `agent.evalObjects` + 带 `global` 的工具 | 是（`server`） | 给 Agent 的 JS 代码执行环境暴露结构化 API（如 `stats.count({text})`），不污染模型的常规工具清单 |
| **Profile 与扩展** | `agent.profiles` / `agent.extensions` | 是（`server`） | 定义完整岗位人设、工具组合、斜杠命令与 Agent 模式 |

---

## 一、贡献 Skill（`agent.skills`）

如果插件只需要提供一组 Skill（每个子目录包含一份 `SKILL.md` 及可选脚本），**完全不需要写任何入口**，`locations` 留空数组即可。

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";
export const plugin = definePlugin({id: "acme.writing-skills", version: "0.1.0", locations: []});
```

```ts
// plugin.ts
import {agentSkills} from "@notnotype/nb-plugin-sdk/agent";
import {plugin} from "./shared/contracts";

// directory 为相对插件根目录的路径，其中每个子文件夹是一个 Skill
// 文件夹名须等于 SKILL.md 里的 name；Skill 最终 ID 为 acme.writing-skills.<文件夹名>
export const descriptor = plugin.descriptor([
    agentSkills(`${plugin.id}.skills`, {directory: "skills"}),
]);
```

### `nbooke build` 打包 Skill 脚本的硬规则

`nbooke build` 会自动把 `directory` 搬进 `dist/`，并将其中每个 JS/TS 脚本（`.d.ts` 除外）连同用到的 npm 包**打成单文件写回原路径**，同时剔除 `package.json`、锁文件与 `node_modules`，让用户安装后开箱即用：

- **读同目录附件用 `import.meta.dir`**：严禁使用 `__dirname` / `__filename`（会被打成构建机路径，构建直接拒绝）。
- **禁止项（构建直接失败）**：
  - 依赖含原生二进制（`.node`）或 `.wasm` 等额外产物；
  - 第三方依赖内部使用 `__dirname` / `import.meta.url` / `require.resolve` 读取自身包内文件，或动态变量 `require`；
  - Skill 带有第三方 Python 依赖（**只用 Python 标准库的 `.py` 允许**）。

---

## 二、贡献自定义 Agent 工具（`agent.tools`）

自定义工具采用**声明与实现分离**：声明进清单（模型在入口激活前就能看到工具说明），实现按 `onAgentTool:<工具 id>` 懒激活并在每个会话首次调用时构造一次。

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";
export const plugin = definePlugin({id: "acme.toolkit", version: "0.1.0", locations: ["server"]});
export const APPEND_NOTE_TOOL = `${plugin.id}.append-note`;
```

```ts
// backend/plugin.ts
import {agentTool, TOOLS_POINT} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import {APPEND_NOTE_TOOL, plugin} from "../shared/contracts";

const appendNoteDecl = agentTool(APPEND_NOTE_TOOL, {
    description: "Append a reading note to session://notes.md.",
    parameters: {
        type: "object",
        properties: {note: {type: "string"}},
        required: ["note"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",          // "read" | "write" | "exec"；未激活前按此等级走审批
    concurrency: "exclusive", // "shared"（可并发）或 "exclusive"（串行）
    // defaultForAll: true,   // 如希望所有 Profile 默认带上（除 defaultTools: false 外）
    // book: true,            // 若工具有 project 参数，无所属书会话自动将其标为必填
    // external: true,        // 开放给 `nbook tool call` 外部命令行调用（写工具须按请求 ID 去重）
});

const appendNoteImpl: AgentToolImplementation = {
    // 第二个参数 services 提供本会话绑定的 resources、artifacts、jobs
    create: (_session, services) => ({
        execute: async (args, ctx) => {
            // 务必通过 services.resources.call 绑定本次调用的 callId 与 signal
            const files = services.resources.call({callId: ctx.callId, signal: ctx.signal}, {title: "追加笔记"});
            const line = `- ${String(args.note)}\n`;
            const res = await files.update("session://notes.md", (prev) => prev + line);
            if (res.ok) return {text: "已写入 session://notes.md"};

            const created = await files.write("session://notes.md", `# 笔记\n\n${line}`, {expect: "absent"});
            if (!created.ok) return {text: `写入失败：${created.code}`, details: {code: created.code}};
            return {text: "已创建并写入 session://notes.md"};
        },
    }),
};

export const serverPlugin = plugin.definition([
    plugin.entry({
        location: "server",
        activationEvents: [appendNoteDecl.activationEvent],
        rawContributions: [appendNoteDecl.contribution],
        activate: () => ({
            rawContributions: {
                [TOOLS_POINT]: {[APPEND_NOTE_TOOL]: appendNoteImpl},
            },
        }),
    }),
]);
```

### 工具工厂 `services` 三大能力

1. **`services.resources`**：会话绑定的文件写入接口，支持单数地址（`project://`、`session://`、`bot://` 等）与全局地址，自动写入正确来源与操作分组。
2. **`services.artifacts.save(label, write)`**：以宿主身份把超大结果全文存入当前会话的 `session://artifacts/<label>-<uuid>.log`（Agent 本身对 `artifacts/` 只读）。
3. **`services.jobs.begin(call, {kind, label, summary, stop})`**：把耗时工具登记进任务中心（与子代理、后台 `shell` 共用全局并发上限，支持 `wait`、`kill`、`jobs` 与结果回执）。

### 审批与判定对象（`subjects`）

如果你的工具会写文件、访问外部域名或操作特定作品，可在 `AgentToolImplementation` 上提供 `subjects(args)` 返回判定对象数组（`{kind: "path", access, address}`、`{kind: "command", dialect, text}` 或自定义 `{kind, value}`）。注意：
- 规则需要读取判定对象，或工具 `effect` 非 `read` 时，宿主会在弹审批前先激活入口调用 `subjects`，但真正 `create()` 工具实例仍在批准之后。
- **如果写入工具除了写文件还做外部副作用（如调付费 API）**，必须把副作用信息交为额外判定对象或将 `effect` 设为 `"exec"`，否则在只写会话自有目录时可能触发免问放行。

---

## 三、为 `eval` 贡献全局对象（`agent.evalObjects`）

Agent 可以通过 `eval` 工具运行 JS 批量处理章节。插件可以把一组工具挂载为一个全局对象（如 `stats.count({text})`），让模型在代码里直接 `await stats.count(...)` 拿到结构化对象，**同时不占常规工具清单上下文**。

### 1. 在 `plugin.ts` 声明全局对象

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";
export const plugin = definePlugin({id: "acme.word-stats", version: "0.1.0", locations: ["server"]});
export const STATS_OBJECT = "stats";
export const COUNT_TOOL = `${plugin.id}.count`;
```

```ts
// plugin.ts —— 仅顶层声明，无需激活事件
import {evalObject} from "@notnotype/nb-plugin-sdk/agent";
import {plugin, STATS_OBJECT} from "./shared/contracts";

export const descriptor = plugin.descriptor([
    evalObject(`${plugin.id}.${STATS_OBJECT}`, {
        name: STATS_OBJECT,
        summary: "统计一段文字的字数与行数",
        docs: "中文正文按字符数统计。统计章节时请先 `await tool.read({path})` 再传入 `stats.count`。",
    }),
]);
```

### 2. 在 `backend/plugin.ts` 声明带 `global` 与 `returns` 的方法工具

```ts
// backend/plugin.ts
import {agentTool, TOOLS_POINT} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import {COUNT_TOOL, plugin, STATS_OBJECT} from "../shared/contracts";

const countDecl = agentTool(COUNT_TOOL, {
    description: "Count non-newline characters and lines in text.",
    parameters: {
        type: "object",
        properties: {text: {type: "string"}},
        required: ["text"],
        additionalProperties: false,
    },
    version: "1",
    effect: "read",
    concurrency: "shared",
    // 绑定到同一插件声明的全局对象 stats；此工具只可在 eval 代码里调，不进模型常规工具表
    global: {object: STATS_OBJECT, method: "count"},
    // 声明 returns 后，eval 代码直接拿到经 schema 校验的 details 对象（未声明则拿到 text）
    returns: {
        type: "object",
        properties: {chars: {type: "integer"}, lines: {type: "integer"}},
        required: ["chars", "lines"],
    },
    // 可选：声明允许传给 ToolCallError.details 的结构化业务失败（序列化后 ≤ 8 KB）
    errors: {
        "text-too-long": {type: "object", properties: {max: {type: "integer"}}, required: ["max"]},
    },
});

const countImpl: AgentToolImplementation = {
    create: () => ({
        execute: async (args) => {
            const text = String(args.text);
            const chars = [...text.replace(/\n/gu, "")].length;
            const lines = text === "" ? 0 : text.split("\n").length;
            return {text: `${chars} 字，${lines} 行`, details: {chars, lines}};
        },
    }),
};

export const serverPlugin = plugin.definition([
    plugin.entry({
        location: "server",
        activationEvents: [countDecl.activationEvent],
        rawContributions: [countDecl.contribution],
        activate: () => ({rawContributions: {[TOOLS_POINT]: {[COUNT_TOOL]: countImpl}}}),
    }),
]);
```

宿主会自动为 `stats` 生成只读参考文档 `docs://eval/stats.md`（含摘要、`docs`、由 `parameters`/`returns` 推导的 TypeScript 签名以及 `errors` 形状）；在 `eval` 工具说明中只放一行摘要与该文档地址，省去上下文开销。

> [!NOTE] 跨插件扩展同一 `eval` 对象（规划中）
> `evalObject` 声明中的 `extensible: true`（允许其他插件向本插件声明的全局对象追加方法）目前在 Spec 中标注为**规划中**；现行稳定版本要求 `global.object` 必须由同一插件声明。

---

## 四、给自定义 Profile 启用 Agent 模式

用 `agentProfile` 声明自定义 Profile 时，如果想让该 Profile 支持 `normal` / `discuss` / `plan` 三种模式及输入框模式切换控件：

1. 在 `agentProfile(key, { ... })` 的声明里加上 **`referencedExtensions: ["nbook.agent.modes"]`**（插件 Profile 的引用**只认声明里的这一项**，无需在 `defineProfile` 里重复写）；
2. 若同时希望 Agent 能主动申请切换模式，在 `tools.optional`（或 `required`）里加入 `"nbook.agent.switch-mode"`。

只列 `nbook.agent.switch-mode` 而不声明 `referencedExtensions: ["nbook.agent.modes"]` 时，会话没有模式能力，界面也不会显示模式控件。

---

## 运行位置隔离红线表

| 能力 / 子路径 | `server` | `project` | `browser` | 说明 |
|---|:---:|:---:|:---:|---|
| `@notnotype/nb-plugin-sdk/agent` | 允许 | **禁止** | **禁止** | 仅服务端宿主模块表提供 |
| `agent.skills` / `agent.evalObjects` | 顶层描述 | 顶层描述 | 顶层描述 | 纯声明式贡献，无运行入口 |
| `agent.tools` / `agent.profiles` / `agent.extensions` | 允许 | **禁止** | **禁止** | 仅接受 `server` 入口实现 |
| `agent.statusItems`（对话状态栏项） | **禁止** | **禁止** | 允许 | 仅接受浏览器入口，交出 Vue 组件 |

---

## 常见报错速查表

| 报错 / 诊断码 | 原因 | 解决方法 |
|---|---|---|
| `eval-object-conflict` | 对象名与内核保留名（`tool`、`display`、`console`、`require`）、JS 全局（`Math`、`process`、`Bun`）或另一插件重名 | 更换不冲突的短对象名 |
| `eval-object-missing` | 工具声明的 `global.object` 不是同一插件登记的 `agent.evalObjects` | 检查 `plugin.ts` 是否声明同名 `evalObject` 且拼写一致 |
| `returns-mismatch` | 声明了 `returns` 的工具成功返回，但 `details` 不符合 schema | 确保成功返回对象带 `details` 且严格匹配 `returns` schema |
| `code-only` | 模型试图直接把带 `global` 的工具当普通工具调用 | 正常护栏；引导模型通过 `eval` 代码调用 `<对象>.<方法>` |
| `tool-unavailable` | 工具入口未声明 `onAgentTool:<id>`、激活失败、受阻或已停止 | 补齐 `activationEvents: [decl.activationEvent]` 并查看 `server-current.jsonl` |
| `profile-references-mismatch` | 插件 Profile 的 `defineProfile` 实现写了与清单声明不同的 `referencedExtensions` | 只在 `agentProfile` 声明里写 `referencedExtensions` |
| Skill 构建报 `__dirname` 或原生模块错误 | Skill 脚本使用了 `__dirname`、原生 `.node` 模块或第三方 Python 依赖 | 改用 `import.meta.dir`；移除原生依赖与非标准库 Python 包 |
