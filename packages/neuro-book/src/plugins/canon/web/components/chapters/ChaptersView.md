---
标签: [state:local, state:inject, env:timer]
别名: ["章节目录", "目录", "Chapters Outline"]
---

# ChaptersView

写作景左栏的“目录”：给写小说的人看的书卷目录，一卷一卷、一章一章列出来，点一章打开正文。它只有卷与章，不混入设定，不出现文件名、扩展名与编号补零。它是受控的领域视图：章表、卷、折叠、各章字数、各章微摘与当前编辑的章都由宿主给，它只把作者的点击与按键翻成事件，不读世界也不读文件。

## 布局与交互

撑满父容器（视图声明 `layout: "fill"`，外壳不替它滚），自上而下：

- **头**：左边“目录”与“N 章”，右边两枚图标按钮：微摘开关、查找。面板头给了位置（`headSlots`）时送进那一行，没有时画在自己顶上，两处不同时有。
- **查找**：点查找按钮滑出一行搜索框并得到焦点；按章名的字或“第几章”的数字筛，命中的章所在的卷一律展开，作者自己收起的状态不变。Enter 打开第一个命中的章，Escape 或再点按钮收起并清空，焦点回到目录。没有命中时写“没有对得上‘…’的章”。
- **卷头**：展开箭头、卷名、右边“N 章 · N 字”，下面一条 2 像素的微线，长度是这一卷里有正文的章占全部章的比例（真实数据，不是目标）。字数要等这一卷每一章都读到才写，没读完或一个字都没有时只写章数。当前章所在的卷，卷名加重、微线用强调色。
- **章行**：进度微标、全书序号、章名（过长截断，没有标题时写“第 N 章”）、行尾字数。行尾没有正文时写“细纲”（安排了拍）或“未写”。
- **进度微标**：实心小点是有正文、安排的拍都写到了（或没有安排拍）；半满是有正文、还有拍没写进去；虚线圈是没有正文。形状不同，不只靠颜色分；带可访问名称。
- **微摘**：章行的第二行“已写/全部 拍”与各拍的一句话，一行截断。当前章总是显示；开了微摘开关时每一章都显示。没有安排拍的章没有这一行。
- **当前章**：编辑区正在编辑的那一章，浅强调底、强调色文字、章名加重；整行四角都是圆角，不画左缘竖线。
- **底栏**：全书字数、今日净增字数，右端“定位当前章”。全书字数等每一章都读到才写；今日字数是全部作品今天的净增，悬停说明写着，统计插件没启用时不写。
- **定位**：展开当前章所在的卷、关掉查找、把当前章滚到中间并把焦点交给它。没有正在编辑的章时不可用。
- **断开**：世界断开时底部边缘叠一条“世界已断开”与“重试”，不占文档流。

键盘：目录是一个 Tab 停靠点，方向键、Home、End、翻页只移动焦点；Enter、Space 在章上打开，在卷上展开或收起；右方向键展开、左方向键收起卷（已收起时跳回上级卷）。没有当前章时从第一行开始。

动效：卷的展开收起与微摘的出现消失按 `nb-ui-expand`（`grid-template-rows`），箭头按 `--motion-move`，微线长度按 `--motion-layout`，行底色按 `--motion-fast`；系统减少动态效果时为 0。

宽 390 像素时结构不变，章名截断，序号与字数保留。

## 数据

`OutlineNode` 是卷或章，由 `chapters-outline.ts` 的 `buildOutline` 算。`WordCount` 见 `chapter-words.ts`；`ChapterDigest` 见 `canon/shared/contracts.ts`。

```ts
type ChaptersViewProps = {
    /** loading：目录还没读到；ready：有章；empty：读到了但一章都没有；failed：没读到、也没有旧的可显示。必填。 */
    status: "loading" | "ready" | "empty" | "failed";
    outline: readonly OutlineNode[];
    /** 收起的卷的键；其余都展开。必填、受控。 */
    collapsed: readonly string[];
    /** 各章字数，键是章 id；没有这一项是还没读。 */
    counts: Readonly<Record<string, WordCount>>;
    /** 各章微摘，键是章 id；剧情插件没启用时是空的。默认 {}。 */
    digests?: Readonly<Record<string, ChapterDigest>>;
    /** 每一章都带微摘；默认 false，只有当前章带。受控。 */
    outlined?: boolean;
    /** 当前编辑的章 id；默认 null。 */
    active?: string | null;
    /** 今天的净增字数，可以是负的；null 不写。默认 null。 */
    todayAdded?: number | null;
    disconnected?: boolean;
    /** 面板头给的位置；没有时头画在自己里面。 */
    headSlots?: {readonly title: HTMLElement; readonly end: HTMLElement} | null;
};

type ChaptersViewEmits = {
    (event: "open", chapter: string): void;
    (event: "update:collapsed", value: string[]): void;
    (event: "update:outlined", value: boolean): void;
    /** 点了“重试”（读取失败时，或断开时的提示上）。 */
    (event: "retry"): void;
};
```

没有插槽与 expose；未声明的 attrs 落在根 `div` 上。一层一层的行由内部组件 `ChaptersBranch` 画，它只从这里注入数据，不单独使用。

## 状态

- 加载中：根上 `aria-busy`；延迟 200ms 才出现一圈转动的图标、“读取中…”与几条微光占位行。
- 某章字数还没读到：行尾一条微光小条；读不出来写“—”，悬停写原因。
- 空数据：一句“这本书还没有章节”。
- 读取失败：`role="alert"`，写“章节目录没有读出来”、下一步与“重试”按钮。
- 禁用、只读：本组件没有这些状态。

## 不支持

- 拖动排序、重命名、新建章与卷、右键菜单、多选。
- 未保存的字数：字数是磁盘上文件的。
- 写作目标、剩余字数、写稿速度：作品里没有这些数据，不推算。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口；测试与 Lab 场景要注入登记了本插件目录的端口，否则只显示键名。
- `state:local`：键盘焦点所在的行、查找框开没开与查找的字。
- `env:timer`：加载指示的延迟出现与最短停留（nb-ui 的 `useDelayedVisibility`），卸载时清掉。
