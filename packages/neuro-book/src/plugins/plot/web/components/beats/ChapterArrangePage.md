---
标签: [state:local, state:inject]
---

# ChapterArrangePage

章节编排工作台编辑页容器组件（对应 `docs/specs/plot/chapter-arrange.md`）。

## 职责

- 接入工作台编辑器页状态（排法方向、单轴/多视角布局、作者开合过的侧栏、节奏带开关、跨章伏笔的展开与比例尺）和窗口级 `PlotBeatsSharedStore`。
- 负责未开作品空态、首次读取失败（`ReadFailure` + 重试）、初次加载中提示，以及世界离线或只读时的降级横幅与只读穿透。
- 就绪后在铺满的画布区域内渲染 `StoryBeatArrange`。
- 给画布的 `#rhythm`、`#strands` 两个插槽配数据：节奏带（`ArrangeRhythm`）的字数来自 canon 的共用缓存 `chapterWordCountsKey`，节奏带开着时才要全书的字数，卸载时撤掉；跨章伏笔（`ArrangeStrands`）读作者账本（`foreshadow-ledger.ts`、`foreshadow-desk.ts`，与伏笔页同一份），编辑抽屉与新建窗口是 `ForeshadowEditing`，盖在画布上、不挤动章列。没有账本客户端时两样伏笔都不画。
- 跨章伏笔贴章列的哪一边：窗口在编排景里（`island.hosted`）时贴画布底边；在 IDE 里贴章列上边，因为编辑区下面已有工作台的底部面板，底部不再叠第二条。开合、比例尺与选中的一条两处共用。
- 跨章伏笔没有被作者开合过时，画布不矮于 620、不窄于 720 像素就展开；画布第一次画出来时量一次。
- 编排景里把当前章、换章与两个数登记给右岛（`beats/arrange-island.ts`），待排构想经 `Teleport` 放进右岛；卸载时撤掉登记。

## 隐藏通道理由

- `state:local`：画布放不放得下展开的弦、共用的账本读取与抽屉状态。
- `state:inject`：经 `usePlotText()`、`useText()` 取翻译端口。
