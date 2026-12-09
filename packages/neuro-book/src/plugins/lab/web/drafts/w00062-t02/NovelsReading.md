---
标签: [state:local]
标题: 小说站阅读页原型
---

# NovelsReading

`w00062 t02` 第 1 轮可交互原型：覆盖 `novels.neurobook.net` 的**书籍详情页**（嵌套在 `w00062-t01` 站点外壳 `NovelsShellHeader` / `NovelsShellFooter` / `NovelsShellBottomTabs` 之中，1160px 居中内容轴）与**沉浸式章节阅读器**（无站点外壳，桌面 960px 宽幅暖白书纸，手机 390px 铺满无边）。

## 视觉方向

- 延续 `nbook` 暖色桌底（`--bg-main`）、实心书纸（`--page-surface`）、低噪器械（`--bg-sidebar` / `--toolbar-surface`）、强调蓝（`--accent-main` 仅用于唯一主操作与“当前”状态）、宋体稿面（`--font-display`）与黑体界面（`--font-ui`）。
- 排印表现力集中于阅读器的书纸与章扉（居中典籍与左齐轻扉两式）；详情页以素纸护封、平直等高目录网格与默认收起的评论区保持安静。
- 界面字号收束为 4 档（`12px` 元信息、`14px` 正文与控件、`16px` 区块与卷标题、`20px` 紧凑展示）加 1 个例外（`28px` 书名与章扉标题，手机收至 `24px`）；阅读正文按用户所选刻度独立渲染（`16 / 17 / 19 / 21px`，默认 `17px`）。字重仅使用 `400` 与 `500`；禁用等宽字体，数值统一使用 `tabular-nums`。

## 内部拆分

- `model.ts`：阅读页领域类型、阅读设置常量、目录分组与最新章切片、真实测高分页与双页配对、锚点页反查与评论追加纯函数。
- `samples.ts`：4 部样本作品（含《青灯录》3 卷 60 章及 2 章约 5000 字 20 段完整正文、无阅读记录《霜林纪》、已完结《归屿册》、评论关闭《墨水亭杂记》）、作品/章节/段落评论样本与示例读者。
- `NovelsReadingCover.vue`：素纸精装护封占位（零字面颜色、内墨线随主题变量变化）。
- `NovelsReadingComments.vue`：作品评论、章末评论与段评共用的评论列表与发表区，支持楼中楼回复、评论关闭态、空态与未登录引导。
- `NovelsReadingSettings.vue`：阅读设置内容表单（桌面由 `Popover` 承载，窄屏由底部 `Drawer` 承载）。
- `NovelsReadingWork.vue`：书籍详情页，支持版式 A（单列头区在上、目录满列三栏、评论在下方折叠）与版式 B（桌面左栏 340px 粘性扉页、右栏标签页切换目录与评论）；`<= 720px` 均退为单列。
- `NovelsReadingReader.vue`：沉浸式章节阅读器，支持连续滚动、单页分页与宽屏（`>= 1160px` 且未开抽屉）双页对开，桌面右侧平滑并栏段评抽屉（正文列宽锁定不重排），目录抽屉，以及移动端 A（顶部常驻细条）/ B（点击正文中部唤出/收起上下双栏）。
- `NovelsReading.vue`：原型入口，管理内部路由状态、书架收藏、阅读进度、评论数据、阅读设置、模拟延迟与登录引导 `ModalDialog`（不写入 `localStorage`）。
- `NovelsReadingFixture.vue` / `fixtures.ts`：Component Lab 挂载台子、演示控制栏与场景登记。

## Props

```ts
type Props = {
    /** 初始视图："work" 书籍详情页 / "reader" 章节阅读器。 */
    initialView?: "work" | "reader";
    /** 初始作品 id；默认 "qingdeng-lu"。 */
    initialWorkId?: string;
    /** 初始章节 id；默认 "ch-38"。 */
    initialChapterId?: string;
    /** 初始身份；默认 "user"。 */
    initialRole?: "guest" | "user";
    /** 详情页版式："a" 单列纵排 / "b" 桌面两栏粘性左扉。 */
    workLayout?: "a" | "b";
    /** 手机端阅读器操作形态："bar" 顶部常驻细条 / "immersive" 点击正文中部唤出上下双栏。 */
    mobileBarMode?: "bar" | "immersive";
    /** 初始沉浸态下移动端上下栏是否展开；仅 mobileBarMode="immersive" 有效。 */
    initialImmersiveBarsOpen?: boolean;
    /** 初始阅读方式；默认 "scroll"。 */
    initialReadingMode?: "scroll" | "paged-single" | "paged-spread";
    /** 初始打开的阅读器抽屉；默认 "closed"。 */
    initialDrawer?: "closed" | "paragraph" | "chapter" | "toc";
    /** 初始聚焦的段评段落 key；默认 "p-1"。 */
    initialParagraphKey?: string | null;
    /** 初始是否打开阅读设置浮层；默认 false。 */
    initialSettingsOpen?: boolean;
    /** 初始是否处于加载中骨架态；默认 false。 */
    initialLoading?: boolean;
    /** 初始模拟延迟（毫秒）；默认 0。 */
    initialLatencyMs?: 0 | 400 | 1500;
};
```

## 状态与动效

- **详情页 ↔ 阅读器切换**：纯 `opacity` 淡入淡出，退场 `--motion-fast`、入场 `--motion-base`（`--ease-layout`），切换后将目标滚动容器同步归顶。
- **卷折叠与版式 A 作品评论区展开/收起**：复用 `Collapsible` 的高度与透明度过渡（`--motion-move`、`--ease-layout`），箭头图标同步旋转 `transform`（`--motion-move`、`--ease-layout`）；动画结束后不裁切内部焦点环。
- **切章（滚动 / 分页）**：新章正文容器先归顶并按 `opacity` 淡入（`--motion-base`、`--ease-layout`）；加载中先展示同列宽 `Skeleton` 骨架占位，就绪后原地淡入替换。
- **分页翻页（单页 / 双页）**：仅过渡 `opacity` 与短横向 `transform: translateX`（方向随前后翻页推进，`--motion-fast` / `--motion-move`、`--ease-layout`）；减弱动效下 `transform` 收为 `none`，保留纯 `opacity` 过渡。
- **桌面右侧段评并栏抽屉**：右侧面板以 `transform: translateX` 与 `opacity` 滑入/滑出，主阅读舞台同步过渡 `padding-right`（`--motion-layout`、`--ease-layout`）；正文列宽锁定为用户所选档位（`640 / 700 / 760px`），视口空间充足时纸面宽度恒定、仅平滑平移，窄于纸面时优先收窄纸面而不重排正文列宽。
- **手机沉浸上下操作栏（模式 B）**：顶栏 `translateY(-100%) ↔ 0`、底栏 `translateY(100%) ↔ 0` 并叠 `opacity`（`--motion-move`、`--ease-layout`）；减弱动效下收去位移，仅淡入淡出。
- **段落评论数气泡**：固定占据正文行右侧独立轨道，有评段落常驻，无评段落仅随悬停/聚焦过渡 `opacity`（`--motion-fast`），不推动周围文字。
- **阅读进度条（连续滚动）**：复用 `Progress`，指示填充由 `transform` 驱动（`--motion-move`、`--ease-layout`）；高频滚动读数不做额外位移动效。
- **阅读设置浮层与目录/手机抽屉**：分别由 nb-ui `Popover` 与 `Drawer` 提供标准入退场编排与焦点管理。
- **首次挂载**：已处于开启状态的抽屉与视图直接呈现于终态，不额外播入场位移动画。
