# 第 8 片：服务读取、远程合同、Agent 工具与作者界面跟进

依据 project 输出 24、29 到 35、37、38，方法表与 `position-invalid`，场景 10、11；time 输出 15；agent-tools 输出 15、16、17、23b、23c、23g、25、27，场景 6 中 canon 的部分；canon/author-ui 里纯属模型后果的 planned 句（见下）。

## 服务读取（nb-canon `src/service/`）

- `changes`（输出 31、37）：筛选章（这一章有正文、细纲或读取位置讲述）、涉及的条目、`namespace`、`certainty`、`booked`、`status`、`nature`、`placedOn`、`inView`、`ordered`、`told`（`none`、`unwritten`、`written`）、`discarded`、`range {after, through}`（按键，没先后的不在任何范围）、`before`（按换算点，实际模式列已记账、按计划另列定了没记账，设想只在写了确定度筛选时列）；顺序按键、没先后的最后按 id；每条另带确定度、已记账、键、线、写没写、落选、前因分类。筛选与 `before`、`order` 进游标的读取参数。
- `presence` 收两点；`lines` 只给一个“存不存在”；视图令牌（输出 24）的上限换算成点，`changes` 只给点之内、视图里的，`view-denied` 按点比；楔子讲的拍不会把上限推后。
- `entry` 的 `appears` 是存下的点（输出 33）；`changedAt` 的 `at` 是键与线或点（输出 32）。

## 远程合同与应用（`packages/neuro-book/src/plugins/canon/`）

- `shared/contracts.ts`：`canonWorldContract` 版本 2 → 3；`changes`、`presence`、`records` 的输入输出按上面改；去掉 `Placement` 与旧因果提示的类型。`canon.test.ts` 加“版本不同的调用方得 `version-changed`”。
- Agent 工具（`backend/agent-orchestration.ts`、`agent-core.ts`、`agent-object.ts`、`shared/agent-object-docs.ts`）：`at` 认 `{before}`、`{after}`（可带 `line`），`position-invalid` 进失败表；`changes` 照 23b（筛选同上，交回不让 Agent 自造键；`causal` 只留由剧情插件登记的判断入口，未登记时 `bad-edit`，t58 接上 `isolated`、`rootless`、`danglingWritten`）；`writeChanges` 照 23c（一句话与描述、确定度、已记账、相对先后、前因 `{change, note?}`、讲述带 `order` 与细纲转正文写原 id；不收键本身、安放、`kind`、`links`、`lines`；不收 `adjust`，倒置时整批拒收并在说明里列边与要挪的拍；交回 `impact.unplaced`）；23g 的 `createRecord`、`setRecord`、`deleteRecord`、`restoreRecord` 与读方法 `records`（`defaultForAll`）。说明按“先后、确定度与已记账”写，不写前史、未排章、计划。删 `shared/causal.ts` 与它的测试。
- 作者界面（`web/`）最小跟进，只做模型后果，不改版式：旧 `kind` 标记换成“设想”“未发生”“待定”“已撤销”；位置按“一拍的章”（所读线主序上第一次讲到的章，没讲过写“「一句话」”）；“算上计划中的情节”改叫“算上还没发生的情节”、按钮“· 含未发生”；待处理加“点落空”一种、去掉“章已删除”；出场写“「一句话」之后/之前”，落空写“出场点不在了”；需要转换的世界显示原因。涉及 `web/change.ts`、`rows.ts`、`receipt.ts`、`positions.ts`、`pending.ts`、`in-place-edit.ts`、`component-views.ts`、`components/entry-page/*`、`components/revisions/*`、locales，Lab 场景 `web/lab/revisions.scenes.ts`、`groups.scenes.ts`。读 ui-development Skill 后动手；改完在开发服务上点一遍条目页与改动记录。
- 开发样例：`src/server/dev/xingxia.ts`、`xingxia-story.ts` 直接按新形状写（已写为定了、已记账，计划为定了、没记账，未排章不写先后，前因带 `note` 可省；原来的“第 1 章银行提醒以第 2 章办卡为前因”的倒置在新规则下写不进去，改成作者“接前因并调整”的那种状态，或删去这条边并在样例注释里说明）；`xingxia-plot.ts` 只改内核字段，剧情标注随 t58。`xingxia.test.ts` 跟着改。

## 测试

`tests/service.test.ts`：`changes` 的各筛选与顺序（project 输出 31、37）、`entry` 的 `appears` 是存下的点（输出 33）、视图令牌下 `components`、`origins`、`revision` 与新方法（输出 35）；`tests/read-view.test.ts`：视图令牌的上限换算成点、楔子讲的拍不推后上限（输出 24）；`tests/time.test.ts`：带视图令牌的时间查询只用点之内的事（time 输出 15）；应用 `canon.test.ts` 加“版本不同的调用方得 `version-changed`”；`agent-object.test.ts`、`agent-books.test.ts` 按 agent-tools 输出 16、23b、23c、23g。第 1 片记下的 `evidences/s1-red.txt` 本片清零。

## e2e

开工前（第 1 片之前）在分支起点跑一遍基线：plan.md“验证”列的 11 个文件（`canon-author`、`canon-character`、`canon-write`、`canon-layouts`、`canon-layout-edit`、`canon-modules`、`canon-entry-tree-drag`、`canon-world-kinds`、`canon-tags`、`agent-approval-canon`、`lab-scenes`）。`canon-modules`、`canon-entry-tree-drag` 调 `bun scripts/canon-sample.ts` 生成星瑕样本，样本源本片按新形状重写；`canon-layout-edit` 走条目页，本片改了 `components/entry-page/*`。本片做完后跑同一份清单，超过 8 个文件，带 plan.md 里写的 `NB_E2E_WIDE` 理由。`plot-author` 不跑：它在豁免清单里，“含计划”改叫“含未发生”让它的 272 到 284 行按设计变红，是改名不是回归，t58 改。可派 `coder`（Sonnet）在分支上跑、修辅助函数与测试支撑、按产品、用例、环境归类交回；它只改 `e2e/` 与 `src/plugins/canon/testing/`。跑前看负载、停掉多余开发服务。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
cd ../neuro-book && bun test src/plugins/canon src/server && bun run test:vitest src/plugins/canon
bun scripts/perf/canon-scale.ts && bun scripts/perf/canon-scale.ts --fork   # 服务读取改了，规模的读取各项重量一次
# 类型检查分三段，存文件，报错只许落在 plan.md 的豁免清单里
cd ../.. && bun run governance:check && bun run docs:check
```

## 前几片留下的

- 第 1 片：`ChangeFilter` 缺 Spec 输出 37 的筛选项（certainty、booked、ordered、told、discarded）；`impact.moved` 形状 `{change, from?, to}`、`impact.unplaced` 形状 `{change, reason}` 写进 Spec。
- 第 3 片：`changes` 读取项的 `written`、`discarded: {decision, group}`（受限视图不带）、`causes[]`（每条前因带 ordinary、cross-line、unreachable）写进 Spec 与远程合同 3。
- 第 4 片：讲述读取项的 `class`、`chapterMissing` 与 `TellingFilter.line`，`invalid-telling` 的原因 `reading-telling-forbidden`、`reading-telling-changed` 写进 Spec 与远程合同 3；差分测试生成器加读取位置的讲述；收尾时 `canon-scale.ts --first-told` 的打开再量一次（第 4 片 2115 毫秒，预算 2000）。
- 第 6 片：`view.records.changes` 在增量视图与重建视图里迭代顺序不同；核对 `changes`、`tellings`、待处理等列表读取是否按确定的顺序给出（worldlines 输出 8 要求逐字相同），不是的补排序与用例。
- 第 7 片：应用的 `dayOne` 设置项（canon 设置）与宿主传给 `setTime` 的参数还没接。
