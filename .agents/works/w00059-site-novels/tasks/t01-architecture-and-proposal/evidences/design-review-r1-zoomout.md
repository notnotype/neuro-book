# 拉远看独立架构审查报告（r1，模型：aihub/gpt-6.2-sol:max，空白上下文 reviewer 子代理）

**不建议按现稿定为 Spec。** 发布、M1 导入及作品／章节／段落三类评论都是已确认的首版需求，不应删减；没有发现必须更换独立子域、OIDC 或 SQLite 的依据。优先要补的是会话撤权、备份恢复和非公开作品的访问边界，而不是把段评算法或未来生态字段定得更细。依据：`.agents/works/w00059-site-novels/README.md:29–37`、`docs/adr/0059-official-site-one-process-split-ready-modules.md:14–25`、`docs/adr/0061-official-site-sqlite-file-per-module.md:14–34`。

以下为只读审查；未修改文件，未运行测试或压测。

### 1. 复核小说站会话是否仍获授权，而不只查账号状态

**P1｜`site-novels.md:133–142`。** 在账号中心重置管理员密码或结束其全部会话，既有 OAuth 令牌会失效，但账号仍可保持 `active/admin`。小说站按提案实时查询仍会放行旧 BFF 会话，直至它的 30 天期限届满。条款升版也只挡住新授权，现有 BFF 写入不经过账号模块的同意门槛。根因是**独立会话没有承接撤权语义**，不是缺刷新令牌；旧探针已记录库默认刷新令牌不随封禁和重置密码失效，而 30 天会话与 60 秒写入窗口的业务依据**没有记录**。保留 host-only Cookie 与标准 OIDC，把复核对象改为建立这次 BFF 会话的授权是否仍有效，以及当前是否满足条款；若有意让会话独立存续，明确哪些撤权不向小说站传播。另将跨账号查询权限与 `skipConsent` 分开：后者在现行合同里只是可修改的免确认设置。依据：`docs/specs/site/accounts.md:73–78`、`docs/specs/site/oauth-provider.md:75–89`、`packages/nb-site-identity/src/admin/oauth-clients.ts:211–218`、`.agents/works/w00037-official-site/tasks/t08-social-login-and-oauth-provider/README.md:26,41–48`。

### 2. 让恢复后的作品不会被归给另一个账号

**P1｜`site-novels.md:97–100`。** 提案以数字 `sub` 作为作品所有权，现有备份却只保证每个库各自一致。如果复制完 `identity.db` 后才注册并发布作品，再复制 `novels.db`，恢复出的作品就会引用一个账号快照里不存在的数字 ID；恢复出的账号库仍按旧 `sqlite_sequence` 发号，后续注册可能拿到这个 ID。应明确账号与内容能否独立恢复，以及恢复时怎样校验所有权、保证已对外使用的主体标识不被重发。OIDC 边界按 `(iss, sub)` 认人可避免把不同签发方的 ID 混在一起，但不能解决同一签发方回拨后的重号。依据：`packages/nb-site-server/src/commands/backup.ts:248–263`、`packages/nb-site-identity/migrations/0001_init.sql:19–22`、[OIDC Core 5.7](https://openid.net/specs/openid-connect-core-1_0.html#ClaimStability)。

### 3. 把封面纳入可独立还原的备份

**P1｜`site-novels.md:315–319`。** 14 天延迟 GC 是生产文件留存，不是备份。现有恢复验收把库副本复制到空数据目录再启动，即使拿最新快照，也恢复不出没复制的封面；而 `NB_SITE_BACKUP_KEEP` 保留的是**份数**，备份连续失败或提高保留份数后，仍保留的快照也可能引用超过 14 天的对象。可以保留本地 `BlobStore` 和单份去重存储，但每份快照应能列出并校验所需对象，按实际保留的快照引用回收；若还要防主机丢失，再把库与对象一起纳入独立备份。切 S3/R2 本身不解决恢复一致性。依据：`docs/specs/site/operations.md:55,72`、`packages/nb-site-contract-tests/src/operations.test.ts:347–352`、[restic 快照与对象一致性设计](https://github.com/restic/restic/blob/master/doc/design.rst)。

### 4. 让分享链接的权限覆盖整部作品的读取入口

**P1｜`site-novels.md:167–173`。** 高熵链接解决了作品入口不能被猜到的问题，但提案把正文、封面、段评计数、评论列表和 OG 元数据放在多个入口，没有规定它们怎样取得并判定同一份访问授权。尤其 OG 只写了检查作品是否 `public`，而权限矩阵还要求公开作品下的撤回章不可读。另外，如果采用备选 `/s/:token`，当前入口会把令牌所在的路径写入应用日志；关 Nginx 访问日志挡不住这一处。应先定一条按**作品可见性、章节发布态和分享凭据**共同判定的规则，让所有读取入口复用，并明确重置链接及下架后缓存何时失效。依据：`site-novels.md:249–261,337–340`、`packages/nb-site-server/src/site.ts:122–135`、`docs/specs/site/operations.md:74`。

### 5. 让关闭小说站真正解除旧站的运行依赖

**P1｜`site-novels.md:113–118`。** 不挂 `novels` 路由并不等于没启用模块：始终登记会使账号站在 `novels.db` 迁移失败时不能启动、在它未就绪时返回 503，也会让它的备份失败牵连整份备份。已有合同测试还精确断言就绪结果只有三个模块。将来只改 `proxy_pass` 也不够：原进程仍持 `novels.lock`，同目录的新进程不能接手。应让 `serve`、`migrate`、`backup` 使用明确的模块归属清单，同时规定停用后已有数据由谁继续备份。ADR 0059 为省进程开销而共置的理由仍成立；它没有要求把未启用的业务也变成账号站的启动依赖。依据：`packages/nb-site-server/src/cli.ts:53–67`、`packages/nb-site-server/src/commands/serve.ts:70–94`、`packages/nb-site-server/src/health.ts:121–123`、`packages/nb-site-server/src/commands/backup.ts:252–263`、`packages/nb-site-server/src/lock.ts:25–43`、`packages/nb-site-contract-tests/src/operations.test.ts:81`。

### 6. 让段评保留原修订，不对歧义段落强行迁移

**P1｜`site-novels.md:219–228`。** 旧版是「甲／嗯。／乙」，新版是「甲／嗯。／嗯。／乙」：在原句之前或之后插入，服务端看到的文本完全相同。保序 LCS 可以确定性地选择，却不能保证选中原来的那段。回滚也不能只看 `origin_paragraph_key` 是否出现：新旧修订可以共用同一个 key，读者实际评论的文字却不同。三类评论都应保留；更简单的首版合同是把段评原始目标绑定到具体修订与引文，只在上下文足以唯一定位时迁移，否则标为历史评论。把 Dice/Jaccard、拆合阈值和评分留作可换实现，不写成公开保证；强制采用三阶段阈值的语料或验收依据**没有记录**。可对照 [Wattpad 的章末与行内评论](https://support.wattpad.com/hc/en-us/articles/360058630411-Interacting-with-other-Wattpadders)、[W3C 的原文与前后文锚点](https://www.w3.org/TR/annotation-model/#text-quote-selector)及 [GitHub 保留 `original_commit_id` 的做法](https://docs.github.com/en/rest/pulls/comments)。

### 7. 分开草稿版本、已发布版本和目录版本

**P1｜`site-novels.md:184–190`。** 两个标签页基于同一发布修订打开草稿，先后自动保存时 `base_revision_id` 不会变化，不能检测后一次把前一次覆盖；两次全量调序只检查章节集合也有同样问题。草稿保存与目录重排各自需要客户端提交所见版本、服务端在写事务中比较；不必引入协同编辑，可沿用 [`If-Match`](https://www.rfc-editor.org/rfc/rfc9110.html#name-if-match) 的条件写语义。同时定清撤回或回滚只切换读者看到的版本，还是也替换未发布草稿：现稿一处规定草稿态发布指针为 `NULL`，另一处允许保留或置空，前端无法据此可靠恢复编辑状态。依据：`site-novels.md:179–186,198–206,276–278`。

### 8. 用共享宿主的容量和延迟判据约束首版

**P2｜`site-novels.md:314–318`。** ADR 0059 当初按 2 核／2 GB 估算且不设硬验收；实际记录是 1 核／2 GB、清理后余 7.6 GB，生产容器 `mem_limit: 768m`。按提案自己的每部长篇约 3 MB 算，1,000 部只保留一份正文，加线上库与 7 份全量库快照，就约 **24 GB**，尚不含历史修订、渲染块、封面和 WAL。CPU 方面，200 段“毫秒级”的测量**没有记录**，也不能代表上限 2,000 章的直接发布；同步 SQLite 调用与账号、遥测共享事件循环。保留同进程与 SQLite，但先定持久数据和备份预算，以及导入期间账号、遥测可接受的延迟；解析与对齐尽量放到写事务外，事务只核对版本并提交。导入暂存可参考仓库已有的占位、限额与取消生命周期，无需复用其文件传输格式。依据：`docs/adr/0059-official-site-one-process-split-ready-modules.md:16,30–37`、`.agents/works/w00037-official-site/tasks/t13-deploy-and-cutover/README.md:22,66`、`packages/nb-site-server/deploy/compose.yml:16–22`、`packages/nb-site-server/src/db/open.ts:33–41`、`packages/neuro-book/src/plugin-platform/backend/uploads.ts:130–149`、`site-novels.md:211,237,289–290,399–400`。

### 9. 复用方言语法，把安全 HTML 当作可重建的产物

**P2｜`site-novels.md:348–354`。** `nb-markdown` 的清单确实带前端依赖，但 `./marked` 已是纯 TS 入口，`nb-canon` 正在后端使用。既然首版就承诺批注保密、与 NeuroBook 同一字数口径，推迟共享、先另写一套解析，会让块批注、分截批注、旧标签和计字规则各有两份实现。应复用或抽出小的纯 TS 语法与计字核心，小说站只拥有发布白名单；[Marked 官方文档](https://marked.js.org/)明确它不净化输出，可用成熟净化库承担最终 HTML 白名单。原始修订与评论锚点保持稳定，但 `rendered_html` 应能按净化规则版本失效并重建；否则修正发布净化规则后，历史章节的读取路径仍直接发旧 HTML。依据：`packages/nb-markdown/package.json:15–23,35–49`、`packages/nb-markdown/src/marked/index.ts:1–11`、`packages/nb-canon/src/grammar/parse.ts:10`、`docs/specs/workspace/markdown-dialect.md:107–126,183–187`、`site-novels.md:188–193,298–309`。

### 10. 等同步规则明确后再增加生态映射字段

**P2｜`site-novels.md:164–176`。** `.zip`、客户端直推和作品圈子明确不在 M1，首版建齐 `source_volume_key`、`forum_topic_url` 等字段并不能免掉未来的数据设计。最具体的冲突是：现有 Binder 只保证章号稳定，`<group>` 能嵌套，却没有稳定卷 ID；提案的 `volumes` 是单层表，但未来导入声称保留分卷树。应保留本版正在使用的稳定作品和章节 ID，等 `.zip` 对嵌套卷究竟是保留还是显式扁平化、同步如何认同一卷有结论后，再加映射字段。可空列并不要求破坏性重建。依据：`.agents/works/w00059-site-novels/README.md:33–36`、`docs/specs/workspace/folder-kinds.md:44–63`、`site-novels.md:175–183,291–294`、[SQLite `ADD COLUMN`](https://sqlite.org/lang_altertable.html#altertabaddcol)。
