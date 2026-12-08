# 计划：合并 Dialog 与 FloatingWindow、AlertDialog 改成成品、迁移调用处并加防错

## Context

起因与已定的决定都在 [t01 的 README](../t01-dialog-family-review/README.md) 的“决定”表与“当前状态”里（评审板 [`review v1`](../t01-dialog-family-review/artifacts/review/index.html)，开发者 2026-12-08 答复）：

- **合并 `Dialog` 与 `FloatingWindow`**：名字留 `Dialog`，用 `modal` 开关区分，缺省不挡页面；删掉 `FloatingWindow`。
- **`AlertDialog`**：改成在 `Dialog` 上包的成品，能等结果、写失败、放第三个按钮。`DetailDialog`、`ImagePreviewDialog` 保留为成品。
- **缺省值**：缺省不挡页面；有没保存的改动时点外面不关、先问；用默认页脚时按钮必须写名字。
- **`Drawer`**：只给窄屏与触屏，一律挡页面，删掉 `modal=false`。`SidePanel` 保留。
- **官方站网页的表单**：照旧用居中、挡页面的框。
- **调用处归类**：拿不准的 9 处按主会话的推荐。

开发者特别要求：**防止今后的 agent 再犯错**。这次的错不是不会写，而是“名字像缺省的那个组件挡页面”“缺省值会丢内容”“成品做不到，于是各处另起一套”。所以本计划先让接口本身挡住错用，再用类型、机检、文档兜底，不只靠写规则：

1. **接口**：错的用法写不出来。`Drawer` 没有 `modal`；默认页脚不给按钮名字就没有确认按钮；`dirty` 让“点外面丢内容”变成内置行为。
2. **类型**：`AlertDialog` 的 `confirmLabel` 必填。
3. **机检**：`governance:check` 拦下没写理由的挡页面 `Dialog`。
4. **开发构建里的警告**：只对一种模式有用的参数传错了模式时，警告一次。
5. **文档**：规范与组件文档已在 t01 改过一轮（`c84413ba4`），实现后按新接口再改一轮。

依据：

- [`ui-development-spec.md`](../../../../../packages/nb-ui/docs/ui-development-spec.md) 的“4.2 同类零件的分工”与第 8 节；
- 组件文档 `packages/nb-ui/src/components/feedback/{Dialog,FloatingWindow,AlertDialog,Drawer,DialogSurface}.md`；
- 调用处清单：本地 `.local/agent/works/w00063-nb-ui-dialog-consolidation/tasks/t01-dialog-family-review/inventory.txt`，共 77 处。

工作方式：

- **分支与 worktree**：Work 分支 `refactor/w00063-nb-ui-dialog-consolidation`，worktree `.worktree/w00063-nb-ui-dialog-consolidation`。
- **分工**：nb-ui 与机检由主会话写；调用处迁移按包分批，每批交主会话审 diff。
- **约束**：不 push。

## 技术选型

- **拖动、缩放、叠放**：沿用 nb-ui 现有的 `useFloatingWindow`、`useOverlayLayer`、`useDialogClose`、`useDialogOrigin`、`DialogSurface`，合并只是把两个外壳合成一个。不引新依赖。
- **确认框**：不再用 Reka 的 AlertDialog 原语，改用 `Dialog`（Reka Dialog）加 `role="alertdialog"`。Reka AlertDialog 的 Action 按钮点了就关，这正是不能等结果的根因。
- **机检解析模板**：用 `vue/compiler-sfc`，vue 本来就是依赖，按模板 AST 找元素与它前面的注释；否决正则，属性跨行、注释与元素之间有空行时正则会漏。

## 关键设计

### `packages/nb-ui/src/components/feedback/Dialog.vue`（合并）

- **`modal?: boolean`**：S1 到 S5 缺省 `true`（现有调用不变），S6 翻成 `false`。
  - `modal=false` 时行为等于现在的 `FloatingWindow`：`useOverlayLayer` 走 `window` 一档，`useFloatingWindow` 管定位与拖动，`resizable` 时画缩放手柄，按最近聚焦叠放，关闭原因不含 `outside`。
  - `modal=true` 时等于现在的 `Dialog`。
  - 两种模式共用 `DialogSurface`、关闭请求、从触发点展开的动画。
- **只对一种模式有用的参数**：`overlayType`、`closeOnOverlay` 只在挡页面时有用；`resizable`、`minWidth`、`minHeight`、`update:width`、`update:height` 只在窗口时有用。开发构建里传错了模式，经 nb-ui 现有的开发检查出口警告一次。
- **`dirty?: boolean`**，缺省 `false`：
  - 为真时，所有关闭请求都先弹内置的放弃确认（用下面的 `AlertDialog` 成品，“放弃没保存的修改？”，按钮“放弃”“继续编辑”）。关闭请求包括 Esc、关闭按钮、取消，挡页面时还有点遮罩。选“放弃”才发 `update:open(false)`。
  - `closeOnRequest=false` 照旧留给要自己决定关不关的宿主。
  - `closeOnOverlay` 保留：显示一次性码、密钥的那一步要连“没改动时点外面关”也关掉。
- **默认页脚**：确认按钮只在给了 `confirmLabel` 时出现，删掉 `dialog.confirm` 文案键。三样都没给时（`confirmLabel`、`showCancel`、`#footer`）不画页脚。这样“正文里自己放按钮、底下多一颗点了没反应的确认”写不出来。
- **`defineExpose({raise})`**：同一个对象再点编辑时，宿主把开着的窗口提到最上，不开第二个。
- **只读不改**：`resolveDialogFrame` 的尺寸档、`busy`、`status`、插槽都不变。

### `FloatingWindow.vue`

S1 改成转发到 `<Dialog :modal="false">` 的薄包装，签名不变，方便分批迁移；S6 删掉，连同 `FloatingWindowCloseReason`。`useFloatingWindow` 留作 `Dialog` 的内部零件。

### `AlertDialog.vue`（成品）

在挡页面的 `Dialog` 上包，固定这些：`role="alertdialog"`、`closeOnOverlay=false`、初始焦点在“取消”、尺寸 `sm`、标题加说明。

```ts
interface AlertDialogProps {
    open: boolean;                 // 受控；删掉现在没有调用方用的 trigger 插槽与 defaultOpen
    title: string;
    description?: string;
    confirmLabel: string;          // 必填：按钮写明做什么
    cancelLabel?: string;
    tone?: "danger" | "neutral";   // 缺省 danger
    alternateLabel?: string;       // 第三个出口（覆盖 / 另存 / 取消这类），点了发 alternate
    /** 给了就在框里等结果：进行中按钮停用；完成后 null 关闭，字符串留着写进状态行；reject 时写通用失败文案并留着。 */
    run?: () => Promise<string | null>;
}
// emits: update:open、confirm（没给 run 时点确认就发，随后关闭，与现在相同）、alternate、cancel、closed
```

`run` 的形状照官方站 `AdminConfirmDialog` 已经验证过的做法：失败原因由调用方按自己的错误码翻译成文字交回来，成品不解析错误。

### `Drawer.vue`

删掉 `modal`（一律挡页面），删 Lab 的“左侧、非模态”场景。

### `scripts/ci/ui-conventions.ts`（新，挂进 `governance:check`）

扫描产品代码里的 `.vue`（`packages/*/src`，排除 nb-ui 自己、Lab 与草稿目录），规则：

1. **没写理由的挡页面框**：带 `modal`（真）的 `<Dialog>`，前面紧挨着要有一行注释 `<!-- 挡页面：确认|阻断|只看|网页表单 … -->`，四种取一。缺了报文件与行号。
2. **残留的旧组件**：出现 `<FloatingWindow>` 报错（S6 之后它已不存在，类型检查也会拦，这条给出指向规范的报错文字）。

规则 1 在 S3 写好并带测试，S6 迁移完成后才开启，开启前用报告模式看全仓库命中数。

### 调用处迁移（按 t01 清单）

| 归类 | 处数 | 改成 |
|---|---|---|
| `AlertDialog` 做的确认 | 16 | 照旧；会失败的改用 `run` |
| 用 `Dialog` 搭的确认 | 19 | 能用成品的换成 `AlertDialog`（13 处在框里等结果的用 `run`，4 处有第三个出口的用 `alternateLabel`）；成品放不下的保留挡页面 `Dialog` 并写理由 |
| 表单与工作面板 | 22 | 不挡页面的 `Dialog`，加 `dirty`（清单里的 19 处，加上拿不准里的上下文检查器、会话树、新建表情包） |
| 已是 `FloatingWindow` | 2 | 改名为不挡页面的 `Dialog`（设置窗口、主题编辑器） |
| 小事 | 7 | `Popover` 贴在触发点（清单里的 4 处，加上新建 Profile、重命名表情包、“检测全部模型”的确认；表情包的新建与重命名是同一处调用，拆成两种） |
| 完成前页面用不了、只看 | 7 | 挡页面 `Dialog` 加理由注释（清单里的阻断 3 处、只看 1 处，加上选服务器目录、保存冲突、裁头像） |
| 官方站表单 | 5 | 挡页面 `Dialog`，注释写“网页表单”（问卷限额、发邀请码、客户端、改密码、绑定账号） |

同批修两处现存问题：

- 剧情工坊“新建剧情线”多出的“确认”，以及它用的裸 `<textarea>`（换成 `Textarea`）；
- 官方站发邀请码第二步点外面会丢码。

### 版本与插件 SDK

- nb-ui 升到 0.5.0，写 `packages/nb-ui/docs/migration-0.5.md`，格式照 0.4 那份。
- 插件 SDK 的 `src/sdk/components.ts` 去掉 `FloatingWindow` 与 `FloatingWindowCloseReason`，同步 `plugin-sdk/README.md`。

## Spec 与文档改动

- `ui-development-spec.md`：
  - 4.2 里“用 `FloatingWindow`”改成“用不挡页面的 `Dialog`”；
  - 删掉 `AlertDialog` 暂时做不到等结果的那条过渡说明；
  - 第 8 节“有输入的框”一条改成“传 `dirty`”；
  - 层级表里的“浮动窗口各层”改叫法。
- 组件文档：
  - `Dialog.md` 按两种模式重写；
  - 删掉 `FloatingWindow.md`；
  - `AlertDialog.md` 重写；
  - `Drawer.md` 删掉 `modal`；
  - 合并后零件的职责如有变化，改 `DialogSurface.md`。
- 其余：
  - `design-language.md` 第 103 行的“`Dialog` 与 `FloatingWindow`”改叫法；
  - nb-ui `README.md` 的组件表；
  - `SettingsWindow.md`、`ThemeEditorWindow.md`。
- 设置窗口、主题编辑器的行为不变，没有 `docs/specs/` 条目要改。

## 切片

1. **S1 nb-ui 合并**：
   - `Dialog` 加 `modal`、`dirty`，改默认页脚，加 `raise`；
   - `FloatingWindow` 改成薄包装；
   - `Drawer` 删 `modal`；
   - 合并 `Dialog.test.ts` 与 `FloatingWindow.test.ts`，补 `dirty` 与页脚的用例；
   - Lab 场景加“不挡页面”“有改动时关闭”。

   验证：nb-ui 的测试，`vue-tsc`，Lab 走查。
2. **S2 `AlertDialog` 成品**：实现、`AlertDialog.test.ts`（等结果、失败留着、成功关闭、第三个出口、焦点在取消）、Lab 场景。
3. **S3 机检**：`ui-conventions.ts` 加测试，先用报告模式接进 `governance:check`。
4. **S4 迁移 `packages/neuro-book/src`**：62 处，按插件分批提交。
5. **S5 迁移官方站与 nb-agent-ui**：15 处，含两处现存问题。
6. **S6 收尾**：
   - 翻缺省 `modal=false`，删掉 `FloatingWindow`；
   - 机检改成报错；
   - 写 0.5 迁移说明、改文档、升版本号、改 SDK。
7. **S7 收口**：受影响的 e2e 文件，开发服务上逐个模式点一遍，前端实现审查（Sonnet）。

## 验收映射

弹窗组件没有 `docs/specs/` 条目，合同在组件文档里，验收对到用例：

| 合同 | 由谁覆盖 |
|---|---|
| `Dialog.md` 两种模式（遮罩、焦点、拖动缩放、叠放、关闭原因） | `Dialog.test.ts`（合并后） |
| `dirty` 的放弃确认（四种关闭请求，放弃与继续编辑） | `Dialog.test.ts` |
| 默认页脚只在有名字时画确认按钮 | `Dialog.test.ts`、`default-text.test.ts` |
| 传错模式的参数有开发警告 | `Dialog.test.ts` |
| `AlertDialog.md`：`run`、第三个出口、焦点在取消、点遮罩不关 | `AlertDialog.test.ts` |
| `Drawer` 没有 `modal` | 类型检查（`checkUnknownProps`） |
| 机检两条规则 | `ui-conventions.test.ts` |
| 层级：窗口里开 `AlertDialog`（设置窗口） | `useOverlayLayer.test.ts` 加用例，Lab 走查 |
| 各调用处行为 | 受影响的 e2e 文件（S4、S5 按改到的组件找） |

## 验证

- **每片**：`bun run test:affected`，neuro-book 的前后端 `vue-tsc`，官方站与 nb-agent-ui 的类型检查，`governance:check`，`docs:check`。
- **真实页面**：在 Work 的开发服务上，把挡页面、不挡页面、改动时关闭、确认等结果、确认失败、第三个出口逐个点一遍，并在 390 宽各看一次。
- **e2e**：只跑改到的组件对应的文件，超过 8 个时写明理由。
- **未验证的边界**：插件市场里按 0.4 写的第三方插件，只靠 `engines` 范围拒装保护，不逐个验证。

## 不做与风险

- **不动的组件**：`Popover`、`AnchoredPopover`、`SidePanel`、`QuickPick`、`DetailDialog`、`ImagePreviewDialog` 的接口不改。
- **不合并重复表单**：`GoalsPage:330` 与 `CharacterGoalsTab:344` 是同一个“新建角色目标”表单的两份，记到 Work 的后续事项，不在本 Task 合并。
- **风险**：
  - 不挡页面以后，窗口开着时对象可能在别处被改或被删。规范要求保存只写改过的字段、对象没了就停用保存，各调用处在迁移时按这条改，审查时逐处核对。
  - 原来靠焦点锁或点外面关闭的 e2e 会挂，按失败逐个改用例里的步骤，不放宽断言。
  - 机检规则 1 只认注释格式，不判断理由对不对；理由是否成立靠审查对着规范看。
