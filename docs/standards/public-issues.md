# 公开 Issue 与 Project 状态

只在接受外部贡献、维护公开 Issue 与 Project 时用；本地开发的待办写成 Task（[Work 规则](../../.agents/works/README.md)），不依赖这里的标签与状态。

## Issue 标签

每个开放Issue恰好保留一个现有`type:*`和一个现有`status:*`。`type:*`按Issue实质选择；`status:*`只有：

- `needs-triage`：尚未整理；
- `needs-info`：缺报告者信息；
- `needs-design`：仍需调研、Proposal 或开发者取舍；
- `ready`：公开范围可被外部贡献者认领；
- `claimed`：已有实现owner，提醒其他贡献者不要并行；
- `blocked`：存在外部依赖。

这些标签用于公开协作，不是本地开工的权限锁。远端写入仍需具体授权；未获授权时按 [Issue 草稿规则](../../.agents/issues/README.md) 维护 Draft-Key。取得编号后由 Work 写 `issueId: i<编号>`；无 Issue 工作写 `issueId: null`。

## Project 交付状态与统一评审

Issue 项目条目是需求交付状态的唯一 owner；Project 是可选投影，不决定本地能否工作：

- `Backlog`：未承诺；
- `Ready`：可安排；
- `In progress`：实现已开始；
- `In review`：等待审查，或PR合并后等待开发者统一评审；
- `Done`：覆盖范围的PR已全部合并，且开发者针对当前merge revision集合明确确认统一评审通过。

获对应远端元数据授权后，执行者可直接同步状态，也可委派批量维护。审查要求返工时退回 In progress。Task completed、CI 通过、Issue 关闭、审查建议合并或 PR 合并都不能单独触发 Done；Project 自动化不得把 Issue 关闭映射为 Done，统一评审视图必须包含已关闭 Issue。

记录Done时保留Issue、项目条目ID、PR、revision和开发者确认来源。
