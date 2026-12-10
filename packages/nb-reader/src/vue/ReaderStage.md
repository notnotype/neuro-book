---
标签: [state:local, state:inject, env:timer, env:global]
别名: ["阅读舞台", "阅读器舞台", "Reader Stage"]
---

# ReaderStage

阅读器的舞台：纸面、章扉、块排成的正文、段评气泡轨道，以及连续滚动、单页分页、双页对开三种阅读方式。只经 props 与事件通信，不认识路由、接口与站点，也不画顶底栏与抽屉（栏是 [`ReaderChrome`](ReaderChrome.md)，抽屉与并栏由宿主或外壳放）。分页按块的真实高度装页，整块不切半，超高块独占一页在页内滚动。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14。

内部拆成 `stage/` 下的子组件（纸面、章扉、块列表、滚动体、分页体、对开与单页纸、边缘箭头、手机读数、测量层、空态、骨架）与三个组合函数（测量与分页、滚动与进度、指针接线）。本文件管对外合同，各内部零件的说明在各自同名 `.md` 里。

## 布局

- 桌面：纸面宽 960（对开 1260），正文列宽取偏好的 640、700 或 760；纸面水平内边距按包含块宽度动态扣，所以宿主给舞台右内边距让出评论抽屉位置时，正文列宽不变、只平移。舞台顶部留出 `--nbr-bar-h`（宿主或外壳设，缺省 48px）给悬浮顶栏。
- 手机（`isMobile`）：纸面铺满、无边线与圆角，不留顶栏高度，正文左对齐，气泡轨道 28px（桌面 44px）。
- 栏收起时手机在正文区留极简读数：滚动模式贴底 2px 进度线，分页模式右下角页码；栏展开时淡出。桌面分页另有左右边缘翻页箭头（移入边缘或聚焦时淡入）与底部页码行。
- 阅读方式 `effectiveMode` 由宿主按视口与抽屉降级后给：`scroll`、`paged-single`、`paged-spread`。

## 交互

- 点击经核心的 `resolveTap` 判定，优先级是选区 > 气泡与链接 > 热区：选区存在时点一下只取消选区；点气泡、链接、按钮由元素自己处理；点正文空白在滚动与桌面分页只切栏，手机分页左右三分之一翻页、中间切栏。判定结果以 `tap` 发出；翻页类结果舞台已自己执行。
- 触摸滑动（分页模式）经 `resolveSwipe` 翻页或收栏，滑动后吞掉紧随的 `click`。鼠标拖动是选字，不翻页。
- 在首页再往前、末页再往后会发出 `prev-chapter`、`next-chapter`，不会在没有对应章时发出。
- 点链接发出 `link-click`，不跳转。
- 滚动模式章末依次是作者的话、上一章与下一章按钮、宿主的 `chapter-end` 插槽；分页模式末页底部是作者的话、本章评论（带条数；没有评论能力、即不传 `paragraphCommentCounts` 时不画）、下一章，双页对开在没有页的叶上画“本章完”与同样的收尾：奇数页时是最后一对的右叶，偶数页时末尾多一个章末对（左叶收尾、右叶空白纸），所以奇偶页数下章末都有收尾。
- 章末对不算正文页：`data-page-count`、页码读数的总数、`page-change` 的页下标与 `progress` 都不含它，停在它上面时页下标与进度按最后一对正文上报，阅读位置仍是那一对的块；从它往回翻回到最后一对正文，在它上面再往后发出 `next-chapter`；进度条与 `jumpToPage`、`jumpToLastPage` 只落到正文页。
- 单页的收尾区高度会量出来交给分页，给末页留位置：末页块装得太满时最后一块挪到新页，仍装不下则页内滚动，收尾区不被裁；对开的收尾区在没有块的“本章完”页上，不用留。
- 键盘与手势之外的命令走 expose，见数据一节。

## 数据

```ts
type ReaderStageProps = {
    source: ReaderSource;                 // 现在只有 { kind: "blocks" }；其它 kind 画“暂不支持”空态
    chapter: ReaderChapterMeta | null;    // null 画“章节不存在”空态
    prefs: ReaderPrefs;
    effectiveMode: ReadingMode;           // 经降级后的实际阅读方式；必填
    isMobile: boolean;                    // 窄屏沉浸布局；必填
    barsOpen: boolean;                    // 悬浮栏是否展开，影响点击判定与手机读数的显隐；必填
    loading?: boolean;                    // 默认 false；画骨架
    animated?: boolean;                   // 默认 true；容器让位过渡，首帧宿主先给 false 免闪
    chapterTransitionKey?: number;        // 默认 0；递增即切章：归顶、重新装页、纸面淡入
    activeParagraphKey?: string | null;   // 默认 null；打开段评的块淡底高亮
    /**
     * 各段落键的评论条数。不传表示宿主没有评论能力（例如作者以读者视角预览），不画任何气泡；
     * 传空对象表示有评论能力但暂时都是 0，可评论的块在鼠标移入时显示“发表段评”入口。
     */
    paragraphCommentCounts?: Readonly<Record<string, number>>;
    chapterCommentCount?: number;         // 默认 0；分页末页“本章评论”的条数
    gestureConfig?: ReaderGestureConfig;  // 默认 DEFAULT_GESTURE_CONFIG
    initialBlockIndex?: number;           // 默认 0；内容首次就绪时定位到的块序号（滚动与分页都生效，换章不再用）
    missingTitle?: string;                // 章节不存在空态的文字；缺省用目录里的默认文字
    missingDescription?: string;
};

type ReaderStageEmits = {
    tap: [action: TapAction];
    "page-change": [payload: ReaderPageChangePayload];   // 装完页或翻页后上报：页下标、总页数、是否对开、首块、本页是否超高、非末页页尾剩余空白的最大值
    progress: [payload: ReaderProgressPayload];          // 滚动、翻页、跳转后上报章内进度 0 到 100 与首个可见块
    "open-paragraph-comments": [paragraphKey: string];
    "open-chapter-comments": [];
    "prev-chapter": [];
    "next-chapter": [];
    "scroll-start": [];                                  // 手机栏打开时用户开始纵向滚动
    "link-click": [payload: {href: string; text: string}];
    "back-from-missing": [];                             // 空态里的返回按钮
};

type ReaderStageSlots = {
    "chapter-end"?: () => unknown;   // 滚动模式章末导航下方；宿主放章评列表，不给就不画这一区
};

type ReaderStageExpose = {
    goPrevPage(): void;                      // 分页：上一页，首页时发 prev-chapter；滚动模式无效
    goNextPage(): void;
    jumpToPage(pageIndex: number): void;     // 页下标从 0 起，对开按左页对齐
    jumpToLastPage(): void;                  // 分页：落在末页（对开为最后一对正文的左页），装页未完成时等装完；滚动模式无效
    jumpToBlock(blockIndex: number): void;
    jumpToProgress(percent: number): void;   // 0 到 100
    scrollByStep(direction: "up" | "down"): void;   // 滚动模式整屏的 82%
    resetToTop(): void;
    getPageMetricsSnapshot(): {pages: readonly ReaderPageSheet[]; currentPageIndex: number; maxRemainingHeightPx: number};
};
```

attrs 落在根 `div`，宿主常用它给 `padding-right`（并栏抽屉让位）与样式。

排版参数不经 props 单独传，由舞台把偏好换成 CSS 变量设在根上：`--nb-reader-font-size`、`--nb-reader-line-height`、`--nb-reader-para-spacing`、`--nb-reader-font-family`、`--nb-reader-strong-weight`、`--nb-reader-text-align`（[`ReaderBlockHtml`](ReaderBlockHtml.md) 读它们），以及 `--nbr-measure`（正文列宽）。

字体偏好三选：宋体（`"Noto Serif SC"`）、楷体（`"LXGW WenKai GB Screen"`，后接各平台自带的楷体）、黑体（`--font-ui`），宋体与楷体的末位都是 `--font-display`。前两个族名由宿主引入的 `@notnotype/nb-reader/fonts.css`（上游的 `@font-face`，按 unicode-range 切片、`font-display: swap`）声明；宿主没引或字体片没到时逐级回退到系统字体，字体到位后由 `loadingdone` 触发重排。楷体只有常规字重：舞台根上设 `font-synthesis-weight: none`，加粗处的字重取 400，不合成粗体；宋体加粗取真 700。引入 `fonts.css` 的位置必须是阅读视图的懒加载块，不进宿主入口。

## 可观察的状态

根上的属性，供测试与 e2e 读：

| 属性 | 值 |
|---|---|
| `data-reader-stage` | 恒有 |
| `data-stage-mode` | `scroll`、`paged-single`、`paged-spread` |
| `data-reader-theme` | 偏好里的主题：`follow`、`light`、`dark` |
| `data-current-page`、`data-page-count` | 分页且有内容时，当前页（从 1 起，对开是左页）与总页数；只反映装完的一轮 |
| `data-measure-state` | 分页且有内容时，`measuring`（还没装完第一轮或正在重排）或 `ready` |
| `data-measure-version` | 每装完一轮页加一 |
| `data-page-overflow`、`data-max-remaining-px` | 当前页是否单块超高、非末页页尾剩余空白最大值 |

内部元素：`data-reader-prose`（正文列）、`data-reader-measure-layer`（离屏测量层）、`data-reader-state`（`loading`、`missing`、`unsupported`）、`data-reader-comment-bubble` 与 `data-para-bubble="<段落键>"`（气泡）、`data-reader-leaf`（分页的叶）、`data-paged-chapter-comments`（本章评论按钮）、`data-folio-style`（章扉）。

## 状态

- 加载中：同一张纸里画与正文同列宽的骨架，`role="status"`，读屏读“正在加载章节”。
- 章节不存在、内容来源不支持：居中空态加一个返回按钮，发出 `back-from-missing`。
- 分页的第一轮装页完成前，纸面只有章扉，页数为 1；这段时间翻页与跳转不丢，排队到装完再执行。
- 段评显示关闭（偏好 `showParagraphComments` 为假）时气泡轨道仍占宽，只隐藏。
- 切章只做透明度过渡；分页翻页沿翻页方向平移 16px 并淡入淡出（只动 `transform` 与 `opacity`），减弱动效偏好下只淡入淡出。

## 分页与重排

- 用不可见的测量层按目标列宽量出每块的真实高度，再交核心的 `paginateBlocks` 装页。长章不会一次性测完：测量层同一时刻只挂一小批块，每批读完高度就让出一帧，批的大小按上一批的耗时调整，所以上千块的章也不卡住翻页键与滚动。
- 块高只取决于列宽与排版参数，缓存起来：只变高度（窗口高度、评论抽屉开合）时直接重新装页，不再量。字体加载完成、字号行距段距、字体族、章扉版式、阅读方式与手机桌面切换会重新量。
- 重排时按阅读位置（首个可见块，段落键优先）找回页；滚动模式同理按块对齐。重排不增加翻页序号，所以字体加载完成后纸面不闪空白帧。

## 颜色与明暗

方言块里作者指定的颜色用 `light-dark()` 选值，所以纸面必须带与它明暗一致的 `color-scheme`：偏好为浅色或深色时舞台根设成对应值；选“跟随”时沿用宿主主题给的 `--color-scheme`，没给就跟系统。

## 不支持

- 不做仿真翻页、亮度、音量键翻页；不做 HTML、EPUB、MDX 来源。
- 不持久化阅读位置与偏好：位置经 `progress`、`page-change` 上报，存储由外壳或宿主做。
- 不处理键盘：键位判定在核心的 `resolveReaderKeyCommand`，由外壳接线后调用 expose 的命令。

## 注意事项

- 舞台需要一个有确定高度的父容器（`height: 100%`、不可被内容撑高），滚动与分页都靠它。
- 双页对开要求宿主在容器够宽、抽屉关着时才给 `effectiveMode="paged-spread"`；舞台按给定值画，不自己判断。
- 根不是 `main`：宿主页根才是 `main`，嵌套 `main` 不合规。

## 隐藏通道理由

- `state:inject`：翻译端口，由外壳或宿主提供，缺省时用缺省端口。
- `env:timer`：分页的重排按帧合并（`requestAnimationFrame`），分批测量在批与批之间让出一帧；点击吞掉紧随滑动的 `click` 用一个 360ms 的定时器。这些都是舞台自己的内部节奏，宿主无从代做。
- `env:global`：监听 `document.fonts` 的 `loadingdone`，字体加载完成后重排；卸载时移除。宿主不知道字体何时到位。
- 另外用了 `ResizeObserver`（观察舞台尺寸）与 `window.getSelection`（点击判定要看选区），都不在能力标签清单里。
