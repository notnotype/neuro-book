---
标签: ["state:local"]
---

# SidebarResizer

左侧导航浮岛与主浮岛之间缝里的拖宽把手。只在桌面（`>= 1024px`）固定停靠时由外壳渲染；浮层速览、收起与窄屏抽屉没有。

## 布局与状态

绝对定位在侧栏槽右缘，命中宽 `10px`，盖住 `8px` 的缝，不占布局。常态全透明；悬停时居中出现 `2px × 36px` 的胶囊线，键盘聚焦与拖拽中换成 `--accent-main`。过渡只含透明度与底色。

## 交互

- 指针拖拽（`setPointerCapture`），松手、取消、丢失捕获或组件卸载时结束；没移动过不提交。
- 双击、`Enter`、`0` 回缺省宽度。
- `ArrowLeft` / `ArrowRight` 每次 `16px`，按住 `Shift` 为 `48px`；`Home` 到最小，`End` 到当前视口的最大。
- `role="separator"`、`aria-orientation="vertical"`，带 `aria-valuemin` / `aria-valuemax` / `aria-valuenow`。

## 数据

```ts
interface SidebarResizerProps {
    width: number;          // 当前画出来的宽度
    max: number;            // 当前视口的最大宽度
    defaultWidth: number;   // 复位目标
}

interface SidebarResizerEmits {
    (event: "resize", width: number): void;      // 拖拽中的实时宽度
    (event: "commit", width: number): void;      // 定下来的宽度，由宿主持久化
    (event: "dragging", active: boolean): void;  // 宿主据此关掉宽度过渡与文本选择
}
```

没有插槽与 `expose`。

## 不支持

不读写 `localStorage`；宽度范围见 `host/nav.ts`。
