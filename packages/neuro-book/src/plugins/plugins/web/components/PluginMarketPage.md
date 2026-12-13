---
标签: [state:inject, env:portal]
别名: ["插件页的市场", "PluginMarketPage"]
验证入口: PluginsPage
---

# PluginMarketPage

插件页（[`PluginsPage`](./PluginsPage.md)）左栏选中“市场”时的右栏：上面是“市场源”（添加、刷新、移除、停用或启用官方市场），下面是“浏览”（搜索、范围、结果与安装）。行为见 [`runtime/plugin-marketplace.md`](../../../../../../../docs/specs/runtime/plugin-marketplace.md) 输出 14 到 16。只画与发事件：请求、搜索与失败说明在页面持有的 `../market-state.ts`（`useMarkets`），从市场安装走页面的确认框流程。

## 布局与交互

- 标题“市场”与摘要（“N 个可用市场 · M 个插件”，可用 = 启用着且取到过索引）。读取中是转圈；读不到列表是原因与“重试”（`data-plugin-market-load-failure`、`data-plugin-market-retry`）。
- 市场源一节：节标题就是开合按钮（`data-plugin-market-sources-toggle`，`aria-expanded`），平时只剩这一行摘要：一枚状态点（每个源一枚，`data-plugin-market-summary-dot`，取值同行上的状态点）、“N 个市场 · N 个旧副本 · N 个刷新失败”（`data-plugin-market-sources-summary`，`aria-live="polite"`；N 是全部源数，与页头“N 个可用市场”各管各的，计数为 0 的段不写）。**开合规则**：默认收起；列表读完（不在读取中）而可用市场为 0 时自动展开，只自动展开、不自动收起，且只在读完这一刻判断（读取中可用数也是 0，在那时展开会让页面一打开就永久展开；官方上线前去添加第三方市场时可用数从 0 变 1，正在看的那一行不能消失）；开合状态在组件内，换页后回到默认。
  展开后是各源一行 `data-plugin-market-row`（key），行上 `data-plugin-market-state` 是合同的状态（`unavailable`、`fresh`、`stale`、`failed`），再下面是“添加市场…”（`data-plugin-market-add`，也在折叠区里）。每行两行等高：第一行是名字（`data-plugin-market-name`，官方写“官方市场”，第三方写索引自称的名字，没有名字写 key；不缩，最多占行宽一半）、官方或第三方徽标、插件数、地址（先缩，省略号）；第二行是状态文字的固定两行槽位，前面一枚同色状态点（`data-plugin-market-dot`：停用与尚未开放空心、最新绿、旧副本琥珀、失败红）：官方未开放写“尚未开放”，停用写“已停用”，刚刚刷新或添加成功写“刚刚更新”，其余写“更新于 时刻”“刷新失败：原因，用的是 时刻 的副本”“刷新失败：原因”，原因是失败码的固定文字，最多两行；服务端的 `detail`（诊断原文，不随界面语言）只放进悬停提示 `title`；刷新时跳过了条目时旁边有提示。右侧是“刷新”（未开放与停用时停用并说明原因，进行中转圈）与“更多”菜单（`data-plugin-market-more`；官方的“停用”或“启用”，第三方的“移除”，`data-plugin-market-toggle`、`data-plugin-market-remove` 落在菜单项的文字上）。刷新进行中（含别的市场的刷新）、市场在保存改动或页面在处理别的操作时，停用或启用、添加、移除、安装与别的刷新都停用，悬停说明写出原因（`blockedReason`；菜单项停用时说明写在项上），不留点了却被丢掉的按钮。状态变化的播报在摘要上，各行不再各自播报，变化不推开周围内容。
- 失败说明：刷新、停用或启用官方市场与从市场安装的取得、预览失败，写在标题行右侧（`notice`，`role="alert"`，最多两行，全文在 `title`；标题行固定高度，出现与消失不推动下面的内容，页面也不滚动）；下一次操作开始、换页时清掉。添加与移除的失败写在各自对话框里。
- 添加市场：“添加市场”打开对话框（`ModalDialog`，类别“阻断”：要先看到警告，并在框内等服务端校验的结果才能继续；失败写在框里不关；不用 `AlertDialog`，因为它不放输入控件）：第一眼是第三方市场的安全警告（文字引用来自 `list` 的 `warning`），然后地址输入与一栏可选的公钥（plugin-marketplace 输出 21；外部链接不带公钥，这一栏在每次打开时是空的）。提交后在框里等服务端取并校验索引（“正在获取并校验市场索引…”，取消与关闭停用）；失败原因写在表单底部预留两行高度的槽位里（`data-plugin-market-add-slot`，槽位一直在，失败前后框的外形不变）、框不关，改输入就清掉；成功后框收起（收起前按钮一直是进行中），列表多一行“刚刚更新”。
  外部链接（`nbook://market/add?url=…`，plugin-marketplace 输出 17）：插件页切到“市场”后经 `linkAdd` 交来地址；页面取走它，开添加框并预填，框里在警告之外的预留位置（固定两行高，提示出现不推动输入框）里写一行“来自外部链接，确认这个市场可信再添加”（`data-plugin-market-add-link`），初始焦点放“取消”而不是输入框；不提交、不联网，用户点“添加”才走上面的流程。添加框已开着但里面是空的照常预填；已有输入、移除确认框开着、正在添加或刷新市场时，插件页在交来之前就丢弃这条链接（`hold-change` 把框的状态告知插件页，卸载时补发 `false`），不会到这里。提示在这次打开的整个期间都在，用户改了地址也不收，关框后收起。
- 移除：确认框（`AlertDialog` 加 `run`，与同一页的“卸载”确认框同一种写法；确认与取消是它自带的 `data-alert-confirm`、`data-alert-cancel`，失败原因由它写在正文里、是 `data-alert-failure`），写明“从它装的插件保留，但不再检查更新；这个市场的封禁不再生效”；确认后在框里等结果。
- 浏览一节：搜索框（带图标与清除钮，`maxlength` 取合同的上限 200；`data-plugin-market-search` 落在 `Input` 的外层容器上，`data-plugin-market-add-input` 无装饰时在 input 上，测试与 e2e 两种落点都认）；有两个以上可用市场时出现范围选择（全部市场或某一个）。搜索只读本地缓存，不防抖，只采用最新一次的结果。每个结果：名称、id、版本、市场名（第三方的后面带“第三方”徽标 `data-plugin-market-third-party`）、说明、一行“发布者 · 贡献摘要”（不兼容的写“最新版本 x 要求 NeuroBook y”）；名称与 id 有宽度下限，市场名先缩到 0；右端是同宽的一格（132px，结果区窄于 480 时 112px），各形态在格里居中：右边按状态是安装按钮、“更新到 x”、“已安装”（装的是别处的同名插件时 `title` 说明）、重启后才生效的变化（“重启后安装”等，`data-plugin-market-pending` 写变化种类 `install`、`uninstall`、`upgrade`；只有“重启后安装”还带 `data-plugin-market-installed`）或“需要新版应用”（没有按钮）。取得中（`stagingId`）那一项的按钮变成“取消获取”（可点，发 `cancel-stage`，带 `data-plugin-market-staging`），别的安装按钮停用。超过上限时结果下写“显示前 N 个，共 M 个”。
- 空态：没有可用市场（官方未开放时提示添加第三方市场，否则提示先刷新）、没有匹配（写出搜索词与“清除搜索”）、市场里没有插件、搜索失败。

## 数据

```ts
type Props = {
    sources: ReadonlyArray<MarketStatusWire>;
    warning: TextRef | null;
    loadState: "loading" | "ready" | "failed"; loadFailure: string;
    availableCount: number; pluginTotal: number;
    refreshing: ReadonlySet<string>; justUpdated: ReadonlySet<string>;
    blockedReason: string;                  // 写控件为什么停用（悬停说明），空串表示可用
    notice: string;                         // 市场页自己的失败说明，没有为空串
    items: ReadonlyArray<MarketSearchItem>; total: number;
    searchState: "idle" | "loading" | "ready" | "failed"; searchFailure: string; searchedQuery: string;
    stagingId: string | null;               // 正在取得的结果 `<市场 key>:<插件 id>`
    sourceName; itemMarketName; reasonOf; join; timeText;
    addMarket: (source: string, publicKey?: string) => Promise<{code: string; reason: string} | null>;   // 成功 null；失败交回码与原因（决定标记哪一栏），reason 为 "" 表示已卸载
    removeMarket: (key: string) => Promise<string | null>;
    linkAdd?: {url: string} | null;         // 外部链接要预填的添加地址（对象每次新建）；页面取走后发 link-add-taken
};
// v-model:query、v-model:scope；emits: refresh(key)、toggle-official(enabled)、install(item)、cancel-stage、retry、link-add-taken、hold-change(held)（添加框的地址或公钥已有输入，或移除确认框开着，页面据此判断外部链接来时忙不忙；卸载时补发 false）
```

`data-*`：`data-plugin-market-page`、`data-plugin-market-summary`；市场源 `data-plugin-markets`、`data-plugin-market-row`（key）、`data-plugin-market-state`、`data-plugin-market-name`、`data-plugin-market-state-text`、`data-plugin-market-dot`、`data-plugin-market-sources-toggle`、`data-plugin-market-sources-summary`、`data-plugin-market-summary-dot`、`data-plugin-market-refresh`、`data-plugin-market-more`、`data-plugin-market-toggle`、`data-plugin-market-remove`、`data-plugin-market-add`；添加框 `data-plugin-market-add-dialog`、`data-plugin-market-add-form`、`data-plugin-market-add-input`、`data-plugin-market-add-key`（公钥）、`data-plugin-market-add-slot`、`data-plugin-market-warning`、`data-plugin-market-add-error`、`data-plugin-market-add-link`（来自外部链接的提示）、`data-plugin-market-add-confirm`、`data-plugin-market-add-cancel`；移除框 `data-plugin-market-remove-dialog`、`data-plugin-market-remove-body`（按钮与失败原因见 `[data-plugin-market-remove-dialog] [data-alert-confirm]`、`[data-alert-cancel]`、`[data-alert-failure]`）；浏览 `data-plugin-market-notice`（失败说明）、`data-plugin-market-search`、`data-plugin-market-scope`、`data-plugin-market-result`（插件 id）与 `data-plugin-market-result-market`（市场 key）、`data-plugin-market-result-name`、`data-plugin-market-result-from`（市场名）、`data-plugin-market-install`、`data-plugin-market-updatable`（新版本）、`data-plugin-market-installed`、`data-plugin-market-pending`（变化的种类）、`data-plugin-market-incompatible`、`data-plugin-market-truncated`、`data-plugin-market-empty`（`no-source`、`no-match`、`no-plugins`、`failed`）。

## 隐藏通道理由

- `state:inject`：经 `usePluginsText()` 取本插件目录的文字，经 `useText()` 把服务端交来的文字引用（添加市场的警告）翻成当前语言。
- `env:portal`：来自 `ModalDialog`（添加框）、`AlertDialog`（移除框）和 `Select`（范围）。
