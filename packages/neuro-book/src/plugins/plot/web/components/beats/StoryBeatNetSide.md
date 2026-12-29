---
标签: [state:local]
---

# StoryBeatNetSide

因果网图右边的侧栏（`w00039-t54` 第五段）：查找、大纲、检查、这一拍合在一处。宽的画布里是浮在右边的抽屉（宽 348，离边 12，不挤画布），窄的画布（`drawer`，根宽小于 760）里改成从下往上拉的抽屉。只画，数据都由宿主 `StoryBeatNet` 算好给进来（每一行要画的字、当前行、走过没有），点了什么发事件，宿主去跳、去选。

## 布局

- 上面一行：nb-ui `Tabs`（`sm`）四个页签“结果 N”“大纲”“检查 N”“这一拍”，右端一个收起按钮。抽屉时这一行上面另有一道把手。
- 下面是当前页签的内容，一个页签一个滚动区：
  - **结果**：顶上一行分布（“52 拍 · 14 场 · 第 23 到 66 天”），下一行显示方式（标出、淡化其余、只留这些）与“3 / 52”加上下两个按钮；再下面是按场分组的列表（`StoryBeatNetList`）：组头写场名、地点、时间与条数，可以收起；一条写一句话（命中的字高亮），右边只写例外（未写、设想、未讲、讲 N 次），按人物命中时下面淡写参与者。没有条件时列出状态与问题两组快捷条件（点了加进查找框）；有条件没结果时写一句能搜什么，别的世界线有的给换过去的按钮。
  - **大纲**：全书目录（`StoryBeatNetList`）：组头写时间段（没有时间的书写“从「某场」起”）与场数、拍数；一项是一场（场名、地点、拍数、未写几拍、问题几处）或一拍没归场的。当前视野里的几项左边一个淡强调色的点。
  - **检查**：五节（时间打架、孤立的拍、写了没下文、没排先后、没有起因）各是一个可收起的组，整栏一个滚动区；节名悬停给解释；一条写那一拍与它所在的场，时间打架写两拍各自的时间；走过的变淡。走到的那一条下面一排修正动作（第八段，`CheckRow.actions`：孤立的拍“接前因… / 接后果…”，写了没下文“接后果…”，没有起因“标为开端 / 接前因…”；发 `fix`）。顶上“2 / 13”与上下两个按钮（同 `F8`、`Shift+F8`）。
  - **这一拍**：选中那一拍的详细（一句话、场与地点、时间、写没写、讲了几次、标签、问题），头上一排编辑（第八段：改一句话、开端开关、拿出这一场或加进一场…；第九段在最前面加“编辑…”，打开编辑窗口；都发 `edit`），前因与后果清单（每条带线上的“为什么”，别的世界线的前因写世界线名；两节头上“接前因”“接后果”发 `edit`；一条悬停或聚焦时右端出写为什么、解除两个按钮，发 `why`、`unlink`），回溯到的子世界线；在一段“可以合成一场”的没归场的拍里时给“合成一场…”；然后是上下游的缩进树（“直接 / 上游 / 下游” `ViewSwitch` 与“1 到 3 层” `ChoiceGroup`，和画布上的选中栏是同一份状态）。给了 `beat.actor` 时另有一节“某某此刻知道的”，一条一个秘密。页签底下固定一个“接一条后果拍”（只读时没有）。按住 `Shift` 点了另一拍时最上面是两拍之间的因果链（每一步写“为什么”），没有链时写没有。
- 密度与画布的卡一个系统：字号 `--text-xs` 到 `--text-sm`，一行 30 像素、两行 44 像素，组头 28 到 30 像素。

## 交互

- 收起与打开：横着时从右边滑进滑出，抽屉从下往上；都是 `transform` 过渡（`--motion-layout`、`--ease-layout`）。收起时整块 `inert`，不在 Tab 顺序里。
- 抽屉的把手可以拖：拖高、拖矮，拖到很矮时松手就收起（发 `close`）；点一下把手在两档高度之间换。
- 列表的键盘见 `StoryBeatNetList.md`：`↑`、`↓` 一条条走（结果与检查每走一条，图上就选中并放进视野），组头上 `←`、`→`、回车收起展开。
- 这一拍页签里的条目是按钮，点了跳过去；Tab 顺序照常。

## 数据

```ts
type SideTab = "results" | "outline" | "checks" | "beat";
type FindMode = "mark" | "dim" | "only";

props: {
    open: boolean; tab: SideTab; drawer: boolean; width: number; drawerH: number;
    results: ResultsData; outline: OutlineData; checks: ChecksData; beat: BeatPanel | null;
    checkTotal: number;
    top?: number;        // 离画布顶边多远：岛头的高度加间距
    readonly?: boolean;  // 不出“接一条后果拍”
}
emits: update:tab, close, update:drawerH, activate(list, key), toggle(list, key, open), step(list, dir), mode(m),
       quick(key), world(worldId), go(beatId), layer(mode, depth), merge(), chain-clear(),
       fix(key, action), edit(action), why(causeId, effectId), unlink(causeId, effectId)   // 第八段
expose: listOf(list) // 宿主滚大纲、聚焦列表用
```

行与各页签的数据形状见 `StoryBeatNetSide.vue` 开头导出的类型。

## 状态

- 换页签：内容淡入（`--motion-base`），不滑动。
- 结果：没有条件（快捷条件）、有结果、没结果三种；检查：全没有问题时只写“没有要处理的”。
- 这一拍：没有选中时写“没有选中的拍”。
