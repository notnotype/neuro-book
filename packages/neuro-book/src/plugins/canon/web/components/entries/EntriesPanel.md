---
标签: [state:local, state:inject]
别名: ["设定目录", "设定左栏", "Entries Panel"]
---

# EntriesPanel

侧栏“设定”的外框（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 的“设定目录”）：一行头、按需展开的搜索框、中间的条目树（默认插槽，宿主放 [`EntryTree`](EntryTree.md)）、底下的图鉴墙入口。它不读世界、不算命中，看法、搜索的字与筛选条件都受控。

## 布局与交互

- **头**只有一行：左边 `目录树` / `按分类` 浮纸看法切换（`ViewSwitch`，无底槽，选中单独浮起，带图标），右边三枚图标按钮：搜索、筛选、新建。面板头给了位置（`headSlots`）时送进面板头，那一行就是面板头；没有时（和“剧情”等别的分节上下叠着、和别的视图并成标签条、Lab，或窄到面板头撤回接管）画在自己顶上，同样保持单行、右端三枚按钮成组不折行。头容器 content-box 宽 `> 280px`（`>= 288px` 宽侧栏）时完整展示图标与文字；`<= 280px`（含场景 `261px` 与默认 `275px` 侧栏、右端并列四枚按钮时）经容器查询优先隐藏看法切换的选项图标并收紧间距至 `--space-3`（6px），使三字标签完整可读零截断；`<= 216px` 进一步收紧至 `--space-2`（4px）并在极窄（最低 `160px` 侧栏）时允许切换文字安全截断（悬停仍读全名），保证右端按钮始终完整可见、不被顶出裁切。
- **搜索**：点放大镜展开一行输入框并聚焦，再点收起、清空。Escape 收起，焦点回到放大镜；回车打开第一个命中的（`open-first`）。展开与收起按布局的节奏补间高度。
- **筛选**：漏斗打开玻璃浮层，四组条件同时满足：分类（`FilterBar` 单行筛选，每项带线条图标，数量为 0 的平时不出现，放不下的收进“更多”）、卷次（两卷以上才有，`Select` 下拉选单）、出场（`FilterBar` 单行筛选：全部 / 已出场 / 未出场，各带线条图标）、只看牵着伏笔的（宿主给了伏笔计数才有）。改了立刻生效，浮层不关；头右边写命中几条，脚上“清掉条件”。有条件时漏斗是按下的样子并在右上角显出强调色小圆点（透明度 `--motion-fast`、缩放 `--motion-move`），树上方展开一行已选条件摘要条与“清掉条件”快捷入口（`nb-ui-expand`，热区不小于 24×24，点后清空条件并把焦点还给筛选按钮），读屏与悬停写用了几项。
- **空结果**：搜索或筛选一条都不中时，树的位置写一句，有条件时带“清掉条件”（这时上方不重复画摘要条）。
- **图鉴墙入口**：底下一行（上方一条两端缩进的开放式发丝分隔线），右端在已知总数时写设定份数（等宽数字）；图鉴墙是当前页面时高亮加粗；宿主没给 `gallery` 时没有这一行。

换看法时树从切换的方向挪进来 6px 并淡入；首次显示不播。减弱动效时只换内容。

## 数据

```ts
type EntriesPanelProps = {
    mode: "tree" | "kind";
    finding: boolean;
    query: string;
    filter: EntryFilter;
    kinds: readonly {readonly kind: string; readonly count: number; readonly iconClass?: string}[];
    volumes: readonly {readonly title: string}[];
    /** 命中几条；没在搜索也没筛选时为 null。 */
    hits: number | null;
    /** 条目总数；还没读全时为 null，筛选浮层右上先不写数。 */
    total: number | null;
    /** 有伏笔计数：筛选里才出“牵着伏笔”。默认 false。 */
    linkable?: boolean;
    /** 有“新建”按钮；默认 false。 */
    creatable?: boolean;
    /** 现在不能写的原因：“新建”禁用，悬停写它。默认空。 */
    blockedReason?: string;
    gallery?: {readonly active: boolean} | null;
    headSlots?: {readonly start: HTMLElement; readonly title: HTMLElement; readonly end: HTMLElement} | null;
};
type EntriesPanelEmits = {
    (event: "update:mode", value: "tree" | "kind"): void;
    (event: "update:finding", value: boolean): void;
    (event: "update:query", value: string): void;
    (event: "update:filter", value: EntryFilter): void;
    /** 筛选的浮层开了、关了：宿主这时才读整本书的条目。 */
    (event: "filtering", open: boolean): void;
    (event: "create"): void;
    (event: "open-first"): void;
    (event: "open-gallery"): void;
};
```

## 隐藏通道理由

`state:local`：筛选浮层开没开，只影响这个组件自己。`state:inject`：界面文字经 nb-ui 的文字端口取（`useCanonText`）。
