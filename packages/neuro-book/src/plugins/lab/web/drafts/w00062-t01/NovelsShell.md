---
标签: [state:local]
---

# NovelsShell

`w00062 t01` 第 1 轮可交互原型：`novels.neurobook.net` 的站点外壳，覆盖常规站点壳（常驻顶栏、独立滚动内容区、常驻页脚、可选移动端底栏）、创作工作台紧凑壳与沉浸阅读器壳（720px 正文列宽），通过组件内部状态模拟全站路由跳转，并支持 `mobileNav`（`tabs` / `drawer`）与 `transition`（`fade` / `slide`）及模拟网络延迟（`0` / `400` / `1500ms`）实时切换。

## 内部拆分

以下子组件全部放在同目录，其中前五件只靠 props 与插槽驱动、不依赖小说站业务语义，后续可直接抽为账号站与小说站共用的站点外壳包：

- `NovelsShellHeader`：通用常驻顶栏（品牌插槽、一级导航、桌面常驻搜索 / 移动端展开搜索条、右侧操作与用户插槽、移动端 `tabs`/`drawer` 切换、底部 2px 进度条）。
- `NovelsShellUserMenu`：通用头像下拉菜单（含可选外观级联子菜单与未登录按钮）。
- `NovelsShellFooter`：通用常驻页脚（品牌名、外链 / 内链按钮、`#extra` 扩展槽）。
- `NovelsShellBottomTabs`：通用移动端底部固定标签栏（`<= 720px` 显示）。
- `NovelsShellAccountLayout` / `NovelsShellSectionCard`：对齐账号站视觉的“左侧粘性分节导航 + 右侧无框分节卡片”单页滚动布局（`<= 720px` 折叠为顶部粘性横向 `Tabs`，带滚动监听高亮与平滑锚点跳转）。
- `NovelsShellBrandMark`：基于本地副本 `neurobook-mark.svg` 的 CSS mask 品牌徽记，随明暗主题自动跟随 `currentColor`。
- `NovelsShellBookCard` / `NovelsShellSkeleton` / `NovelsShellWorkbench` / `NovelsShellReader`：本轮轻量占位视图与同版式骨架。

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
    /** 页面切换动效模式；默认 "fade"。 */
    transition?: "fade" | "slide";
    /** 初始模拟网络延迟（ms）；默认 0。 */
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
};
```

## Expose

`NovelsShell` 暴露 `activeMobileNav`、`activeTransition`、`latencyMs`、`role`、`route`、`isLoading`、`currentPathLabel`、`navigate`、`setAppearance`，供 Lab 台子控制条（`NovelsShellFixture`）实时切换状态。

## 动效与无障碍

- 顶栏与页脚在常规站点页之间保持挂载不动，只对内容区执行过渡（`fade` 或按路由深度/顺序推导方向的 `slide`）。
- 顶栏滚动离顶后底色平滑切换为 `--toolbar-surface`，移动端搜索条展开、底栏指示线、分节卡片保存状态与加载进度条均有过渡。
- 所有位移动效与平滑滚动均尊重 `prefers-reduced-motion: reduce`。
