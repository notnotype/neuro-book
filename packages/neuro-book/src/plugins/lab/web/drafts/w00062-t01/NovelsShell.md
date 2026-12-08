---
标签: [state:local]
---

# NovelsShell

`w00062 t01` 第 4 轮可交互原型：`novels.neurobook.net` 的站点外壳，覆盖常规站点壳（1160px 居中容器、全宽背景与底线的粘性常驻顶栏、统一滚动内容区、单行安静页脚、移动端底部标签栏与保留的抽屉）、创作工作台紧凑壳与沉浸阅读器壳（720px 正文列宽）。缺省切页动效改为 `crossfade`（同格叠放、无实底背景、零位移淡入淡出）；页脚不再放延迟调试控件（已归位 Lab 控制栏）；用户中心 `/me` 重整为共享网格、4 档字号 + 1 处资料显示名例外、2 档字重（400/500）、零等宽字体、一节一张纸与定宽行轨道。

## 内部拆分

以下子组件全部放在同目录，其中前六件只靠 props 与插槽驱动、不依赖小说站业务语义，后续可直接抽为账号站与小说站共用的站点外壳包：

- `NovelsShellHeader`：通用粘性常驻顶栏（背景与底线全宽，内部 1160px 容器按 208px + 48px + 伸缩列与用户中心对齐；支持无搜索态、移动端底线显隐、品牌插槽、一级导航、居中搜索 / 移动端展开搜索条、右侧操作与用户插槽、底部 2px 进度条）。
- `NovelsShellUserMenu`：通用头像下拉菜单（支持 `block` 满宽左对齐、`chevronDirection`、`displayField`、`showNameOnMobile`、外观级联子菜单与未登录按钮）。
- `NovelsShellFooter`：通用单行安静页脚（1160px 容器与顶栏品牌左缘、头像菜单右缘对齐）。
- `NovelsShellBottomTabs`：通用移动端底部固定标签栏（`<= 720px` 显示）。
- `NovelsShellAccountLayout` / `NovelsShellSectionCard`：支持站点容器态（1160px 内 208px 定宽左导航 + 48px 固定间距 + 紧邻内容列，表单上限 720px、列表占满内容列）与全高侧栏态（232px `--bg-sidebar` + `--divider` 独立层级侧栏 + 48px 固定间距内容列）；支持左导航右侧等宽计数（0 不显示）与提示点、`<= 720px` 横滑圆角标签。
- `NovelsShellTransition`：通用过渡舞台（默认 `crossfade` 同格叠放无实底淡入淡出、过渡期锁最大高度、`prefers-reduced-motion: reduce` 保留纯 opacity 半时长；保留 `slide-short` / `slide-full` / `fade` / `slide` 供 Lab 对比；`--ns-motion-scale` 慢放倍率）。
- `NovelsShellBrandMark`：基于本地副本 `neurobook-mark.svg` 的 CSS mask 品牌徽记，随明暗主题自动跟随 `currentColor`。
- `NovelsShellBookCard` / `NovelsShellSkeleton` / `NovelsShellWorkbench` / `NovelsShellReader`：轻量占位视图与同版式骨架（支持 `sectionOnly` 含卡外页标题占位）。
- `NovelsShellMeProfile` / `NovelsShellMeSettings` / `NovelsShellMeLists`：用户中心 `/me` 五节内容组件（定稿扉页双卡 B 版式资料页、单一种 72px 左定宽标签 + 稿面实时预览的设置页、46×69 素纸小封面 + 定宽列轨道 + 例外徽标 + 楷体无框引文的书架/历史/评论列表与空态）。

## Props

```ts
type Props = {
    /** 初始页面；默认 "home"。 */
    initialRoute?:
        | "home"
        | "categories"
        | "search"
        | "work-detail"
        | "author"
        | "me"
        | "studio"
        | "workbench"
        | "admin"
        | "reader"
        | "not-found";
    /** 初始身份；默认 "admin"。 */
    initialRole?: "guest" | "user" | "admin";
    /** 移动端（<= 720px）导航形态；默认 "tabs"。 */
    mobileNav?: "tabs" | "drawer";
    /** 页面切换动效模式；默认 "crossfade"（保留 "slide-full" / "slide-short" / "fade" / "slide"）。 */
    transition?: "crossfade" | "fade" | "slide" | "slide-short" | "slide-full";
    /** 动效时长倍率；仅慢放截帧场景传入（如 8）；默认 1。 */
    motionScale?: number;
    initialLatencyMs?: 0 | 400 | 1500;
    /** 初始保持慢网加载中途（显示进度条与骨架）；默认 false。 */
    initialLoading?: boolean;
    /** 初始移动端抽屉是否展开；默认 false。 */
    initialDrawerOpen?: boolean;
    /** 初始作品 id；默认 "fog-harbor"。 */
    initialWorkId?: string;
    /** 初始用户中心分节 id；默认 "profile"。 */
    initialMeSection?: string;
    /** 初始管理页分节 id；默认 "reviews"。 */
    initialAdminSection?: string;
    /** 初始分类 id；默认 "all"。 */
    initialCategoryId?: string;
    /** 初始搜索词；默认 ""。 */
    initialSearchTerm?: string;
    /** `/me/profile` 账号资料版式（r4 已定稿 "b"，保留 prop 兼容 r3 场景）。 */
    profileVariant?: "a" | "b";
    /** 是否将用户中心各节切为空态；默认 false。 */
    meEmpty?: boolean;
};
```

## Expose

`NovelsShell` 暴露 `activeMobileNav`、`activeTransition`、`activeProfileVariant`、`isMeEmpty`、`latencyMs`、`role`、`route`、`isLoading`、`currentPathLabel`、`navigate`、`goBack`、`setAppearance`，供 Lab 台子控制条（`NovelsShellFixture`）实时切换状态。

## 状态与动效

- 顶栏、页脚、手机底部标签栏与分节左导航在常规切换时保持挂载不动，只过渡内容区或右侧内容列；切分节前同步将滚动位置复位到顶部。
- `crossfade`（默认）：新旧两页叠放于同一 CSS Grid 格子（`grid-area: 1 / 1`），无实底背景、零位移零缩放；旧页 `1→0` 消费 `--motion-base`、新页 `0→1` 消费 `--motion-enter`，同时开始；过渡期锁定容器最小高度为较高一方。
- `slide-short` / `slide-full` / `fade` / `slide`：保留旧模式供 Lab 控制栏对比。
- 慢网（400 / 1500ms）先淡入同版式骨架，数据到达后骨架原地交叠淡入换成真实内容。
- `prefers-reduced-motion: reduce` 下仍保留纯 `opacity` 淡入淡出、时长减半（因 `nb-ui` 将 `--motion-enter` 归零，入场回退到 `--motion-base` 140ms，退场为 `--motion-base * 0.5` 70ms）。
