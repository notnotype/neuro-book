---
标签: [state:inject]
别名: ["行内助手底条", "象牙玉镇收起条", "Inline AI Dock"]
---

# MarkdownAiDock

贴在稿纸底缘的 38px 温润器物收起条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 3），采用宣纸暖纸浮岛与浅晕瓷印语言。点击展开呼吸式行内写作轻舱；四种活态随写作状态自动切换：

- **待命态**：浅青黛瓷印 + `写作助手` + `随时交代` + 柔底无框快捷键键帽（如 `Ctrl+J`）+ 向上展开箭头。
- **批注待改态**（存在未处理批注且无待收/生成中草稿）：浅琥珀瓷印 + `写作助手` + 徽标 `N 条批注待改`（省略冗长副提示）+ 键帽 + 向上展开箭头。
- **生成中收起活态**（流式生成期间被收起）：浅青蓝瓷印（唯一开启柔和脉搏环）+ `正在改第 X/Y 处…` + `队列 N`（队列非空时）+ 微型 `■ 停下` 按钮（直接停止生成，不展开轻舱）+ 向上展开箭头。
- **改稿待收态**（存在已写好待确认的改稿）：浅翡翠瓷印 + `写作助手` + 徽标 `N 处改稿待收`（省略冗长副提示）+ 键帽 + 向上展开箭头。

## 布局与交互

- 固定高度 `38px`，外圆角 `--radius-panel`（`12px`），瓷印 `28×28px` 圆角 `--radius-button-md`（`8px`），键帽高 `20px`。窄屏（`<= 540px`）自动隐藏待命态副提示文案。
- 亮色态为温润象牙白浮岛（90% `--surface-elevated` + 10% `--bg-sidebar` + 8px `--overlay-blur` + 暖纸柔影，零字面颜色）；暗色态为沉暖抬升玉匣（88% `--bg-input` + 12% `--bg-hover` + 13% 柔环），稳稳浮于暗稿纸之上。
- 主区域为可聚焦按钮（`data-inline-ai-dock`），微型停下钮为同级按钮（`data-inline-ai-dock-stop`），无嵌套交互元素；按下均阻止默认行为以免清空正文选区。

## 数据

```ts
interface MarkdownAiDockProps {
    /** 本章未处理的批注条数。 */
    comments?: number;
    /** 收起来、还没定完的改稿处数。 */
    pending?: number;
    /** 收起来的改稿正在流式生成中。 */
    busy?: boolean;
    /** 生成中当前正在改第几处（从 1 起）。 */
    activeIndex?: number;
    /** 本轮改稿总处数。 */
    totalPlaces?: number;
    /** 当前待发队列条数。 */
    queued?: number;
    /** 快捷键显示文案（例如 Ctrl+J / ⌘J）。 */
    shortcut: string;
}

type MarkdownAiDockEmits = {
    (event: "open"): void;
    (event: "stop"): void;
};
```

没有插槽与 expose。未声明的 attribute 落到外层容器上。

## 状态

- **默认 ↔ 悬停 / 按下**：外容器 `transform`（悬停轻抬 `1.5px`，按下微缩）与 `box-shadow` 过渡，消费 `--motion-base` 与 `--ease-layout`；展开箭头上移消费 `--motion-fast` 与 `--ease-layout`。
- **生成态脉搏环**：仅 `generating` 态在瓷印外缘开启柔和脉搏（`calc(var(--motion-layout) * 3.5)`、`--ease-loop`），其余三态保持静止；开启 `prefers-reduced-motion: reduce` 时全部静止。
- **与轻舱升落**：由宿主 `MarkdownInlineAi` 在同一底缘锚点容器用 `opacity`（`--motion-base`）与 `transform`（`--motion-move`、`--ease-layout`）衔接；减弱动效时仅保留淡入淡出。

`state:inject`：翻译端口。
