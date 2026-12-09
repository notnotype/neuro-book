---
标签: [state:inject, env:portal]
别名: ["安装对话框", "PluginInstallDialog"]
验证入口: PluginsPage
---

# PluginInstallDialog

插件页的安装对话框：一个来源输入框收全部写法（文件夹、`.nbook.zip`、`owner/repo`、GitHub 地址、`git+https://…#v1`），也能选文件夹上传。建在 `ModalDialog` 上，不发请求：提交、取消获取与选出的文件都经事件交给 [`PluginsPage`](./PluginsPage.md)。

## 布局与交互

- 输入框（打开时自动聚焦）、一行提示与“选择文件夹…”（页面给了上传客户端时才有）、固定高度的提示区（失败原因）。上传中“选择文件夹…”用 `aria-disabled`（保持可聚焦，不响应点击）。解析提示不在这里：`stage` 的 `hint` 在确认框里写。页脚左侧状态行写“正在获取 …”或“正在上传 N%”。
- 提交：Enter 或提交按钮。来源为空时只聚焦输入框。获取中提交按钮换成“正在获取…”（`aria-busy`，不用 `loading`，因为它要保持可点），点它、页脚的“取消获取”或 Esc 都是放弃获取，框留着、输入保留、焦点回输入框。上传期间不能放弃（请求已发出）。
- 失败写在提示区（`role="alert"`），空闲、获取中、失败三态外框不跳动；失败后焦点回输入框。
- 获取与预览成功后由页面先关本框，等 `closed` 再开确认框，两个模态不叠放。
- 外部链接预填（`fromLink`，[`plugin-sources`](../../../../../../../docs/specs/runtime/plugin-sources.md) 输出 23）：输入框上方的预留位置（固定两行高，空闲时也占着，所以提示出现与消失不推动输入框和外框）里写一行警告色的提示“来自外部链接，确认来源可信再安装”（`data-plugin-install-link`），初始焦点在“取消”而不是输入框（首次挂载由 `initial-focus`；框已开着时 `fromLink` 变真，由 `watch` 把焦点移到“取消”，两条都留），回车不会直接发出获取请求。提示说的是“这个框由外部链接打开”：用户改了来源它仍在，页面在框关闭时才把 `fromLink` 收回，关框时来源也一并清空。

## 数据

```ts
type Props = {open: boolean; source: string; staging: boolean; uploadPercent: number | null; blocked: boolean; problem: InstallProblem | null; canUpload: boolean; fromLink?: boolean};
// emits: update:open、update:source、submit、cancel-stage、folder-picked(files)、closed；expose: focusInput
```

`data-*`：`data-plugin-install-dialog`、`data-plugin-path`、`data-plugin-install-link`、`data-plugin-install`、`data-plugin-staging`、`data-plugin-install-close`、`data-plugin-choose-folder`、`data-plugin-folder-input`、`data-plugin-problem`（失败码）、`data-plugin-staging-status`、`data-plugin-upload-progress`。

## 隐藏通道理由

- `state:inject`：经 `usePluginsText()` 取本插件目录的文字。
- `env:portal`：来自 `ModalDialog`。
