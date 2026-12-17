# 第 7 片交回与处理（2026-12-17）

Sonnet 编码子代理实现，提交 `b295c2f4f`（旧格式拒开与应用侧透传）、`7dc387de4`（时间设置收 `dayOne`）、`96ffd6124`（变异补的宿主通知用例）、`0cd9edf09`（宿主用例补调用上下文）。规模追加在 [scale.txt](scale.txt) 的“第 7 片收尾”：打开 1679 毫秒（第 6 片 1654），没有变差。

- 日志：格式恰为 1 或 2 的行返回“需要转换”与第一处的段与行，在任何文件副作用之前返回（写了一半的尾巴也不截），锁读完即放；比 3 大、不是整数的格式照旧只读；坏行在旧格式行之前时是只读。运行中别的进程追加旧格式行按 `external-change`。
- 服务：新状态 `needs-conversion`；`status` 照常并带格式、段、行与原因；其余读写得 `world-format-outdated`；宿主给章序、正文变化、外部变化都不发修订、不发事件。
- `dayOne`：`setTime` 收它，按生效的历法校验，不合时作废并写 `calendar-invalid`（`/dayOne`）；进读取输入摘要的 `calendar` 部分。
- 变异 13 处：12 处杀死（`textChanged` 第一次存活，补用例后杀死）；“需要转换时仍读归纳缓存”存活，是等价变异（只读、结果不用），不补。

## 偏差与去向

| 偏差 | 处理 |
|---|---|
| nb-canon 的读取在这个状态抛 `WorldFormatOutdatedError`（读取的返回类型没有失败位置），写入返回失败；应用 remote 统一转成失败码 | 对外（远程合同）与 project 输出 36 一致，接受 |
| 拒绝的实现用 `Object.defineProperty` 装在实例上，方法归类集中在 `OUTDATED_STATE_METHODS`，测试核对原型上的方法与表逐项相等 | 接受：新增方法漏归类会红；收口实现审查时再看是否改成显式分派 |
| 历法也不合法时两条 `calendar-invalid`，`using` 新增取值 `current` | 与 time 的 `calendar-invalid` 诊断一致，接受 |
| 这个状态下 `status.version` 是 0 | 空世界，接受 |
| 应用的 `dayOne` 设置项与宿主 `setTime` 参数没接 | 排进第 8 片 |

## 复跑结果

- nb-canon `bun test`：1166 过 0 败，退出 0；`bun run typecheck` 退出 0；差分 `CANON_DIFF_SEEDS=40` 43 过 0 败，退出 0。
- 应用 canon backend 与两进程测试：21 过 0 败，退出 0。
