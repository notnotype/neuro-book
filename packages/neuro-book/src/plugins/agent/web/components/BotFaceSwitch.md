---
标签: [state:local]
验证入口: BotPanelShowcase
别名: ["Bot 分区切换", "头部分区切换"]
---

# BotFaceSwitch

Bot 面板头上的分区切换（聊天 / 委托单 / 记忆）：照 `chat-r3-s3` 原稿画法实现，没有浅色底槽分段条，宽头上只写字，选中项垫一层很淡的底；保留暖橙待处理计数角标与提醒小点。

## 布局与交互

- 无外底槽、无滑动指示块；每项直接排开，悬停显淡底，选中项垫 `--text-main` 混出的淡底、字重加粗，不描边不投影（上一行的区域切换同一种画法）。圆角消费 `--radius-control`。
- 短名与全称：`label` 是看得见的短名（“记忆”），`title` 是悬停提示与读屏名（“记忆与文件”），不给时同 `label`。
- 切换零挪位：文字用 `inline-grid` + 隐藏粗体副本（`data-label`）按粗体预先留宽，计数角标与提醒点不随选中消失，三项来回点击时每一项的左边位置与宽度均保持不变。
- 支持 WAI-ARIA `radiogroup` / `radio` 与方向键、Home、End 切换。
- 监听所在面板头（`[data-panel-head]`、`[data-agent-head]`、`[data-companion-head]`）宽度：宽头上只写字；窄于 400px（2 项窄于 320px）时收成固定 36×30px 的图标按钮（淡底只画中间 32×26px），角标与提醒点外挂右上角并带纸面色描边切口（与图标保持 0% 压盖），同样零挪位、不挤掉 Bot 名字。可选属性 `hostEl` 承接 `<Teleport>` 目标元素，跨布局（如 Agent 景 ↔ IDE 窄右栏）迁入新面板头时立即重绑 `ResizeObserver` 并重算紧凑态。

## 状态与动效

- 背景与文字色按 `--motion-fast` / `--ease-layout` 过渡；减弱动效时关闭过渡。

## 隐藏通道理由

`state:local`：窄宽紧凑态标记（由监听面板头宽度的 `ResizeObserver` 更新）。
