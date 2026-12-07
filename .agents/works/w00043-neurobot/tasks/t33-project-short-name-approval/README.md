---
schema: nbook.task/v2
taskId: t33-project-short-name-approval
status: done
updated: 2026-12-07
---

# 审批比对时本书的短名与 id 写法算同一个地址

## 目标与范围

t32 规划者读代码发现：有作品的会话写 projects://<本书短名>/… 时，拒绝规则 project://… 拦不住，auto 模式也不算免问的本书写入（approval/hook.ts 展开后按字符串前缀比）；开发者 2026-12-03 定另开 Task

依据：[t32 计划](../t32-project-address-names/plan.md)的发现与[待定问题](../t32-project-address-names/questions.txt)第 4 题（`approval/hook.ts:60`、`75-80`、`284`，从代码推断，没跑探针）。先用真实探针复现再定修法；碰安全边界，按高风险审查（Opus 加 omp）。

合同：预计改 [`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md)。

## 决定

1. 2026-12-03 复现确认（Opus，真实项目子进程与 `nbook.agent`，[报告](evidences/repro.txt)）：有作品的会话用 `projects://<本书短名>/…` 读写时，用户层与作品层的拒绝规则（读与写、write 工具与 shell 重定向）都拦不住；auto 下不算免问的本书写入（多问一次审批模型）；反方向规则写成短名时也不等价。原因：资源视图的 `expand` 只把 `project://` 换成 id，判定（`nb-harness/src/kit/approval/hook.ts`）按展开后的字符串比，执行按短名解析到同一个目录。缺口早于 t32。
2. 主会话按开发者的“审批规则保持最低限度”（2026-12-02）选最小的修法：资源视图建起时取一次主项目的短名（登记后不变），`expand` 把 `projects://<主项目短名>/…` 改写成与 `project://` 相同的全局地址；判定层不动。别的书的短名写法、规则里写成短名的反方向记为已知限制。碰安全边界，按快速审查（Opus 加 omp）。

## 当前状态

2026-12-03 经 nbdev 新建，尚未开工。

- 2026-12-07 实施与审查：实现 `93b7356fb`、`2d84093fd`（Opus coder），实现审查（Opus，omp 第一次被安全过滤拦下、按新规则改写说明重试一次后出了完整报告，[Opus](evidences/impl-review-opus.txt)、[omp](evidences/impl-review-omp.txt)）：重要 2（审批与执行判到两本书、短名通配规则失效）、建议 2；修正 `d88ed8f85`（每次现查，补用例），按审查者备选删掉 `ensureName`（`38799b2b3`），合入 master `f4d73949e`。逐句核对（Sonnet）没实现 0、字面不符 0，补三条用例 `111863d9b`（合入 `8f125aa7e`），去标记 `c88a820a0`。

## 已知限制

通配或花括号写短名的拒绝规则在本书会话里不再匹配短名写法；短名表里查不到主项目时短名写法不改写（直到下一次读更新）；第一次审批早于首次读完成时同样（窗口是一次模型往返）；一次重读恰好落在审批与执行之间时两边可能一时取到不同的表；登记表卡住时打开会话不等读，但没有测试断言这一半。写在 `agent/resources.md` 与 `agent/permissions.md`。

## 下一步

无。
