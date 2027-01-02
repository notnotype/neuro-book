---
标签: [state:local, state:inject]
别名: ["拆节拍设置", "Split Settings"]
---

# SplitSettingsPage

设置窗口“写作与编辑”页里的“拆节拍”一组（[`plot/split.md`](../../../../../../../../docs/specs/plot/split.md) 输出 13）。

## 布局

一张 `SettingsGroup` 卡，三行：

1. **用哪个模型**：一整行可点击的导航行，写明现在用的是“剧情整理”角色和对应模型（单独选了写“用‘剧情整理’ · 模型名”，跟主力写“用‘剧情整理’（跟主力 · 主力模型名）”，不可用或未选时标警示）；点击后直接跳到“服务商与模型 › 默认模型”并停在“剧情整理”那一行。
2. **额外要求**：多行文字，宽排法，按声明画（`SettingsFieldRow` 的缺省控件）。
3. **完整的提示词**：`SettingsDisclosureRow`，缺省收着；“复制”常在行尾，收着也能点。展开是只读的两段：系统提示词、正文，最高 420px，超出在里面滚。

## 交互

- 额外要求是所有作品共用一份，离开输入框时保存。
- 提示词由真正发送时用的同一段代码拼出（`core/split/prompt.ts`），材料的位置写着“这里放什么”；额外要求存好就跟着变。
- 复制的是两段全文；浏览器没给剪贴板时按钮不变成“已复制”。

## 数据

`context`、`settings` 由设置窗口与插件入口给；`models` 是 `createSplitModels` 的那一份，页面挂上才开始读；`openRole` 打开默认模型页并聚焦到“剧情整理”。没有事件、没有 expose。

## 定位点

`data-split-settings`（整组）、`data-split-model-link`、`data-split-model-summary`、`data-split-extra`、`data-split-prompt-toggle`、`data-split-prompt-copy`、`data-split-prompt`、`data-split-prompt-part`（`system`、`user`）。
