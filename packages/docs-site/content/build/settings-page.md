---
code: B6
title: 为插件添加设置页：List 分区 vs Page 分区
description: 掌握 NeuroBook 配置分层模型、settings.sections 自动表单分区（List）与 settings.pages 自定义页面分区（Page）的选用规则与完整写法。
section: build
order: 6
stable: true
---

# 为插件添加设置页：List 分区 vs Page 分区

NeuroBook 的设置窗口（`Mod+,` 或界面齿轮）由内置插件 `nbook.settings` 驱动，支持两种分区贡献点。绝大多数插件只需要声明式 **List 分区**，一行 Vue 都不必写；只有在通用表单控件画不下复杂数据结构时，才需要自定义 **Page 分区**。

---

## 一、先做选型：List 分区 vs Page 分区

| 维度 | List 分区（`settings.sections`） | Page 分区（`settings.pages`） |
|---|---|---|
| **贡献位置** | 顶层声明式贡献（`plugin.ts` 的 `plugin.descriptor([...])`） | 浏览器入口贡献（`web/plugin.ts` 的 `contributions`） |
| **是否需要入口与激活** | **不需要**；无入口的纯声明插件也能有设置页，始终可用 | **需要**浏览器入口；打开分区时经 `onSettingsPage:<分区 id>` 按需激活 |
| **控件绘制** | 窗口按配置项 TypeBox schema 自动渲染（开关、分段/单选、下拉、数字、单行/多行文本、简单数组/对象、JSON） | 插件自己写 Vue 组件，通过 `SettingsRow` 等官方组件对齐样式 |
| **写入方式** | 窗口即时写入并自动处理“恢复默认”“本作品覆盖”提示 | 页面通过本插件的 `settingsKey` 写入当前 `context.layer.value` |
| **适用场景** | 开关、枚举、数值、短文本、动态下拉（配合 `settings.choices`） | 主从分栏管理、对象列表增删排序、交互式测试按钮、带“保存/放弃”草稿保护的复杂页面 |

> [!TIP] 别为简单设置写自定义页面
> 如果你的配置项都是开关、选项、数字和字符串，用 `section` + `setting` 即可自动获得搜索命中、双层覆盖提示、文件损坏警告与无障碍键盘导航。

---

## 二、先懂配置分层与安全红线

所有配置项都通过 `@notnotype/nb-plugin-sdk/settings` 声明，底层合并优先级固定为：

$$\text{项目层（<项目目录>/.nbook/settings.json）} > \text{用户层（<状态根>/settings.json）} > \text{默认值（default）}$$

务必牢记四条配置规则：
1. **整键覆盖，不做深合并**：对象或数组类设置项在项目层写了一份后，会整份覆盖用户层，而非逐字段合并。
2. **安全作者规则**：凡涉及**执行外部程序、指定网络地址/代理、凭据或改变数据存储路径**的配置项，**必须写 `layers: ["user"]`**，因为项目层文件可能来自他人的 Git 仓库。
3. **运行位置可见层**：`server` 入口和未绑定作品的书架窗口**只读得到默认值与用户层**；只有 `project` 入口和已打开作品的窗口才能读到项目层。因此给 `server` 入口用的配置项也应声明 `layers: ["user"]`。
4. **生效时机提示 `applies`**：可选 `"now"`（缺省）、`"next-run"`、`"next-session"`、`"restart"`，仅在设置窗口标题旁显示提示标签，不影响底层立即返回最新值。

> [!NOTE] 规划中能力说明
> 密钥配置（`secret: true`）与本机层（`machine` 层）在当前版本中仍处于**规划中**，声明 `secret: true` 或未知层会在登记期被拒绝（`invalid-declaration`）。

---

## 三、实战 1：List 分区（零 Vue 代码）

### 1. 在 `shared/contracts.ts` 声明分区与配置项

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";
import {section, setting} from "@notnotype/nb-plugin-sdk/settings";
import {pluginText} from "@notnotype/nb-plugin-sdk/text";
import {Type} from "typebox";

export const plugin = definePlugin({
    id: "acme.focus",
    version: "0.1.0",
    locations: ["server", "browser"],
});

// 可选 description 用 pluginText 构造带命名空间的文字引用（编译期检查 locales/zh-CN.json 键）
export const text = pluginText<typeof import("../locales/zh-CN.json")>(plugin.id);

// list 分区：完整分区 ID 自动拼为 acme.focus.main；category 缺省为 "plugins"
export const mainSection = section(plugin, {
    name: "main",
    icon: "i-lucide-timer",
    groups: [{id: "timer"}, {id: "display"}],
});

// 配置项：完整键自动拼为 acme.focus/minutes（name 必须小驼峰，可用点分段）
export const minutesSetting = setting(plugin, {
    name: "minutes",
    schema: Type.Integer({minimum: 1, maximum: 120}),
    default: 25,
    description: text("settings.minutes.description"),
    layers: ["user"], // 服务端读取，仅放用户层
    applies: "now",
    section: mainSection, // 直接传分区助手，group 会做静态类型校验
    group: "timer",
});

// 字面量联合 ≤ 3 项渲染为分段控件，> 3 项渲染为下拉框
export const soundSetting = setting(plugin, {
    name: "bellStyle",
    schema: Type.Union([Type.Literal("none"), Type.Literal("soft"), Type.Literal("chime")]),
    default: "soft",
    choices: [
        {value: "none"},   // 省略 title 自动补约定键 settings.bellStyle.choices.none.title
        {value: "soft"},
        {value: "chime"},
    ],
    section: mainSection,
    group: "display",
});
```

### 2. 在 `plugin.ts` 注册到顶层描述

**凡是用 `section`、`setting` 定义的对象，必须全部放进 `plugin.descriptor([...])`**，漏写时 `nbooke build` 会直接报错。

```ts
// plugin.ts
import {mainSection, minutesSetting, plugin, soundSetting} from "./shared/contracts";

export const descriptor = plugin.descriptor([mainSection, minutesSetting, soundSetting]);
```

### 3. 在 `locales/zh-CN.json` 补齐约定键

省略 `title` 时，宿主在登记阶段自动补全为约定键：

| 声明对象 | 省略字段 | 自动补全的约定键 |
|---|---|---|
| `section` | `title` | `settingsSections.<本地 id>.title` |
| `section` | `groups[].title` | `settingsSections.<本地 id>.groups.<小组 id>.title` |
| `setting` | `title` | `settings.<名>.title` |
| `setting` | `choices[].title` | `settings.<名>.choices.<String(值)>.title` |
| `settingsPage` | `title` | `settingsPages.<本地 id>.title` |

### 4. 为 List 配置项提供动态下拉选项（`settings.choices`）

当选项列表来自服务端或运行时状态（例如模型列表、声音列表）时，配置项 `schema` 写 `Type.String()` 并声明 `choices: {from: "acme.focus.voices"}`，再在浏览器入口用 `@notnotype/nb-plugin-sdk/settings/browser` 的 `choices(plugin, ...)` 提供响应式选项源（`onSettingsChoices:<id>` 激活事件会自动合并）：

```ts
import {choices} from "@notnotype/nb-plugin-sdk/settings/browser";

const voiceChoices = choices(plugin, {name: "voices"});
// 放进浏览器入口 contributions: {voiceChoices}，activate 里返回：
// voiceChoices.implement(() => ({
//     status: "ready",
//     options: [{value: "calm", label: "温和"}, {value: "bright", label: "清亮"}],
// }))
```

---

## 四、实战 2：Page 分区（自定义设置页）

当你的设置值是对象数组（如自定义常用片段列表）或需要左右分栏管理时，使用 `settingsPage`。

### 1. 配置项声明指向 Page 分区 ID

在 `shared/contracts.ts` 中，把配置项的 `section` 写成 Page 分区的完整 ID（`<pluginId>.<pageName>`）。窗口不会把指向 Page 分区的项重复画在“插件设置（其它）”里，而是交给你的页面负责，同时这些配置项仍参与设置窗口搜索：

```ts
// shared/contracts.ts
import {definePlugin} from "@notnotype/nb-plugin-sdk";
import {setting} from "@notnotype/nb-plugin-sdk/settings";
import {Type} from "typebox";

export const plugin = definePlugin({id: "acme.snippets", version: "0.1.0", locations: ["browser"]});
export const SNIPPETS_PAGE = "main";
export const SNIPPETS_SECTION = `${plugin.id}.${SNIPPETS_PAGE}` as const;

export const SnippetSchema = Type.Object(
    {name: Type.String({minLength: 1, maxLength: 40}), text: Type.String({maxLength: 2000})},
    {additionalProperties: false},
);

export const itemsSetting = setting(plugin, {
    name: "items",
    schema: Type.Array(SnippetSchema, {maxItems: 100}),
    default: [{name: "场景转换", text: "——"}],
    section: SNIPPETS_SECTION,
});
```

### 2. 在 `web/plugin.ts` 注册 Page 分区

`settingsPage` 自带 `onSettingsPage:acme.snippets.main` 激活事件，`plugin.entry` 会自动合并，**不要加 `onStartup`**，避免没打开设置窗口时白白加载页面逻辑。

```ts
// web/plugin.ts
import {settingsKey} from "@notnotype/nb-plugin-sdk/settings";
import {settingsPage} from "@notnotype/nb-plugin-sdk/settings/browser";
import {plugin, SNIPPETS_PAGE} from "../shared/contracts";

const page = settingsPage(plugin, {
    name: SNIPPETS_PAGE,
    icon: "i-lucide-text-quote",
    layout: "column", // "column"（720px 内容列，缺省）或 "fill"（占满标题区下方，自行分栏滚动）
    // layers: ["user", "project"], // 缺省两层都可用；若只允许用户层请写 ["user"]
    load: () => import("./SnippetsPage.vue"),
});

export const browserPlugin = plugin.definition([
    plugin.entry({
        location: "browser",
        dependencies: [{key: settingsKey}],
        contributions: {page},
        activate: (context) => {
            const settings = context.services.require(settingsKey);
            // 页面组件除窗口注入的 context 外，还能收到本插件自己的 settings 服务
            return {contributions: {page: page.implement(() => ({settings}))}};
        },
    }),
]);
```

### 3. 在 Vue 页面中善用官方设置页组件

`@notnotype/nb-plugin-sdk/settings/browser` 提供四个与原生设置窗口视觉完全一致的组件：

- **`SettingsRow`**：自动处理当前层取值、`已修改` 圆点、`恢复默认`、`来自用户设置` 标签、`本作品已覆盖` 提示，以及层 `invalid`/`unavailable` 时的自动停用；宽控件加 `wide` 属性占满整行。
- **`SettingsPageList`**：列表 + 下钻二级页切换（自动接管标题区返回按钮）。
- **`SettingsPageActions`**：把页面级操作按钮挂载到窗口标题区右侧（层不可写时自动整体停用）。
- **`SettingsSaveBar`**：底部固定保存栏（配合 `context.dirty(true)` 触发离开/切标签/关窗时的「放弃未保存更改？」确认框）。

```vue
<!-- web/SnippetsPage.vue -->
<script setup lang="ts">
import type {SettingsFailure, SettingsService} from "@notnotype/nb-plugin-sdk/settings";
import {SettingsRow} from "@notnotype/nb-plugin-sdk/settings/browser";
import type {SettingsPageContext} from "@notnotype/nb-plugin-sdk/settings/browser";
import {itemsSetting} from "../shared/contracts";

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

// 切换“用户 | 本作品”标签时页面不重建，只更新 context.layer，因此每次写入时现场读取
async function save(next: ReadonlyArray<{name: string; text: string}>) {
    const res = await props.settings.update(itemsSetting, [...next], {layer: props.context.layer.value});
    if (!res.ok) {
        // 统一交由设置窗口发失败通知，不必额外依赖通知服务
        props.context.reportWriteFailure?.("常用片段", {
            reason: res.code,
            uncertain: res.code === "unknown-outcome",
            detail: res.detail,
        });
    }
}

function onRowWriteFailed(failure: {readonly code: SettingsFailure; readonly detail: string}) {
    console.warn("SettingsRow write failed:", failure.code, failure.detail);
}
</script>

<template>
    <SettingsRow
        v-slot="row"
        :settings="settings"
        :setting="itemsSetting"
        :layer="context.layer.value"
        :project-title="context.projectTitle.value"
        wide
        @write-failed="onRowWriteFailed"
    >
        <!-- row.value 是当前标签有效展示值，row.disabled 在层不可写时为 true -->
        <button :disabled="row.disabled" @click="save([...(row.value as any[]), {name: '新片段', text: ''}])">
            添加片段（当前 {{ (row.value as any[]).length }} 条）
        </button>
    </SettingsRow>
</template>
```

---

## 五、读写配置的常规 API

在任何运行位置（只要入口 `dependencies` 声明了 `settingsKey`），均可同步读配置、异步写本插件配置：

- `settings.get(settingDef)`：同步返回深冻结有效值，在 Vue `computed`/`watch` 中自动追踪响应；
- `settings.inspect(settingDef)`：同步查看 `source`、`default`、`user`、`project` 各层状态与值；
- `settings.onDidChange((keys) => ...)`：有效值变化时回调（`keys.has(settingDef.key)`），随入口自动注销；
- `settings.update(settingDef, value, {layer?, expect?})`：仅允许写本插件声明的项（传 `undefined` 表示从该层删除键；可选 `expect: {value}` 做比较后写入防止覆盖并发修改）。

---

## 运行位置隔离红线表

| API / 贡献点 | `server` | `project` | `browser` | 说明 |
|---|:---:|:---:|:---:|---|
| `section` / `setting`（`/settings`） | 允许 | 允许 | 允许 | 顶层描述登记，三端均可见声明 |
| `settingsKey` 读 `user` 层 | 允许 | 允许 | 允许 | 同步响应式读取 |
| `settingsKey` 读/写 `project` 层 | **禁止**（`no-project`） | 允许 | 仅绑定作品窗口 | 服务端与书架窗口无项目层 |
| `settingsPage` / `choices`（`/settings/browser`） | **禁止** | **禁止** | 允许 | 依赖 Vue 与设置窗口，导入进后端编译/构建失败 |
| `SettingsRow` 等设置页组件 | **禁止** | **禁止** | 允许 | 仅浏览器 Vue 组件可用 |

---

## 常见报错速查表

| 报错 / 现象 | 原因 | 解决方法 |
|---|---|---|
| 构建报「定义了，却没有写进 `plugin.descriptor([...])`」 | 调用了 `section` 或 `setting`，但漏放进 `plugin.ts` 的 `descriptor` 数组 | 把所有分区与配置项加入 `plugin.descriptor([...])` |
| Page 分区显示「插件没有声明打开分区时激活」（`entry-not-activatable`） | 自己手写原始贡献而漏写了 `onSettingsPage:<分区 id>` 激活事件 | 改用 `settingsPage` 助手并放入 `contributions`，或手动补齐激活事件 |
| 同一分区 ID 在 `sections` 与 `pages` 都声明了 | 跨贡献点分区 ID 冲突 | 两个分区均不显示且配置项落入「其它」；统一只用一种或改名 |
| `update` 返回 `denied` | 试图修改别的插件声明的配置项 | 插件只能写入自己声明的配置项；别人声明的项只读 |
| `update` 返回 `layer-not-allowed` | 往 `project` 层写入了 `layers: ["user"]` 的项 | 写入前核对 `layers` 声明，或把 Page 分区的 `layers` 与配置项对齐 |
| 设置项掉进了「插件设置（其它）」 | 没写 `section`，或 `section` 指向的分区不存在 / 拼错 | 检查 `section` 是否传入分区助手对象或正确的 `<pluginId>.<name>` |
| `settings.update` 返回 `layer-invalid` | 用户的 `settings.json` 存在语法错误或重复键 | 提示用户点击标题区“设置文件格式有误”修复文件 |
