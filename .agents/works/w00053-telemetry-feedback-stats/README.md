---
schema: nbook.work/v1
workId: w00053-telemetry-feedback-stats
issueId: null
status: active
updated: 2026-12-01
---

# 统计、遥测与非阻塞反馈插件体系

## 目标

规划并落地两类互补能力：面向用户的本地统计插件（使用记录、字数、Token 消耗的仪表盘与贡献点），以及面向产品改进的匿名使用遥测、Harness 错误与 Agent/用户非阻塞审批反馈上报插件及其轻量后端。

## 已定的事（开发者 2026-11-23）

1. 此前记住的开源统计项目确认为 **Umami**（`umami-software/umami`）。
2. 要做**自动匿名使用统计**（安装数据、使用情况等）与 **Harness 错误 / Agent 帮用户整理的反馈上报**（参照 `oh-my-pi` 的 `report_issue` 思路）：Agent 写反馈不阻塞当前 ReAct，写后不自动上传，由界面弹出非阻塞审批入口，用户点击确认后才上传。
3. 要做面向用户自己的**统计插件**（使用记录、字数统计、总消耗 Token 等），提供仪表盘与贡献点。
4. 隐私开关放在安装/首次启动流程中供用户选择，**默认匿名并勾选**（改善产品体验）。
5. `neuro-book-site` 后续倾向重写以摆脱历史包裹，并规划承载 Skill / 插件 / Profile 市场、小说发布、用户交流与论坛、OAuth 登录等能力（已同步登记到 [w00037-official-site](../w00037-official-site/README.md)），暂不强耦合本 Work 进度。
6. 服务端强调**敏捷与低厂商锁定**：`neuro-book-site` 计划独立部署在 VPS，兼容 Cloudflare 更佳，但**不强依赖 Cloudflare**，后续切出 Cloudflare 时要求改动极小、切换灵活。

## 后来的决定（开发者 2026-11-24）

- 遥测的服务端落在重写的官方站里，作为它的统计模块，与 [w00037](../w00037-official-site/README.md) 一起推进；第一版官方站是一个进程里的两个模块（账号、统计），按以后能拆开的边界写。
- 主会话的理解（待追认）：统计看板自己写，不部署 Umami；“首版后端部署起点”这个待定问题因此不再需要选。
- 收集哪些数据、条款怎么写，在 [t02](tasks/t02-collection-scope-and-terms/README.md) 讨论。
- 使用统计的开关默认不勾选；不勾选时只发匿名的那部分（改掉“已定的事”第 4 条里的“默认勾选”）。向导里同意之后才写设置，设置没开就不发；向导被跳过保持关闭。
- 用户自己看的统计要有日历热力图，其它图不是重点，先把底层数据做对。
- 在线状况：给用户看已登录的设备，给开发者看同时在线人数。
- 分级定为匿名档（默认发、不用同意）、要同意的三级（使用统计、诊断报告、含内容的反馈）与账号档；匿名档含每 15 分钟一次的在线心跳。生产主机在境外。
- 设计审查之后：原始上报留 7 天（还在开发，要哪些聚合还不清楚；主会话提的“入库即聚合”先不采用）；遥测按阶段做（先匿名档、心跳、本机统计与“稳定性”一类）；给诊断加一个只给本机的观察接口来按错误码计数；“匿名档算不算匿名化”与境外存放先不找人确认。提案草稿见 [本机统计、遥测与反馈](../../../docs/proposals/telemetry-stats-feedback.md)。

## 调研

- [统计、遥测与非阻塞反馈插件调研](research/2026-11-23-telemetry-feedback-and-stats.md)（2026-11-23）：历史线索核对、仓库既有约束与可复用源（`diagnostics.md`、`FirstRunWizard`、`notifications`、`projects.stats`、`SessionCore`）、`oh-my-pi` `report_issue` 拆解、Cloudflare / 重写官网 / Umami 对比、可移植 VPS 优先架构（Hono + PostgreSQL + 标准 S3 API，避免 CF 专有绑定锁定）、向导跳过与隐私风险提示。

- 2026-11-24 的三份调研：[各产品怎么分档](research/2026-11-24-telemetry-tiers-survey.md)、[上报形态与隐私技术](research/2026-11-24-reporting-shapes-survey.md)、[条款与合规](research/2026-11-24-terms-and-compliance-survey.md)；用法与结论见 [t02](tasks/t02-collection-scope-and-terms/README.md)。

## 待定问题

2026-11-24 前列的几项（部署起点、插件拆不拆、收集分档、向导跳过的口径、官方站技术基线）都已在 t01、t02、t05 与 w00037 定下，不再列。

- 第二阶段的诊断报告与主动反馈（含 Agent 代写）什么时候开、范围多大；两类都带个人内容、收件在境外，开工前要重新判断合规（提案“条款”一节）。还没有 Task。

## 进度（2026-12-01）

第一版与问卷都已完成：本机统计（t06）、遥测插件（t07）、条款（t08）、问卷（t04）合入 master，对应 Spec 都已 `implemented`（`stats.local`、`telemetry.client`、`telemetry.protocol`、`feedback.protocol`、`feedback.surveys`、`site.feedback`）。统计模块的服务端在 [w00037](../w00037-official-site/README.md) t06（已完成），看板在 t11（未开工）。

还等着的：

- w00037 t13 部署上线后，填遥测与问卷的生产地址（`PRODUCTION_INGEST_ORIGIN` 与问卷的收件地址），问卷发送一步补上隐私政策的链接（`feedback.surveys` 里标着 planned 的那句）。
- 下表最后两行的两项手动测试。
- 第二阶段：诊断报告、主动反馈与它们的收件（见“待定问题”）。

## 要开发者一次填好的信息

开发者 2026-11-29 定：要开发者提供的信息不逐条问，攒在这里，到时一次交给开发者填。

| 项 | 用在哪里 | 现在怎么处理 |
|---|---|---|
| 处理者名称、联系邮箱 | t08 三份文字 | 已填（2026-11-30）：notnotype，notnotype@gmail.com |
| 生产主机所在国家或地区、服务商、境外接收方 | t08 隐私政策“数据存放在境外” | 部分已填（2026-11-30）：服务商 DMIT，站点域名先沿用 nbook.notnotype.com，新站上线时旧站下线（2026-12-01 改为 account.neurobook.net，见 w00037 t13）；部署用镜像加 Compose（站提案 4.3 已定）。机房在美国洛杉矶；境外接收方就是 notnotype 本人 |
| 账号能否真删、删哪些、多久处理完、用户名是否释放 | t08 隐私政策与服务条款 | 已定（2026-11-30，按推荐）：发邮件申请，15 天内真删；处置记录留下但去掉身份；备份 7 天内轮换掉；用户名不释放 |
| 是否用了第三方服务商（托管、域名、日志、备份）及名称 | t08 隐私政策 | 已定（2026-11-30）：DMIT（服务器），DNSPod（腾讯云，域名注册与解析，查 RDAP 核实）；没开 Cloudflare，没有第三方邮件、日志、备份服务 |
| 官方站遥测写入口的正式地址 | t07 的生产地址常量 | 已定（2026-11-30），2026-12-01 改为 `https://telemetry.neurobook.net`：写入口已上线（w00037 t13），常量已填（`64a250e65`） |
| t08 其余待确认项（见 t08 `drafts/notes.txt` 第二节） | t08 | 已定（2026-11-30，按推荐），见 t08 README |
| Windows 上带着 NeuroBook 关机再开机，看是否被记成崩溃 | t07 崩溃判据（快速启动不重置开机时刻） | 写进 Spec 的已知限制，等实测 |
| 发版前一次不发版的演练，看 Windows 更新冒烟的用户级 `NBOOK_TELEMETRY=off` | t07 发布流水线 | 还没在真实 runner 上跑过 |

## Task

| Task | 内容 | 状态 |
|---|---|---|
| [t01](tasks/t01-research-and-design/README.md) | 调研与架构取舍：统计插件、遥测反馈与后端选型 | done |
| [t02](tasks/t02-collection-scope-and-terms/README.md) | 遥测收集范围与条款 | done |
| [t03](tasks/t03-telemetry-for-plugins/README.md) | 把遥测开放给第三方插件 | shelved |
| [t04](tasks/t04-surveys/README.md) | 调查问卷（应用插件、官方站反馈模块与后台三页） | done |
| [t05](tasks/t05-adr-and-specs/README.md) | ADR 0062 与三份 Spec（`stats.local` 已随 t06 晋升） | done |
| [t06](tasks/t06-stats-plugin/README.md) | 本机统计插件 | done |
| [t07](tasks/t07-telemetry-plugin/README.md) | 遥测插件 | done |
| [t08](tasks/t08-terms/README.md) | 遥测说明、隐私政策与服务条款（中文已上官方站，英文稿待官方站加英文界面） | done |
| [t09](tasks/t09-stats-view-redesign/README.md) | 统计视图的入口与重新设计：两个分页、三个入口、作品开着时交当天字数 | done |
| [t10](tasks/t10-heartbeat-open-and-active/README.md) | 在线心跳分“开着”与“有操作”两种 | current |
