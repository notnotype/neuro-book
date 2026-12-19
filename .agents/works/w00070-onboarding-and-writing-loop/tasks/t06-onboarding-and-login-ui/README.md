---
schema: nbook.task/v2
taskId: t06-onboarding-and-login-ui
status: active
updated: 2026-12-19
---

# 5 步应用首次引导与 OIDC 登录真实前端实装

## 目标与范围

按 R3 定稿将跨端统一 5 步应用首次引导（固定 860×616 零跳动、外观/语言、真实 OIDC 登录与跳过、场景/IDE 对比图与 AI 3 档、新手友好 3 选卡连接 AI、桌面收尾）与书架右上角账号头像及桌面壳登录完成页实装进 NeuroBook，彻底解耦于模板建书台。

合同：新 Spec [`onboarding/first-run`](../../../../../docs/specs/onboarding/first-run.md)（已晋升）；更新 [`runtime/account-login`](../../../../../docs/specs/runtime/account-login.md)（回调改为静态完成页）、[`workbench/bookshelf`](../../../../../docs/specs/workbench/bookshelf.md)（头像接账号）、[`runtime/desktop-shell`](../../../../../docs/specs/runtime/desktop-shell.md) 输出 34、[`telemetry/client`](../../../../../docs/specs/telemetry/client.md) 输出 2、3。

## 当前状态

2026-12-19 已合入本地 master（`bf3334223`，fast-forward；未推送、未发版、未部署）。授权见 Orca 事项 59 的 e962、e966：遥测使用档出第 2 版，并合入本分支。

- **遥测使用档第 2 版**：只在拥有者名单里加 `nbook.account` 与 `nbook.onboarding`（变更种类 `values`），不新增采集内容；第 1 版与 v0.19.2 发布的逐字相同。官方站要先部署认识第 2 版的服务端，再发带它的应用：顺序反了时新应用的使用段整段被丢弃，匿名档照常记入。
- **合入前补上的缺陷**：引导的框按浏览器视口定尺寸，放进比视口窄的容器（组件库的手机画布）会越界 472px。改成 `ModalDialog` 约定的容器单位，窄版也按框宽判断；真实窗口里的尺寸不变。
- **Spec**：`onboarding/first-run` 晋升为 implemented，相关四份 Spec 去掉本 Task 的 planned；逐条断言见 [`promotion-check.txt`](evidences/promotion-check.txt)。桌面快捷方式（desktop-shell 输出 33、验收 19）仍是 planned。

### 既有失败对照

下面几条在合入前的 master（`f137f3af5`）上用同样的命令同样失败，不是本 Task 引入：

- Lab 覆盖门禁 `fixtures/index.dom.test.ts` 2 条：24 个剧情组件缺场景；`WorldStatus::normal` 的 input 是空对象。
- `src/architecture.test.ts` 1 条：`plugins/projects/web/shelf-page.ts` 引用 `workbench/shared/scenes`。
- `nb-site-web` 的入口块 gzip 92694 字节，上限 92160，两边字节数相同。
- `lab-scenes.e2e.ts` 的控制台检查：`AgentToolStepRow` 的登记警告、`BotAvatar` 与 `ThemeEditor` 的 404、w00056 草稿 `HomepageSanctum` 的换幕报错。它们让用例在版面检查之前就停下，所以本 Task 的组件另外按同一套测量单独量过。
- `editor/documents.test.ts`“读取在途时文件有变化”是偶发：同条件交替 15 遍，分支失败 2 次，master 失败 1 次。

受影响单测里其余的失败都是 5 秒超时，当时本机负载 70 到 400。窗口宿主三份测试把超时放宽到 60 秒后，分支与 master 交替各跑 3 遍全部通过，CPU 用时相当。

## 下一步

1. 在 Windows 安装版上手测桌面快捷方式的建与删、开机自启与托盘；通过后晋升 desktop-shell 输出 33、验收 19。
2. 下次发版前先部署官方站，让它认识使用档第 2 版。
3. “3 分钟图文教程”目前是应用内一页说明；官网教程地址确定后替换。
