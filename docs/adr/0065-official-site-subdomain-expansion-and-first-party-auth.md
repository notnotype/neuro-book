---
schema: nbook.adr/v1
status: accepted
decided: 2026-12-03
superseded-by: null
---

# ADR 0065：官方站子域扩展与按配置装配（补充 ADR 0059）

- 日期：2026-12-03
- 决策者：开发者
- 补充：[ADR 0059](0059-official-site-one-process-split-ready-modules.md) 决策 1、决策 5；不改动 ADR 0059 其余决定
- 被补充：决策 3 第二条“不开放按任意裸 `userId` 遍历账号资料的查询”由 [ADR 0072](0072-first-party-user-ban-status-lookup.md) 补充一种受限的按用户查封禁位
- 关联工作：[w00059 t01](../../.agents/works/w00059-site-novels/tasks/t01-architecture-and-proposal/README.md)；提案 [官方站扩展蓝图与官方小说站](../proposals/site-novels.md)

## 背景

`neurobook.net` 站群将在既有的 `neurobook.net`（静态官网）、`account.neurobook.net`（账号、OAuth 与管理后台）与 `telemetry.neurobook.net`（遥测与反馈写入口）之外，新增官方小说站 `novels.neurobook.net`，并面向未来的 Skill/插件/Profile 市场与社区论坛预留一致的接入范式。

受限于当前生产主机（1 核 / 2 GB 内存、剩余约 7.6 GB 磁盘，容器 `mem_limit: 768m`），第一版小说站延续 ADR 0059 的“先同进程、按拆分边界写”路线。但在引入跨子域业务后，原 ADR 0059 存在两处必须补清的架构约束：

1. **未启用模块不能成为既有账号站的运行依赖**：如果始终把新业务模块装进 `serve`、`migrate`、`backup`，那么未配置小说站的部署与既有合同测试都会被额外建库、改变就绪响应，且未来拆到独立进程时旧容器仍会抢占锁与备份职责。
2. **跨子域 BFF 会话必须具备独立授权的一方撤权与状态校验能力**：`account.neurobook.net` 的主会话 Cookie 不跨子域；普通第三方 OIDC 的 `access_token` 1 小时到期且不暴露内部 `role`，只查账号 `banned` 亦无法感知密码重置、结束全部会话或条款升版；更不能把管理后台可随意切换的 `skipConsent` 交互开关误用为后台跨账号查询授权。

## 决策

1. **新业务使用独立子域与独立前端，不复用账号主会话 Cookie**：小说站使用 `novels.neurobook.net` 与独立前端包 `nb-site-novels-web`，通过 `account.neurobook.net` 的标准 OIDC（授权码 + S256 PKCE）登录并在本域维护独立 BFF 会话（14 天）；未来的市场与论坛沿用同一模式。
2. **同进程新模块按配置显式装配，未启用即零装配**：`nb-site-server` 将 `Surface` 扩展为 `"site" | "ingest" | "novels"`，但仅当显式配置 `NB_SITE_NOVELS_URL` 时才把 `novels` 纳入 `serve`、`migrate`、`backup` 的活动模块清单。未配置时不取 `novels.lock`、不建 `novels.db`、不出现在 `/health/ready` 与备份中；拆到独立进程时关闭原容器配置即可完整交出单写者、定时任务与备份所有权。
3. **补充 ADR 0059 决策 5 的跨模块一方端点授权边界**：`nb-site-identity` 对一方业务模块新增的窄状态校验端点（`POST /api/identity/v1/oauth/first-party/session-check`）须满足四条硬边界：
   - 客户端权限由独立的一方能力标记 `first_party_session_introspect` 控制，**与交互开关 `skipConsent` 彻底解耦**；
   - 仅校验归属该客户端、由 OIDC 授权码换码绑定的派生会话凭证 `grantId`，不开放按任意裸 `userId` 遍历账号资料的查询；
   - 同一检验同时核对派生授权未撤权、账号未封禁与当前条款版本已同意，账号侧的封禁、改角色、改密/重置密码、结束全部会话与停用客户端自动吊销对应 `grantId`（账号中心退出单次会话不连锁踢掉小说站 BFF 会话）；
   - 同进程函数桥与跨进程 HTTPS 调用执行完全相同的客户端认证与校验逻辑。
4. **跨库顺序备份与库外 Blob 自包含恢复**：每个启用模块仍遵守 ADR 0061 独立 SQLite 文件；存在业务模块与账号模块同机顺序备份时，`nb-site backup` 严格先备份业务库、最后备份 `identity.db`，保证同一份快照中账号库时间点不早于业务库，防止恢复后账号自增主键向新注册账号重发已被作品引用的 ID；封面等大二进制经抽象 `BlobStore` 存库外，每份快照写入引用清单并用同盘去重硬链接池保护，确保任意留存快照均可独立校验与完整还原。

## 备选方案

- **把小说站塞在 `account.neurobook.net/novels` 共享主会话 Cookie**：省去 OIDC 与 BFF 会话；但把公开阅读流量、UGC 安全域与账号安全域混在同一 Origin，破坏子域隔离且以后拆服务代价高，放弃。
- **始终注册第 4 个模块、仅在未配 URL 时不挂路由**：少一处条件分支；但会改变既有账号站就绪响应、让 `novels.db` 成为账号站启动依赖，且拆进程时无法在同一数据目录放开 `novels.lock`，放弃。
- **在现有 OAuth 上加 Refresh Token 并向 `/userinfo` 返回 `role`**：改动 Better Auth 令牌轮换、易向第三方客户端泄露内部角色，且已有探针表明库默认刷新令牌不随封禁/改密自动失效，放弃。
- **靠固定 14 天延迟 GC 保护备份里的封面文件**：`NB_SITE_BACKUP_KEEP` 按份数保留而非天数，漏跑或调大保留份数即破坏恢复，且快照目录无法独立还原到空目录，放弃。

## 后果

- 既有仅跑 `account` 与 `telemetry` 的部署与合同测试在未配置 `NB_SITE_NOVELS_URL` 时行为完全不变。
- `nb-site-identity` 新增向前兼容的数据库迁移与一方派生会话检验端点，为后续市场、论坛复用同一安全接入模型奠定基础。
- 启用小说站时，同进程同步 SQLite 仍共享单核事件循环；重计算（Markdown 解析、段评对齐、导入解码）须放在写事务之外并受并发槽与批次上限约束；一旦小说站负载影响账号站或需要换语言，按关闭配置 → 迁移数据目录所有权 → 独立进程接管与改 Nginx `proxy_pass` 的顺序无痛拆分。
