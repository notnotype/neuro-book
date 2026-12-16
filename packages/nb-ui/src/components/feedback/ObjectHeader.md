---
标签: [state:inject]
---

# ObjectHeader

编辑一个对象（场景、剧情线、视角）的窗口的抬头：顶上一条拖动条写对象种类，右端放操作与关闭按钮；下面是对象的名字一档与名字下的一句话。`FloatingWindow` 给了 `kind` 时用它画窗头；它也能单独放进别的容器（例如 `Splitter` 面板里的对象详情），不需要对话框外框。

## 布局与交互

- 拖动条一行高同 `sm` 控件：左边是 `kind`（`--text-xs`、`--text-muted`、单行截断、不可选），右端依次是 `header-extra` 插槽与关闭按钮（`closable`）。
- 名字一档（`heading` 插槽，`--text-xl`、`--weight-strong`）：放一个 `Input variant="inline"`，它的字号字重从这里继承。再下面是名字下的一句话（`subheading` 插槽，`--text-sm`、`--text-secondary`）：放 `Textarea variant="inline"`、`autosize`。两个插槽不给就不画那一行。
- `dragHandle` 为真时整条抬头是窗口的拖动区域（根上写 `data-dialog-drag`，`FloatingWindow` 的拖动按它找），`kind` 一行给出移动光标；按钮与输入控件照常操作。
- `inset` 为真时抬头自带左右留白 `--nb-dialog-pad-inline`（缺省 `--panel-p` 加 `--space-4`）与上下留白 `--space-4`，关闭按钮离右边 `--space-4`；调用方想要窄档时写 `--nb-dialog-pad-inline: var(--panel-p)`。不给 `inset` 时抬头不留白，留白由外面的容器给（`FloatingWindow` 不贴满窗宽时就是面板自己的内边距）。
- `closeDisabled` 禁用关闭按钮（例如正在保存时），点击发 `close`；`closeLabel` 是关闭按钮的读屏名字与悬停提示，不给取翻译端口的“关闭”。
- 读屏名字不在这里：`FloatingWindow` 的 `title`（reka 的 `DialogTitle`）留在对话框外框里。这个组件不依赖 reka 的对话框上下文，放在没有对话框的容器里也能画。

## 合同

单根 `<header>`：`class`、`style`、`data-*` 透传到根（`DialogSurface` 靠它写 `data-dialog-object-header`、滚动后的分隔线与 `headerClass`）。下面的属性是测试与 e2e 在读的合同，不要改名：`data-dialog-kind`（种类一行）、`data-dialog-heading`、`data-dialog-subheading`、`data-dialog-drag`（根，拖动区域）。名字里的 `dialog` 是历史：它们先写在对话框外框里，e2e 与 `FloatingWindow` 测试都读这几个名字。

转发 `heading`、`subheading` 插槽的调用方用 `<template v-if="$slots.heading" #heading>`：否则这里的 `$slots.heading` 恒为真，会多出一行空的。

## 数据

```ts
interface ObjectHeaderProps {
    /** 对象种类（“场景”“剧情线”）；必填 */
    kind: string;
    /** 整条抬头是窗口的拖动区域；默认 false */
    dragHandle?: boolean;
    /** 画关闭按钮；默认 false */
    closable?: boolean;
    /** 禁用关闭按钮；默认 false */
    closeDisabled?: boolean;
    /** 关闭按钮的读屏名字与悬停提示；默认取翻译端口的“关闭” */
    closeLabel?: string;
    /** 自带左右与上下留白；默认 false */
    inset?: boolean;
}
// 插槽：header-extra、heading、subheading
// 事件：close（点关闭按钮）
```

## 状态

没有内部状态。组件没有禁用、加载或错误覆盖态；名字必填而空着时由 `heading` 里的输入框自己标 `invalid`。
