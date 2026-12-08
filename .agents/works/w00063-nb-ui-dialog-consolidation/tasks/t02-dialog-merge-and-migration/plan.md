# 计划：`Dialog` 改名 `ModalDialog`、`AlertDialog` 改成成品、迁移调用处并加防错

## Context

决定来源：

- [t01 的 README](../t01-dialog-family-review/README.md) 的“决定”表（评审板 [`review v1`](../t01-dialog-family-review/artifacts/review/index.html) 与会话，开发者 2026-12-08）；
- 本 Task README 的“决定”表：确认计划五点；设计审查后改定三条，审查报告见 [evidences/design-review-sonnet.txt](evidences/design-review-sonnet.txt)。

现在的方案：

- **不合并**：`Dialog` 与 `FloatingWindow` 仍是两个组件（w00030 t05 拆分的理由仍成立：一个组件两种模式，一半参数只对一种有用，开着时不能切换）。
  - `Dialog` 改名 `ModalDialog`，不再有叫 `Dialog` 的组件。
  - `FloatingWindow` 是表单与工作面板的缺省选择。
  - 名字说明了它挡不挡页面；没迁移的调用会编译报错，不会无声地变成不挡页面。
- **`AlertDialog`**：改成在 `ModalDialog` 上包的成品，能在框里等结果、写失败、放第三个按钮。删掉触发器插槽，保留 `#description`。
- **`DetailDialog`、`ImagePreviewDialog`**：保留为成品。
- **缺省值**：
  - 用默认页脚时，按钮必须写名字；
  - 有没保存的改动时，点外面、Esc、取消都先问“放弃没保存的修改？”（按钮“放弃”“继续编辑”）。
- **`Drawer`**：只给窄屏与触屏，一律挡页面，删掉 `modal`。`SidePanel` 保留。
- **挡页面的例外**：
  - 官方站这类网页的表单；
  - 书架的新建作品、作品信息（开发者 2026-10-11 在 w00017 t77 定）。
- **调用处归类**：按 t01 的清单与定下的 9 处。

开发者要求重点防止今后的 agent 再犯错。防错分五层：

1. **名字与接口**：没有一个“像缺省”的挡页面组件；`Drawer` 没有 `modal`；不给名字就没有确认按钮；`dirty` 让“点外面丢内容”变成内置行为。
2. **类型**：`AlertDialog` 的 `confirmLabel` 必填；每个组件只声明自己那一种的参数。
3. **机检**：`governance:check` 检查三件事：
   - `ModalDialog` 前面要有理由注释；
   - 框里有输入要绑 `dirty`；
   - 挡页面的框里不能开浮动窗口。
4. **开发构建警告**：框里出现输入控件、却没传 `dirty` 时，警告一次。
5. **文档**：规范与组件文档已在 t01 改过一轮（`c84413ba4`），本 Task 按新名字与新接口再改一轮。

依据：

- [`ui-development-spec.md`](../../../../../packages/nb-ui/docs/ui-development-spec.md) 的“4.2 同类零件的分工”与第 8 节；
- `packages/nb-ui/src/components/feedback/` 下各组件的同名 `.md`；
- 调用处清单：本地 `.local/agent/works/w00063-nb-ui-dialog-consolidation/tasks/t01-dialog-family-review/inventory.txt`，77 处。S0 补全漏掉的包。

工作方式：

- **分支与 worktree**：Work 分支 `refactor/w00063-t02-nb-ui-dialog-consolidation`，worktree `.worktree/w00063-t02-nb-ui-dialog-consolidation`。
- **分工**：nb-ui、机检与改名由主会话做；调用处迁移按包分批派 Sonnet 编码子代理，主会话审 diff、跑验证。
- **约束**：不 push。

## 技术选型

- **拖动、缩放、叠放**：沿用 nb-ui 的 `useFloatingWindow`、`useOverlayLayer`、`useDialogClose`、`useDialogOrigin`、`DialogSurface`，不引新依赖。
- **确认框的底座**：`AlertDialog` 不再用 Reka 的 AlertDialog 原语，改建在 `ModalDialog`（Reka Dialog）上。原语的 Action 按钮点了就关，这正是不能等结果的根因。`role="alertdialog"` 能不能盖过 Reka `DialogContent` 的 `role="dialog"`，S2 先写测试验证；盖不过就在 `DialogSurface` 上加一个角色参数。
- **机检解析模板**：用 `vue/compiler-sfc` 的 `parse`，传 `templateParseOptions: {comments: true}`。`NODE_ENV=production` 时缺省会丢掉注释，审查用探针复现过。根 `package.json` 的 devDependencies 显式声明 `vue`，不靠依赖提升碰巧解析到。

## 关键设计

### 改名：`packages/nb-ui/src/components/feedback/Dialog.vue` → `ModalDialog.vue`

- 组件、同名 `.md`、测试、Lab 夹具一起改名；类型 `DialogCloseReason` 改为 `ModalDialogCloseReason`；`DialogSize` 两个组件共用，名字不变。
- 全仓库的 `<Dialog>` 与 `import {Dialog}` 用脚本改成 `ModalDialog`，行为不变。
  - 范围是所有包的 `src`、Lab、草稿目录与 playground。
  - 脚本先 dry run，列出全部命中，核对后再统一写入。
  - nb-ui 内部的 `DetailDialog`、`ImagePreviewDialog`、`AlertDialog` 同样显式改成 `ModalDialog`。
- 名字 `Dialog` 不再导出。漏改的调用会在 `import` 处报“没有这个导出”；插件 SDK 的 `src/sdk/components.ts` 同步改名。

### 两个框共有的新行为（放在 `useDialogClose` 与 `DialogSurface`）

- **`dirty?: boolean`**（`undefined` 表示“没声明”，与 `false` 区分）：
  - **为真时**：关闭请求照旧先发 `request-close(reason)`，然后弹内置的放弃确认（`AlertDialog` 成品，挡页面，叠在本框之上），不立刻发 `update:open(false)`。关闭请求包括 Esc、关闭按钮、取消，`ModalDialog` 还有点遮罩。
    - 选“放弃”：发 `update:open(false)`。
    - 选“继续编辑”：确认框关闭，焦点回到发起关闭之前在框里的元素。
    - 放弃确认开着时按 Esc，只关放弃确认本身（最上层）。
  - **优先级**：`closeOnRequest=false` 时宿主自己决定关不关，`dirty` 不弹确认（写进文档：两个都给时以 `closeOnRequest` 为准）。
  - **其它情况**：宿主直接把 `open` 改成 `false`，立刻关闭、不问；`busy` 时关闭请求照旧不生效；`closed` 只在本框关闭完成后发一次，放弃确认自己的关闭不外发。
- **开发构建警告**：框打开后，面板里出现输入控件（`input`、`textarea`、`select`、`[contenteditable]`），而 `dirty` 是 `undefined` 时，控制台警告一次（按组件实例去重）。显式传 `false` 就不警告。nb-ui 现在没有开发构建判断与警告出口，S1 新增一个内部零件：只在开发构建打印，同一条只打一次；测试里经注入接住，不 spy。
- **默认页脚**：确认按钮只在给了 `confirmLabel` 时画，删掉 `dialog.confirm` 文案键。`confirmLabel`、`showCancel`、`#footer` 都没给时，不画页脚。

### `FloatingWindow.vue`

- **Esc 只在焦点在窗口里时生效**，与 `SidePanel` 相同：Reka 在 window 上监听 Esc，不看焦点，现在页面上任何地方按 Esc 都会关掉最上面的窗口。焦点不在窗口里时不处理、不阻止默认行为，让页面自己的 Esc 照常工作。S1 先写测试复现现在的行为。
- **`defineExpose({raise})`**：宿主要把已经开着的窗口提到最上时用。
- **一个对象一个窗口**，写进组件文档与规范：
  - 编辑不同对象用不同窗口（按对象 id 区分）；
  - 只用一个窗口实例的宿主，换对象前窗口里有没保存的改动时，先走放弃确认，不直接换。

### `AlertDialog.vue`（成品）

在 `ModalDialog` 上包，固定这些：`role="alertdialog"`；`closeOnOverlay=false`；初始焦点在“取消”；尺寸 `default`。失败原因写在正文里，说明文字下面一段 `role="alert"`，不依赖页脚状态行（审查 F6：`sm` 没有状态行）。

```ts
interface AlertDialogProps {
    open: boolean;                 // 受控
    title: string;
    description?: string;          // 也可用 #description 插槽放多段内容
    confirmLabel: string;          // 必填
    cancelLabel?: string;
    tone?: "danger" | "neutral";   // 缺省 danger
    alternateLabel?: string;       // 第三个出口，点了发 alternate 并关闭
    /** 给了就在框里等结果。 */
    run?: () => Promise<string | null>;
}
// emits: update:open、confirm、alternate、cancel、closed
// slots: description
```

- **不给 `run`**：点确认就关闭，事件先后保持现在的合同（`update:open(false)` 先于 `confirm`，见 `AlertDialog.md` 与规范第 8 节最后一条）。S2 先写测试钉住现在的先后，再换实现。`lab-command-scene.ts` 里与此相反的注释照实际改正。
- **给了 `run`**：
  - 点确认进入进行中：确认与取消停用，Esc、点遮罩不生效；进行中再点不重复执行。
  - 完成后，返回 `null` 就关闭；返回字符串就留着，并把字符串写进正文的失败段落。
  - `run` 被 reject：写通用失败文字（经翻译端口），并把错误再抛一次，不吞错（与 nb-layout `SortableList` 的 `onMove` 一致）。文档写明：宿主应在 `run` 里自己 catch，按错误码交回文字。
  - 进行中宿主把 `open` 改成 `false`、或组件卸载：这次的结果作废（每次打开换一个令牌）。
- **“成功后同框换内容”不归它**：例如轮换密钥后显示新密钥、重置密码后显示新密码。这类保留为 `ModalDialog`，注释写“确认”类并说明理由。
- **删掉的写法**：触发器插槽与 `defaultOpen`；nb-story 问答页的 2 处改成受控写法。

### `Drawer.vue`

删掉 `modal`，一律挡页面；删 Lab 的“左侧、非模态”场景。

### 机检：`scripts/ci/ui-conventions.ts`（新，挂进 `governance:check`）

- **范围**：所有包 `src` 下的 `.vue`，含 nb-ui 自己；不含测试、Lab 与草稿目录。
- **组件名的解析**：先读 `<script>` 的 import 说明符，按本地名匹配（含别名）；`<component :is>` 不追。

规则：

1. **挡页面要写理由**：每个 `ModalDialog` 元素前面紧挨着一行注释 `<!-- 挡页面：<类别>，<一句理由> -->`。类别是 `确认`、`阻断`、`只看`、`网页表单`、`例外` 之一。转发 `modal` 一类参数的二次封装不在此列（`ModalDialog` 没有 `modal` 参数，封装层就是调用处）。
2. **有输入要绑 `dirty`**：`ModalDialog`、`FloatingWindow` 自己的模板子树里出现输入控件时，元素上要绑 `dirty`（任何值，包括 `:dirty="false"`）。输入控件指 nb-ui 的 `Input`、`Textarea`、`Select`、`SearchSelect`、`NumberInput`、`TagInput`、`DateInput`，以及原生 `input`、`textarea`、`select`。输入在子组件里时机检看不到，由开发构建警告兜住。
3. **挡页面的框里不开窗口**：`ModalDialog` 的模板子树里出现 `FloatingWindow` 时报错（窗口会落在模态遮罩之下）。

- **报错文字**：写出位置、违反哪一条，以及规范“4.2 同类零件的分工”的链接。
- **开启时机**：S3 写好、带测试，先用报告模式接入；S6 迁移完成后改成报错。

### 调用处迁移（按清单）

| 归类 | 改成 |
|---|---|
| 收不回的确认 | `AlertDialog`；会失败的用 `run`，有第三个出口的用 `alternateLabel`；成功后同框换内容的保留 `ModalDialog` 并写“确认”类理由 |
| 表单与工作面板 | `FloatingWindow`，绑 `dirty`；已是 `FloatingWindow` 的设置窗口、主题编辑器补 `dirty` |
| 小事 | `Popover` 贴在触发点 |
| 完成前页面用不了、只看 | `ModalDialog`，写“阻断”或“只看”类理由 |
| 官方站表单 | `ModalDialog`，写“网页表单”，绑 `dirty` |
| 书架的新建作品、作品信息 | `ModalDialog`，写“例外”类理由并注明 2026-10-11 的决定 |

同批修两处现存问题：

- 剧情工坊“新建剧情线”多出的“确认”，以及它用的裸 `<textarea>`；
- 官方站发邀请码第二步点外面会丢码。

S0 先补全清单：dev-panel、nb-story、官方站小说前端的 30 处，以及 Lab、草稿的 23 处。每处加一列，写明对应的 Spec 条目（审查 F13：约 29 处转成不挡页面的框在 Spec 里写着模态或点遮罩的语义），迁移各批时连同 Spec 一起改。

### 插件兼容

- 插件的兼容门是 `packages/neuro-book/src/shared/product.ts` 的 `PLUGIN_API_SINCE`。本 Task 把它提到发布时的版本，并在 `packages/neuro-book/CHANGELOG.md` 的“不兼容的改动”里列出：
  - `Dialog` 改名 `ModalDialog`；
  - `AlertDialog` 的 `confirmLabel` 必填，删掉触发器与 `defaultOpen`；
  - `Drawer` 删掉 `modal`；
  - 默认页脚不再有缺省的“确认”。
- 照提示重写 SDK 的快照测试（`src/sdk/sdk.test.ts`），同步 `plugin-sdk/README.md`。
- nb-ui 的迁移说明写 `packages/nb-ui/docs/migration-0.5.md`，格式照 0.4 那份，版本号随之升到 0.5.0。

## Spec 与文档改动

- **`ui-development-spec.md`**：
  - 4.2：挡页面的组件名改成 `ModalDialog`；例外加书架两处；注释格式写成机检认的样子；加“一个对象一个窗口”；删掉 `AlertDialog` 暂时做不到等结果的那条过渡说明。
  - 第 8 节：“有输入的框”一条改成“绑 `dirty`”，“正文里自己放了按钮”一条按新的默认页脚改写。
  - 2.1 层级顺序与 2.2 浮层外框里的组件名。
  - 审查 F21 列出的其余受影响条目，逐条核对。
- **组件文档**：
  - `Dialog.md` 改名 `ModalDialog.md` 并改写；
  - `FloatingWindow.md` 加 `dirty`、Esc 与“一个对象一个窗口”；
  - `AlertDialog.md` 重写；
  - `Drawer.md` 删 `modal`；
  - `DialogSurface.md`、`DetailDialog.md`、`ImagePreviewDialog.md` 改组件名。
- **其余文档**：`design-language.md` 第 103 行等处的组件名，nb-ui `README.md` 的组件表，`SettingsWindow.md`，`ThemeEditorWindow.md`。
- **Spec**：S0 列出的条目随各批迁移一起改；书架两处不改。

## 切片

0. **S0 补全清单**：派 Sonnet 只读整理漏掉的 53 处与 Spec 对照列，追加进清单。
1. **S1 改名与共有行为**：
   - `Dialog` 改名 `ModalDialog`，全仓库改名脚本只改名、行为不变；
   - `dirty`、开发构建警告零件、默认页脚；
   - `FloatingWindow` 的 Esc 只在焦点在窗口里时生效、`raise`；
   - `Drawer` 删 `modal`；
   - 合并调整两个框的测试，Lab 场景；
   - SDK 改名、快照。

   验证：nb-ui 测试，全部受影响包的类型检查（见“验证”），Lab 走查。
2. **S2 `AlertDialog` 成品**：先钉住现在的事件先后与 `role` 的测试，再换实现，再加 `run`、`alternateLabel`、正文失败段的测试；nb-story 问答页 2 处改受控写法；Lab 场景。
3. **S3 机检**：`ui-conventions.ts` 三条规则加测试，用报告模式接入 `governance:check`。
4. **S4 迁移 `packages/neuro-book/src`**：按插件分批，派编码子代理；每批连同对应的 Spec 条目与受影响的 e2e。
5. **S5 迁移其余包**：官方站、官方站小说、nb-agent-ui、nb-story、dev-panel，含两处现存问题。
6. **S6 收尾**：机检改成报错；规范与组件文档；迁移说明；`PLUGIN_API_SINCE` 与 CHANGELOG；nb-ui 版本号。
7. **S7 收口**：受影响的 e2e 文件，开发服务上逐个行为点一遍，前端实现审查（Sonnet）。

## 验收映射

弹窗组件没有 `docs/specs/` 条目，合同在组件文档里；调用处的行为合同在各插件的 Spec 里。

| 合同 | 由谁覆盖 |
|---|---|
| `ModalDialog.md`、`FloatingWindow.md` 原有的行为（改名后不变） | 改名后的 `ModalDialog.test.ts`、`FloatingWindow.test.ts` 原样通过 |
| `dirty`：四种关闭请求，放弃与继续编辑，焦点归还，Esc 只关最上层，与 `closeOnRequest=false` 同给，宿主直接关 | `ModalDialog.test.ts`、`FloatingWindow.test.ts` |
| 开发构建警告：有输入没声明 `dirty`，显式 `false` 不警告 | 同上（经注入接住警告） |
| 默认页脚只在有名字时画确认按钮 | 同上，加 `default-text.test.ts` |
| 窗口的 Esc 只在焦点在窗口里时生效 | `FloatingWindow.test.ts`（先复现、后修） |
| `AlertDialog.md`：角色、事件先后、`run` 的进行中、失败留着、reject、作废、第三个出口、焦点在取消、点遮罩不关 | `AlertDialog.test.ts` |
| `Drawer` 没有 `modal` | 类型检查（`checkUnknownProps`） |
| 机检三条规则，含别名导入、`v-bind` 展开、生产环境下保留注释 | `ui-conventions.test.ts` |
| 层级：设置窗口里开 `AlertDialog`、框里开放弃确认 | `useOverlayLayer.test.ts` 加用例，Lab 走查 |
| 各调用处的行为 | S0 对照列出的 Spec 条目与它们的 e2e 文件 |

## 验证

- **每片的检查**：
  - `bun run test:affected`；
  - 类型检查：neuro-book 前后端的 `vue-tsc`，以及 nb-ui、nb-site-web、nb-site-novels-web、nb-agent-ui、nb-story、dev-panel 各自的类型检查；
  - `governance:check`、`docs:check`。
- **真实页面**：在 Work 的开发服务上把这些逐个点一遍，并在 390 宽各看一次：
  - 挡页面与不挡页面两种框；
  - 有改动时关闭（放弃、继续编辑）；
  - 窗口外按 Esc；
  - 确认的等结果、失败、作废、第三个出口；
  - 设置窗口里的确认。
- **e2e**：只跑改到的组件对应的文件，超过 8 个时写明理由。
- **未验证的边界**：插件市场里按旧 API 写的第三方插件，只靠 `PLUGIN_API_SINCE` 拒装，不逐个验证。

## 不做与风险

- **不动的组件**：`Popover`、`AnchoredPopover`、`SidePanel`、`QuickPick`、`DetailDialog`、`ImagePreviewDialog` 的接口不改（后两个只改内部用的组件名）。
- **不合并重复表单**：`GoalsPage:330` 与 `CharacterGoalsTab:344` 是同一个“新建角色目标”表单的两份，记到 Work 的后续事项。
- **风险**：
  - 不挡页面以后，窗口开着时对象可能在别处被改或被删。规范要求只写改过的字段、对象没了就停用保存，各批迁移按这条改，审查逐处核对。
  - 原来靠焦点锁或点外面关闭的 e2e 会挂：按失败逐个改用例里的步骤，不放宽断言。
  - 机检规则 1 只认注释格式，不判断理由对不对；理由是否成立靠审查对着规范看。
  - 规则 2 看不到子组件里的输入，由开发构建警告兜底；警告只在开发构建里出现，靠开发服务上的走查看到。
