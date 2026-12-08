---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: site.novels-comments
owners:
  - nb-site-novels
---

# 官方站：小说站评论与段落评论锚点迁移

## 目标与非目标

为 `novels.neurobook.net` 提供统一的作品评论、章节评论与段落评论能力，并规定作者改稿重发、发错章重置或一键回滚时段落评论锚点的可观察行为与不变量：读者可在作品页、章节末尾与具体可评论段落发表评论与楼内回复；改稿重发时高置信未改或小改段落上的段评保持附着，证据不足或删改过度时一致转入历史区保留原句摘录，绝不物理删除评论，绝不错挂或留下悬空附着评论。作品与章节生命周期及访问控制见 [`site.novels`](novels.md)。

不承诺：

- 不承诺第一版支持评论者编辑已发评论（仅支持自删）。
- 不承诺第一版支持评论富文本、Markdown 渲染、图片上传、点赞踩、提及通知或三层以上树状嵌套回复。
- 不承诺第一版提供作品圈子（长帖、水楼、独立讨论区）或前台用户举报工单入口。
- 不承诺在存在文本歧义（例如同章重复短句增删导致无法唯一归位）时强制猜中作者意图；合同优先保证“宁可脱离、绝不错挂”。

## 术语与参与者

- **评论目标（`targetType`）**：`work`（作品总评）、`chapter`（章末评论）或 `paragraph`（段落评论）。
- **顶层主评与楼内回复**：严格两层结构；顶层主评没有 `parentId`，楼内回复的 `parentId` 必须指向同目标下的一条顶层主评，并可附 `replyToCommentId` 标明被回复的那条楼内回复。
- **可评论块与段落键（`paragraphKey`）**：章节每次发布修订按块生成的结构单元；可评论块拥有章内稳定的短标识 `paragraphKey`，纯分隔线等不可评块不允许新建段评。
- **附着态（`attached`）与历史脱离态（`detached`）**：段评顶层主评的锚点状态；`attached` 对应章节当前发布修订里的某个可评论块，`detached` 集中展示在章节历史修改段落评论区并附带原句摘录 `anchorQuote`。
- **原修订锚点（出生证明）**：每条段评顶层主评创建时永久冻结的 `originRevisionId`、`originParagraphKey`、`originTextHash` 与基于已净化公开纯文本截取的 `anchorQuote`（约 80 码点）。
- **三态软删除**：评论者自删、作品作者隐藏、管理员移除三个彼此独立的非互斥状态位。

## 输入与前置条件

接口（均挂在 `novels` 入口的 `/api/novels/v1/` 下）：

| 接口 | 权限 | 作用 |
|---|---|---|
| `GET works/:workId/comments` | 同作品读权限 | 分页列出作品总评及其楼内回复预览 |
| `GET chapters/:chapterId/comments` | 同章节读权限 | 分页列出章末评论与可选筛选 `detached` 历史段评 |
| `GET chapters/:chapterId/paragraph-counts` | 同章节读权限 | 返回当前发布修订各 `paragraphKey` 的可见评论总数及 `detachedCount` |
| `GET chapters/:chapterId/paragraphs/:paragraphKey/comments` | 同章节读权限 | 分页列出指定段落当前 `attached` 的段评与楼内回复 |
| `GET comments/:commentId/replies` | 同目标读权限 | 按时间正序分页读取某条顶层主评的楼内回复 |
| `POST works/:workId/comments` | 登录用户 + 作品可读 | 新建作品主评或楼内回复 |
| `POST chapters/:chapterId/comments` | 登录用户 + 章节可读 | 新建章末主评或楼内回复 |
| `POST chapters/:chapterId/paragraphs/:paragraphKey/comments` | 登录用户 + 章节可读 | 新建段评主评或楼内回复（新建主评须携带当前 `revisionId`） |
| `DELETE comments/:commentId` | 评论者本人 | 评论者自删（不可逆） |
| `POST comments/:commentId/pin`、`DELETE comments/:commentId/pin` | 作品作者 | 置顶或取消置顶顶层主评 |
| `POST comments/:commentId/hide`、`DELETE comments/:commentId/hide` | 作品作者 | 隐藏或取消隐藏本作品下的评论 |
| `POST admin/comments/:commentId/remove`、`POST admin/comments/:commentId/restore` | 管理员 | 全局移除或恢复管理员移除态（记不可变审计） |

约束：

- 评论正文为纯文本，去除首尾纯空白后 1–2,000 码点，允许普通换行，不解析任何 HTML 或 Markdown。
- 所有写接口须通过同源 `Origin` 校验、[`site.novels`](novels.md) 的派生会话撤权复核，以及 IP 维度与登录用户账号维度的双维限流。

## 输出与可观察行为

1. **三类评论与可见性矩阵一致。** 评论读取与计数全部复用 [`site.novels`](novels.md) 输出 3 的统一访问判定：
   - `public` 作品与已发布章：游客与登录用户均可读三类可见评论，登录用户可发评；
   - `unlisted` 作品与已发布章：持有效分享票据的游客与登录用户均可读三类可见评论，持有效分享票据的登录用户可发评（支持内测挑刺）；
   - `draft` 作品、草稿/撤回/软删章或 `removed` 作品：对外一律 404，且任何主体均不可新建评论；
   - 作品 `commentsEnabled === false` 时，已有可见评论仍可读，任何新建主评与楼内回复均回 403 `comments_disabled`。
2. **严格两层回复与目标一致性。** 回复提交 `parentId` 时，服务端校验该主评存在、本身是顶层主评（非回复）、属于同一 `workId` / `chapterId` / `targetType` 且当前对回复者可见（未被自删、隐藏或移除）；若带 `replyToCommentId`，还须校验其属于同一条 `parentId` 讨论楼。跨作品、跨章、跨目标或向已不可见主评回复一律拒绝。
3. **发段评绑定当前发布修订。** 提交段落顶层主评必须携带读者所见的 `revisionId` 与 `paragraphKey`；服务端在写事务中校验该 `revisionId` 等于章节当前的 `publishedRevisionId` 且 `paragraphKey` 属于该修订的可评论块。若作者刚改稿导致 `revisionId` 已不是当前发布修订，拒绝写入并回 409 `revision_outdated`；若目标块不可评或不存在，回 404/400。成功写入时永久冻结 `originRevisionId`、`originParagraphKey`、`originTextHash` 与基于已净化公开纯文本生成的 `anchorQuote`（不含 `<comment>` 批注）。楼内回复不独立持有锚点，始终随所属顶层主评一起展示在当前段落或历史区。
4. **三态独立软删除与不可逆自删。** 评论者自删、作品作者隐藏、管理员移除分别写各自独立状态位，一条评论可见当且仅当三个状态位均为空：
   - 评论者自删后，任何作品作者取消隐藏或管理员恢复操作**绝不逆转自删状态**，该评论内容永不重新公开；
   - 作品作者隐藏与管理员移除互不覆盖：若一条评论同时被作者隐藏和管理员移除，管理员恢复后仅清除管理员移除态，该评论因仍处作者隐藏态而继续不可见，直至作品作者自行取消隐藏；
   - 管理员每次移除与恢复均在写事务内写入不可变审计记录。
5. **脱敏占位与统一计数口径。**
   - 顶层主评不可见但楼内存在至少一条可见回复时，列表中该主评位置返回脱敏占位（不返原正文与作者敏感信息，仅标明 `placeholderReason: "deleted" | "hidden" | "removed"`），以保持楼内回复上下文不断裂；若底下无可见回复，则整楼不返回；
   - 不可见的楼内回复直接从列表过滤，不返回占位；
   - `GET /chapters/:id/paragraph-counts` 返回的 `counts[paragraphKey]` 与 `detachedCount` 严格统计对应目标下**所有可见评论条数（可见顶层主评 + 所属该主评的可见楼内回复）**，**绝不计入脱敏占位与任何已删/隐藏/移除的评论**；当某 `paragraphKey` 计数为 0 时不返回或标 0，计数大于 0 时点开该段必能看到对应数量的可见评论。
6. **作者置顶。** 作品作者可置顶/取消置顶可见的作品或章节顶层主评（每目标置顶条数有界，如最多 3 条）；置顶主评排在对应列表最前，若被自删、隐藏或移除则自动失效不占置顶展示。
7. **改稿重发时的段评迁移合同与强不变量。** 当 [`site.novels`](novels.md) 将已有 `latestRevisionId` 的章节重新发布为新修订 $R_{\text{new}}$ 时：
   - **事务后强不变量**：发布事务提交后，本章全部 `targetType === "paragraph" && parentId === null` 的主评中，凡 `anchorState === "attached"` 者，其 `currentParagraphKey` 必须存在于 $R_{\text{new}}$ 的可评论块集合中；其余必须为 `anchorState === "detached"`。绝不物理删除任何评论；
   - **未改段落保序留位**：前后上下文明确、正文未改动的段落，无论章首或中间增删多少新段落，其 `paragraphKey` 保持不变，既有 `attached` 段评无感留在原段；
   - **歧义或大改宁脱不错挂**：当同章存在多个完全相同的短段且增删造成无法唯一确定对应关系，或段落被彻底重写/删除、或局部变动超出高置信匹配边界时，既有段评一致转为 `detached` 并携原 `anchorQuote` 展示在章节历史修改段落评论区；
   - **`migrationMode === "reset"`（发错章重写）**：$R_{\text{new}}$ 所有块分配全新 `paragraphKey`，本章此前所有 `attached` 段评全部转为 `detached`；
   - **撤回后恢复发布**：撤回为草稿期间保留原 `latestRevisionId` 与全部评论；恢复发布时以 `latestRevisionId` 为基准执行迁移，未改段落的旧段评重新恢复可见。
8. **一键回滚时的安全重锚规则。** 当章节一键回滚至历史修订 $R_{\text{target}}$ 生成新修订 $R_{\text{new}}$ 时：
   - 现处于 `attached` 但其 `currentParagraphKey` 不存在于 $R_{\text{new}}$ 可评论块集合的评论（例如误发章或中间改稿新增段落上产生的评论）一律转为 `detached`；
   - 扫描本章原处于 `detached` 的段评：仅当其 `originParagraphKey` 出现在 $R_{\text{new}}$ 可评论块集合中，**且该块在 $R_{\text{new}}$ 中的归一化文本哈希等于评论冻结的 `originTextHash`** 时，自动重挂为 `attached` 并置 `currentParagraphKey = originParagraphKey`；若中间版本改写复用过同一键导致文本哈希不匹配，则保持 `detached`，防止错挂。

## 状态与转换

| 对象 | 状态 | 转换 |
|---|---|---|
| 段评主评 `anchorState` | `attached`、`detached` | 创建时为 `attached`；改稿未匹配或 `reset` → `detached`；回滚命中原键且 `originTextHash` 一致 → `attached` |
| 评论可见态 | `visible`（三标志皆空）/ 不可见（三标志至少一非空） | 评论者自删不可逆；作者隐藏/取消隐藏仅改自身标志；管理员移除/恢复仅改自身标志 |

时序与寿命：

- 段评锚点迁移与章节发布/回滚在同一个 `novels.db` 写事务内原子提交，任何读者在发布完成前看到旧修订与旧锚点，完成后看到新修订与新锚点，不出现中间撕裂态。
- 重计算（文本块对齐与局部匹配）在进入写事务之前完成，写事务仅核对章节版本并写入结果，避免长事务阻塞并发读。
- 评论自删、作者隐藏或管理员移除成功后，随后到达的列表与 `paragraph-counts` 请求立即反映新状态与新计数。

## 副作用与数据

- 评论与治理审计记录随模块落在 `<数据目录>/novels.db` 中，参与 [`site.operations`](operations.md) 统一备份；不物理删除已产生的软删评论（直至按账号注销与保留政策批量处置）。
- 不存储评论者的原始 IP 地址于数据库；IP 仅用于内存限流窗口。

## 失败与恢复

| 码 | HTTP | 含义 | 调用方怎么办 |
|---|---|---|---|
| `comments_disabled` | 403 | 该作品已关闭评论功能 | 隐藏或禁用评论输入框 |
| `revision_outdated` | 409 | 提交段评时所见的章节修订已过期（作者刚改稿发布） | 刷新章节正文后重新定位段落评论 |
| `comment_target_invalid` | 400 | 不可评论块、跨目标回复、回复二层回复或主评已不可见 | 刷新列表后重试 |
| `bad_request` | 400 | 正文为空、超过 2,000 码点或分页参数非法 | 提示用户修正字数 |
| `unauthenticated` | 401 | 未登录或会话已撤权 | 引导重新登录 |
| `account_banned` | 403 | 账号已被封禁 | 提示并清登录态 |
| `consent_required` | 403 | 需先补签最新站点条款 | 引导重新登录补签条款 |
| `forbidden` | 403 | 无权删除/隐藏/置顶/移除他人评论或来源头不合法 | 拒绝操作 |
| `not_found` | 404 | 作品、章节、段落或评论不存在或无权访问 | 展示不存在提示 |
| `rate_limited` | 429 | 触发 IP 或账号限流（附 `Retry-After`） | 提示稍后再试 |

## 边界与兼容

- 公开合同是上表列出的评论接口、两层结构、三态软删除语义、统一可见计数口径、以及改稿/回滚时的可观察锚点不变量；具体局部相似度打分算法与阈值属于内部实现，可在不破坏上述不变量的前提下演进。
- 信任边界：评论正文、查询参数、目标 ID 与 `revisionId` 均视为不可信输入，正文永不按 HTML 解析。

## 验收与 Smoke

1. **三类评论与两层回复闭环**：对同一公开作品分别发表作品评论、章末评论、段落评论及楼内回复，验证游客可读三类评论与准确 `paragraph-counts`，登录用户可发评；回复一条楼内回复时归入同一顶层主评；跨章/跨作品伪造 `parentId` 被拒。
2. **`unlisted` 内测评论与关闭评论**：持有效分享票据的登录用户可在 `unlisted` 作品下发表三类评论，无票据用户读与写均 404；作者关闭评论后已有评论可读、新增评论回 403 `comments_disabled`。
3. **三态独立软删除与脱敏占位计数**：对同一条带可见回复的顶层主评依次执行作者隐藏 → 管理员移除 → 管理员恢复（验证仍因作者隐藏而不可见）→ 作者取消隐藏（验证恢复可见）→ 评论者自删 → 管理员再次尝试恢复（验证不可逆、正文永不泄露）；全程核对顶层返回脱敏占位且 `paragraph-counts` 仅计可见评论、不计占位。
4. **改稿迁移、歧义保底、发错章 `reset` 与回滚安全重锚**：
   - 章首新增 5 段并轻微润色已有段后重发：未改段评论留在原段，旧页面持过期 `revisionId` 发段评回 409 `revision_outdated`；
   - 构造重复短句增删歧义场景：验证评论一致进入 `detached` 历史区且保留纯净 `anchorQuote`，不出现错误串位或悬空 `attached`；
   - 以 `migrationMode: "reset"` 重发：全部旧段评转 `detached`，再在新段发新段评；
   - 一键回滚至初版：新段上发的段评转 `detached`，初版被 `reset` 脱离且文本哈希完全一致的旧段评自动重挂回原段，而若中间版本改写复用过键导致文本哈希不符则保持 `detached`；
   - 撤回章节为草稿再原样重发：旧段评重新恢复可见。
5. **双维限流独立生效**：同账号换不同可信转发 IP 连续发评触发账号维度 429；同一 IP 换多个账号连续发评触发 IP 维度 429。

Smoke：合同测试包里覆盖三类评论发表、段评计数、改稿迁移与三态删除的端到端用例。

## 实现合同

- 公开入口：`@notnotype/nb-site-novels` 在 `createNovelsModule` 内挂载三类评论路由与段评锚点迁移逻辑；合同 schema 由 `@notnotype/nb-site-novels-contract` 导出。
- owner 为 `nb-site-novels`；评论与迁移算法仅依赖模块内 `novels.db` 与已净化公开块树，不直接跨库读取账号库。
- 关键不变量：1) 评论严格两层，顶层段评永久冻结 `originRevisionId`/`originParagraphKey`/`originTextHash`/`anchorQuote`；2) 三态软删除位（`author_deleted_at`、`work_author_hidden_at`、`admin_removed_at`）彼此独立，脱敏占位不计入 `paragraph-counts`；3) 改稿迁移按“精确唯一匹配 → 上下文高置信匹配 → 歧义脱离”执行，宁可 `detached` 绝不错挂；4) 回滚仅在原文本哈希完全一致时重锚。

## 证据

- 批准依据：[官方站扩展蓝图与官方小说站](../../proposals/site-novels.md)、[ADR 0066](../../adr/0066-official-site-novels-content-and-comment-model.md)
- 实现入口：[`packages/nb-site-novels/src/comments/routes.ts`](../../../packages/nb-site-novels/src/comments/routes.ts)、[`packages/nb-site-novels/src/comments/migration.ts`](../../../packages/nb-site-novels/src/comments/migration.ts)
- 合同测试：[`packages/nb-site-contract-tests/src/novels.test.ts`](../../../packages/nb-site-contract-tests/src/novels.test.ts)、[`packages/nb-site-novels/src/comments/migration.test.ts`](../../../packages/nb-site-novels/src/comments/migration.test.ts)
- Smoke：[`packages/nb-site-contract-tests/src/novels.test.ts`](../../../packages/nb-site-contract-tests/src/novels.test.ts)
