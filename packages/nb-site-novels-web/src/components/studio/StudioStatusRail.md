---
标签: [state:inject, env:responsive]
---

# StudioStatusRail

写作区顶部固定高度的状态轨（桌面 44 像素、手机 52 像素），七种状态原位切换而不改变高度。行为合同是 [`site.novels`](../../../../../docs/specs/site/novels.md) 输出 26e。状态的判定在 `studio-model.ts` 的 `resolveRailState`，本组件只画。

## 布局

- 内行宽度同稿面（720，专注态 760），居中；左侧是卷与状态、字数、“当前 / 上限”徽标（达到上限 80% 起）与私有批注数，右侧是保存戳位：贴图提示（`notice`）、保存中、有未保存的改动、保存失败、写不出、已保存。
- 只读与冲突占整行：只读给原因与“去作品设置”，冲突给“载入服务端稿”“覆盖保存”。
- 超过字数上限时字数用危险色。

## 交互

- 内行切换用淡入淡出（`out-in`），根元素的 `data-state` 立即变化，测试读它而不读内行文字。
- 失败时给“重试”（可重试时）或“关闭提示”；格式错误的批注标签只给提示文字。

## 数据

```ts
type StudioStatusRailProps = {
    state: StudioRailState; hasDraft: boolean; compact: boolean; focus: boolean; volumeTitle: string; statusText: string;
    wordCount: number; codePointCount: number; showLimit: boolean; overLimit: boolean; commentCount: number;
    savedLabel: string; message: string; retryable: boolean; notice: string; readonlyReason: string;
};
```

事件：`load-remote`、`overwrite-remote`、`retry`、`dismiss`、`open-settings`。挂的 `data-*`：`data-studio-status-rail`（带 `data-state`）、`data-studio-word-count`（数字带千分位，单位在元素外）、`data-studio-limit-badge`、`data-studio-note-count`、`data-studio-save-stamp`、`data-studio-paste-notice`、`data-studio-save-retry`、`data-studio-rail-dismiss`、`data-studio-load-remote`、`data-conflict-reload`、`data-studio-overwrite-remote`。

## 隐藏通道理由

- `state:inject`：经 `useNovelsText()` 取界面文案。
- `env:responsive`：高度与分隔线随 `compact` 变。
