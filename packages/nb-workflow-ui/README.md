# @notnotype/nb-workflow-ui

工作流运行的通用视图。给它一份 `WorkflowGraphSnapshot`（`@notnotype/nb-workflow/protocol`），它画出活态拓扑图与耗时时间线；点节点看详情，批处理可以只看待核的几项。

```vue
<script setup lang="ts">
import {WorkflowRunShell} from "@notnotype/nb-workflow-ui/vue";
</script>

<template>
    <WorkflowRunShell :graph="graph" title="资料核对" tone="running" stoppable :detail="detail" @update:selected="loadDetail" @stop="stop">
        <template #artifact><!-- 产物，由宿主画 --></template>
        <template #actions><!-- 动作，由宿主给 --></template>
    </WorkflowRunShell>
</template>
```

宿主还要：

- 在 nb-ui 之后导入 `@notnotype/nb-workflow-ui/tailwind.css`，图标类名才会生成；
- 注入翻译端口时登记 `@notnotype/nb-workflow-ui/locales` 的目录（中英两份），不注入时用自带的缺省端口。

单独用布局：`import {layoutWorkflowGraph} from "@notnotype/nb-workflow-ui"`，纯函数，返回卡片坐标、边的 SVG 路径与循环的范围。

组件的合同在 `src/vue/` 下与组件同名的 `.md`；开发约定见 [`AGENTS.md`](AGENTS.md)。
