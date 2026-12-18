---
标签: [state:local, state:inject]
别名: ["人物卡", "角色卡", "Character Card"]
---

# CharacterCard

人物分页的展示层（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 49、51、52）：只收属性、发事件，不读写世界；绑定层 `CharacterView` 把 `context` 折成它的属性，并经插槽把就地改的编辑器与细节放进来。Lab 里直接挂它。

## 布局与交互

- 左边立绘（`CanonImage`，竖长 3:4、宽度固定，宽窗口里不随窗口变大），右边短资料两列、一项一行（行高固定：换成“填写”、多出“第 N 章改过”或行尾按钮都不改变行高），末尾“添加一项资料”；下面是现在的状态（一行，可换行），再下面成段的文字各一节。容器窄于 520 像素时立绘在上、缩小；右边资料那一栏窄于 30rem（放不下两列）时资料排成一列。
- 立绘那一格按 `portrait`：`image` 是图（悬停显出“形象”），`no-image` 是“添加立绘”，`absent` 也是“添加立绘”（宿主点了一次到位：加上形象、切过去、打开选图），`removed` 是“恢复形象”，`later` 写“第 N 章起有形象”（不可点），`unavailable` 时这一格不画。点了发 `portrait`。
- 值本身是按钮：点了发 `edit(id, 按钮)`；值是 null 时写“填写”。引用的值用链接色。读屏名是“显示名：值”（一个刚建的人物有六七个“填写”）；一行放不下截断时悬停看整个值。写不了时（`editReason` 非空）按钮不可用、悬停写原因。值换了淡入换上。
- 有 `mark` 时值旁有“第 N 章改过”按钮，点了发 `origins(id, 按钮)`。标记可以是“「一句话」改过”这样的长句：放不下时它先于值与标题让出宽度、单行截断加省略号，全文在悬停提示与读屏名里；立绘下面的标记宽度跟立绘，现在的状态那一行的标记至多占容器宽的一半。任何标记都不撑宽条目页。
- 自己加的项（`own`）行尾常显“更多”（低对比度，指到这一行变清楚）：菜单“改名”“去掉”，发 `rename`、`remove`。
- “添加一项资料”（`canAdd` 时）：浮层（受控 `addOpen`）里列 `presets`（点了发 `add-preset`）与 `removed`（“恢复‘某某’”，发 `restore`），下面一栏自己写名字（回车或“添加”发 `add-own`），被拒的原因 `addError` 写在下面。`adding` 时按钮不可用。宿主加好以后调 `clearOwn()` 清掉那一栏。
- 现在的状态：值是按钮，点了发 `toggle-condition`；`conditionOpen` 时下面浮出细节（`condition-detail` 插槽），不推动后面的内容。它的“第 N 章改过”也是按钮、同样展开细节（语义档的来历就是细节里的起点与各句）。值的位置上也有 `passage-editor` 插槽（细节里的“改起点”）。
- 每段文字：值是按钮（空着写 `hint`），点了发 `edit`；`passage-editor` 插槽放在这一段原文按钮的后面，插槽参数给出原文按钮（`anchor`），宿主的编辑浮层锚在它下方、盖住后面的内容，原文不动（输出 51；现在的状态的值与它的插槽同样）。有 `mark` 时标题旁“第 N 章改过”按钮发 `origins(id, 按钮)`。
- 立绘那一格加上形象在途（`portraitBusy`）时不可用，被拒的原因（`portraitError`）写在立绘下面。
- 本模块的图（`image`，组织、地点、物品、物种的资料卡，输出 59）：给了 `image` 时不画立绘那一格。`image` 是有图（`image`）时画在左边，比例按 `imageShape`（`square` 方形、`wide` 横版 4:3），点了发 `edit(字段, 按钮)`、编辑器经 `editor` 插槽锚在这一格上；有图时悬停写“换一张”，有“第 N 章改过”时在图下面。没有图（`empty`）时左边不占格，短资料下面“添加一项资料”旁边一个小的“添加图片”，点了同样发 `edit`。写不了时这几个按钮不可用、悬停写原因。根上 `data-facts-card` 写命名空间；`data-character-card` 只在人物的卡上有（`variant` 不是 `facts`）。
- 过渡：资料行加去、细节出现消失、值（短资料、现在的状态、成段的文字）换了按设计语言的动效；本模块的图那一格出现与消失淡入淡出（`--motion-base`），换了一张图时 `CanonImage` 自己淡入；减弱动效时不动。

## 数据

```ts
type CharacterCardProps = {
    facts: readonly CardFact[];
    condition?: CardPassage | null;
    passages?: readonly CardPassage[];
    portrait: CardPortrait;
    editReason?: string;
    /** 值按钮的 `data-edit` 写成 `<命名空间>.<字段>`；缺省只写字段名。 */
    namespace?: string;
    conditionOpen?: boolean;
    canAdd?: boolean;
    presets?: readonly CardAddable[];
    removed?: readonly CardAddable[];
    addError?: string;
    adding?: boolean;
    addOpen?: boolean;
    /** 立绘那一格加上（恢复）形象在途：不可用。 */
    portraitBusy?: boolean;
    /** 加上形象被拒的原因，写在立绘下面。 */
    portraitError?: string;
    /** 本模块里的图（不是人物时给）；给了就不画立绘那一格。 */
    image?: CardOwnImage | null;
    imageShape?: "square" | "wide";
    /** 人物的卡（缺省）还是组织、地点、物品、物种的资料卡。 */
    variant?: "person" | "facts";
};
// CardFact、CardPassage、CardPortrait、CardAddable、CardOwnImage 见 character-card.ts。

type CharacterCardEmits = {
    (event: "edit", id: string, anchor: HTMLElement): void;
    (event: "origins", id: string, anchor: HTMLElement): void;
    (event: "toggle-condition"): void;
    (event: "portrait"): void;
    (event: "add-preset", id: string): void;
    (event: "restore", id: string): void;
    (event: "add-own", label: string): void;
    (event: "rename", id: string): void;
    (event: "remove", id: string): void;
    (event: "update:addOpen", value: boolean): void;
};

type CharacterCardSlots = {
    editor?(props: {id: string; anchor: HTMLElement | null}): unknown;
    "passage-editor"?(props: {id: string; anchor: HTMLElement | null}): unknown;
    "condition-detail"?(props: {id: string}): unknown;
};

type CharacterCardExpose = {clearOwn(): void};
```

## 隐藏通道理由

- `state:local`：各值按钮的元素（给插槽作浮层的锚）、自己写名字那一栏填的字。
- `state:inject`：canon 的翻译端口；立绘的取图地址经 `CanonImage` 注入。
