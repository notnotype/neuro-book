# 计划审查 r1（Opus）的处置

审查报告：[`plan-review-r1-opus.txt`](plan-review-r1-opus.txt)。25 条全部采纳，计划改为第二稿。

| 条 | 级别 | 处置 |
|---|---|---|
| 1 | 重要 | 采纳：`providerName` 取旧名字，提示词不变 |
| 2 | 重要 | 采纳：`createKernelTranscript({toolName})` 去掉 `story.` 前缀 |
| 3 | 阻断 | 采纳 (a)：转换器给只有 `run_end` 的运行补 `turnStarted`+`input`；测试断言上一轮回复状态不变 |
| 4 | 重要 | 采纳：位置事件声明带 `display`，`render.position` 交回原文；转换器照真实内核写的同一事件抄字段 |
| 5 | 重要 | 采纳：校验分结构层与语义层，另断言 `problems()` 为空 |
| 6 | 重要 | 采纳：计划写出逐字段映射（工具名→id、出错与取消的助手消息→`modelFailed`、块 `type`→`kind`、交卷补 `runEnded.result`），明说只合成显示与校验需要的事件 |
| 7 | 重要 | 采纳：写明运行切分与提醒识别规则 |
| 8 | 建议 | 采纳：一问一份带通道的 Profile；写完核对最后一条事件 |
| 9 | 建议 | 采纳：文字增量照推，`assistant` 去掉 thinking |
| 10 | 建议 | 采纳：写明 probe 的结果映射 |
| 11 | 阻断 | 采纳：`modelErrorText` 留着、搬到 `cause.ts` |
| 12 | 重要 | 采纳：删除清单补 `tests/support.ts`；`REDACTED_KEY` 改从内核转出；根入口保留名字列成完整清单 |
| 13 | 重要 | 采纳：密钥不回落的用例先改写进 `omp.test.ts` 再删 provider.test.ts |
| 14 | 重要 | 采纳：验收映射按编号补全，标出真实适配器的条目 |
| 15 | 建议 | 采纳：ADR 与已接受提案只改链接目标；viewer.md 从表里去掉 |
| 16 | 建议 | 采纳：决定 6，发布清单本 Task 不动 |
| 17 | 建议 | 采纳：网页自建事件 id → seq 表，全部走 `applyEvent`；复查从 `input` 的 payload 读 |
| 18 | 阻断 | 采纳：增量帧不合并，按订阅者重编号 `n`；验收补两个订阅者先后加入 |
| 19 | 建议 | 采纳：`compaction: false`；`approve` 只放行 `read` |
| 20 | 建议 | 采纳：决定 2 写明混交卷的说明改用内核文字 |
| 21 | 重要 | 采纳：缺省只报告，`--apply` 才写；读不成与不能续问的原因分开写 |
| 22 | 建议 | 采纳：决定 2 写明既有对话全部只能查看与备选，交开发者追认 |
| 23 | 重要 | 采纳：“模型”“模型目录”两节与验收 8 并入 `harness/models.md` 新的一节 |
| 24 | 重要 | 采纳：第 1 片只加新符号；引擎、服务、合同、网页合为第 2 片，片末全绿 |
| 25 | 建议 | 采纳：Lab 回放用 `createTestSession` 重录，e2e 用例同步 |
