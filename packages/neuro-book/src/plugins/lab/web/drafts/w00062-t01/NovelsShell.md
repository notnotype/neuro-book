---
标签: [state:local]
---

# NovelsShell

`w00062 t01` 第 3 轮可交互原型：`novels.neurobook.net` 的站点外壳，覆盖常规站点壳（全宽常驻顶栏、独立滚动内容区、常驻页脚、移动端底部标签栏与保留的抽屉）、创作工作台紧凑壳与沉浸阅读器壳（720px 正文列宽）。缺省切页动效已定为 `slide-full`（整页推入）；第 3 轮重画用户中心 `/me` 五个分节的卡片内部内容（`profile` 提供 `a`/`b` 两套候选版式、`settings` 带实时预览与零位移保存反馈、`shelf`/`history`/`comments` 统一列表行高与列对齐并补齐空态）。

## 内部拆分

以下子组件全部放在同目录，其中前五件只靠 props 与插槽驱动、不依赖小说站业务语义，后续可直接抽为账号站与小说站共用的站点外壳包：

- `NovelsShellHeader`：通用常驻顶栏（支持全宽与无搜索态 flex 布局、可选移动端底线显隐、品牌插槽、一级导航、桌面居中搜索 / 移动端展开搜索条、右侧操作与用户插槽、底部 2px 进度条）。
- `NovelsShellUserMenu`：通用头像下拉菜单（支持 `block` 满宽左对齐、`chevronDirection`、`displayField`、`showNameOnMobile`、外观级联子菜单与未登录按钮）。
- `NovelsShellFooter`：通用常驻页脚（默认全宽与顶栏、左导航左缘对齐）。
- `NovelsShellBottomTabs`：通用移动端底部固定标签栏（`<= 720px` 显示）。
- `NovelsShellAccountLayout` / `NovelsShellSectionCard`：对照账号站 `SiteShell.vue` / `AccountSection.vue` 的“216px 左分节导航 + 右侧居中单节卡片”一节一页布局，支持多分组、`#rail-header`/`#rail-footer`、`scrollMode="self"|"outer"` 与 `<= 720px` 横滑圆角标签。
- `NovelsShellTransition`：通用方向性过渡舞台（`slide-short` 交叠短横移、`slide-full` 整页推入、保留 `fade`/`slide`、慢网骨架就地淡入 `resolve`、过渡期间 `overflow: hidden`、`--ns-motion-scale` 慢放倍率）。
- `NovelsShellBrandMark`：基于本地副本 `neurobook-mark.svg` 的 CSS mask 品牌徽记，随明暗主题自动跟随 `currentColor`。
- `NovelsShellBookCard` / `NovelsShellSkeleton` / `NovelsShellWorkbench` / `NovelsShellReader`：轻量占位视图与同版式骨架（支持 `sectionOnly` 单节卡片骨架）。
- `NovelsShellMeProfile` / `NovelsShellMeSettings` / `NovelsShellMeLists`：用户中心 `/me` 五节内容组件（只读账号资料 `a`/`b` 双版式、带固定高度实时预览的小说站设置表单、统一小封面与等高列的书架/历史/评论列表与空态）。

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
    /** 页面切换动效模式；默认 "slide-full"（保留 "slide-short" / "fade" / "slide"）。 */
    transition?: "fade" | "slide" | "slide-short" | "slide-full";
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
    /** `/me/profile` 账号资料版式候选；默认 "a"。 */
    profileVariant?: "a" | "b";
    /** 是否将用户中心各节切为空态；默认 false。 */
    meEmpty?: boolean;
};
```

## Expose

`NovelsShell` 暴露 `activeMobileNav`、`activeTransition`、`activeProfileVariant`、`isMeEmpty`、`latencyMs`、`role`、`route`、`isLoading`、`currentPathLabel`、`navigate`、`goBack`、`setAppearance`，供 Lab 台子控制条（`NovelsShellFixture`）实时切换状态。

## 状态与动效

- 顶栏、页脚、手机底部标签栏与分节左导航在常规切换时保持挂载不动，只过渡内容区或右侧单节卡片。
- `slide-short`：交叠短横移（新层 40px 淡入 `--motion-enter` / `--ease-layout`，旧层反方向 24px 淡出 `--motion-base` / `--ease-layout`）。
- `slide-full`：整页推入（新层 100% 实底推入，旧层反方向推出 33.333% 并降 `opacity` 至 `0.42`，`--motion-layout` / `--ease-layout`）。
- 慢网（400 / 1500ms）先按方向横移进同版式骨架，数据到达后骨架原地交叠淡入换成真实内容（不再横移）。
- `prefers-reduced-motion: reduce` 下两档均退化为仅 `opacity` 交叠淡入淡出（保留 `--motion-base` / `--motion-fast`）。
