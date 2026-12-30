# @notnotype/neuro-book-test-support

各包测试共用的支持代码，只进 `devDependencies`，不发布到 npm：

- `./tmp`、`./paths`、`./test-path`：系统临时目录下的测试根与 Agent 的临时路径，测试不在仓库里写数据（[测试与验收](../../docs/testing/README.md)）；
- `./vitest`：Vitest 的 globalSetup（含重任务锁与临时根准备）、setupFiles 与默认并发上限；
- `./playwright`：Playwright 的重任务锁 globalSetup 与默认并发上限；
- `./runner-limits`：Vitest 与 Playwright 并发上限的单一定义（本机保守默认、环境变量覆盖、CI 不限制）；
- `./heavy-lock`：与 `scripts/cli/heavy.ts` 共用同一组槽文件的跨进程重任务锁客户端；
- `./wait`：等可观察的状态，不按固定时长等；
- `./llm`：真实模型测试（`*.llm.test.ts`）的开关与凭据读取；
- `./import-boundary`：扫描包的导入边界，给依赖方向的机检用；
- `./style-tokens`：扫描前端包的样式写法，规则共用，各包只写扫描目录与带理由的豁免。
- `./oauth-upstream`：仿真的 Google 与 GitHub 登录上游（本机端口上的第三方替身），给官方站账号模块的社交登录用例用。

许可证：AGPL-3.0-only，见仓库根的 [LICENSE](../../LICENSE)。
