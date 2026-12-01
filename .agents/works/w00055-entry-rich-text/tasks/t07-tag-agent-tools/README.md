---
schema: nbook.task/v2
taskId: t07-tag-agent-tools
status: planned
updated: 2026-11-29
---

# 登记标签的 Agent 工具

## 目标与范围

t06 原 S4 推后的部分：canon_tags、canon_write 说明、被拒附用法、读不到的信号、翻译带登记表摘要、续读游标绑定读取戳（开发者 2026-11-29：Agent 工具最后做）

合同：[`canon/tags.md`](../../../../../docs/specs/canon/tags.md) 里给 Agent 的条目、[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)。清单与 omp 计划审查的 03、12、14 条见 [t06 计划的重排一节](../t06-tag-registry/plan.md#2026-11-29-重排开发者先做界面agent-工具最后做)；写入一侧接登记表那一段随 t06 合入。

## 当前状态

2026-11-29 经 nbdev 新建，尚未开工。按开发者 11-29 定的先后，排在 w00039 的其余设定组（t47）、剧情与设定统一（t48）与开发者手测之后，和 w00039 t20 的其余工具一起做。

t06 晋升核对（2026-11-29，[后端报告](../t06-tag-registry/evidences/promotion-check-backend.txt) 的 rendering 输出 8）查出一处要开发者定的：描述里的字段读不到时，Agent 拿到的是空着的描述（`<StatBar of="panel.魔力">一条“”进度条，</StatBar>`），分不出“值是空的”还是“没有这个字段”；rendering 输出 6 对 `V` 是给 null 带 `unavailable`。候选：描述里读不到的值写“未知”，或在开标签上带 `unavailable`。属于这里的“读不到的信号”，开工时先请开发者定。

2026-12-01 开发者：“标签描述里的字段读不到时按你的推荐”。主会话的推荐：开标签上带装饰 `unavailable="原因"`（同 `V` 的输出 6 与 9，几处读不到时取第一处的原因），描述里那一处照旧留空；去值（rendering 输出 22）一并去掉它。理由：与 `V` 一个信号，程序分得清；描述里写“未知”会和真值“未知”混。开工时按这条改 Spec 再实现。

## 下一步

轮到时先读 t06 计划里 S4 的原设计（第 5 节）与审查记录，按当时的工具地图改写。
