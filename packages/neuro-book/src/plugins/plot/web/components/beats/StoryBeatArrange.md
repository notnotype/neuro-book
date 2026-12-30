---
标签: [state:local, state:inject, env:global, env:timer, env:portal]
---

# StoryBeatArrange

章节编排主画布组件（对应 `docs/specs/plot/chapter-arrange.md`、`docs/specs/plot/beat-editor.md`、`docs/specs/plot/beats.md` 输出 12–18）。承袭 26 轮评审定稿的整列面板、横向多视角矩阵、纵向视角线、按标签穿线、停靠式编辑一拍窗口、浮着的编辑视角窗口与实时 FLIP 让位手感，底层全部接入真实 `PlotBeatsSharedStore`、`plot/core/beats/` 与活页夹章卷成对写接口。

## 布局与能力

- **顶栏三组**：左组（返回键、`< 当前章 >`、`Ctrl+G` 挑章、章段计数）；中组（无底槽 `ViewSwitch` 方向与单轴/多视角切换、全部展开/收起、纵向视角线、按标签穿线、`?` 图例；窄于 1080px 收进“视图”浮层，浮层内为 `ChoiceGroup`）；右组（撤销/重做、新建章/卷、固定侧栏开关）。开关类按钮带 `aria-pressed`。
- **画布与子组件**：横向单轴（304px 整列面板，按水平可视区虚拟化）、横向多视角（`StoryBeatArrangeHLanes`）、纵向单流与视角线（`StoryBeatArrangeRailGutter`）、按标签穿线（`StoryBeatArrangeThreadOverlay`）、全书章号条（`StoryBeatArrangeRuler`）、底部因果浮条（`StoryBeatArrangeDock`）、右侧分区侧栏（`StoryBeatArrangeSide`）。
- **第一次打开的样子**（`beats/arrange-defaults.ts`）：自动方向按顶栏以下的整块地方（画布加侧栏）判，侧栏开合不改变方向；侧栏缺省只在剩给画布的地方不窄于 760px、也不小于高时开着，挂载时量一次，不播收起的过渡。作者开合过以后以作者的为准：`initialSideOpen` 传回上次的选择（null 是没动过），每次开合发 `update:side-open`。
- **编辑窗口**：画布右缘/底缘停靠槽 `.sba-edit-dock` 停靠「编辑一拍」共用窗口（`StoryBeatNetEdit`）；「编辑视角」窗口（`StoryBeatArrangePovEdit`）浮在页面上、不占画布。两个互斥。
- **成对写与非空保护**：章与卷的新建/改名/调序走活页夹写入并同步世界服务；删章先检正文与生效正文讲述（`chapter-not-empty`）、先删世界细纲/失联讲述再删活页夹；删非空卷拒收 `volume-not-empty`；一边失败在画布顶上显示可关闭横幅，撤销按相反顺序补偿。
- **双页联动**：挂载时登记 `store.setArrangeOpen(true)`，卸载时复位 `false`；讲述修改与章卷写均标记 `shapeSafe: true` 不触发因果网重排；选中拍与因果网双向跟随但不抢焦点、不污染返回栈。
- **横轴上的两条**：章号条横排贴画布上沿、纵排贴右边。`#rhythm`（作用域 `axis`、`beats(章 id)`）画在章号条与章列之间，只在横排、`rhythmOpen` 为真时有，开关发 `update:rhythm-open`；`#strands`（作用域 `axis`）贴着章列：`strandsEdge` 为 `bottom`（缺省）时在下边，为 `top` 时在上边、节奏带之下，同一时刻只画一处。两处各在自己的裁切容器里，平移层在滚动事件里直接写 `transform`，与章列同一帧平移；在它们上面横着滚，滚的是章列。`axis` 是章列在画布内容坐标里的位置（`beats/arrange-axis.ts`）。它的身份不变、各项现读：横滚时只有 `scrollX` 变，`chapters` 仍是同一个数组，画布自己不因横滚重画（单轴）。
- **横排单轴的列头**三行：卷名（每卷第一章）与章号、操作按钮；章名；段数、已写几段（一段都没写时不写）与正文字数（`words`，没读到时不写）。`nowChapter` 是写到的那一章，用淡朱砂的底、边与章号标出，选中整章时让给强调色。
- **底色**：画布与顶栏统一消费与编辑区正文一致的洁净纸面（`--sba-canvas` → `--panel-surface`），亮暗双态下均与活动标签页零断层衔接；章列微沉一档，拍卡在列内清晰浮出。`island.hosted` 为真时顶栏底线两端缩进。
- **侧栏放进右岛**：`island.hosted` 为真时标签页不留侧栏与它的开关，`StoryBeatArrangeSide` 经 `Teleport` 放进 `island.poolHost`，拖动另起一场会话、影子挂到 `body` 上；`side-open` 在这时读写的是右岛，不改作者存下的侧栏选择。
- **expose**：`goChapter(章 id)`、`scrollToChapter(章 id)`、`activeChapterId`、`untoldCount`，页面用来登记右岛与响应弦上的跳转。
