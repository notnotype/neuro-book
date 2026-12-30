---
标签: [state:local, state:inject, env:portal]
别名: ["资源管理器", "Explorer", "文件视图"]
---

# FilesExplorerView

资源管理器视图的界面（[`workbench/files-explorer.md`](../../../../../../../docs/specs/workbench/files-explorer.md)）：偏好与根状态的提示、虚拟树、底部结果区，以及右键菜单、删除确认框、复制确认框、展示名小浮层与碰撞对话框；拖动的手势与落点反馈在树里。它是受控零件：数据全部经 props 进来，动作经事件交给宿主（`web/view-host.ts`），宿主再执行命令或调控制器；组件不知道命令 id，也不持有文件客户端。文件、会话、Agent 设定、参考资料四个视图各用一个实例：宿主只把属于本视图的行、选择、输入框、确认框、结果与提示交进来。

## 布局

给了 `headSlots` 时往面板头里送两样东西：文件视图的查找按钮与查找框（`find`，[`SidebarFind`](../../../../ui/sidebar/SidebarFind.md)；查找框里有字时树换成 [`FileMatches`](FileMatches.md)，树上按 `/` 也打开它），会话视图标题旁的“已打开 / 全部”（[`SidebarModes`](../../../../ui/sidebar/SidebarModes.md)，发 `session-scope`）。此外视图自己不画工具栏：新建、刷新、全部收起这些是视图声明的标题动作（各视图的清单见 files-explorer.md 的“四个视图”），由外壳画在标题行里（[`workbench/views.md`](../../../../../../../docs/specs/workbench/views.md) 输出 10）。纵向网格：提示条按内容高度；树 `minmax(0, 1fr)` 占满剩余高度并自己滚动；结果区的行是 `fit-content(40%)`，按内容高度、最多视图高度的 40%，结果区在行内滚动。窄到 `390px` 时树的标签先截断。

- 右键菜单（nb-ui `ContextMenu`，键盘可操作）按 `menu` 的位置与菜单项显示：不可用的项禁用、原因作悬停提示与读屏描述，勾选项画成 `menuitemcheckbox`；点一项发出它的 key（固定动作是命令 id，别的插件经 `explorer.context` 贡献的是 `menu:<贡献 id>`）；菜单关闭时发出 `menu-close`；选择、Escape 或 Tab 关闭时焦点回到树上（菜单项开始的内联输入或对话框会再把焦点拿走），点菜单外关闭时焦点留在被点的地方。
- 删除确认（nb-ui `AlertDialog`）列出受影响的最外层项与数量，说明不能恢复，焦点默认在取消上；受影响项多时只有列表在框内滚动，按钮始终可见。有会丢失未保存修改的打开文档时（`dialog.unsaved`）另列一段。关闭完成（`closed`）后焦点回到树上。
- 复制有未保存修改的文件（`dialog.kind === "dirty-copy"`，nb-ui `AlertDialog`，面板带 `data-explorer-dirty-copy-dialog`）：列出这些文档，按钮依次是取消、复制磁盘版本（第三个出口 `[data-alert-alternate]`）、先保存再复制（确认 `[data-alert-confirm]`）；`saveable` 为假（其中有文档的视图写不出，editor 输出 61）时没有“先保存再复制”，“复制磁盘版本”顶上确认，说明改为只能复制磁盘版本。Escape 等于取消（`AlertDialog` 发 `cancel`），点遮罩不关。删除确认的 Escape 同样发 `dialog-close`。
- 展示名小浮层（nb-ui `Popover`，贴在被改的那一行上；行不在虚拟窗口里时贴整个视图）有展示名与图标两个输入框，留空即去掉；回车或“保存”发 `display-commit`，“取消”、点外面与 Escape 发 `dialog-close`；提交中禁用输入与按钮，也不因点外面而关。
- 碰撞对话框（nb-ui `ModalDialog`，挡页面的“阻断”：复制或移动在这一项上暂停等答复；点遮罩不关，不绑 `dirty`）：粘贴或拖动移入遇到同名时逐项出现，显示真实的源与目标地址，新名字预填候选名（`名字 (2).扩展名`），有“对其余同名项都这样”；按钮为取消剩余、跳过、改名，Enter 即改名。换到下一项时换成它的候选名；名字不能用时原位提示（`role="alert"`，经 `aria-describedby` 关联输入框）。关闭等于取消剩余。
- 提示条：项目根没有绑定时显示“尚未打开项目”与“打开项目”；某个根停止同步时显示是哪个根与“重新连接”；偏好记录读不到、损坏或没保存上时说明后果与相应按钮（重新读取或重试、放弃）；两种的原因码都收在“详情”里（[`FailureDetail`](../../../../ui/failure/FailureDetail.md)）。提示条都在树之外，可用 Tab 到达。

## 数据

```ts
type Props = {
    /** 四个视图里的哪一个，写在根元素的 `data-explorer-view` 上；不分视图时（Lab、官网演示）不给。 */
    view?: "files" | "sessions" | "agent" | "reference" | null;
    /** 树的可访问名称（视图标题）；默认“文件”。 */
    label?: string;
    /** 会话视图的状态，给了就在树外画搜索框、底栏与空态（见 SessionsFrame），范围写在根元素的 `data-session-scope` 上；别的视图不给。 */
    sessions?: SessionsViewState | null;
    /** 按名称找文件的状态（`file-find.ts`）；默认 null，没有查找按钮。 */
    find?: FileFindState | null;
    /** 面板头给的位置；默认 null。 */
    headSlots?: ViewHeadSlots | null;
    rows: ReadonlyArray<Row>;
    selected: ReadonlyArray<string>;
    focus: string | null;
    /** 控制器已建、偏好首读结束：树挂上。 */
    ready: boolean;
    notice: Notice | null;
    problem: FieldProblem | null;
    handleKey: (key: TreeKey, page: number) => KeyOutcome;
    /** 项目根显示的作品名（书名，没有时是目录原名）；没有绑定项目时不给，显示“项目”。 */
    projectTitle?: string | null;
    /** 正在内联输入的行（见 ExplorerTree）；默认 null。 */
    editing?: {id: string; name: string; error: string | null; busy: boolean} | null;
    /** 打开着的右键菜单：视口坐标与菜单项（`web/menu.ts` 的 `MenuEntry`）；默认 null。 */
    menu?: {x: number; y: number; entries: ReadonlyArray<MenuEntry>} | null;
    /** 打开着的删除确认、展示名、碰撞或“复制有未保存修改的文件”对话框；默认 null。 */
    dialog?: Dialog | null;
    /** 见 ExplorerFeedback。 */
    report?: OperationReport | null;
    running?: {action: "delete" | "copy" | "move"; count: number} | null;
    unknown?: Unknown | null;
    /** 见 ExplorerTree。 */
    startDrag?: (id: string) => boolean;
    drag?: {sources: ReadonlyArray<string>; action: DropAction} | null;
    /** 每次变化都把焦点放回树上（编辑与确认结束后）；默认 0。 */
    focusRequest?: number;
    /** 要滚进视野的行（跟随当前对话），原样交给树；默认 null。 */
    scrollRequest?: {id: string; seq: number} | null;
    /** 设置的缩进参考线档位与“隐藏 Markdown 扩展名”，原样交给树；默认 `hover` 与 false。 */
    indentGuides?: "none" | "hover" | "always";
    hideMarkdownExtension?: boolean;
    /** 宿主最近一次提交的结构变化预告（`@notnotype/nb-tree` 的 `MotionNote`），树据此放动画；默认 null。 */
    motion?: MotionNote | null;
};

type Emits = {
    /** 会话视图：搜索词、重试、离底距离、空态上的“新对话”“查看全部”。 */
    (event: "session-search", query: string): void;
    (event: "session-retry"): void;
    (event: "session-end", distance: number): void;
    (event: "new-conversation"): void;
    (event: "view-all"): void;
    (event: "row-press", id: string, modifiers: Modifiers, part: "twisty" | "row"): void;
    (event: "row-activate", id: string): void;
    (event: "row-context", id: string, x: number, y: number): void;
    (event: "retry", address: string): void;
    (event: "reconnect", scheme: string): void;
    (event: "open-project"): void;
    (event: "dismiss-notice"): void;
    (event: "prefs-retry"): void;
    (event: "prefs-discard"): void;
    (event: "focus-change", focused: boolean): void;
    (event: "dismiss-report"): void;
    (event: "cancel-running"): void;
    (event: "edit-input", name: string): void;
    (event: "edit-commit"): void;
    (event: "edit-cancel"): void;
    /** 点了右键菜单的一项：它的 key（`web/menu.ts` 的 `MenuEntry`）。 */
    (event: "menu-command", key: string): void;
    (event: "menu-close"): void;
    (event: "delete-confirm"): void;
    (event: "display-commit", title: string, icon: string): void;
    /** 删除确认点了取消，或展示名、碰撞对话框请求关闭。 */
    (event: "dialog-close"): void;
    /** 碰撞对话框的回答；`all` 是“对其余同名项都这样”。 */
    (event: "collision", choice: {kind: "rename"; name: string} | {kind: "skip"} | {kind: "cancel"}, all: boolean): void;
    /** 回答“复制有未保存修改的文件”。 */
    (event: "dirty-copy", choice: "save" | "disk" | "cancel"): void;
    (event: "recheck"): void;
    (event: "abandon"): void;
    /** 见 ExplorerTree。 */
    (event: "drag-hover", over: DropOver | null): void;
    (event: "drag-drop", over: DropOver | null): void;
    (event: "drag-cancel"): void;
    (event: "drag-expand", id: string): void;
};
```

- 没有 slots；expose `focusTree()`。attrs 落在根元素上。

## 状态

`ready` 为假时树区域显示加载中（占位带 `role="status"` 与 `aria-busy="true"`，读屏软件能得知在忙）；没有行时（不应出现，项目与用户资产两个根总在）显示空。

## 隐藏通道理由

- `state:inject`：经 `useText()` 取宿主注入的翻译端口，视图、对话框与结果区的文字都在本插件的目录（命名空间 `nbook.explorer`，`../../locales/`）；语言随端口切换，不重新挂载，组件没有语言属性。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件目录的宿主引擎端口。
- `env:portal`：右键菜单、删除确认、复制确认、展示名小浮层与碰撞对话框经 nb-ui 的 `ContextMenu`、`AlertDialog`、`Popover`、`ModalDialog` 渲染到 `body`，要脱离侧栏的裁剪与层叠上下文；`body` 总在。
