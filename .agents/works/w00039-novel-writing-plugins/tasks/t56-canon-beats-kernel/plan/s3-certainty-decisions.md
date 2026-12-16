# 第 3 片：确定度、已记账与决策

依据 model 输出 40、46、48，状态与转换；revisions 输出 3、11（补偿守的规则）、29、31；ADR 0074。代码放 `src/world/certainty.ts`，决策状态表改 `src/world/decisions.ts`，还原的护栏放 `src/world/revert-guard.ts`。

## 写入规则

- 设想不能已记账（`invalid-certainty`）。
- 新建的定了的变更：`what` 为 `opening`、`bookkeeping`，以及就地改、记一笔、语义档记一笔、一次改几处的剧情变化新建的，没写 `booked` 时置上；别的照请求。
- 自动记账（输出 29 第二条）：写入后“定了、没记账、有正文讲述”而写入前不是“定了、有正文讲述”的，派生改动置 `booked`。作者撤回以后不再自动记（判据本身保证，测试覆盖）。
- `what: plan` 保留，含义“规划”。
- 写入时的检查按成员：定了、已记账、有先后的照原已写规则查出场与套上；定了没记账或没先后的不查，套不上的按计划模式进待处理；设想不查、不套、不报。

## 决策的几组拍（model 输出 48，revisions 输出 31）

`groups` 与 `candidates` 二选一、`id` 规则、至多 20 组、每组 1 到 100 拍、同一变更至多出现在全部决策的一组里、待定时各组都是设想且同线（`invalid-candidates`）。拍板必须 `chosen`；派生改动把选中组改定了（有正文讲述的照自动记账）。重新打开：选中组退回设想、清空 `chosen`；其中有已记账或正文讲述的拒收 `invalid-transition` 列出。组里的变更不能被请求直接改确定度（`candidate-certainty`，与 `invalid-certainty` 同时只报前者）。落选由决策状态推出，读取标“落选”与所属决策。授权的 `binds` 只按请求原样算。

## 还原补偿守的规则（revisions 输出 11 planned 句）

补偿后对“改到的对象与直接相连的”（边的另一端、同一决策、以它为切口或触发处的分叉——分叉部分第 6 片补）查：因果不成环、前因够得着、因早于果、键不重（`order-taken`）、设想不记账、决策组确定度。不满足整次拒收 `validation-failed`，每条细项带 `blockedBy`：被还原修订之后改过另一端对象（及它所在决策、分叉）的修订，从新到旧。不用 `index.touched`：它只记每个对象最后一次改动的版本，拿不到一串，而且可能就是被还原的那次；补偿失败时从被还原修订的版本往后扫修订表的 `ops` 收集，只在失败时算。不替作者挪、改、撤。连同依赖一起还原时按整次补偿后的世界查。现有补偿里的 `causalProblems(…, true)` 并进这里。

## 读取

`changes` 每条带确定度、已记账、写没写（model 输出 46，按当前正文的生效讲述）、落选；新筛选在第 8 片。

## 测试

新 `tests/certainty.test.ts`（model 场景 13、14；自动记账的四种触发与撤回后不再触发；`opening` 缺省记账）；`tests/decisions.test.ts` 加拍板与重新打开、`candidate-certainty`、授权 `binds` 不含派生改动；`tests/revisions.test.ts` 加 revisions 场景 13（真实的 `World.revert`，`blockedBy` 列出 R3；变体：另一端被连改两次，`blockedBy` 两个都在、从新到旧；拍板修订还原得 `invalid-certainty`）与“挪走的旧键被新写入占用后还原挪动得 `order-taken`”。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
CANON_DIFF_SEEDS=40 bun test tests/differential.test.ts
cd ../neuro-book && bun scripts/perf/canon-scale.ts
```

规模脚本加 s1“规模脚本”表第 3 行的形状（自动记账、决策组），记发布中位数。

补（2026-12-16）：还原时，只因局部重键改过的 `at` 不恢复、不产生依赖（Spec canon/revisions 输出 11、12；实现细节见 s2 的“局部重键”）。

## 第 2 片留下的

- 读取时给每条前因分类（普通、跨世界线、够不着，model 输出 39）：第 2 片只做了写入时的 `line-unreachable`。本片在变更的读取结果里补上分类，`tests/causal.test.ts` 加三种分类各一条。
