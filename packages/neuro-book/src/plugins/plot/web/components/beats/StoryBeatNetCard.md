---
标签: []
---

# StoryBeatNetCard

第 24 轮因果网图（`StoryBeatNet`）的拍卡片（`w00039-t54`）。样子照第 23 轮因果图的卡：外壳、圆角、左竖条、标题行、摘要行、底行色点的排法、字号、留白都同它，只有一种疏密。一张卡一拍，定宽定高（`story-beat-graph.ts` 的 `CARD`，elkjs 要先知道节点尺寸），撑满宿主给的框；卡片只画，不自己处理选中与跳转。卡片不写章（因果网不和章关联）。一场戏里的拍画成竖排块 `StoryBeatNetSceneCard` 里的一行，外壳与这张同一套；这张卡只画没归场的拍（含没先后的拍）。

## 内容

- 标题行：有标签时最左侧渲染 6px 轻标签色点（第一个标签的颜色，替代旧左缘粗竖条）；随后是一句话（一行截断，悬停看全文），右端依次是开端（小旗，作者标了才有）、层数、问题记号。标题行可以拿起（`dragHandle`，拖动改先后用）。
- 摘要行：算出的时间范围（“第 42 天”“约 2022.9 到 2022.11”“起点不知道”；只有原话时照写原话、楷体 `--font-emphasis` 淡一档），再淡写描述；放不下时截断。
- 底行：左边第一个标签的色点与名字，其余写“+N”；右边写在场的人物（宿主截好）与例外（未写、设想、未讲、讲 N 次），“已写”、讲过一次不写（第六段）；都没有时右边那一格不出。放不下时先截标签名。

## 样子

| 样子 | 外观 |
|---|---|
| 已写 `written` | 面板底、实线边、浅投影 |
| 未写 `unwritten` | 浅灰底、实线边、标签色点淡一档 |
| 设想 `idea` | 同未写，标题字也淡一档（第六段起不用强调色淡底：那是查找命中） |
| 没有先后 `unplaced` | 不论哪种样子，边改成虚线；虚线只留给它 |
| 日常 `standalone` | 标题字淡一档 |

## 状态

- `selected`：强调色边，外缘叠一圈强调色描边（不改其余卡片）。
- `lit`：上下游、筛选点亮时边框换强调色淡一档。
- `dimmed`：上下游或筛选淡化其余时不透明度降到 0.22。
- `hit`（查找命中）：一层淡强调底，边框换淡强调色；`maybe`（时间条件里只是可能的命中）：淡底浅一半、边框点线；`touched`（悬停的那条线的一头）：边框换次一档的字色；`passing`（查找“淡化其余”时路过）：边框虚线、淡强调色；`warn`（检查里走到的时间打架）：警示色边，选中时强调色圈外面再一圈警示色。
- `kbd`（键盘焦点，或 `:focus-visible`）：和选中同一圈强调色，外面多一圈 3 像素淡光。
- `recent`（第八段：刚建、刚接、刚挪过）：外面一圈淡强调色的光晕 1.4 秒退掉；减弱动效时不动。
- `layerMark`（“↑1”）：标题行右端一个强调色小胶囊，箭头画成图标、后面是层数；`problems`：标题行右端一个警示色小三角（悬停写是什么问题，点了发 `problem`）；`timeConflict`：时间后面一个警示色小三角，时间照写。
- 只有 `tabStop` 的那张卡 `tabindex=0`（画布在 Tab 顺序里只占一站）。
- 悬停只加深边框与投影，不改尺寸。
- 过渡：边框色、投影与底色 `--motion-fast`、不透明度 `--motion-base`，曲线 `--ease-layout`；宿主挪动位置时的过渡写在宿主上。

## Props

`text`、`description`、`look`、`tags`（`{id, name, hue}[]`）、`tellNote`（`""`、`"未讲"`、`"讲 N 次"`）、`timeLabel`、`timeIsQuote`、`timeConflict`、`standalone`、`opening`、`people`、`actor`（演员视角：`{degree, label, title}`，占人物那一格）、`unplaced`、`selected`、`lit`、`dimmed`、`hit`、`maybe`、`touched`、`passing`、`warn`、`layerMark`、`problems`、`tabStop`、`kbd`、`dragHandle`、`recent`。事件：`click`、`dblclick`、`keydown`、`mouseenter`、`mouseleave`、`pointerdown`、`focus`、`problem`。
