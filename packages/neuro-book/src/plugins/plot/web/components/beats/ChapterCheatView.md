---
标签: [state:local, state:inject, state:shared-write, io:rpc, env:portal]
---

# ChapterCheatView

原生工作台侧栏/面板视图「本章剧情小抄」（注册于 `workbench.views`，默认停靠右栏，支持用户原生拖拽至底栏或浮窗）。

## 职责与数据边界

- **自动跟随活动章节**：订阅 `nbook.editor/activeDocument`，当活动正文属于活页夹章节时自动同步展示该章数据；切到非章节页面时保留最近查看的章节并标明状态，未打开任何正文时显示友好空态与快捷入口。
- **真实数据驱动**：
  - 本章拍卡流：读取窗口级 `PlotBeatsSharedStore` 投影出的真实本章讲述与拍，按讲述顺序展示已写/计划/失联状态、视角、场景与一句正文；支持直接呼出共用「编辑一拍」浮窗修改落盘，或在剧情画布/编排中定位。
  - 本章防穿帮与伏笔提醒：按当前章调用 `nbook.plot/author` 的 `ledger` 与 `nbook.plot/world` 的 `beforeWriting`，克制展示本章计划伏笔节点、沉默过久伏笔、到期决策、目标前提变化与地址守卫提醒；无提醒时整块隐藏不堆噪声。
- **快捷底条**：底部固定提供「展开大画布」与「右分屏编排」入口。

## 样式与状态

- 严格消费 `nb-ui` 主题语义变量，零硬编码色值、零左边框装饰色条、零中文斜体；数字计数使用 `tabular-nums`。
- 选中、悬停与刷新状态过渡遵循 `--motion-fast` 与 `--ease-out`。
