---
标签: [state:inject]
别名: ["阅读器工具栏", "阅读器顶栏底栏", "Reader Chrome"]
---

# ReaderChrome

阅读器的工具栏：桌面是一条悬浮顶栏，手机是沉浸式的悬浮上下两栏。它只管“栏”本身的画法与显隐，不管栏收起后正文区里留下的读数（手机滚动模式的 2px 进度线、分页模式的右下页码是阅读舞台画的），也不管各入口弹出的面板（目录、进度、设置、评论由宿主放进 `Popover`、`Drawer` 或并栏里）。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14。

## 布局

- 桌面：顶栏高 48px，绝对定位在舞台顶端，悬浮在正文上方、不推动正文。左边是返回按钮（写书名）、分隔线与章名，右边依次是目录、进度、评论（带总数）、外观、Aa、听书。滚动模式下 `showScrollProgress` 为真时，顶栏底边有一条 2px 的进度线（`Progress` 的 `xs` 发丝档）。窄到放不下时章名先截断。
- 手机：顶栏悬浮在上方，左返回、中章名、右评论（带总数）；底栏悬浮在下方，固定五个等分入口：目录、进度、外观、Aa、听书。两栏都贴着安全区，按钮都是 nb-ui 的触控档（`touch`，定值 44px），底栏高 60px 加安全区。
- 栏收起时向外平移并淡出，不改变正文位置。

## 交互

- 每个入口点击只发出对应事件，面板的开合由宿主决定；`tocOpen`、`progressOpen`、`commentsOpen`、`settingsOpen` 只驱动 `aria-expanded` 与激活色。
- 宿主没有评论能力时（例如作者以读者视角预览）给 `showComments=false`，评论入口整个不画，不是灰显。
- 外观按钮循环切换主题（跟随、浅色、深色）由宿主接住 `cycle-theme` 处理，提示里写当前外观。
- 听书入口在 `listenMode="reserved"` 时灰显、不可点，提示“听书即将上线”；`"demo"` 时可点，发出 `toggle-listen`。
- 栏隐藏时（`topVisible` 或 `bottomVisible` 为假）同时写 `aria-hidden` 与 `inert`，读屏与键盘焦点都进不去；显隐不主动移动焦点。
- 过渡只动 `transform` 与 `opacity`；`prefers-reduced-motion` 下缩成淡入淡出。`animated` 为假时不过渡（宿主在首帧关掉）。

## 数据

```ts
type ReaderChromeProps = {
    /** 桌面单顶栏还是手机上下双栏；必填 */
    isMobile: boolean;
    /** 顶栏、手机底栏是否可见，各自控制 aria-hidden 与 inert；必填 */
    topVisible: boolean;
    bottomVisible: boolean;
    /** 是否过渡；默认 true */
    animated?: boolean;
    /** 桌面返回按钮上的书名、章名；必填 */
    bookTitle: string;
    chapterTitle: string;
    /** 评论按钮上的总评论数；必填 */
    commentCount: number;
    /** 宿主有没有评论能力；false 时桌面与手机的评论入口都不画；默认 true */
    showComments?: boolean;
    /** 桌面滚动模式的顶栏进度线与它的百分比（0 到 100）；默认 false、0 */
    showScrollProgress?: boolean;
    scrollProgress?: number;
    /** 当前外观，决定外观按钮的图标与提示；必填 */
    theme: "follow" | "light" | "dark";
    /** 听书入口形态：reserved 灰显，demo 可点；必填 */
    listenMode: "reserved" | "demo";
    listenOpen: boolean;
    /** 各面板是否展开；默认 false */
    tocOpen?: boolean;
    progressOpen?: boolean;
    commentsOpen?: boolean;
    settingsOpen?: boolean;
};

type ReaderChromeEmits = {
    (event: "back" | "toggle-toc" | "toggle-progress" | "cycle-theme" | "toggle-settings" | "toggle-comments" | "toggle-listen"): void;
};

type ReaderChromeSlots = {
    /** 桌面的进度入口；宿主用它把入口包进自己的 Popover 触发器 */
    "desktop-progress"?: () => unknown;
    /** 桌面的 Aa 入口；同上 */
    "desktop-settings"?: () => unknown;
};
```

按钮与栏上带 `data-reader-action`（`back`、`toc`、`progress`、`settings`、`comments`、`listen`、`theme`），栏根带 `data-bar-visible`（`true`、`false`），供 e2e 取点。组件有两个根节点（顶栏与手机底栏），不透传 attrs；没有 expose。

## 状态

默认是栏全部可见；隐藏态见上；听书入口灰显见上。没有加载、出错、空数据状态。

## 不支持

- 不画面板内容，不管栏什么时候收起（点击与滚动的判定在核心的 `resolveTap`，由宿主接）。
- 不把外观写回站点：只发出 `cycle-theme`。
- 手机听书条不在这里（见 [`ReaderListenBar`](ReaderListenBar.md)）。

## 注意事项

- 宿主要给栏的父元素 `position: relative`（栏绝对定位）。
- 手机顶栏高度含 `env(safe-area-inset-top)`，宿主的视口要带 `viewport-fit=cover` 才有安全区。
- 进度线用 nb-ui `Progress` 的最细档（6px），外面套 2px 的裁切框；nb-ui 有了发丝档后换掉。
