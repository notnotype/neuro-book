---
标签: [state:local, state:inject]
别名: ["设定目录", "设定左栏", "Entries Panel"]
---

# EntriesPanel

侧栏“设定”的外框（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 的“设定目录”）：一行头、图鉴墙的入口卡、中间的条目树（默认插槽，宿主放 [`EntryTree`](EntryTree.md)）。它不读世界、不算命中，看法、搜索的字与筛选条件都受控。

## 布局与交互

- **头**只有一行：标题、`目录树` / `按分类` 看法切换（[`SidebarModes`](../../../../../ui/sidebar/SidebarModes.md)，两个字标，选中的换强调色）、右边三枚图标按钮：搜索、筛选、新建。面板头给了位置（`headSlots`）时送进面板头，和“剧情”上下叠着时也一样；没有时画在自己顶上。窄于 264 像素时三枚按钮收进一枚“更多”，菜单里是搜索、筛选、新建；筛选的浮层贴着它打开，已用条件的小圆点也画在它上面。
- **图鉴墙入口**：头下面一张卡，左边是 2×2 的拼贴（[`EntryCollage`](EntryCollage.vue)），右边写名字与设定总数（还没读到时不写数）；图鉴墙是当前页面时带 `aria-current="page"`。宿主没给 `gallery` 时没有这一张。
- **搜索**：点放大镜，输入框（[`SidebarFind`](../../../../../ui/sidebar/SidebarFind.md)）盖在标题与看法切换上，右边的按钮不动、下面的树不移动。再点或 Escape 收起、清空，焦点回到放大镜；回车打开第一个命中的（`open-first`）。
- **筛选**：漏斗打开玻璃浮层，四组条件同时满足：分类（`FilterBar` 单行筛选，每项带线条图标，数量为 0 的平时不出现，放不下的收进“更多”）、卷次（两卷以上才有，`Select` 下拉选单）、出场（`FilterBar` 单行筛选：全部 / 已出场 / 未出场，各带线条图标）、只看牵着伏笔的（宿主给了伏笔计数才有）。改了立刻生效，浮层不关；头右边写命中几条，脚上“清掉条件”。有条件时漏斗是按下的样子并在右上角显出强调色小圆点（透明度 `--motion-fast`、缩放 `--motion-move`），树下面展开一行已选条件摘要条，条目不挪位；上面有与“清掉条件”快捷入口（`nb-ui-expand`，热区不小于 24×24，点后清空条件并把焦点还给筛选按钮），读屏与悬停写用了几项。
- **空结果**：搜索或筛选一条都不中时，树的位置写一句，有条件时带“清掉条件”（这时上方不重复画摘要条）。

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
    headSlots?: {readonly title: HTMLElement; readonly afterTitle: HTMLElement; readonly end: HTMLElement} | null;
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
