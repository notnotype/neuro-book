# nb-plugin-format 包入口

本包位于 `packages/nb-plugin-format`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。本文件只保留本包的专属规则。

`@notnotype/nb-plugin-format` 放插件分发里几方要按同一份代码读写的格式与不可信输入的读取：应用的市场客户端与安装、作者命令 `nbooke`、官方市场服务端与它们的测试。行为合同见 [`runtime.plugin-sources`](../../docs/specs/runtime/plugin-sources.md)、[`runtime.plugin-marketplace`](../../docs/specs/runtime/plugin-marketplace.md) 与 [`site.market`](../../docs/specs/site/market.md)。

## 公开子路径

| 子路径 | 内容 | 运行位置 |
|---|---|---|
| `./format` | 签名文件的类型与常量 | 两端 |
| `./signature` | 签名与验签 | Bun 与 Node（`node:crypto`；e2e 的假市场在 Node 里跑） |
| `./package` | 包说明、插件包的路径规则与上限、版本工具、`DistributionFormat` | 两端 |
| `./marketplace` | 市场索引的读取；也转出地址规则与镜像表，供两端共用的代码取 | 两端 |
| `./neurobook` | NeuroBook 的分发取值与清单平台；服务端判断发布者名与版本范围要用的内核规则与 `npmVersions` 从这里转出 | 两端 |
| `./fetch` | 下载、下载的失败码、地址规则、镜像表 | 后端 |
| `./archive` | 解包 | 后端 |
| `./manifest-file` | 读插件文件夹的清单、查入口文件与消息目录、清单与发布说明的一致判断 | 后端 |
| `./github` | Release 的地址、`releases.atom` 的读法、读包说明 | 后端 |

运行位置同时登记在应用的 `src/architecture.test.ts`（`PACKAGE_SIDES`），加子路径时一起改，还有 `plugin-sdk/pack.ts` 的类型路径映射。

## 边界

- 通用代码按参数取“是哪个应用”（`DistributionFormat`），NeuroBook 的取值只在 `./neurobook`（签名标记在 `./format`）；`neurobook.test.ts` 扫仓库检查字面量没有第二份。应用的 `plugin-platform/` 不引 `./neurobook`。
- `./format` 只有类型与常量，不导入任何内置模块或依赖：应用的平台档案从它取值，而档案会进浏览器的模块图。
- 两端的子路径不能间接引到 Node 的接口。
- 不导入应用包。
- 客户端自己的策略（兼容判断与选版本、安装与登记、git 来源、官方公钥表、钥代号、时效、缓存）不放这里。
- `private`，由使用方打进各自的产物；已发布的 npm 包不能把它列为依赖。

## 完成门禁

`bun run typecheck` 与 `bun test` 在本包目录通过。别的子路径的行为主要由应用的测试覆盖：改了包说明、下载、解包、清单读取或 GitHub 读法，另跑应用的 `src/plugin-platform` 与 `plugin-sdk`；改了签名文件的拼法或解析，跑 `src/plugin-platform/backend/markets` 与 `plugin-sdk/market-sign.test.ts`。
