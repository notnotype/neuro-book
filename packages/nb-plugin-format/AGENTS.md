# nb-plugin-format 包入口

本包位于 `packages/nb-plugin-format`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。本文件只保留本包的专属规则。

`@notnotype/nb-plugin-format` 放插件分发里几方要按同一份代码读写的格式：应用的市场客户端、作者命令 `nbooke`、官方市场服务端与它们的测试。现在只有市场索引的签名文件，行为合同见 [`site.market`](../../docs/specs/site/market.md) 输出 13 与 [`runtime.plugin-marketplace`](../../docs/specs/runtime/plugin-marketplace.md)。

## 边界

- `./format` 只有类型与常量，不导入任何内置模块或依赖：应用的平台档案从它取值，而档案会进浏览器的模块图。
- `./signature` 用 `node:crypto`，只在 Bun 与 Node 里用（e2e 的假市场在 Node 里跑）。
- 不导入应用包。格式标记由调用方传入，通用插件平台因此不写应用名。
- 客户端自己的策略（官方公钥表、钥代号、时效、缓存）不放这里。
- `private`，由使用方打进各自的产物；已发布的 npm 包不能把它列为依赖。

## 完成门禁

`bun run typecheck` 与 `bun test` 在本包目录通过。改了签名文件的拼法或解析，另跑应用的 `src/plugin-platform/backend/markets` 与 `plugin-sdk/market-sign.test.ts`。
