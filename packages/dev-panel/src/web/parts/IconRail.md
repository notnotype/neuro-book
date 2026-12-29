---
标签: []
---

# IconRail

左缘 `52px` 的图标轨：全站顶层去处在上，系统状态与明暗在下。窄于 `1024px` 时外壳不渲染它，去处由抽屉里的 `PanelNav` 给。

## 布局

- 上段依次是首页与收件箱、此刻、工作树、产物、文档、现场。下段只有 `status` 插槽（外壳放 `ShellStatus`）与明暗切换。新建、搜索、侧栏开关在岛头，这里不放第二份。
- 角标：首页写等你处理的件数（琥珀色），此刻写在干活的代理数并亮绿点，现场写在跑的数。没读到（`null`）时不画，也不写 0。
- 每颗按钮 `36×36px`，点击区 `44px`；选中态是浮起的纸块。

## 交互

- 除工作树以外都是真实 `<a href>`：普通左键发 `select-context`，中键与带修饰键的点击交给浏览器。工作树没有自己的页，是按钮。
- 明暗切换点一下就在亮与暗之间换，发 `toggle-appearance`；右键（或键盘的菜单键）打开小菜单选亮、暗、跟随系统，发 `set-appearance`。

## 数据

```ts
interface IconRailProps {
    activeContext: RailContext;
    /** 等你处理的件数；null 是还没读到 */
    pending?: number | null;
    /** 在干活的代理数；null 是读不到 Orca */
    working?: number | null;
    workCount?: number;
    liveCount?: number;
    appearance: Appearance;
    /** 跟随系统时换算出来的实际明暗 */
    resolvedAppearance: "light" | "dark";
}
interface IconRailEmits {
    (event: "select-context", context: RailContext, href: string | null): void;
    (event: "toggle-appearance"): void;
    (event: "set-appearance", value: Appearance): void;
}
interface IconRailSlots {
    status?: () => unknown;
}
```

没有 `expose`；attrs 落到根 `<nav>`。底色与阴影的过渡用 `--motion-fast` 与 `--ease-layout`；减弱动效时绿点不呼吸，只留实心点。不读路由、不读写 `localStorage`、不发请求。
