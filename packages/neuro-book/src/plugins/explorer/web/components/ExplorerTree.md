---
标签: [state:local, state:inject, env:global]
别名: ["文件树", "File Tree"]
---

# ExplorerTree

资源管理器的树（[`workbench/files-explorer.md`](../../../../../../../docs/specs/workbench/files-explorer.md) 的“焦点”“拖动”“动画”与验收 1、3）：共用树 `VirtualTree`（`@notnotype/nb-tree/vue`，见它的同名 `.md`）加文件的行与落点规则。虚拟窗口、焦点与 `aria-activedescendant`、按键转交、滚动锚点、缩进参考线的显隐、拖动手势、落点反馈的像素、拖影与播报、动画都在共用树里，这里只做下面几件事。

## 布局

同 `VirtualTree`：占满父容器的高度，自己是滚动容器（视图 `layout: "fill"`），叠加滚动条（[`workbench/views.md`](../../../../../../../docs/specs/workbench/views.md) 输出 12）。行由 `ExplorerRow` 画，缩进参考线从第 1 层起（根这一层不画），焦点在根或根的直接子项上时不加深。

## 交互

- **行**：根行与资源行能聚焦、能选中；输入行与空的虚拟根下那一行淡字不响应按下、不进选择与方向键的序列。根行可展开（没绑定的除外），资源行按 `expandable`。根行的 `aria-posinset`、`aria-setsize` 按全部根算（根的个数随服务端的方案表变）。
- **活页夹的纸**：活页夹那一行与它下面看得见的后代连成一张纸，位置在这里算好交给每一行（`paper`）。
- **落点**：指针下的目标交给宿主的 `previewDrop` 算动作（`web/actions/drop.ts` 的 `DropAction`），放下比较的键是 `dropKey`。树外的落点在 `web/tree-drag.ts`：先问指针下有没有收引用的地方（Agent 对话的输入框登记的 `WORKBENCH_REFERENCE_DROP`，它按指针下的元素答“在输入框上”才算），没有再问工作台（外壳登记的 `WORKBENCH_FILE_DROP`）；指针还在树所在的那块面板里时没有落点。树外的反馈归工作台或收引用的那一方画，这里在落点是它们时调它们的 `show`，离开、放下、取消与卸载时撤下。
- **反馈**：移入画目标目录整段的浅底、目录行再深一档（`data-tree-drop="move"`）；调整顺序与放到某个位置画缩进到落点那一层的插入线，接收目录整段铺更浅的底（`reorder`、`place`）。
- **拖影的文字**：被拖的名字（多项写“N 项”）与动作：移入哪里、放到谁的前后（换了接收目录时连同移入哪里）、在这一组打开、引用到哪里。
- **停留展开**：只在落点动作是“移入这个目录”、目录收起着时展开；拖着目录停在它自己身上（没有落点）不展开。

## 数据

```ts
type Props = {
    rows: ReadonlyArray<Row>;
    /** 选中的行 id。 */
    selected: ReadonlyArray<string>;
    /** 键盘焦点所在的行 id。 */
    focus: string | null;
    /** 树的可访问名称。 */
    label: string;
    /** 树内按键：没处理、处理了，或要在某一行开右键菜单。`page` 是视口能放下的行数。 */
    handleKey: (key: TreeKey, page: number) => "none" | "handled" | {menu: string};
    /** 项目根的标题（作品的显示名）；不给时显示“项目”。 */
    projectTitle?: string | null;
    /** 要滚进视野的行（跟随当前对话）：`seq` 变了才滚，只滚动、不动焦点与选择；默认 null。 */
    scrollRequest?: {id: string; seq: number} | null;
    /** 正在内联输入的行（新建的输入行或改名的资源行）与它的名字、错误文字、是否在提交；默认 null。 */
    editing?: {id: string; name: string; error: string | null; busy: boolean} | null;
    /** 拖动过了门槛：返回 false 时不起拖；默认不能拖。 */
    startDrag?: (id: string) => boolean;
    /** 拖动中最后显示的落点动作（`web/actions/drop.ts` 的 `DropAction`）；不在拖动为 null。 */
    drag?: {sources: ReadonlyArray<string>; action: DropAction} | null;
    /** 缩进参考线的档位（设置 `nbook.explorer/indentGuides`）；默认 `hover`。 */
    indentGuides?: "none" | "hover" | "always";
    /** 设置“隐藏 Markdown 扩展名”，交给每一行，落点标签里的名字同样处理；默认 false。 */
    hideMarkdownExtension?: boolean;
    /** 宿主最近一次提交的结构变化预告（`@notnotype/nb-tree` 的 `MotionNote`），树据此放动画；默认 null。 */
    motion?: MotionNote | null;
    /** 会话行的相对时间按它算。 */
    now?: number;
};

type Emits = {
    (event: "row-press", id: string, modifiers: Modifiers, part: "twisty" | "row"): void;
    (event: "row-activate", id: string): void;
    (event: "row-context", id: string, x: number, y: number): void;
    /** 读取失败的目录行点了行尾的错误按钮。 */
    (event: "retry", address: string): void;
    (event: "focus-change", focused: boolean): void;
    (event: "edit-input", name: string): void;
    (event: "edit-commit"): void;
    (event: "edit-cancel"): void;
    /** 落点（`web/actions/drop.ts` 的 `DropOver`）：一行与位置、空白或工作台给的落点；null 是哪儿都不是或撤下落点。 */
    (event: "drag-hover", over: DropOver | null): void;
    (event: "drag-drop", over: DropOver | null): void;
    (event: "drag-cancel"): void;
    /** 拖动中停在收起的目录行中段 600ms：展开它。 */
    (event: "drag-expand", id: string): void;
    /** 离列表末尾的像素，原样来自共用树；会话视图据此取下一批。 */
    (event: "end-distance", distance: number): void;
};
```

- 根元素与属性见 `VirtualTree`（`[data-tree]`）；行的角色与属性见 `ExplorerRow`。
- 没有 slots；expose `focus()`（把焦点放回树，不滚动）。attrs 落在共用树的外壳上。

## 隐藏通道理由

- `state:inject`：经 `useText()` 取宿主注入的翻译端口，拖影与落点播报里的文字都在本插件的目录（命名空间 `nbook.explorer`，`../../locales/`）；语言随端口切换，不重新挂载，组件没有语言属性。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件目录的宿主引擎端口。
- `env:global`：树外的落点按指针下的元素沿 DOM 往上找登记的落点（`WORKBENCH_REFERENCE_DROP`、外壳的 `WORKBENCH_FILE_DROP`，经 nb-layout 的 `dropTargetAt`），并调它们的 `show` 画反馈：它们在工作台与对话视图里，不在这棵树的组件链上。拖影、计时器与窗口上的监听在 `VirtualTree`，理由见它的同名 `.md`。

## 不支持

不支持变高行；不支持键盘拖动（键盘用剪切粘贴与上移下移达成同样的结果）；不接收从系统文件管理器拖进来的文件（另有 Task）。
