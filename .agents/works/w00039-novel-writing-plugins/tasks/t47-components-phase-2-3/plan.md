# t47 实施计划：技能、物品栏、关系与数值的添加

## Context

清单（[component-catalog](../t10-setting-schema/component-catalog.md)）第二期：数值的预设项，技能、物品栏、关系三个新模块。开发者 2026-11-29 定先后（w00055 t08 之后），2026-12-01 定本 Task 只做第二期、三个模块只画在各自分页、关系与态度的合并放到 t48，并在第 1 轮评审板选了：一行一项的列表、自己加的数值项加的时候填单位与上限、成对的数值合成一张卡（决定见 [README](README.md) 的决定表，静态稿在 Lab 草稿区 `drafts/w00039-t47/`）。

依据：[`canon/components.md`](../../../../../docs/specs/canon/components.md) 输出 4、24、25；[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md) 输出 12、14、49 到 53；[`canon/tags.md`](../../../../../docs/specs/canon/tags.md) 输出 8（视图标签）。

工作方式：Work 分支 `feat/w00039-t47-components`、worktree `.worktree/w00039-t47`（从 master 开）；主会话写业务代码与单测，e2e 交一个 Sonnet 子代理在自己的 worktree 里按下文“测试分工”写；每片提交，合入前前端、后端各派一个 Sonnet 审查。

## 技术选型

无（都用仓库里现有的：nb-canon 的字段声明与写入、canon 的视图标签与 `ComponentViewContext`、nb-ui 组件）。

## 关键设计

### nb-canon：预设的上限可以指向另一个预设（`src/components/registry.ts`）

`presetsProblem` 现在要求预设的 `max` 只指向固定的精确档数字段；数值模块没有固定字段，“体力”“体力上限”这一对登记不上。改成：`max` 指向固定的精确档数字段，或同一类型里另一个精确档数的预设。加到条目上以后照实例字段的规则检查（`world.ts` 已有：指向这个条目上生效的精确档数字段），所以只加“体力”不加“体力上限”会照旧被拒（`field-referenced`），界面一次加两项。测试补在 `tests/components.test.ts` 的预设校验那组。

### canon 声明（`shared/components.ts`、`shared/tags.ts`）

- 数值（`PANEL_COMPONENT`）加 `presets`：体力、体力上限（体力的 `max`）、魔力、魔力上限、等级、经验、金钱（单位“元”）、声望，都是精确档的数。
- 三个新类型，`kinds: [人物]`，不开实例字段，每个只有一个列表字段，默认版式是各自的视图标签：
  - 技能 `nbook.canon.skill`，命名空间 `skill`：列表“技能”，子字段 说明、等级、消耗（都是文字）。等级不用清单写的语义档：元素对话框里语义档的子字段改一项时只读（`element-dialog.ts`），“入门”“熟练”这类短词用普通文字。
  - 物品栏 `nbook.canon.bag`，命名空间 `bag`：列表“物品”，子字段 说明（文字）、数量（精确档的数）。
  - 关系 `nbook.canon.rel`，命名空间 `rel`：以引用为键的列表“关系”（`keyedBy: "ref"`，`targets` 人物、组织），子字段 关系、备注（文字）。
- 三个视图标签 `Skills`、`Inventory`、`Relations`（`shared/tags.ts` 的 `view()`，`component` 各是上面的类型），进 `BUILTIN_VIEW_TAGS`。
- 种类“人物”的模板“主要角色”再加技能、物品栏、关系（待确认第 1 条）；默认带的模块不变（人物、形象）。

### 列表的界面（`web/components/groups/`）

- `ModuleList.vue`（展示层，同名 `.md`）：只收属性、发事件。属性：`rows`（每行 `id`、名字、可选的次要文字、右端文字、第二行文字、对象链接 `{id, kind}`）、`look`（`two-line` 技能与关系、`one-line` 物品栏）、`empty` 文案、`addLabel`、`editReason`。事件：`edit`（点名字）、`remove`、`add`、`open-entry`、`count`（点数量，带按钮作锚）。样子照静态稿：细横线分隔、说明最多两行（物品栏一行截断），数量 `×N`、1 不写、等宽数字；行的出现与消失用 `TransitionGroup`（同衣柜的 `look-card-outfit`），减弱动效时不过渡。
- `ModuleListView.vue`（绑定层）：收 `{context, shape}`，`shape` 是 `skill`、`bag`、`rel`，把列表字段的值折成 `rows`，事件翻成 `context.listEdit`、`listRemove`、`listAdd`、`open`；数量的就地改用 `context.FieldEditor`，路径是元素的子字段（`物品[<元素 id>].数量`）。
- 视图标签的界面：`web/plugin.ts` 用 `moduleTagView(() => import(".../ModuleListView.vue"), {shape})` 交三个，标题与读屏名进 `locales` 的 `tagViews`。
- 关系的对象名是链接，点了 `context.open({kind: "entry", id})`；名字按条目读（键控列表读取时已带名字，`engine/views.ts` 的 `labelKeyedElements`）。

**先探一件事**（S2 第一步）：就地改（`in-place-edit.ts`、`EntryPageHost.vue` 的 `fieldEditorOf`）按 `<命名空间>.<字段>` 找声明与读到的值，元素子字段的路径走不走得通没有用例。内核的就地改是按地址写的（`world/edits.ts` 的 `editBatch`），先写一条 dom 测试点数量改一次；走不通就在就地改里补元素子字段的声明查找与读值，仍走不通（例如内核拒收）就改成点数量打开这一项的元素对话框、焦点在数量上，并告诉开发者。

### 数值（`PanelView.vue`、`PanelDataView.vue`、`rows.ts`）

- 值卡带上限：字段声明有 `max` 时卡上写“值 / 上限”（上限弱色、小一号），下面一条 3 像素的细条（中性底轨、强调色填充；超过上限画满，负数、未知、上限未知时不画条）。条宽随值变时过渡（`--motion-base`），减弱动效时不过渡。
- 成对的合成一张卡：被这个模块里别的字段当作上限的字段不单列；选中本体卡时流水头上有“本体名 / 上限”两段的 `SegmentedControl`，切到上限看它的流水、记一笔、改。切换记在 `context.state`。
- “添加数值”（卡下面，`Popover`，同人物的“添加一项资料”）：列类型预设里这个条目还没加的（被当作上限的预设不单列，本体旁淡字“含上限”，点了一次加两项）、去掉过的（“恢复‘某某’”）；下面一栏自己写：名字、单位、上限（`Select`：没有上限、新加上限、这个模块里已有的精确档数）。选“新加上限”时一次加“<名字>上限”与这一项。点预设“金钱”不直接加，把名字与单位填进下面一栏。
- 一次加两项：`ComponentViewContext.fieldAdd` 现在收一个声明；改成也收数组，条目页把它们放进同一批写入（`EntryPageHost.vue` 的 `fieldAdd`），一次修订。
- “改”那一格从卡外挪进卡里（右上，常显），三张卡不再参差（Gemini 指出，作者界面输出 14 的“编辑时每张卡右边留着一格”一并改）。

### 星瑕样本（`server/dev/xingxia.ts`）

数值里的“物品”列表挪进物品栏；星瑕加技能（回溯、时停、认知滤镜）与关系（星瑾、魔法精灵、魔法少女部），用原型里已有的设定写；“魔力 / 魔力上限”已经成对。

## Spec 与文档改动

- `canon/components.md` 输出 24：预设的 `max` 可以指向同一类型的另一个精确档数预设。
- `canon/author-ui.md`：输出 14 改写（上限的细条、成对合成一张卡与流水头的切换、“改”在卡里、“添加数值”）；新增输出 58（技能、物品栏、关系三个分页：画法、点名字改一项、“…”里改与去掉、数量就地改、关系的对象链接、空着时的文案）；输入一节的内置类型与内置视图标签清单加三项；`context.fieldAdd` 收数组。
- `canon/tags.md`：内置视图标签清单（如有）加三个。
- 组件同名 `.md`：`ModuleList.md`、`ModuleListView.md` 新建，`PanelView.md`、`PanelDataView.md` 更新。
- Lab：`groups.scenes.ts` 登记 `ModuleList`（技能、物品栏、关系、空着、写不了、英文界面）与 `PanelView` 的新场景（成对、细条、添加数值的菜单与自己写）。

## 切片

1. **S1 内核与声明**：预设上限的规则与测试；数值的预设、三个新类型、三个视图标签的声明（界面先不交，标签照“需要插件”画）；模板；样本。验证：nb-canon 全量 `bun test`（改了 `src/components/`，见记忆里 schema 子路径的教训），canon 的 `canon.test.ts`、`agent-tools.test.ts`，`typecheck`。
2. **S2 列表的界面**：先探元素子字段的就地改；`ModuleList`、`ModuleListView`、视图标签的界面、文案、Lab、dom 测试。验证：canon 插件目录的 vitest 全部、`typecheck`。
3. **S3 数值**：值卡、成对、添加数值、`fieldAdd` 收数组；Lab、dom 测试。验证同 S2。
4. **S4 Spec 与收口**：Spec 改动、开发服务上点一遍（亮色截图）、前后端审查、合入、Spec 晋升核对。

## 验收映射

| Spec | 覆盖 |
| --- | --- |
| components 输出 24（预设的上限） | `nb-canon/tests/components.test.ts`：指向另一个预设可以登记；指向文字预设、语义档预设、不存在的不登记；只加本体被拒 `field-referenced` |
| author-ui 输出 14（细条、成对、改在卡里） | `PanelView.dom.test.ts`；e2e `canon-modules` 的数值场景 |
| author-ui 输出 14（添加数值） | `PanelView.dom.test.ts`（菜单的项、含上限、金钱填进表单、新加上限）；e2e：加“体力”一次加两项并成对显示、自己写一项带单位与上限 |
| author-ui 输出 58（三个分页） | `ModuleList.dom.test.ts`（画法、数量的写法、空着、写不了）；`ModuleListView` 的绑定在 `entry-page.dom.test.ts` 里测（点名字开元素对话框、去掉、点数量就地改、关系的链接打开条目）；e2e：加一项技能、改数量、加一个关系并点过去 |
| tags 输出 8（三个视图标签） | `canon.test.ts` 的内置标签名单；e2e `canon-layouts` 已有的“视图标签整块画”覆盖到新标签一条 |

## 验证

- 开工前在起点（master）跑一遍基线：`canon-character`、`canon-layouts`、`canon-layout-edit`、`canon-author`、`canon-tags`，记下原有失败（已知 canon-author:663/707、canon-tags:221、canon-character 704）。
- 合入前跑一次：上面五个加新的 `canon-modules`（6 个文件）。实施中改了哪片只重跑覆盖它的文件与失败项。
- 单测：nb-canon 全量 `bun test`（S1）；canon 插件目录 vitest 全部（S2、S3）；`bun run test:affected --since master`。
- 开发服务上把技能、物品栏、关系、数值几页的主路径点一遍（加、改、去掉、数量、添加数值、成对切换），亮色截图。
- 不验证：英文界面下新分页名显示中文（已知限制，同 t08）。

## 测试分工

e2e 交一个 Sonnet 子代理（`coder`，`model: sonnet`），在自己的 worktree（从 Work 分支开）写 `e2e/canon-modules.e2e.ts`，只改测试与辅助函数。分两段：第一段在 S1 合入 Work 分支后派（用例先写、先失败），第二段在 S3 之后派来跑、修、归类失败。约定的属性：

| 属性 | 在哪 |
| --- | --- |
| `data-module-list="<命名空间>"` | 列表分页的根 |
| `data-element="<元素 id>"` | 一行 |
| `data-edit-element="<元素 id>"` | 名字按钮（开元素对话框） |
| `data-count="<元素 id>"` | 数量按钮 |
| `data-more="<元素 id>"` | “…” |
| `data-list-add` | 添加按钮 |
| `data-list-empty` | 空着时的那一行 |
| `data-open-entry="<条目 id>"` | 关系的对象链接 |
| `data-card="<路径>"`（已有）、`data-card-max` | 值卡、卡上的“/ 上限” |
| `data-card-bar` | 细条（`style` 的宽度是比例） |
| `data-add-number`、`data-preset="<id>"`、`data-restore="<id>"` | 添加数值的按钮与菜单项 |
| `data-own-number`、`data-own-name`、`data-own-unit`、`data-own-max` | 自己写的一栏 |
| `data-ledger-switch` | 流水头上本体与上限的切换（`SegmentedControl`，值 `value`、`max`） |

## 不做与风险

- 不做：物品栏搜索；关系对象的头像；给 A 记了“B 是妹妹”后提示 B 那边补记（t48）；列表每一项的“第 N 章改过”；“以后改单位与上限”（评审板选了加的时候填）；关系与态度合一行（t48）。
- 风险：元素子字段的就地改没有现成用例（见“先探一件事”）。成对合成一张卡后，上限被单独去掉时本体卡回到不带上限的样子：去掉被当作上限的字段内核本来就拒收（`field-referenced`），由 `components.test.ts` 已有的用例兜底。

## 待确认

1. “主要角色”模板加上技能、物品栏、关系（剧情插件照旧往里追加知情与态度）；新建人物默认仍只带人物与形象。
2. 技能的“等级”用普通文字，不用清单写的语义档（理由见“canon 声明”一节）。
