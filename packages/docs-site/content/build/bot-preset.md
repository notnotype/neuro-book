---
code: B8
title: 打造专属 Bot 预设与斜杠命令
description: 使用 @notnotype/nb-plugin-sdk/bots 与 /agent 贡献包含人设、头像、记忆种子、岗位 Profile、专属工具与斜杠命令的完整 Bot 插件。
section: build
order: 8
stable: true
---

# 打造专属 Bot 预设与斜杠命令

在 NeuroBook 中，Bot 是拥有独立名字、头像、人设（`persona.md`）、长期记忆（`memory/`）与主对话的常驻助手。用户在 **设置 → Bot** 从**预设**新建 Bot 后，生成的文件即成为用户自己的数据（后续预设更新不会覆盖已建好的 Bot）。

通过插件，你可以交付一套开箱即用的专长 Bot（例如「校对员小禾」）：包含**预设声明、岗位 Profile、专用工具与专属斜杠命令**。

---

## 一、版本前置与能力边界（先看清再动工）

- **SDK 子路径自查**：本页使用 `@notnotype/nb-plugin-sdk/bots` 与 `/agent` 中的斜杠命令效果构造函数（`slashNotice`、`slashSubmit`、`slashOpenSession`）。安装依赖后请确认 `node_modules/@notnotype/nb-plugin-sdk/package.json` 的 `exports` 中存在 `./bots`；构建时 `nbooke build` 会自动把 `bots.presets` 写入清单的 `hostFeatures`，旧版 NeuroBook 会自动拦截不兼容安装。
- **当前尚不开放的能力**：定时/周期让 Bot 自动执行任务、通过插件代码替用户新建 Bot、Bot 主动发起新消息——目前均没有公开插件 API；`agentKey` 与 `botsContract` 属于应用内部接口，禁止从应用内部导入。

### 从 `nbooke create` 模板起步的清理步骤

纯服务端 Bot 插件不需要界面。由于 `nbooke create` 生成的脚手架默认带 `web/` 浏览器入口，只改 `locations: ["server"]` 会触发「插件描述的 `locations` 未包含 `browser`，但存在浏览器入口」构建报错。请按以下四步整理：

1. 删除 `web/` 目录（`web/plugin.ts`、`web/HelloView.vue`）；
2. `shared/contracts.ts` 中将 `locations` 设为 `["server"]`；
3. 清理 `locales/zh-CN.json` 中模板自带的 `settingsSections`、`settings`、`views`、`commands`、`hello` 键，仅保留 `manifest`（`displayName`、`description`）；
4. 新建 `preset/` 目录放置头像、人设与可选的记忆种子，新建 `backend/plugin.ts` 实现服务端入口。

---

## 二、最小三件套：预设声明、文件与岗位 Profile

### 1. 准备预设文件并严守大小上限

`nbooke build` 与 `nbooke dev` 会按与运行时完全一致的规则校验文件并**自动复制到构建产物同路径**（无需在构建脚本手写 `cp`）：

| 字段 | 必填 | 格式与上限 |
|---|:---:|---|
| `name` | 是 | 新建 Bot 的默认名：1–40 个字符（按码点），不含控制字符，首尾无空白 |
| `avatar` | 是 | 相对插件根的路径，PNG / JPG / JPEG / WebP，**≤ 1 MiB** |
| `persona` | 是 | 相对插件根的 `.md` 文件，**≤ 256 KiB** |
| `profile` | 是 | 岗位 Profile 的 key（可由本插件或其他插件提供） |
| `memorySeed` | 否 | 相对插件根的非空目录：普通文件 **≤ 200 个**、总计 **≤ 4 MiB**、不含符号链接 |

> [!WARNING] 路径避坑
> 所有路径用 `/` 分段、相对插件根目录，不得包含空段、`.`、`..`、`node_modules` 或 `.git`（打包与安装都会排除后者，构建会直接失败并指明出错字段）。

### 2. 在 `shared/contracts.ts` 集中定义标识

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";

export const plugin = definePlugin({
    id: "acme.proofreader",
    version: "0.1.0",
    locations: ["server"],
});

export const PRESET_ID = `${plugin.id}.xiaohe`;
export const PROFILE_KEY = `${plugin.id}.proofreader`;
export const CHECK_TOOL = `${plugin.id}.check-punct`;
export const NOTE_TOOL = `${plugin.id}.note-correction`;
export const EXTENSION_ID = `${plugin.id}.proof-commands`;
```

### 3. 在 `plugin.ts` 声明 Bot 预设

预设是纯顶层声明，**不经入口，也无需激活事件**——装好后立刻出现在设置页的预设列表里：

```ts
// plugin.ts
import {botPreset} from "@notnotype/nb-plugin-sdk/bots";
import {plugin, PRESET_ID, PROFILE_KEY} from "./shared/contracts";

export const descriptor = plugin.descriptor([
    botPreset(PRESET_ID, {
        name: "小禾",
        avatar: "preset/avatar.png",
        persona: "preset/persona.md",
        profile: PROFILE_KEY,
        memorySeed: "preset/memory",
    }),
]);
```

### 4. 在 `preset/memory/` 配置常驻与按需记忆

新建 Bot 时，`memorySeed` 目录会完整复制到该 Bot 自己的 `memory/`。只要 Markdown 文件顶部用 YAML frontmatter 声明 `alwaysLoad: true`（必须是布尔值 `true`），就会在每次主对话建会话、压缩、`/reload` 或 `/clear` 时自动加载进提示词（人设与全部常驻记忆正文合计上限 **32 KiB**）：

```markdown
---
alwaysLoad: true
---
# 校对红线
- 只修错别字、标点错误与明显病句，严禁改写作者的叙事节奏与句式风格。
```

未标 `alwaysLoad: true` 的记忆文件不会占用常驻额度，Bot 会在需要时自行用 `read`、`grep`、`glob` 检索 `bot://memory/`。

---

## 三、岗位 Profile、专属工具与斜杠命令（三件联动）

下面是完整的 `backend/plugin.ts`，演示**岗位 Profile + 读写 `bot://` 的专属工具 + 仅在该 Bot 主对话生效的斜杠命令**：

```ts
// backend/plugin.ts
import {
    agentExtension,
    agentProfile,
    agentTool,
    defineExtension,
    defineProfile,
    EXTENSIONS_POINT,
    Fragment,
    PROFILES_POINT,
    slashNotice,
    Tag,
    TOOLS_POINT,
} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import {CHECK_TOOL, EXTENSION_ID, NOTE_TOOL, plugin, PROFILE_KEY} from "../shared/contracts";

const PROFILE_TOOLS = {
    required: [CHECK_TOOL],
    optional: [NOTE_TOOL, "nbook.agent.read", "nbook.agent.write"],
};

// 1. 岗位 Profile 声明：引用 Agent 模式扩展与本插件的专属命令扩展
const profileDecl = agentProfile(PROFILE_KEY, {
    name: "校对员",
    description: "专注错别字与标点核查，不动原作风格。",
    tools: PROFILE_TOOLS,
    icon: "i-lucide-spell-check",
    referencedExtensions: ["nbook.agent.modes", EXTENSION_ID],
});

// 2. 专属工具声明
const checkDecl = agentTool(CHECK_TOOL, {
    description: "Check text for common Chinese punctuation issues.",
    parameters: {type: "object", properties: {text: {type: "string"}}, required: ["text"], additionalProperties: false},
    version: "1",
    effect: "read",
    concurrency: "shared",
});

const noteDecl = agentTool(NOTE_TOOL, {
    description: "Append one correction record to bot://memory/corrections.md.",
    parameters: {
        type: "object",
        properties: {where: {type: "string"}, before: {type: "string"}, after: {type: "string"}},
        required: ["where", "before", "after"],
        additionalProperties: false,
    },
    version: "1",
    effect: "write",
    concurrency: "exclusive",
});

// 3. 专属扩展声明：必须写 install: "on-request"，避免自动装进所有无关会话
const extensionDecl = agentExtension(EXTENSION_ID, {install: "on-request"});

const checkImpl: AgentToolImplementation = {
    create: () => ({
        execute: async (args) => {
            const text = String(args.text);
            const badQuotes = (text.match(/"/g) ?? []).length;
            return {
                text: badQuotes === 0 ? "未发现英文直引号问题" : `发现 ${badQuotes} 处英文直引号`,
                details: {badQuotes},
            };
        },
    }),
};

const noteImpl: AgentToolImplementation = {
    create: (_session, services) => ({
        execute: async (args, ctx) => {
            // 经 services.resources 读写 bot://，禁止手拼磁盘路径
            const files = services.resources.call({callId: ctx.callId, signal: ctx.signal}, {title: "记录勘误"});
            const line = `- ${String(args.where)}：「${String(args.before)}」→「${String(args.after)}」\n`;
            const address = "bot://memory/corrections.md";
            const updated = await files.update(address, (prev) => prev + line);
            if (updated.ok) return {text: `已记录：${line.trim()}`};

            const created = await files.write(address, `# 勘误记录\n\n${line}`, {expect: "absent"});
            return {text: created.ok ? `已记录：${line.trim()}` : `写入失败：${created.code}`};
        },
    }),
};

// 4. 岗位 Profile 实现：不写 prompt 时使用缺省布局，自动收入 persona 与 memory 两个官方槽位
const profileImpl = defineProfile({
    id: PROFILE_KEY,
    version: "1",
    name: "校对员",
    description: "专注错别字与标点核查，不动原作风格。",
    tools: PROFILE_TOOLS,
    system: () => Fragment({
        children: [
            Tag({name: "role", children: "你是专业小说校对员：只修正错别字、标点与病句，绝不擅改作者文风。"}),
        ],
    }),
});

// 5. 专属斜杠命令：配合 sessions: "owned"，只在有归属的 Bot 主对话里出现
const commandsImpl = defineExtension({
    id: EXTENSION_ID,
    slashCommands: [
        {
            name: "proof",
            description: "快速检查一段文字里的英文直引号数量",
            argsHint: "要检查的文字",
            sessions: "owned",
            run: (args: string) => {
                const count = (args.match(/"/g) ?? []).length;
                return slashNotice(`共发现 ${count} 处英文直引号`);
            },
        },
    ],
});

export const serverPlugin = plugin.definition([
    plugin.entry({
        location: "server",
        activationEvents: [
            checkDecl.activationEvent,
            noteDecl.activationEvent,
            profileDecl.activationEvent,
            extensionDecl.activationEvent,
        ],
        rawContributions: [
            profileDecl.contribution,
            checkDecl.contribution,
            noteDecl.contribution,
            extensionDecl.contribution,
        ],
        activate: () => ({
            rawContributions: {
                [PROFILES_POINT]: {[PROFILE_KEY]: profileImpl},
                [TOOLS_POINT]: {[CHECK_TOOL]: checkImpl, [NOTE_TOOL]: noteImpl},
                [EXTENSIONS_POINT]: {[EXTENSION_ID]: commandsImpl},
            },
        }),
    }),
]);
```

### 记住两条关键设计要点

1. **官方槽位摆放规则**：岗位 Profile 若不自定义 `prompt` 模板，内核缺省布局会自动在 `system` 后放入 `persona` 与 `memory` 两个官方槽位。一旦你自定义了 `prompt`，**必须显式摆放 `<Slot name="persona" />` 与 `<Slot name="memory" />`**（或明确写 `drop` / 留稳定通配槽），否则内容会被丢弃并记录内核诊断 `slot-unplaced`。
2. **专属斜杠命令三件联动**：`install: "on-request"` + Profile `referencedExtensions` 引用 + 命令声明 `sessions: "owned"`。缺任何一件，命令要么泄漏到全部会话，要么在任何地方都不显示。

---

## 四、斜杠命令返回值与界面效果

斜杠命令 `run(args)` 支持四种合法返回形态：

| 返回值写法 | 界面表现 |
|---|---|
| `undefined`（无返回） | 静默完成，界面不弹提示 |
| `slashNotice(text)` | 在输入框上方显示一行提示文字（支持字符串、`pluginText` 引用或语言映射；空串抛 `RangeError`） |
| `slashSubmit(text)` | 把 `text` 作为一条新消息提交进当前会话（空串抛 `RangeError`） |
| `slashOpenSession(sessionId)` | 在界面中打开指定会话（空串抛 `RangeError`） |
| `{reject: {code, text}}` | 拒绝执行，并把 `text` 展示给用户 |

> [!CAUTION] 严禁返回未经构造的任意对象
> 若返回 `{value: "ok"}` 或格式错误的对象，前端无法识别，会提示「`/命令` 的结果没有显示：插件交回的内容有问题」，同时在 `<状态根>/logs/server-current.jsonl` 写入 warn 级诊断 `agent.slash-effect-invalid`。在单元测试里可用 `/agent` 导出的 `isSlashEffect(val)` 校验返回值。

---

## 五、自检与调测技巧

1. **预设打包自检**：在 `bun test` 中直接调用 `@notnotype/nb-plugin-sdk/build` 的 `buildPlugin`，与 `nbooke build` 走同一份校验逻辑，缺文件或超限测试立即红灯：

```ts
import {expect, test} from "bun:test";
import {mkdtemp} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {buildPlugin} from "@notnotype/nb-plugin-sdk/build";

test("Bot 预设与资源文件齐全", async () => {
    const built = await buildPlugin({
        root: process.cwd(),
        outDir: await mkdtemp(join(tmpdir(), "bot-")),
        clean: true,
    });
    expect(built.files).toContain("preset/persona.md");
    expect(built.files).toContain("preset/avatar.png");
});
```

2. **工具线名对照**：模型实际看到的工具名会把 ID 中的 `.` 替换为 `__`，例如 `acme.proofreader.check-punct` 对应 `acme__proofreader__check-punct`。
3. **联调与日志排查**：执行 `bun run dev` 启动隔离开发实例，在 **设置 → Bot → 新建 Bot** 选中你的预设完成实测；若预设不可用或命令无效果，打开 `<状态根>/logs/server-current.jsonl` 搜索事件名 `bots.preset-invalid` 或 `agent.slash-effect-invalid`。

---

## 运行位置隔离红线表

| 能力 / 模块 | `server` | `project` | `browser` | 说明 |
|---|:---:|:---:|:---:|---|
| `@notnotype/nb-plugin-sdk/bots` | 顶层描述 | **禁止** | **禁止** | `botPreset` 仅用于 `plugin.ts` 顶层描述 |
| `@notnotype/nb-plugin-sdk/agent` | 允许 | **禁止** | **禁止** | Profile、工具、扩展与斜杠命令效果均在服务端运行 |
| `bot://` 单数地址读写 | 仅 Bot 主对话工具 | **禁止** | 经 `bots://` 访问 | 子代理与 `fork` 会话用 `bot://` 报 `no-owner-root` |

---

## 常见报错速查表

| 报错 / 诊断事件 | 原因 | 修复方式 |
|---|---|---|
| 构建报「locations 没有写 browser，可是这些位置有入口」 | 从模板起步未删掉 `web/` 目录 | 删除 `web/` 或在 `locations` 补回 `"browser"` |
| `bots.preset-invalid` | 预设头像/人设/种子目录缺失、类型不符、超限或包含链接 | 核对大小上限（头像 1 MiB、人设 256 KiB、种子 ≤ 200 文件 / 4 MiB）并重新构建 |
| `slot-unplaced`（内核诊断） | 自定义了 Profile `prompt` 模板却未摆放 `persona` / `memory` 槽 | 添加 `<Slot name="persona" />`、`<Slot name="memory" />` 或显式 `drop` |
| `agent.slash-effect-invalid` | 斜杠命令返回了非法 `{value: ...}` 结构 | 改用 `slashNotice` / `slashSubmit` / `slashOpenSession` 构造返回值 |
| `/命令` 出现在全部普通会话里 | 扩展漏写 `install: "on-request"` 或命令漏写 `sessions: "owned"` | 补齐三件联动配置 |
| 工具写 `bot://` 返回 `no-owner-root` | 当前会话不是归属 `nbook.bots` 的主对话（如普通会话、子代理或 `fork`） | 仅在 Bot 主对话写 `bot://`，或改用全局地址 `bots://<bot id>/...` 只读访问 |
| 改了 `persona.md` / `memory/` 但 Bot 没立刻感知 | 人设与常驻记忆按快照注入，不在每轮重读磁盘 | 在对话里执行 `/reload`、`/clear`，或等待下一次上下文压缩 |
