---
schema: nbook.task/v2
taskId: t04-taginput-suggestions
status: active
updated: 2026-12-09
---

# TagInput 支持候选补全

## 目标与范围

`TagInput` 能给一组候选，打字时过滤、可以选中加成一项，用于从已有人物、地点里选；打开候选的按钮在输入框里面。

起因：w00039 t54 第 10 轮原型的“参与者”要从样本里已有的人物里选，`TagInput.md` 的“不支持”写了候选补全，原型只好在输入框旁边另放一个选人按钮加 `DropdownMenu`。开发者 2026-12-09 在评审板上说“这个图标可以收到输入框里面去”，并定下组件没设计好、用着不顺手就随时改。

合同：`packages/nb-ui/src/components/form/TagInput.md`（布局、交互、数据、状态）。没有 Spec 条目。公开接口加 `suggestions`、`listLabel` 两个属性。

## 当前状态

已合入 master。分支 `feat/w00063-t04-taginput-suggestions` 三个提交：

- `5eb434744`：给了 `suggestions` 时末尾的输入兼作 combobox，列表用 `SuggestionMenu`（不抢焦点，写法同 `SearchSelect`）。打字时按包含（不分大小写）过滤，已加的不列；不默认高亮，回车照旧把打的字加成一项；上下键高亮后回车加高亮项，点一项也加；从候选里加的之后列表留着。末尾一个下拉箭头（`sm` 20px、`md` 24px 见方，不进 Tab 顺序），按下不让输入失焦、开合列表。按键在根上按捕获阶段先处理，选候选的回车与收列表的 Escape 不往外冒。
- `eeeda673c`：测试补“选候选的回车不往外冒”。原来那条去掉 `stopPropagation` 也照过：`choose` 先清空了输入框，reka 读到空串不会重复加项，拦截的真正用处是不让外面的表单、窗口把这次回车当成提交。
- `8f1085606`：`TagInput.md` 写候选的合同（标签加 `env:portal`），Lab 加 `suggestions`、`suggestions-sm` 两个场景；末尾输入的监听改经属性对象绑定（应用的 `tsconfig.web.json` 不认 `TagsInputInput` 上没声明的事件）。

验证：

- `TagInput.test.ts` 新增 4 条（共 11 条）。五处变异（回车不拦、默认高亮第一项、已加的照样列、Escape 往外冒、箭头按下失焦）各让至少一条失败，跑完已复原。
- nb-ui 表单与弹出列表两组 vitest 129 条全过；nb-ui `typecheck` 与应用 `vue-tsc -p tsconfig.web.json` 退出码 0；`docs:check` 通过。
- Lab（本 worktree 的开发服务，`TagInput` 的 `suggestions` 场景，真实键盘与鼠标）：打“沈”列出沈舟、沈母；下键两次回车加的是沈母，打的字没加；Escape 收起；候选外的“新人物”回车照样加；点箭头焦点仍在输入框、列出剩下的全部候选，热区 24×24；点一项加进去；没有报错与警告。亮色截图 problems 为空。

## 下一步

1. 并进 w00039 t54 草稿分支；第 11 轮原型的参与者改用候选，去掉旁边的选人按钮。
