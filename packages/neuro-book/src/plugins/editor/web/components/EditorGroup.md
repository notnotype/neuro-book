---
标签: [state:inject]
别名: ["编辑组", "Editor Group"]
---

# EditorGroup

一个标签的内容（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 1–20）：工作台内容层里每个编辑器标签一块，空的编辑组一块（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 21、33）。面包屑、加载进度条、状态条与控件，以及组里的键位。提示条、标签条与标题动作在 [`EditorGroupHead`](EditorGroupHead.md)。它是宿主：按组 id 与标签 id 读编辑器区控制器的组、文档与绑定，把用户动作交回控制器。

## 数据

```ts
type Props = {
    area: EditorArea;
    /** 这块内容此刻画在哪块编辑组上：标签移到别的组时跟着变，组件不重建。空的编辑组读它；有标签时组级的读取按标签真正所在的组（实时布局预览时两者不同）。 */
    groupId: string;
    /** 这块内容属于哪个标签；null 是空的编辑组。 */
    tabId: string | null;
    /** 编辑器此刻的组件（`editor-registry.ts`）：不在（gone）、未交付（pending）或已交付（ready，带组件）。 */
    control: (editor: string) => {kind: "gone"} | {kind: "pending"} | {kind: "ready"; component: Component};
    /** 页面标签（输出 33）的标题、组件、每个标签的 `context` 与面包屑；不给时页面标签显示页面 id 与“这个页面已经不在了”。 */
    pages?: EditorPageSource | null;
    /** 没有标签时的提示，宿主已按命令可用性筛好（`web/empty-tips.ts`）；缺省为空，空态只有标志。 */
    emptyTips?: ReadonlyArray<{command: string; label: string; keys: ReadonlyArray<string> | null; hint: string | null}>;
    /** 面包屑（输出 60）；缺省 true。 */
    breadcrumbs?: boolean;
    /** 盖在稿面右缘的薄纸（markdown-editing.md 输出 63）：转成 `editorMarginSheetKey` 注入，只有活动组里当前那一块给 `open`；缺省 null。 */
    marginSheet?: EditorMarginSheet | null;
    /** 稿面右缘被场景里别的东西占着（markdown-editing.md 输出 33）：转成 `editorEdgeTakenKey` 注入，控件的批注页边先不画；缺省 false。 */
    edgeTaken?: boolean;
    /** 作品名，面包屑的第一段；缺省 null（写“作品”）。 */
    workTitle?: string | null;
};

type Emits = {
    /** 组里有焦点时按下 Ctrl+S、Ctrl+W、Ctrl+\：宿主执行保存、关闭、向右拆分的命令。 */
    (event: "intent", intent: "save" | "close" | "split-right"): void;
    /** 点了空态里的一条提示：交出它的命令 id，由宿主执行。 */
    (event: "run-tip", command: string): void;
};
```

无 slots、expose；attrs 落在根 `section`（组此刻显示的那块内容写 `data-editor-group`，活动组另有 `data-editor-group-active`，每组只有一块带这两个标记；它们是样式与测试钩子）。资源树拖来的文件不在这里接：外壳根登记落点（[`ui/workbench-layout.md`](../../../../../../../docs/specs/ui/workbench-layout.md) 输出 39）。

标签区下面是面包屑（[`EditorBreadcrumbs`](EditorBreadcrumbs.md)，输出 60）：活动标签是文件时才有，段由活动标签的地址算出，目录读取经控制器的 `list`，Markdown 的标题段读本组控件句柄的大纲（`handleOf`），选中文件在本组 preview 打开、选中标题交给句柄的 `revealHeading`，Escape 把焦点还给本组的编辑器；命令 `focus-breadcrumbs` 经控制器的 `breadcrumbFocus` 聚焦本组的面包屑。活动标签是页面、页面给了面包屑时，同一个位置画页面的面包屑（[`EditorPageBreadcrumbs`](EditorPageBreadcrumbs.md)，输出 33）：各段来自 `pages.crumbs`，Escape 把焦点还给页面的容器。属性 `breadcrumbs` 为假时两种都不画。

## 布局与状态

底色是面板底色 `--panel-surface`（纸面，与外壳同一块面）。纵向：面包屑与工具栏、2px 的进度条位（活动文档 800 ms 后仍在读取时出现一条往复的细条，取强调色 `--accent-main`，减少动效时为静止的整条；细条只是装饰，同时给读屏一条“正在读取”的状态并把内容区标为 `aria-busy`）、内容区、状态条（只在有话要说时出现，停在内容下面：出现与消失只改内容区高度，正文不上下移动）。内容区：

- 没有标签：内容区正中是淡色的图形标志（`NeuroBookMark`，132px，组很矮时缩小）与 `emptyTips` 给的几行提示，两列对齐：说明靠右，快捷键（nb-ui `Kbd`）或入口位置靠左。每行是一个原生按钮，点了发 `run-tip`。它是两列对齐的列表行（像资源管理器的行），不是按钮控件：nb-ui `Button` 自带的固定高度、内边距与 inline-flex 装不进跨两列的 subgrid 行，所以不用它；焦点用全局焦点环，悬停是 `--bg-hover`（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 32）。
- 打开失败：按失败码取的原因、收着原文的“详情”（[`FailureDetail`](../../../../ui/failure/FailureDetail.md)）与“重试”（`role="alert"`）；不是 UTF-8 文本时只有原因，没有重试（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 37）。
- 已知二进制（标签的编辑器是 `nbook.editor.binary`）：一行“不能在这里打开”（`data-editor-unavailable="binary"`），不读文件。
- 标签的编辑器不在了：说明与“用默认编辑器打开”（`data-editor-unavailable="gone"`、`data-editor-reopen-default`）；还没交付：800 ms 内空白，之后一行“正在加载编辑器”（`data-editor-pending`，CSS 动画延迟显示，不用计时器）（输出 40）。
- 活动标签是页面（`page://<id>`，[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 33）：内容区渲染页面组件，自己滚动，滚动条叠在内容上（nb-ui `OverlayScrollbar`，同工作台视图）：不占宽度，内容在要滚与不要滚之间变时宽度不跳。它只画纵向的：页面自己不横向溢出（宽的内容在页面里自己横向滚，例如表格外包一层 `overflow-x-auto`），容器横向溢出时没有滚动条；滑块显示时右缘 10 像素的轨道接指针，要点的控件不贴着右缘放；组件收到的 `context` 是这个标签自己的那一份（`pages.context(标签)`，带它的参数与 `state`），同一个标签每次是同一个对象，所以切走再回来组件重新挂上、`state` 还在；声明在、实现还没交付时（刷新后恢复、贡献方还没激活）是一行“正在加载页面”（`role="status"`、`aria-busy`），交付后换成页面；声明不在、或交付过又撤回（贡献方停了）时一行“这个页面已经不在了”。页面标签的文字是页面标题。页面的容器可以用程序聚焦（`tabindex="-1"`），不在 Tab 顺序里。
- 其余：这个标签的控件（容器带 `data-editor-kind="<编辑器 id>"`），编辑器已交付、标签在控制器的 `mountedControls` 里才挂；换编辑器时换一个控件。文档还在读取时控件隐藏（`v-show`），内容区空白；这时按下稿面，正文到了焦点就交给控件，中间敲的字先收着（见 [`EditorHost`](EditorHost.md)）。

不是组此刻显示的那块内容只留控件：`visible` 为假，由内容层停放；面包屑、进度条、状态条、失败原因与页面都不画（页面合同里没有“不可见”的信号，隐藏了也会继续生效，所以切走就卸载）。

过渡（[设计语言](../../../../../../nb-ui/docs/design-language.md#状态切换总表)）：

- **变成组此刻显示的那块、正文读完换上来**：内容区从下面升 40px 上来并淡入（`playContentEnter`：位移 `--motion-move`，淡入 `--motion-base`，都配 `--ease-layout`），和标签抽上来是同一下；挪的只是画面，滚动位置不动。减弱动效时只淡入。让位的那块立刻离开。
- **面包屑、工具条、状态条在同一份内容上开关**：按高度展开、收起（`.nb-ui-expand`：高度 `--motion-move`，透明度 `--motion-fast`），展开到一半再关从半路折返。换标签时它们跟着内容直接到位；一条状态条换成另一种色调的也直接替换，不会叠着两条。
- **减弱动效**：高度直接到位，淡入淡出照旧。

控件的 `readonly` 取 `area.tabWritable`：预览视图、按字节显示的编辑器与只读文档都不能输入。字节标签（图片这类）的控件收到字节绑定（`url`、`version`）。

状态条是一条带图标、说明与动作按钮的色带，按钮放不下时整组换行（冲突、无法表示、订阅结束、保存失败用危险色，写进一直挂着的 `role="alert"` 区，读屏立即播报；其余用警告色与 `role="status"`），按活动文件标签的文件条目（`area.fileOf`，字节标签也有）、按优先级只显示一条：本视图的未裁决输入（采用当前正文 / 保留本视图的内容）、磁盘冲突（重新载入磁盘版本 / 覆盖磁盘版本）、订阅结束、已删除、磁盘已变化（重新载入）、保存失败（重试保存）或结果未知。订阅结束、保存失败与结果未知带“详情”，诊断原文只在那里，不写进说明。

控件发 `leave`（用户的焦点离开了这个视图）时告诉控制器 `viewLeft`，自动保存的“失焦时”据此保存（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 63）。

焦点进入或按下组时这组成为活动组。

## 不支持

- 不显示差异比较。

## 隐藏通道理由

- Ctrl+滚轮调字号（[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 67）：根 `<section>` 上挂捕获阶段的 `wheel`（`@wheel.capture`），经注入的 `editorWheelZoomKey`（`../wheel-zoom.ts`）步进字号设置；没有注入（Lab、组件测试）或不在桌面里什么都不做。必须是捕获阶段：Monaco 内部的滚动监听消耗 Ctrl+滚轮。事件落在控件根（`data-editor-control`）里按它认是哪种编辑器，落在工具栏、面包屑旁的槽等地方按本组当前标签的编辑器，认不出的只 `preventDefault`。累积器每个编辑组内容各一份。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，标签条的无障碍文字、状态条、读取失败与编辑器不可用的说明这些界面文字都在本插件的目录（命名空间 `nbook.editor`，`../../locales/`）；语言随端口切换，不重新挂载，组件没有语言属性。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件与文件服务（`nbook.files`，失败原因用它）目录的宿主引擎端口。 交给控件的 `locale` 属性是控件合同的一员（`shared/contracts.ts` 的 `EditorControlProps`，别的插件的控件要用），取自同一个端口的当前语言，不是编辑组自己取文字用的。
