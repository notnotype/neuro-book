---
标签: [state:local, state:inject]
---

# ChapterArrangePage

章节编排工作台编辑页容器组件（对应 `docs/specs/plot/chapter-arrange.md`）。

## 职责

- 接入工作台编辑器页状态（排法方向、单轴/多视角布局、作者开合过的侧栏、节奏带开关、要不要跨章伏笔与它的比例尺）和窗口级 `PlotBeatsSharedStore`。
- 负责未开作品空态、首次读取失败（`ReadFailure` + 重试）、初次加载中提示，以及世界离线或只读时的降级横幅与只读穿透。
- 就绪后在铺满的画布区域内渲染 `StoryBeatArrange`。
- 给画布的 `#rhythm`、`#strands` 两个插槽配数据：节奏带（`ArrangeRhythm`）的字数来自 canon 的共用缓存 `chapterWordCountsKey`，章头也要写字数，所以一直要全书的字数，卸载时撤掉；跨章伏笔（`ArrangeStrands`）读作者账本（`foreshadow-ledger.ts`、`foreshadow-desk.ts`，与伏笔页同一份），编辑抽屉与新建窗口是 `ForeshadowEditing`，盖在画布上、不挤动章列。没有账本客户端时两样伏笔都不画。
- 跨章伏笔的展开与高经 `strands`（`beats/arrange-strands-record.ts`，按作品记在本机）读写，IDE 与编排景共用；没给时只在这一页里记着。只有横排单轴读写它：纵排与多视角总是收着打开，在那里展开只管那一种排法。
- 编排景里通过 `useSceneStageActions(ARRANGE_SCENE_ID)` 认领并经 `StoryBeatArrange` 的 `#scene-actions` 插槽在头栏最右端渲染“双视图”与“剧情与节拍池”；按主画布容器宽度在 `< 720px` 时先收场景动作文字为纯图标。
- 编排景里把当前章、换章与两个数登记给右岛（`beats/arrange-island.ts`），待排构想经 `Teleport` 放进右岛；卸载时撤掉登记。
- 章的菜单里“打开这一章”经 `openChapter` 打开正文；没给时没有这一项。

## 隐藏通道理由

- `state:local`：纵排与多视角里临时展开的弦、共用的账本读取与抽屉状态。
- `state:inject`：经 `usePlotText()`、`useText()` 取翻译端口。
