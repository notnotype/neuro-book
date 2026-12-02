---
schema: nbook.task/v2
taskId: t10-heartbeat-open-and-active
status: current
updated: 2026-12-02
---

# 在线心跳：应用开着与有操作两种

## 目标与范围

开发者 2026-12-02：在线心跳要同时统计“进程开着”与“有操作”两种。起因：现在的心跳发送时刻在“第一次操作到段末”之间随机，用了几分钟就关掉的应用，排好的心跳被停止时取消，这一段不见；没有操作的段也不发，看板的“当前在线”因此低估。

合同：[`telemetry.client`](../../../../../docs/specs/telemetry/client.md) 输出 11、[`telemetry.protocol`](../../../../../docs/specs/telemetry/protocol.md)、[`site.telemetry-ingest`](../../../../../docs/specs/site/telemetry-ingest.md) 输出 4、[`site.telemetry-dashboard`](../../../../../docs/specs/site/telemetry-dashboard.md) 输出 4（都先改成目标写法，条目标“planned”，实现合入后晋升）。

## 设计（开发者 2026-12-02 同意）

- 每个 UTC 15 分钟段，本进程发两种心跳，各至多一次：`open`（服务端进程在运行就发，不要求窗口或操作）、`active`（这一段里第一次有用户操作）。
- 触发后 0 到 60 秒内随机发，不晚于段末前 30 秒，所以关得快也已发出。
- 匿名档清单版本 2：心跳请求体新增 `activity`（`open`、`active`），变更种类“新增字段”：已装的应用升级后匿名档心跳停发、再次告知（输出 14），设置页的发送预览与清单文案跟着加。版本 1 的心跳按 `active` 记。
- 官方站：心跳表按种类分开计数（迁移 0002），看板的“当前在线”与在线序列各给 `open`、`active` 两份。
- 发布顺序：先部署官方站（认识版本 2），再发应用；顺序反了时新字段被当成“新名字”整份拒收的规则见协议“边界与兼容”。

## 切片

1. 合同包：匿名档版本 2、请求体与看板响应的 schema。
2. 官方站：迁移、入库、聚合查询、看板网页（两个数）。
3. 应用：心跳发送器两种、发送状态记录、发送预览与设置页文案、清单变更的告知。
4. 验证：各包受影响测试、合同测试包、一次真实进程里的抓包（`activity` 两种都发、关得快也发）。
5. 审查：服务端与合同（Opus），看板网页（Sonnet）；合入 master，晋升 Spec；发版与部署官方站另等开发者确认。

## 当前状态

Spec 已改（2026-12-02）；代码在 worktree `fix/telemetry-heartbeat-open-active` 里做。
