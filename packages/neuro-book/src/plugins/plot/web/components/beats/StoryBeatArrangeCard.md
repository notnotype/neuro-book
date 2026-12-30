---
标签: []
---

# StoryBeatArrangeCard

章节编排里的一张讲述卡：把同一场戏、同一视角、中间没有分场、连着讲的几拍合成一张白底圆角卡；没归场的拍渲染成单行卡。外观承袭旧版场景卡片，内容为新模型的“一行一拍”。

## 布局

- **卡间分场**：本章第二张卡起，卡顶带一条紧凑分场区；有分场时画细短线，悬停或聚焦时浮出“分场 / 去掉分场”按钮，不引起高度跳动。
- **跨章续讲细条**：当上一章末卡与本章首卡同一场、同一视角时，上章末卡底边画“续第 N+1 章 ↳”，本章首卡顶边画“↳ 接第 N 章”，悬停出 `Tooltip` 说明场名，点击跳到对端。
- **卡头**（归场卡）：宋体粗体场名、与场名不同的地点浅灰小字、整卡补叙琥珀色小标、与章头不同世界线小标，右端贴视角浅色胶囊（色点 + 视角名）；同一章里几张卡的场名相同时写 `i/n`（`decor.part`），悬停说明是同一场分成几张，还是几场重名；多视角收起的卡头也写。
- **行**（一次讲述一行）：
  - 首行：有标签时最左侧渲染 6px 轻标签色点（零左缘粗竖条），随后是宋体一句话；没归场卡右端放视角浅色胶囊；最右端放写没写的标识（未写是淡色“未写”，已写是浅色小勾，失联是警告图标），悬停写全称。
  - 次行小字（有内容才渲染）：单行补叙琥珀小标、异世界线小标、“设想”、解出的时间、可点击的“另讲于…”，同一拍在本章讲了几次时写“本章第 i/n 次讲”（`RowDecor.retold`）。
- **卡底没讲的拍**：当该场戏还有未讲述的拍时，卡底显示“本场另有 N 拍没讲 · 展开”，展开后列出淡色行，每行带拖柄与“讲进”按钮。
- **两级选中与单层拖动空位**：点行选中该行、点卡头选中整张卡，采用定稿方案 A（与因果网同款同心实框），不压暗或点亮其它卡片；行选中覆层左右对称内缩，行尾已写勾与次行小标均不被遮挡；仅在键盘模式 `kbdMode` 下显露外圈淡光；拖动预览中整卡落位只描卡外框单层虚线，单行落位只描该行单层虚线。
- **多视角收起态与穿线态**：在多视角横道（`inLaneMode`）中隐藏纵向分场条，默认以紧凑等宽卡头（`collapsed`）呈现，保留标题左端 6px 标签色点、标题、拍数、写完状态与展开箭头，同样适用方案 A 选中框；按标签穿线或聚焦视角时通过 `threadMatched`/`threadDimmed`/`povDimmed` 呈现高亮与淡出。

## 交互

- 点卡头选中整卡、双击编辑、右键开卡菜单、按住卡头拖整张卡；点行选中该行、双击编辑、右键开行菜单、按住行拖该行。
- 写没写的标识只由正文推出并展示（不提供手动点击切换），失联的正文讲述附带失联提示；点“另讲于”或跨章细条跳转；展开卡底未讲拍后可直接拖入画布或点“讲进”追加到本卡末尾。

## 数据

```ts
interface StoryBeatArrangeCardProps {
    card: TellCard;
    decor: CardDecor;
    rowDecors: ReadonlyMap<string, RowDecor>;
    indexInChapter: number;
    selectedKind: "telling" | "card" | null;
    selectedId: string | null;
    kbdMode?: boolean;
    tabStopKind: "telling" | "card" | null;
    tabStopId: string | null;
    holeIds: ReadonlySet<string>;
    liftedIds: ReadonlySet<string>;
    recentIds: ReadonlySet<string>;
    prevLink: CrossChapterLink | null;
    nextLink: CrossChapterLink | null;
    sceneUntold: readonly Beat[];
    untoldExpanded: boolean;
    inLaneMode?: boolean;
    collapsed?: boolean;
    hidePov?: boolean;
    threadMatched?: boolean;
    threadDimmed?: boolean;
    threadHue?: string | null;
    povDimmed?: boolean;
}
```

## 状态与边界

- 所有状态（选中、展开哪张卡的未讲拍、拖动空位、最近写入高亮）均由父级 `StoryBeatArrange` 控制，本组件不保留内部状态。
- 没归场的单拍卡不渲染卡头与卡底“本场另有 N 拍没讲”。

## 隐藏通道理由

无隐藏通道（纯受控展示与事件转发组件）。
