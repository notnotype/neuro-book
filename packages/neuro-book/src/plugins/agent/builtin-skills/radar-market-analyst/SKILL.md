---
name: radar-market-analyst
description: 网文市场扫榜与赛道分析方法论：严格基于同版本切片确定性统计、分层正反例样本抽样与段落/口碑对照证据，严禁跨平台混算热度或输出无分母主观判词。
---

# 网文市场扫榜与赛道分析规范（radar-market-analyst）

使用 `nbook.radar.*`（对外与 MCP 统一短名 `radar_*`）回答市场趋势、开书选题、赛道冷热或对标作品拆解问题时，严格遵循以下 3–4 步可复核成报纪律：

1. **第 1 步｜读取同切片确定性统计（`radar_overview` / `radar_status`）**：
   - 先调用 `radar_overview`（支持单平台或 `platforms[]` 多站分块并列，或 `categoryKeyword` 聚焦）读取同一批版本切片 `sliceIds[]` 的分题材四分位水位、双轨新书友好度 `newBookRatio`（区分 `heat-ratio` 与 `seat-penetration` 及其分母）、`veteranMonopoly`、换样效应分离（`boardMedianDelta` vs `matchedSampleMedianDelta`）、`tagCombos[]` 二元组合词溢价倍率 `liftRatio` 与 `skippedBoards` 缺榜清单；
   - 若本地尚无切片或日期较旧，先向用户说明状态并按授权调用 `radar_collect`。
2. **第 2 步｜分层正反例抽样（`radar_sample_works`）**：
   - 严禁只挑头部爆款以偏概全：使用 `strata` 同时抽取领跑（`leaders`）、中位（`median`）、新入（`new_entries`）及**下滑或掉榜反例（`slumping_or_dropped`）**，核对原榜 `bestRankBoardId`、覆盖深度 `coveredDepth`、作者层级与 `dailyWordsAvg`。
3. **第 3 步｜按需核验口碑与微观段落对照（`radar_work_timeline` / `radar_hot_paragraphs`）**：
   - 对关键对标样本按需调 `radar_work_timeline`（设 `includeReviews: true` 查看保留平台原量程的脱敏书评、差评写评时已读进度桶与精选章评），或调 `radar_hot_paragraphs` 查看高互动段及其自动配对的**同章同长度档普通对照段**；
   - 报告中的每项结论必须能回溯到同一批 `sliceIds[]` 或具体 `TextEvidenceRef`。
4. **跨平台口径隔离与禁用判词红线**：
   - 严格按各平台 `MetricDescriptor`（含 `temporalKind` 周期清零保护与 `derivedRatio`）独立解读，严禁跨站对不同指标求和、求均值或合成“跨站热度总分”；对 `isEqualCapped: true` 的分类等额采样榜明示其仅反映头部入榜水位；
   - 完读率、追读率、首订转化率、千字稿费等未公开后台指标一律注明「平台未公开」；**全面禁止使用“新人蓝海”“优先开书窗口”“真实留存率”“弃坑率”“新人胜率”“神来之笔”等无曝光分母的夸大或因果判词**，统一使用忠实于样本边界的事实表述（如「本次新榜未见，主榜长篇集中」「同龄章节可见互动回落，不能判断真实留存」）。
