# nb-tree 包入口

本包位于 `packages/nb-tree`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)；本文件只写本包的约定。

`@notnotype/nb-tree` 是资源管理器与设定树共用的虚拟树（w00039 t50）：只画看得见的行、焦点留在树上（`aria-activedescendant`）、按键交给宿主、拖动与落点反馈、动画。行的内容与落点规则归宿主。行为合同是 [`ui.virtual-tree`](../../docs/specs/ui/virtual-tree.md)（随第 2 片写）。

## 边界

- 核心（`.` 入口，`src/` 下除 `vue/` 以外的文件）不依赖任何包，只许 `import type` 自 `vue`；`src/boundary.test.ts` 读源码核对。
- Vue 层（`./vue` 入口，`src/vue/`）只依赖 `vue`、`@notnotype/nb-ui`、`@notnotype/nb-layout`（拖动会话，只经 `.` 与 `./vue`）与核心。nb-ui 不依赖 nb-layout（[`monorepo-boundaries.md`](../../docs/modules/monorepo-boundaries.md)），所以这层不放进 nb-ui。
- 不引用宿主的源码：文件、条目这些语义经行的数据、插槽与宿主给的函数进来。

## 验证

```text
bun run typecheck   # 核心 tsc，Vue 层 vue-tsc
bun run test        # 核心 bun test，Vue 层 Vitest（*.dom.test.ts，happy-dom）
```
