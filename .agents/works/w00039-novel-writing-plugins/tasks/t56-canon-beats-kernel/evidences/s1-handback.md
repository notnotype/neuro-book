# 第 1 片交回与处理（2026-12-16）

Sonnet 编码子代理实现，提交 `25f64c490`、`972a4db33`、`4ebd0cc53`、`c464ec5a0`；主会话审 diff 后补 `0bd0ded87`（变异用例的期望值写成字面量类型，子代理补用例后没重跑类型检查，nb-canon typecheck 报 2 个错）。

## 主会话复跑

- nb-canon `bun test`：1008 过、21 跳过、0 败，退出 0；`bun run typecheck` 修正后退出 0。
- nb-time `bun test` 155 过、typecheck 退出 0。
- 差分测试 `CANON_DIFF_SEEDS=40`：43 过 0 败，退出 0；canon 后端与两进程测试 18 过 0 败，退出 0。
- 规模数字见 [scale.txt](scale.txt)；应用侧红的用例见 [s1-red.txt](s1-red.txt)。

## 子代理报的偏差与去向

| 偏差 | 处理 |
|---|---|
| `impact.rekeyed` 计划说删、Spec 留着 | 按 Spec 留，第 2 片计算 |
| `moved: {change, from?, to}`、`unplaced: {change, reason}` 形状 Spec 没定 | 接受；第 8 片对远程合同时写进 Spec |
| 启用前提示退成“稍后才生效” | Spec components 输出 6 补兜底；第 4 片恢复“第 N 章起生效”（s4 计划已加） |
| 就地改建出的变更没有讲述，21 个用例 `test.skip` | 第 4 片补读取位置的讲述后放开，收口时 skip 必须为 0 |
| 子线没有自己讲述时章末读不到 carry 的值 | 第 6 片 |
| `lines/pending.ts` 还留着 `line-planned` | 第 6 片 |
| `ChangeFilter` 缺 certainty、booked、ordered、told、discarded | 第 8 片 |
| 应用侧 agent 工具、eval 对象、web 仍是旧形状 | 第 8 片与 t58 |
| 其余（quote 说法不产生约束、核对点可见性跟随所指变更的线、`FindingAt.placement` 为键串等） | 与 Spec 一致或是实现细节，接受 |
