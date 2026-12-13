# 会话与失败、各页接口（t04 计划细节）

正文见 [`../plan.md`](../plan.md)。这一份在切片 0 写 `site.market-web` 时展开成 Spec 条目；这里先定骨架，设计审查（`../evidences/design-review.txt` F5、F7）的具体点已纳入。

## 会话与失败

| 情形 | 表现 |
|---|---|
| `/me` 401（匿名） | 公开页：顶栏显示“登录”，页面照常；控制台与管理区：整页跳 `/auth/login?next=…` |
| 登录回来 `/me` 仍 401（环） | 停在错误页，不再自动跳；提示检查浏览器是否拒收 Cookie，给手动“重新登录” |
| `consent_required` | 不跳登录：提示“条款有更新”，链接到 `/meta` 的 `termsUrl`、`accountUrl`；会话保留 |
| `account_banned` | 提示账号被封，控制台与管理区不可用，公开页照常 |
| `unavailable` 或网络错误 | 控制台与管理区画错误页带重试；公开页顶栏退回“登录” |
| 写操作中途 401 | 就地提示“登录已过期”，保留表单输入，给“重新登录”按钮（带 `next`），不整页跳走 |
| 写操作 `forbidden`（管理区） | 回控制台首页 |
| 退出登录 | 顶栏头像菜单里 `POST /auth/logout`（同源，204），之后回首页并清本地会话状态 |
| `rate_limited` | 按 `Retry-After` 停用重试并倒计时，保留旧内容 |

## 各页接口

| 页 | 读 | 写 |
|---|---|---|
| 首页、`/categories`、`/plugins`、详情、作者主页 | `catalogFeatured`、`catalogCategories`、`catalogPlugins`、`catalogPlugin`、`catalogPublisher` | 无 |
| 控制台首页 | `me`（插件摘要含 `versionCounts`、`nextManualCheckAt`）、`plugin(id)`（详情） | `publishers`（占名）、`plugins`（登记）、`pluginCheck`、`versionRecheck`、`pluginRepository`、`versionWithdraw`（理由可选）、`pluginDelist`（理由可选）、`plugin` 的 DELETE（未验证的登记） |
| 管理：待批准 | `adminQueue` | `adminApprove`（只有版本清单）、`adminReject`（逐版本、理由必填）、`adminSourceApprove`、`adminSourceReject`（理由必填） |
| 管理：按 id 查插件 | `plugin(id)`（管理员放行） | 管理员版 `adminWithdraw`、`adminDelist`（理由必填）、`adminRestore`、`adminRelease`、`adminClearHostedProblem` |
| 管理：精选 | `adminFeatured`、公开目录搜索作候选 | `adminFeatured` PUT（带 `revision`） |
| 管理：封禁、发布者、已下架、副本问题、名字提醒、审计 | `adminBans`、`adminPublishers`、`adminDelistedPlugins`、`adminHostedProblems`、`adminNameAlerts`、`adminAudit`（后四类与审计翻页带 `anchor`） | `adminBans` POST、`adminRevokeBan`、`adminFreezePublisher`、`adminUnfreezePublisher`、`adminTransferPublisher`、`adminRestore`、`adminClearHostedProblem` |

属主判断：插件详情的发布者名在 `/me.publishers` 里就是属主，按钮走作者版接口；否则走管理员版。
