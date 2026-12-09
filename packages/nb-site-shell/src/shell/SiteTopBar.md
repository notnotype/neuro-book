---
标签: [state:local]
---

# SiteTopBar

站点顶栏的版式：品牌、主导航、搜索框、右端操作四个位置，以及手机宽时的收法。里面放什么、点了做什么都是调用方的。

## 布局

- 顶栏钉在滚动容器顶上（页面跟着窗口滚时，包的 `tailwind.css` 给整页设了相应的 `scroll-padding-top`），`--bg-main` 底、下面一道 `--divider`。内容限宽 1160 像素居中（`--nb-site-top-bar-max-width`），高 58 像素。
- 宽屏：品牌列定宽 208 像素，隔 48 像素后依次是导航、搜索（在剩余宽度里居中，最宽 340 像素）、右端操作。960 像素以下品牌列按内容宽。
- 720 像素以下（高 54 像素）：左边品牌；右边依次是搜索图标、操作。导航不显示。搜索框收起。**操作插槽里哪些东西在手机上不显示，由调用方自己用样式收**（例如“写作”按钮）。

## 交互

手机宽时的搜索由本组件做：

- 点搜索图标，搜索框原地铺满顶栏（不推动下面的内容），焦点进里面的第一个 `input`。
- 点取消或按 Escape 收起，焦点回到搜索图标。输入法组字中的 Escape 不收。
- 焦点移到搜索条外面（Tab、Shift+Tab 走到被它盖住的品牌与按钮）时收起，焦点留在去处。
- 搜索插槽里的表单提交时收起，焦点不挪（页面随后跳走）。插槽里请用 `<form>`；不用表单时提交后调 `closeSearch()`。
- 宽屏时搜索框一直在，上面几条不起作用。

搜索插槽只渲染一份，两种宽度之间输入的内容不丢。

## 数据

```ts
type SiteTopBarProps = {
    /** 手机宽时搜索图标的名称；有 search 插槽时要给 */
    searchLabel?: string;
    /** 手机宽时收起搜索条的按钮文字；有 search 插槽时要给 */
    searchCloseLabel?: string;
};

type SiteTopBarSlots = {
    brand?: () => unknown;
    /** 主导航；地标（`<nav aria-label>`）由调用方写 */
    nav?: () => unknown;
    /** 搜索表单；不给时没有搜索图标 */
    search?: () => unknown;
    /** 右端：写作、头像菜单或登录等 */
    actions?: () => unknown;
};

type SiteTopBarExpose = {
    /** 收起手机宽的搜索条，不挪焦点 */
    closeSearch(): void;
};
```

没有 emits。attribute 落在根元素 `<header>`。定位点：根 `data-nb-site-top-bar`，搜索框外层 `data-nb-site-search`（展开时另带 `data-nb-site-search-open`），搜索图标 `data-nb-site-search-toggle`。

## 状态

手机宽的搜索条按 `--motion-fast`、`--ease-layout` 淡入淡出，没有位移，减弱动效时照常。

## 不支持

不带加载进度条、滚动后换底色与抽屉菜单。
