---
标签: [state:local, state:inject, env:global, env:timer, env:portal]
---

# StoryBeatArrange

章节编排主画布组件（对应 `docs/specs/plot/chapter-arrange.md`、`docs/specs/plot/beat-editor.md`、`docs/specs/plot/beats.md` 输出 12–18）。承袭 26 轮评审定稿的整列面板、横向多视角矩阵、纵向视角线、按标签穿线、停靠式编辑一拍窗口、浮着的编辑视角窗口与实时 FLIP 让位手感，底层全部接入真实 `PlotBeatsSharedStore`、`plot/core/beats/` 与活页夹章卷成对写接口。

## 布局与能力

- **顶栏**一行 40 像素，宽窄同一个样子：左边返回键、`‹ 当前章 ▾ ›`（`Ctrl+G` 挑章，跳章时按卷分组，卷名一行点了到那一卷第一章）、章段计数；右边“视图”浮层（方向与单轴/多视角的 `ChoiceGroup`，节奏带、视角线、跨章伏笔的 `Switch`，按标签穿线，图例与按键）、撤销/重做、新建章/卷、固定侧栏开关与编排景 `#scene-actions` 插槽（承载“双视图”与“剧情与节拍池”）。浮层里只列当前排法用得上的项。编排景里（`island.hosted`）头栏窄于 560 像素时再将“视图”“新建”文字收为纯图标（场景按钮在 720 像素先收），IDE 模式仍按 760 像素收“新建”。
- **画布与子组件**：横向单轴（304px 一列，按水平可视区虚拟化）、横向多视角（`StoryBeatArrangeHLanes`）、纵向单流与视角线（`StoryBeatArrangeRailGutter`）、按标签穿线（`StoryBeatArrangeThreadOverlay`）、底部因果浮条（`StoryBeatArrangeDock`）、右侧分区侧栏（`StoryBeatArrangeSide`）。
- **第一次打开的样子**（`beats/arrange-defaults.ts`）：自动方向按顶栏以下的整块地方（画布加侧栏）判，侧栏开合不改变方向；侧栏缺省只在剩给画布的地方不窄于 760px、也不小于高时开着，挂载时量一次，不播收起的过渡。作者开合过以后以作者的为准：`initialSideOpen` 传回上次的选择（null 是没动过），每次开合发 `update:side-open`。
- **编辑窗口**：画布右缘/底缘停靠槽 `.sba-edit-dock` 停靠「编辑一拍」共用窗口（`StoryBeatNetEdit`）；「编辑视角」窗口（`StoryBeatArrangePovEdit`）浮在页面上、不占画布。两个互斥。
- **成对写与非空保护**：章与卷的新建/改名/调序走活页夹写入并同步世界服务；删章先检正文与生效正文讲述（`chapter-not-empty`）、先删世界细纲/失联讲述再删活页夹；删非空卷拒收 `volume-not-empty`；一边失败在画布顶上显示可关闭横幅，撤销按相反顺序补偿。
- **双页联动**：挂载时登记 `store.setArrangeOpen(true)`，卸载时复位 `false`；讲述修改与章卷写均标记 `shapeSafe: true` 不触发因果网重排；选中拍与因果网双向跟随但不抢焦点、不污染返回栈。
- **横轴上的两条**：`#rhythm`（作用域 `axis`、`beats(章 id)`、`written(章 id)`）画在章列上面，只在横排单轴、`rhythmOpen` 为真时有，开关发 `update:rhythm-open`；`#strands`（作用域 `axis`）贴画布底边，`strandsShown` 为假时不画，开关发 `update:strands-shown`。两处各在自己的裁切容器里，平移层在滚动事件里直接写 `transform`，与章列同一帧平移；在它们上面横着滚，滚的是章列。`axis` 是章列在画布内容坐标里的位置（`beats/arrange-axis.ts`），`stageH` 是画布舞台的高，伏笔抽屉按它定最多几行。它的身份不变、各项现读：横滚时只有 `scrollX` 变，`chapters` 仍是同一个数组，画布自己不因横滚重画（单轴）。
- **横排单轴的列头**：每卷第一章上面一行小字卷名（书里没有卷时整行不占地方）；章号与章名，操作按钮悬停、聚焦才现；段数、已写几段（一段都没写时不写）与正文字数（`words`，没读到时不写）。`nowChapter` 是写到的那一章，章号前画朱砂小圆点；当前章画强调色小圆点，整列不染色。纵排的章头写同样的三个数。
- **底色**：活动标签、顶栏、章列铺开的地方（`--sba-canvas`）、侧栏与跨章伏笔是同一张纸面（`--panel-surface`），与正文、图鉴墙一致，中间不另起底色；层次只靠拍卡：比纸面差一丝暖色，加细描边与浮影，暗色下比纸面亮一档。列不画框，列间一道发丝线，底边渐隐。`island.hosted` 为真时顶栏底线两端缩进。
- **侧栏放进右岛**：`island.hosted` 为真时标签页不留侧栏与它的开关，`StoryBeatArrangeSide` 经 `Teleport` 放进 `island.poolHost`，拖动另起一场会话、影子挂到 `body` 上；`side-open` 在这时读写的是右岛，不改作者存下的侧栏选择。
- **打开一章的正文**：宿主给了 `openChapter(章 id)` 时，章菜单第一项是“打开这一章”，本章剧情面板跟着它走；没给（嵌在别处预览）就没有这一项。选中一拍不打开正文，也不带走面板。
- **expose**：`goChapter(章 id)`、`scrollToChapter(章 id)`、`activeChapterId`、`untoldCount`、`axis`，页面用来登记右岛、响应弦上的跳转，并在换排法时收起临时展开的伏笔。
