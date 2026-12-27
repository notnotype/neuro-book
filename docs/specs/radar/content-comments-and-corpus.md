---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: radar.corpus
owners:
  - nb-radar
  - nbook.radar
---

# 扫榜情报：一等章节正文、观测可见性、三级评论脱敏与 StyleLab 语料契约

## 目标与非目标

将网文作品的「章节正文分段（前置拦截付费残页、严格剥离作者的话、零冗余全文落盘）↔ 五部位独立观测可见性 ↔ 抗改稿段落锚点与章内平滑突刺信号 ↔ 章节评论 ↔ 整书书评」定义为统一的一等结构化数据合同，在内存解析入库阶段即执行加固版零个人读者身份信息（Zero-PII）加盐哈希与文本清洗，严格执行「本机可读 / 本机可导出 / 可送模型」三层内容权限边界，支持一键确定性幂等导出符合 `nb-stylelab-corpus-v1` 规范的四表 JSONL + `manifest.json` 语料包（导出已采章全量自然段含真零负样本），并提供面向 [`nb-reader`](../../../packages/nb-reader/src/source.ts) 与 [`story.ingest`](../story/ingest.md) 的安全桥接不变量。

不承诺：

- 官方不内置任何第三方盗版正文源，也不破解平台 VIP 付费章节鉴权或原生 App 强签名接口；VIP 章节与需登录评论仅在用户本机自有 Chrome CDP 已登录且拥有合法阅读权限时按需拉取，番茄与七猫 Web 端段评固定标记为 `app-only-skipped`，绝不写入伪零段评统计行。
- 不在后台定时扫榜任务中静默抓取任何章节正文或评论；正文与评论采集仅能由用户或获明确授权的动作对指定作品与有界章节范围显式触发。
- 不在采集层或导出包中硬编码、猜测或伪造 StyleLab `contract-v1` 的细粒度文风与节奏控标，也不直接拿段评热度给段落打文风优劣标签或冠以“神来之笔”等主观判词。
- 不把“本机已购可读”自动推导为允许公网分发或允许向外部联网模型批量外送全文；不支持向任何作品 `.nbook/` 目录或未被 Git 实际忽略的仓库工作树导出语料包，也不向外部 Agent / MCP 开放自定义磁盘导出路径。

## 术语与参与者

- **正文与作话分离（`bodyText` vs `authorPsText`）**：`bodyText` 仅包含确认完整的小说叙事正文文本；平台 DOM 或接口独立区分的「作者的话 / 作者有话说 / 作品感言」单独存入 `authorPsText`（并记录分离可靠度 `authorNoteSeparation: "native_dom" | "none" | "uncertain"`），绝不混入 `bodyText`。
- **纯感言/请假章（`isAuthorNoteOnly`）**：仅对已通过完整性校验（非付费拦截残页）的章节判定的非叙事单章布尔标记（请假条、上架感言、更新通知），附判定依据，供拆书与 StyleLab 训练一键剔除。
- **抗改稿段落锚点（`paraIndex` / `paraId`）**：`bodyText` 按换行切分出的非空自然段序列，0-based 连续编号为 `paraIndex`；平台提供稳定原生段标识（如起点 `data-segid`、刺猬猫段落 ID）时 `paraId` 记为 `seg_<nativeId>`，无原生段 ID 时回退为**内容哈希加章内同文出现次序** `p_<paraSha256前12位>_<occurrenceIndex>`（`occurrenceIndex` 为相同文本段在本章内的 0-based 次序），局部增删段落不引发后续段落锚点级联漂移。
- **五部位独立观测可见性（`ObservationVisibility`）**：对每章/每书的「正文（`body`）、段评计数（`paraCounts`）、段评明细（`paraDetails`）、章评（`chapterComments`）、书评（`bookReviews`）」五个部位分别独立记录 `"complete" | "partial" | "uncollected" | "unavailable"` 与观测时点 `capturedAt`，严禁把“未采集”或“仅见局部热评”混同为“真实 0 评论”。
- **章内中位数倍率与平滑均值比（`chapterMedianRatio` / `chapterMeanRatio`）**：仅在确认整章完整枚举段评计数时计算——`chapterMedianRatio` 为 `round(comment_count / max(1, median), 4)`（中位数为 `0` 时置 `medianBaselineZero: true`）；`chapterMeanRatio` 为拉普拉斯平滑均值比 `round((comment_count + 1) / (chapter_mean_comments + 1), 4)`，消除稀疏评论章中位数 `0 → 1` 的两倍阶跃抖动。
- **三层内容权限边界（`ContentUsageScope`）**：每个章节与评论对象携带取得条件（`public_free` / `login_free_cdp` / `vip_purchased_cdp`）与三层独立许可位：`localRead`（本机看板与阅读器查看）、`localExport`（本机用户显式导出至状态根或受控研究目录）、`modelAllowed`（允许送入模型上下文或外部工具片段摘要，VIP 已购章默认关闭对外全文/长片段外送）。
- **文本证据引用（`TextEvidenceRef`）**：唯一定位一处文本与评论观测的不可变组合键 `{ workUid, chapterId, contentSha256, paraId, paraSha256, chapterIndex, paraIndex, capturedAt }`。

## 输入与前置条件

1. **目标作品已存在**：发起章节目录、正文、评论采集或语料导出前，对应 `workUid` 必须已在 `radar_works` 中登记。
2. **章节采集请求与付费墙前置门禁**：
   - 单次 `collectChapters` 请求必须显式给出 `workUid` 与有界章节范围（单次最多 `50` 章，超出返回 `chapter-range-too-large`）；
   - 请求 `includeVip: true` 仅接受本机用户已确认的 Mode B Chrome CDP 登录会话（外部 Agent / MCP 工具不得仅凭布尔参数自授登录态权限）；
   - **VIP 付费墙与试读残页硬校验严格先于一切正文入库与 `< 300` 字请假条判定**：无论 HTTP 状态码是否为 `200`，只要检测到未订阅遮罩、付费购买提示框、加密锁章壳或试读截断标记，立即将该章正文可见性记为 `unavailable` 并以 `auth-required` 跳过，**严禁将“前 150 字免费试读 + 订阅提示”写入 `body_text` 或误标为 `is_author_note_only`**；任何未能确认 `bodyVisibility === "complete"` 的章节严禁进入训练语料导出。
3. **本机脱敏盐（`salt.key`）与盐代次（`saltGeneration`）**：
   - 位于 `<StateRoot>/radar/salt.key`，首次写入评论时由密码学安全随机数生成 32 字节（权限 `0600`）并分配 `saltGeneration` 标识，永不随语料包导出；
   - 若用户重置或更换了 `salt.key`，`saltGeneration` 递增并写入 `radar.sqlite` 与 `manifest.json`，明确禁止将不同 `saltGeneration` 产出的哈希键当作同一空间直接跨批去重。

## 输出与可观察行为

### 正文保真、零冗余段落索引与细粒度文本特征

1. **原文符号、换行与补充平面字符零篡改。** 写入 `radar_chapters.body_text` 与导出 `chapters.jsonl` 时，原样保留源站解码后的自然段换行及原始引号样式（直角引号「」『』、弯引号“”‘’ 及半角引号），严禁执行引号互转、段首强加缩进或跨自然段合并；仅剥离 HTML 标签、站方防盗水印脚本节点与首尾多余空行。
2. **付费拦截后置的作话物理剥离与请假条识别。** 通过完整性校验的章节中，起点 `authorSay`、晋江 `.readsmall`、刺猬猫 `.author_say` 等独立作话块单独存入 `author_ps_text`（无独立块时为 `null`）；仅在确认章节完整可读，且满足 `body_text` 字符数 `< 300` 并命中请假/感言/通知标题特征（或整章仅有作话无叙事正文）时，将 `is_author_note_only` 置为 `true` 并记录判定依据 `chapter_kind_reason`。
3. **零冗余段落偏移存储、抗改稿 `paraId` 与结构噪声标记。** 每章 `body_text` 按换行拆分为非空自然段写入 `radar_chapter_paragraphs`：
   - **删除冗余 `text` 物理列**：库表仅持久化 0-based `para_index`、抗改稿 `para_id`（`seg_<nativeId>` 或 `p_<paraSha256前12位>_<occurrenceIndex>`）、精确 UTF-16 码元切片区间 `[char_start, char_end)`（切分边界严格对齐 Unicode 码点，绝不切碎 Emoji 或生僻汉字等 UTF-16 代理对）、Unicode 码点长度 `para_char_len` 与 UTF-8 `para_sha256`；一切查询、阅读投影与 `chapters.jsonl` 导出均由同事务读取的 `body_text.slice(char_start, char_end)` 精确还原，物理消除双份全文存储膨胀与数据不一致；
   - **段落结构与噪声特征**：确定性计算引号内字符占比 `dialogue_char_ratio`（范围 `[0, 1]`，保留布尔 `is_dialogue = (dialogue_char_ratio >= 0.3)` 兼容，防止含单个加引号专名或心理短词的叙述段被误判为纯对话段）、系统属性面板段标记 `is_stat_panel`（命中连续 `【键：值】` 或多行属性数值框特征时为 `true`），以及短句/章末求票玩梗标记 `is_short_or_tail_meme`（`para_char_len < 10` 或位于章末最后 2 段内且命中求票/催更/打赏/悬赏特征词时为 `true`，供下游采样器一键过滤非文风高光水评峰）。

### 五部位观测可见性、真零判定、双桶采样与加固脱敏

4. **五部位独立可见性与真零/局部观测严格区分。**
   - 番茄小说与七猫中文网的 `fetchParagraphComments` 固定返回 `skipped`（`app-only-skipped`），段评可见性记为 `unavailable`，**绝不向 `radar_paragraph_comment_stats` 写入全 0 伪统计行**；晋江文学城段评可见性记为 `unavailable`（`platform-chapter-centric`），独立采集章评与书评；
   - **真零补齐条件**：仅当确认该章段评功能开放且已完整枚举全章所有自然段的段评计数（`paraCountsVisibility === "complete"`，含站方协议明确保证“返回映射中缺省段号即计数为 0”）时，才为无评论段落补入真实 `comment_count = 0`，并在全章 `0 .. N-1` 自然段上计算归一化指标：
     - `comments_per_100_chars`：`round((comment_count / max(1, para_char_len)) * 100, 4)`（同时保留 `para_char_len` 与原始 `comment_count`）；
     - `chapter_para_percentile`：经验累计分布值 `[0, 1]`（全章均为 `0` 或全章各段计数完全相等时统一置 `0`，不标伪峰值）；
     - `chapter_median_ratio`：`round(comment_count / max(1, median), 4)`（当 `median === 0` 时置 `median_baseline_zero: true`，界面与工具须表述为“基线为 0，按 1 计”，不称“比中位数高 N 倍”）；
     - `chapter_mean_ratio`：`round((comment_count + 1) / (chapter_mean_comments + 1), 4)`；
   - **局部可见降级**：若仅获取到部分热评段落计数（`paraCountsVisibility === "partial"`，如全章 100 段仅见 3 段气泡数），只存储已观测段落的原始 `comment_count` 及覆盖率（`observed_paras / total_paras`），整章分位、中位倍率与平滑均值比一律置 `null`；整段全量总赞不可见时只存明确命名的样本赞 `top1_likes`、`top3_likes_sum`，`total_likes` 置 `null`（严禁拿 Top 样本点赞之和冒充全量总赞），并标明段评计数是否包含楼内回复（`count_includes_replies: boolean | null`）。
5. **双桶代表性采样、“高回复·待辨争议”硬门槛与书评原量程。**
   - 每段明细评论按稳定去重规则采样：保留按点赞降序前 `10` 条高赞评（`sample_bucket = "top_liked"`，同赞按平台原序与评论哈希确定性排定），另额外保留至多 `3` 条**未进入 `top_liked` 前 10 且 `reply_count >= 3`** 的高回复互动评（`sample_bucket = "high_reply_controversial"`，统一定性展示为**「高回复·待辨争议」**，不满足 `reply_count >= 3` 时不填充该桶，且无平台明示差评标签时绝不自动判为负面情绪）；仅能读取平台精选评时标记 `source_scope: "platform_featured"`，不冒充全站全量 Top；
   - 章评与整书书评各自设置明确单次采样上限与采样桶（如热门精选、最新、各星级分层），严格区分作者本人回复（`has_author_reply`）与读者正文提及“作者”；
   - 整书书评保留**原始打分数值 `rating_raw` 与平台量程 `rating_scale`**（如 `5` 星制或 `10` 分制，不静默混算）、情绪分桶及来源 `sentiment_source`（仅在平台自带好评/中评/差评标签时记 `"platform_tag"`，无明示时 `sentiment_bucket` 留 `null`）、以及 `reader_progress_chapters`（仅在平台明示“已读至第 N 章”时填入整数，阅读小时数不折算为章节数，且定性为“写评时已读进度”而非“弃坑章”）。
6. **加固版入库级零 PII 清洗与公开作者署名保护。** 任何段评、章评、书评落入 `radar_comments` 前必须经确定性 `redactComment` 纯函数清洗（记录 `redaction_rule_version`）：
   - 数据库、内存 DTO、运行时诊断、任务详情与导出预览中**严禁设立或输出读者昵称、读者 UID、头像 URL、IP 属地、设备信息及秒级时间戳**；作品本身的公开作者笔名（`author_raw`）属于作品公开署名元数据，不按读者 PII 删改；
   - 评论去重键按唯一作用域计算：`HMAC-SHA256(salt, platform + ":" + workUid + ":" + targetKind + ":" + (chapterId ?? "") + ":" + rawCommentId)` 前 24 位小写十六进制（源站无稳定 `rawCommentId` 时按规范化文本加日期桶派生并标 `dedup_certainty: "approx"`）；
   - 评论正文按先联系方式后提及引用的固定顺序脱敏：
     1. 电子邮箱、带 `QQ / 微信 / vx / v信 / 微` 前缀的联系号码，以及网文谐音书友群号 `(?:群|裙|羊群|企鹅|扣扣)[^\d\n]{0,6}\d{6,11}` 统一替换为 `[已脱敏]`；
     2. 中国大陆 11 位手机号严格限定非数字词边界 `(?:^|(?<!\d))1[3-9]\d{9}(?!\d)` 替换为 `[已脱敏]`，邮箱、带前缀的社交账号与书友群号同样替换；匹配在 NFKC 归一后的文本上进行，全角写法同样命中。独立出现的 11 位手机号形状数字即使是小说里的数值也会被替换（宁可误伤，不放过真实号码）；
     3. 无 `@` 回复与引用前缀 `(?:回复|引用)\s*[^\s:：@]{1,20}\s*[:：]` 统一替换为 `回复 @读者：`；
     4. `@<非空白昵称>`（至多 24 个字符，直至空白或标点）统一替换为 `@读者`；
   - 发表时间截断为天级桶 `YYYY-MM-DD`（缺失或无法解析时为 `null`）；当评论结构损坏或无法安全解析文本时丢弃文本仅保留统计计数。

### 加固冻结的 `nb-stylelab-corpus-v1` 语料导出与三层权限护栏

7. **四表分拆 JSONL + `manifest.json` 确定性契约（`nb-stylelab-corpus-v1`）。** `exportStyleLabCorpus` 在 SQLite 只读快照事务中原子产出 5 个 UTF-8（LF 换行、无 BOM）文件，**四张 JSONL 表每一行均统一强制携带 `work_uid`、`platform`、`platform_work_id`、`canonical_work_id` 与 `captured_at`**：
   - `works.jsonl`：按 `work_uid` 升序输出入选作品，含 `title`、`former_titles[]`、`author_raw`、`author_norm`、`platform_author_id`（未知为 `null`，严禁将空署名合并为同一分组）、`canonical_link_basis`（供下游按已确认的「母书 + 作者连通组」严格隔离切分训练/评测集并执行跨组正文重复检查）、原生分类与带来源标记的 `tags[]`、带映射版本的 `stylelab_domain`、公开指标 `primary_metric_key` / `primary_metric_value` / `metrics`（不写死特定平台专属列）、带固定起止窗口与 `slice_id` / `covered_depth` 的 `rank_snapshots[]`、`rights_scope: "private_local_research"`、`allow_open_release: false`；
   - `chapters.jsonl`：按 `(work_uid, chapter_index, chapter_id)` 升序**仅输出确认完整（`body_visibility === "complete"`）且拥有 `localExport` 权限的章节**，含卷名、标题、`is_vip`、`access_tier`、`published_at`、`is_author_note_only`、`chapter_kind_reason`、`author_note_separation`、`body_text`、`author_ps_text`、由 `body_text.slice(char_start, char_end)` 还原的 `paragraphs[]`（含 `para_index`、`para_id`、`char_start`、`char_end`、`para_char_len`、`text`、`para_sha256`、`dialogue_char_ratio`、`is_dialogue`、`is_stat_panel`、`is_short_or_tail_meme`）、章评可见性/总数/样本数与 `top_chapter_comments[]`、`content_sha256`；
   - `para_comments.jsonl`：按 `(work_uid, chapter_id, para_index)` 升序**锁死导出已采段评且确认完整枚举章节的全量自然段**（`0 .. N-1`，必须包含 `comment_count = 0` 的真零负样本段与同章普通对照段，绝不只导有评论行），每行携带章节 `content_sha256`、`para_id`、`para_sha256`、可见性与 `count_includes_replies`、原始与归一化热度（含 `chapter_median_ratio`、`median_baseline_zero`、`chapter_mean_ratio`、`is_short_or_tail_meme`；未知总赞为 `null`）及带 `sample_bucket` 与桶内稳定序号 `bucket_rank` 的脱敏 `top_comments[]`；
   - `book_reviews.jsonl`：按 `(work_uid, review_id_hash)` 升序输出脱敏书评，含 `rating_raw`、`rating_scale`、`sentiment_bucket`、`sentiment_source`、`reader_progress_chapters`、`sample_bucket`、`sort_entry`、`text_redacted`、`created_at_bucket`；
   - `manifest.json`：记录 `schema_version: "nb-stylelab-corpus-v1"`、`para_scope: "full_chapter_paragraphs"`、`exported_at`、选择过滤条件、引用榜单 `slice_ids[]`、采样策略与脱敏规则版本、`salt_generation`、跳过与排除原因统计（如锁章未采、局部可见排除、权限排除计数）、分部位覆盖率、`rights_scope: "private_local_research"`、`allow_open_release: false`、`redaction_applied: true`、`row_counts` 与四个 `.jsonl` 各自的精确 `sha256`；所有数组与同票并列项采用确定性次键排序，**对同一只读数据库切片重复导出时，四个 `.jsonl` 文件逐字节 100% 一致**。
8. **三层权限裁剪、同源导出预演与真实 Git 忽略护栏。**
   - 任何文本、结构化返回值、导出预览、模型请求记录或会话大结果产物（`sessions://.../artifacts/`）生成前，必须统一经过 `ContentUsageScope` 投影检查：仅具 `localRead` 的受限章节不得进入对外模型工具原文输出；
   - `previewStyleLabCorpus` 与 `exportStyleLabCorpus` 共用同一只读查询与投影管线，预先返回入选书章数、受限/未完整排除计数、分部位缺口、目标位置及可选首行脱敏结构样例；
   - 默认导出目录为 `<StateRoot>/radar/exports/<exportId>/`。**外部 Agent 与 MCP 工具调用严禁指定自定义 `outDir`**（传自定义路径直接以 `export-path-disallowed-for-external` 拒绝，且仅返回 `exportId` 与清单摘要，不回显本机绝对路径）；本机用户界面或本地 CLI 指定自定义 `outDir` 时，该目录只当父目录用，语料包总是写到它下面的 `<exportId>/`，目标只能不存在、为空或只装着本格式的语料包，目录里已有的其他文件不改动；先对最近已存在祖先目录执行 `realpath` 规范化消除符号链接跳转，**硬性拒绝任何作品 `.nbook/` 目录**；若规范化路径落在任何 Git 工作树内，必须执行真实 Git 忽略规则核验（如 `git check-ignore` 或等价完整规则求值）**确认该实际路径已被 Git 忽略**（严禁仅凭目录名包含 `.local` 放行），未被忽略或无法判明时一律以 `unsafe-export-path` 拒绝且零文件落盘。

### 重采改稿一致性与生态安全桥接不变量

9. **章节重采改稿一致性与评论重锚/脱离。** 重新采集同一 `(work_uid, chapter_id)` 时，在单一写事务内比对新旧 `content_sha256`：
   - 正文未变时仅幂等刷新评论计数与采样热评；
   - 正文发生改稿（`content_sha256` 改变，如章首新增段落、删改句子或重复短句位移）时，原子重建新段落偏移表，仅在原生段 ID 与 `para_sha256`（或无原生 ID 时唯一无歧义的 `para_sha256`）精确匹配时将既有段评锚定至新位置；遇到重复短句歧义、原生 ID 重排失配或段落文本已改写的旧段评及历史 `TextEvidenceRef`，一律标记版本脱离（`stale-revision`）归档或重采新评，**严禁按旧 `para_index` 序号硬贴到新段落上造成张冠李戴**；已落盘的历史 `exports/` 语料包保持不可变。
10. **面向 `nb-reader` 的服务端 HTML 实体转义投影。** `@notnotype/nb-radar` 提供统一服务端纯函数 `projectChapterToReaderBlocks(chapter, paragraphs)`，产出符合 [`nb-reader`](../../../packages/nb-reader/src/source.ts) `ReaderBlock[]` 契约的块序列：
    - 对源站不可信正文切片与 `author_ps_text` **强制执行完整 HTML 实体转义**（`&`、`<`、`>`、`"`、`'`），从服务端源头封死阅读器 `v-html` 渲染 XSS 注入；
    - 叙事正文段投影为 `blockType: "paragraph"`、`paragraphKey: paraId`（仅在该章段评可见性非 `unavailable` 时 `commentable: true`）；非空 `author_ps_text` 投影为章末独立的 `blockType: "author-note"`、`paragraphKey: null`、`commentable: false` 块，绝不为作话伪造段评气泡。
11. **面向 `nb-story` 剧情图谱拆书的连续前缀与段号偏移不变量。** `@notnotype/nb-radar` 定义向 [`story.ingest`](../story/ingest.md) 交付文本的桥接不变量：
    - 稳定图谱书 ID 派生格式固定为 `radar_${platform}_${platformWorkId}`；
    - 桥接投影自动跳过 `is_author_note_only = true` 的纯请假/感言单章，并对不满足 `story.ingest` 标题正则的章节标题（如 `"1. 初见"`、`"001 上交国家"` 或无序号词组标题）自动规范化冠以 `第${chapterIndex}章 ` 标准标题行；
    - **连续前缀守卫**：仅当已采集且 `body_visibility === "complete"`（并具 `modelAllowed` 权限）的叙事章从第 1 章起构成无断档连续前缀时，才允许进入 `nb-story` 整书可追加（`append`）抽取管线；离散跳章样本（如仅采第 1、2、38 章）仅允许作为单次独立研究片段预览，严禁直接拼接冒充连续第 1..3 章导致后续补采触发 `ingest_text_changed` 永久锁死；
    - 固定跨包段落对齐偏移常量 `storyBlockParagraphOffset = +1`（`nb-story` 将章标题行计为第 1 段，Radar `para_index` 为不含章标题的 0-based 正文段号，反向定位时同时核对 `contentSha256` 与 `paraId`），且 `author_ps_text` 与读者评论绝不拼入拆书正文充当剧情事实。

## 状态与转换

- **章节语料状态**：
  - `toc_only`（仅目录元数据，`body_visibility = "uncollected"`）→ 显式采样通过完整性校验 → `body_complete`（`body_text` 非空，同步生成零冗余偏移表 `radar_chapter_paragraphs`）；
  - 显式采样命中付费墙或未登录拦截 → 保持 `body_text IS NULL`，`body_visibility = "unavailable"`，返回 `auth-required`；
  - 同一章节改稿重采 → 同事务原子替换 `body_text`、`content_sha256` 与段落偏移表，唯一匹配段续挂、歧义或改写段评标 `stale-revision` 隔离。
- **时序与寿命（交互合同）**：
  - `exportStyleLabCorpus` 在只读快照事务中读取四表并写入同盘临时目录 `.tmp-<id>`，完成全部 JSONL 写入、行数核对与 SHA-256 计算生成 `manifest.json` 后原子改名就位；导出中途取消、异常或空间不足时立即在 `finally` 中清理 `.tmp-<id>`，目标路径不留任何半成品；与存储清理并发时读同一事务快照或明确返回冲突失败。

## 副作用与数据

- 正文、零冗余段落偏移与脱敏评论持久化在 `<StateRoot>/radar/radar.sqlite` 的 `radar_chapters`、`radar_chapter_paragraphs`（无 `text` 列）、`radar_paragraph_comment_stats`、`radar_comments` 四张表；本机盐保存在 `<StateRoot>/radar/salt.key`（`0600`）。
- 单章 `body_text` 硬上限 `512 KiB`（防异常死循环页面撑爆数据库），单条脱敏评论 `text_redacted` 硬上限 `2,000` 个码点。

## 失败与恢复

| # | 失败码 | 含义 | 调用方恢复动作 |
|---|---|---|---|
| 1 | `work-not-found` | 目标 `workUid` 尚未在 `radar_works` 中登记 | 先采榜单或调详情登记作品 |
| 2 | `chapter-range-too-large` | 单次请求采集超过 50 章硬上限 | 缩小为有界范围（如开篇前 3 章）分批采样 |
| 3 | `auth-required` | VIP 章节、锁章残页或需登录评论缺少有效阅读权限的本机 Chrome CDP 会话 | 在专用扫榜 Chrome 登录并确认已购买该章后重试 |
| 4 | `incomplete-chapter-excluded` | 目标章节为试读残页、含未映射反爬私用区码点或未确认完整 | 修复字体/权限后重采；未完整章节禁止导出入语料包 |
| 5 | `unsafe-export-path` | 自定义导出路径落在作品 `.nbook/` 内，或位于 Git 工作树内且未被 Git 实际忽略 | 改用默认 `<StateRoot>/radar/exports/`、仓库外目录或已被 `.gitignore` 忽略的实际路径 |
| 6 | `export-path-disallowed-for-external` | 外部 Agent 或 MCP 调用尝试传入自定义磁盘导出路径 `outDir` | 移除 `outDir` 参数，统一使用默认状态根导出目录 |
| 7 | `content-too-large` | 单章提取正文超过 `512 KiB` 安全上限 | 标记异常章节并核查源站 DOM 提取边界 |
| 8 | `stale-revision` | 引用的 `TextEvidenceRef` 对应章节已改稿重采且原段落无法唯一匹配 | 按最新章节 `contentSha256` 重新读取段落上下文 |

## 边界与兼容

- **公开接口**：`@notnotype/nb-radar` 的 `splitChapterParagraphs`、`computeParagraphCommentStats`、`redactCommentText`、`hashCommentIdentity`、`previewStyleLabCorpus`、`exportStyleLabCorpus`、`projectChapterToReaderBlocks`、`prepareStoryIngestBridge`，以及 `@notnotype/nb-radar/contracts` 中的 `StyleLabManifestSchema`、四表行 Schema（`schema_version: "nb-stylelab-corpus-v1"`）与 `TextEvidenceRefSchema`。
- **跨仓兼容承诺**：`nb-stylelab-corpus-v1` 的四表统一主键（含 `work_uid`、`canonical_work_id`、`captured_at`）、`para_scope: "full_chapter_paragraphs"` 全量自然段正负样本约定、引号零改写与 `author_ps_text` 分离规则构成与 `neurobook-style-lab` 的稳定跨仓库数据契约；未来任何破坏性字段语义变更必须升版为 `nb-stylelab-corpus-v2`。

## 验收与 Smoke

1. **原文引号与非 BMP 字符保真、付费残页前置拦截、零冗余切片还原与抗改稿 `paraId`。**
   - 输入含直角引号「」、弯引号“”、Emoji/补充平面生僻汉字及独立 `authorSay` 作话的完整章节：断言 `radar_chapter_paragraphs` 表无 `text` 列，每段 `body_text.slice(char_start, char_end)` 与原段落逐字相等且无半个代理对乱码，`author_ps_text` 独立不混入 `body_text`；
   - 输入一段 HTTP `200` 但仅含 120 字免费试读加“订阅本章继续阅读”DOM 遮罩的 VIP 残页：断言直接以 `auth-required` 拦截，绝不写入 `body_text`、更不误判为 `< 300` 字 `is_author_note_only` 请假条。
2. **五部位可见性区分、真零负样本、平滑均值比与“高回复·待辨争议”硬门槛。**
   - 番茄/七猫章节段评采集返回 `app-only-skipped`（可见性 `unavailable`），断言 `radar_paragraph_comment_stats` 零伪造行；局部可见（100 段仅见 3 段）时整章倍率与分位置 `null`；
   - 完整枚举章（12 段：前 9 段 0 评、第 10 段 2 评、第 11 段叙事爆点 80 评、第 12 段章末“求月票！”60 评，且第 11 段含 10 条高赞评、1 条 `0 赞 0 回复` 尾评与 1 条 `1 赞 8 回复` 争议评）：断言 `para_comments.jsonl` 完整导出全部 12 行（含 9 行真零负样本），第 12 段标记 `is_short_or_tail_meme: true`，第 11 段 `chapter_median_ratio`（带 `median_baseline_zero: true`）与平滑 `chapter_mean_ratio` 均精确算出，`high_reply_controversial` 桶仅收录 `reply_count >= 3` 的 `1 赞 8 回复` 项而绝不收录 `0 赞 0 回复` 项。
3. **加固零 PII 脱敏与同一切片逐字节幂等重导。** 输入含真实读者信息、`@张三`、`回复 李四：`、`企鹅裙：87654321`、手机号 `13812345678`、正文战力讨论 `战力飙到 138000000000`、公开作者笔名 `辰东` 及秒级时间戳的评论与书评（五星制与十分制各一例）：
   - 数据库、诊断日志与导出四表全文搜索不到 `张三`、`李四`、`87654321`、`13812345678` 与秒级时间，`回复 李四：` 变为 `回复 @读者：`，**小说战力数值 `13800000000` 与公开作者署名 `辰东` 毫发无损**，书评保留各自 `rating_raw` 与 `rating_scale`；
   - 对同一只读数据库切片连续两次调用 `exportStyleLabCorpus` 到两个目录，断言四个 `.jsonl` 文件的 SHA-256 逐字节 100% 相同且与 `manifest.json` 完全一致。
4. **真实 Git 忽略校验、符号链接防逃逸与外部工具路径封锁。** 构造一个临时 Git 仓库：创建**未被 `.gitignore` 忽略但取名为 `.local/` 的目录**、指向仓库 `.nbook/` 的符号链接目录，以及真正写入 `.gitignore` 的忽略目录：断言前两者及外部工具传入 `outDir` 均被精准拒绝（`unsafe-export-path` / `export-path-disallowed-for-external`）且零残留文件，仅真正被 Git 忽略的本机目录与默认 `<StateRoot>/radar/exports/` 允许导出。
5. **改稿防评论串段、`nb-reader` XSS 转义与 `nb-story` 离散章守卫。**
   - 原章节前插一段新引言并修改第 3 段后重采：未改动段落按抗改稿 `para_id` + `para_sha256` 准确续挂原热评，已改写段落与重复短句歧义段的旧引用返回 `stale-revision` 而不串挂到相邻段；
   - 向章节正文与作话注入 `<img src=x onerror=alert(1)>` 恶意字符串，调用 `projectChapterToReaderBlocks` 断言输出 `renderedHtml` 已被完整实体转义且作话块 `commentable === false`；
   - 对仅跳采了第 1、2、38 章（或含 `"001 开局"` 非标标题与第 2 章请假条）的作品调用 `prepareStoryIngestBridge`：连续前缀（第 1 章 + 跳过第 2 章请假条 + 第 3 章）自动补齐标准 `第X章` 标题并给出 `+1` 段偏移映射，而含第 3..37 章缺口的离散样本被拦截禁止冒充连续整书追加。

Smoke：`bun run --cwd packages/nb-radar test`。

## 实现合同

- 公开入口：`@notnotype/nb-radar` 的 `splitChapterParagraphs`、`buildAntirevisionParaId`、`detectPaywallOrTruncatedPreview`、`redactReaderText`、`hashCommentIdentity`、`exportStyleLabCorpus`、`projectChapterToReaderBlocks`、`prepareStoryIngestBridge`；`@notnotype/nb-radar/contracts` 的 `mapPlatformCategoryToGenesisContractV1`、五部位可见性枚举与 `nb-stylelab-corpus-v1` 导出契约类型。
- 依赖方向：纯文本切段、脱敏、导出校验与阅读/拆书桥接均收敛在 `@notnotype/nb-radar` 内，不直接依赖 `@notnotype/nb-reader`、`@notnotype/nb-story` 或 Vue/DOM 运行时，由宿主插件按需投影衔接。
- 内部不变量：
  - 章节解析必须先通过付费墙/试读残页硬拦截（拒绝将订阅提示残文入库为完整正文），再将独立 `author_ps_text` 物理剥离，最后对纯作话无正文单章判定 `is_author_note_only`。
  - `radar_chapter_paragraphs` 不存储冗余段落文本列，仅存基于 `body_text` UTF-16 码元的 `(char_start, char_end)` 切片区间、抗改稿 `para_id`（`p_<sha256前12位>_<occurrenceIndex>`）、`para_sha256` 与结构特征；重采改稿后按版本哈希核验防止旧评串段。
  - 所有评论与书评在入库前即以本机 `salt.key` 完成 HMAC-SHA256 截断哈希、回复用户名抹除、联系方式清洗与日期按天粗化，SQLite 库内零读者明文身份落盘。
  - `exportStyleLabCorpus` 锁死输出已采章全量自然段（`para_scope: "full_chapter_paragraphs"`，含零评负样本与平滑突刺比），同库同参重导四份 JSONL 逐字节一致，且自定义导出目录必须通过真实路径规范化、非作品 `.nbook/` 校验与 `git check-ignore` 忽略核验。
  - `projectChapterToReaderBlocks` 对所有章节正文与独立作话强制执行 HTML 实体转义（且作话块 `commentable: false`），`prepareStoryIngestBridge` 对含中间缺章的离散样本拒绝冒充连续整书追加。

## 证据

- 批准依据：[AI 扫榜系统（Phase 1）提案](../../proposals/ai-rank-radar-data-layer.md)（2026-12-26 接受）；双顾问实装前全链路审查（P0/P1 与四项减法）由开发者于 2026-12-26 拍板全量采纳
- 实现入口：[`paragraphs.ts`](../../../packages/nb-radar/src/corpus/paragraphs.ts)、[`redaction.ts`](../../../packages/nb-radar/src/corpus/redaction.ts)、[`stylelab-export.ts`](../../../packages/nb-radar/src/corpus/stylelab-export.ts)、[`bridges.ts`](../../../packages/nb-radar/src/corpus/bridges.ts)、[`genesis-mapping.ts`](../../../packages/nb-radar/src/contracts/genesis-mapping.ts)、[`bun-sqlite/index.ts`](../../../packages/nb-radar/src/bun-sqlite/index.ts)。
- 合同测试：[`v2-acceptance.test.ts`](../../../packages/nb-radar/src/v2-acceptance.test.ts)、[`corpus-and-sqlite.test.ts`](../../../packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts)、[`radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)。
- Smoke：[`v2-acceptance.test.ts`](../../../packages/nb-radar/src/v2-acceptance.test.ts)。
