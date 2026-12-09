# t02 实施计划：书籍详情页与章节阅读器

## 1. Context

**为什么做**：开发者评审了 Gemini 做的小说站，认为阅读器太小、手机没做好、按钮没用 nb-ui、动效与加载偏弱，要求逐页重做。t02 的设计经三轮评审板（`review` v1 到 v3）定稿，决定 1 到 14 记在 [Task README](README.md#已定决策)。本计划把定稿的 Lab 草稿落成真实的小说站前端。

**依据与输入**：
- 草稿（已在 master）：`packages/neuro-book/src/plugins/lab/web/drafts/w00062-t02/` 的 `reader/`（`reader-core.ts`、`NovelsReaderStage.vue`、`NovelsReaderChrome.vue`、`NovelsReaderSettings.vue`、`NovelsReaderProgress.vue`、`NovelsReaderToc.vue`、`NovelsReaderListenBar.vue`、`NovelsReaderBlockHtml.vue`）、`NovelsReaderApp.vue`（装配）、`NovelsReadingWork.vue`（详情页）、`NovelsReader.md`（props 与 emit 表）。草稿是原型：自带样本数据、Lab 专用的外观同步，评论组件缺治理功能。
- 现状调研 本地调研 `survey-web.md`（在 `.local/agent/works/w00062-site-novels-redesign/tasks/t02-reading-pages/`，不入库；结论已摘进下文）与设计师两份报告（本地 `designer/report-r2.md`、`report-r3.md`）。
- Spec：[`site/novels`](../../../../../docs/specs/site/novels.md) 输出 14（阅读页呈现）、[`site/novels-comments`](../../../../../docs/specs/site/novels-comments.md)。

**开发者追加（2026-12-09，同意本计划时）**：阅读器部件要能复用，NeuroBook 应用以后也会用它，例如让作者以读者的视角阅读自己的作品。所以阅读器从第一天起就是独立的共享包，不是小说站里的一个目录（本计划第一版的“先放站点包、出现第二个消费方再抽”作废）。

**已定的约束**：
- 路径与路由名不变：`/novels/:workId`（`work`）、`/novels/:workId/chapters/:chapterId`（`reader`，`immersive`）。服务端 SEO 只认这两个路径，只改 `<head>`。
- 合同里没有书架、点赞、举报、云端阅读进度，Spec 明确不做；决定 3：加入书架与账号级续读位置本 Task 不实现，等 [t06](../t06-api-revamp/README.md)。续读保持现状：只读本机存档。
- 前端包边界：`tests/boundary.test.ts` 只许引 nb-ui、nb-site-shell、合同 `./constants`；`tests/design-guards.test.ts` 零字面 hex、零 `cubic-bezier`、全包只有 `SanitizedBlockHtml.vue` 用 `v-html`；`tests/build.test.ts` 游客入口静态闭包 gzip 90 KB（现 78.96 KB）。
- 工作方式：代码在 work worktree 里写（Work 分支，不另开 Task 分支），Task 记录只在主工作区改；分片提交；沿用前两个 Task 的做法，Sonnet `coder` 移植、`reviewer` 审、主会话审 diff 并跑最终验证。

## 2. 技术选型

| 问题 | 选用 | 理由与否决 |
|---|---|---|
| 阅读器放哪个包 | 新包 `packages/nb-reader`（`@notnotype/nb-reader`），照 `nb-agent-ui` 的结构：核心纯 TS（`.`）、Vue 渲染层建在 nb-ui 之上（`./vue`）、界面文字走消息目录与注入的翻译端口；小说站与以后的 NeuroBook 应用都消费它 | 开发者已定第二个消费方是应用的作者读者视角预览，不再等“出现再抽”；放在站点包里应用引不了（应用不能依赖站点包）；塞进 nb-ui 会让通用组件库带上阅读业务。初期 `private: true`，是否发布按 [ADR 0029](../../../../../docs/adr/0029-workspace-packages-publish-source-to-npm.md) 另决，许可证同 `nb-agent-ui`（AGPL-3.0-only） |
| 站点与应用各自不同的部分 | 经 props、emit 与插槽注入：段评与登录（插槽）、返回动作、主题（props 与 emit，包不碰站点外观）、偏好存储（`createReaderPrefs(storage)`，宿主给存储与键）、正文来源（`ReaderSource`） | 包里不出现 `ctx`、路由、接口、站点文案 |
| 阅读偏好存储 | 包内 `createReaderPrefs(storage, key)`（纯 TS，存储对象由宿主给）；站点沿用键 `nb-site-novels.reader-prefs`，读取时兼容旧四字段 | `src/host/storage.ts` 被 `site.ts` 静态导入、在入口闭包里，往里加字段会长入口体积；偏好逻辑进包后只被阅读页导入；应用以后给自己的存储与键 |
| 方言块的安全 HTML | 包内 `ReaderBlockHtml.vue` 是包里唯一的 `v-html`（由包的守卫测试核对），并入草稿 `NovelsReaderBlockHtml.vue` 的颜色校验与署名标记；站点的 `SanitizedBlockHtml.vue` 删除（全站只有阅读页用它），`tests/design-guards.test.ts` 的 `v-html` 守卫改成“站点包零 `v-html`” | 包的约定：传进来的块 HTML 必须已由宿主净化（站点是服务端净化器的输出，合同 `RenderedBlock`），包不再净化 |
| 方言块样式 | 写在包的 `ReaderBlockHtml.vue` 的 scoped CSS 里（方向 A），删除 `novels.css` 里 `.novels-prose` 与 `.novels-paper-sheet`、翻页与切章过渡（只有阅读页用），样式只认净化器已存的 HTML 形状 | 块 HTML 在发布时存入 `chapter_revision_blocks`，改净化器只影响之后发布的章，旧章保持旧形状。所以样式要兼容现存形状，本 Task 不改后端净化器（缺口记入下文“不做”） |
| 分页 | 草稿 `paginateBlocks`（块不拆、超高块独占一页页内滚动），取代 `src/reader/pagination.ts` | 现版对长段拆片会丢行内标记、对其它超高块靠裁切；草稿已按块类型算间距并实测无重复无裁切 |
| 键盘与手势 | 草稿的表驱动 `resolveTap`、`resolveSwipe`、`resolveReaderKeyCommand` | 纯函数、好测；热区比例集中在一个常量 |
| 听书 | 只留底栏灰显位与迷你条组件，不接 Web Speech | 决定 10；调研结论：网页朗读只适合前台试听，后台与锁屏要服务端合成音频，单独立项 |
| 评论 | 保留 `CommentThreadList.vue` 的全部功能，换 nb-ui 并按草稿外观重画；阅读页的段评抽屉内容也用它 | 草稿评论组件没有置顶、隐藏、删除、管理员下架、占位态、展开更多回复、改稿前段评、409 恢复，重做不能丢（调研清单第 24 到 26 项） |

## 3. 关键设计

### 3.1 `packages/nb-reader/src/`：核心（`.` 入口，纯 TS，由草稿 `reader-core.ts` 移植）

- 类型 `ReaderBlock`（等于合同 `RenderedBlock`，直接用合同类型别名）、`ReaderSource` 判别联合（现只有 `{kind: "blocks"}`，类型旁注释写清 HTML、EPUB、MDX 将来加新 `kind`，且定位要先泛化成可序列化的位置，这一轮不做）、`ReaderPrefs`、`ReadingMode`。
- 函数：`resolveTap`（表驱动，输入含阅读方式、横坐标比例、有无选区、点击目标种类、栏是否已开）、`resolveSwipe`、`resolveReaderKeyCommand`（首版键位：← → 空格 PgUp PgDn Alt+← Alt+→ Esc；不上单字母键，会与评论输入和中文输入法冲突；浮层、修饰键、IME 组字、输入控件内不响应，沿用现 `shouldHandleReaderArrowKey` 的排除规则）、`paginateBlocks`、`buildSpreadPairs`、进度与页码换算、`blockSpeakableText`（保留，供以后听书；现在无调用方，不单独导出到入口）。
- 热区三套预设常量只留 `balanced`（三等分，决定 11）；`wide-center`、`one-hand-right` 不进真实实现。
- 不变量：函数不碰 Vue、不读 DOM；点击判定优先级固定为 选区 > 气泡与链接 > 热区。

### 3.2 `packages/nb-reader/src/prefs.ts`（核心，存储由宿主注入）

- `ReaderPrefs`：`mode`、`folio`、`fontSize`（16、17、19、21）、`lineHeight`、`measure`（640、700、760）、`theme`（follow、light、dark）、`fontFamily`（serif、sans）、`paraSpacing`、`showParagraphComments`。读取时旧四字段 `{mode, folio, fontSize, showBubbles}` 照旧生效，`showBubbles` 映射到 `showParagraphComments`；未知值回缺省。
- `theme`：包里只有“设置面板里选了跟随、浅色、深色”这个 emit；站点的阅读页接住后调用 `ctx.theme.setAppearance`（改站点外观，不做阅读区独立外观）。理由：沉浸页没有别的外观入口，站点外观是唯一来源，两套会各存各的、刷新后打架。开发者已同意。

### 3.3 `packages/nb-reader/src/vue/` 部件（`./vue` 入口，由草稿移植）

`NovelsReaderStage.vue`（纸面、章扉、块列表、段评气泡、离屏测量层、滚动与分页）、`NovelsReaderChrome.vue`（桌面单顶栏，手机悬浮上下栏，隐藏态同步 `inert` 与 `aria-hidden`）、`NovelsReaderSettings.vue`、`NovelsReaderProgress.vue`、`NovelsReaderToc.vue`、`NovelsReaderListenBar.vue`。文件名去掉 `Novels` 前缀，如 `ReaderStage.vue`、`ReaderChrome.vue`。对外只导出受管组件（`ReaderStage`、`ReaderChrome`、`ReaderSettings`、`ReaderProgress`、`ReaderToc`、`ReaderListenBar`、`ReaderBlockHtml`），每个带同名 `.md`（标签行等，`docs:check` 机检）；内部子组件不导出。界面文字在包的消息目录里（`src/locales/`，命名空间 `nb-reader`，`./locales` 子路径），组件经注入的翻译端口取，没有注入时用缺省端口，做法照 `nb-agent-ui`。样式写在 scoped CSS 里用 nb-ui 的 token，图标是 `i-lucide-*` 类名（宿主导入包的 `tailwind.css` 才生成，类名不拼接）。

- **`ReaderShell.vue`（S3c，装配外壳）**：草稿 `NovelsReaderApp.vue` 里与数据来源无关的编排（栏的开合与手机、桌面两套状态、抽屉种类、桌面并栏的内边距、点击与滑动与键盘接线、回到刚才的位置的锚点、翻章过渡、阅读方式在窄屏的降级）收进包里的外壳，站点与以后的应用都只给数据与插槽：props 是 `source`、章元数据、目录卷、偏好存储、评论数表、起始锚点；emit 是 `back`、`select-chapter`、`navigate-chapter`、`anchor-change`（宿主据此落盘阅读位置）、`theme-change`、`open-comments`；插槽是 `comments`（抽屉内容，按 `paragraph` 或 `chapter` 区分）、`chapter-end`、`login`。不给评论插槽时外壳照样完整（作者读者视角预览）。站点页面只做数据流与评论内容，不再重写这一层。
- 保持草稿的 props 与 emit 契约（`NovelsReader.md` 的表），不认识路由、`ctx`、接口、站点。去掉 Lab 专用的 `useLabAppearanceSync` 与样本。段评抽屉里的内容、章末评论、返回动作由宿主经插槽与 emit 接（草稿已有 `chapter-end` 插槽与各 emit）；作者读者视角预览时宿主可以不给评论插槽，部件要在没有评论插槽时也完整可用。
- 手机底栏五入口（目录、进度、外观、Aa、听书灰显）；顶栏返回、章名、评论。栏悬浮、不推正文；收起时滚动模式留 2px 进度线，分页模式留右下页码。进度线用 `Progress`，等 [w00063 t20](../../../w00063-nb-ui-dialog-consolidation/tasks/t20-touch-target-hairline-kbd/README.md) 的发丝档；t20 未合入时用现有最细档外包裁切的写法并在代码注释写清原因，合入后换掉。手机按钮同理：t20 合入后用触控档，未合入先用现有最大档。
- 桌面：纸面 960，正文列 640/700/760，段评抽屉 380 与正文并栏，正文列宽不变只平移（草稿的动态内边距方案）；双页对开仅在容器宽 ≥1160 且抽屉关着时。并栏自己布局，不改库（并排的侧栏规范上用 nb-layout 的 `Splitter` 或页面布局，`SidePanel` 是盖在上面的）。
- 动效：只动 `transform` 与 `opacity`，`prefers-reduced-motion` 下缩成淡入淡出；翻页过渡的 key 用翻页序号，不用派生页码（避免字体加载后重排闪空白帧）。
- 界面不写说明文字；字号层级与草稿一致（12、14、17、章题两档加 20 的二级标题例外）；不用等宽字体。

### 3.4 小说站 `ReaderPage.vue` 的装配（站点包 `nb-site-novels-web`）

- 保留现有数据流：四个并行接口（章节、作品、目录、段落评论数）、`loadSeq` 与 `AbortController` 丢弃过期响应、目录算上下章（只留已发布章）、评论接口全表（段评、章评、改稿前段评、发表、回复、置顶、隐藏、删除、管理员下架、展开更多回复、409 `revision_outdated` 恢复）。这些逻辑搬进站点包的 `src/reader/use-chapter-reader.ts`（组合函数，只依赖站点的接口，页面与测试共用；`src/reader/` 目录只放站点自己的装配，部件在 `nb-reader`），页面只装配部件与抽屉。
- 修缺陷：离开阅读页时最后的位置存不上。原因是卸载钩子里 `useRoute()` 已是新地址。改法：页面持有“当前阅读锚点”（`workId`、`chapterId`、块序号、段落键、滚动或页码）的自有状态，每次锚点变化写入；卸载与 `pagehide` 时用这份状态同步落盘，不再读路由。章内切章时先落盘旧章再清定时器，不让旧防抖用新 `chapterId` 写入。只开章不滚动就离开也要记下该章（加载完成即写一次）。
- 草稿里 `blockType === "p"` 一类误判不搬：后端 `blockType` 是 `"paragraph"`；现 `ReaderPage.vue:1088` 的 `'nr-para--p'` 是死代码，随重写删除。
- 作者的话、章末评论入口、末页收尾沿用草稿位置；整页加载骨架与缺失章状态用草稿的 `EmptyState` 与骨架。
- 删除旧文件内容：`pagination.ts`、`ReaderPage.vue` 里 `.nr-*` 自写样式与 17 个裸按钮；`novels.css` 里 `.novels-turn-*` 与 `.novels-ch-*` 过渡按新阶段保留或并入。

### 3.5 `WorkDetailPage.vue`（版式 A，决定 1 与 4）

- 单列：头区（封面、书名、作者、AI 披露、连载状态、章数、字数、更新日期、简介、标签）、主按钮“继续阅读 第N章”（有本机存档且该章已发布）或“开始阅读”最显眼，其次复制链接与作者的“进入创作台”；目录铺满整行三列，默认展开最新卷、其余卷折叠，“最新”快捷链接；评论放目录下面、默认收起，带条数。
- 不做：加入书架、书架人数、阅读百分比（决定 3；合同没有，本机存档也没有百分比字段）。
- 数据与接口不变（`getWork`、`getWorkToc`、`listWorkComments`），评论动作沿用现有。按钮全部换成 nb-ui。

### 3.6 方言块（在 `nb-reader`）与站点的 `CommentThreadList.vue`

- `ReaderBlockHtml.vue`（包内）：挂载与更新后做两件客户端后处理：`[data-color]` 校验上色（现有，按浅、深纸面各映射一个色值，修深纸面 sienna 对比度只有 2.57 的问题）；引文末尾以“——”或“──”开头的段落打 `data-quote-attribution`。
- 方言块样式（`ReaderBlockHtml.vue` 的 scoped CSS，`novels.css` 里对应规则删除）：画法按方向 A：引用块左上直角书钩加淡线，不用底色与整圈边框；标注块通栏题眉线，note 细单线、tip 虚线、warning 双线、danger 粗细双线加朱红题眉，用 `data-kind` 并带大小写不敏感匹配（净化器不归一化大小写）；无标题标注靠 `:has()` 画眉线；双语让原文显示在上（译文在 DOM 中排前，用 `order` 调视觉顺序，选区与读屏顺序留待以后）；居中题记、分隔线、列表、脚注定义、`<mark>`、注音按草稿协调。**颜色一律用主题变量与 `color-mix`，不写字面色。**
- 样式表现有 `data-callout` 匹配是死规则（净化器输出 `data-kind`），一并换掉；待办列表勾选状态、脚注可点链接依赖净化器输出，样式表只写已有形状。
- `CommentThreadList.vue`：10 个裸按钮换 nb-ui，外观靠近草稿评论（头像首字、回复缩进、占位态）；功能与 `data-comment-*` 契约不变。

### 3.7 偏好与存储拆分

`src/host/storage.ts` 里的 `readReaderPrefs`、`writeReaderPrefs` 与对应类型删除，逻辑进 `nb-reader` 的 `createReaderPrefs`，站点阅读页用 `localStorage` 与旧键创建；阅读位置 `readReadingPosition`/`writeReadingPosition`、未登录评论草稿保留在 `storage.ts`（详情页要读位置，且很小）。详情页只用 `readReadingPosition`，不引阅读器部件。

## 4. Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/site/novels.md` 输出 14 | 追加子条目（实现完成后由实施者写，先标 planned）：14a 手机沉浸（默认仅正文，栏悬浮不推正文，收起读数）；14b 底栏五入口与顶栏；14c 点击判定表与热区；14d 阅读偏好项与存储键及旧键兼容；14e 方言块完整呈现、分页不切块、超高块页内滚动；14f 桌面纸面 960、列宽三档、段评并栏列宽不变；14g 详情页继续阅读、目录默认展开最新卷、评论默认收起 |
| `docs/specs/site/novels.md` 输出 14 原文 | 修改“详情页上部……以 Tabs 切换目录与作品评论”为单列目录加折叠评论；其余保留 |
| `packages/nb-reader/{AGENTS.md,README.md,LICENSE,package.json,tsconfig*.json,vitest.config.ts,bunfig.toml}` | 新建，照 `nb-agent-ui`：边界（核心不依赖 Vue 与 DOM，渲染层只依赖 vue、nb-ui 与核心）、验证命令、没有宿主时的缺省 |
| `docs/modules/monorepo-boundaries.md`、根 `AGENTS.md` 仓库结构表 | 各加一行 `nb-reader`（职责、依赖方向、不依赖应用包与站点包） |
| `docs/adr/` | 一份短 ADR：阅读器独立成包与 `ReaderSource` 的扩展合同（只实现 `blocks`，其它来源要先泛化定位）；写法见 `docs/adr/README.md`，部分补充 ADR 0029 的发布决定 |
| `packages/nb-site-novels-web/AGENTS.md` 与 `tests/boundary.test.ts` | 工作区依赖白名单加 `@notnotype/nb-reader`；加“阅读页只装配 `nb-reader` 的部件”的约定；`design-guards` 的 `v-html` 守卫改为站点包零 `v-html` |
| Lab 场景 | 草稿 `reader-fixtures.ts` 的场景按组件登记到应用 Lab 的 `nb-reader` 场景（`NovelsReaderApp` 草稿原样保留，评审板旧链接有效） |
| 本 Task `README.md` | 记录三个新增已知限制（见第 8 节） |

## 5. 切片

每片一个提交。

| 片 | 内容 | 对应设计 |
|---|---|---|
| S0 | 新建 `packages/nb-reader` 骨架（package.json、tsconfig、vitest、AGENTS.md、README、边界测试）、工作区登记、`bun install`、边界文档与 ADR | 第 4 节 |
| S1 | 包的核心：`core`（判定、分页、键位、进度）与 `prefs` 及单测；站点删旧 `pagination.ts` 与 `tests/pagination.test.ts` | 3.1、3.2、3.7 |
| S2 | 包的 `ReaderBlockHtml` 与方言块样式；站点 `CommentThreadList.vue` 换 nb-ui | 3.6 |
| S3 | 包的 Vue 部件（移植，不接数据）、消息目录、受管组件文档、Lab 场景登记；分三片：S3a 栏与面板部件加翻译端口与消息目录，S3b `ReaderStage`，S3c `ReaderShell`（装配外壳）与 Lab 场景 | 3.3 |
| S4 | 站点 `use-chapter-reader.ts`、`ReaderPage.vue` 装配，位置落盘修复，旧页面与 `novels.css` 清理，dom 测试与 e2e 选择器同步 | 3.4 |
| S5 | 站点 `WorkDetailPage.vue` 重做 | 3.5 |
| S6 | e2e：Lab 里的 `nb-reader` 真浏览器布局量值（热区、手势、并栏、分页不裁切）与站点 e2e；假接口补评论写入与段评列表 | 第 7 节 |
| S7 | Spec 14a 到 14g 晋升、`docs:check`、入口体积与守卫整体复核 | 第 4 节 |

每片自跑：包内 `bun run typecheck` 与 `bun run test`；站点包 `bun run typecheck`、`bun test`、`bun run test:dom`。

派工：S0、S1 由主会话写（包边界与纯逻辑和设计绑定）；S2、S3、S5 交 Sonnet `coder` 移植（给草稿路径与本计划对应小节）；S4 由主会话写（位置落盘与数据流有时序细节），完成后派前端 `reviewer`（Sonnet）审 S0 到 S5；S6 交 Sonnet 子代理按第 8 节约定并行写，主会话不读它的实现。

## 6. 验收映射

| Spec 条目 | 覆盖 |
|---|---|
| 14a 手机沉浸 | 包部件在 Lab 与站点 e2e：390×844，栏收起时正文区高度等于视口；唤出前后首块 `getBoundingClientRect().top` 不变；`scrollWidth <= clientWidth` |
| 14b 底栏与顶栏 | e2e：底栏五槽按钮可见、目录/进度/外观/Aa 点开对应面板；听书按钮禁用；dom：栏隐藏态有 `inert` 与 `aria-hidden` |
| 14c 点击判定表 | 单测：`resolveTap` 对表中每一行（选区、气泡、链接、栏已开、热区三段、滚动模式）逐条断言；e2e：分页模式点左、中、右三段，滑动翻页 |
| 14d 偏好 | 单测：`prefs` 读旧四字段、未知值回缺省、往返；dom：改字号后重挂载保持 |
| 14e 方言块 | 单测：`paginateBlocks` 对 30 块与超高块样本，覆盖每块一次、无重复、超高块 `overflowScroll`；e2e：分页逐页不裁切；变异：把不拆块改成按字拆，单测应红 |
| 14f 桌面 | e2e：1440 宽纸面 960，三档列宽 640/700/760，段评抽屉开关前后列宽不变 |
| 14g 详情页 | dom：有存档且已发布时主按钮“继续阅读 第N章”，否则“开始阅读”；目录默认只展开最新卷；评论默认收起；e2e：390 宽不溢出 |
| 不能丢（调研清单 1 到 34 项） | 现有 dom 与 e2e 用例逐条保留或迁移选择器；新增缺口用例：卸载时位置落盘、切章不串写、409 恢复、评论治理动作（置顶、隐藏、删除、下架）各一条 |

## 7. 验证

- 每片自跑上面三条；入口体积 `bun test tests/build.test.ts`（S2、S4、S5、S7 各跑，余量应保持 ≥10 KB 级别，阅读页与详情页必须仍是懒加载块）。
- 合入前：先看 `cat /proc/loadavg`，低于 14 再跑 e2e；`bun run test:e2e` 只跑覆盖本 Task 的文件（`shell.e2e.ts` 与 S6 新增），不跑全量。
- 真实页面：在开发服务（`nbdev dev start`，带 `NB_SITE_NOVELS_DEV_API` 代理到真后端）上点一遍：连续滚动与分页翻页、设置改字号与主题、进度跳转与回到刚才、目录换章、段评发表与回复、游客登录后恢复草稿、手机宽度沉浸栏。
- 明确不验证：真机触摸手感与热区比例（比例是常量，等真机再调）；听书；Web Speech。

## 8. 测试分工（S6）

e2e 要用的 `data-*` 契约（沿用现有的不改名，新增的按下表；只规定挂在哪个组件上）：

| 属性 | 挂在 | 值 |
|---|---|---|
| `data-reader-root` | 阅读页根 `main`（替换 `.nr-root` 作为就绪标志） | — |
| `data-work-root` | 详情页根（替换 `.nd-main`） | — |
| `data-stage-mode` | 阅读舞台 | `scroll`、`paged-single`、`paged-spread` |
| `data-bars-open` | 阅读页根 | `true`、`false` |
| `data-bar-visible` | 顶栏与底栏 | `true`、`false` |
| `data-reader-action` | 栏上的按钮 | `back`、`toc`、`progress`、`settings`、`comments`、`listen`、`theme`、`return-jump` |
| `data-current-page`、`data-page-count` | 阅读舞台（分页） | 数字 |
| `data-reader-prose` | 正文容器 | — |
| `data-reader-measure-layer` | 离屏测量层（替换 `.nr-measure-layer`） | — |
| `data-reader-state` | 阅读舞台状态占位 | `loading`、`missing`、`unsupported` |
| `data-para-bubble`、`data-reader-paragraph-drawer`、`data-comment-input`、`data-comment-submit`、`data-comment-login`、`data-reader-refresh-revision`、`data-paged-chapter-comments`、`data-folio-style` | 沿用现有 | 现有取值 |
| `data-work-action` | 详情页主按钮 | `primary-read`；沿用 `data-work-start-reading` 作别名不保留 |

- 第一段（S4 完成后派）：迁移受影响的 dom 与 e2e 选择器，补假接口（评论写入、段评列表），写 14a、14b、14c、14e、14f 的真浏览器用例，跑并归类失败（产品缺陷、用例写错、环境）。第二段（S5 完成后派）：14g 与不能丢的缺口用例。子代理用自己的 worktree，只改测试与辅助函数；跑 e2e 不与主会话的构建同时进行。

## 9. 不做与风险

**已确认的假设（开发者 2026-12-09 同意）**：
1. 阅读页里的主题切换改的是站点外观（全站），不另做阅读区独立外观。（已同意）
2. 续读只用本机存档：显示“继续阅读 第N章”，不显示百分比；加入书架、书架人数不做（等 t06 的合同与接口）。
3. 本 Task 不改后端净化器：块 HTML 发布时存库，改净化器只影响之后发布的章；样式兼容现存形状。净化器的缺口（署名标记、无标题标注属性、双语顺序、脚注可点链接、待办勾选）记下，以后单独开 Task，并要决定是否对历史修订重建 HTML。
4. 手机按钮的 44px 触控目标依赖 w00063 t20；t20 没合入时先用现有最大档，不阻塞。
5. 阅读器是共享包 `nb-reader`，NeuroBook 应用以后用它做作者的读者视角阅读（开发者追加）。

**不做**：NeuroBook 应用里“作者以读者视角阅读”本身（本 Task 只保证包可复用；应用要从本地稿的 Markdown 生成块，净化器目前在 `nb-site-novels`，到时要抽到共享包，记为 w00062 的后续）、听书实现、书架与云端进度、点赞与举报、HTML、EPUB、MDX 来源、亮度与仿真翻页与音量键翻页、按钮之外的 nb-ui 库改动（归 t20）。

**风险**：
- 入口体积：任何从 `router.ts`、`app-context.ts`、`site.ts` 对 `@notnotype/nb-reader` 或站点 `src/reader/` 的静态引用都会进入口；S2、S4、S5、S7 各跑体积测试。
- 包的复用只靠接口保证：S3 做完后用一份“不给评论插槽、不给站点任何东西”的最小宿主（包自己的 dom 测试）挂一遍全部部件，证明脱离站点也能工作。
- 草稿 `NovelsReaderStage.vue` 1836 行，移植时若原样搬进包，可维护性差；移植时按块（纸面与章扉、滚动列表、分页与测高、双页）拆成内部子组件，对外契约不变。
- 分页换算法后 `tests/pagination.test.ts` 拆片用例删除，由 S1 的新单测代替；变异检查证明新单测能抓“拆块”。
- `ReaderPage.vue` 现有 2893 行含大量评论逻辑，S4 搬迁时漏接口动作是最大风险，用调研清单第 24 到 26 项逐条对到用例。
- 草稿 Stage 的离屏测量层与真实数据（长章、图片降级为占位）的交互只在样本上验过；长章（数百块）的首次分页耗时要在 S4 后用一条假长章实测，超过一帧预算时改为按需分页。
