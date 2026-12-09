# NovelsReader 组件拆解与扩展说明（第 2 轮）

本目录的 `reader/` 目录与 `NovelsReaderApp.vue` 构成 `w00062 t02` 第 2 轮阅读器原型。所有 `reader/NovelsReader*.vue` 子组件只通过 `props` 与 `emit` 通信，不依赖 Lab、样本数据或路由；`NovelsReaderApp.vue` 是唯一负责状态装配与样本适配的原型入口。段落与章节评论直接复用第 1 轮 `NovelsReadingComments.vue`，未作改动。

## 模块清单

| 文件 | 职责 |
|---|---|
| `reader/reader-core.ts` | 纯 TS 核心：`ReaderBlock`、`ReaderSource`、`ReaderPrefs`（默认值与恢复判定）、集中式手势/热区常量、表驱动 `resolveTap`、`resolveSwipe`、`resolveReaderKeyCommand`、块间距规则、按块测高分页 `paginateBlocks`（整块不切断、超高块独占一页页内滚动）、双页配对 `buildSpreadPairs`、进度/页码换算、`blockSpeakableText`（跳过 `<rt>` / `<rp>`）。 |
| `reader/NovelsReaderBlockHtml.vue` | 原型内唯一使用 `v-html` 的组件；沿用 `packages/nb-site-novels-web/src/components/SanitizedBlockHtml.vue` 校验 `[data-color]` 并写入行内颜色，集中定义与 `packages/nb-site-novels/src/content/sanitizer.ts` 输出一致的方言块样式。 |
| `reader/NovelsReaderStage.vue` | 阅读舞台：纸面、章扉、块列表与等轨段评气泡、不可见测高分页层、连续滚动 / 单页分页 / 双页对开、桌面边缘悬停箭头、移动端收栏极简读数（2px 进度线 / 12px 页码）、加载骨架、缺失章节与不支持内容源 `EmptyState`。不画工具栏与抽屉。 |
| `reader/NovelsReaderChrome.vue` | 悬浮工具栏：桌面顶栏（返回书名、章名、目录、进度插槽、评论带数量、外观快捷、Aa 插槽、听书槽）与手机沉浸式上下双栏（顶栏：返回、章名、评论带数量；底栏固定 5 槽：目录、进度、外观、Aa、听书）。隐藏态同步写入 `aria-hidden` 与 `inert`。 |
| `reader/NovelsReaderSettings.vue` | 阅读设置（Aa）表单内容：阅读方式、字号（`A−` / `A＋` 与 16/17/19/21 四档）、行距、段距、正文列宽（仅桌面 640/700/760）、字体（宋体/黑体）、主题（浅/深/跟随带真实主题色预览块）、章扉版式、显示段评开关、桌面专属快捷键小节、恢复默认。 |
| `reader/NovelsReaderProgress.vue` | 阅读进度面板内容：按页或按百分比拖动滑块、上一章/下一章按钮、固定占位高度的“回到刚才的位置”按钮。 |
| `reader/NovelsReaderToc.vue` | 分卷目录列表：章节总数、正倒序切换、等高章节行与当前章标记（圆点 + 强调色）。 |
| `reader/NovelsReaderListenBar.vue` | 听书迷你播放条（位置与样式预留，不接 TTS）：单行悬浮在手机底栏上方或桌面底部居中，提供状态文案与上句、播放/暂停、下句、展开、停止 5 个图标按钮。 |
| `reader/samples.ts` | 样本适配器：复用 `../samples.ts` 的《青灯录》作品、目录与评论，将第 38 章升级为符合 `sanitizer.ts` 输出的方言 `ReaderBlock[]`，另提供超高标注块验证样本 `OVERSIZED_CALLOUT_BLOCK`。 |
| `NovelsReadingComments.vue` | 复用第 1 轮评论线程列表与发表区（未修改）。 |
| `NovelsReaderApp.vue` | 原型入口：串联上述模块与主题同步（`useLabAppearanceSync`）、桌面右侧平滑并栏评论抽屉、nb-ui `Popover` / `Drawer` / `ModalDialog` 浮层容器与键盘监听。 |
| `NovelsReaderFixture.vue` / `reader-fixtures.ts` | Component Lab 挂载台子、演示开关（听书预留/演示、热区预设、横滑开关、滚动轻点开关、身份、评论开关、章节边界、内容源形态）与 14 个 `r2-*` 场景登记。 |

## 各组件 Props / Emit 一览

### `NovelsReaderBlockHtml.vue`

- **Props**

| 名称 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `html` | `string` | 是 | — | 服务端 `sanitizer.ts` 输出形状的净化 HTML 片段。 |

- **Emit**：无。

### `NovelsReaderStage.vue`

- **Props**

| 名称 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `source` | `ReaderSource` | 是 | — | 阅读内容源；`kind !== "blocks"` 时渲染 `EmptyState`（“暂不支持这种内容”）。 |
| `chapter` | `ReaderChapterMeta \| null` | 是 | — | 当前章元信息；`null` 时渲染缺失章节空态。 |
| `prefs` | `ReaderPrefs` | 是 | — | 当前阅读偏好。 |
| `effectiveMode` | `ReadingMode` | 是 | — | 经过视口与并栏抽屉降级后的实际阅读方式。 |
| `isMobile` | `boolean` | 是 | — | 是否处于窄屏沉浸布局（`<= 720px`）。 |
| `barsOpen` | `boolean` | 是 | — | 当前悬浮工具栏是否展开（影响 `resolveTap` 与极简读数显隐）。 |
| `loading` | `boolean` | 否 | `false` | 是否展示同列宽骨架占位。 |
| `animated` | `boolean` | 否 | `true` | 是否启用容器让位过渡（首帧关闭防闪动）。 |
| `chapterTransitionKey` | `number` | 否 | `0` | 切章递增键，触发归顶、重测分页与淡入。 |
| `activeParagraphKey` | `string \| null` | 否 | `null` | 当前打开段评的高亮块锚点。 |
| `paragraphCommentCounts` | `Readonly<Record<string, number>>` | 否 | `{}` | 各 `paragraphKey` 对应的段评条数。 |
| `chapterCommentCount` | `number` | 否 | `0` | 当前章章评条数（分页末页按钮使用）。 |
| `gestureConfig` | `ReaderGestureConfig` | 否 | `DEFAULT_GESTURE_CONFIG` | 热区比例、滑动阈值与开关配置。 |
| `initialBlockIndex` | `number` | 否 | `0` | 首次挂载定位到的起始块下标。 |
| `missingTitle` | `string` | 否 | `"未找到该章节"` | 章节缺失空态标题。 |
| `missingDescription` | `string` | 否 | `"该章节可能尚未发布或已被作者撤回。"` | 章节缺失空态说明。 |

- **Emit**

| 事件名 | 载荷 | 说明 |
|---|---|---|
| `tap` | `TapAction` | 经 `resolveTap` 判定后的语义点击动作。 |
| `page-change` | `{ pageIndex, totalPages, isSpread, firstBlockIndex, overflowScroll, maxRemainingHeightPx }` | 分页重算或翻页后上报页码与剩余空白统计。 |
| `progress` | `{ percent, firstBlockIndex }` | 滚动或翻页后上报章内百分比（0–100）与首可见块下标。 |
| `open-paragraph-comments` | `paragraphKey: string` | 点击某可评论块右侧段评气泡。 |
| `open-chapter-comments` | 无 | 点击分页末页“本章评论”按钮。 |
| `prev-chapter` | 无 | 首页继续向前翻或点击章末“上一章”。 |
| `next-chapter` | 无 | 末页继续向后翻或点击章末“下一章”。 |
| `scroll-start` | 无 | 移动端滚动模式下发生用户纵向滚动且栏正打开。 |
| `link-click` | `{ href: string; text: string }` | 点击正文中的安全行内链接。 |
| `back-from-missing` | 无 | 点击缺失章节或不支持内容源空态的操作按钮。 |

- **插槽**：`chapter-end`（连续滚动模式章末导航下方区域，用于挂载章评列表）。
- **Expose**：`goPrevPage`、`goNextPage`、`jumpToPage`、`jumpToBlock`、`jumpToProgress`、`scrollByStep`、`resetToTop`、`getPageMetricsSnapshot`。

### `NovelsReaderChrome.vue`

- **Props**

| 名称 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `isMobile` | `boolean` | 是 | — | 切换桌面单顶栏与手机上下双栏形态。 |
| `topVisible` | `boolean` | 是 | — | 顶栏是否可见；为 `false` 时同时置 `aria-hidden` 与 `inert`。 |
| `bottomVisible` | `boolean` | 是 | — | 手机底栏是否可见；为 `false` 时同时置 `aria-hidden` 与 `inert`。 |
| `animated` | `boolean` | 否 | `true` | 是否启用出入过渡。 |
| `bookTitle` | `string` | 是 | — | 桌面左上返回按钮展示的书名。 |
| `chapterTitle` | `string` | 是 | — | 当前章标题（截断省略）。 |
| `commentCount` | `number` | 是 | — | 顶栏评论按钮展示的总评论数。 |
| `showScrollProgress` | `boolean` | 否 | `false` | 桌面滚动模式下是否在顶栏底边显示 2px 进度线。 |
| `scrollProgress` | `number` | 否 | `0` | 顶栏进度线百分比（0–100）。 |
| `theme` | `ReaderThemeMode` | 是 | — | 当前外观模式（决定图标与 Tooltip 文案）。 |
| `listenMode` | `ListenBarMode` | 是 | — | `"reserved"` 渲染禁用态配 Tooltip；`"demo"` 可点击切换播放条。 |
| `listenOpen` | `boolean` | 是 | — | 听书迷你播放条当前是否显示。 |
| `tocOpen` / `progressOpen` / `commentsOpen` / `settingsOpen` | `boolean` | 否 | `false` | 对应面板的展开状态（驱动 `aria-expanded` 与激活色）。 |

- **Emit**：`back`、`toggle-toc`、`toggle-progress`、`cycle-theme`、`toggle-settings`、`toggle-comments`、`toggle-listen`（均无载荷）。
- **插槽**：`desktop-progress`、`desktop-settings`（供宿主包裹 `Popover` 触发器）。

### `NovelsReaderSettings.vue`

- **Props**

| 名称 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `prefs` | `ReaderPrefs` | 是 | — | 当前阅读偏好快照。 |
| `canSpread` | `boolean` | 是 | — | 为 `false` 时隐藏“双页”档位并将展示值折回“单页”。 |
| `isMobile` | `boolean` | 否 | `false` | 隐藏仅桌面适用的“快捷键”小节与“正文列宽”。 |
| `hideMeasure` | `boolean` | 否 | `false` | 显式隐藏“正文列宽”行。 |

- **Emit**

| 事件名 | 载荷 | 说明 |
|---|---|---|
| `update:prefs` | `ReaderPrefs` | 任一偏好项变更时发出完整新对象。 |
| `reset` | 无 | 点击“恢复默认”。 |

### `NovelsReaderProgress.vue`

- **Props**

| 名称 | 类型 | 必填 | 默认值 | 说明 |
|---|---|---|---|---|
| `chapterTitle` | `string` | 是 | — | 面板顶部章名。 |
| `isPaged` | `boolean` | 是 | — | 切换按页码（1..N）或按百分比（0..100）调节。 |
| `progress` | `number` | 是 | — | 滚动进度（0–100）。 |
| `currentPage` | `number` | 是 | — | 当前页码（1 起）。 |
| `totalPages` | `number` | 是 | — | 当前章总页数。 |
| `hasPrevChapter` / `hasNextChapter` | `boolean` | 是 | — | 上一章 / 下一章按钮是否可用。 |
| `returnAnchor` | `ReaderJumpAnchor \| null` | 是 | — | 非空时在固定占位槽内显示“回到刚才的位置”。 |

- **Emit**：`seek-progress(percent: number)`、`seek-page(pageIndex: number)`、`prev-chapter`、`next-chapter`、`return-to-anchor`。

### `NovelsReaderToc.vue`

- **Props**：`groups: readonly ReaderVolumeGroup[]`、`currentChapterId: string | null`、`reversed: boolean`。
- **Emit**：`select-chapter(chapterId: string)`、`update:reversed(next: boolean)`。

### `NovelsReaderListenBar.vue`

- **Props**：`visible: boolean`、`playing: boolean`、`statusLabel: string`、`isMobile: boolean`、`bottomBarOpen: boolean`、`animated?: boolean`（默认 `true`）。
- **Emit**：`toggle-play`、`prev-sentence`、`next-sentence`、`expand`、`stop`（均无载荷）。

### `NovelsReaderApp.vue`

- 接受全套可 JSON 序列化的 `initial*` props（`initialWorkId`、`initialChapterId`、`initialRole`、`initialReadingMode`、`initialTheme`、`initialBarsOpen`、`initialDrawer`、`initialParagraphKey`、`initialListenMode`、`initialListenOpen`、`initialLoading`、`initialUnsupportedSource`、`initialCommentsDisabled`、`initialOversizedBlock`、`initialBlockIndex`、`initialReturnAnchor`、`initialZonePreset`、`initialLatencyMs`），无对外 emit。

## `ReaderSource` 如何扩展

`reader/reader-core.ts` 将内容源定义为判别联合：

```ts
export type ReaderSource =
    | { readonly kind: "blocks"; readonly blocks: readonly ReaderBlock[] };
```

未来接入新载体时，不把块分页逻辑硬套给其它载体，而是按 `kind` 扩联合并拆分内部渲染引擎（`NovelsReaderStage` 作为分发外壳，继续复用同一套 `NovelsReaderChrome`、`NovelsReaderSettings`、`NovelsReaderProgress`、`NovelsReaderToc`、`NovelsReaderListenBar` 与 `resolveTap`）：

1. **HTML 交互阅读**（如 `{ kind: "html-interactive"; entryUrl: string; sandbox: readonly string[] }`）：独立沙箱 iframe / Shadow DOM 舞台，经 `postMessage` 桥接点击坐标、选区态、主题变量与定位进度；交互组件内点击映射为 `targetKind: "interactive"`，避免误触发切栏或翻页。
2. **EPUB**（如 `{ kind: "epub"; publicationUrl: string; initialCfi?: string }`）：接入 Readium / foliate-js 渲染器，沿用同名 `ReaderPrefs` 映射 Readium CSS 变量；定位锚点从 `(blockIndex, paragraphKey)` 泛化为可序列化 `ReaderLocator`（块锚点或 EPUB CFI）。
3. **MDX**（如 `{ kind: "mdx"; compiledModule: unknown; components: Record<string, unknown> }`）：以编译后的块/节点渲染树接入；若包含跨页高度可变的交互岛屿（图表、折叠面板），需要岛屿尺寸变化回调驱动重分页并维持锚点不跳动。

## 真实实现时的分包建议

| 归属包（建议） | 放哪些模块 | 理由 |
|---|---|---|
| `packages/nb-site-novels-contract` | `RenderedBlock`（已有，继续作唯一来源）、未来泛化的 `ReaderLocator` 与评论锚点类型 | 保持前后端与评论接口共享单一合同。 |
| `packages/nb-site-novels-web` | 首版 `reader-core.ts`、`NovelsReaderStage.vue`、`NovelsReaderChrome.vue`、`NovelsReaderSettings.vue`、`NovelsReaderProgress.vue`、`NovelsReaderToc.vue`、`NovelsReaderListenBar.vue`，以及将 `NovelsReaderBlockHtml.vue` 直接替换为既有 `SanitizedBlockHtml.vue`（补齐 `novels.css` 与 `sanitizer.ts` 的类名/属性偏差） | 当前只有小说站一个消费方；按“出现第二个真实消费方再抽共享包”的边界，避免过早引入跨包发版与耦合，但先在站点包内维持 `reader/` 独立目录与零路由依赖。 |
| `packages/nb-reader`（仅在第二个消费方出现时再抽） | 若主应用 `packages/neuro-book` 的稿件预览 / 电子书阅读或 EPUB 查看器确认复用，再把无业务评论依赖的 `reader-core`、`Stage`、`Chrome`、`Settings`、`Progress`、`Toc`、`ListenBar` 整目录迁出为独立纯前端包，站点通过槽位注入段评与登录弹窗 | 第 2 轮已通过纯 props/emit 与 `#chapter-end` 槽位把段评和路由留在壳层，届时搬迁无需重写内部逻辑。 |
| `packages/nb-ui` | 补齐本轮发现的控件缺口：移动触控目标档位（44×44）、`Progress` 发丝线档位（2px 贴边无胶囊圆角）、`SegmentedControl` 选项前置色块/图标自定义槽位、`SidePanel` 并栏推开形态（或明确文档约定） | 这些能力属于通用组件库原语，不宜在小说站局部写样式覆盖绕开。 |
