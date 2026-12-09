---
标签: [state:local, state:inject, env:portal]
别名: ["安装确认框", "PluginConfirmDialog"]
验证入口: PluginsPage
---

# PluginConfirmDialog

安装、升级、降级、更换来源的确认框；一键更新有提醒时与“全部更新”停下时是同一个框。建在 `AlertDialog` 上（`tone="neutral"`），不发请求：页面把安装函数作为 `run` 交进来，失败原因由它交回、`AlertDialog` 写在正文里。不用 `ModalDialog`：确认后成功即关框，“全部更新”的下一个插件在这个框收起之后重新打开，不在框里换内容。

## 布局与交互

- 标题与确认按钮随预览的关系：安装、升级、降级、更新来源。正文：插件名与版本（升级、降级写“旧版本 → 新版本”）、id 与发布者、来源（带种类；从市场装时写法同详情的来源一行，`marketOriginText`：官方写“官方市场”，第三方写“第三方市场 · 市场名”，`data-plugin-confirm-market` 取 `official` 或 `third-party`；索引自称的发布者与清单里的发布者不同时，身份行后加一句提醒 `data-plugin-confirm-market-publisher`；拖入的文件夹或插件包的名字与大小写在下面一行，`stage` 解析来源时交回的一句提示 `hint` 写在其后，任何来源都可能有，`data-plugin-confirm-hint`）、代码仓库（链接）、贡献摘要；“需要注意的变化”区按 `remindersOf`（与命令行共用）逐条写：降级、来源变了（写原来源与现来源）、本地改动、仓库地址变了（写出原地址与新地址，原地址取预览的 `previousRepository`，服务端没给时只说“不同”）、新增服务端代码、新增 Agent 工具、重启后受阻的插件与没核对的插件；最后是完全信任的一句话。没有任何变化时不画这一区。
- “取消”（初始焦点，不让回车直接确认受信任的代码）与确认；确认后进行中，Esc 与“取消”都关不掉，点遮罩不关。失败原因由 `run` 交回，写在正文下面；`pauseNote`（“全部更新”停在这个插件时的进度）写在正文末尾。框宽是 `AlertDialog` 的 420px，没有页脚状态行。
- 关闭期间保留上一次的预览，淡出动画里正文不会先变空。

## 数据

```ts
type Props = {open: boolean; preview: InstallPreview | null; run: () => Promise<string | null>; pauseNote?: string; sourceNote?: string; hint?: string; join: (parts: ReadonlyArray<string>) => string};
// emits: update:open、closed
```

`data-*`：`data-plugin-confirm-dialog`；取消与确认是 `AlertDialog` 自带的 `data-alert-cancel`、`data-alert-confirm`，在框的根属性之下找；其余见 [`PluginsPage.md`](./PluginsPage.md) 的“数据”。

## 隐藏通道理由

- `state:local`：上一次的预览（关闭动画里用）。
- `state:inject`：经 `usePluginsText()` 取本插件目录的文字。
- `env:portal`：来自 `AlertDialog`。
