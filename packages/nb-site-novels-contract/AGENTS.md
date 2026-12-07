# nb-site-novels-contract 包入口

本包位于 `packages/nb-site-novels-contract`，遵循根 [`AGENTS.md`](../../AGENTS.md) 与官方站共用规则 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)。

- 零工作区依赖，运行时仅依赖 `typebox`。
- `./constants` 子入口不经运行时导入 `typebox`（由 `src/constants.test.ts` 守卫），供浏览器端打包轻量消费。
- 合同对应 [`docs/specs/site/novels.md`](../../docs/specs/site/novels.md) 与 [`docs/specs/site/novels-comments.md`](../../docs/specs/site/novels-comments.md)。
