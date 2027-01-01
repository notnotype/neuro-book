---
验证入口: EditorGroup
标签: [state:local]
---

# MarkdownCommentCard

一条批注的卡片（[`workbench/markdown-editing.md`](../../../../../../../../../docs/specs/workbench/markdown-editing.md) 输出 29、33）：浮层里的卡片与页边里的卡片是同一个组件，只管显示与发事件，摆在哪里、什么时候出由 `MarkdownCommentLayer` 与页边决定。有“看”“写”两种状态，写意见不另起输入框：同一张卡片里意见处原地变成多行输入（nb-ui `Textarea` 的 `bare` 与自动长高），字体、字号、行距与“看”一样，点“编辑”时文字不重排。

浮层里的“看”“写”照禅模式定稿（w00076 t21）画，平时的工作台与禅模式是同一张：看宽 312、写宽 308 像素。页边里的卡片没有标题与底行（一段可能只有一行高，放不下）：按钮浮在卡片右上角，位置在意见第一行里一直留着（文字绕开，按钮显现时不压字、文字也不重排），只是显隐；卡片的高度由页边定（见 `MarkdownCommentMargin`），卡片自己只管意见的行数与里面的零件。浮层与页边里的区别是 `variant`。

## 交互

- **看**：意见全文（保留换行；意见为空时是一行灰字）。
  - `variant="float"`（浮层）：标题行是“批注”与右端的时间（`time`，没有就不写）；意见最高约 12 行再滚动；底下一行是标为已处理、删除，右端是关闭，只读时只有关闭。指针停在卡片上或焦点在里面时，标题与时间之间显现上一条、第几条、下一条（到头置灰，只有一条时没有）、按批注改写、编辑；它们一直占着位置，显现时别的字不挪。触屏没有悬停，一直显现。
  - `variant="margin"`（页边）：右上角一组浮着的控件：有 `pager`（同一段有几条批注）时常显 `‹ 1/3 ›`；编辑、标为已处理、删除只在 `current`、指针停在卡片上或焦点在里面时显现（`visibility` 加透明度）。两组控件的位置（按它们的总宽，只读又只有一条时没有）在意见区开头用一个浮动的占位留着，第一行文字绕开，所以按钮从不盖住文字（占位是浮动元素，放在限行的 `-webkit-box` 里：Chrome 里成立，Firefox 124、Chrome 119 里 `-webkit-box` 是弹性盒、浮动无效，占位可能自己占一行，未验证）；意见区的行数由宿主给的 CSS 变量 `--markdown-comment-lines` 限（省略号在最后一行末尾），`expanded` 时放开到约 12 行再滚动；点不是 `expanded` 的卡片（不含按钮）发 `select`。
- **写**：浮层里顶上一行写着批注的那段文字（`quote`，整块批注没有），下面是两行起的输入框与“取消”“保存批注”；页边里还是图标按钮。进入时预填 `body`（新批注为空），光标在末尾；`session` 变了（已经在写时换到另一条）也重新预填。回车（以及 Ctrl+Enter / ⌘Enter）或点保存：去掉首尾空白后为空发 `cancel`（空意见是取消，不是删除），否则发 `submit`；Shift+Enter 换行；Esc 或点取消发 `cancel`；输入法组字时（`isComposing || keyCode === 229`）的回车与 Esc 归输入法，不误存。
- **焦点**：点卡片的任何地方（按钮、空白）都不夺走焦点，输入控件除外（浮层里 `AnchoredPopover` 已做，页边里没有，所以写在卡片里）。写的时候焦点移到卡片外的别处发 `dismiss`；窗口失去焦点（切走窗口、点开发者工具）不算离开，回来时输入还在；焦点去了另一张批注卡片（页边与浮层互相切换时，退场动画里的旧卡片还在、新卡片已经抢了焦点）、卡片自己被摘掉时浏览器补发的 `focusout` 也不算。
- 每个出口之后焦点回正文由宿主做（卡片不认识编辑器）。
- 页边里点卡片上的按钮只发按钮自己的事件，不发 `select`。页边里 `previous`、`next` 是同一段里切换（`pager` 的两个箭头），不是整份文档的上一条、下一条。

文字选择：意见正文可选（见 nb-ui 开发规范的“文字能否选中”）。

## 数据

```ts
interface CommentCardLabels {empty: string; counter: (index: number, total: number) => string /* 序号从 1 起 */; previous: string; next: string; edit: string; remove: string; title: string; resolve: string; close: string; removeShort: string; saveLong: string; quote: (text: string) => string; placeholder: string; rewrite?: string; save: string; cancel: string; body: string}

type MarkdownCommentCardProps = {
    body: string;
    /** 批注的那段文字，写的时候写在顶上。 */
    quote?: string;
    /** 什么时候写的，宿主按语言写好（`comment-time.ts`）；旧批注没有记。 */
    time?: string | null;
    index: number;   // 从 0 起
    total: number;
    mode: "view" | "write";
    readonly: boolean;
    /** 浮层或页边里的卡片，缺省浮层。 */
    variant?: "float" | "margin";
    /** 页边里这条是当前批注（光标所在的、写着的）：编辑、删除按钮显现。 */
    current?: boolean;
    /** 页边里这张卡片展开了（点了卡片或在写）：意见放开行数，点卡片空白不再发 `select`。 */
    expanded?: boolean;
    /** 页边里同一段有几条批注时给：右上角 `‹ index+1/count ›`（`index` 从 0 起），箭头发 `previous`、`next`，到头置灰。 */
    pager?: {index: number; count: number};
    labels: CommentCardLabels;
    session: number;
    /** 写着的字由宿主存：为 null 是这次“写”还没有字，按 `body` 预填；有字就用它。 */
    draft?: string | null;
};

type MarkdownCommentCardEmits = {
    (event: "edit"): void;
    (event: "remove"): void;
    (event: "resolve"): void;
    /** 收起浮层里“看”的卡片。 */
    (event: "close"): void;
    (event: "previous"): void;
    (event: "next"): void;
    (event: "select"): void;
    (event: "submit", text: string): void;
    (event: "update:draft", text: string): void;
    (event: "cancel"): void;
    (event: "dismiss"): void;
};
```

`labels.rewrite` 有值时编辑按钮前面多一个“按批注改写”，按下发 `rewrite`；页边里它与编辑、删除一起显隐，意见第一行给四个按钮留位（`data-rewrite`）。只读时没有。

没有插槽与 expose。

`state:local`：写着的文字，每次进入“写”换成 `body`。
