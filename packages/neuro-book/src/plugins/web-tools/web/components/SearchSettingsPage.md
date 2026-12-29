---
标签: [state:local, state:inject, env:portal]
别名: ["上网查资料", "搜索与网页", "Search and Web"]
---

# SearchSettingsPage

设置窗口“本领与联网”页的“上网查资料”一组（[`web/settings-page.md`](../../../../../../../docs/specs/web/settings-page.md)）：选网页工具（`web_search`、`web_fetch`）用哪家搜索服务，填它的密钥并检测，设怎么搜。它是页面，不是宿主：密钥与检测全在数据模块（`web/search-store.ts`），各设置项经传入的配置服务读写用户层；写失败交给窗口通知（`reportWriteFailure`）。改了就写，没有“未保存”状态。

## 布局

一张 `SettingsGroup` 卡片，自上而下：

- 用谁搜：`ChoiceGroup` 独立选块，每项前面是 [`ProviderLogo`](../../../../ui/provider-icons/ProviderLogo.md)；
- 密钥（[`ApiKeyField`](ApiKeyField.md)）；
- 通不通：右边“测一下”，结果写在行下的状态行；
- 搜得多细：只有 Tavily 有，换过去时按高度展开（`ChoiceGroup` 独立选块）；
- 每次看几条、不去这些网站；
- 接口地址：能点开的一行（`SettingsDisclosureRow`），收着时写现在用的地址，改过的默认开着。

密钥、检测、接口地址都是“用谁搜”选中的那家的。顶上可能有一句只读或密钥文件读不了的提示。

## 交互

- 第一次挂载时让数据模块取状态（`start()`）；拿到状态之前密钥框是“读取中”。
- 选一家：这家有密钥、或使用中的那家也没有密钥时直接写 `nbook.web/provider`；否则进入“等着启用”：卡片换成这家、焦点进它的密钥框、密钥下面写“填好就换成 Tavily，现在用的还是 DeepSeek”，密钥写入成功后自动写设置。选回使用中的那家、清除这家的密钥、离开这页时等待作废。
- 每次看几条改到 1 到 10 的整数就写，范围外原位提示；不去的网站每加一项把整串归一化（只留主机、小写、国际化域名转 punycode、去重）后写，有一项不像域名时原位提示、整串不写。
- 接口地址失焦或回车时写，清空回到缺省，不是 http 或 https 时原位提示；换一家时没交出的草稿与提示不留。
- 写失败的主语：密钥是“DeepSeek 的密钥”，设置项是这一项的标题；`unknown-outcome` 时 `uncertain` 为真。

## 数据

```ts
defineProps<{
    store: SearchStore;                                             // 浏览器入口建的数据模块
    settings: SettingsService;                                      // 本插件的配置服务：读写各设置项
    writable: boolean;                                              // 当前标签那一层能不能写（页面上下文的 writable）
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];  // 写失败交给窗口通知
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。可观察的属性：根 `data-search-settings`、`data-search-detail="<卡片此刻写的那家>"`，服务商选块 `data-search-provider`（每项 `data-value`），检测按钮 `data-search-check`、它那一行 `data-search-check-row`，接口地址那一行的按钮 `data-search-advanced`。

## 不支持

- 单本书另设（只有用户层）。
- 显示已存的密钥；环境变量引用。
- 不换过去就改另一家的密钥与接口地址。

## 隐藏通道理由

- `state:local`：等着启用与正在写的那家、接口地址开没开、接口地址与条数的草稿与原位提示、密钥框里有没有待交出的输入。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：设置行的提示由 `Tooltip` 传送到宿主提供的目标（缺省 `body`）。

数据模块、配置服务、`writable` 与 `reportWriteFailure` 都经属性传入，所以页面没有 `io:*` 与 `state:shared-*` 标签，能在 Lab 里用内存里的远程合同替身与设置宿主摆出来（`web-tools/web/lab/SearchSettingsPageFixture.vue`）。
