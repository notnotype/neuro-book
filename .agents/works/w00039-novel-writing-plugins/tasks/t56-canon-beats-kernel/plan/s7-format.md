# 第 7 片：旧格式拒开与时间设置

依据 project 输出 2、4、36，失败表 `world-format-outdated`，状态表“需要转换”，场景 9；time 输入“第 1 天”、输出 20 的最后一句、`calendar-invalid`。

## 旧格式拒开

- `src/node/log.ts` 的读取：遇到格式 1 或 2 的行不重放，返回“需要转换”与第一处的段与行（区别于“不认识的格式”：比 3 大或不是整数的格式照旧只读到前一行）。
- `src/service/service.ts`：打开结果是需要转换时，服务进入这个状态：`status` 照常并带格式、段、行与“用转换命令转换后再打开”；其余读写一律 `world-format-outdated`；不发章序调整、不补归纳、不截写一半的尾巴、不改写或挪动任何文件。打开路径里锁的取放照现有只读打开（读完即放），逐步核对：进入这个状态前没有占着别的资源，状态里不受理写入。
- 应用 `backend/world-host.ts`、`remote.ts`：失败码原样透给调用方；canon 作者界面在 `status` 是这个状态时显示原因（第 8 片的界面跟进一起做，文案进 locales）。

## 时间设置

`dayOne`：`setTime` 收它，按历法校验（月、日在历法里，至少给到日），不合时作废并写诊断 `calendar-invalid` 指出这一项；进读取输入摘要的 `calendar` 部分（按内容取摘要的现有做法）。“第 N 天”的读法与查询结果的写法不在本片（t57）。

## 测试

`tests/node-log.test.ts`：格式 1、2 各一份日志，得到需要转换、段与行正确、文件字节不变；格式 4 照旧只读。`tests/service.test.ts`：project 场景 9 的 planned 句（`status` 可读、`entry`、`publish`、`chapters` 等得 `world-format-outdated`，宿主给新章序也不发修订）。`tests/time.test.ts`：`dayOne` 不合历法作废并报 `calendar-invalid`；换 `dayOne` 读取输入摘要变。

## 验证

```bash
cd packages/nb-canon && bun test && bun run typecheck
cd ../neuro-book && bun test src/plugins/canon/backend src/plugins/canon/two-process.test.ts && bun scripts/perf/canon-scale.ts
```

本片改了打开路径（读日志时先判格式），规模脚本只看“打开到可以读”一项没有变差。
