---
标签: []
---

# InlineNotice

字段或一行操作旁的一句状态：图标加一行状态色的字，例如输入框下的“名字已被占用”、保存键旁的“已保存”。它是文档流里的一行字，不是横幅：不带底色、边线和关闭键，也不进队列。整块区域或页面顶部的常驻状态用 [`Banner`](Banner.md)（计划退役，新界面优先用本组件加预留位置），会自己消失的提示用 `Notification`。

## 布局与交互

- 一行：左边是 `--text-xs` 大小的图标（`iconClass` 缺省按 `tone` 取），右边是默认插槽的文字，单行、超出截断；文字被截断时根上的 `title` 给全文（`title` 是插槽文字的纯文本）。文字应当不超过一行，要写长说明的地方不要用它。
- 字色是状态色往正文色混一截（75% 状态色加 25% 正文色，与源码高亮同一配方），在面板底上保持 4.5:1；图标同色。
- `visible` 为 `false` 时这一行仍占着高度，但不渲染图标与文字（出现与消失是透明度过渡，`--motion-fast`，减弱动效时直接换）。调用方用这种“预留位置”的写法，下面的字段不会因为提示出现与消失而被推动（`Banner` 退役就是因为条件插拔会推动内容）。调用方愿意用 `v-if` 时也行，但这时周围内容会动，由调用方负责。
- 读屏：`role` 缺省 `status`（行内字段提示会随输入反复出现，`alert` 会打断输入）；需要立即播报的调用方自己传 `role="alert"`。`id` 等属性透传到根，字段用 `aria-describedby` 指向它。根一直在文档里，`visible` 为 `false` 时它是空的：实时区域先在、后有字，读屏才稳定播报；`aria-describedby` 读到的描述也随之为空（藏起来的文字照样会算进描述，所以不藏、直接拿掉）。
- 没有交互：不接收焦点，不响应点击。

## 合同

单根 `<div>`：`class`、`style`、`data-*`、ARIA 属性透传到根。`data-inline-notice` 写在根上，`data-tone` 是当前色调。

## 数据

```ts
type InlineNoticeTone = "info" | "success" | "warning" | "danger";

interface InlineNoticeProps {
    /** 色调；默认 "warning" */
    tone?: InlineNoticeTone;
    /** 图标；默认按色调取 */
    iconClass?: string;
    /** 是否显示；false 时只占位置、不渲染内容；默认 true */
    visible?: boolean;
}
// 插槽：default（一行文字）
```

## 状态

没有内部状态。组件没有禁用、加载或错误覆盖态；出现与消失只由 `visible` 控制。
