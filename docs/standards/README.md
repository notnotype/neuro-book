# 工程标准

`docs/standards/` 保存跨功能域的编码与仓库协作流程。产品可观察行为仍以 [`../specs/README.md`](../specs/README.md) 登记的当前规范为准。

- [`code/README.md`](code/README.md)：按改动路径分流，只加载对应领域与语言的编码、性能和审查规范。
- [`prompts.md`](prompts.md)：给模型看的文字（Profile 提示词、开场、提醒、工具说明与伴生记忆种子）的语言、结构、角色/记忆披露、思维链边界与版本。
- [`repository-workflow.md`](repository-workflow.md)：Work 与 Task、Git、PR、合并和发布授权流程。
- [`public-issues.md`](public-issues.md)：公开 Issue 的标签与 Project 交付状态，只在接受外部贡献时用。
- [`releasing.md`](releasing.md)：发布手册：阶段与版本号、写变更记录、发版、流水线、失败与重跑、本机发布。

开发 Agent 的协作、汇报和决策合同位于根 [`../../AGENTS.md`](../../AGENTS.md)；文档职责、生命周期和 Reference 迁移合同位于 [`../README.md`](../README.md)。每项规则只维护一个真相源。

修改标准时同步入口指针，并运行 `bun run docs:check` 与受影响的治理测试。
