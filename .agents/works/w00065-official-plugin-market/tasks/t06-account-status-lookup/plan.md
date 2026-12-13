# t06 计划：账号站按用户查封禁状态，市场据此冻结

## 1. Context

- 问题：市场每小时拿“复核凭证”（grantId，14 天有效，过期后再留 1 天）问账号站作者是否被封（`site.market` 输出 4）。作者最近一次登录市场约 15 天之后被封，市场发现不了，他的新 Release 照常自动收录（`site.market` 已知限制）。封了又解封的盲区本 Task 不消除：只有封禁持续到下一次整点轮询才能被发现，Spec 要写准。
- 来源：t02 计划 4.1 推荐“本 Task 做到 15 天，另开 Task 做甲”；开发者 2026-12-11 定另开本 Task（t06 README）。
- 根因：账号站没有按用户查状态的接口，市场只能借“按凭证问”这条路，覆盖就受凭证寿命限制。不是给凭证续命（凭证寿命是撤权模型的一部分）。
- 上位决策：ADR 0065 决策 3 第二条写“不开放按任意裸 `userId` 遍历账号资料的查询”。本接口是一种受限的按用户查询（只限本客户端经换码登录过的用户、只回封禁位），已另写 [ADR 0072](../../../../../docs/adr/0072-first-party-user-ban-status-lookup.md) 补充（旧 ADR 只在头部加指向）；交开发者追认，列待确认 27。
- 依据：[`site.oauth-provider`](../../../../../docs/specs/site/oauth-provider.md) 输出 18、验收 23；[`site.market`](../../../../../docs/specs/site/market.md) 输出 4；ADR 0065。
- 已确认：只加一个只给自家站点用的接口（开发者 2026-12-11：“账号模块给自家站点加按用户查状态的接口，改 site.oauth-provider 合同”）。接口的形状、范围限制、批量与市场侧用法是本计划的推荐，待审查与开发者看。

## 2. 技术选型

无通用问题。沿用现有：Basic 鉴权与能力开关、`readBody` 校验、TypeBox 合同、nb-site-bff 的 backchannel、迁移 SQL 文件。否决：给 session-check 加 `userId` 字段（输出 18 明确拒收 `userId`，凭证与用户是两个入口，混用会让“拿不到凭证就问不出”这条保护失效）；给凭证延长寿命（撤权模型要求短寿命）。

## 3. 关键设计

### 3.1 `packages/nb-site-identity-contract`

- `path-constants.ts`：`oauthFirstPartyUserStatus: "/oauth/first-party/user-status"`。
- `oauth.ts`：
  - `FirstPartyUserStatusRequest = strictObject({userIds: Array(Id, {minItems: 1, maxItems: FIRST_PARTY_USER_STATUS_MAX (100), uniqueItems: true})})`。
  - `FirstPartyUserStatusResponse = strictObject({users: Array(strictObject({id: Id, known: Boolean, banned: Boolean}))})`：对每个请求的 id 回一项，按 id 升序；`known: false`（不在本客户端用户集里，含不存在的）时 `banned` 恒为 `false`，两种“不认识”不可区分。响应项是 strictObject，将来加字段按相邻版本规则先升市场再升账号站，合同注释里写明。
- 只回封禁位，不回角色、用户名、同意状态：市场冻结只要这一位，回得少泄漏得少。

### 3.2 `packages/nb-site-identity`

- `migrations/0006_first_party_subject.sql`（`migrations.ts` 登记）：`identity_first_party_subject (client_id TEXT NOT NULL REFERENCES "oauthClient" ("clientId") ON DELETE CASCADE, user_id INTEGER NOT NULL REFERENCES "user" ("id"), PRIMARY KEY (client_id, user_id)) STRICT`（外键写法对齐 0005；不设 first_at，没有读者）；迁移里 `INSERT OR IGNORE ... SELECT DISTINCT client_id, user_id FROM identity_first_party_grant` 回填。表的意义：“这个一方客户端的用户集”，比凭证行活得久（凭证行过期一天后清掉，而本接口要覆盖的正是凭证过期之后）。
  - 行永不删：用户撤销授权、客户端停用或关能力都不清（关能力期间接口本身 403，重开后恢复）；每人每客户端一行，不设清理。回退到不识别本表的旧版本期间的登录不写行，升回后这些人对该客户端为 `known: false`，直到再次登录（写进输出 19 的末句，对应输出 18 末句的回退说明）。
- `oauth/first-party.ts`：
  - `issueFirstPartyGrantForAccessToken` 插 grant 的同一事务里 `INSERT OR IGNORE` 进 subject 表（授权码换码是签发 grant 的唯一路径，被并发撤权拒绝时不写）。
  - 新处理 `POST user-status`：复用 `authenticateFirstPartyClient`（同一套 401/403）；`readBody(FirstPartyUserStatusRequest)`；单个读事务按请求的 id 查 `identity_first_party_subject s JOIN "user" u`（`s.client_id = ?`、`IN` 占位符按个数拼）；`banned` 按 `u.banned = 1` 判（列可为 NULL）；对每个请求的 id 回一项，不在用户集里的 `known:false, banned:false`；按 id 升序。日志只记个数，不记 id 列表。
  - `isFirstPartyMachineRequest`、`createFirstPartyIdentityHandler` 的路径名单、`SESSION_*_SUBPATH` 一并加上新路径（豁免 `requireSameOrigin` 与同进程函数桥同一处理链）。
- 不写撤权：只读接口，`architecture.test.ts` 的“只有 revoke.ts 改 grant 表”不受影响；新表的写入点（first-party.ts 一处 INSERT）补一条架构断言。
- `backup.ts`：不清 subject 表（它不是在线会话，是用户集）；与备份说明一致，补注释。
- 限流：不另加。理由与风险如实写：session-check 要猜 256 位随机串，本接口的 id 是从 1 起的整数，持密钥者可顺序枚举本客户端的用户集与封禁位；影响限于成员资格与封禁位，`rotate-secret` 可止损，写进 ADR 0072 的后果。
- 开关 `firstPartySessionIntrospect` 同时管两个端点，不拆；Spec 与管理接口的字段说明里把它写成“一方客户端接口”能力，关它会连带停掉封禁复核。

### 3.3 `packages/nb-site-bff`

- `backchannel.ts`：`callFirstParty` 抽出可传任意 JSON 体；新增 `lookupUserStatus(options, userIds)`：同 `introspectGrant` 的失败语义（网络或非 200 或 schema 不对抛 `unavailable`；401、403 记配置错并抛 `unavailable`），另校验回答的 id 集合恰好等于请求集合、无重复，否则按 schema 不对抛 `unavailable`（防账号站出错时市场去冻结没问到的人）。
- `index.ts`：`Bff.checkUsers(userIds): Promise<ReadonlyMap<number, {known: boolean; banned: boolean}>>`；删除不再有调用方的 `Bff.checkGrant`（`introspectGrant` 仍给会话复核用）。

### 3.4 `packages/nb-site-market`

- `accounts.ts` 的 `recheckAccounts` 改用 `bff.checkUsers`：对象是“名下有发布者名（任意状态）的属主”，与现状一致，不再要求凭证未过期；按 100 个一批；账号站不可达时这一轮结束。每个回答项：
  - `known && banned`：`markAccountBanned`（同现状）；
  - `known && !banned`：`last_status='active'`、`last_checked_at=now`，不碰用户名与角色（投影刷新仍只在登录与会话复核里做）；这一条保证被冻结的属主解封后，`last_status` 在一小时内回到 active，`transferPublisher` 不会因旧的 banned 拒绝；
  - `!known`：只在 `last_status` 不是 `banned` 时写 `unknown`，不冻结、不覆盖 banned。一轮里不认识的属主占问到的一半以上时按 error 记一条汇总（数据或配置错的信号：换了客户端 id、用户集缺失），否则 warn 一条汇总，日志只写个数。
- 删除不再有读者的凭证存取：`recordGrant`、`GRANT_LIFETIME_MS`、`GRANT_STALE_MS`、`auth.ts` 里登录时写 accounts.grant_id 的那一处、`purge.ts` 与 `backup.ts` 里清这两列的语句；新迁移 `0003_drop_account_grants.sql` 把两列置空（保留列，不做 `DROP COLUMN`，守住相邻版本向前兼容）；`0001_init.sql` 里“每小时复核用它”的注释不动（已发布迁移不改），新迁移头注释写明现在不再读。bff 会话用的是 `bff_sessions.grant_id`，不受影响。
- 解封不自动解冻（同现状，管理员手动）。

### 3.5 Spec 与运维

- `site.oauth-provider`：输出 18 的接口表加一行；新增输出 19（接口、请求、响应、范围规则、失败码，同 session-check 的 401/403）；验收 24（见下）；实现合同补一条不变量（只回封禁位，只覆盖本客户端授权过的用户）；证据行补合同测试链接。输出编号追加，不改已有。
- `site.market`：输出 4 与已知限制改写：覆盖从“最近一次登录后约 15 天”改为“只要为市场登录过且账号站仍记得他”；已知限制改写为：封禁要持续到下一次整点复核才会被发现；账号站不认得的属主（回退版本期间登录、只恢复了账号库的更早快照）记 unknown 不冻结，要等他再登录一次；账号库回滚时封禁本身也回滚（原有限制）。
- 部署文档：不需要新环境变量。账号与市场现在同进程同镜像，没有升级顺序问题；将来拆成独立进程时先升账号站（旧账号站没有新接口，市场的封禁复核会整体停摆），写进拆分说明一行。
- ADR 0072 新增；ADR 0065 头部加指向；待确认清单第 27 项。

## 4. 切片

1. 合同包 + 账号站接口 + 迁移 + 单测（`first-party.test.ts`、`schema.test.ts`、`migrations.test.ts`、`architecture.test.ts`）。提交：`feat(nb-site-identity): 一方客户端按用户查封禁状态`。验证：`bun test`、`bun run typecheck`（identity、contract 两包）。
2. bff + 市场 accounts + 市场单测；合同测试包用例。验证：三个包的 `bun test`、`bun run typecheck`、`bun run test:affected --typecheck`。
3. Spec、README 与证据，`docs:check`、`governance:check`。

## 5. 验收映射

新验收 24（`site.oauth-provider`）：具备能力的机密客户端授权过的两个用户，一个被封，一个正常：user-status 回对应 `banned`；封禁后过了凭证到期加一天宽限、凭证行已被清掉，user-status 仍回 `banned: true`；解封回 `false`；没授权过本客户端的用户与不存在的 id 不出现在回答；另一个一方客户端授权过的用户对本客户端不可见；缺凭据 401、公开客户端与没有能力的客户端 403；体里多余字段、空数组、101 个、重复 id 为校验错误；客户端换密钥后旧密钥 401。

| 条目 | 覆盖 |
|---|---|
| oauth-provider 输出 19 / 验收 24 | `nb-site-contract-tests/src/oauth-first-party.test.ts` 追加用例；账号站 `first-party.test.ts` 单测（范围规则、清理后仍可问、两个客户端隔离、`banned` 为 NULL、按 id 升序） |
| 迁移与回填 | `migrations.test.ts`、`schema.test.ts` |
| subject 表只在一处写 | `architecture.test.ts` |
| market 输出 4 | 合同测试 `market-moderation.test.ts` 里现有的“作者账号被封禁后经 accounts 任务冻结发布者”那一组改写并扩充：作者登录市场 → `advanceClock` 过 15 天以上 → `runJob("identity","purge")` → 用旧 grantId 调 session-check 断言回 `revoked`（证明凭证行已被清掉）→ 账号站封禁 → 跑 market 的 accounts 任务 → 发布者冻结；解封后一小时内 `last_status` 回 active 且不自动解冻、可转让；账号站不可达不冻结。`nb-site-market/src/moderation.test.ts` 的三个账号复核单测按新行为重写（含 `!known` 不冻结、不覆盖 banned、半数以上 unknown 记 error、回答 id 与请求不符不冻结） |
| 相邻版本 | `nb-site-contract-tests/src/adjacent-version.test.ts` 按 `nb-site-server/AGENTS.md` 的做法给“上一版没有 user-status”留开关，验证 0006 迁移后的数据目录上一版能启动 |
| bff 失败语义 | `nb-site-bff` 单测：401、403、非 200、坏 JSON 都抛 unavailable |

## 6. 验证

各包 `bun test`、`typecheck`、`governance:check`、`docs:check`，`bun run test:affected --typecheck`。不需要 e2e（无界面）。变异检查：去掉范围条件（别的客户端的用户可见）、去掉 subject 的写入、把 `banned` 取反、把属主范围恢复成“要求凭证未过期”、把 unknown 改成冻结、去掉 bff 的 id 集合校验、`last_status` 不再写 active，各一次，对应用例必须失败。未验证边界：真实 HTTPS 跨进程调用（同进程桥与跨进程走同一处理链，沿用 session-check 的覆盖方式）。

## 7. 不做与风险

- 不回角色、用户名、同意状态；市场投影刷新不依赖本接口。
- 不做“按用户 id 主动撤销”“订阅封禁推送”；一小时轮询够用。
- 风险：用户集从部署起才开始积累，迁移回填覆盖已有凭证行里的用户；市场未上线，无存量，故无缺口。
- 待确认 27：ADR 0065 决策 3 的受限放宽、用户集范围、只回封禁位、不限流，都是实施者的推荐。
