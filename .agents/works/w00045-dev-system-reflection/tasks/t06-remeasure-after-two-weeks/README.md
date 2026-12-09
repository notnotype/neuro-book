---
schema: nbook.task/v2
taskId: t06-remeasure-after-two-weeks
status: planned
updated: 2026-12-07
---

# 两周后复测 token 与时间

## 目标与范围

2026-12-21 前后复测，判断 [t03](../t03-speed-and-token-reflection/README.md) 到 [t05](../t05-governance-tooling-trim/README.md) 的改动有没有真的改变行为。文字规则没改变行为的，改成工具、钩子或机检；改变了的，把做法写进模板。

合同：行为合同未变（只读会话记录）。

来源：开发者 2026-12-07：“做完后就可以等两周后复测了”。

## 怎么测

脚本在 [t03 的 scripts/](../t03-speed-and-token-reflection/scripts/)，起始日期用 2026-12-08（改动在 12-07 合入），输出存本 Task 的 `evidences/`：

```bash
S=.agents/works/w00045-dev-system-reflection/tasks/t03-speed-and-token-reflection/scripts
R=~/.claude/projects/-home-notnotype-CodeRepository-neuro-book
python3 $S/transcript_stats.py $R 2026-12-08 > evidences/transcript-stats.json
python3 $S/transcript_stats2.py $R 2026-12-08 > evidences/transcript-stats2.json
python3 $S/output_split.py $R 2026-12-08 > evidences/output-split.txt
python3 $S/carry.py $R 2026-12-08 > evidences/context-carry.txt
python3 $S/verify_durations.py $R 2026-12-08 > evidences/verify-durations.txt
```

窗口是两周、基线是一个月：次数与小时按天折算再比，比例与分位数直接比。脚本按文件修改时间选会话，12-07 当天开、之后还在用的会话会混进旧数据，比之前先剔掉起始早于 12-08 的。

## 基线（2026-11-07 到 12-07，见 t03 的 evidences/）

| 指标 | 基线 | 对应的改动 |
|---|---|---|
| 带两个以上工具调用的回复占比 | 6% | 用户级规则“上下文与调用次数”：一次读完 |
| 主线程每次调用的上下文 | 平均 41 万，中位 37 万 | 一个 Task 一个会话、横扫交只读子代理 |
| 固定前缀 | 中位 5.4 万 token | 记忆索引 28.7 KB 降到约 17 KB，用户级规则删 omp 编码一节 |
| 主线程前台类型检查 | 6756 次、150 小时（中位 35 秒） | t04 增量；12-09 起纯 TS 程序又换成 TS 7（t07），复测窗口里两项叠在一起，单算 t07 看它的实测 |
| `docs:check` | 约 2900 次、单次约 25 秒 | t05 按改动范围 |
| 主线程读审查报告与证据 | 读文件量的 13% | `reviewing` 报告先列清单 |
| `docs/testing/README.md` 被读 | 60 次、单份 52.5 KB | t05 拆分，现 39.9 KB |

## 当前状态

已建，未开工。

## 下一步

12-21 前后开工；开新会话做。
