---
标签: [state:inject]
---

# Textarea

`Textarea` 是受控的多行文本字段，适合输入较长文本；它保留原生 textarea 的可调高度与浏览器约束校验，并可选地接入 `Field`，自动关联字段标签、说明和错误状态。它不维护自己的文本副本，输入只通过 `update:modelValue` 交还给父组件。

## 布局与交互

根节点是占满可用宽度的原生 `<textarea>`，默认显示 4 行并允许纵向拖动调整大小。没有响应式结构切换；窄屏宽度随父容器收缩。`rows` 控制初始行数，`minlength` 和 `maxlength` 映射到原生约束属性。`size` 与 `Input` 同两档：`md`（缺省）字号取主题的 `--text-sm`、行高 20px，`sm` 取 `--text-xs`、行高 18px，内边距也小一档；和同档的 `Input`、`TagInput` 放在一起字号一致。`touch` 是触控档（同 `Input`）：字号取 16px 与 `--text-lg` 中大的那个、行高 24px，带框时单行高 44px、不矮于 44px。

`variant="bare"` 用在已经有外框的容器里原地编辑（例如浮层卡片里写一条批注）：没有边框、底色、内阴影、圆角与内边距，聚焦时只有光标，不可拖拽缩放；字号与行高按 `size`，字体随容器，文字的留白由容器给。行高要松一点（写正文、批注）时给 `lineHeight`（例如 `1.7`），它是行内样式，压过 `size` 的行高，自动长高也按它算行数；不给就是 `size` 的行高。

`variant="inline"` 同 [`Input`](Input.md) 的 `inline`：平时像正文，悬停铺淡底，聚焦才是字段；字号、字重、行高与颜色从容器继承，不按 `size`；不可拖拽缩放，要随内容长高时配 `autosize`。

`autosize` 让高度随内容增减：每次值变化与自己的宽度变化（折行变了）后先放开高度量内容，再夹在 `minRows`（默认 1）与 `maxRows`（默认 12）行之间（行高是 `normal` 时按字号的 1.2 倍估），内容比最后的高度多时在里面滚动；`border-box` 时上下限与高度都含内边距与边框。`rows` 只是第一次量之前的初始高度，要一打开就有几行高用 `minRows`。带框的开着 `autosize` 仍有纵向拖拽把手：拖出的高度作为下限（可以高过 `maxRows`），之后内容再多也从这个高度往上长；拖矮到内容以下的，下次重量长回内容的高度。`autosize` 之后才打开的，宽度变了也会重量。

输入时立即发出 `update:modelValue`，但不会在组件内更新显示值；父组件需回写新值。原生键盘编辑、光标、选择、表单校验和只读/禁用行为由浏览器 textarea 提供。`disabled` 时不能编辑或聚焦；`readonly` 时不能修改但仍可聚焦；`required` 使用原生必填语义。

## 数据

```ts
interface TextareaProps {
    modelValue?: string; // 文本值；默认 ""。受控，输入后由父组件回写。
    id?: string;         // 显式 id；默认 ""，为空时回退到 Field 提供的 id。
    name?: string;       // 原生表单字段名；默认 ""，为空时不设置 name。
    placeholder?: string; // 占位文本；默认 ""。
    disabled?: boolean;  // 禁止编辑和聚焦；默认 false。
    readonly?: boolean;  // 禁止修改但允许聚焦；默认 false。
    required?: boolean;  // 原生必填；默认 false，并与 Field 的 required 做逻辑或。
    invalid?: boolean;   // 出错外观与 aria-invalid；默认 false，与 Field 上下文的出错取或。
    autofocus?: boolean; // 请求原生自动聚焦；默认 false。
    rows?: number;       // 初始可见行数；默认 4。
    size?: "sm" | "md" | "touch";  // 尺寸；默认 "md"。字号取主题的 --text-sm（sm 取 --text-xs，touch 不小于 16px），同 Input。
    lineHeight?: string; // 行高（CSS line-height 的值）；默认按 size（md 20px、sm 18px、touch 24px）。
    variant?: "default" | "bare" | "inline"; // 外观；默认 "default"（带边框的字段）。"bare" 没有外框，"inline" 平时像正文、聚焦才是字段，见“布局与交互”。
    autosize?: boolean;  // 高度随内容增减；默认 false。
    minRows?: number;    // autosize 时的行数下限；默认 1。
    maxRows?: number;    // autosize 时的行数上限；默认 12。用户拖高可以高过它。
    minlength?: number;  // 原生最小字符数；默认 undefined。
    maxlength?: number;  // 原生最大字符数；默认 undefined。
}

interface TextareaEmits {
    (event: "update:modelValue", value: string): void; // 每次原生 input 事件时发出。
}

interface TextareaSlots {} // 不提供插槽。
```

组件不 expose 方法或属性。未声明的 attributes、`class` 与 `style` 按 Vue 单根组件的默认 fallthrough 落到原生 textarea。

## 状态

- 默认：以 `modelValue` 显示文本；空值显示为空字段，可显示 `placeholder`。
- 禁用或只读：分别映射原生 `disabled` 与 `readonly` 属性，使用原生不可编辑行为和视觉状态。
- 必填：`required` 为真，或父级 `Field` 提供的 required 为真时，原生字段为必填。
- 字段错误：位于 `Field` 内且提供 `error` 时，注入上下文提供 `aria-invalid` 与错误描述关联，并应用 `.nb-ui-control-invalid` 柔和出错外观（调和红边、极浅底色与平滑外环）；组件自身不校验业务规则。
- 加载中、空数据与网络错误：组件没有这些状态，也不处理数据请求。

## 隐藏通道理由

`state:inject`：组件可从同一 nb-ui 的 `Field` 读取字段 id、描述关联 id、必填和无效状态。这个上下文用于让多个字段控件自动共享父字段的标签与错误语义；若要求每个字段控件重复接收这些派生值为 props，组合 `Field` 时就需要逐项转发并容易产生不一致。没有提供上下文时，组件只使用自身 props，不要求宿主注入。
