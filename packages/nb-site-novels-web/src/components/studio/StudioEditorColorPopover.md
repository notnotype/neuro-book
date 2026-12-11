---
标签: [state:local, state:inject, env:portal]
---

# StudioEditorColorPopover

工具条里“文字与高亮颜色”的按钮与选色气泡。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26b。

## 布局

- 触发器是一个 `IconButton`（调色板图标），已有文字色或底色时为强调态。气泡里上下两组 `ColorSwatches`：文字颜色（首项“默认”，即清除文字色）、高亮底色（首项“清除”），中间一条分隔线。
- 触控布局（`touch`）色块用 `touch` 档，气泡最宽为视口宽减两侧边。

## 交互

选一色发出 `pick-text` 或 `pick-highlight`（`null` 表示清除）并关闭气泡。按钮与气泡内部的 `mousedown` 都被拦下，编辑器选区不丢。禁用时按钮置灰，外层容器仍可聚焦，让提示能出现。

## 数据

```ts
type StudioEditorColorPopoverProps = {
    textColors: readonly PaletteSwatch[];      // 色值是 6 位十六进制，由宿主采样（editor-palette.ts）
    highlightColors: readonly PaletteSwatch[];
    currentTextColor: string | null;
    currentHighlightColor: string | null;
    disabled?: boolean;                        // 默认 false
    buttonSize?: "sm" | "touch";               // 默认 "sm"
    side?: "top" | "bottom";                   // 默认 "bottom"
    touch?: boolean;                           // 默认 false
};
type StudioEditorColorPopoverEmits = {
    (event: "pick-text", color: string | null): void;
    (event: "pick-highlight", color: string | null): void;
};
```

无 slots、无 expose。

## 不支持

自定义取色；色板只有宿主给的那几色。

## 隐藏通道理由

- `state:local`：气泡的开合自己持有，选色后自己关闭。
- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:portal`：气泡内容由 nb-ui 渲染到 `body` 下。
