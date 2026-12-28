---
标签: [state:local, state:inject, env:portal]
别名: ["默认模型", "谁来做", "模型角色", "Default Models"]
---

# RolesPage

设置窗口“服务商与模型”页左栏里的“默认模型”（[`models/settings-pages.md`](../../../../../../../docs/specs/models/settings-pages.md) 输出 13 到 18）：不同的活默认用哪个模型、想多深。顶部一行常驻规则说明，下面按两张 [`SettingsGroup`](../../../../ui/settings/SettingsGroup.md) 卡片分列“按轻重分”（轻量、快速、主力、深度）与“专门的活”（内置的“压缩”与用户自建用途，标题右端有“加一种活”）；每行一个可搜索的模型下拉（只列启用且可用的模型，第一项“没选模型”）和一个加宽的思考档下拉，选了立即写。没选模型的标红，选的模型不可用时写原因。一家服务商都没有时同样画出 5 个内置项。与 [`ProvidersPage`](ProvidersPage.md) 共用同一个数据模块；它也是页面，不是宿主。

## 布局

一行从左到右：30px 的图标块（自建的是按钮）、名字与说明（自建的是两个输入框，删掉按钮在名字后面）、模型下拉（216px）、思考档下拉（156px）。卡片不到 600px 时两个下拉换到名字下面，一行排满。

## 交互

- 模型下拉选了即写（`setRole`），选回原值不写。绑着的模型现在不可用时，下拉里补一个停用的项写着它的引用，原因里也写出是哪个模型。
- 思考档下拉的选项来自所选模型的推理能力：第一项“思考：按模型默认”（清除）；能真正关闭的模型有“关闭”；只能降到最低档的模型没有这一项；档位没验证（OMP 对缺证据的模型物化的通用档）的选项带说明。选了立即写（`setRole` 只带 `effort`，不动所选模型）。
  - 没选模型、所选模型不可用、模型不推理、不能调档时下拉停用，原因写在框里（“先选模型”“用不了”“不支持思考”“思考档位固定”）；已存的档位仍显示在原因前，旁边有清除按钮。
  - 已存的档位不在当前模型的选项里（换模型后）：补一个停用的项，写“当前模型没有这一档，实际用 X”（X 是请求时夹取的结果，同内核的优先级），不替用户改掉。
- 自建项左边的图标按钮打开图标菜单（图标加中文名，当前的画勾，名字取自语言目录 `roles.icons.<键>`），选了写 `setRole` 的 `icon`；内置项只显示自己的图标。
- 自建项的名字与说明在失焦或回车时写（`updateRole`），名字清空时恢复原名、不写。
- “加一种活”加一个名为“新用途”的条目（`addRole`），它出现后焦点进它的名字框并全选。
- 别处改了角色时只换没在编辑的那几行的草稿，正在编辑的失焦后再以快照为准；回车之后紧接着失焦不重复写。
- 删掉自建角色（`removeRole`）不确认：角色本身没有别的数据，绑定随之消失。
- 写失败交给窗口通知（`reportWriteFailure`），控件随快照回到实际值。
- 打开到一个角色（`focus` 是角色 id，对话的“去绑定”用）：角色列表到了才取走（`takeFocus`），滚到那一行、焦点放在它的模型下拉上（`data-role-model` 钩子，不依赖行内控件的顺序）；不认识的 id 取走后不动。窗口已开在这一页时再来一次照样定位。

## 数据

```ts
defineProps<{
    store: ModelsStore;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
    focus?: string | null;                          // 页面上下文的 focus；缺省 null
    takeFocus?: () => string | null;                 // 取走 focus（页面上下文的 takeFocus）；缺省总是 null（Lab 与测试不给时不定位）
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。钩子：`data-models-roles-page`、`data-roles-rule`、`data-role-row`、`data-role-icon`、`data-role-unbound`、`data-role-problem`、`data-role-model`、`data-role-effort`、`data-role-effort-clear`、`data-role-add`。

## 状态

- 服务没有运行：顶部写只读原因，写控件全部停用；没有快照时不画。
- 一家服务商都没有：照常列出 5 个内置角色与未绑定状态。
- 只读：写控件全部停用。
- 出错：没绑定标红；绑定的模型目录里没有了、没启用或没有密钥时写原因，下拉标出错。

## 不支持

- 内置角色改名与删除（服务端拒绝为 `builtin-role`）；梯度只有四档，不能加。
- 自动回退：角色没绑定时报错，不换用别的模型（模型角色合同）。

## 隐藏通道理由

- `state:local`：自建角色名字与说明的输入草稿。
- `state:inject`：文字经宿主注入的翻译端口取。
- `env:portal`：下拉与提示传送到 `body`。

数据模块、`writable` 与 `reportWriteFailure` 都经属性传入，读写走的是这条明面通道，所以页面没有 `io:*` 与 `state:shared-*` 标签，能在 Lab 里摆出来。
