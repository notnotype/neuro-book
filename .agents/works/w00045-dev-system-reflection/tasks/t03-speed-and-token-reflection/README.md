---
schema: nbook.task/v2
taskId: t03-speed-and-token-reflection
status: active
updated: 2026-12-07
---

# 开发速度与 token 消耗的反思

## 目标与范围

用会话记录统计时间与 token 花在哪，找出能加快开发、节省 token 的改进，并决定哪些进项目模板。只读会话记录与仓库；给 NeuroBook 的修改由开发者挑，挑中的另建 Task。

合同：行为合同未变（只做统计与反思，不涉及产品行为与 Spec）。

来源：开发者 2026-12-07 要求继续 w00045，先反思哪里能加快开发、节省 token，并考虑提取进 `../agent-project-template`。

## 当前状态

- 统计：2026-11-07 起的 56 个主会话与 930 个子代理会话。脚本在 [scripts/](scripts/)（Python，只认 Claude Code 的会话格式），输出在 [evidences/](evidences/)。
- 反思：[reflection.md](reflection.md)，9 条候选，按估计收益排序，末尾列了进模板的部分。
- 主要结论：主线程缓存读约占一个月消耗的 55%，平均每次调用带 41 万 token 上下文；90% 的回复只带一个工具调用；最大的时间开销是类型检查（150 小时，没有一个包开增量）。治理文档本身只占读文件量的 3%。
- 治理盘点（开发者 12-07 问“治理里有没有多余的、对现有模型已经过时的”）：Opus 子代理逐条查了理由与近一个月的使用，报告 [governance-audit-opus.txt](evidences/governance-audit-opus.txt)，16 条。结论：确认为补偿旧模型而过时的只有 omp 编码禁止清单与 `governance:context`、`governance:worktree` 两个已被 nbdev 取代的命令；其余“防模型犯错”的规则 11 月到 12 月初仍有事故，不能删，其中几条该从文字改成工具缺省或机检。主会话抽查了三处矛盾与 omp 一节的大小，属实。
- 已做的小优化（开发者 12-07：“其他的小优化都可以顺手做了”）：
  - 用户级规则 `~/.agent/AGENTS.md` 加“上下文与调用次数”一节（候选 1、5）。
  - `reviewing` 报告开头先列一屏发现清单；`implementation-planning` 计划正文约一万字以内，超出拆切片文件（候选 6、7），提交 b51d664af。
  - 用户级 `task-reflection`：只在某个包或工具成立的坑不进 Agent 记忆；写回前看目标文件长度（候选 4、8）。
  - 记忆索引 28.7 KB 压到 19.5 KB：钩子截到第一句；删掉与规则重复或已过时的 7 条（并行 Bash、审查派给谁、t15 合入、UI 标准进度、w00026 派发、合入不请示、worktree 自己删，后两条的决定写进仓库文档）。
  - 盘点第 5 条的三处矛盾与 t01 第 7 条：`.omp/RULES.md` 回写改为直接写入、`autonomous-delivery` 编码子代理改 Sonnet、`works/README` 已合入的 worktree 自己清理、`repository-workflow` 合入不请示，提交 f513cae09。
  - 模板同步了“上下文与调用次数”一节、`reviewing`、`implementation-planning`、`task-reflection` 的同样改动（模板 2026-12-07 首次提交 642af9b）。
- 第 2 条（压缩阈值）：开发者已在 `~/.claude/settings.json` 给 Opus 5.5 设 `autoCompactWindow: 700000`，数据里九成分位 73 万与之相符；是否压低交开发者定，不当作小优化改。
- 第 3 条（类型检查）：另建 [t04](../t04-typecheck-incremental/README.md) 实测。

## 决定

- 2026-12-07 开发者：压缩阈值保持 70 万，不压低。
- 2026-12-07 开发者：盘点的推荐“按推荐做”，建成 [t05](../t05-governance-tooling-trim/README.md)。
- 2026-12-07 开发者确认 omp 已不做编码主力：用户级规则里“omp 作为复杂后端任务的编码主力”一节换成只讲审查的“后台跑 omp 审查”，`~/.agent/AGENTS.md` 从 17.6 KB 降到 13.4 KB。

## 下一步

反思部分已完成；后续工作在 t04、t05。
