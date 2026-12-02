---
schema: nbook.task/v2
taskId: t53-canon-eval-object
status: planned
updated: 2026-12-02
---

# Agent 用 eval 编辑设定条目

## 目标与范围

canon 给 eval 登记全局对象 canon：按批读、查结构、一次一条修订地改设定（不碰剧情）；现有四个工具兜底；评测台上对照两种方式

合同：[`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md) 加对象 `canon`；[`canon/project.md`](../../../../../docs/specs/canon/project.md) 加读方法 `entries`；视开发者的决定改 [`canon/revisions.md`](../../../../../docs/specs/canon/revisions.md) 输出 3 与 [`agent/builtin-profiles.md`](../../../../../docs/specs/agent/builtin-profiles.md) 输出 18。计划：[plan.md](plan.md)。

## 当前状态

2026-12-02 经 nbdev 新建。同日写出[计划](plan.md)第 1 稿；开发者定了开头三项（Agent 能给数写初值；位置与写回同作者；主创缺省开 eval），改成第 2 稿。设计审查（Sonnet，19 条：重要 10、建议 9，[`evidences/design-review-sonnet.txt`](evidences/design-review-sonnet.txt)）全部成立，按它改成第 3 稿（处理表在计划末尾）。要告知开发者的三处：主创本来就缺省带 eval（决定 3 不用改代码）；“Agent 能写初值”改用内核现有的做法，自动补“作者给的”依据，不在校验里开例外；改设定写回带原文依据的那一笔时被拒是原有缺陷（作者也会撞上），一并修。四个工具按能力必须留着（对象不做剧情里的变化），对照实验改成量好处、调说明。

实施在 `.worktree/w00039-t53`（分支 `feat/w00039-t53-canon-eval-object`）：

- S1（`19a37b767`）：`agent-tools.ts` 拆出 `agent-core.ts`（找世界、位置、名字解析、值预检、改法翻译、写入的先后 `publishEdits`），工具只留参数与给模型的文字，行为不变；引用值带名字交回时只留 `ref`（审查第 2 条），补进“字段操作的边界”用例。审查第 16 条点名的几处先后，现有用例已覆盖（重发连改过名、读后被改先回 stale-read、没有改动不发布），没另补刻画用例。验证：canon 工具与主文字测试 20 过；后端 tsc 过；变异（去掉只留 `ref`）被新断言拦住。

- S2（`10ee79bf8`、`ca3a014eb`、`743b167f5`）：Agent 经 `editEntries` 写进初值的精确档的数补依据“作者给的”（只对非作者的写入者，作者存下的数据不变）；改设定写回某一笔时数的依据一并换成作者给的（原有缺陷，作者也被拒成 basis-mismatch）；`editEntries` 发布后带读取戳（写队列里按候选世界算）；世界服务加 `entries`（树序、筛选、带字段与声明、带按块渲染、分页），远程合同带视图令牌拒收。验证：nb-canon 1005 过、类型检查过；应用侧 canon 后端与链路测试过；变异（不补依据、不换补丁依据、去掉视图拒收）都被拦住。没另做性能测量：设计审查在 2000 条合成世界上量过（取值 128 ms、渲染 262 ms），S3 接上对象后再量消息字节。S2 的实现审查交 Opus（后台）。
## 下一步

S3：对象 `canon` 与六个方法、文档、提示文字分两套；S2 审查回来后处理。
