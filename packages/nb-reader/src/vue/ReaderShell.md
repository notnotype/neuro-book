---
标签: [state:local, state:inject, env:timer, env:global]
别名: ["阅读器外壳", "阅读页装配", "Reader Shell"]
---

# ReaderShell

阅读器的装配外壳：把工具栏（[`ReaderChrome`](ReaderChrome.md)）、舞台（[`ReaderStage`](ReaderStage.md)）、目录、进度、设置与评论面板、听书迷你条、“回到刚才的位置”和键盘接成一个完整的阅读页。小说站与应用的作者预览共用它，宿主只给数据与插槽，不再各写一遍编排。外壳不认识路由、接口与站点：阅读位置、换章、主题、评论取数都经事件交回宿主。行为合同见 [`site.novels`](../../../../docs/specs/site/novels.md) 输出 14。

根元素是 `main`：阅读页不在站点的通用布局里，宿主不要再包一层 `main`。外壳填满父元素（`width/height: 100%`），父元素要给定高度。

内部零件在 `shell/` 下：评论面板的范围切换与内容容器（各有同名 `.md`），以及版式判断、位置节流、回位锚点、键盘四个组合函数。本文件管对外合同。

## 布局

- 容器宽度 720 以下是手机：顶栏与底栏悬浮在正文上，默认收起，点正文空白切换；手机上的目录、进度、设置、评论都是底部抽屉。看的是外壳自己的宽度，不是视口，所以能嵌在 Lab 画布或应用面板里。
- 桌面：顶栏常驻。目录是右侧抽屉，进度与设置是顶栏上的浮层，评论是并栏：与正文并排、宽 380，正文列宽不变、只平移。
- 双页对开要容器至少 1160 宽，评论并栏开着时也放不下，两种情况都降成单页，并栏关上后恢复。设置里的“对开”选项在放不下时灰显。
- 首帧不播过渡：挂载后两帧才开栏与并栏的动画，免得进页面时先滑一下。

## 交互

- 栏与面板：目录、进度、设置、评论同时只开一个。手机上开进度或设置时栏保持展开；点正文空白或开始滚动会收栏，但有面板开着时不收。收栏同时收掉栏上的进度、设置浮层。
- 评论：给了 `comments` 插槽并且 `commentsEnabled` 不为 false 才有评论能力，此时画顶栏评论入口、段评气泡、分页末页的本章评论与并栏或抽屉。没有评论能力时这些一个都不画，不是灰显。打开评论面板或在面板里切范围时发出 `open-comments`，宿主据此取数。
- 并栏的内容在第一次打开后才挂上，之后一直留着，所以收起时内容不会先于滑出动画消失，读者没发出的草稿也不丢；收起的滑出动画里面板仍显示收起前的范围（段评不会先变成章评）。
- 并栏开合时正文右内边距在滚动模式有过渡，分页模式瞬时切换（过渡期间正文列宽每帧都变，会逐帧重新装页）。
- 外观：顶栏的外观按钮循环“跟随、浅色、深色”，设置里的改动同样发出 `theme-change`。宿主给了 `theme` 就以它为准：外观不读写偏好存档里的 `theme`，挂载时也不发 `theme-change`，站点外观是唯一来源。没给 `theme` 时外观存在偏好里，挂载时不是“跟随”就发一次（没有宿主外观可对的场合）。偏好只经 `prefsStore` 读写，外壳不碰 `localStorage`；`prefsStore` 带 `subscribe` 时，存档被宿主在外面改写后外壳会重读，没有时不会感知。
- 换章：目录里选章发出 `select-chapter`；边缘翻页、快捷键与进度面板的上一章下一章发出 `navigate-chapter`，只在有对应章时发出。宿主换了 `chapter` 与 `source` 之后外壳让舞台归顶、重新装页；分页模式下往前翻到上一章（`direction` 为 `prev`）时落在那一章的末页，其余换章落章首。
- 回到刚才的位置：目录换章、进度面板的上一章下一章、拖进度条前记下当前位置，悬浮一个按钮（进度面板开着时让位给面板里的那一个），15 秒后过期。拖进度是一串连续变化，只在第一下记位置。回到另一章时先发出 `select-chapter`，等那一章有内容再定位；阅读方式变过（例如从分页换到滚动）时页码没有意义，退回按块定位。
- 阅读位置：`anchor-change` 带章 id、段落键、块序号（分页时还有页下标），节流发出：第一次变化马上发，窗口（600ms）内的变化合并成最后一份，窗口结束补发。卸载、`pagehide` 与页面变成不可见（`visibilitychange`，手机切后台时 `pagehide` 不保证触发）时同步发出待发的那份。换章时旧章没发出的最后一份先以旧章的 id 发出，再发新章的。加载中、章不存在时不发。
- 键盘（挂在 `window` 上，挂载期间有效）：判定规则在核心的 `resolveReaderKeyCommand`。焦点在输入框、单选组、滑块、列表、标签页这类自己吃方向键的控件里时不翻页；焦点在按钮、链接这类用空格激活的控件上时只让出空格（方向键与 PageUp、PageDown 仍翻页）；页面上有开着的 `dialog`（例如宿主经 `login` 插槽放的登录框）时同样不响应；输入法组字中不响应。Esc 先关面板，再关听书迷你条。
- 点正文里的链接发出 `link-click`，外壳不跳转。章节不存在时舞台空态的按钮打开目录；来源不支持时发出 `back`。

## 数据

```ts
type ReaderShellProps = {
    source: ReaderSource;                       // 内容来源；现在只有 { kind: "blocks" }
    chapter: ReaderChapterMeta | null;          // null 画“章节不存在”空态
    bookTitle: string;                          // 桌面顶栏返回按钮上写的书名
    volumes: readonly ReaderVolumeGroup[];      // 目录
    prefsStore: ReaderPrefsStore;               // 宿主用 createReaderPrefs 造
    paragraphCommentCounts?: Record<string, number>;   // 各段落键的评论条数；有评论能力时才有意义
    commentCount?: number;                      // 顶栏评论按钮上的总数；缺省为章评加各段评
    chapterCommentCount?: number;               // 本章章评条数；缺省为总数减各段评
    commentsEnabled?: boolean;                  // 默认 true；false 时与没有评论插槽一样
    startAnchor?: ReaderAnchor | null;          // 起始位置，首次有内容时读一次；段落键优先于块序号；章 id 与当前章不同时忽略
    loading?: boolean;                          // 默认 false；舞台画骨架
    listenMode?: ListenBarMode;                 // 默认 reserved
    listenStatus?: string;
    locale?: string;                            // 没有宿主翻译端口时界面文字的语言
    theme?: ReaderThemeMode;                    // 宿主当前的外观；给了就以它为准，不读写偏好里的 theme
};

type ReaderShellEmits = {
    back: [];
    "select-chapter": [chapterId: string];
    "navigate-chapter": [payload: {direction: "prev" | "next"; chapterId: string}];
    "anchor-change": [anchor: ReaderAnchor];    // ReaderAnchorPosition 加 chapterId
    "theme-change": [theme: ReaderThemeMode];
    "open-comments": [scope: {kind: "paragraph" | "chapter"; paragraphKey: string | null}];
    "link-click": [payload: {href: string; text: string}];
};

type ReaderShellSlots = {
    comments?: (scope: ReaderCommentsScope) => unknown;   // 评论面板内容；不给就没有评论能力
    "chapter-end"?: () => unknown;                        // 滚动模式章末导航下方
    login?: () => unknown;                                // 宿主的登录对话框放这里，什么时候开由宿主定
};

type ReaderShellExpose = {
    openDrawer(kind: "toc" | "progress" | "settings" | "paragraph" | "chapter", options?: {paragraphKey?: string}): void;
    closeDrawer(): void;
    setBarsOpen(open: boolean): void;
};
```

界面文字走翻译端口（`useReaderText`）；宿主没有提供端口时用 `locale` 选内置目录。

## 可观察的状态

| 属性 | 位置 | 值 |
|---|---|---|
| `data-reader-root` | 根 `main` | 恒有 |
| `data-bars-open` | 根 | `true`、`false` |
| `data-viewport-kind` | 根 | `desktop`、`mobile` |
| `data-effective-mode` | 根 | `scroll`、`paged-single`、`paged-spread`（降级后） |
| `data-theme-mode` | 根 | `follow`、`light`、`dark` |
| `data-drawer` | 根 | `closed`、`toc`、`progress`、`settings`、`paragraph`、`chapter` |
| `data-reader-comments-dock` | 桌面评论并栏 | 恒有（有评论能力的桌面）；收起时 `aria-hidden`、`inert` |
| `data-reader-paragraph-drawer` | 评论并栏或手机评论抽屉内容 | 只在评论面板打开时有 |
| `data-reader-floating-return` | 悬浮的“回到刚才的位置”按钮 | 恒有；不可见时外层不带 `is-visible` 且 `inert` |

栏上按钮的 `data-reader-action` 与 `data-bar-visible` 见 [`ReaderChrome`](ReaderChrome.md)，进度面板里的 `return-jump` 见 [`ReaderProgress`](ReaderProgress.md)。

## 已知限制

- `anchor-change` 不带滚动位置：舞台只报章内百分比与首个可见块，外壳据此记块序号；同一块很高时恢复到块首。
- 外壳在没有 `ResizeObserver` 的环境里只在挂载时读一次宽度。
