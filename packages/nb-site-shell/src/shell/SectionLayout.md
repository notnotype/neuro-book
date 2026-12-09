---
标签: [state:local]
---

# SectionLayout

“全高侧栏加右侧一节内容”的整页版式：账号站的账号各节与管理面板用它。侧栏里放什么（品牌、导航组、账号菜单）由插槽给；组件管尺寸、滚动与手机形态。

## 布局

宽屏：

- 版式占满窗口高度（`--nb-site-section-height`，默认 `100svh`），自己不滚。
- 左侧栏 232 像素（`--nb-site-section-rail-width`）：`--bg-sidebar` 底、右边一道 `--divider`。上是品牌，中间导航（装不下时自己纵向滚），下是账号区。
- 右侧是内容区（`<main>`），它自己滚，所以有确定的高度。内容列在右侧区域水平居中：默认 856 像素加两侧各 48 像素；`wide` 时取 1112 像素与“内容区宽减 32 像素”中较小的一个（两侧至少 16 像素；根元素恒为滚动条留着位置（宽度随系统，无头 Chrome 里是 10 像素，覆盖式滚动条的系统上是 0），所以 1440 像素宽的窗口两侧是 43 像素还是 48 像素取决于滚动条宽度；内容区宽减去 1112 的一半才是两侧留白）。内容区宽不含它自己的滚动条。
- 内容列是纵向弹性盒、至少与内容区一样高：插槽根元素设 `flex: 1` 就占满；设 `flex: 1 1 0` 与 `min-height: 0` 时内容不把页面撑高。中间隔着 `PageTransition` 时给它 `fill`。
- 品牌行与内容列顶边距相同（24 像素），页标题（`PageHeader`）与品牌行齐平。

960 像素以下侧栏收到 208 像素、内容两侧留 28 像素，`wide` 也一样：侧栏收窄多出的 24 像素正好补上两侧多留的 24 像素，`wide` 内容列跨过这个宽度时不会反着变宽。

720 像素以下：

- 侧栏变成钉在顶上的一条：第一行品牌与账号区（品牌不收缩，账号区用剩下的宽度），第二行是横向滑动的标签（两组之间一道竖线，不写组名、不画图标）。
- 页面跟着窗口滚，内容区不再自己滚。
- 标签排还能往某一边滑时，那一边渐隐。

## 交互

- 打开时、当前项换了之后、这一排的内容总宽变了之后（例如晚到的导航组），把标着 `aria-current="page"` 的导航项滚进横排，整个落在两边渐隐之外。只动这一排的 `scrollLeft`，不带动页面；打开时直接到位，之后平滑滚动，减弱动效时不平滑。宽屏时这一排不横向溢出，什么都不做。
- 组件不认识路由：换页时要回到顶部，由调用方调 `scrollToTop()`（与 `PageTransition` 配合时放在它的 `after-leave` 里）。

## 数据

```ts
type SectionLayoutProps = {
    /** 侧栏导航地标的名称 */
    navLabel: string;
    /** 内容列用宽档（管理面板）；默认 false */
    wide?: boolean;
};

type SectionLayoutSlots = {
    /** 侧栏顶上的品牌，通常是包着 BrandLockup 的链接 */
    brand?: () => unknown;
    /** 导航：若干 SectionNavGroup */
    nav?: () => unknown;
    /** 侧栏底部：账号菜单与它的状态行；手机宽时在第一行右端，按文档顺序从左到右排 */
    foot?: () => unknown;
    /** 内容列 */
    default?: () => unknown;
};

type SectionLayoutExpose = {
    /** 内容区与窗口都回到顶部（宽屏滚的是前者，手机宽滚的是后者） */
    scrollToTop(): void;
};
```

没有 emits。attribute 落到根元素。定位点：根 `data-nb-site-section-layout`，标签排 `data-nb-site-section-links`（可滑时另带 `data-nb-site-fade-start`、`data-nb-site-fade-end`），内容区 `data-nb-site-section-main`，内容列 `data-nb-site-section-page`（宽档另带 `data-nb-site-wide`）。

## 状态

版式本身没有状态切换的动效：内容的过渡由调用方放 `PageTransition`；标签排滚到当前项用浏览器的平滑滚动。渐隐跟着滚动位置直接出现与消失，它表示的是当下还能不能滑。

## 注意事项

- 手机宽时顶上那一条约 100 像素，包的 `tailwind.css` 给整页设了相应的 `scroll-padding-top`。
- 导航项要用 `aria-current="page"` 标当前项（`SectionNavLink` 如此），滚进横排按它找。
