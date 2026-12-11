# nb-site-market-contract 包入口

本包位于 `packages/nb-site-market-contract`，遵循根 [`AGENTS.md`](../../AGENTS.md) 与官方站共用规则 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)。

- 零工作区依赖，运行时仅依赖 `typebox`。
- `./constants` 子入口不经运行时导入 `typebox`（由 `src/constants.test.ts` 守卫），供浏览器端打包轻量消费。
- 合同对应 [`docs/specs/site/market.md`](../../docs/specs/site/market.md)。
- 索引与签名文件的格式不在这里：它们是应用与市场共用的分发格式，见 `nb-plugin-format`。
