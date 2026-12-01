---
schema: nbook.task/v2
taskId: t12-legacy-import
status: done
updated: 2026-12-01
---

# 旧站数据导入与切换演练

## 目标与范围

一次性的导入命令与逐字段的去向表；在副本上演练并按主键与关系核对；写切换与退回的步骤。读生产快照要另取开发者授权。

合同：[`site.legacy-import`](../../../../../docs/specs/site/legacy-import.md)。

## 当前状态

未开工：开发者 2026-11-24 要求先把 ADR、Task 与文档写好，开工等他的指示。

范围：预检与导入两个命令、合成旧库的测试、在生产快照的副本上演练并按主键与关系核对、切换与退回的步骤。

前置：[t07](../t07-identity-core/README.md)、[t08](../t08-social-login-and-oauth-provider/README.md)（导入的 GitHub 身份要能登录）。要开发者授权的：取生产数据库与文件卷的快照。预检若报出不合规则的用户名，处理规则交开发者定。

从 t07 的计划接过来的（2026-11-24，[t07 的计划](../t07-identity-core/plan.md) 3.2、3.7 与“设计审查的处理”第 16 条）：

- 账号库第一条迁移里为导入留的列是照最宽的可能定的，没有对照旧库的结构（读快照要开发者授权）：邀请码表有可空的备注，主人可以为空；两张码表的停用存的是时间。旧库的“是否停用”若只有布尔，导入时停用时间取导入的时刻，写计划时把这一句补进 `site.legacy-import`。旧码里 `max_uses = 0` 这类新码不允许的值、引用不到的创建者，在导入的预检里定规则（报出来还是照原样收），不在导入中途才发现（t07 omp 设计审查第 11 条）。
- 旧站的密码格式（scrypt 的参数、盐按字符串用）取自 t01 的记录与 t02 的探针，没有对照旧站源码，也没用旧站真实生成的哈希验过。开工前用旧站的代码在本地造一个样本哈希，跑一次账号模块的校验；对不上只改那一个文件。
- 对外的用户名是小写的登录名；旧用户名原样的写法存着但不对外，显示由显示名承担（显示名为空时取旧用户名的原样写法）。
- 导入显式写入账号 id，之后新账号的 id 接着往上（探针验过）；占位邮箱的写法与创建管理员的命令相同。

开发者 2026-12-01 授权：读取旧站生产数据库与文件卷的快照（只取副本，不改旧站、不停旧站）。旧站在哪台主机、以什么形式部署（容器名、库文件与卷的位置）待开发者告知，主会话不逐台试探。

快照已取（2026-12-01 02:43 UTC）：

- 旧站在 dmit 上（经 pc-notype 的 SSH 配置连），Compose 项目在 `/srv/neuro-book-site`，容器 `neuro-book-site-site-1`，库是 `/srv/neuro-book-site/data/site.db`（SQLite，`journal_mode=delete`），工坊与备份的文件在同一个 `data/` 下，共 78 MB。主机上没有 `sqlite3` 命令。
- 取法：在旧站容器自带的 Node（v24，`node:sqlite`）里只读打开库、`VACUUM INTO` 到容器的 `/tmp`（内存盘，`docker cp` 读不到，用 `docker exec cat` 读出），副本 `integrity_check` 为 ok；`data/` 里库以外的文件与 `compose.yml` 打成一个包，不带 `.env`。旧站没停、没改。
- 副本：dmit 上 `/root/w00037-t12-snapshot-20261201T024305Z.tar`（0600，留着）；本机 `.local/agent/works/w00037-official-site/tasks/t12-legacy-import/snapshot/`（git 忽略，目录 0700、文件 0600），sha256 `a14e2050…27bfc4` 两端一致。
- 各表行数：`User` 96、`RegistrationCode` 103、`InviteCode` 0、`PassportIdentity` 0、`OAuthClient` 1、`OAuthAccessToken` 41、`OAuthAuthorizationCode` 61、`PassportDeviceCode` 354、`PassportToken` 73、`PassportAuthorization` 30、`WorkshopItem` 2、`ItemVersion` 2、`InstanceBackup` 1，点赞、收藏、评论、举报都是 0；`_prisma_migrations` 10 条。

实施计划见 [`plan.md`](plan.md)（Opus 子代理起草，2026-12-01；Opus 设计审查 14 条见 [`evidences/design-review-opus.txt`](evidences/design-review-opus.txt) 与计划末节的处理）。快照里的用户名、哈希与码都合新规则（只查了结构与计数）。

开发者 2026-12-01：“旧站目前没人用，不用太复杂，业务目前都不是很重要。怎么简单怎么来。不要过度防御。”计划据此从 545 行收到 260 行、4 片：两个命令 `legacy-precheck`、`legacy-import`（入口不改），预检只查用户名与不支持的数据（GitHub 身份、邀请码现在都是 0 行，有就报不支持），一个事务写完按旧表核对条数，不写报告文件，旧密码上限不改（128 个码点，已知限制），本机只对真实快照跑预检，一步上线；实现审查用普通审查（Sonnet）。审查里被这次简化取消的条目在计划末节改判为接受取舍。不再另做 omp 设计审查。

## 结果（2026-12-01）

已合入 master（`39408d816` 到 `8d61b2798`）：两个命令 `legacy-precheck`、`legacy-import`，合成旧库的合同测试与包内测试，旧站代码生成的密码哈希测试向量。`site.legacy-import` 已晋升 `implemented`。

- 验证：`test:affected --since master --typecheck` 全过；合同测试 `legacy-import.test.ts`、`operations.test.ts`、`boundary.test.ts` 75 条全过。
- 真实快照：本机对快照跑 `legacy-precheck`，0 个问题、以 0 退出，条数为用户 96、有密码的 96、注册码 103、用过注册码的用户 95；快照的 sha256 前后不变，临时数据目录已删。没有在本机建含真实数据的库。
- 实现审查（Sonnet，[`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)）：阻断 0、重要 0、建议 3。收了两条：去掉只给测试用的钩子（回滚用例改由表的 CHECK 真实失败）、合同用例加一个还没到过期时间的码；没收的一条是时间多转一道，行为没错。
- 切换步骤见计划第 7 节，已交 t13。

## 下一步

无；切换在 t13 做。
