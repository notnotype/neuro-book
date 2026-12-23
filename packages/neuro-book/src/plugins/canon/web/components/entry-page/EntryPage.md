---
标签: [state:local, state:inject]
别名: ["条目页", "Entry Page"]
---

# EntryPage

条目页的骨架（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 6 到 9、27）：页头、状态说明、分页条；分页的内容是默认插槽。受控：位置、“算上还没发生的情节”、当前分页都由宿主给（`EntryPageHost`），交互时发出新值。

## 布局与交互

- 页头最上面是世界状态槽（`WorldStatus`，固定高度，没有要说的时候空着；读取中、读取失败、找不到、已删除时单独占顶上一行）：断开时“世界已断开”与“重试”，世界只读时写原因（输出 28）；内容留着。
- 页头两栏（输出 6）：左栏是条目是谁——有立绘（`portrait`）时最前面一张 88 见方的头像（`CanonImage`，顶齐名字、底齐别名，点了发 `open-look`；这时简介单行截断、悬停看全文），然后名字（马甲条目后面是“是谁：某某”，某某是链接）、一句话简介、别名；右栏定宽 240、左边一条发丝线，上面是“种类”（`kind`，空时淡色“未定”）与“出场”（`appears`）两项和右端的“更多”，下端是“在看”（`ViewPointPicker`，输出 7、34：故事线、时间点与“算上还没发生的情节”；没有章、没有计划又只有主线时不出）。`editable` 时种类与出场是按钮，点了发 `properties`（带 `kind` 或 `appears`，宿主开条目属性、焦点在那一项），`editReason` 非空时不可用。分组与上级只在面包屑里。页头按自己的宽度（容器查询，600 以下）把右栏折到左栏下面成一行，不要竖线；页头、分页条与内容同一个上限（内容净宽 760），内边距在列里面，三者左边对齐；下面是分页（`EntryTab`：图标、名字、条数，模块与文字一段、看法一段）。滚动区不窄于 1040 像素时分页在内容左边竖排（`EntryPageNav`，吸在页头下面），窄于 1024 时在页头下面横排（nb-ui `Tabs` 的 `scroll`：放不下时分页条自己横向滚动，每页照旧写名字，选中的一页滚进看得见的范围；第一个看法前一条竖线分段），两个阈值之间保持原样；两种排法选中同一页，内容面板 `role="tabpanel"` 用 `aria-labelledby` 指向当前分页。换分页时旧内容淡出，新内容从切换方向那一边挪进来 12 像素并淡入（往列表后面切从后方进来；横排沿横轴、竖排沿纵轴），不补间高度；新内容进来之前，滚过了分页条的把内容的顶滚回吸顶页头的下沿；减弱动效时没有过渡（时长为 0，Vue 的 Transition 照样隔两帧才换上，与各处的 `nb-ui-switch` 一样）。可编辑时，横排紧跟在分页条后面有“＋”（可读名“管理模块”；在分页条外面：`tablist` 里只能是分页），竖排的末尾有“管理模块”；两处都标着开对话框（`aria-haspopup="dialog"`），点了发 `properties`（`modules`），条目属性对话框（输出 41，`EntryPropertiesDialog`）归宿主。在一页上右键：先选中它，菜单里有“添加模块”（下一级是能加的模块；有这一项时打开菜单同样发 `add-open`）、这一页能换看法（`looks`）时的几种看法（单选，勾着现在的）与这一页是一个模块（`removable`）时的“去掉‘某某’模块”。
- 看法菜单（输出 9、54）：给了 `looks` 时，能换看法的分页（`EntryTab.looks`）在标题后留一格向下的箭头，选中的那一页显出（横排是 nb-ui `Tabs` 的 `menu`，竖排是 `EntryPageNav` 的同一格）。第一次点一页是选中它，选中的再点（或横排时按 ArrowDown）开看法菜单（nb-ui `ContextMenu`，贴在这一页下面 4 像素，几种看法单选、勾着现在的），菜单开着再点同一页关上；选了发 `update:look`。选了、Escape、Tab 关上时焦点回到选中的分页，点外面关上时焦点不动；换了选中的分页、换了排法时关上。看法菜单与右键菜单各一份状态，开一个时关另一个。选中的那一页不在第一个看法时，分页上标题后写看法名（弱色，出现与消失时宽度有过渡）。页头、分页与内容同一个上限，内容净宽 760 像素（竖排时另加导航与间距 200）；编辑主文字时同样（输出 39：进编辑不放宽、分页的排法不变）。竖排与横排之间直接换，没有过渡。宽度不够时时间点换到下一行。视口宽于 480 像素时页头吸顶；更窄时页头换成几行，吸顶会占掉大半个视口，不吸顶。根元素上有两个 CSS 变量，给要吸在页头下面的东西用（竖排的分页）：`--entry-page-sticky-top` 是页头吸顶时的高度（不吸顶时 0），`--entry-page-viewport` 是滚动区看得到的高度（量不到时不设）。
- “原来选的那一章已经不在了”（`role="status"`）与“这时还没出场”写在时间点左边的标记里，不另起一行推开内容。
- 状态 `loading` 只有一行“读取中…”（`aria-busy`）；`failed`（第一次读取就失败了，例如连不上项目）只有“没有读出来”（`role="alert"`）；`missing` 只有“找不到这个条目”；`deleted` 只有原来的名字与“这个条目已删除”，`editable` 时另有“恢复这个条目”（`editReason` 非空时禁用）。这四种都没有页头控件与分页。

- 右栏第一行右端是“更多”（只有图标的按钮，可读名“更多”）。`editable` 时里面先有“条目属性…”（发 `properties`，`kind`；`editReason` 非空时不可用）；分隔以后是“删除条目”（危险色；`deletable` 为 false 时不可用）。
- `editable` 时名字与简介本身是按钮（`data-edit="entry.name"`、`data-edit="entry.summary"`；没有简介时写“一句话简介”），悬停与键盘聚焦时浅底加铅笔（铅笔一直占位，只换透明度，不挪字），点了发出带这个按钮的 `edit-name`、`edit-summary`，宿主在它上面开就地改的浮层。下面一行别名标签，各带“×”（可读名“去掉别名 某某”），末尾“添加别名”：点了出一个输入框，回车或失焦时非空就加上（已有的不再加），Escape 放弃。`editReason` 非空时这些按钮禁用、悬停提示是它；`busy` 时别名的加与去不可用。
- 插槽 `bar` 在页头下面、分页内容上面，各分页共用这一处，放版式稿落空时的那一行（改值的编辑在右侧抽屉里，`EditDrawer`，不占这里）。页头写入失败的原因不在这里：宿主把它放进浮动提示（`PageNotices`）的失败那一行，不推开内容。

事件：选线发 `update:line`（空串是按章节自动），选位置发 `update:position`，“算上还没发生的情节”发 `update:planned`，切分页发 `update:tab`，点“是谁”的链接发 `open-entry`，点“重试”发 `retry`，选“删除条目”发 `delete`（确认对话框在宿主里）；点名字、简介发 `edit-name`、`edit-summary`（带被点的按钮），别名发 `aliases`（`{add}` 或 `{remove}`），“更多”里的“条目属性…”、点种类、出场、“＋”与竖排的“管理模块”发 `properties`（带入口：`kind`、`appears`、`modules`），点头像发 `open-look`，右键菜单里的“添加模块”打开时发 `add-open`、选了一组发 `add-component`（带类型 id），分页右键的“去掉‘某某’模块”发 `remove-component`，已删除页的“恢复”发 `restore`。对话框与写入都在宿主里。

## 数据

```ts
type EntryPageStatus = "loading" | "failed" | "missing" | "deleted" | "normal";

type EntryPageProps = {
    status: EntryPageStatus;
    name?: string;
    summary?: string;
    sameAs?: {readonly id: string; readonly name: string} | null;
    /** nb-ui `Select` 的选项。 */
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
    /** 窗口在看的线；空串是按章节自动。 */
    line?: string;
    /** 这一页按自己的位置实际读的线；默认主线。 */
    resolvedLine?: string;
    /** nb-ui `Tabs` 的项。 */
    /** 正在双章对比（输出 65）：不出分页与“在看”，内容面板不再是 `tabpanel`；进出对比时内容淡入。默认 false。 */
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
    /** 种类：页头右栏写它，空时写“未定”；默认空。 */
    kind?: string;
    /** 出场，写好的文字（“一开始就在”“第 3 章 ·「一句话」之后”“出场点不在了”）；默认空。 */
    appears?: string;
    /** 出场点落空：出场用警告色；默认 false。 */
    appearsLost?: boolean;
    /** 形象模块的立绘：有图时页头放头像；默认 null。 */
    portrait?: {readonly path: string; readonly alt: string} | null;
    /** 模块分页的几种看法，第一个是缺省；空时分页上没有看法菜单。默认空。 */
    looks?: readonly {readonly value: string; readonly label: string}[];
    /** 选中的那一页现在的看法（`looks` 里的值）；默认空串（缺省的那个）。 */
    look?: string;
    /** 当前分页要宽版心（“全部模块”的两列活页卡）：页头、分页与内容一起放宽到净宽 1160；默认 false。 */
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
    /** 在看法菜单（选中分页上的箭头或分页的右键菜单）里选了一种看法。 */
    "update:look": [value: string];
    /** 点了页头的头像：宿主切到形象分页。 */
    (event: "open-look"): void;
};
```

默认插槽是当前分页的内容，放在 `role="tabpanel"` 里；`band` 插槽在页头两栏下面、分页条上面，跟着页头吸顶，放时光书签带（`TimelineBand`，宿主在作品有章时给）；`bar` 插槽在页头之下、分页内容之上；`deleted` 插槽只在条目已删除时渲染，在“已删除”与恢复按钮下面，放这个条目还留着的没提交的主文字。

## 状态

见上面四种 `status`、断开与只读。禁用、只读：写入入口不在这里。

页头的过渡：名字、简介、种类与出场按钮指着与键盘聚焦时浮出浅底（`--motion-fast`）；头像指着时淡到 0.9（`--motion-fast`）。两栏与“右栏折到下面一行”之间跟着编辑区的宽度直接换，不加过渡（同竖排与横排的分页：过渡途中版式会在两种之间跳）。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口（命名空间 `nbook.canon`）。
- `state:local`：量到的三个尺寸（页头的高度、滚动区的高度与宽度）。滚动区是最近的会纵向滚动的上级元素（编辑区的页面容器），本组件用 `ResizeObserver` 量它与页头，不改它。
