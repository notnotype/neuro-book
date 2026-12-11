---
schema: nbook.task/v2
taskId: t03-client-index-signature
status: done
updated: 2026-12-11
---

# 客户端校验官方索引的签名

## 目标与范围

NeuroBook 内置官方市场公钥，刷新官方索引时校验签名、拒绝过期与回退的索引；添加时填了公钥的第三方市场照同样规则校验，没填的不变。给市场维护者 `nbooke market keygen` 与 `sign`。

合同：[`runtime.plugin-marketplace`](../../../../../docs/specs/runtime/plugin-marketplace.md) 输出 18 到 23、验收场景 11 到 14（2026-12-11 晋升 implemented）；[官方插件市场提案](../../../../../docs/proposals/official-plugin-market.md)、[ADR 0071](../../../../../docs/adr/0071-official-plugin-market-artifacts-and-signed-index.md)。

## 当前状态

2026-12-11 实现完成，同日开发者同意后合入本地 master（`8c8494e65`），没有 push。分支 `feat/w00065-official-plugin-market`（起点 `bac6649d2`）。计划见 [plan.md](plan.md)。

内置的官方公钥表现在是空的，官方市场地址与“尚未开放”的显示不变：服务端上线、生成第一代签名钥时把公钥填进表里（见 t02）。

提交（按先后）：`e24da1181` 签名格式包 `nb-plugin-format`；`7ad51e1f1` 验签刷新、缓存与市场源 v2；`99f691fa2` 测试；`9786a278e` nb-ui 原生按钮的点击监听（范围外的原有缺陷）；`dbf2afffc` 添加市场给公钥；`5d0a131a5` SDK 类型打包；`6d330a53e` `nbooke market`、文档与 e2e；`186cedf5d` 实现审查修正；`1127e805a` 前端审查修正。

审查：

- 计划审查一轮：[plan-review-r1.md](evidences/plan-review-r1.md)。
- 实现审查（Sonnet）：[impl-review.txt](evidences/impl-review.txt)。阻断 1、建议 6。修了第 1 到 3 条；第 4 条补了其中几处的测试，另两处要在锁内卡时序、价值低，没补；第 5、7 条不改（见下）；第 6 条记入[待确认清单](../../pending-confirmations.md)第 8 行。
- 前端审查（Sonnet）：[impl-review-web.txt](evidences/impl-review-web.txt)。重要 2、建议 4。重要两条已修，建议里的文案三条改了文字；“只填公钥时外部链接被丢弃”的测试没补。

验证：

在最终提交 `1127e805a` 上：应用与 nb-ui 类型检查通过；`nb-ui` 全量 753 条、插件页组件测试 144 条通过；`governance:check` 通过；`plugin-marketplace.e2e` 与 `plugin-links.e2e` 15 条通过（生产构建）。

在更早的提交上、之后改动没有碰到它们覆盖的部分：`src/plugins/plugins` 与 `src/plugin-platform` 的单测 678 条、命令行与 SDK 测试、5 处变异检查（都被测试抓到）、`release:smoke`（在实现审查修正之后、前端审查修正之前）、构建出的 SDK 里 `nbooke market keygen` 与 `sign`（私钥文件权限 0600）。没有在 Windows 与 pc-notype 上验证。

已知限制：

- 检查更新时，市场验签失败仍按 `market-unreachable` 报，具体原因在市场页上看。
- 缩短后的两条市场失败原因没有在 Lab 里按真实字体复核两行放不放得下，全文在悬停提示里。
- `src/sdk/sdk.test.ts` 有 2 条在 master 上就失败（SDK 组件清单缺 nb-ui 的 `Link` 等），与本 Task 无关，没有修。

## 收尾

2026-12-11 合入后：在主工作区跑 `release:smoke` 通过。Spec 晋升前逐句核对（Opus）发现代码没有缺陷、三处挡住晋升：一句写错（不认识版本的市场源文件并不是“只读”，而是整份读不懂、不覆盖）与两处没有测试（过期缓存照常可用、`add` 的公钥经远程合同传到）。补了三条用例（`dddfc67ae`，两处变异被抓到），Spec 里写少与措辞过实的几句一并改了，签名部分晋升。核对里另外几条轻的缺测试没有补：市场层翻转签名字节、换索引地址后的代号、签名记录写坏时的诊断、下载不带缓存条件、内置表非空时环境变量替换它、`keygen` 的钥 id 一行。

## 下一步

无。官方公钥表在市场服务端上线、生成第一代钥时填（见 [t02 计划](../t02-market-server/plan.md) 第 12 节末尾）。
