# nb-radar 包入口

本包位于 `packages/nb-radar`，遵循仓库共享 Agent 合同 [`../../AGENTS.md`](../../AGENTS.md)。本文件只保留本包的专属规则。

`@notnotype/nb-radar` 是跨作品、应用级的网文扫榜采集、反爬字体解码、本地时序快照、三级评论零 PII 脱敏、确定性统计聚合与 `nb-stylelab-corpus-v1` 语料导出核心包。行为合同见 [`radar.data-layer`](../../docs/specs/radar/data-layer.md)、[`radar.corpus`](../../docs/specs/radar/content-comments-and-corpus.md) 与 [`radar.analytics`](../../docs/specs/radar/analytics-and-tools.md)。

## 边界

- Owner：AI 扫榜情报模块（`nb-radar` 与应用内置插件 `nbook.radar`）。本包标记 `private: true`，随消费方打包。
- 公开子路径严格分三层：
  - `./contracts`：只依赖 `typebox`，禁止导入任何 `node:*`、`bun:*`、DOM 或数据库客户端，前后端共用（承载开放式 `PlatformId`、声明式 `MetricDescriptor`、`PlatformCapabilities`、`RadarBoardDescriptor`、标准化作品/章节/段评/统计 DTO 与 `nb-stylelab-corpus-v1` Schema）；
  - `.`（主入口）：后端纯 TypeScript 引擎，可使用 `node:*` 标准模块，不直接导入 `bun:sqlite` 或 `@notnotype/nb-flock`（承载 `RadarSourceRegistry`、直连 HTTP/`node:tls` 与原生 WebSocket Chrome CDP 适配器、手动快照解析、零原生依赖番茄 WOFF1 CFF 与起点 TTF 解码器、平台提供方、确定性统计引擎、零 PII 脱敏与语料导出器）；
  - `./bun-sqlite`：Bun 专属 SQLite WAL 持久层，结合 `@notnotype/nb-flock` 单写者文件锁管理 `radar.sqlite`。
- 禁止反向依赖 `@notnotype/neuro-book`、`@notnotype/neuro-book-legacy` 或根 `scripts/`。
- 安全与合规红线：
  - 绝不向任何单本作品 `.nbook/` 目录读写数据；
  - 绝不内置任何第三方盗版源，绝不自动绕过或破解任何站点的人机验证码（CAPTCHA）；
  - CDP 连接仅允许 `127.0.0.1` / `localhost` 回环地址，绝不强杀用户主浏览器进程；
  - 评论在入库前必须完成本机随机盐 HMAC 截断哈希、`@读者` 与联系方式掩码脱敏，数据库与导出包均零 PII。

## 测试

`bun test`。所有外部站点响应、WOFF1 CFF 与 TrueType 字体样本均以确定性本地夹具或本机回环假服务验证；临时目录统一使用 `@notnotype/neuro-book-test-support/tmp` 的 `createTestTmpRoot` 并在 `afterEach` 清理。

## 完成门禁

`bun run --cwd packages/nb-radar typecheck` 与 `bun run --cwd packages/nb-radar test`。
