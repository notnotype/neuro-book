# t52 编辑版式所见即所得：计划

## Context

开发者 2026-12-01：编辑版式的富文本不是所见即所得，特殊标签的展示不友好；`<V of="character.说话方式" />` 显示成“未知”。

查下来（开发服务 4317 上的星瑕，2026-12-01）：

- “说话方式”“背景”本来就没填。用户视图里空着的成段文字写字段的提示（“口头禅、语气、对不同的人怎么称呼”），编辑器的小块按主文字阅读视图的写法写“未知”（[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md) 输出 48“小块显示此刻的值，写法同阅读视图”）。两处规则对不上，值没读错。
- `<PersonFacts />` 在编辑器里只画一个写“人物资料”的条（`entry-chip-views.ts`：视图标签在编辑器里只写标题，因为它的界面要模块的读写入口，编辑器里没有）。条目页里已经有只读的入口（`EntryPageHost.vue` 的 `readOnlyContextFor`，视图标签摆在主文字里时用），可以拿来给编辑器。

开发者问“这是缺陷吗、难不难做”，回答后没有异议，按“照用户视图画”做。

顾问意见（Gemini `@designer`，原文 `evidences/designer-gemini.txt`）的取舍：

| 意见 | 取舍 |
|---|---|
| 块里照用户视图画，但去掉写入口（“填写”“添加一项资料”） | 采纳：用只读入口，写入的按钮不可用、悬停写“编辑版式时不能改值” |
| 块常态有极淡的虚线框，悬停实线加左上角标签，选中 2px 强调色框 | 采纳：只给整块摆的块；行内的取值小块悬停才出标签 |
| 标签写“人物资料”“说话方式”，不暴露 `character.性格` | 采纳 |
| 取值块空着时写字段的提示（占位的样子），不写“未知” | 采纳 |
| 选中后出“上移、下移、删除”操作条；`/` 插入；“提交”改“保存版式”；“富文本 / 源文字”改名；顶上作用域横幅 | 不在本 Task：操作条与 `/` 是新的编辑能力，改名要连主文字一起改；横幅是说明文字。记进 Work 的后续 |

## 技术选型

无。

## 关键设计

### `canon/web/entry-chip-views.ts`

- `ChipHost` 加可选的 `viewContext(name): ComponentViewContext | null`：给了而且这个视图标签的模块有入口时，视图标签与 `<Fields>` 挂真实组件（`TagViewProps` 同阅读视图），外面的小块照旧整块、不可编辑、不进 ProseMirror 的解析；不给时同现在（只写标题）。
- 块的外框：整块摆的小块常态一圈淡虚线（`--border-subtle`），悬停换实线并在左上角外沿出名字标签，选中（节点选中）2px `--accent`；标签与外框不占位（`outline` 加绝对定位），出现消失 `--motion-fast` 淡入淡出。

### `canon/web/entry-chip.ts`

- `ChipContext` 加 `emptyHint?: (path) => string | null`：给了时（版式编辑器）本条目的值未知且字段有提示（`hint`）的，小块写提示、状态 `empty`（新状态，画成次级色斜体的占位）；没提示的写字段名。主文字的编辑器与阅读视图不给，照旧写“未知”。

### `EntryPageHost.vue`

- 版式编辑的 `rich` 里给 `viewContext`：视图标签的模块是这个版式的模块时用只读入口（`readOnlyContextFor`，`blocked` 写“编辑版式时不能改值”）；别的模块的视图标签同主文字。给 `emptyHint`：取这个模块字段声明的 `hint`。
- 只读入口里组件的写入按钮可用性走 `blocked`，与世界只读时同一条路径，不新加分支。

## Spec 与文档改动

- `canon/author-ui.md` 输出 55（编辑版式）加：富文本里视图标签挂真实界面（只读）；空着的值写字段的提示；块的外框与名字标签。输出 48 的“视图标签在编辑器里只写标题”限定为主文字。
- `EntryRichInput.md`、`EntryTextEditor.md` 的 `rich` 字段。

## 切片

1. Spec（master 上）。
2. `entry-chip.ts` 的 `emptyHint` 与单测；`entry-chip-views.ts` 的 `viewContext` 与外框；dom 测试（`EntryTextEditor.dom.test.ts` 或 `EntryRichInput`）。
3. 宿主接上；`entry-page.dom.test.ts` 加“编辑版式里人物卡是真的、按钮不可用；空的说话方式写提示”；`canon-layout-edit.e2e.ts` 加一条。
4. 前端实现审查（Sonnet），处理，合入，晋升。

## 验收映射

| Spec | 测试 |
|---|---|
| author-ui 输出 55 新句 | `entry-chip.test.ts`（空值写提示）；`EntryTextEditor.dom.test.ts`（视图标签挂组件、外框与标签）；`entry-page.dom.test.ts`（宿主给只读入口、按钮不可用）；`canon-layout-edit.e2e.ts`（真实页面看到卡片、提示） |
| 输出 48 的限定 | 现有主文字编辑器的用例照旧 |

## 验证

- `test:affected --since master`、`typecheck`；e2e：`canon-layout-edit.e2e.ts`、`canon-layouts.e2e.ts`、`canon-tags.e2e.ts`（视图标签），开工前在起点上跑基线。
- 交付前在开发服务上点编辑版式，截图给开发者。

## 不做与风险

- 不做：块的操作条、`/` 插入、改按钮与模式的名字。
- 风险：真实组件挂进 ProseMirror 的节点视图后，组件内部的焦点与点击会不会被编辑器吃掉或反过来抢选区：外层 `inert` 已有（`holder.inert = true`），节点选中靠外框；dom 测试里点块要选中整块、不进组件。
