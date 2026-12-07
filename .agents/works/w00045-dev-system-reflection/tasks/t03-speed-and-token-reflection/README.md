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
- 模板：还没动。

## 待开发者决定

- 9 条候选做哪些；做的另建 Task。
- 进模板的部分是否照 reflection.md 末尾的表做；做的话并入 [t02](../t02-template-as-upstream/README.md) 还是在本 Task 里先写模板。

## 下一步

等开发者挑选。
