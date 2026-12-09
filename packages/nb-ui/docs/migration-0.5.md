# 从 nb-ui 0.4 升级到 0.5

0.5 把弹窗按“开着时还要不要用页面”分成两种（规则见 [`ui-development-spec.md` 的“同类零件的分工”](ui-development-spec.md#42-同类零件的分工)）：挡页面的模态 `ModalDialog` 与不挡页面的浮动窗口 `FloatingWindow`，应用里的表单与工作面板缺省用窗口。旧名字没有保留别名：按下表一次改完。

插件 SDK 生成的插件缺省写 `engines.neurobook: "^<构建时的 SDK 版本>"`，按旧 API 写的插件会被拒绝安装，不会装上后静默失效。自己把范围写成 `>=` 的插件不受这层保护，升级前按下表检查。

宿主打开 vue-tsc 的 `checkUnknownProps`、`checkUnknownEvents` 后，漏改的组件名、属性与事件会在类型检查时报错。

## 改名与删掉的

| 组件 | 旧 | 新 |
|---|---|---|
| `Dialog` | `Dialog`、类型 `DialogCloseReason` | `ModalDialog`、`ModalDialogCloseReason`；先按下一节判断该不该换成 `FloatingWindow` |
| `AlertDialog` | `#trigger` 插槽与 `defaultOpen`（不受控用法） | 删掉：宿主自己放按钮，`@click` 里把 `open` 设成 `true` |
| `AlertDialog` | `title`、`confirmLabel` 可选，缺省“确认操作”“确定” | 必填：标题写要确认的事，确认按钮写这一步做什么（“删除”“吊销”） |
| `Drawer` | `modal` | 删掉：一律挡页面，只给窄屏与触屏用；桌面上贴边、不挡页面的面板用 `SidePanel` 或页面侧栏 |
| `ModalDialog`、`FloatingWindow` 的默认页脚 | 不给 `confirmLabel` 时有一颗“确认” | 只有给了 `confirmLabel` 才有确认按钮；正文里自己放了按钮的不用再关页脚 |

## 换成哪种框

| 这个框是 | 用 |
|---|---|
| 新建或编辑一个对象、设置、工作面板 | `FloatingWindow`，绑 `dirty` |
| 只关于一处、几下就完（改一个字段、几个选项里挑一个） | `Popover` 贴在触发它的按钮上 |
| 收不回的操作前确认 | `AlertDialog`；会失败、要在框里等结果的传 `run` |
| 完成前页面用不了（首次启动、选目录、裁头像、保存撞上别人的改动），或只看一样东西 | `ModalDialog`，元素前面紧挨着写 `<!-- 挡页面：<类别>，<一句理由> -->` |

`ModalDialog` 前面的这行注释由 `governance:check` 机检（`scripts/ci/ui-conventions.ts`），类别是确认、阻断、只看、网页表单、例外之一。

## 新增

- `dirty`（`ModalDialog`、`FloatingWindow`）：为真时关闭请求（Esc、关闭按钮、取消，模态还有点遮罩）先问“放弃没保存的修改？”，选“放弃”才关。框里有输入控件却没传 `dirty` 时，开发构建在控制台提醒一次；确实不需要时写 `:dirty="false"`。宿主自己写的“有改动时问一句”（拦 `request-close` 再弹确认框）删掉，改用它。
- `FloatingWindow` 外露 `raise()`（同一个对象再点编辑时把开着的窗口提到最上，不开第二个）与 `confirmDiscard(): Promise<boolean>`（只用一个窗口编辑几个对象时，换对象之前问一句）。
- `AlertDialog` 的 `run?: () => Promise<string | null>`：点确认后在框里等结果，resolve `null` 关闭，resolve 字符串留着并把原因写在正文里，reject 写通用的失败文字并交给 `reportError`。页面上为这次确认画的进行中与失败状态可以删掉。
- `AlertDialog` 的 `alternateLabel` 与 `alternate` 事件：第三个出口（例如“保存”“不保存”“取消”里的“不保存”）。
- `ModalDialog` 的 `description` 插槽：画在正文最前面，是面板的可访问描述（`aria-describedby`）。
- `Checkbox` 的 `ariaLabel`：只画方框时给原生框的名字。

## 行为变了的

- `AlertDialog` 建在 `ModalDialog` 上：面板宽度是 `default` 档（420px），遮罩只压暗、不模糊，从触发点展开。按 Esc 等于取消：先发 `update:open(false)`，再发 `cancel`（0.4 只发 `update:open(false)`）。宿主只接 `@cancel` 就同时覆盖了取消按钮与 Esc，原先为 Esc 补的取消逻辑删掉。
- `FloatingWindow` 的 Esc 归焦点所在的窗口（同时开着几个窗口时也是），焦点落在 body 上时归最后用过的窗口；焦点在页面别处时窗口不处理，也不拦下这次按键。
- `DropdownMenu` 收起时不再把焦点从选中项打开的窗口或浮层里抢回触发器：从“更多”菜单打开的窗口，焦点留在窗口里，Esc 对它生效。
- `Select` 收起后焦点回到触发器（0.4 整个拦下了还焦点，选完焦点落在 body）。`Popover` 除了点外面关的，收起后都把焦点还给 `anchor` 或触发器（0.4 只在 Escape 时还）。两者都等一个宏任务、焦点还丢着才还：宿主在选中或提交的回调里把焦点放到别处的，照旧留在那里。宿主为了接住丢掉的焦点自己写的 `focus()` 可以删掉。
- `Checkbox` 没有 `label`、`description` 与默认插槽时只画方框，不再把勾选值写成 `true`、`false` 当文字；方框旁边原来靠这两个字的，改传 `label`。只画方框的给 `ariaLabel`，或放进 `Field`。
- 文案目录：删掉 `dialog.confirm`、`alertDialog.title`、`alertDialog.confirm`；新增 `dialog.discardTitle`、`dialog.discard`、`dialog.keepEditing`、`alertDialog.failed`。宿主自己给 nb-ui 目录写过翻译的，按这几个键增删。

## 发版时一起改

- `package.json` 的 `version` 升到 `0.5.0`，`src/version.ts` 的 `NB_UI_VERSION` 同步；四个内置主题 `themes/*/manifest.ts` 的 `hostVersion` 改成 `^0.5.0`，否则主题装载器按 `^0.4.0` 拒绝全部内置主题。
- 依赖 nb-ui 的已发布包（nb-form、nb-agent-ui、nb-markdown、nb-story）一起升版本并发布；只发 nb-ui 会让旧版共享包把 0.4 装成第二份。
- 应用与插件 SDK 升 minor；应用的 `PLUGIN_API_SINCE` 改成这一版（发布手册的“发版”第 2 步，变更记录里已写了“不兼容的改动”）。
