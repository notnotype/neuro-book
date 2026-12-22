---
标签: [state:inject]
别名: ["重启后生效", "PluginRestart"]
验证入口: PluginsPage
---

# PluginRestart

有改动等着重启时的一句“N 处改动，重启后生效”与“现在重启”，画在“装着的插件”标题右边；市场开着时画在市场上面。页面只在有改动时挂它。

- 服务端不能自己重启（`available` 为假）时只有这句话。
- 点按钮发 `restart`；请求、列出在跑的工作的确认框与失败归页面（[`PluginsPage`](./PluginsPage.md)）。
- 请求被受理后这句话换成“正在重启”（`role="status"`，会播报），按钮停用并带 `data-plugins-restarting`。停用的按钮留不住焦点，页面调 `focusStatus()` 把焦点放到这句话上。

定位：`data-plugins-restart`（根，也带 `data-plugins-restart-pending`）、`data-plugins-restart-now`（按钮）。

## 隐藏通道理由

- `state:inject`：经 `usePluginsText()` 取本插件目录的文字。
