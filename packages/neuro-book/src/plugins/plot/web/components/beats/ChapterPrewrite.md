---
标签: [state:inject, state:controlled, env:portal]
别名: ["交代", "写之前交代一句"]
验证入口: ChapterCheatView
---

# ChapterPrewrite

节拍、细纲两页“写正文”旁边的“交代”：点开是贴着底栏的一块，写一句这次的要求再开写。合同见 [`plot/author-ui`](../../../../../../../../docs/specs/plot/author-ui.md) 输出 40。

## 布局与交互

- 浮层和底栏左右各让 10 像素，与上面的纸卡对齐，最宽 420；打开时光标停在已有的字后面。
- 常用说法点了只填字：框里空着就是它，有字就用逗号接在后面，已经有的不重复填。
- 回车开写，`Shift+Enter` 换行，输入法选字的回车不算。
- 写了字或勾了“写完顺手润一遍”时，“交代”上有一个小点。
- 面板窄于 360 像素、或底栏正说着刚用了哪一版时，只留笔的图标。

## 数据

```ts
type Props = {
    /** 浮层贴着哪一条底栏展开，宽度也跟它。 */
    dock?: HTMLElement | null;
    /** 这部作品此刻只读的原因：能写交代，不能开写。 */
    blocked?: string | null;
};
type Models = {
    open: boolean;
    /** 交代的那句，由面板按章留着；开写以后由面板清掉。 */
    modelValue: string;
    polish: boolean;
};
type Emits = (event: "start") => void;
```

没有插槽与 expose。

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
- `state:controlled`：字、开合与润色都由面板留着。
- `env:portal`：浮层由 nb-ui 的 `Popover` 送到 `body`，所以它外框的样式是全局的。
