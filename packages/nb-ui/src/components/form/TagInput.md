---
标签: [state:local, state:inject, env:portal]
---

# TagInput

一组短文字的输入：每一项是一个淡底小块，末尾接着打字加新的一项。用在值本来就是一串名字的地方（地点、人物、标签），比一列输入框加“添加”按钮紧凑，放得进一行。与 `Input` 同一套尺寸与外观（带框的字段，或放在已有外框里原地编辑的 `bare`）。值多半来自已有的一组名字时，给 `suggestions`，打字时从里面挑。

## 布局

小块与末尾的输入依次排开，放不下时换行，高度随行数长（至少一个控件高）；小块不截断，很长的一项自己占一行。可以改的时候每个小块右边一个 ×。没有项时只有输入，显示 `placeholder`。给了候选时末尾多一个下拉箭头（`sm` 20px、`md` 24px 见方，图标 14px），停在最后一行的右端，候选都加进去了就不显示；候选列表是 `SuggestionMenu`，贴在整个字段下面、与它同宽。

`390×844` 下结构不变，只是更早换行。

## 交互

- 在末尾的输入里打字，按 Enter，或打出分隔符（`,`、`，`、`、`）时，把打的字加成一项；粘贴含分隔符的文字时按分隔符拆成几项；输入框失焦时把没加的字加进去。去掉首尾空白，空的不加，与已有的项相同的不加。
- 输入法组字时的 Enter 与分隔符归输入法，不加项。
- 输入为空时按退格先选中最后一项，再按一次删掉它；左右方向键在项之间走，Delete 或退格删掉选中的项。点 × 删掉这一项。
- 候选（给了 `suggestions`）：末尾的输入是 combobox。打字时列出包含打的字（不分大小写）的候选，已经加了的不列，顺序照给的；没有能列的就不显示列表。打字时不默认高亮，回车照旧把打的字加成一项，候选之外的名字也加得进去；下键、上键高亮候选，这时回车加高亮的那一项。点一项也加它。从候选里加的之后列表留着，可以接着选；打的字加成一项、删了一项、失焦、Escape 时收起。按下末尾的箭头不让输入失焦，开合列表（没打字时列出全部候选）。收列表的 Escape 与选候选的回车不往外冒，外面的窗口与表单不把它们当成关闭或提交。箭头不进 Tab 顺序，键盘用下键打开。
- `readonly`：没有末尾的输入与 ×，项可以聚焦与复制。`disabled`：整体不可聚焦、降低不透明度。

## 数据

```ts
type TagInputSize = "sm" | "md";
type TagInputVariant = "default" | "bare";

type TagInputProps = {
    /** 受控值：各项的文字，按显示顺序。 */
    modelValue?: string[];
    /** 末尾输入的 id；空时取 `Field` 上下文的 id。 */
    id?: string;
    /** 缺省 "md"。 */
    size?: TagInputSize;
    /** 缺省 "default"（带框的字段）；"bare" 没有外框与左右内边距，同 `Input`。 */
    variant?: TagInputVariant;
    /** 没有项时末尾输入的占位；缺省空。 */
    placeholder?: string;
    disabled?: boolean;
    readonly?: boolean;
    /** 出错外观与 `aria-invalid`；与 `Field` 上下文取或。 */
    invalid?: boolean;
    /** × 的名称，`{{item}}` 换成这一项的文字；缺省“移除 {{item}}”，按显示语言覆盖。 */
    removeLabel?: string;
    /** 候选：去空白、去重后按包含打的字过滤，已加的不列；缺省空，没有箭头与列表。`readonly`、`disabled` 时不用。 */
    suggestions?: readonly string[];
    /** 项的分类色：项的文字到任意 CSS 颜色，配方同 `Badge` 的“分类色”；没列到的项是缺省的灰；缺省不给。 */
    itemColors?: Readonly<Record<string, string>>;
    /** 候选列表的读屏名称；缺省指向 `Field` 的标签。 */
    listLabel?: string;
};

type TagInputEmits = {
    /** 加了或删了一项；值已去掉首尾空白、去重。 */
    (event: "update:modelValue", value: string[]): void;
};
```

没有插槽与 expose。`aria-*` 与 `role` 落在末尾的输入上，其余透传属性落在根上；给了候选时末尾的输入带 `role="combobox"`、`aria-expanded`、`aria-controls` 与 `aria-activedescendant`，调用方写的同名属性盖过它们。

`state:local`：末尾输入里还没加的字、选中的项，候选列表开没开与高亮的候选。`state:inject`：经翻译端口取缺省文字，读 `Field` 的上下文。`env:portal`：候选列表经 `SuggestionMenu` 传送到 `body`。

## 上游边界

加项、删项、组字与项之间的键盘来自 reka-ui 的 `TagsInput`；本组件承诺的是上面写的分隔符、去空白、去重、候选与外观。候选列表的样子、截断与滚动是 `SuggestionMenu` 的。

## 不支持

拖动排序、改一项的文字（删掉重加）、项数上限；候选不排序、不异步加载，也不限定只能从候选里选。
