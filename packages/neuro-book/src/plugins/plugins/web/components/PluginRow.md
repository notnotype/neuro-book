---
标签: [state:inject, env:portal]
别名: ["插件的一行", "PluginRow"]
验证入口: PluginsPage
---

# PluginRow

插件页（[`PluginsPage`](./PluginsPage.md)）“装着的插件”里的一行：图标、名字、版本与来源、启用开关、“更多”；点名字就地展开 [`PluginDetail`](./PluginDetail.md)。建在 [`SettingsDisclosureRow`](../../../../ui/settings/SettingsDisclosureRow.md) 上。不发请求，操作都经事件交给页面。

## 布局

- 30px 的淡底图标：底色跟主状态的色调走，没有状态时是主题色。
- 名字后面最多一枚主徽标（`data-plugin-primary-badge`，值是种类），短文字；全文在悬停里。
- 第二行“1.2.0，来自官方市场”；来源不知道时只写版本。
- 右边是开关（`data-plugin-toggle`，值是插件 id）与“更多”（`data-plugin-more`）：固定在此版本或取消固定、卸载（菜单项文字上的 `data-plugin-pin`、`data-plugin-unpin`、`data-plugin-uninstall`）。内置插件与卸载中的插件没有这两样。
- 行的按钮带 `data-plugin-row`（id）与 `data-plugin-status`（主状态的种类，没有状态时没有这个属性）。

## 交互

- 点名字发 `toggle-open`；开没开由页面记着（`open`）。
- 开关发 `toggle(enabled)`，菜单发 `pin(pinned)`、`uninstall`；详情里的“更新”“重试”原样往上传（`update`、`check-updates`）。
- 有写操作在进行（`busyKey`）时，除了正在操作的那个开关，别的都停用。被市场封禁时开关停用，原因在悬停与读屏描述里；本地来源与被封禁的插件不能固定。

## 隐藏通道理由

- `state:inject`：经 `usePluginsText()` 取本插件目录的文字。
- `env:portal`：来自 `DropdownMenu`。
