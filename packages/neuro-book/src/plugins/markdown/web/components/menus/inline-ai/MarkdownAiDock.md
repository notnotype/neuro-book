---
标签: [state:inject]
别名: ["松烟墨收起条", "行内助手底条", "Inline AI Dock"]
---

# MarkdownAiDock

贴在稿纸底缘的 40px 高松烟墨器物收起条（[`workbench/inline-ai.md`](../../../../../../../../../docs/specs/workbench/inline-ai.md) 输出 3），替代旧版贴底半圆凸耳。点击展开呼吸式行内写作轻舱；四种活态随写作状态自动切换：

- **待命态**：`✦ 写作助手 · 随时交代` + 快捷键键帽（如 `Ctrl+J`）+ 向上展开箭头。
- **批注待改态**（存在未处理批注且无待收/生成中草稿）：琥珀印章与徽标 `N 条批注待改` + 快捷键键帽 + 向上展开箭头。
- **生成中收起活态**（流式生成期间被收起）：青蓝呼吸印章 + `正在改第 X/Y 处…` + `队列 N`（队列非空时）+ 微型 `■ 停下` 按钮（直接停止生成，不展开轻舱）+ 向上展开箭头。
- **绿笔待收态**（存在已写好待确认的改稿）：翡翠印章与徽标 `N 处绿笔待收` + 快捷键键帽 + 向上展开箭头。

## 布局与交互

- 固定高度 `40px`，外圆角 `--radius-panel`，印章 `29×29px` 圆角 `--radius-button-md`，键帽高 `20px`。窄屏（`<= 540px`）自动隐藏副提示文案，保留印章、主标签/活态徽标与操作按钮。
- 亮色态为深松烟墨漆器底（`color-mix` 派生，零字面颜色）配反白字；暗色态为微抬温润深石墨渐变底配清晰淡暖微边，不沉没进暗底。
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

- **默认 ↔ 悬停 / 按下**：外容器 `transform`（悬停上浮 `2px`，按下微缩）与 `box-shadow` 过渡，消费 `--motion-base` 与 `--ease-layout`；展开箭头上移消费 `--motion-fast` 与 `--ease-layout`。
- **松烟墨印章活态呼吸**：外环 `opacity` 与 `transform` 呼吸（待命/批注/绿笔 `calc(var(--motion-layout) * 7)`、生成中 `calc(var(--motion-layout) * 3)`，`--ease-loop`）；开启 `prefers-reduced-motion: reduce` 时静止。
- **与轻舱升落**：由宿主 `MarkdownInlineAi` 在同一底缘锚点容器用 `opacity`（`--motion-base`）与 `transform`（`--motion-move`、`--ease-layout`）衔接；减弱动效时仅保留淡入淡出。

`state:inject`：翻译端口。
