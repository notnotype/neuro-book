---
标签: [state:local, state:inject, env:portal]
别名: ["条目属性", "Entry Properties Dialog"]
---

# EntryPropertiesDialog

条目页的“条目属性”对话框（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 41）：改条目在设定里的位置与身份，并增删模块，一次保存。它取代了原来的“移动到……”与“添加模块”两个对话框（w00039 t51）。受控：打开时读到的位置（`from`）、填的与勾的（`draft`）、两个选择器的结果都由宿主（`EntryPageHost`）给，它只把作者的操作翻成事件；写入在宿主里。打开它的入口（页头“更多”里的“条目属性…”、页头的种类与出场、分页上的“＋”与竖排的“管理模块”）归 `EntryPage`。

## 布局与交互

- nb-ui `FloatingWindow`（大号，不挡页面，改的时候可以对照条目页），标题“某某的条目属性”。同一个条目只有一个属性窗口：已经开着时宿主再要打开就调 `raise()` 提到最上，填的东西留着。版式照新建条目对话框（`NewEntryDialog`）：两栏各一半，行高由左栏定（至少 20rem），右栏绝对定位、列表在栏里滚。
- 左栏：种类（输入框，下面一排常用种类的按钮，选定的那个是按下的样子）、出场（“一开始就在”与每一章的开头）、可收起的“在设定里的位置”（段头单行写分组与马甲或上级；每次打开收着）：分组（输入框）、是谁的马甲、上级条目（两个 `EntryPicker`，排除自己，清空是“不是马甲”“无”）、顺序（“保持原位”“放在这一层最前”）。
- 右栏：标题“模块”，下面是 `ComponentChecklist`（`removable`）：搜索框、左栏那个种类的模板、按组列出的勾选行；勾上是加、取消已有的是去掉，行尾写“已有”“将添加”“将去掉”“去掉过”。种类改了，“适用于”与模板跟着换，勾选不动。
- 页脚：左边状态行平时写这次会改什么（“种类改成“组织”；加上 技能；去掉 形象（数据会保留，可以再加回来）”，清空种类写“未定”，没有改动时空着；一行放不下截断、悬停看全文），`error` 非空时换成错误；右边“取消”与“保存”。种类、分组按去掉首尾空白比（内核存 trim 过的），只多了空格不算改。没有改动或保存在途时“保存”不可用；在对话框里任何地方按 Ctrl（⌘）加回车同“保存”（组字中的不算；勾选列表自己的 `submit` 不另接，只收一次）。保存在途时窗口不关。有改动（`propertiesChanged`，与“保存”可用同一个判据）时关窗（取消、Escape）先问“放弃没保存的修改？”，选“放弃”才关；点窗口外面不关。
- 焦点：打开时按入口（`focus`）落在种类的输入框、出场的选择或模块的搜索框；关上时焦点回到打开它的元素（`FloatingWindow`），关完发 `closed`。
- 窄（对话框宽度不到 560 像素，按容器查询）：两栏收成“进到里面一层”的两层，不放顶部分段条。默认显示“基本”层，底部行“模块”带已启用模块摘要与右箭头，点它进入“模块”子层；在“模块”子层顶部有“← 基本 / 模块”返回行。`focus` 是 `modules` 时先看“模块”子层，否则先看“基本”层。

## 数据

```ts
type EntryPropertiesDialogProps = {
    open: boolean;
    entry: {readonly id: string; readonly name: string};
    /** 打开时读到的位置与身份（`PlaceDraft`，entry-properties.ts）：比较出改了什么。 */
    from: PlaceDraft;
    /** 填的与勾的（`PropertiesDraft`：`place`、`adding`、`removing`）；受控。 */
    draft: PropertiesDraft;
    items: readonly ChecklistItem[];
    /** 各种类的模板，按左栏填的种类取。默认空。 */
    kindPresets?: Readonly<Record<string, readonly ChecklistPreset[]>>;
    /** 常用种类的按钮。默认空。 */
    kinds?: readonly string[];
    parentResults?: EntryResults;
    sameAsResults?: EntryResults;
    chapters?: readonly {readonly id: string; readonly index: number}[];
    /** 原来存着的出场点不是某一章的开头时（`from.appears` 为 `APPEARS_KEEP`）选项里写它的样子，如“「银行提醒」之后”。 */
    appearsCurrent?: string;
    /** 打开时焦点落在哪：`kind`（默认）、`appears`、`modules`。 */
    focus?: PropertiesFocus;
    saving?: boolean;
    /** 失败的原因，写在页脚的状态行。默认空。 */
    error?: string;
};

type EntryPropertiesDialogEmits = {
    (event: "update:open", value: boolean): void;
    (event: "update:draft", value: PropertiesDraft): void;
    (event: "search-parent", query: string): void;
    (event: "search-same-as", query: string): void;
    (event: "confirm"): void;
    /** 关上、内容卸载并把焦点还回去以后。 */
    (event: "closed"): void;
};
```

没有插槽；`expose`：`raise()`，把窗口提到最上；attrs 不透传（根是窗口的传送）。

## 状态

- 默认：如上，“保存”不可用。
- 改过：页脚写汇总，“保存”可用；勾与取消、标记的颜色、模板一排的收放有过渡（`ComponentChecklist`）；“在设定里的位置”的展开收起照 nb-ui `Collapsible`，段头的箭头转 90 度（`--motion-fast`、`--ease-layout`），段头悬停的底色同样。
- 保存中：按钮不可用、窗口不关（`FloatingWindow` 的 `busy`）。
- 失败：状态行换成错误（危险色），填的与勾的留着。
- 窄：两页，换页直接换、不过渡（同一块区域换内容）。
- 加载、空：没有这两种状态（宿主读到条目才打开）。

## 隐藏通道理由

- `state:local`：窄时看哪一页、“在设定里的位置”展开没有（每次打开按入口与改没改重来）。
- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
- `env:portal`：窗口传送到 `body`（nb-ui `FloatingWindow`）。
