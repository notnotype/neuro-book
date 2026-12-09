---
标签: [state:local]
---

# PageTransition

整页切换的“先淡出再淡入”：旧页淡出时新页已经挂上、叠在原位但还看不见，旧页淡完新页才淡入。两页的文字不会同时看得见，中间有一瞬只剩纸面。页面没有位移与缩放。

它只做过渡，不认识路由：哪两次渲染算两页，由插槽根元素的 `key` 决定。

## 用法

默认插槽放**一个**带 `key` 的单根元素；`key` 变了就过渡，没变只是原地更新。

```vue
<PageTransition fill @after-leave="layout?.scrollToTop()">
    <div :key="route.name">…</div>
</PageTransition>
```

过渡类挂在插槽根元素上。调用方不要在这个元素上写自己的 `transition`、`opacity` 或 `position`，否则与过渡规则相互覆盖。插槽根是一个组件时，它的模板根上不放注释：开发构建里注释让组件变成多根，过渡不生效。

## 布局与时序

容器是纵向弹性盒，平时只有一页。

| 时刻 | 旧页 | 新页 | 容器高度 |
|---|---|---|---|
| 换 `key` | 开始淡出（`--motion-fast`），设 `inert`、不接指针 | 绝对定位叠在顶上，不透明度 0 | 按旧页 |
| 旧页淡完（`after-leave`） | 移出页面 | 回到正常排版，开始淡入（`--motion-enter`、`--ease-layout`） | 按新页 |
| 新页淡完 | | 落定 | 按新页 |

- 高度只在旧页已经全透明时换，所以长页切短页时，滚动位置不会在旧页还看得见时被浏览器截断。回到顶部也应放在 `after-leave` 里做。
- 新页比旧页高时，超出的部分在旧页离开前被裁掉，不撑出滚动条。
- 还没过渡完又换了 `key`：在场的旧页里最早那一个继续占高度，其余叠在上面；`after-leave` 只在最后一个旧页离开时发一次。
- 首次挂载不过渡。
- 减弱动效时只留短淡化、不设延迟：旧页 `--motion-base` 的一半，新页 `--motion-base`，两者同时开始。

`fill` 时容器在纵向弹性盒的父级里长满剩余高度（`flex: 1 0 auto`），并把高度交给插槽根：根元素设 `flex: 1` 占满；根元素设 `flex: 1 1 0` 与 `min-height: 0` 时内容不会把页面撑高（内部自己滚的表格页用这种）。父级不是纵向弹性盒时 `fill` 没有效果。

样式在包的 `tailwind.css` 里（过渡类属于调用方的作用域，不能 scoped），宿主要导入它。

## 数据

```ts
type PageTransitionProps = {
    /** 在纵向弹性盒的父级里撑满剩余高度；默认 false */
    fill?: boolean;
};

type PageTransitionEmits = {
    /** 旧页已经全透明并移出页面、新页开始淡入时发出；容器高度此刻已按新页 */
    "after-leave": [];
};

type PageTransitionSlots = {
    /** 一个带 key 的单根元素 */
    default?: () => unknown;
};
```

过渡进行中容器带 `data-nb-site-transitioning`（值为空串），落定后去掉；测试要先等它消失再读页面，过渡期间页面上有两份内容。容器另带 `data-nb-site-transition`。没有 expose。attribute 落到容器。

## 不支持

- 不支持按进退方向换动效、位移或缩放。
- 不支持多根插槽内容。
