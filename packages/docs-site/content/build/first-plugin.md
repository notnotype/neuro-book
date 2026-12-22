---
code: B2
title: 15 分钟写出并安装你的第一个插件
description: 从 nbooke create 到 nbooke dev、vue-tsc 类型检查、build 与 nbook plugin install 完整跑通第一个插件。
section: build
order: 2
stable: true
---

# 15 分钟写出并安装你的第一个插件

NeuroBook 的内置功能和第三方插件跑在**同一套插件微内核**上。这一页带你从零生成、热调试、类型检查并把第一个插件装进自己的 NeuroBook——完成后，作品工作台侧栏会多出一个你写的 Vue 视图，命令面板里多一条专属命令，点一下视图里的计数实时加一。

## 准备环境

1. 安装 **Bun**（插件工具链 `nbooke` 与 NeuroBook 运行时使用 Bun）；
2. 安装 **Node.js**（仅 `bun run typecheck` 中的 `vue-tsc` 需要 Node 运行）；
3. 安装 NeuroBook 命令行（若尚未安装）：

```sh
bun add -g @notnotype/neuro-book
```

## 第 1 步：生成插件脚手架

工具 `nbooke` 随 SDK 包 `@notnotype/nb-plugin-sdk` 提供，无需全局安装，直接用 `bunx` 生成：

```sh
bunx -p @notnotype/nb-plugin-sdk nbooke create hello --publisher acme
cd hello
bun install
```

> [!TIP] 命名规则一步到位
> 插件的全局 ID 是 `<publisher>.<name>`（两段都必须以小写字母开头，仅含小写字母、数字和连字符）。上面命令生成的插件 ID 是 `acme.hello`。如果你准备公开发布到 GitHub，仓库名建议叫 `nbook-hello`（`nbooke create nbook-hello` 会自动去掉 `nbook-` 前缀得到插件名 `hello`）。

生成的目录长这样：

:::widget{name="PluginTopologyExplorer"}
- **左侧目录树**（点击文件高亮右侧对应的运行位置与允许导入的 SDK 子路径）：
  - `package.json` → 身份（`publisher`、`name`、`version`）、依赖与 `l10n.source`
  - `plugin.ts` → 顶层 `descriptor`（构建时读取生成清单）
  - `shared/contracts.ts` → `definePlugin`、设置项与跨端远程合同（纯数据，两端共用）
  - `web/plugin.ts` → `browser` 浏览器入口（注册视图、命令、状态栏）
  - `web/HelloView.vue` → 侧栏 Vue 视图组件
  - `locales/zh-CN.json` → 界面文字源语言消息目录
  - `backend/plugin.ts`（按需自建）→ `server` 服务端或 `project` 项目子进程入口
:::

<!-- ai-fallback:start -->
> **插件目录与运行位置边界速查**
>
> | 路径 | 运行位置 | 职责与导入红线 |
> |---|---|---|
> | `package.json` | 构建与安装时读取 | 身份（`publisher`、`name`、`version`）、依赖与 `l10n.source`；不写代码 |
> | `plugin.ts` | 构建期读取 | 导出 `descriptor = plugin.descriptor([...])`，顶层禁止副作用 |
> | `shared/contracts.ts` | 两端共用 | 调用 `definePlugin`，声明设置项、RPC 合同；只写纯数据与 TypeBox schema |
> | `web/plugin.ts` | `browser`（每个窗口） | 浏览器入口：注册视图、命令、状态栏；可导入 `/workbench`、`/settings/browser`、`/components`、`/text/browser` 与 Vue 组件 |
> | `web/HelloView.vue` | `browser`（每个窗口） | 侧栏 Vue 视图组件，由 `web/plugin.ts` 注册 |
> | `locales/zh-CN.json` | 窗口按需取用（服务端提供目录端点） | 界面文字的源语言消息目录（`package.json` 的 `l10n.source` 指向它）；只有服务端入口的插件也照样登记 |
> | `backend/plugin.ts`（可选） | `server`（单进程）或 `project`（每项目子进程） | 仅可导入根入口、`/text`、`/state`、`/storage`、`/files`、`/settings`、`/agent`、`/commands`；**严禁导入 `.vue` 或浏览器子路径** |
<!-- ai-fallback:end -->

## 第 2 步：看懂最核心的 30 行代码

打开 `shared/contracts.ts`，全插件只在这一处定义一次身份：

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";

export const plugin = definePlugin({
    id: "acme.hello",
    version: "0.1.0",
    locations: ["browser"],
});
```

再打开 `web/plugin.ts`，声明一个侧栏视图和一条命令，并在 `activate` 里交出实现：

```ts
// web/plugin.ts
import {ref} from "@vue/reactivity";
import {command} from "@notnotype/nb-plugin-sdk/commands";
import {view} from "@notnotype/nb-plugin-sdk/workbench";
import {plugin} from "../shared/contracts";

const hello = view(plugin, {
    name: "hello",
    title: "你好",
    icon: "i-lucide-hand",
    load: () => import("./HelloView.vue"),
});

const say = command(plugin, {
    name: "say",
    title: "打个招呼",
    description: "Increment greeting counter in Hello view",
    effect: "write",
});

export const browserPlugin = plugin.definition([
    plugin.entry({
        location: "browser",
        activationEvents: ["onStartup"],
        contributions: {hello, say},
        activate: () => {
            const count = ref(0);
            return {
                contributions: {
                    hello: hello.implement(() => ({count: count.value})),
                    say: say.implement(() => {
                        count.value += 1;
                        return {ok: true, value: count.value};
                    }),
                },
            };
        },
    }),
]);
```

这里有三个设计巧思，看懂了以后写大插件几乎不会踩坑：
1. **贡献助手只写短名**：`name: "hello"` 会自动拼成 `acme.hello.hello`，绝不会写错前缀；
2. **声明与实现用同一个键**：`contributions: {hello, say}` 声明了什么，`activate` 就必须交出对应的 `hello.implement(...)` 和 `say.implement(...)`，漏一个 `typecheck` 就会红；
3. **视图与命令入口记得写 `onStartup`**：当前工作台和命令面板不会按需懒激活浏览器入口，视图本身靠 `load: () => import("./HelloView.vue")` 做懒加载，所以入口顶层保持轻盈即可。

## 第 3 步：在隔离环境里热开发

直接跑一条开发命令，不用担心弄脏你平时的正式书库：

```sh
bun run dev
# 等价于 nbooke dev，默认把状态根隔离在当前目录的 ./.nbook-dev
```

它会自动构建插件、启动一个干净的 NeuroBook 开发实例并打开浏览器。改完 `web/HelloView.vue` 保存即自动重编。按 `Ctrl+C` 有序退出。

## 第 4 步：类型检查、构建与正式安装

每次构建之前，**务必先跑一遍类型检查**（构建期不执行 `activate`，只有 `vue-tsc` 能抓出漏交实现或 Vue props 不匹配）：

```sh
bun run typecheck
bun run build        # 生成可安装的产物到 dist/
nbook plugin install dist
```

你也可以打开 NeuroBook 的 **设置 → 插件 → 安装…**，直接填入 `dist` 目录的完整路径。

> [!NOTE] 安装后别忘重启
> 插件的安装、升级和启停在下一次启动后生效。界面顶栏看到“立即重启”提示直接点即可（若后台有任务在跑，会先列清单等你确认）；若用终端前台启动，按 `Ctrl+C` 再运行一次 `nbook` 即可。打开任意一部作品进入工作台，就能在侧栏看到你的「你好」视图（书架页不显示工作台视图）。

## 常见构建与运行报错速查

| 现象 / 报错 | 原因 | 怎么修 |
|---|---|---|
| 构建报「身份不一致」 | `package.json`、`definePlugin` 与入口模块三处的 `id`/`version`/`locations` 没同步 | 三处一起改一致 |
| 构建报「未共享（浏览器模块进服务端）」 | `backend/` 导入了 `.vue`、`/workbench`、`/components` 或 `/settings/browser` | 把纯数据结构抽到 `shared/`，浏览器代码留在 `web/` |
| 侧栏有图标但一直转圈、命令点不动 | 浏览器入口漏写了 `activationEvents: ["onStartup"]` | 补上 `onStartup` 并重编重启 |
| 报「带必填参数的命令不能面向人类暴露」 | 命令面板不收集参数，但命令的 `args` 里写了必填字段 | 把参数全改为可选，或加 `expose: {human: false}` 仅开放给 Agent/代码 |

## 下一步往哪走？

- 想给插件加持久化设置页 → [为插件添加设置页](/build/settings-page)
- 想写服务端入口 + 跨进程 RPC → [跨进程远程服务与存储](/build/remote-service-storage)
- 想让星璃或 Agent 用上你的 Skill、工具或专属 Bot 预设 → [扩展 AI 能力](/build/extend-ai) · [打造专属 Bot 预设](/build/bot-preset)
- 准备打包发给别人或上架市场 → [打包、签名与上架市场](/build/publish-market)
