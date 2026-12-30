---
标签: [state:local, state:inject]
别名: ["资源管理器的行", "Explorer Row"]
---

# ExplorerRow

资源管理器树里的一行（[`workbench/files-explorer.md`](../../../../../../../docs/specs/workbench/files-explorer.md) 的“行的样子”）：根、资源、新建时的内联输入行，或空的虚拟根下的一行淡字；改名时资源行换成内联输入。资源行按文件夹类型呈现：内容文件夹里显示展示名，真实名字不同时作副标题；内容文件夹与活页夹自己的行去掉 `.content`、`.binder` 后缀，后缀作副标题；节点行的展开箭头与打开区分开，叶子节点没有箭头。图标是 `FileIcon`（catppuccin，按 `fileIconOf` 选）。缺失、未列入、无正文、需要剧情插件、剪切中是行尾弱化色的状态图标，悬停（nb-ui `Tooltip`）显示文字；缺失与剪切中的行淡化，剪切中的行带 `data-explorer-cut`。目录的状态挂在行上（`data-explorer-problem`）：列出中箭头换成转圈并 `aria-busy`；读取失败名字用危险色、行尾一个错误按钮（点它发出 `retry`）；清单不合法名字用警告色、行尾一个警告图标。根是分节标题：12px、加粗、弱化色、没有图标；项目根的标题是 `projectTitle`（作品的显示名），没有时是“项目”，没有绑定项目时标题后跟“尚未打开项目”；用户资产根是“用户资产”；挂载方案的根是方案的中文名（`schemeTitle`，与编辑器的标签提示同一张表），方案名只在悬停的地址里。根分三组（作品、Agent、参考资料，`data-explorer-group`），每组第一个根（第一组除外，`data-explorer-group-start`）上沿画一条淡分隔线，行高不变。只读方案的根行尾一把锁（`data-explorer-readonly`）。挂载点的行（一个会话、一个 Profile 的目录）显示注册方给的标题，没有时是目录名，不带副标题；挂载点那一层除重点子目录（会话的 `home`）以外的条目（`session.jsonl`）文字换成弱化色、行尾一把锁，同样带 `data-explorer-readonly`。展开着的虚拟根没有条目时，下面一行弱化色的小字“没有{根名}”（`data-explorer-empty`，`aria-hidden`、不能选中），同一句并进根行的 `aria-description`。当前对话的会话（会话、临时文件里）与它的 Profile（Profile 笔记里）的挂载点行尾一个强调色圆点（`data-explorer-current`），悬停与可访问描述是“当前对话”。会话视图的会话行（行带 `session`）图标是对话气泡，名字没有时是“未命名对话”，搜索命中的几段浅底标出；行尾弱化色的相对时间（`data-explorer-meta`，按传入的 `now` 算）；当前对话照上面的强调色圆点，“全部”里开着但不是当前的是淡色圆点（`data-explorer-open`）。会话下面的“子会话”分组（行 `kind: "session-group"`，带 `data-explorer-session-group`）是对话图标加弱化色的“子会话”，`role="treeitem"`、有展开状态，不带 `aria-selected`、地址与 `title`。会话下面的临时文件行名字是“临时文件”；摘要还没取到的会话行写“正在加载”。时间、圆点与命中标出直接换，不过渡：它们是行上随时在变的读数，淡入淡出只会让一列行不停闪。行本身不处理键盘，键盘焦点在树上，焦点行以 `active` 标出（`aria-activedescendant` 模式），只在树是键盘带来的焦点（`:focus-visible`）时画 1.5px 的内嵌焦点线，鼠标点行不画。选中不描边，按所在的树有没有焦点（`:focus-within`）分两种：有焦点是强调色浅底与强调色文字，没有是比悬停深一档的灰底与普通字色；悬停与选中的底色带圆角。

展开的活页夹（`paper`）连同里面的行画成一张浮起的纸：每一行各画一段（`data-paper` 是 `first`、`middle`、`last`、`only`），拼起来四角圆；活页夹那一行行尾写有几章，里面的文件名比它小一号。纸上悬停与选中的底色缩在纸里。

## 布局

单行，高度由 `height` 给定（与虚拟列表的行高同一个值，能装下 `Input` 的 `sm`；编辑时行高不变）：缩进、展开箭头（16px，不可展开时占位）、图标（16px）、标签（可收缩、截断）、副标题（更弱、先截断）、行尾的状态图标（靠右、不收缩）。完整路径经 `title` 提示；`aria-description` 是路径加状态与标记的文字。`390×844` 下标签先截断，状态图标保持可见。

缩进参考线：第 1 层到本行上一层各一条 1px 竖线，画在那一层展开箭头的中线（左内边距 8px 加 12px × 层号再加 8px）；根的子项不画。`guideActive` 那一层加深。缩进与线的位置取 `@notnotype/nb-tree` 的 `rowIndent`、`levelX`，与共用树的插入线同一套几何。线带 `data-tree-guide`（拖动时不随行淡化），显隐由共用树根上的变量 `--tree-guide-opacity` 决定（`ExplorerTree` 按设置给档位）；展开箭头带 `data-tree-twisty`，停留展开计时里由共用树转它。

## 数据

```ts
type Props = {
    /** 行数据：`web/tree/rows.ts` 的投影结果。 */
    row: Row;
    /** DOM id：树用它作 `aria-activedescendant` 的目标。 */
    domId: string;
    selected: boolean;
    /** 键盘焦点所在且树拥有焦点：树是键盘带来的焦点时画内嵌焦点线。 */
    active: boolean;
    /** 行高（px）。 */
    height: number;
    /** 项目根的标题（作品的显示名）；没有绑定项目时不给，显示“项目”。 */
    projectTitle?: string | null;
    /** 内联输入：名字、已换成文字的错误、是否在提交；默认 null（不在编辑）。新建的输入行与改名的资源行才会给。 */
    edit?: {name: string; error: string | null; busy: boolean} | null;
    /** 设置“隐藏 Markdown 扩展名”：没有展示名的 `.md` 文件不显示 `.md`；默认 false。改名框里仍是完整名字。 */
    hideMarkdownExtension?: boolean;
    /** 要加深的那一层参考线；默认 null。 */
    guideActive?: number | null;
    /** 根行在全部根里的位置（从 1 开始）与根的个数，给 `aria-posinset`、`aria-setsize`；默认 null（按 1/1）。 */
    rootPosition?: {index: number; count: number} | null;
    /** 在活页夹那张纸上的位置与章数（只有活页夹自己那一行有章数）；默认 null，不在纸上。 */
    paper?: {first: boolean; last: boolean; chapters: number | null} | null;
    /** 会话行的相对时间按它算；默认不写时间。 */
    now?: number;
};

type Emits = {
    /** 按下行：`part` 是展开箭头或行本身；修饰键由事件带出。 */
    (event: "press", mouse: MouseEvent, part: "twisty" | "row"): void;
    /** 双击：以常驻方式打开。 */
    (event: "activate"): void;
    (event: "context", mouse: MouseEvent): void;
    /** 读取失败的目录行点了行尾的错误按钮：重新列出。 */
    (event: "retry"): void;
    /** 内联输入的内容变了。 */
    (event: "edit-input", name: string): void;
    /** Enter（输入法组字中的不算）或输入框失去焦点：提交。 */
    (event: "edit-commit"): void;
    /** Escape：取消；这个按键不再冒泡到树。 */
    (event: "edit-cancel"): void;
};
```

- 资源行与根行是 `role="treeitem"`，带 `aria-level`、`aria-setsize`、`aria-posinset`、`aria-selected`，可展开的带 `aria-expanded`；状态图标是带可访问名称的 `img`，错误按钮的名称是按失败码取的原因加“点击重试”（原文放不下，由树模型记诊断），`tabindex="-1"`（键盘用 `nbook.files.retry-list`）。
- 内联输入出现时获得焦点（新建的输入行挂上时、资源行换成改名输入时），改名时选中扩展名之前的部分；提交中输入框只读而不禁用，焦点留在框里，出错后可以接着改；输入行铺选中底色，输入框收在行里（22px 高、6px 圆角、1px 焦点色描边、没有外扩光环）；错误以不占行布局的浮动提示贴在输入框下沿、左右与它对齐（浅危险色底、危险色字与边框，`role="alert"`），并经 `aria-describedby` 关联到输入框，输入框描边同时换成危险色。新建的输入行是 `role="none"`，改名的行仍是 `treeitem` 并保留同层位置、总数、展开状态与路径描述。输入框有可访问名称（“新文件的名字”“新文件夹的名字”“重命名 {名字}”），当前值另由输入框读出。
- 没有 slots、expose；attrs 落在根元素上。

## 隐藏通道理由

- `state:local`：内联输入框的元素引用，只用来在输入行挂上或资源行换成改名输入时把焦点放进去、选中扩展名之前的部分；不保存业务状态。
- `state:inject`：经 `useText()` 取宿主注入的翻译端口，根的名字、状态图标的说明与输入框的可访问名称等文字都在本插件的目录（命名空间 `nbook.explorer`，`../../locales/`）；语言随端口切换，不重新挂载，组件没有语言属性。没有宿主注入时得到 nb-ui 的缺省端口，那里没有本插件的目录，只显示键名，所以测试与 Lab 场景要注入登记了本插件与文件服务（`nbook.files`，失败原因用它）目录的宿主引擎端口。

## 不支持

除内联输入外不处理键盘与焦点（归树）；不画拖动反馈（归树）；不显示清单里的自定义图标；空的真实目录不画任何东西（展开后下面没有行），只有空的虚拟根画一行淡字。
