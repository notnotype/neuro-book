# w00039 t55 内核 Spec 审查意见的处理

处理对象：Sonnet 快速审查 `kernel-spec-review-sonnet.txt` 的 18 条（A01 到 A18），与写剧情插件 Spec 的人报的三条（B1 到 B3）。归类：成立要改／成立但接受取舍／不成立。改动都在 `docs/specs/canon/` 七份与 `docs/specs/plot/beats.md`、`docs/specs/README.md` 注册表一行，都是 planned 合同，不改代码。

| 条 | 归类 | 核实 | 处理 |
|---|---|---|---|
| A01 还原补偿与跨对象规则 | 成立要改 | `world.ts` 补偿只跑 `causalProblems`；Spec 只写了“遇倒置拒收”，别的跨对象规则没说，(a)(b)(c) 三个序列都成立 | revisions 输出 11 加“补偿守住的规则”（planned）：补偿照旧不查套不上、出场、依据与声明，但补偿后要满足因果（环、够不着、倒置）、先后键不重、设想不已记账、决策各组确定度、分叉可建与不越界；不满足整次拒收，细项带 `blockedBy`（最近改过另一端对象的修订）；出口是先用普通写入去掉挡着的东西或先还原 `blockedBy` 的修订，补偿不替作者挪先后、改确定度。非目标一节补一句；验收加场景 13。选“校验并拒收”而不是“补偿连带挪动”：提案第四部分第 2 节已定还原遇倒置拒收，且拒收不会留下违反不变量的状态 |
| A02 agent-tools 去掉了 planned | 成立，改法不同 | `canon_tags` 在 packages 下零命中；`agent-orchestration.ts` 的 `changes`、`writeChanges` 还是旧模型（`causal` 含 `inverted`、`links`、安放）；`query` 缺省 500、`cursor-stale`、`extensible`、problems 上限、`notes` 已实现。但这份 Spec 的 `status` 是 planned，`docs:check` 对 planned Spec 里的逐句标记报“整份都是 planned，句级标记删掉”（先试着恢复标记，机检即报 12 处），701e2a4e2 删标记正是为此 | 不恢复逐句标记；矛盾出在注册表一行，改写成“整份 planned、不逐句标，已有实现的是四个工具、`canon` 对象的六个方法与 `project` 参数，`canon_tags` 与按剧情侧第二版写的几项还没有”。证据一节的依据句补上 23g 与读取位置的新写法。planned Spec 本身不宣称已实现，读者按注册表与实现入口区分 |
| A03 新书第一次记一笔被挡 | 成立要改 | revisions 输出 8 的 planned 落点把“换算出初值点”也拒了 | 输出 8 改为：读取位置本身是 `initial` 才 `intent-not-allowed`；章位置换算成初值点时新变更排在这条线视图最前面（同 `{edge:"start"}`，子线上是切口紧后面），读取位置的讲述因前面没有主序讲述照常并入，同一位置读得到；model 输出 43 的“紧旁边”补上这一情形；验收 8 的那句标注 planned 口径，新增场景 12（新书与没讲过拍的子线） |
| A04 子线上 `{edge:"start"}` 恒越界 | 成立要改 | 输出 26 取视图最早一条的 `{before}`，子线视图最前是父线的拍，必早于切口 | 输出 26：主线上照旧，子线上 `start` 等于 `{after: 切口}`；输出 27 的首选位置兜底同样写成“子线上是切口紧后面” |
| B1 23b 的因果筛选名对不上 | 成立要改 | agent-tools 23b 还是 `unlinked`、`rootless`、`dangling`；plot/beats 输出 19 是 `isolated`、`rootless`、`danglingWritten` | 23b 的 `causal` 改为 `isolated`、`rootless`、`danglingWritten`，判据与诊断引 plot/beats 输出 19，在所读的线与位置上算；不认旧名与 `inverted`；场景 6 改用 `isolated` |
| B2 Agent 没有写插件记录的路 | 成立要改 | agent-tools 里没有任何插件记录的读写；开发者 2026-12-02 定 Agent 能干用户能干的几乎所有活 | 加 23g（planned）：读 `canon.records`；写是 `writeChanges` 的 `ops` 里的 `createRecord`、`setRecord`、`deleteRecord`、`restoreRecord`，与剧情变更同一次修订、同一条写入队列，校验全由内核做；剧情插件自己的规则不经这条路，写坏了由 plot/beats 输出 20 的检查报出；输出 27 的方法范围扩到 23g；场景 6 补一句 |
| A12 `at` 不认某一拍之前、之后 | 成立要改 | 输入里 `at` 只有 `initial` 与章；23f 与 model 输出 44 认“某一拍之前、之后” | 输入的 `at` 加 `{before}`、`{after}`（planned，可带 `line`），四个工具与 eval 的方法都认；失败表加 `position-invalid`（planned） |
| B3 `adjust` 放不下插件追加的挪动，显式 `at` 与 `adjust` 的先后没写 | 成立要改 | revisions 输出 28 只有内核自己算的挪动；plot/beats 输出 6 与验收 2 要整场跟着挪 | `adjust` 改成 `{moves, follow?}`：`follow` 每项 `{changes, after}` 是写入者追加的挪动。输出 28 写明一次写入的步骤：先按请求写好、显式 `at` 照输出 26 换键、第一次讲到的照输出 27 排，再本能力挪动，再按 `follow` 逐项挪，再本能力挪动一次；两次本能力挪动的并集与 `adjust.moves` 按集合比，不同 `adjust-mismatch`；`follow` 照写的做，变更要存在、有先后，挪的变更按输出 7 判版本冲突。预览带 `follow` 时按它算。plot/beats 输出 6 改为：跟着挪的拍写成 `follow` 并反复预览到不再落进别的场，写入带最后一次预览的 `moves` 与 `follow`；同时把那里误引的“规则同输出 8”改成输出 9（一场戏的规则） |
| A05 adjust 挪后的校验与同时组引出新倒置 | 成立要改 | (a) 挪过的拍算不算“改过”没写；(b) 同时组成员可能晚于 C，整组前挪会造出新倒置 | (a) 输出 28 与输出 3 写明：挪过先后的变更（本能力挪的与 `follow` 的）不算改过，套不上照输出 4 列进带来的变化，不拒收。(b) 挪动组只收先后不晚于 C 的变更，同时组里晚于 C 的成员不收也不从它接着走；挪动只往后挪，组里收全了不晚于 C 的后果，挪完不产生新倒置；反复取最早的前因挪到没有倒置为止，必然结束（追加的挪动造成的倒置由第二次本能力挪动处理） |
| A06 共用前因的平局 | 成立要改 | 原写法每条边一组、按前因先后处理，共用 C 时次序未定 | 同一个前因的全部倒置合成一组一起挪，组内按原来的先后，没有谁先谁后；验收 9 补“两条倒置共用 A”的例子与 `follow` 的例子 |
| A07 落选拍的确定度 | 成立要改 | model 输出 48 只拦待定候选改定了、已定选中改设想，落选组无规则 | model 输出 48 改为：出现在任何决策某一组里的变更（含落选），确定度只随决策状态改（待定、放弃各组设想；已定、被取代选中组定了、别的组设想），直接改或写完不合一律 `candidate-certainty`；重新打开时只退回选中组，落选组本来就是设想；“状态与转换”同步；revisions 输出 31 补一条，并写明加进某组的变更要是设想（`invalid-candidates`） |
| A08 设想转定了或拍板时有正文讲述不记账 | 成立要改 | revisions 输出 29 只在写正文讲述那次触发 | 触发条件改为“写入后定了、没记账、有正文讲述，而写入前不是‘定了且有正文讲述’”（含设想改定了、拍板）；撤回记账以后不再自动记；输出 31 拍板一句同步 |
| A09 失败码重叠 | 成立要改 | 两处重叠都成立 | (a) `candidate-certainty` 与 `invalid-certainty` 同时违反只报前者（model 输出 48、revisions 输出 29）；(b) 先后上的点所指变更不存在归 `ref-invalid` 的 `change-missing`，`invalid-point` 只管没有先后、不在视图、算不出（revisions 输出 3） |
| A10 读取位置讲述的认法与 anchor | 成立要改 | 术语与 `edge` 一行互相定义；`ui` 的 anchor 规定成确认 id，与输出 8 的请求 id 冲突 | 术语改为“来源 `ui` 或 `note` 且带 `edge` 的讲述，只由本能力写”，三项（章、章里第几、`edge`）都有，写入请求自己给带 `edge` 的讲述拒收；`edge` 一行同步；`anchor` 一行写明这类讲述例外，`ui` 与 `note` 都是请求 id |
| A11 `changes` 筛选漏了 `before` | 成立要改 | project 输出 37 的“筛选改为”是封闭清单 | 37 开头改为“在输出 31 的基础上（`before`、`status`、`order`、`range` 照输出 31 的 planned 口径），其余筛选改为” |
| A13 先后键以 0 结尾 | 成立要改 | 字符集里 `0` 最小，`a` 与 `a0` 之间没有键 | model 输出 41：键不以 `0` 结尾，读成 0 到 1 之间的 62 进制小数，任意两键之间与两端总有合法键；revisions 输出 26 加“键怎样生成”：两邻居之间取合格的最短键，最短的几个里取最接近中点的（一样近取小的），没有邻居的一端当作 0 或 1，全书第一个键是 `V`；直接写以 `0` 结尾的键 `invalid-at`；`order-exhausted` 只在超过 256 时 |
| A14 `groups[].id` 与 `order` 上界 | 成立要改 | 都没写 | `groups[].id` 不超过 64 个码元（`invalid-candidates`）；`order` 上限同样管本能力加一以后的值，超出整次拒收 `invalid-telling`（原因 `order-out-of-range`） |
| A15 设想“按计划模式进待处理”自相矛盾 | 成立要改 | model 输出 40 与 revisions 输出 3 的 planned 注都把设想放进“套不上进待处理” | 两处改为：定了、没记账的照计划的规则；设想不查、不套用、没有套不上的诊断，改成定了以后按没记账的规则出现 |
| A16 细纲转正文合成的两处不定 | 成立要改 | 标注去向与计数口径都没写 | revisions 输出 30：标注合并（同一种类取新写的，别的都留）；细纲讲述按这次请求写完以后的数 |
| A17 分叉复制清单 | 成立要改 | 输出 20 漏了补丁与涉及的条目；ADR 0074 决策 6 只说“复制成设想拍” | worldlines 输出 20 与 plot/beats 输出 23 都加上“涉及的条目、补丁”，并写明不抄先后；设想拍不套用也不查（model 输出 40），抄过去才有设定效果的打算 |
| A18 表格缩进与遗留词 | 成立要改 | components 表里“插件记录”一行顶格；“五类”与 planned 注各说一套；time 验收 2、5 仍是前史与安放 | 那一行缩进对齐，标题保留“五类”加 planned 注（输出 27 改称“第六类”）；time 验收 2、5 加 planned 读法 |

## 归类

- 成立要改：20 条（A01、A03 到 A18，B1 到 B3）。
- 成立，改法不同：1 条（A02：按 `docs:check` 的“planned Spec 不逐句标”规则改注册表一行，不恢复逐句标记）。
- 成立但接受取舍、不成立：0 条。

## 替提案新定的点（提案与 ADR 没写到这一层）

1. 还原的补偿只守几条跨对象的规则（因果环、够不着、倒置，先后键不重，设想不已记账，决策各组确定度，分叉可建与不越界），不满足整次拒收、细项带 `blockedBy`；补偿不替作者挪先后或改确定度。
2. 章位置换算成初值点时，剧情变化排在线视图最前面（子线上切口紧后面）；只有读取位置写 `initial` 才 `intent-not-allowed`。
3. 子线上 `{edge:"start"}` 等于 `{after: 切口}`。
4. 先后键不以 `0` 结尾；生成取两邻居之间合格的最短键、最接近中点的那个，全书第一个键是 `V`。
5. 接前因并调整：同一个前因的全部倒置合成一组；只收不晚于前因的变更（同时组里晚于前因的成员不收）；反复处理最早的前因直到没有倒置；`adjust` 改成 `{moves, follow?}`，写入步骤是“请求本身、显式 `at`、第一次讲到排先后 → 本能力挪动 → `follow` → 本能力挪动”，`moves` 按集合比；挪过的变更不算改过，套不上只列进带来的变化。
6. 决策各组里的变更（含落选）确定度只随决策状态改，直接改一律 `candidate-certainty`；与 `invalid-certainty` 同时违反只报前者。
7. 自动记账的触发改为“写入后定了、没记账、有正文讲述，而写入前不是‘定了且有正文讲述’”，含设想改定了与拍板；撤回记账后不再自动记。
8. 读取位置的讲述认法：来源 `ui` 或 `note` 且带 `edge`，章、章里第几、`edge` 都有，`anchor` 是请求 id，只由内核写。
9. `groups[].id` 不超过 64 个码元；`order` 上限同样管内核加一后的值，超出 `invalid-telling`（`order-out-of-range`）。
10. 细纲转正文合成时标注合并（同种类取新写的）；细纲讲述按请求写完以后的数。
11. 建分叉复制设想拍时也抄涉及的条目与补丁，不抄先后。
12. Agent 写插件记录：`writeChanges` 的 `ops` 加 `createRecord`、`setRecord`、`deleteRecord`、`restoreRecord`，读用 `canon.records`；插件自己的规则不经这条路，由插件检查报出。
13. Agent 的 `changes` 因果筛选用 `isolated`、`rootless`、`danglingWritten`；工具与 eval 的 `at` 认“某一拍之前、之后”，失败 `position-invalid`。

## 机检

`bun run docs:check`：退出码 0，本次改动范围内 failures 与 warnings 都为空（另有 124 条不在本次范围的存量警告）。
