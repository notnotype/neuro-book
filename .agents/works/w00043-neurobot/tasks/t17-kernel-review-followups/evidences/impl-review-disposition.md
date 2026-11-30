# w00043 t17 实现审查处理表（第二段修正 bd06ff43c..bf50f3602）

输入：`/tmp/review-w00043-t17-impl/report-opus.txt`（6 条）、`report-omp.txt`（7 条）。去重后 8 条。全部先在 bf50f3602 上用审查的探针复现（真实内核），再修。

| # | 来源编号 | 标题 | 类别 | 处理 | 提交 |
|---|---|---|---|---|---|
| 1 | Opus 1、omp 4 | 关闭发生在换 Profile 装上扩展途中，在途那个扩展装上后进了已装列表，清理与信号永不触发 | 成立要改 | `Mounts` 记下进行中的 `mountAll`，`closeNow` 在摘下之前等它（与等重新装配同一处）；`mountAll` 每轮另查 `host.closing()`（取 `state.closed`，关闭第一步就为真），在途的装完就停、后面的不装，在途的那个由 `unmountAll` 正常清理，清理只有一个所有者。用例：tree.test「输出 38、53：换 Profile 正在装上某个扩展时关闭会话…」 | 79c281f2f |
| 2 | Opus 2 | 前一个扩展 emit 后立即返回、存储有 I/O 延迟时，后面的扩展照样装 | 成立要改 | `mountAll` 每个 mount 成功返回后先 `await core.queue.drain()` 再进下一轮（失败分支的 `#writeFailure` 本来就排在它的外部事实之后并等完）。用例：tree.test「前一个扩展 emit 之后立即返回、存储过一会儿才报写失败…」，存储让出三次事件循环才报失败 | 749d8fb6d |
| 3 | Opus 3、omp 1 | runResumed 出现之前的旧日志，回退后接着跑、已发出模型请求时断了，重开被当成暂停 | 成立要改 | 不改日志格式的判据：`leafChanged` 之后，只有运行循环才写的内核路径事件（`RUN_CONTENT`：turnStarted、input、steer、hostNotice、toolsAnnounced、modelStarted、assistant、modelEnded、modelFailed、continued、toolStarted、toolResult、nestedToolStarted/Result、interactionRequested、compaction、notice、turnEnded、runEnded）同样清掉 `runPaused`。扩展事件类型带前缀不会撞上；暂停期间内核也会写的 extensionFailed、reactionLimit、异步提问的 interactionResolved 不在里面。新日志里这些事件总在 runResumed/runStarted 之后，结论不变。审查的 legacy 探针（52797139c 写的真日志）重开后补写 modelFailed、turnEnded、runEnded（32–34），与基点一致。用例：wake.test「有 runResumed 之前的旧日志…」（JSONL 里删掉 runResumed、重排批标记来造旧日志）。残留：旧日志在接着跑之后、第一条运行内容之前断的，仍当成暂停（区分不了，见 Spec 清单） | 79756d4d2 |
| 4 | Opus 4、omp 3 | 换 Profile 装上扩展时写坏日志（外部事实或 extensionFailed 失败标记）仍交回 ok | 成立要改（主会话定为 log-broken） | `accept` 在 `after` 做完后看句柄，坏了交 `log-broken`（`after` 只有 changeProfile 用）。受理批已写下，同键重发仍得 `ok, replayed: true`，与反应批写失败的已知限制同一类。原用例的 `resolves.toBeDefined()` 改成断言 `{ok:false, code:"log-broken"}`，另两条换 Profile 用例也断言交回值；补 omp 第 3 条的场景（mount 抛错、只让 extensionFailed 那批失败） | 89c854d4f |
| 5 | Opus 5 | 收口批写下、反应批写失败时 abort 交 `{aborted:true}`，与 Spec 已知限制字面不符，也没有用例 | 说明没写清 | 行为保留（主会话定）；control.test 补用例钉住：回执 seq 等于日志里那条受理记录，同键重发同一 seq、replayed，会话 broken。Spec 字面见下 | e163395a8 |
| 6 | Opus 6、omp 5、omp 7 | 同键唯一：中止在途时别的指令同键照样受理；别的指令正在写受理批时中止同键，收口失败时冒用它的 seq；中止因写失败结束后在途项不清，异参重试得冲突 | 成立要改 | `accept` 的受理项开始到结束期间把 `commandId` 记进会话级的“正在受理”集合；`abortCommand` 命中它得 `command-id-conflict`；`accept` 命中中止的在途表得 `command-id-conflict`；中止的结果一 settle 就从在途表移除（写下的以日志为准，没写下的按句柄现状得 log-broken）。用例：control.test「中止与别的指令用同一个 commandId…」两种先后（第二种带收口批写失败），「收口批写失败」那条补同键异参、同参重发都得 log-broken | 2d1d4ff24、7169ce349（用例改成先放行工具再断言，回归时立即失败而不是等 5 秒超时） |
| 7 | omp 2 | 依赖晚到触发的重新装配，装上时写坏日志后反而解除 dependency-missing 只读 | 成立要改 | `reassembleOnce` 在 mountAll、drain 之后句柄坏了就返回，不走 `settled()`。用例：host.test「重新装配中途失败——写日志失败时依赖缺失的只读不解除…」加一段：冷打开缺依赖、提供方晚到、装配哈希不变（不写 profileChanged）、扩展装上时的外部事实写失败 → broken 且仍是 dependency-missing | c8c0bc6c0 |
| 8 | omp 6 | 等旧工具释放时中止，释放完晚到的阶段把 aborting 改回 running，订阅者据此再发一次中止 | 成立要改 | `#setStatus` 统一拦：当前是某次运行的 aborting 时，同一次运行的 running、waiting 不再发布。用例：control.test「状态与转换：中止时循环正在边界等旧工具释放…状态帧只有 aborting 与 idle」 | 5174135a2 |

四类计数：说明没写清 1（第 5 条）；成立要改 7；成立但接受取舍 0；不成立 0。

伴随的取舍（不单列为条目，写进 Spec 时要说）：

- 第 4 条：换 Profile 首次交回 log-broken，同键重发得成功（受理记录已在盘上），与“反应批写失败”的已知限制同一种不一致。
- 第 6 条：别的指令正在受理时同键的 abort 得 `command-id-conflict`，即使那条指令随后校验失败、没写受理记录（与“同键中止在途时异参得冲突”同一口径：在途就算占用）。

## 变异检查（都先提交，再改回，用 `git show HEAD:<文件> > <文件>` 恢复）

| 条目 | 变异 | 结果 |
|---|---|---|
| 2 | 去掉 mount 返回后的 `queue.drain()` | tree.test 新用例失败 |
| 4 | 去掉 accept 里 `after` 之后的 `core.broken` 检查 | tree.test 换 Profile 四条失败 |
| 1 | 去掉 closeNow 里的 `mounts.idle()` | tree.test 关闭用例失败 |
| 1 | mountAll 每轮不查 `host.closing()` | tree.test 关闭用例失败（`zlater` 被装上） |
| 7 | 去掉 reassembleOnce 的 `core.broken` 返回 | host.test 那条失败 |
| 6 | accept 不查中止在途表 | control.test 同键用例失败 |
| 6 | abortCommand 不查正在受理的键 | control.test 同键用例失败 |
| 6 | 中止结束不清在途项 | control.test 收口批写失败那条失败（异参重试得冲突） |
| 8 | 去掉 aborting 守卫 | control.test 状态帧用例失败 |
| 5 | 停止等候者在句柄坏了时一律交 null | control.test 新用例失败 |
| 3 | 不认 RUN_CONTENT | wake.test 旧日志用例失败 |
| 3 | 任何 path 事件都清 runPaused（回到修前判据） | tree.test「回退后扩展对 leafChanged 起反应写了一条 path 事件…」失败 |

## Spec 要改字面的地方（主会话改）

1. runtime.md 输出 38：“写失败时得 `log-broken`，内存里的装配不变”改成分两句：`profileChanged` 写失败得 `log-broken`、内存里的装配不变；装上新扩展时它写的外部事实或 `mount` 失败标记写失败也得 `log-broken`（装配已经换成新的，句柄已坏），同一个 `commandId` 重发得成功（同已知限制）。
2. runtime.md 已知限制（第 24 行）：改成“应答与 `abort` 之外的指令在受理批写下、反应批写失败时，以及 `changeProfile` 装上扩展时写失败，交回 `log-broken`，同一个 `commandId` 重发却得到成功（输出 119）”。
3. runtime.md 输出 30 末尾补：“`abort` 的回执看收口批：收口批写下就交 `{aborted: true}`，之后反应批写失败也一样；没写下得 `log-broken`。这次中止结束后同键再发按句柄现状：坏了得 `log-broken`。”
4. session.md 输出 17 补：“一个 `commandId` 正在受理（受理记录还没写下，含进行中的中止）时，另一条指令用它得 `command-id-conflict`；中止与别的指令之间同样。”
5. runtime.md 输出 36 的“叶子由 `leafChanged` 定时重开会话不当作崩溃恢复”改成：“回退或切分支停在没收口的运行上、还没接着跑（`runResumed`）或开新运行时，重开不当作崩溃恢复；这期间扩展写的路径事件不改变这一点。没有 `runResumed` 的旧日志，接着跑之后写下的运行内容（轮、模型请求、工具调用等内核路径事件）同样算接着跑。”
6. runtime.md 已知限制（第 25 行）：删掉“回退到运行中途之后、扩展在 `on.leafChanged` 里写了路径事件时，重开会把这次暂停当成中断收口”（bd06ff43c 已修）；Task 记录里已说要删的占位装配那句一并删；补一句旧日志的残留：“没有 `runResumed` 的旧日志，接着跑之后、第一条运行内容写下之前断的，重开仍当成暂停。”
7. runtime.md 输出 53：“进行中的重新装配先做完，它装上的扩展随后一起摘下”改成“进行中的重新装配与 `changeProfile` 的装上先做完，它们装上的扩展随后一起摘下；关闭开始之后不再装后面的扩展”。
8. runtime.md“状态与转换”：表下补一句“`aborting` 之后同一次运行不再回到 `running` 或 `waiting`，只到 `idle`（或 `broken`）”。
9. （可选）runtime.md 输出 57 的“中途写失败不解除”补“含装上时扩展写的外部事实与失败标记”；extensions.md 输出 19 补“每个扩展装上之后，等它写的外部事实写完再装下一个，句柄坏了就不装后面的”。

## 验证

- `bun run --cwd packages/nb-harness typecheck`：exit 0（最终提交 79756d4d2）。
- `bun run --cwd packages/nb-harness test`：1117 pass、6 skip、0 fail（负载约 3 到 7）。日志 `/tmp/w00043-t17/impl-fix-harness-test.log`。
- `bun run test:affected --since master`：exit 1，负载 15 到 20（别的会话在跑）。7 条失败全是 5 秒超时：nb-story `src/cli/config.test.ts` 两条、`src/cli/revisions.test.ts` 一条；neuro-book `plugin-sdk/examples/scenarios/10-eval-object.test.ts`、`src/plugins/workbench/package-io.test.ts`、`src/server/projects/manager.test.ts` 各一条；vitest `ProvidersPage.dom.test.ts` 一条（上一段也是它）。逐个单独重跑：nb-story 两个文件 26 pass、neuro-book 三个文件 61 pass、ProvidersPage 15 pass，全过，判为负载导致的超时。其余各包全过。日志 `/tmp/w00043-t17/impl-fix-affected.log`。
