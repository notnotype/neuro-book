# nb-site-novels 包入口

本包位于 `packages/nb-site-novels`，遵循根 [`AGENTS.md`](../../AGENTS.md) 与官方站共用规则 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)。

- 合同：[`docs/specs/site/novels.md`](../../docs/specs/site/novels.md) 与 [`docs/specs/site/novels-comments.md`](../../docs/specs/site/novels-comments.md)。
- 独立 SQLite 库 `<数据目录>/novels.db`，禁止 `ATTACH` 其它库；迁移 SQL 不含 `PRAGMA`、`ATTACH`、`DETACH`、`VACUUM`、`COMMIT`/`ROLLBACK`。
- 禁止导入 `nb-site-server`、`nb-site-identity` 或任何 Vue/TipTap 前端包。
- 业务连接只有一条，所有 `await`（OIDC/一方检验 HTTP、文件读取、净化与对齐重计算）均在写事务外完成。
