# nb-site-market 包入口

本包位于 `packages/nb-site-market`，遵循根 [`AGENTS.md`](../../AGENTS.md) 与官方站共用规则 [`../nb-site-server/AGENTS.md`](../nb-site-server/AGENTS.md)。

- 合同：[`docs/specs/site/market.md`](../../docs/specs/site/market.md)；对外的 HTTP 形状在 `nb-site-market-contract`。
- 独立 SQLite 库 `<数据目录>/market.db`，禁止 `ATTACH` 其它库；迁移 SQL 不含 `PRAGMA`、`ATTACH`、`DETACH`、`VACUUM`、`COMMIT`/`ROLLBACK`。
- 写库只用同步的 `db.transaction`，事务里不 `await`：模块只有这一条连接。
- 对外的索引与签名文件只由服务进程写（`src/publish/publisher.ts`）；应急命令行只写库。
- 签名私钥只在启动服务时读进内存，不进库、日志、备份与子进程的环境变量。
- 包的格式、下载、解包、清单与索引读法一律用 `nb-plugin-format`，不在这里另写。
- 禁止导入 `nb-site-server`、别的业务模块与应用包。
