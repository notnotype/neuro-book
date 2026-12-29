---
标签: [state:local, state:inject, env:portal, env:global]
别名: ["导出作品", "导出对话框", "成书台", "Export Book"]
---

# ExportDialog

作品导出对话框（[`docs/specs/export/export.md`](../../../../../../../docs/specs/export/export.md) 输出 10、11）：建在 nb-ui [`ModalDialog`](../../../../../../nb-ui/src/components/feedback/ModalDialog.md) 之上的无横穿头尾条两栏“精装成书台”浮窗。左栏陈列随格式与版式开关即时联动的实体成书试样（EPUB 精装封面、扉页夹层、书口分卷索引签与微排露边正文内页；Markdown / TXT / 扩展格式单卷或 ZIP 叠页稿笺）、作者署名输入与产物铭牌；右栏以 3 列无底槽独立格式纸片呈现 `export.formats` 已注册的全部导出格式、三项导出范围与章节勾选清单、当前格式的声明式选项以及底部动作与状态栏。组件本身不发起远程请求或访问存储，读取与下载流均由宿主控制器（`../export-model.ts`）经属性与事件驱动。

## 布局

外框宽度恒定为 `min(736px, calc(100cqw - 32px))`，高度锁定为 `min(512px, calc(100cqh - 32px))`（切换全书 / 选定章节 / 当前章节、切换格式以及加载/失败/就绪态之间外框高度变化为 `0px`，右栏内容在内部纵向滚动区流畅滚动且零水平滚动条）。关闭 `ModalDialog` 默认头尾横条并使用 `flush` 交出面板内边距，消除三段式横线与“工”字交点，不在浮层内套同质白卡片墙：

- **左栏 · 成书试样台（`262px` 固定宽）**：
  - 顶部对话框标题（`导出《书名》`，书名取 `--font-display`）；
  - 中部实时实体成书试样区（无外框容器）：EPUB 格式呈现布纹/素宣封面（楷体 `--font-emphasis` 作者署名、等宽章数与字数）、可滑入滑出的象牙扉页夹层、书口分卷签与右侧微排正文内页（实时响应首章标题与两格首行缩进）；Markdown、TXT 与任意扩展插件格式呈现稿笺（`split-zip` 时展开双层背页叠放，实时预览文件名、`.EXT` 标记、YAML 头部、章节目录与正文缩进）；
  - 下方“作者署名”输入框与底部产物铭牌（实时展示预期或已导出文件名、估算或实际字节大小、当前启用的装帧特征摘要）。
- **分组与圆角**：右栏分区间距 `--space-6`、区内标题与控件 `--space-4`；窗内输入与章节盒取 `--radius-control-lg`，格式纸片、范围选块与按钮取 `--radius-button-lg`。
- **中轴竖向分割线（`1px` `--divider`）**：上下两端各内缩 `22px`，不触碰对话框外框边缘，也不与右栏内部横线相交。
- **右栏 · 装配控制区（`minmax(0, 1fr)`）**：
  - 上部单层纵向滚动区（`min-height: 0; overflow-x: hidden; overflow-y: auto`）：
    1. **导出格式**：标题行右侧同步展示当前格式的摘要，下方为 `3` 列等宽无底槽独立格式纸片（`role="radiogroup"`，`export.formats` 贡献点 3 种格式排一行，扩展至 4–6 种格式自动折成两行；未选中消费 `.nb-ui-choice-idle`，选中消费 `.nb-ui-plate-lift`，与下方 `ChoiceGroup` 材质、圆角及层次完全一致）；
    2. **导出范围**：右端以 `tabular-nums` 实时显示选中章数与总字数，下方等宽三项独立浮纸选块 `ChoiceGroup`（全书、选定章节、当前章节）；“选定章节”态在下方展开紧凑章节勾选盒（顶栏含“全选”“反选”与“已选 X / Y 章”，内部列表上限 `224px` 独立滚动，分卷复选框支持半选短横）；
    3. **动态格式选项**：一条发丝分隔线之下，按当前格式的 `options` 与 `isOptionVisible` 动态渲染行内选项（`boolean` 渲染整行可点的胶囊 `Switch`；二选一短文案 `choice` 渲染紧凑两项 `ChoiceGroup`，三项及以上渲染 `Select`；`text` 渲染 `Input`；`requires: "cover"` 而作品无封面时自动停用并同行写明原因）。
  - 底部动作栏（上边线仅在右栏内起止，不横跨左栏）：左侧常驻预挂载的 `role="status"` 状态槽（进行中、导出完成文件名与大小、失败或停用原因，状态切换不抢焦点、不推挤按钮位置），右侧为纸色细边的“取消”与强调色主按钮“导出”。
- **窄屏（容器宽 ≤ 680px，含 `390×844`）**：经 `@container` 自动收敛为单列结构——左栏浓缩为顶部紧凑成书横幅（`40×54px` 迷你书封角标、`导出《书名》`、`文件名 · 章数 · 字数` 与单行作者署名输入），下方接 3 列格式瓷砖、范围分段、选项行（两段选择控件自动撑满行宽）与底部 `1fr 1fr` 等宽“取消 / 导出”双按钮，零页面级横向溢出。

## 交互

- 切换导出格式时按该格式的 `options` 初始化或恢复本次打开期间该格式已编辑的选项值，支持鼠标点击与方向键 / `Home` / `End` 键盘漫游，并向宿主发出 `change-preferences` 记录最近选用的格式 id。
- 切换格式、范围、勾选分卷或单章、修改版式开关或输入作者署名时，左栏成书试样与底部铭牌同步实时响应，同时收掉上一次导出的完成摘要或错误提示。
- 对话框已打开期间再次触发打开命令切换目标作品或章节（`openSeq` 递增或 `book.id` 变化）时，完整复位新作品的章节勾选集合与初始范围，不残留旧作品章节 id。
- “当前章节”在 `currentChapterId` 为空或不在本书目录中时停用，悬停与读屏可获知原因“当前未在编辑器中打开书稿章节”。
- 作品总章数为 0、无可用格式或“选定章节”下勾选了 0 章时，底部“导出”主按钮停用，停用原因显示在状态槽并经 `aria-describedby` 关联到按钮。
- 点击“导出”发出 `submit`，携带按真实书稿顺序过滤出的 `chapterIds`、当前 `formatId`、去掉首尾空白的 `author` 与解析后的 `options`；导出完成后底部 `role="status"` 播报 `已导出 文件名 · 大小`，不抢焦点、不强制关窗。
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
    /** 宿主交回的导出失败原因（显示于右栏页脚危险色状态槽）；默认 "" */
    status?: string;
    /** 最近一次导出完成摘要（显示于右栏页脚成功状态槽）；默认 null */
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

- **加载中（`phase === "loading"`）**：保持成书台基准高度，居中显示转动指示与“正在读取书稿目录…”（`role="status"`、`aria-busy="true"`）。
- **读取失败（`phase === "error"`）**：居中显示失败原因（`role="alert"`）与“重试”按钮。
- **空作品或无格式（`phase === "ready"` 且总章数为 0 或 `formats` 为空）**：右栏显示空态原因，状态槽同步写明停用理由，“导出”按钮停用。
- **就绪（`phase === "ready"`）**：左栏成书试样与署名实时联动，右栏格式瓷砖、范围与动态选项可交互，底部“导出”可用（勾选 0 章时停用并给理由）。
- **导出进行中（`busy === true`）**：底部主按钮进入 `loading`（图标切换为等尺寸加载指示，按钮宽度不跳变），输入控件与关闭锁定，状态槽播报正在生成的文件名或已下载大小。
- **导出完成（`completed !== null`）**：底部 `role="status"` 以成功语调显示勾号与 `已导出 文件名 · 大小`，左栏铭牌体积同步切换为真实产物大小，焦点留在原处。
- **动效**：准备阶段切换走 `opacity var(--motion-fast) var(--ease-layout)`；成书试样的封面装帧色、扉页夹层滑入、书口分卷签显隐与 ZIP 背页展开走 `--motion-move` 与 `--ease-layout`，正文首行缩进切换走 `text-indent var(--motion-base) var(--ease-layout)`；格式瓷砖与状态槽显隐走 `--motion-fast` / `--motion-base` 与 `--ease-layout`，范围选块与开关复用 nb-ui 原语过渡，不使用 `transition-all` 或硬编码时长，并在 `prefers-reduced-motion: reduce` 下关闭位移动画。

## 不支持

- 不在对话框内直接编辑作品章节顺序、正文或上传封面；
- 不硬编码封闭格式清单：所有格式瓷砖与选项表单均经 `formats` 属性动态渲染。

## 隐藏通道理由

- `state:local`：持有本次打开期间的选中格式、导出范围、章节勾选集合、各格式草稿选项值与作者署名输入，关闭重开或 `openSeq` 切换作品时按传入初值重置。
- `state:inject`：经 `useText()` 与 `useExportText()` 读取宿主注入的翻译端口（命名空间 `nbook.export`），界面语言切换时同步更新。
- `env:portal`、`env:global`：来自底层 `ModalDialog`（默认传送到 `body` 或宿主提供的容器，打开期间管理焦点锁定与 Escape 关闭）。
