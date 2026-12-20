---
标签: []
别名: ["标签条", "Tab Bar"]
---

# EditorTabBar

编辑组的标签条（受控，[`workbench/editor.md`](../../../../../../../docs/specs/workbench/editor.md) 输出 53、54、56、58、59、75 到 77）：怎么摆、键盘与动效在 nb-workbench-layout，缺省是固定一行的 [`TabStack`](../../../../../../nb-workbench-layout/src/vue/TabStack.md)，打开多行时是 [`TabStrip`](../../../../../../nb-workbench-layout/src/vue/TabStrip.md) 的折行分区；这里是标签里的内容，以及多行时的纸样。活动标签是与正文同色的一张纸，活动组里它的名字加粗；不是活动组时不加粗、文字降为次级色，不画彩色的上边框或侧边条。每个标签依次是 16px 图标（文件标签是共享的 [`FileIcon`](../../../../ui/file-icons/FileIcon.md)，页面标签是页面给的 lucide 图标，次级色、活动时强调色）、14px 名字（preview 淡一档，不用中文斜体，过长截断，悬停提示完整地址）、同名提示（12px 次级色）与状态位；固定与未保存另有读屏文字。

## 数据

```ts
type TabItem = {
    id: string;
    label: string;
    /** 悬停提示：完整地址。 */
    title: string;
    preview: boolean;
    dirty: boolean;
    active: boolean;
    pinned: boolean;
    /** 文件图标；页面标签为 null。 */
    icon: CatppuccinIcon | null;
    /** 页面标签的图标：lucide 的类名；文件标签不给。与 icon 至多给一个。 */
    iconClass?: string | null;
    /** 同名提示（`…/notes`、根名或编辑器名，宿主按 `web/tab-hints.ts` 算好）；不同名为 null。 */
    hint: string | null;
};

type Props = {
    tabs: ReadonlyArray<TabItem>;
    /** tablist 的可访问名称。 */
    label: string;
    /** 关闭按钮的可访问名称（参数是标签名）。 */
    closeLabel: (label: string) => string;
    /** 固定标签图钉按钮的可访问名称。 */
    unpinLabel: (label: string) => string;
    /** 未保存标记的读屏文字。 */
    unsavedLabel: string;
    /** 固定标签的读屏文字。 */
    pinnedLabel: string;
    /** 正被实时布局拖着、还在标签条里的标签（标签键）：留着盒子、看不见，别的标签滑开。 */
    draggingTab?: string | null;
    /** 一摞收起来的标签的名称：哪一侧、几张；`rest` 是只露面一张时的那一摞。 */
    pileLabel: (side: "before" | "after" | "rest", count: number) => string;
    /** 多行（设置 `wrapTabs`）；缺省 false。 */
    wrap?: boolean;
    /** 这一组是活动组；缺省 true。 */
    groupActive?: boolean;
};

type Emits = {
    activate: [id: string];
    /** 双击：preview 转正。 */
    keep: [id: string];
    close: [id: string];
    /** 点固定标签的图钉：取消固定。 */
    unpin: [id: string];
    /** Alt+←/→：同一类标签（固定或普通）里移动一位。 */
    move: [id: string, delta: -1 | 1];
    /** 右键、Shift+F10 或菜单键：在视口坐标打开这个标签的菜单（键盘打开时取标签的左下角）。 */
    menu: [id: string, x: number, y: number];
    /** 全部标签按全名摆要多宽（像素），见 `TabStack`；多行时不给。 */
    wants: [width: number];
};
```

## 布局

- **一行**（缺省）：固定一行 40px，不滚动、不折行；固定标签一直露在最前。放不下时先让没选中的收窄，再把没选中的固定标签缩到名字开头加图钉（不画文件图标与同名提示，写不完的在末尾淡出），再把离选中最远的普通标签收进左右两摞，见 `TabStack`。
- **多行**（`wrap`）：固定标签单独占第一行，这一行不换行、放不下时在行内横向滚动；普通标签放不下时换行，没有左右两摞。标签最宽 224px，每行 33px，上面留 7px，至多 3 行，再多在标签区里纵向滚动；组矮时由组头收到至少一行（见 `EditorGroupHead`）。没选中的纸往右多伸 10px、压在下一张下面，选中的那张底边两脚反圆角；纸色、圆角、行首行尾的 20px 与叠页相同，名字按加粗后的宽度占位。活动标签换了或换了摆法时滚到完整可见（只动标签区自己的滚动）。
- **现场切换**：两种摆法是两个组件，换的时候整条重画、没有过渡；焦点原来在哪个标签上，换完还在那个标签上，在别处时不抢。

## 状态位

24px 一格，叠在同一格里，换来换去不改变标签宽度：固定标签是图钉（点它取消固定；未保存时平时是圆点，活动、悬停或聚焦时换回图钉）；普通标签未保存时是圆点，活动、悬停或键盘聚焦的标签上换成关闭按钮，其余标签上关闭按钮隐藏但占位。不能悬停的设备上一直显示关闭按钮。状态位的按钮不进 Tab 顺序。

过渡：圆点出现与消失从中心长出、缩回（`opacity` 用 `--motion-fast`，`transform` 用 `--motion-move`，都配 `--ease-layout`）；圆点与关闭、图钉互换只淡入淡出（`--motion-fast`）。标签的增减、换序与选中的那张抽上来在 `TabStack` 里；多行时新标签淡入、换序与补位滑过去（换了行的直接到位）、选中的那张从旧标签滑到同一行的新标签，在 `TabStrip` 里，悬停时纸顶抬高 2px（`--motion-base` 与 `--motion-move` 取短的）。文字色跟着淡（`--motion-fast`）。减弱动效时圆点只淡入淡出。

## 交互

`role="tablist"`，标签是 `role="tab"` 的按钮，只有活动标签在 Tab 顺序里（roving tabindex）。←/→ 换到相邻标签（循环）并激活，收在摞里的也走得到；多行时 ↑/↓ 换到上一行或下一行水平位置最近的标签（按此刻的几何算）；Home/End 到首末，Delete 关闭当前标签，Alt+←/→ 移动；中键点击关闭；右键、Shift+F10 与菜单键交出 `menu`。右键不把焦点给标签（右键按下时不聚焦），所以不让这一组成为活动组。标签按钮填满标签的高度，焦点画成标签里面的一圈内嵌焦点线；状态位的按钮同样。

没有自己的状态。
