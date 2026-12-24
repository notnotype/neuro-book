---
schema: nbook.task/v2
taskId: t04-rp-v2c
status: active
updated: 2026-12-24
---

# RP 模式二期 2C：卡片界面的沙箱、能力网关与酒馆接口兼容

## 目标与范围

让带网页界面的卡可玩又安全。方向见[提案](../../../../../docs/proposals/rp-mode-v2.md)，行为以 [`roleplay.trial`](../../../../../docs/specs/roleplay/trial.md) 输出 37 到 43 为准。

四个切片依次提交：

1. 没有同源的两层沙箱，导入时提取网页、剥离外链。
2. `NBCard` 与服务端的权限网关、次数上限、拦截记录，`cardCallable` 白名单与 SDK。
3. 权限确认、导入检视、舞台上的互动面板。
4. 酒馆卡片接口的兼容层，重前端样本与渗透探针的闭环。

不做：给卡片联网、附带第三方库、联机与跑团。

## 约束

- 只在分支 `notnotype/w71-t04-rp-v2c` 提交，不推送、不合入；本记录因此写在分支上，合入时随代码带回主工作区。
- 沙箱不给同源、弹窗与换走应用的权限；缺省不许任何对外请求；密钥、宿主页面、别的作品与绝密的秘密不交给卡片。
- 不用左侧色条、标签彩色上边、中文斜体与同质白卡片墙。

## 当前状态

四个切片都已实现、提交在分支上，等合入。

| 切片 | 提交 |
|---|---|
| 沙箱与离线提取 | `71630f738` |
| 能力网关与 `cardCallable` | `01822f249` |
| 权限确认、导入检视与互动面板 | `d86b0586c` |
| 酒馆接口兼容与重前端卡闭环 | `40c6f1f6a` |
| 文档与收口 | 本记录所在的提交 |

## 证据

- `bun test`：扮演全部单测与 `architecture` 203 条过；`src/sdk`、`host-features`、`owners`、`builtin-names` 18 条过；SDK 打包测试 15 条过；`nb-tavern-card` 33 条过；`server` 26 条过。
- `bunx vitest run src/plugins/roleplay src/plugins/lab/web/fixtures/index.dom.test.ts`：34 条过。
- `bunx playwright test -c e2e/playwright.config.ts roleplay.e2e.ts`：6 条过（生产构建）。其中的探针：连外网、碰宿主页面、没允许的能力、一段里超额地要生成、把自己换到外部网址、读酒馆设置，都被挡下并记下；网页发往本机以外的请求是 0。
- `typecheck` 三段与 `nb-tavern-card` 的都过；`build:sdk` 成功；`governance:check` 与 `docs:check` 没有失败。
- 变异检查 18 条（声明、允许、手势、间隔、额度、刷屏、参数、已往下演、秘密与剧透的遮盖、兼容开关、`cardCallable`）全部被测出；沙箱属性与 CSP 由测试逐字固定。
- 1440 亮、1440 暗各 7 张，390 宽 10 张，逐张看过，在主工作区 `.local/w71-t04-rp-v2c-shots/`，量出来的结果在同目录 `audit.json`。

## 已知限制

- 一张卡只取一块界面；要联网、要 CDN 上的库（jQuery、lodash 等）的界面跑不起来或缺一块；CHARX 与内嵌素材不读。
- 2C 之前导入的卡没有存网页，要重新导入。
- CSP 管不到 WebRTC，靠先于卡片运行的脚本拿掉；卡片里的死循环可能卡住窗口。
- 次数与拦截记录只在内存里，重启后从零算。
- 酒馆的楼层号从快照里最早的一段数起，快照只带最近 12 段。
- 没有用真实模型验过。
- 仓库的 Playwright 看不进独立进程里的内层网页，e2e 关掉了沙箱 `iframe` 的进程隔离；开发时另用开着隔离的 Chromium 跑过沙箱探针。

## 下一步

开发者用真实的重前端卡与真实模型试玩；合入时把本记录带回主工作区。
