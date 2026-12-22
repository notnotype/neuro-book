---
标签: [state:local, state:inject, state:shared-write, io:rpc, env:portal]
---

# ChapterCheatView

原生工作台侧栏/面板视图「本章剧情小抄」（注册于 `workbench.views`，默认停靠右栏，支持用户原生拖拽至底栏或浮窗）。

## 职责与数据边界

- **自动跟随活动章节**：订阅 `nbook.editor/activeDocument`，当活动正文属于活页夹章节时自动同步展示该章数据；切到非章节页面时保留最近查看的章节并标明状态，未打开任何正文时显示友好空态与快捷入口。
- **真实数据驱动**：
  - 此刻舞台态势（W-3 在场人物脑内认知）：从本章拍的 `cast` 提取在场人物（无 `cast` 时由后端自动回退主要角色），并行调用 `nbook.plot/author` 的 `secrets` 投影各人物当前知情态（6px 状态圆点 + 知道/误信/怀疑/蒙在鼓里）、楷体 `--font-emphasis` 误信原句、读者信息差提示与淡朱砂底保密红线；无秘密或离线时静默折叠不占空位，点击行调用 `onOpenSecrets` 直达「谁知道什么」。
  - 本章拍序流：读取窗口级 `PlotBeatsSharedStore` 投影出的真实本章讲述与拍，以无框排版行 + 发丝底分隔展示序号（`tabular-nums`）、6px 状态圆点、视角与一句正文，悬停渐显行尾编辑与定位图标按钮；支持直接呼出共用「编辑一拍」浮窗修改落盘，或在剧情画布/编排中定位。
  - 保密红线与本章伏笔：按当前章调用 `nbook.plot/author` 的 `ledger` 与 `nbook.plot/world` 的 `beforeWriting`，以无框发丝行展示本章伏笔节点、沉默过久伏笔、到期决策、目标前提变化与保密红线；无提醒时整块隐藏不堆噪声。
- **快捷底条**：底部透明轻条提供「展开大画布」与「右分屏编排」入口；场景模式里收着的写作搭子占着窗口右下角时，右端按外壳的 `--workbench-corner-reserve` 让开。

## 样式与状态

- 透明底色直接落在工具面板材质上，零灰底套白盒、零硬编码色值、零左边框装饰色条、零中文斜体；误信原句使用 `--font-emphasis` 楷体，数字计数使用 `tabular-nums`；拍状态点以实心圆（已写）、空心圈（计划）与菱形加文字（失联）区分，不只靠颜色。
- 选中态使用 `--accent-bg` 与 `--radius-control`；行与区段入口具备 `nb-ui-focus-ring` / `nb-ui-focus-ring-inset` 键盘焦点环；悬停与显隐过渡对 `background-color`、`color`、`opacity` 遵循 `--motion-fast` 与 `--ease-layout`。
