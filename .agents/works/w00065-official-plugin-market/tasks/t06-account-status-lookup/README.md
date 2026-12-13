---
schema: nbook.task/v2
taskId: t06-account-status-lookup
status: done
updated: 2026-12-13
---

# 账号站按用户查状态的接口，市场据此冻结

## 目标与范围

补上 t02 的已知限制：作者最近一次登录市场约 15 天之后被封，市场不会知道。账号模块给自家站点加按用户查状态的接口（改 site.oauth-provider 合同），市场的 accounts 任务改用它（开发者 2026-12-11 定：另开任务）

合同：[`site.oauth-provider`](../../../../../docs/specs/site/oauth-provider.md) 输出 19 与验收 24（新增 `POST oauth/first-party/user-status`）、[`site.market`](../../../../../docs/specs/site/market.md) 输出 4；上位决策补充见 [ADR 0072](../../../../../docs/adr/0072-first-party-user-ban-status-lookup.md)。计划：[plan.md](plan.md)。

## 当前状态

2026-12-13 完成，已合入本地 master（未 push）。账号站新增一方客户端按用户 id 查封禁位的接口和“客户端用户集”表（迁移 0006）；nb-site-bff 加 `checkUsers`（校验回答的 id 集合恰好等于请求）；市场的 accounts 任务改按用户 id 复核（属主范围是名下有发布者名的人，不看登录时间；没被封的刷成 active，账号站不认得的记 unknown 不冻结也不覆盖 banned，半数以上不认得记 error）。设计审查 13 条与实现审查 7 条的处理见 `evidences/`。Spec 已更新（oauth-provider 输出 19、验收 24；market 输出 4 与已知限制）。待确认第 27 项。

已知限制：封禁要持续到下一次整点复核才被发现；账号站回退版本期间登录的作者与只恢复了更早账号库的情形记 unknown，要再登录一次；不限流（持密钥者可枚举本客户端用户集的成员资格与封禁位，`rotate-secret` 止损）。

## 下一步

无。
