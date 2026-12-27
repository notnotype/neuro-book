# nb-workflow-ui 包入口

本包位于 `packages/nb-workflow-ui`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)；本文件只写本包的约定。

`@notnotype/nb-workflow-ui` 把一次工作流运行画给人看：活态拓扑图、耗时时间线、节点检视器、运行胶囊与对话里的紧凑卡片。它只认 `@notnotype/nb-workflow/protocol` 的图快照，不认任何一个具体流程；行为合同见 [`ui.workflow-view`](../../docs/specs/ui/workflow-view.md)。

## 边界

- 核心（`.` 入口，`src/` 下除 `vue/` 以外的文件）是纯 TS：不引 Vue、不碰 DOM，只许 `import type` 自协议。布局是确定性的：同一份快照得到同一组坐标，文字宽度用估算，不量 DOM。
- 渲染层（`./vue` 入口）只依赖 `vue`、`@notnotype/nb-ui`、协议的类型与核心。不发请求、不读存储：快照、节点详情、选中之外的动作都由宿主经 props 与事件给。
- 不出现领域的词（代码、注释与消息目录都算）。领域内容由宿主放进 `WorkflowRunShell` 的三个插槽。
- 不引图形库（`mermaid`、`@vue-flow`、`elkjs`）；图是原生 SVG。
- 不画侧边与顶边的装饰色条，中文不用斜体，颜色全部取 nb-ui 的变量。`src/architecture.test.ts` 与 `src/vue/style-tokens.dom.test.ts` 核对这几条。

## 布局引擎

`src/layout/`：`fold.ts` 把循环的多轮折成一轮，`layers.ts` 分列与排序，`graph.ts` 出坐标与路径，`causal.ts` 算选中后亮哪些，`replay.ts` 是单步回放，`chain.ts` 压成迷你进度链。改字号要同时改 `graph.ts` 的 `GRAPH_TYPE`：卡片宽度按它估。

## 验证

```text
bun run typecheck   # 核心 tsc，渲染层 vue-tsc
bun run test        # 核心 bun test，渲染层 Vitest（*.dom.test.ts，happy-dom）
```

真实浏览器里的样子在应用 Component Lab 的 `nb-workflow-ui/` 场景里看。
