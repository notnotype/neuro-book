# w00043 t17 第二轮窄审查处理（79756d4d2 之后）

## 发现 1（重要）：换 Profile 的装上途中触发重新装配，两次装上并发
- 处理：已修，提交 b6abc8cd8。
- 改法：Mounts 用集合记全部在途的 mountAll，idle() 循环等到集合为空；新增 busy()。reassembleOnce 在进队列项之前 await mounts.idle()（放在解析 Profile 之后、查 closed 之前）；队列项里若仍看到在途的装上（例如同 id 的 changeProfile 排在前面、它的装上刚开始），按现有“Profile 被换过”的路径作废这一次、下一轮开头再等。
- 用例（host.test.ts“插件宿主”，真实 createAgentHost、注入时钟）：
  - “换 Profile 正在装上时发布插件……”：断言同一扩展最多同时装着一份、调用序为 slow#1 装上→清理→plug、slow#2 装上→关闭时逆序清理，两份的信号都触发。修前 maxLive=2。
  - “换 Profile 正在装上、发布插件排下的重新装配还在等它时关闭……”：关闭在放闸前未完成，放闸后 slow#1 清理、信号触发、重新装配不再做。修前关闭在放闸前就完成。
- 变异：去掉队列项前的 idle 与队列项里的 busy 判断，两条用例都失败（maxLive 2；调用序多 5 项）。只去掉队列项前的 idle、保留队列项里的判断：重新装配在队列项里反复作废重排，测试进程挂住被 timeout 30 秒截停（用例不会通过）。

## 发现 3（建议）：第一个扩展的 mount 同步段里发起关闭，关闭不等它
- 处理：已修，提交 2083a5e4e。
- 改法：mountAll 先用 Promise.withResolvers 登记在途，再调用 #mountAll，finally 里移除并 resolve。
- 用例（tree.test.ts“换 Profile”）：“第一个扩展的 mount 一开始就同步发起关闭本会话……”：mount 同步调用 session.close() 后等闸门；断言关闭在放闸前未完成，放闸后清理被调用、信号触发。mount 不 await 关闭（与关闭互等只能靠时限解开，探针 B2 的写法会挂到 30 秒）。
- 变异：登记挪回 #mountAll 调用之后，用例失败（closed 在放闸前已为 true）。

## 发现 2（重要）：关闭先等装上再中止运行；换 Profile 装上期间仍受理指令
- 处理：已修，提交 e22fc08e1。
- 改法：
  - (a) session.ts 新增 assemblyBusy(state)：有重新装配交它的 promise，否则有在途装上交 mounts.idle()。closedGuard 循环等它；commandHostOf 的 reassembling() 也改交 assemblyBusy，于是受理项里的 AFTER_REASSEMBLY 让出同样覆盖在途的装上——已过 closedGuard、排在 changeProfile 受理项后面的指令也会让出。CommandHost.reassembling 的注释随之改写；accept 里 after() 前加注释：受理项结束到 after() 之间不能插 await，after 同步登记在途装上，后面一项开始时才看得到。
  - (b) closeNow：等重新装配 → shutdown（中止运行）→ mounts.idle() → queue.drain() → unmountAll，符合 runtime 输出 53。
- 用例（tree.test.ts“换 Profile”，注入时钟；断言失败时先放闸再关会话，免得挂到超时）：
  - “换 Profile 正在装上时到达的 send 等装完才受理、开运行”：放闸前 send 未完成、模型没收到请求，放闸后 send 得 ok 与 runId。修前放闸前就受理。
  - “与换 Profile 同时发出、排在它后面的 send 同样等装完才受理”：send 与 changeProfile 同一 tick 发出（过 closedGuard 时还没有在途的装上），靠受理项里的检查让出。
  - “换 Profile 正在装上时 send、随后关闭：send 得 session-closed，不开运行”（探针 C 的正式版）：修前 send 得 ok、开起运行。
- 变异：
  - closedGuard 与受理项检查都改回只看重新装配：上面三条全部失败。
  - 只把受理项检查改回：“同时发出”一条失败，其余通过。
  - 只把 closedGuard 改回：全部通过（受理项检查已兜住；closedGuard 是外层，与重新装配时的写法一致，留着少进一次队列）。
  - 只把 closeNow 改回“先等装上再 shutdown”：用例全部通过。有了 (a) 之后公开接口上没有办法在装上途中开起运行，这一步观察不到。另用临时探针（/tmp/w00043-t17/r2-probe/close-order.test.ts，不入库）在“去掉两处屏障”的变异上对照：新顺序下放闸前状态帧已是 running、running、aborting、idle；改回旧顺序时放闸前只有 running、running，放闸后才中止。

## 带出的行为变化
- 扩展的 mount 里 await 本会话的指令（宿主经闭包拿到会话）会等到 mount 时限：建会话、打开、换 Profile 都如此。重新装配时原来就这样；仓库内产品代码没有这种用法（搜了 packages/neuro-book 与 nb-harness 的 mount 实现）。

## 验证（HEAD e22fc08e1）
- nb-harness 全量单测：1121 pass、6 skip、2 fail（负载 12 到 25）。两条失败都是 5 秒超时：store.test“最后一批截在任何一个字节处”、omp.test“本地后端解不了 WebP”，都不依赖改动的文件；负载降下来后单独重跑都过（store.test 整文件 40 pass）。
- typecheck（tsc --noEmit）：退出码 0。
- bun run test:affected --since master（/tmp/w00043-t17/r2-affected.txt）：退出码 1。失败逐条单独重跑：
  - nb-harness store.test 截字节：单独过（同上）。
  - nb-story cli.test“等级默认不写”：单独过。
  - neuro-book upload-route“33 MiB”、workspace-files“组里的写入与文件操作”：单独过。
  - neuro-book ProvidersPage.dom（vitest）：整文件单独过（15 passed）。
  - neuro-book server-projects“停止时的项目子进程”三条：SIGTERM、SIGHUP 两条单独过；“不响应停止”一条在负载 11 到 16 时单独跑连续 4 次超时，其间把三个产品文件换回 79756d4d2 跑 1 次通过、换成 b6abc8cd8 失败、2083a5e4e 通过，看不出与提交对应。负载降到 9 左右后 79756d4d2 与 HEAD 交替各跑 4 次，8 次全过。归为负载敏感（5 秒用例里起服务端、停服务端），不是本轮改动引入；样本不大，交回时如实写明。

## Spec 字面建议（未改 Spec）
- extensions.md 输出 19：“全部 `mount` 完成之后才受理指令”补一句：装上途中（打开、新建、换 Profile、重新装配）到达的指令等装上做完再受理，不拒绝；`mount` 里等本会话的指令会等到 `mount` 时限。装上一次只做一个：换 Profile 的装上在途时排下的重新装配等它做完再摘下重装，同一个扩展不会同时装两份。
- runtime.md 输出 53：顺序写成“之后的指令得 session-closed → 中止在跑的运行并等收口 → 等在途的装上做完（各有 mount 时限）→ 等队列清空 → 逆序清理 → …”，并在“进行中的重新装配先做完”后补：换 Profile 或装上途中发起的关闭同样等这次装上做完，它装上的扩展随后一起摘下、清理与信号照常触发。
