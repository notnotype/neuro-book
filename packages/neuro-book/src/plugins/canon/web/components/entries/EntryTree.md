---
标签: [state:local, state:inject, env:timer]
别名: ["设定树", "条目树", "Entry Tree"]
---

# EntryTree

侧栏“设定”里的条目树（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 2、5）：一层一层列出条目，根下按分组插一层分组行；条目在缺省位置上还没出场时名字用次级色、后面写“未出场”，已删除的写“已删除”；一层没列完时末尾一行“再显示（还有 N 项）”。它是受控的领域视图：各层读到的数据、展开了哪些、选中哪个都由宿主给，它只把作者的点击翻成事件，不读世界。

## 布局与交互

主体是共用树 `VirtualTree`（`@notnotype/nb-tree/vue`，见它的同名 `.md`：只画看得见的行、焦点留在树上、叠加滚动条），单选；断开时上面多一条横幅。撑满父容器的宽与高，树自己是滚动层（横幅不跟着滚）；读取中与空状态不进树，在同一位置的另一个滚动层里，矮侧栏里新建按钮不被裁掉。父容器要给定高度（设定视图声明 `layout: "fill"`，外壳不替它滚）。行照资源管理器的行画（缩进、行高取 `--control-h-sm`、圆角底色；选中按树有没有焦点分强调色浅底与灰底，键盘焦点画内嵌线；选中的行上次级色的名字与说明随行的文字色，否则在底色上不够 4.5:1）。条目与分组行带 `aria-posinset`、`aria-setsize`（同级里第几个、共几个，只数已读到的；“再显示”“读取中”不算），读屏在只画看得见的行时也读得出同级总数。根这一层按分组插分组行（分组名，分节标题的样子：小一号、加粗、弱化色；不可打开，点了展开或收起）；分组为空的条目直接挂在根下，排在它在根里出现的位置；分组按它的第一个条目在根里出现的先后排。有子条目的条目带展开箭头；展开了但那一层还没读到时，下面一行次级色的“读取中…”（不能聚焦）。行拍平的规则在 `entry-tree.ts` 的 `entryRows`。

- 单击条目行：发 `open`，不动展开（条目本身能打开，下面又有子条目：打开它不该顺带收起子条目）；Enter、Space 同样（下两条的“按 Enter”也都含 Space：单选的树没有切换选择，树又是滚动层，Space 不接住会翻一页）。展开、收起有子条目的行只认点箭头（20 像素见方的点击目标，`data-tree-toggle`）与键盘的左右键。
- 单击分组行或按 Enter：分组打不开，是展开或收起（发 `update:expanded`）。
- 单击“再显示”行或按 Enter：发 `more`，参数是那一层的父条目（根是 `null`）。焦点在“再显示”上、读完最后一页它没了时，焦点落到新读出的第一项。
- 键盘焦点所在的行由这里记（宿主只管选中哪个条目）：方向键、Home、End、翻页只移焦点、不选中（nb-tree 的 `navigate`，`selectOnMove: false`）；打字跳到下一个名字以它开头的行（`findByPrefix`，500ms 内连打算一串）；焦点跟着宿主的选中走：选中换成一个看得见的条目时焦点移过去（共用树把它滚进视口），所以用 Tab 进树时从选中的条目开始，没有选中时从第一行开始；焦点行没了回到最近的仍在的上级。
- `creatable` 时有右键菜单（nb-ui `ContextMenu`）“在它下面新建”：右键一行、空白处，或焦点在一行上按菜单键、Shift+F10；选了发 `create`，参数是那一行的条目（分组、“再显示”与空白处是 `null`，即根这一层）。不 `creatable` 时右键照浏览器的，不接住。
- 根这一层正在读、还一项都没有时，只显示一行“读取中…”；读到了但一项也没有时：`creatable` 时是空状态（nb-ui `EmptyState`）：标题“还没有设定”，说明“人物、地点、物品、规矩，都可以建成设定”，主按钮“新建人物”（发 `create-person`）与按钮“新建条目”（发 `create`，`null`）；`createPerson` 为 false 时没有“新建人物”，“新建条目”成为主按钮；侧栏窄时两个按钮纵排。给了 `blockedReason` 时两个按钮禁用、悬停提示是它。不 `creatable` 时只写一行“还没有条目”。
- `movable` 时条目能拖（输出 61；手势、拖影、边缘滚动、停留 600ms 展开、Escape 取消与飞回都是共用树的，见 `VirtualTree.md` 的“拖动”）。落点规则在 `entry-drop.ts` 的 `entryDrop`：条目行与分组行分上中下（四分之一、二分之一、四分之一），中段是放进它（条目：成为子条目、排在最后；分组：移到根这一层的这个分组、排在最后），浅底画那一行与展开的子孙、那一行再深一档；其余是两行之间的缝，画插入线，按指针的横向位置在上下两行的层之间选层，放到那一层、缝上面那一项之后（展开的条目或分组与第一项之间只有一层，放成第一项）；树下的空白是根这一层、不分组、最后。落在自己、自己的下层、已删除的条目上，或原地放下，没有落点；已删除的条目拖不起来；树外没有落点。拖影写名字与动作（“移到 某某 下面”“移到分组 某某”“放在 某某 后面”“放在 某某 前面”）。放下发 `move`（写入归宿主）；同时给共用树一份预告，树刷新时那一行从原位置滑过去，新上级收起时亮它的上级。
- 状态之间的过渡：悬停与选中的底色按 `--motion-fast` 渐变，箭头转动按 `--motion-move`；展开、收起时新行滑入同资源管理器（共用树的过渡窗口）。

宽度 390 像素时结构不变，名字截断，“未出场”这类说明保留。

## 数据

```ts
interface EntryTreeItem {
    readonly id: string;
    /** 缺省位置上的名字。 */
    readonly name: string;
    /** 分组；空字符串是没有分组。只在根这一层用。 */
    readonly folder: string;
    readonly hasChildren: boolean;
    /** 缺省位置上是否已出场。 */
    readonly appeared: boolean;
    readonly deleted: boolean;
}

interface EntryTreeLayer {
    /** 到目前读到的各页，按顺序。 */
    readonly items: readonly EntryTreeItem[];
    /** 这一层在已读的之后还会列出几项；大于 0 时末尾有“再显示”。 */
    readonly remaining: number;
    /** 还没读到过。 */
    readonly loading: boolean;
}

type EntryTreeProps = {
    /** 各层，键是父条目的 id，根这一层的键是空字符串。展开了、还没有这个键的层按“读取中”显示。必填、受控。 */
    layers: Readonly<Record<string, EntryTreeLayer>>;
    /** 展开的行：条目 id，以及分组行的 id（`folder:` 加分组名）。必填、受控，交互后由 `update:expanded` 给出新值。 */
    expanded: readonly string[];
    /** 选中的条目 id；没有时不写。受控。 */
    selected?: string;
    /** 世界已断开（订阅被提供方结束）：树上面一条横幅“世界已断开”与“重试”，树留着。默认 false。 */
    disconnected?: boolean;
    /** 有右键菜单“在它下面新建”，空着时是带新建按钮的空状态。默认 false。 */
    creatable?: boolean;
    /** 现在不能写（世界只读、别人独占、断开）：空状态的按钮禁用，悬停提示是它。默认空。 */
    blockedReason?: string;
    /** 空状态里有“新建人物”（宿主按“人物”这个种类登记了没有给）。默认 true。 */
    createPerson?: boolean;
    /** 条目能拖（现在不能写、上一次放下还没写完时宿主给 false）。默认 false。 */
    movable?: boolean;
};

type EntryTreeEmits = {
    /** 作者要打开这个条目（单击或 Enter）。 */
    (event: "open", id: string): void;
    /** 展开状态变了（点箭头、方向键、点分组行）；给出新的完整列表。 */
    (event: "update:expanded", value: string[]): void;
    /** 作者要接着读这一层；`parent` 为 null 是根这一层。 */
    (event: "more", parent: string | null): void;
    /** 点了横幅上的“重试”。 */
    (event: "retry"): void;
    /** 右键菜单里的“在它下面新建”，或空状态的“新建条目”；`parent` 为 null 是根这一层。 */
    (event: "create", parent: string | null): void;
    /** 空状态的“新建人物”：宿主打开预填了人物的新建对话框。 */
    (event: "create-person"): void;
    /** 拖动放下：把条目放到这里（内核 `place` 的上级、分组、排在谁之后；`folder` 不写是不改，`after` 不写是排在最后）。 */
    (event: "move", placement: {readonly entry: string; readonly parent: string | null; readonly folder?: string; readonly after?: string | null}): void;
};
```

没有插槽与 expose；未声明的 attrs 落在组件的根 `div` 上（横幅与树都在它里面）。

## 状态

- 默认：如上。
- 加载中：根这一层还没读到时一行“读取中…”；展开的条目那一层还没读到时它下面一行“读取中…”。
- 空数据：可以新建时是带两个新建按钮的空状态，否则一行“还没有条目”。
- 世界断开：`disconnected` 时树上面一条警告色横幅（`role="status"`）“世界已断开”与“重试”按钮，树照常显示已读到的内容（author-ui.md 输出 27）。
- 出错、禁用、只读：本组件没有这些状态。

## 不支持

- 键盘拖动（改上级与分组用条目属性）、搜索、多选。
- 图标：条目的种类不画图标。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口，“未出场”“再显示”这些界面文字在本插件的目录（命名空间 `nbook.canon`）；测试与 Lab 场景要注入登记了本插件目录的端口，否则只显示键名。
- `state:local`：键盘焦点所在的行（宿主只管选中哪个条目）；拖动中被拖的条目与此刻的落点，与给共用树的结构变化预告（放下以后宿主才写，树要在写之前知道是谁在动）。
- `env:timer`：按字母跳转时连打的几个字在 500ms 内算一串，一个计时器，卸载时清掉。共用树自己的计时器与窗口上的监听见 `VirtualTree.md`。
