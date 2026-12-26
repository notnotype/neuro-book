---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["导出作品", "导出对话框", "Export Book"]
---

# ExportDialog

作品导出对话框（[`docs/specs/export/export.md`](../../../../../../../docs/specs/export/export.md) 输出 10、11）：建在 nb-ui [`ModalDialog`](../../../../../../nb-ui/src/components/feedback/ModalDialog.md) 之上的恒定尺寸居中对话框。左栏按 `export.formats` 已注册的导出格式动态列出可选格式与作者署名输入，右栏提供导出范围选择（全书、选定章节、当前章节）、实时等宽字数预览、分卷章节勾选树以及当前选中格式声明的动态选项表单。组件本身不发起远程请求或访问存储，读取与下载流均由宿主控制器（`../export-model.ts`）经属性与事件驱动。

## 布局

外框尺寸在加载、出错、切换格式、展开章节树、导出中与导出完成各状态间恒定不变：`min(780px, calc(100cqw - 32px))` × `min(560px, calc(100cqh - 32px))`。正文使用 `flush` 交出面板内边距，由内部两栏各自管理留白，不在浮层内再套描边卡片：

- **左栏（248px，固定宽）**：上方是已注册导出格式单选列表（图标、格式名称、`.扩展名` 标记、一行摘要与选中对勾；高亮取 `--overlay-item-active`，无左侧装饰色条），底部固定作者署名输入框。左栏与右栏之间以一条上下各留 `16px` 边距的 `1px` `--divider` 竖线分隔，不与标题或页脚横线相交。
- **右栏（`minmax(0, 1fr)`，独立纵向滚动，`scrollbar-gutter: stable`）**：
  - 顶部“导出范围”行，右端以 `tabular-nums` 实时显示当前选中章数与总字数，下方三段 `SegmentedControl`（全书、选定章节、当前章节）；
  - 切到“选定章节”时展开分卷章节勾选清单（顶部带“全选”“反选”轻量按钮，分卷复选框支持全选与半选短横，每行右对齐章数或字数）；切到“当前章节”时显示当前活动章节名称；
  - 一条发丝分隔线之下，按当前选中格式的 `options` 动态渲染声明式选项（`boolean` 渲染 `Switch`，`choice` 渲染 `Select`，`text` 渲染 `Input`；按 `isOptionVisible` 动态响应 `when` 条件；声明 `requires: "cover"` 而作品无封面时自动停用并同行写明原因）。
- **窄屏（容器宽 ≤ 640px，含 `390×844`）**：经 `@container` 切换为单列纵向滚动布局，左栏竖线收起、格式列表与范围/选项顺次排列，无横向溢出。

## 交互

- 切换导出格式时按该格式的 `options` 初始化或恢复本次打开期间该格式已编辑的选项值，并向宿主发出 `change-preferences` 记录最近选用的格式 id。
- 切换范围、勾选分卷或单章时实时重算选中章数与字数；修改格式、范围、勾选、选项或署名后当场收掉上一次导出的完成摘要或错误提示。
- “当前章节”在 `currentChapterId` 为空或不在本书目录中时停用，悬停与读屏可获知原因“当前未在编辑器中打开书稿章节”。
- 作品总章数为 0、无可用格式或“选定章节”下勾选了 0 章时，页脚“导出”主按钮停用，停用原因显示在页脚状态行并经 `aria-describedby` 关联到按钮。
- 点击“导出”发出 `submit`，携带按真实书稿顺序过滤出的 `chapterIds`、当前 `formatId`、去掉首尾空白的 `author` 与解析后的 `options`；导出完成后页脚 `role="status"` 播报文件名与文件大小，不抢焦点、不强制关窗。
- 点击“取消”、按 `Escape` 或点遮罩请求关闭并发出 `cancel`；`busy` 为真（下载流进行中）时锁定表单与关闭。

## 数据

```ts
type ExportScope = "all" | "selected" | "current";

interface ExportCompletedSummary {
    readonly fileName: string;
    readonly sizeText: string;
}

interface ExportSubmitPayload {
    readonly formatId: string;
    readonly format: ExportFormatInfo;
    readonly chapterIds: ReadonlyArray<string>;
    readonly author: string;
    readonly options: ExportOptionValues;
}

interface Props {
    /** 对话框是否打开；必填、受控 */
    open: boolean;
    /** 每次触发打开命令递增的会话号，用于在已打开态切换作品或目标章节时复位勾选草稿；默认 0 */
    openSeq?: number;
    /** 数据准备阶段；必填 */
    phase: "loading" | "error" | "ready";
    /** 作品摘要信息；加载中或失败时为 null */
    book: ExportBookSummary | null;
    /** 按真实 binder.xml 顺序排列的分卷与章节大纲 */
    volumes: ReadonlyArray<ExportVolumeOutline>;
    /** 当前已交付的导出格式列表（来自 export.formats 贡献点） */
    formats: ReadonlyArray<ExportFormatInfo>;
    /** 读取阶段失败原因；默认 "" */
    error?: string;
    /** 当前编辑器打开的章节 id；无活动章节时为 null，默认 null */
    currentChapterId?: string | null;
    /** 初始导出范围；默认 "all" */
    initialScope?: ExportScope;
    /** 上次记住的导出格式 id；不可用或为空时回退到 formats[0]，默认 "" */
    initialFormatId?: string;
    /** 上次记住的作者署名；默认 "" */
    initialAuthor?: string;
    /** 是否正在生成并下载导出文件；默认 false */
    busy?: boolean;
    /** 下载流已接收字节数（用于长导出进度提示）；默认 null */
    progressBytes?: number | null;
    /** 宿主交回的导出失败原因（显示于页脚危险色状态行）；默认 "" */
    status?: string;
    /** 最近一次导出完成摘要（显示于页脚中性状态行）；默认 null */
    completed?: ExportCompletedSummary | null;
}

type Emits = {
    submit: [payload: ExportSubmitPayload];
    cancel: [];
    retry: [];
    "change-preferences": [patch: {readonly formatId?: string; readonly author?: string}];
};
```

没有插槽与 `expose` API；未声明 attrs 透传到 `ModalDialog` 面板外框（根节点带 `data-export-dialog`）。

## 状态

- **加载中（`phase === "loading"`）**：居中显示转动指示与“正在读取书稿目录…”（`role="status"`、`aria-busy="true"`），“导出”按钮停用。
- **读取失败（`phase === "error"`）**：居中显示失败原因（`role="alert"`）与“重试”按钮。
- **空作品或无格式（`phase === "ready"` 且总章数为 0 或 `formats` 为空）**：右栏显示空态原因，页脚状态行同步写明停用理由，“导出”按钮停用。
- **就绪（`phase === "ready"`）**：左栏格式可切换、右栏范围与动态选项可交互，页脚“导出”可用（勾选 0 章时停用并给理由）。
- **导出进行中（`busy === true`）**：页脚主按钮进入 `loading`（图标切换为等尺寸加载指示，按钮宽度不跳变），输入控件与关闭锁定，状态行播报“正在生成导出文件…”或已下载大小。
- **导出完成（`completed !== null`）**：页脚 `role="status"` 显示成功勾号与“已导出 文件名（大小）”，焦点留在原处。
- **动效**：准备阶段切换走 `opacity var(--motion-fast) var(--ease-layout)`；格式行悬停/选中底色与选中勾号透明度走 `--motion-fast` 与 `--ease-layout`；范围切换指示块与开关滑块复用 nb-ui 原语的 `--motion-move` 与 `--ease-layout`，不使用 `transition-all` 或硬编码时长。

## 不支持

- 不在对话框内直接编辑作品章节顺序、正文或上传封面；
- 不硬编码任何具体格式分支：所有格式与选项均经 `formats` 属性驱动。

## 隐藏通道理由

- `state:local`：持有本次打开期间的选中格式、导出范围、章节勾选集合、各格式草稿选项值与作者署名输入，关闭重开时按传入初值重置。
- `state:inject`：经 `useText()` 与 `useExportText()` 读取宿主注入的翻译端口（命名空间 `nbook.export`），界面语言切换时同步更新。
- `env:portal`、`env:global`：来自底层 `ModalDialog`（默认传送到 `body` 或宿主提供的容器，打开期间管理焦点锁定与 Escape 关闭）。
