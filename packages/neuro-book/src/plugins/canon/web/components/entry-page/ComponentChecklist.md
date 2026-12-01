---
标签: [state:local, state:inject]
别名: ["模块勾选列表", "Component Checklist"]
---

# ComponentChecklist

模块的勾选列表（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 4、41）：模块多到几十个时也好选、能一次勾几个模块。条目属性对话框（`EntryPropertiesDialog`）与新建条目对话框（`NewEntryDialog`）共用。受控：列哪些、勾了哪些由宿主给，它只把作者的操作翻成事件。

## 布局与交互

- 上面一个搜索框（焦点由外面放进来：加模块对话框的初始焦点、`focus()`；之后焦点一直留在这里）；有模板时下面一排模板按钮（一组按钮，读屏名“模板”）；再下面是列表。
- 列表没打字时按组：最前面“适用于<种类>”（项的 `kinds` 含 `kind`；`kind` 为空时没有这个模块），其余按登记它的插件分“设定”“剧情”“插件”三组，组内照给的顺序，空的组不出。每行左边一格勾（勾着时画勾），再是图标与名字。`removable` 时（条目属性）条目上已经有的（`present`）勾着，点了是切换去不去掉（发 `update:removing`），行尾一格靠右的标记（至少 3.5em，英文更长时撑开、名字先截断）：已有的写“已有”，要去掉的写“将去掉”（危险色，悬停写“数据会保留，可以再加回来”），新勾的写“将添加”（强调色），去掉过的（`restore`）写“去掉过”；标记的颜色有过渡。不 `removable` 时（新建条目）没有这一格，也没有已经有的模块。打了字只按名字筛（不分大小写、不管空格）、不分组；没有对得上的写“没有叫“…”的模块”。被筛掉的勾选照旧算数。
- 点一个模板：把它里面还没添加、还没勾的几个模块勾上，不取消别的（`withPreset`），发 `update:modelValue`（`via` 是 `"preset"`）；里面都已添加或都已勾时这个按钮不可用，画成按下的样子（`aria-pressed`，强调色浅底 `--accent-bg` 配 `--accent-text`，前面一个勾），不画成灰的。点它不让焦点离开搜索框，用键盘按的按完焦点回到搜索框。
- 键盘（焦点在搜索框里）：上下键移高亮（到头绕回，高亮走到看不见的行时列表滚到露出它）；Enter 同点那一行；Ctrl（Mac 上 ⌘）加 Enter 发 `submit`；输入法组字中的按键不处理（含 WebKit 组字结束后才发的那次 Enter，keyCode 229）；Escape 不拦（交给外面的对话框）。点一行同 Enter，鼠标真的移动时高亮跟着指针。
- 勾与取消有过渡（勾的出现、方框的底色）；模板一排出现、消失时收放，选定的种类变了时列表淡出淡入地换成新的分组（打字筛选时不换）；高亮的底色同弹出列表的行；高亮只在焦点在搜索框里或指针在列表上时画（新建对话框里焦点先在名字上，列表不亮一块），记着的那一行不变。
- 读屏：搜索框是 `combobox`（`aria-controls` 指列表、`aria-activedescendant` 指高亮的那一行），列表是 `listbox`（`aria-multiselectable`），每组是 `group`（组名作读屏名），每行是 `option`（`aria-selected` 是勾没勾）。

## 数据

```ts
type ComponentChecklistProps = {
    items: readonly ChecklistItem[];
    /** 选定的种类；空串时没有“适用于”一组。新建对话框只在种类选定以后传。默认空串。 */
    kind?: string;
    /** 这个种类的模板（`kindPresets`）。默认空。 */
    presets?: readonly ChecklistPreset[];
    /** 勾着的类型 id（要加上的，不含已有的）；受控。 */
    modelValue: readonly string[];
    /** 列表封顶的高度（CSS 长度），超出在列表里滚；不给时不封顶（由外面统一滚）。 */
    maxHeight?: string;
    /** 撑满父元素的高度、列表在里面滚：父元素是定高的弹性列（新建对话框的右栏）。默认 false。 */
    fill?: boolean;
    /** 条目上已有的模块也能取消勾选（要去掉），行尾一格写标记（条目属性）。默认 false。 */
    removable?: boolean;
    /** 已有的模块里这次取消勾选的类型 id；受控，只在 `removable` 时用。默认空。 */
    removing?: readonly string[];
};
// ChecklistItem、ChecklistPreset 见 component-checklist.ts。

type ComponentChecklistEmits = {
    /** `via`：点的是一行（`"row"`，含回车）还是一个模板（`"preset"`）；新建对话框据此不把模板算作作者动过勾选。 */
    (event: "update:modelValue", value: readonly string[], via: "row" | "preset"): void;
    /** `removable` 时点了（或 Enter）已有的那一行：给出新的要去掉的类型 id。 */
    (event: "update:removing", value: readonly string[]): void;
    /** Ctrl 或 ⌘ 加 Enter。 */
    (event: "submit"): void;
};
```

没有插槽；`expose` 一个 `focus()`（把焦点放回搜索框）；attrs 落在根元素上。

## 隐藏通道理由

- `state:local`：搜索词、高亮的那一行，焦点与指针在不在。
- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
