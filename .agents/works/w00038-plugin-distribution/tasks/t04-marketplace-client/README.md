---
schema: nbook.task/v2
taskId: t04-marketplace-client
status: planned
updated: 2026-12-08
---

# 插件市场客户端

## 目标与范围

可添加多个市场源、预置官方市场；索引格式参照 Claude Code，留签名、发布者认证与评级字段；从市场安装与更新、封禁

合同：新建 `docs/specs/runtime/plugin-marketplace.md`；见 [plan.md](plan.md) 第 4 节。

## 当前状态

执行位置：`.worktree/w00038-t04-marketplace`，分支 `feat/w00038-t04-marketplace`。从 t03 分支开出，含 t03 切片 1 到 6。

- 2026-12-08 计划定稿，并按 t03 的设计审查修订：
  - 封禁不写进登记表，启动时按缓存判断；
  - 待通知的封禁持久保存；
  - 官方市场用上线开关，不试探；
  - 官方市场里有这个 id 就不看第三方。
- Spec `runtime/plugin-marketplace.md` 已写成 planned。
- 切片 1 到 4 完成：
  - `60e47e02f` 索引与市场源；
  - `602fab1a2` 从市场安装与更新：前一个子代理中途交接，主会话补完验证后提交；
  - `2d25d3fb9` 封禁：作用范围、预发布、启动不登记三处做了变异检查；
  - `e8c62068b` 搜索与市场合同：16 处变异检查。
- 合同：registry 升到 9（`notices`、`ackNotice`、事件 `noticesChanged`）；新增 `nbook.plugins/markets` 版本 1；服务键 `pluginMarketsKey`（id `nbook.plugins/market-search`）。
- 已知：Spec 说写方法“只允许插件所有者”。本机单用户、没开认证时，所有者就是本机访问者；按角色拦截要等认证做了才有。现有的安装、启停也是这样，不是本 Task 引入的。
- 插件页的市场部分与 t03 切片 7 合在一次设计评审里（t03 的 `artifacts/review/`），第 2 轮两栏版定稿（t03 README 决定 4）。
- 2026-12-09 t04 分支变基到 t03 切片 7 之后（HEAD `d0d85dc9a`）：切片 3、4 的文案与插件页有冲突，主会话按两边都留解开；两栏版插件页补认市场的来源失败码。验证：类型检查通过，`src/cli`、`src/plugins/plugins`、`src/plugin-platform` 与架构测试 580 条（架构测试负载 15 到 19 时超时一次，单独重跑过），dom 88 条。
- 切片 5 完成（实现 `dd20ff241`、`c277595ff`，审查修正 `743c6a529`，弹窗 `2bf144a1b`，e2e 并回后 HEAD `5fa4b2842`）：
  - 前端审查 18 条（0 阻塞、7 应改、11 建议），除第 16 条（市场列表读到前名字先写 key）外都修了；
  - 约定改过两次，都是我写死了实现细节：
    - 输入框的 `data-*` 原来要求挂在 input 上，逼得实现去掉了搜索图标；
    - 确认按钮原来要求自带 `data-*`，逼得实现把 w00063 迁到 `AlertDialog` 的卸载确认改回了 `ModalDialog`；
    - 现在都改回 nb-ui 规范：卸载、移除市场、安装与升级确认用 `AlertDialog` 加 `run`，按钮用它自带的 `data-alert-*`；添加市场有输入框，留在 `ModalDialog`；
  - e2e：`plugin-marketplace`（6）、`plugins`（3）、`plugin-sources`（8）、`plugin-authoring`（1）全过；
  - 主会话改了 5 处用例写错：用例等的是常驻的重启提示栏，没等到安装返回。之前以为“提示栏先于登记表落盘”是产品竞态，查下来是用例的问题；
  - 安装确认框变成 420 像素宽后截图看过，不挤。
- 切片 6（与 t03 切片 8 一起），晋升前逐条核对 79 条，没有未实现的：
  - 字面不一致 15 条，plugin-marketplace 与 cli 的市场部分已改（`532bb65d3`）；plugin-install 补 `banned`、`plugin-banned`，plugin-sources 补 `delisted`、`market-missing`（`16ac8282e`）；
  - 代码缺陷 1 条（整份缓存不是合法 JSON 时没记诊断），修在 `9f9a6afdd`；
  - 缺的 7 处测试补在 `d3395b7b4`，按样式类取元素的两条改成按可见文字断言（`afffc918e`）。

- 2026-12-09 开发者同意，t04 分支（含 t03）合入 master（`5db516795`）。
  - 合入后验证：类型检查通过；插件平台、插件管理、命令行、状态迁移与架构测试 679 条全过；
  - `release:smoke` 全过，含 `nbook plugin install` 后重启、`nbooke create`；
  - Spec 晋升：plugin-sources、plugin-marketplace 改为 implemented，cli 的输出 16、17 等去掉 planned，state-migrations 补 0002 的证据（`960768663`）；
  - worktree 与分支已清理。

## 下一步

完成。遗留见 Work README 的“后续”。
