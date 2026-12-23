---
标签: [state:local, state:inject, io:read]
别名: ["人物分页", "资料卡", "Character View", "Facts View"]
---

# CharacterView

内置人物（`nbook.canon.person`）的数据分页（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 49、51、52），也是组织、地点、物品、物种的资料卡（输出 59）：绑定层，把条目页给的 `context` 折成 `CharacterCard` 的属性、把它的事件翻成写入。哪个模块怎么排由属性 `shape` 给（`facts-shapes.ts`，照 `ModuleListView` 的做法：一份实现几种模块）；不给时是人物的。

- 形状：短资料是哪几项、“现在”的那一项、画在别处的项（成段的文字在默认版式里，组织的成员由 `<Members />` 画）、图从哪来（人物：形象模块的立绘；其它：本模块的一个图片字段）与图的比例。“现在”那一项空着时写字段声明的 `hint`，没有时用人物那句。
- 本模块的图：有图时画在左边、点了在这一格上原地改（同形象的立绘：编辑器锚在这一格上）；没有图时短资料下面一个小的“添加图片”，点了原地选图。

- 字段怎么排：性别、年龄、身份、所属、现在在哪、生死，再是这个条目上自己加的各项（列表除外）；现在的状态。性格、说话方式、背景不在这张卡上：它是视图标签 `<PersonFacts />` 的界面，三段是人物默认版式里的“小标题加 `<V />`”（w00055 t08）。值与“第 N 章改过”照通用字段表的写法（`rows.ts`）。自己加的列表（作者界面只加文字，Agent 能加别的种类）卡片画不了，在下面嵌一节通用字段表（`context.FieldTable`）。
- 点值就地改（`context.edit(id, {inline: true})`，编辑器是 `context.FieldEditor`：短项与成段的文字都是锚在值下方的浮层）；没有 `FieldEditor` 的宿主里退回确认条。
- “第 N 章改过”在浮层里看来历（`context.FieldDetail`）；现在的状态点了在它下面展开细节（各句、记一句、改起点）；点“改起点”时编辑层浮在现在的状态原处，细节收起。正在看哪个记在 `context.detail`。
- 添加一项资料：列类型的预设里还没加的（按 id 与显示名比；id 在这个条目上占着的不列，所以给的 id 照用）与去掉过的。改名是贴在这一项行尾“更多”上的小浮层（nb-ui `Popover`，点外面就关；确认按钮与回车用同一个判据），去掉是确认框（nb-ui `AlertDialog`，确认后在框里等结果，`run`）；去掉时写“数据会保留，可以恢复”。写入被拒的原因写在那一栏、浮层或确认框里。

## 数据

```ts
type CharacterViewProps = {context: ComponentViewContext; shape?: FactsShape};
// FactsShape 见 facts-shapes.ts。
```

## 隐藏通道理由

- `io:read`：经 `context` 读来历（`FieldDetail`）、读同一条目上的形象；写入经 `context` 的入口由条目页发出。只在真实界面里验证（`entry-page.dom.test.ts`），Lab 里看 `CharacterCard`。
- `state:local`：看来历的浮层锚在哪、添加一项与改名浮层的进行中与原因、去掉确认框的目标。
- `state:inject`：canon 的翻译端口。
