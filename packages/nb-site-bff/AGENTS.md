# nb-site-bff 包入口

本包位于 `packages/nb-site-bff`，遵循根 [`AGENTS.md`](../../AGENTS.md) 与官方站共用规则 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)。

- 业务站点（小说站、插件市场）接账号站用的共同部分。行为合同在各站自己的 Spec（[`site.novels`](../../docs/specs/site/novels.md)、[`site.market`](../../docs/specs/site/market.md)）与 [`site.oauth-provider`](../../docs/specs/site/oauth-provider.md)。
- 本包不带迁移：用本包的模块在自己的库里建 `bff_sessions` 与 `oidc_states`，列见 `src/index.ts` 的模块注释。
- Cookie 名、哈希域、表与列、时限是线上已登录会话的格式：改任一项都会让现有会话失效，改表还违反相邻版本规则。
- 不放任何站点自己的判断（谁能看哪部作品、发布者归谁）。
