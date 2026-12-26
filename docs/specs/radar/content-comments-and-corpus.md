---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: radar.corpus
owners:
  - nb-radar
  - nbook.radar
---

# 扫榜情报：一等章节正文、三级评论契约与 StyleLab 语料导出

## 目标与非目标

将网文作品的「章节正文分段（严格剥离作者的话）↔ 段落级评论热度与章内归一化突刺信号 ↔ 章节评论 ↔ 整书书评」定义为统一的一等结构化数据合同，在本地入库阶段即执行零个人身份信息（Zero-PII）加盐哈希与文本脱敏，并支持一键幂等导出符合 `nb-stylelab-corpus-v1` 规范的四表 JSONL + `manifest.json` 语料包，同时服务后续沉浸阅读景、剧情图谱拆书以及 `neurobook-style-lab` 的高光段落挖掘与文风评测流水线。

不承诺：

- 官方不内置任何第三方盗版正文源，也不破解平台 VIP 付费章节鉴权；VIP 章节与需登录评论仅在用户本机自有 Chrome CDP 已登录且拥有合法阅读权限时按需拉取。
- 不在定时后台扫榜任务中静默全量抓取章节正文或评论；正文与评论采集只能由用户或授权工具对指定作品与受限章节范围显式触发。
- 不在采集层或导出包中猜测、硬编码或伪造 StyleLab `contract-v1` 的细粒度文风与节奏控标（均交由下游 Tagger 派生）。
- 不支持将导出语料包直接写入未受忽略保护的 Git 工作树，也不提供自动上传语料至公网的能力。

## 术语与参与者

- **正文与作话分离（`bodyText` vs `authorPsText`）**：`bodyText` 仅包含小说叙事正文文本；平台 DOM 或接口独立区分的「作者的话 / 作者有话说 / 作品感言」单独存入 `authorPsText`，绝不混入 `bodyText`。
- **纯感言/请假章（`isAuthorNoteOnly`）**：非叙事性的请假条、上架感言、更新通知或完结致谢单章标记（布尔），供拆书与文风训练流水线一键剔除。
- **段落锚点（`paraIndex` / `paraId`）**：`bodyText` 按换行切分出的非空自然段序列，0-based 连续编号为 `paraIndex`，携带平台原生段标识（如起点 `data-segid`、刺猬猫段落 ID）或确定性哈希锚点 `p_<paraIndex>_<paraSha256前8位>`，与阅读器 [`ReaderBlock.paragraphKey`](../../../packages/nb-reader/src/source.ts) 结构对齐。
- **章内中位数突刺倍率（`chapterMedianRatio`）**：某段评论数除以本章全部段落评论数中位数（分母至少取 `1`），用于消除不同作品、不同章节之间的基础流量落差，直接定位单章内引爆读者互动的高光段落。
- **入库级零 PII 脱敏（Zero-PII Redaction）**：在内存解析阶段丢弃读者昵称、UID、头像、IP 与秒级时间戳，仅保留本机随机盐计算的 HMAC 截断摘要、精确到天的日期桶 `YYYY-MM-DD`，以及擦除了 `@昵称` 与联系方式后的评论正文 `textRedacted`。

## 输入与前置条件

1. **目标作品已存在**：调用正文、评论采集或语料导出前，对应 `workUid` 必须已在 `radar_works` 中登记。
2. **章节采集请求边界**：
   - 单次 `collectChapters` 请求必须显式给出 `workUid` 与有界章节选择范围（单次调用最多 `50` 章，超出返回 `chapter-range-too-large`）；
   - 请求 `includeVip: true` 时必须具备已就绪的 Mode B Chrome CDP 会话；未登录或未购买导致页面停在订阅拦截框时，该章标记 `auth_required` 跳过，绝不把试读残段加付费购买提示语当作完整章节入库。
3. **本机脱敏盐（`salt.key`）**：位于 `<StateRoot>/radar/salt.key`，首次启动语料写入时由密码学安全随机数生成 32 字节（文件权限 `0600`），本机跨批次持久复用以保证同一条评论跨次采样幂等去重，且永不随语料包导出。

## 输出与可观察行为

### 正文忠实保真与段落切分

1. **原文符号与分段零篡改。** 写入 `radar_chapters.body_text` 与 `chapters.jsonl` 时，必须原样保留源站解码后的自然段换行及原始引号样式（直角引号「」『』或弯引号“”‘’），严禁执行引号样式互转、段首强加缩进或跨自然段合并；仅剥离 HTML 标签、站方防盗水印脚本节点与首尾多余空行。
2. **作者的话物理剥离与请假条标记。** 起点 `authorSay`、晋江 `.readsmall`（作者有话说）、刺猬猫 `.author_say` 等独立作话区域一律单独写入 `author_ps_text`（无作话为 `null`）。当章节正文字数 `< 300` 且标题命中请假/感言/通知特征词（或整章仅有作话无正文）时，自动将 `is_author_note_only` 置为 `true`。
3. **确定性段落索引与对话判定。** 每章 `body_text` 按换行拆分为 `paragraphs[]` 写入 `radar_chapter_paragraphs`：计算精确的 UTF-16 码元偏移 `[char_start, char_end)`、`para_char_len`、UTF-8 `para_sha256` 以及 `is_dialogue`（段内含成对中文或英文对话引号 `“...”` / `「...」` / `『...』` 时为 `true`）；满足 `body_text.slice(char_start, char_end) === text` 精确切片不变量。

### 三级评论采集、章内归一化信号与零 PII 脱敏

4. **章内归一化段评热度计算。** 对一章采集到段落互动计数后，统计该章所有自然段（`0 .. N-1`，无评论段落计 `0`）的评论数分布，写入 `radar_paragraph_comment_stats`：
   - 原始热度：`comment_count`、`total_likes`、`top1_likes`、`top3_likes_sum`、`reply_count_sum`、`has_author_reply`；
   - `comments_per_100_chars`：`round((comment_count / max(1, para_char_len)) * 100, 4)`；
   - `chapter_para_percentile`：该段评论数在本章全部段落中的经验分位值（范围 `[0, 1]`，全章均为 0 时取 `0`）；
   - `chapter_median_ratio`：`round(comment_count / max(1, median(本章全部段落 comment_count)), 4)`。
5. **双桶代表性热评采样。** 单段或单章明细评论不无上限全量囤积：每段默认保留按点赞降序前 `10` 条高赞热评（`sample_bucket = "top_liked"`），另额外保留至多 `3` 条未进入高赞前 10 但回复数最高的争议互动评（`sample_bucket = "high_reply_controversial"`）；整书书评额外提取读者打分 `rating`、情感分桶 `sentiment_bucket` 与写评时平台展示的已读章数 `reader_progress_chapters`（缺失时为 `null`）。
6. **入库级零 PII 强制清洗。** 任何评论（段评、章评、书评）在落入 `radar_comments` 前必须通过 `redactComment` 纯函数管线：
   - 评论唯一键替换为 `HMAC-SHA256(salt, platform + ":" + rawCommentId)` 前 24 位小写十六进制；数据库与内存返回结构中均不设立评论者用户名、UID、头像或 IP 字段；
   - 正文中的 `@<非空白昵称>`（至多 24 个字符，直到空白或标点）统一替换为 `@读者`；
   - 正文中的邮箱地址、11 位手机号及显式带 `QQ/微信/vx/v信` 前缀的联系号码统一掩码替换为 `[已脱敏]`；
   - 发表时间截断为天级桶 `YYYY-MM-DD`（无法解析日期时为 `null`）。

### StyleLab 语料包导出（`nb-stylelab-corpus-v1`）

7. **四表分拆 JSONL + `manifest.json` 导出结构。** `exportStyleLabCorpus` 在目标导出目录原子生成 5 个 UTF-8（LF 换行、无 BOM）文件：
   - `works.jsonl`：按 `(platform, platform_work_id)` 升序输出匹配作品，含 `canonical_work_id`、`author_raw`、`author_norm`、原生分类与 `tags[]`、可选 `stylelab_domain`、公开指标、`rank_snapshots[]`、`rights_scope: "private_local_research"`、`allow_open_release: false`；
   - `chapters.jsonl`：按 `(platform, platform_work_id, chapter_index)` 升序输出已采集正文的章节，含 `body_text`、`author_ps_text`、`is_author_note_only`、`paragraphs[]`、`top_chapter_comments[]`、`content_sha256`；
   - `para_comments.jsonl`：按 `(platform, platform_work_id, chapter_id, para_index)` 升序输出段落原始热度、章内归一化热度与脱敏 `top_comments[]`；
   - `book_reviews.jsonl`：按 `(platform, platform_work_id, review_id_hash)` 升序输出脱敏书评及 `reader_progress_chapters`；
   - `manifest.json`：记录 `schema_version: "nb-stylelab-corpus-v1"`、`exported_at`、`rights_scope: "private_local_research"`、`allow_open_release: false`、`redaction_applied: true`、`row_counts` 与四个 JSONL 文件各自的精确 `sha256`。
8. **防误入 Git 仓库物理护栏。** 默认导出目录位于 `<StateRoot>/radar/exports/<exportId>/`。调用方显式指定自定义 `outDir` 时，导出器向上遍历祖先目录探测 `.git`：若目标路径位于某个 Git 仓库工作树内（且不在被忽略的 `.local/` 下），导出器立即以 `unsafe-export-path` 拒绝写入任何文件。

## 状态与转换

- **章节内容状态**：仅目录（`body_text IS NULL`）→ 已采正文（`body_text IS NOT NULL`，同步建立 `radar_chapter_paragraphs`）；重新采集同一章时，若 `content_sha256` 发生变化，在同一写事务内级联替换该章段落与段评统计行，杜绝残留旧段落索引造成错位。
- **时序与寿命**：
  - `exportStyleLabCorpus` 在 SQLite 只读快照事务中读取四表并先写入临时目录 `.tmp-<id>`，校验四个 JSONL 的 SHA-256 与行数写入 `manifest.json` 后原子改名就位；中途失败自动清理 `.tmp-<id>`，目标目录不留半成品。

## 副作用与数据

- 正文与评论数据存储在 `<StateRoot>/radar/radar.sqlite` 的 `radar_chapters`、`radar_chapter_paragraphs`、`radar_paragraph_comment_stats`、`radar_comments` 四张表；本机盐保存在 `<StateRoot>/radar/salt.key`。
- 单章 `body_text` 硬上限 `512 KiB`（约 17 万汉字，防异常页面死循环拼接撑爆库），单条脱敏评论 `text_redacted` 硬上限 `2,000` 个码点。

## 失败与恢复

| # | 失败码 | 含义 | 调用方恢复动作 |
|---|---|---|---|
| 1 | `work-not-found` | 目标 `workUid` 尚未在 `radar_works` 中登记 | 先采榜单或调 `fetchBookDetail` 登记作品 |
| 2 | `chapter-range-too-large` | 单次请求采集超过 50 章上限 | 分批指定关键章节范围（如前 10 章） |
| 3 | `auth-required` | VIP 章节或受限评论需要已登录且有阅读权限的 Chrome CDP 会话 | 在专用 Chrome 登录并确认已购买该章后重试 |
| 4 | `unsafe-export-path` | 自定义导出路径落在 Git 仓库工作树内（非 `.local/`） | 改用默认 `<StateRoot>/radar/exports/` 或仓库外独立数据目录 |
| 5 | `content-too-large` | 单章提取正文超过 `512 KiB` 安全上限 | 标记异常章节并检查站点 DOM 解析规则 |

## 边界与兼容

- **公开接口**：`@notnotype/nb-radar` 的 `splitChapterParagraphs`、`computeParagraphCommentStats`、`redactCommentText`、`hashCommentIdentity`、`exportStyleLabCorpus`，以及 `@notnotype/nb-radar/contracts` 中的 `StyleLabManifestSchema` 与四表行 Schema（`schema_version: "nb-stylelab-corpus-v1"`）。
- **版本承诺**：`nb-stylelab-corpus-v1` 的四表必需字段、引号零改写与 `author_ps_text` 分离规则构成与 `neurobook-style-lab` 的跨仓库稳定数据契约；新增不兼容字段变化须升级为 `v2`。

## 验收与 Smoke

1. **正文引号保真、作话分离与精确偏移不变量。** 输入同时包含直角引号「」、弯引号“”、多段对话及独立 `authorSay` 作话的章节样本：入库与导出的 `body_text` 引号与换行逐字未变、`author_ps_text` 独立不混入 `body_text`，每段的 `body_text.slice(char_start, char_end)` 与 `paragraphs[i].text` 完全相等；纯请假短章自动标记 `is_author_note_only: true`。
2. **章内归一化突刺倍率与双桶采样。** 构造一章 11 段（前 10 段各 2 条评论，第 11 段爆点 80 条评论且含高赞评与高回复低赞争议评）：断言第 11 段 `chapter_median_ratio` 为 `40`、`chapter_para_percentile` 居首，`top_comments` 同时覆盖高赞 Top 项与高回复争议项。
3. **零 PII 脱敏与幂等导出校验。** 输入含真实读者昵称、`@张三丰`、手机号 `13812345678`、邮箱与精确秒级时间的段评和书评：数据库与导出的四个 `.jsonl` 全文搜索不到原昵称、手机号、邮箱与秒级时间，`@张三丰` 变为 `@读者`，`manifest.json` 中记录的 4 个文件 `sha256` 与行数与磁盘实际字节 100% 一致；重复导出同一快照得到的 JSONL 内容幂等一致。
4. **防误入 Git 护栏。** 将 `outDir` 指向一个含 `.git` 目录的临时仓库普通子目录时，`exportStyleLabCorpus` 以 `unsafe-export-path` 拒绝且目录内无残留文件。

Smoke：`bun run --cwd packages/nb-radar test` 与 `packages/neuro-book/src/plugins/radar/radar.test.ts`。

## 实现合同

- 公开入口：
  - `@notnotype/nb-radar`：`splitChapterParagraphs`、`buildFetchedChapterPayload`、`cleanChapterHtmlToText`、`detectAuthorNoteOnly`、`redactCommentText`、`redactAndSampleComments`、`hashCommentIdentity`、`computeParagraphCommentStats`、`ensureLocalSalt`、`assertSafeStyleLabExportDir`、`exportStyleLabCorpus`；
  - `@notnotype/nb-radar/contracts`：`StyleLabManifestSchema` 及 `works.jsonl` / `chapters.jsonl` / `para_comments.jsonl` / `book_reviews.jsonl` 四表行 TypeBox Schema（`schema_version: "nb-stylelab-corpus-v1"`）。
- owner 与依赖方向：`nb-radar` 拥有正文分段、三级评论零 PII 清洗、章内归一化段评计算与 `nb-stylelab-corpus-v1` 导出实现；`nbook.radar` 经 `collectChapters` 与 `exportStyleLab` 服务方法及开放工具暴露该能力，不依赖任何项目子进程服务。
- 不变量：
  1. 引号与分段零篡改且偏移精确：`body_text` 原样保留直角引号「」与弯引号“”及自然段换行，每个自然段满足 `body_text.slice(char_start, char_end) === text`，平台独立作话物理剥离至 `author_ps_text`（`corpus-and-sqlite.test.ts`、`radar.test.ts`）。
  2. 入库级零 PII：原始昵称、UID、秒级时间戳在进入 `radar_comments` 前即被丢弃，评论 ID 经 `<StateRoot>/radar/salt.key`（权限 `0600`）做 `HMAC-SHA256` 24 位截断哈希，`@昵称` 替换为 `@读者`，邮箱/手机号/社交号掩码为 `[已脱敏]`（`corpus-and-sqlite.test.ts`、`radar.test.ts`）。
  3. 章内重采级联一致：重采同一章节且 `content_sha256` 变化时，在同一 SQLite 事务内先清空旧段落与旧段评统计再写入新分段，不残留错位段落索引（`corpus-and-sqlite.test.ts`）。
  4. 原子导出与防入 Git 护栏：`exportStyleLabCorpus` 先写 `.tmp-<id>` 并校验四表 SHA-256 后原子改名就位；目标路径位于任意含 `.git` 的工作树（非 `.local/`）内时立即以 `unsafe-export-path` 拒绝且零残留（`corpus-and-sqlite.test.ts`、`radar.test.ts`）。

## 证据

- 批准依据：[AI 扫榜系统（Phase 1）提案](../../proposals/ai-rank-radar-data-layer.md)（2026-12-26 接受）
- 实现入口：[`packages/nb-radar/src/corpus/paragraphs.ts`](../../../packages/nb-radar/src/corpus/paragraphs.ts)、[`packages/nb-radar/src/corpus/redaction.ts`](../../../packages/nb-radar/src/corpus/redaction.ts)、[`packages/nb-radar/src/corpus/stylelab-export.ts`](../../../packages/nb-radar/src/corpus/stylelab-export.ts)
- 合同测试：[`packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts`](../../../packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts)
- Smoke：[`packages/neuro-book/src/plugins/radar/radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)
