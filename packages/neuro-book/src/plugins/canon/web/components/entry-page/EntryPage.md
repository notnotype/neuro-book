---
标签: [state:local, state:inject]
别名: ["条目页", "Entry Page"]
---

# EntryPage

条目页的骨架（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 6 到 9、27）：页头、状态说明、分页条；分页的内容是默认插槽。受控：位置、“算上还没发生的情节”、当前分页都由宿主给（`EntryPageHost`），交互时发出新值。

## 布局与交互

- 页头最上面是世界状态槽（`WorldStatus`，固定高度，没有要说的时候空着；读取中、读取失败、找不到、已删除时单独占顶上一行）：断开时“世界已断开”与“重试”，世界只读时写原因（输出 28）；内容留着。
- 页头（输出 6、7）：左上是藏书票（`Bookplate`），中间第一行是种类小印、名字（马甲条目后面是“是谁：某某”，某某是链接）、“出场”，下面是一句话简介与别名；右上是时光胶囊（`TimeCapsule`；没有章、没有计划又只有主线时不出）与“双章对比”切钮（`canCompare` 时）；紧接下方是一整条横跨全宽的仪带（`TelemetryBand`，`cells` 非空时，左缘与藏书票对齐、右缘与右上控件对齐）。`editable` 时种类与出场是按钮，点了发 `properties`（带 `kind` 或 `appears`），`editReason` 非空时不可用。分组与上级只在面包屑里。页头按自己的宽度（容器查询）换排法：760 以下胶囊换到名字上面，560 以下简介占满全宽。页头不吸顶，随内容滚走。
- 时光胶囊点开，页头下面平滑展开一块（`data-entry-time`）：时光书签带（`band` 插槽）、“在看”（`ViewPointPicker` 只管位置的排法）、线的选择（不止一条线时，用 nb-ui `Select` 下拉选择）与“算上还没发生的情节”（`canPlan` 时）。收起时它不可聚焦（`inert`）。缺省收起，状态只在这一页里。
- 模块轻轨（`EntryRail`，输出 9、54）在页头下面、吸在滚动区顶上；双章对比时不出。内容面板 `role="tabpanel"` 用 `aria-labelledby` 指向当前分页。换分页时旧内容淡出，新内容从切换方向挪进来 12 像素并淡入，不补间高度；新内容进来之前，滚过了轻轨的把内容的顶滚回轻轨的下沿；减弱动效时没有过渡。在一页上右键：先选中它，菜单里有“添加模块”（下一级是能加的模块）与这一页是一个模块（`removable`）时的“去掉‘某某’模块”。
- 页头、轻轨与内容左边对齐、同一个上限 1160；整页铺与正文一致的洁净纸面底色（`--canon-desk-bg` → `--panel-surface`），页头封面卡、展开的时光书签匣与下方活页设定卡用柔和暖微底活页卡（`--canon-folio-bg`）并带微边微影拉开层次，不是 `wide` 的单模块分页内容收在 820 上限的阅读宣纸活页卡里，读起来不过宽。整页用档案页的配色（`sheet-tone.css`）：强调色换成古铜。根元素上有 `--entry-page-viewport`（滚动区看得到的高度，量不到时不设）与 `--entry-page-sticky-top`（吸顶的轻轨的高度）。
- “原来选的那一章已经不在了”（`role="status"`）与“这时还没出场”写在时光胶囊左边的标记里，不另起一行推开内容。
- 状态 `loading` 只有一行“读取中…”（`aria-busy`）；`failed`（第一次读取就失败了，例如连不上项目）只有“没有读出来”（`role="alert"`）；`missing` 只有“找不到这个条目”；`deleted` 只有原来的名字与“这个条目已删除”，`editable` 时另有“恢复这个条目”（`editReason` 非空时禁用）。这四种都没有页头控件与分页。

- “更多”在轻轨上（只有图标的按钮，可读名“更多”）。`editable` 时里面先有“条目属性…”（发 `properties`，`kind`；`editReason` 非空时不可用）；分隔以后是“删除条目”（危险色；`deletable` 为 false 时不可用）。
- `editable` 时名字与简介本身是按钮（`data-edit="entry.name"`、`data-edit="entry.summary"`；没有简介时写“一句话简介”），悬停与键盘聚焦时浅底加铅笔（铅笔一直占位，只换透明度，不挪字），点了发出带这个按钮的 `edit-name`、`edit-summary`，宿主在它上面开就地改的浮层。下面一行别名标签，各带“×”（可读名“去掉别名 某某”），末尾“添加别名”：点了出一个输入框，回车或失焦时非空就加上（已有的不再加），Escape 放弃。`editReason` 非空时这些按钮禁用、悬停提示是它；`busy` 时别名的加与去不可用。
- 插槽 `bar` 在页头下面、分页内容上面，各分页共用这一处，放版式稿落空时的那一行（改值的编辑在右侧抽屉里，`EditDrawer`，不占这里）。页头写入失败的原因不在这里：宿主把它放进浮动提示（`PageNotices`）的失败那一行，不推开内容。

事件：选线发 `update:line`（空串是跟着当前章），选位置发 `update:position`，“算上还没发生的情节”发 `update:planned`，切分页发 `update:tab`，点“是谁”的链接发 `open-entry`，点“重试”发 `retry`，选“删除条目”发 `delete`（确认对话框在宿主里）；点名字、简介发 `edit-name`、`edit-summary`（带被点的按钮），别名发 `aliases`（`{add}` 或 `{remove}`），“更多”里的“条目属性…”、点种类、出场与“管理模块”发 `properties`（带入口：`kind`、`appears`、`modules`），点藏书票发 `open-look`，点仪带的一格发 `pick`，按“双章对比”发 `update:comparing`，右键菜单里的“添加模块”打开时发 `add-open`、选了一组发 `add-component`（带类型 id），分页右键的“去掉‘某某’模块”发 `remove-component`，已删除页的“恢复”发 `restore`。对话框与写入都在宿主里。

## 数据

```ts
type EntryPageStatus = "loading" | "failed" | "missing" | "deleted" | "normal";

type EntryPageProps = {
    status: EntryPageStatus;
    name?: string;
    summary?: string;
    sameAs?: {readonly id: string; readonly name: string} | null;
    /** “在看”菜单里的章（`positions.ts` 的 `positionChapters`）；默认空。 */
    chapters?: readonly PositionChapter[];
    position?: string;
    planned?: boolean;
    /** 作品里有还没发生的情节；默认 false。 */
    canPlan?: boolean;
    /** 页头的写入在途；默认 false。 */
    busy?: boolean;
    /** 在所选位置上还没出场；默认 false。 */
    notAppeared?: boolean;
    positionGone?: boolean;
    /** 位置、线与“按计划”现在不能换的原因（有没提交的主文字）；非空时这三个控件不可用、悬停写原因。默认空。 */
    positionLocked?: string;
    disconnected?: boolean;
    /** 世界只读的原因；默认空（可以写）。 */
    readOnly?: string;
    /** 可选的线；默认空（不画线选择）。 */
    lineOptions?: readonly {readonly id: string; readonly name: string | null; readonly depth: number}[];
    /** 窗口在看的线；空串是跟着当前章。 */
    line?: string;
    /** 这一页按自己的位置实际读的线；默认主线。 */
    resolvedLine?: string;
    /** 正在双章对比（输出 65）：不出轻轨，内容面板不再是 `tabpanel`；进出对比时内容淡入。默认 false。 */
    comparing?: boolean;
    /** 分页（`entry-tabs.ts`）；默认空。 */
    tabs?: readonly EntryTab[];
    /** 能加的模块：右键菜单的下一级；空时不出“添加模块”。默认空。 */
    addable?: readonly {readonly value: string; readonly label: string}[];
    tab?: string;
    /** “删除条目”可用；默认 false。 */
    deletable?: boolean;
    /** 页头的写入入口都出；默认 false。 */
    editable?: boolean;
    /** 写入入口不可用的原因：入口禁用、悬停提示是它；默认空（可用）。 */
    editReason?: string;
    /** 读取位置上的别名；默认空。 */
    aliases?: readonly string[];
    /** 种类：盖成名字前的小印，空时写“未定”；默认空。 */
    kind?: string;
    /** 出场，写好的文字（“一开始就在”“第 3 章 ·「一句话」之后”“出场点不在了”）；默认空。 */
    appears?: string;
    /** 出场点落空：出场用警告色；默认 false。 */
    appearsLost?: boolean;
    /** 藏书票上的图；默认 null，画单字。 */
    portrait?: {readonly path: string; readonly alt: string} | null;
    /** 点藏书票做什么；默认 `none`。 */
    plateAction?: "open" | "add" | "none";
    /** 仪带的几格与双章对比时的差别；默认空。 */
    cells?: readonly TelemetryCell[];
    cellChanges?: Readonly<Record<string, TelemetryChange>>;
    /** 抽屉里开着的字段；默认 null。 */
    openPath?: string | null;
    /** 这个条目一共变过几处；默认 null，不写。 */
    changeCount?: number | null;
    /** 能双章对比；不能时的原因写在切钮的悬停提示里。默认 false、空。 */
    canCompare?: boolean;
    compareReason?: string;
    /** 这一页的几种看法，第一个是缺省；空时轻轨右端不出看法切换。默认空。 */
    looks?: readonly {readonly value: string; readonly label: string; readonly iconClass?: string}[];
    /** 选中的那一页现在的看法（`looks` 里的值）；默认空串（缺省的那个）。 */
    look?: string;
    /** 当前分页要宽版心（“全部模块”的两列活页卡）：内容用满 1160；默认 false。 */
    wide?: boolean;
};

type EntryPageEmits = {
    "update:position": [value: string];
    "update:planned": [value: boolean];
    "update:tab": [value: string];
    "update:line": [value: string];
    "open-entry": [id: string];
    retry: [];
    delete: [];
    "edit-name": [anchor: HTMLElement];
    "edit-summary": [anchor: HTMLElement];
    aliases: [change: {readonly add?: readonly string[]; readonly remove?: readonly string[]}];
    properties: [focus: "kind" | "appears" | "modules"];
    "add-component": [type: string];
    "add-open": [];
    "remove-component": [];
    restore: [];
    /** 在轻轨右端换了一种看法。 */
    "update:look": [value: string];
    /** 点了藏书票：宿主切到图所在的分页，或加一张。 */
    "open-look": [];
    pick: [path: string];
    "update:comparing": [value: boolean];
};
```

默认插槽是当前分页的内容，放在 `role="tabpanel"` 里；`band` 插槽在时光胶囊展开的那一块里，放时光书签带（`TimelineBand`，宿主在作品有章时给）；`bar` 插槽在页头之下、分页内容之上；`deleted` 插槽只在条目已删除时渲染，在“已删除”与恢复按钮下面，放这个条目还留着的没提交的主文字。

## 状态

见上面四种 `status`、断开与只读。禁用、只读：写入入口不在这里。

页头的过渡：名字、简介、种类与出场按钮指着与键盘聚焦时浮出浅底（`--motion-fast`）；时光胶囊展开的那一块用网格行高展开（`--motion-base`），减弱动效时直接出现。宽窄排法之间直接换，不加过渡。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口（命名空间 `nbook.canon`）。
- `state:local`：时光胶囊展开没有、右键菜单开在哪，以及量到的尺寸（轻轨的高度、滚动区的高度）。滚动区是最近的会纵向滚动的上级元素（编辑区的页面容器），本组件用 `ResizeObserver` 量它，不改它。
