---
schema: nbook.task/v2
taskId: t09-field-label-action
status: done
updated: 2026-12-09
---

# Field 标签行放一个操作

## 目标与范围

`Field` 加 `label-extra` 插槽：标签行右侧放一个操作（例如“添加”），不撑高标签行，不进控件的读屏名字。

起因：w00039 t54 第 10 轮原型想把“添加变化”放在“设定变化”标签行的右侧，`Field` 没有这个位置，只好外包一层定位容器（第 11 轮已改为放在列表末尾）。开发者 2026-12-09 在评审板 `r11-lib` 选了这一条。

合同：`packages/nb-ui/src/components/form/Field.md`（插槽与说明一段）。

## 当前状态

已合入 master。分支 `feat/w00063-t09-field-label-action` 两个提交：

- 给了 `label-extra`（且有 `label`）时根改为 `div`，标签自己是 `<label for>`（组形态仍是带 id 的元素），旁边是操作格；操作格高一行字（`h-[1lh]`）、竖向不裁。根是 `<label>` 时控件的读屏名字取整个 `<label>` 的文字，操作的字会拼进去，所以不能留在 `<label>` 里。`field-names.test.ts` 加一条：根是 `div`、输入框的 `labels` 只有字段标签、`<label for>` 指向它；把根改回 `<label>` 时它失败。
- `Field.md` 写插槽与理由；Lab 的 `Field` 加 `label-extra` 场景。

验证：nb-ui 表单两组测试 21 条、nb-ui 与应用 `vue-tsc`、`docs:check` 都过。Lab（本 worktree 的开发服务）：“只有标签”与“标签行带操作”两个场景里输入框都在第 27 像素，`sm` 的按钮竖直居中、上下各伸出 3 像素；输入框的名字只有“别名”；没有报错。
