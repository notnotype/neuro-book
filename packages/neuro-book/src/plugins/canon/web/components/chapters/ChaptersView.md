---
标签: [state:local, state:inject, env:timer]
别名: ["章节目录", "目录", "Chapters Outline"]
---

# ChaptersView

写作景左栏的“章节”：给写小说的人看的目录，一卷一卷、一章一章列出来，点一章打开正文。它取代程序员式的文件树，不出现文件名、扩展名与编号补零。它是受控的领域视图：章表、卷、折叠状态、各章字数与当前编辑的章都由宿主给，它只把作者的点击与按键翻成事件，不读世界也不读文件。

## 布局与交互

撑满父容器（视图声明 `layout: "fill"`，外壳不替它滚），自上而下：

- **头**：小标题“目录”，右边是“N 章”的小计（全书章数，含各卷里的章；读到之前不写）。
- **目录**：共用树 `VirtualTree`（见它的同名 `.md`：只画看得见的行、焦点留在树上、叠加滚动条、展开收起的滑动动画）。卷是分节标题样的一行：箭头、卷名（中等字重）、右边这一卷的章数；点卷行或箭头收起、展开，收起时卷下面的章滑出去。章是一行：左边序号（全书序号，等宽数字、次级色，宽度留够三位数，章名左缘对齐）、章名（过长截断）、右边字数（等宽数字，如 `4,210 字`、`12.3k 字`，英文界面是 `words`）。章没有标题时写“第 N 章”。没有卷时是平铺的章。
- **当前章**：编辑区正在编辑的文档是活页夹里的一章时，那一行高亮（`aria-selected`，强调色浅底、深色字、章名中等字重；不画左缘竖线，见设计语言“归属不靠贴色”），换章时底色与字重渐变。树没有焦点时高亮改成灰底（同设定树）。
- **字数**：只有这一刻画出来的章行才会去要字数（宿主据此读那几章的文件）。还没读到时行尾是一条微光小条，读不出来时写“—”，不报错。
- **断开**：世界断开时，底部边缘叠一条“世界已断开”与“重试”，不占文档流，目录照常显示读到过的内容。

键盘：树是一个 Tab 停靠点，方向键、Home、End、翻页只移动焦点；Enter、Space 在章上打开，在卷上展开或收起；右方向键展开、左方向键收起卷（已收起时跳回上级卷）。Tab 进树时从当前章开始，没有当前章时从第一行开始。点一章：焦点移到它，发 `open`。

状态之间的过渡：行底色按 `--motion-fast` 渐变，箭头转动按 `--motion-move`；展开收起时新行滑入是共用树的；系统减少动态效果时这些时长为 0。

宽度 390 像素时结构不变，章名截断，序号与字数保留。

## 数据

```ts
type OutlineNode =
    | {kind: "chapter"; chapter: string; index: number; title: string | null}
    | {kind: "group"; key: string; title: string; children: readonly OutlineNode[]; chapters: number};

type WordCount = {kind: "ready"; words: number} | {kind: "unavailable"};

type ChaptersViewProps = {
    /** loading：目录还没读到；ready：有章；empty：读到了但一章都没有；failed：没读到、也没有旧的可显示。必填。 */
    status: "loading" | "ready" | "empty" | "failed";
    /** 卷与章（`chapters-outline.ts` 的 `buildOutline`）。 */
    outline: readonly OutlineNode[];
    /** 收起的卷的键；其余都展开。必填、受控，交互后由 `update:collapsed` 给出新值。 */
    collapsed: readonly string[];
    /** 各章字数，键是章 id；没有这一项是还没读。 */
    counts: Readonly<Record<string, WordCount>>;
    /** 当前编辑的章 id；没有时不写。 */
    active?: string | null;
    /** 世界已断开：底部边缘叠一条提示。默认 false。 */
    disconnected?: boolean;
};

type ChaptersViewEmits = {
    /** 作者要打开这一章（点击、Enter、Space）。 */
    (event: "open", chapter: string): void;
    (event: "update:collapsed", value: string[]): void;
    /** 此刻画出来的章（共用树的窗口加上下余量）；变了才发，同一帧的挂载与卸载合成一次。 */
    (event: "visible", chapters: string[]): void;
    /** 点了“重试”（读取失败时，或断开时的提示上）。 */
    (event: "retry"): void;
};
```

没有插槽与 expose；未声明的 attrs 落在根 `div` 上。

## 状态

- 默认：如上。
- 加载中：根上 `aria-busy`；延迟 200ms 才出现（读得快的不闪），出现后至少停留 400ms：一圈转动的图标与“读取中…”，下面几条微光占位行。
- 空数据：一句“这本书还没有章节”，不带按钮（没有“新建章节”的命令可挂）。
- 读取失败：整块区域 `role="alert"`，写“章节目录没有读出来”与下一步“检查作品是否还开着，再点重试”，带“重试”按钮（发 `retry`）。
- 世界断开：见布局，`disconnected` 为 true 时。
- 禁用、只读：本组件没有这些状态。

## 不支持

- 拖动排序、重命名、新建章与卷、右键菜单、多选、按字母跳转。
- 未保存的字数：字数是磁盘上文件的，编辑器里还没保存的改动不在里面。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口，“目录”“第 N 章”这些界面文字在本插件的目录（命名空间 `nbook.canon`）；测试与 Lab 场景要注入登记了本插件目录的端口，否则只显示键名。
- `state:local`：键盘焦点所在的行（宿主只管当前章与折叠）；此刻画出来的章行的登记（用一个本地指令在行挂载、卸载时记，批量发 `visible`）。
- `env:timer`：加载指示的延迟出现与最短停留（nb-ui 的 `useDelayedVisibility`），卸载时清掉；共用树自己的计时器见 `VirtualTree.md`。
