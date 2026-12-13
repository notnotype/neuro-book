---
schema: nbook.task/v2
taskId: t08-market-public-catalog
status: done
updated: 2026-12-13
---

# 市场服务端补充：公开目录接口与展示字段

## 目标与范围

为 t04 的完整公开页补服务端与格式：匿名目录接口、分类与标签字段（清单、包说明、nbooke pack、索引）、首次收录时刻、精选表、索引 repository 改写钉住的来源、作者控制台与管理区的列表合同缺口

合同：改 [`site.market`](../../../../../docs/specs/site/market.md)（公开目录接口、首次收录时刻、精选、管理区列表、作者列表字段）、[`runtime.plugin-manifest`](../../../../../docs/specs/runtime/plugin-manifest.md)（可选的 `categories`、`keywords`）、[`runtime.plugin-sources`](../../../../../docs/specs/runtime/plugin-sources.md)（包说明加这两个字段，`nbooke pack` 抄入）、[`runtime.plugin-marketplace`](../../../../../docs/specs/runtime/plugin-marketplace.md)（首次收录时刻可选字段、客户端可忽略）。

## 来由

[t04](../t04-market-site-frontend/README.md) 第 1 轮评审板（2026-12-12）：开发者定做完整公开页，数据取自新的匿名目录接口，分类由作者在清单里声明、取自固定表，作者主页按发布者名，首屏含管理员维护的精选。Opus 顾问核对出现有合同的缺口：

- 匿名只能读 `/meta`、索引、签名与 `/packages/*`；`GET /plugins/:id` 要登录且只给所有者或管理员；
- 分类与标签从清单到索引全线没有来源；检查器只留白名单里的包说明字段，作者多写的会丢；
- 索引条目的 `repository` 是作者包说明里自填的值，没有换成市场钉住的来源；
- 库里有 `first_included_at`，索引不写；
- `/me` 的插件摘要没有各状态的版本数；“立即检查”的冷却（5 分钟）合同里没给；
- 管理区没有发布者、已下架插件、副本有问题的版本三种列表。

## 当前状态

2026-12-13：切片 1 到 8 做完，已合入本地 master（未 push）。Spec 晋升 `implemented`：`site.market` 输出 22 到 37 与场景 10 到 13、plugin-sources 输出 14、plugin-marketplace 的 `firstIncludedAt` 等可选字段去掉 planned（`runtime.plugin-manifest` 整份仍是 planned，没动）。

- **验证**：各包单元测试与类型检查通过；合同测试 `market-catalog.test.ts` 70 条全绿（Sonnet coder 黑盒写，没有产品缺陷）；`market-*.test.ts` 其余合同场景回归通过；`governance:check` 无失败；变异检查：快照事务内存缓存、限流漏写 `windowMs`、限流去掉 `whenFull`、精选事务去掉，各让对应用例挂。
- **实现审查**（Sonnet，`evidences/impl-review.txt`）：阻断 0、重要 1、建议 9。F1（只剩预发布版本的插件在公开目录算可装、应用里不算）：市场收录时跳过带 `-` 的版本，正常到不了，记为已知限制写进 Spec；F3、F4、F6、F8 已修（补限流记满与精选回滚用例、编辑语排除 U+2028/U+2029、改注释）；F9 把“多余参数回 `bad_request`”写进 Spec 输出 23；F2、F5、F7、F10 接受不改（量级与成本不对等：2000 个插件重建 43 毫秒、详情 5000 个版本取 17 毫秒）。
- **2000 个合成插件实测**（每个 5 个版本、200 条封禁）：冷建 69 毫秒，写入后重建 43 毫秒，搜索排序切页 1.5 毫秒，详情 0.1 毫秒，堆约 12 MB。plan 里写的升级条件（插件过 2000 个或重建频繁占事件循环时换触发器维护的目录修订号）不变。
- **并行做了的两处顺手修复**：t05 留下的 `PluginConfirmDialog.vue` 用了未声明的 `--weight-regular`（style-tokens 用例在 master 上就挂，改成 `--weight-normal`）。
- **master 上原有、不属本 Task 的失败**：`src/sdk/sdk.test.ts` 两条（nb-ui 新增的 `Link` 组件与 `AlertDialogSize`、`DrawerCloseSize`、`LinkTone`、`LinkUnderline`、`PopoverCollisionBoundary` 没列进 SDK 组件名单，来自 w00063 的 nb-ui 改动）；补进名单是 SDK 公开面的决定，没替开发者做。
- **合同测试没覆盖的**：漏配可信代理时全站共用额度（测试底座的进程都配了可信代理，靠 `client-address.test.ts` 的单元用例覆盖告警）、10 万来源上限（单元覆盖）、管理区列表里时刻为 null 的老条目（单元覆盖）。

## 下一步

无。上线前开发者要做的事见 Work README；部署手册 `packages/nb-site-server/deploy/README.md` 的市场一节补 `NB_SITE_TRUSTED_PROXIES` 必配、两个外部地址的冒烟、回滚说明（在 t07 部署文档里一并做）。t04 的前端按这些接口做。
