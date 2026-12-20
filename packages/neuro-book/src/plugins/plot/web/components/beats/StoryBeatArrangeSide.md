---
标签: [state:local]
---

# StoryBeatArrangeSide

章节编排右侧可收起侧栏，用竖向 `Splitter` 分为两个可各自折叠的分区：**“还没讲的拍”**（上）与**“视角”**（下），承袭旧版侧栏的分区结构与“视角”区外观，吸收第十段“还没讲的拍”的紧凑两行列表与键盘流。

## 布局

- 根表面使用 `--sidebar-surface`，左缘 1px `--divider`。
- **还没讲的拍**：
  - 区头：左侧折叠按钮（含标题与计数），右侧轻筛选 `SegmentedControl`（`全部` / `只看定了`）。
  - 列表：按世界线分组（仅一条线时不印组名），每组先列已排先后的拍、末尾另起“没先后”小段；每行左侧一枚 6px 标签圆点（第一个标签的颜色，画法同讲述卡），对着一句话第一行的中线；首行宋体一句话，次行小字（标签名、场、时间、设想），标签名排最前，有几个都写出来、用“、”连着，一行放不下时截断、悬停看全文。没有标签的行不画圆点，那一格照样留着，各行文字从同一处起。
  - 悬停或聚焦某一行时，右侧渐显覆盖式“排入第 N 章”按钮（不挤压文字、无高度抖动）；空书（还没有章）时隐藏该按钮。
  - 宿主拖动已讲述的行或卡且未按 `Alt` 时，整个区覆上虚线落点提示“松手不讲了，回到这里”。
- **视角**：
  - 区头：折叠按钮、标题、视角总数与“新建视角”按钮。
  - 超过 8 个视角时显示轻量搜索 `Input`；每行展示 8px 视角色点、名称与出场范围（“第 X–Y 章 · K 段”或“未出场”），悬停/聚焦时显示“跳至首段”“上移”“下移”“编辑视角”按钮；双击行同样打开编辑视角窗口。

## 交互

- **键盘（还没讲的拍）**：`↑` / `↓` 在列表里移动焦点与选中（roving tabindex），`Enter` 讲进当前章（宿主保持焦点落在下一行），`T` 打开挑章面板，`Alt+Enter` 打开编辑窗口，右键开上下文菜单。
- **拖动**：行节点带 `data-ba-pool-row="<beatId>"`，由宿主 `StoryBeatArrange` 的统一拖动会话接管。
- **分区折叠**：任一分区头可单独折叠到 34px 标题栏并锁定 `Splitter` 比例，再点展开恢复之前比例。

## 数据

```ts
export interface PoolRowInfo {
    readonly meta: string;
    readonly idea: boolean;
    readonly unplaced: boolean;
    /** 第一个标签的颜色；没有标签时为 null。 */
    readonly tagHue: string | null;
    /** 全部标签的名字，用“、”连着；没有时为空串。 */
    readonly tagNames: string;
}

export type PoolFilter = "all" | "settled";

interface StoryBeatArrangeSideProps {
    idx: BeatIndex;
    untold: readonly Beat[];
    info: (beat: Beat) => PoolRowInfo;
    perspectives: readonly PovSummary[];
    currentChapterShort: string | null;
    selectedId: string | null;
    dropping: boolean;
    over: boolean;
    recent: ReadonlySet<string>;
    lifted: string | null;
    editingPovId?: string | null;
}
```

## 状态与边界

- 外部要求滚动到某条“设想”拍（例如从因果浮条点击未讲芯片）时，若当前筛选为“只看定了”会自动切回“全部”并展开“还没讲的拍”分区。
- 空书且还没有视角时，“视角”区显示简短“还没有视角”。

## 隐藏通道理由

`state:local`：两个分区的展开/折叠与比例、“全部/只看定了”筛选态与视角搜索词均属于侧栏局部视图态。

`env:dom`：`focusRow` 与 `scrollTo` 需要按 `data-ba-pool-row` 定位 DOM 节点以恢复键盘焦点与滚动进视野。
