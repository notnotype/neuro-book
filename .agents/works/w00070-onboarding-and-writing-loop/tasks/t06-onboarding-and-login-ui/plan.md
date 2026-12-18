# t06 实施计划：5 步应用首次引导与账号登录界面

执行位置：`.worktree/w00070-t06-onboarding-and-login-ui`，分支 `feat/w00070-t06-onboarding-and-login-ui`（本轮不合入 master、不 push）。
视觉依据：t01 评审板 R2、R3 定稿（只取 5 步首次引导与纸墨语言，不混入空态书架与模板建书台）。

## 架构决定（默认值，待开发者确认）

1. **向导归新插件 `nbook.onboarding`**（浏览器入口，加一个只读环境开关的服务端入口）。旧的 `nbook.desktop` 首次向导（覆盖层与命令 `nbook.help.desktop-welcome`）整体迁出并删除，不并存。存储按插件分区，所以看过旧四步向导的桌面用户会再看到一次新向导（新增了登录与连接 AI 两步），这个后果写进 Spec。
2. **桌面三项与遥测放进第 5 步**：桌面项经 `nbook.desktop` 的窗口服务交出（含“是否首次启动”，终端那一行初值开只在首次启动时成立），遥测沿用 `telemetryWindowKey`。按“开始写作”时先写终端设置、再写遥测告知，两者都成功才关闭向导，失败留在这一步。
3. **账号加浏览器入口**：`nbook.account` 的 locations 加 `browser`，交出窗口服务 `accountWindowKey`（状态、发起登录、轮询、取消、退出、跳过）。向导第 2 步与书架头像共用这一个轮询，只在 `pending` 时轮询，经 `clockKey` 计时。书架头像经书架插件新增的贡献点 `projects.account` 交给账号插件实现。
4. **第 3 步两个设置有真实读取方**：只有声明者能写设置（configuration 输出 11），所以 `nbook.onboarding/defaultMode`（project 记录缺失时的初值）与 `nbook.onboarding/aiAssist`（`manual`、`light`、`deep`，决定搭子浮窗初值，`manual` 时隐藏搭子与标题栏入口）由向导所在的插件声明，工作台经它的 `shared/contracts` 读取。两项都只有用户层。
5. **浏览器里向导不拦其它用例**：服务端入口读 `NBOOK_ONBOARDING=off`（只认关，同 `NBOOK_TELEMETRY`），e2e 夹具缺省设上；向导宿主据此向遥测报 `wizard-will-not-open`。遥测的“等向导”判断由“有桌面壳”改成“恒等”，浏览器里不再告知两次。
6. **弹窗被拦截**：登录点击后同步取得窗口，失败（`blocked`）时在面板里显示可点的链接，桌面壳里经 `openExternal` 交给系统浏览器。
7. **回调完成页**：`GET /api/nbook.account/callback` 区分成功与失败返回一页纸墨风小页面（不回显参数、不跳转），页面尝试 `window.close()`，关不掉时显示“可以关闭此页面”。
8. **第 4 步 BYOK**：运行时调 `templates()` 核对模板可添加；同一次向导里同一模板只建一家（复用快照里已有的）；先等 `source` 结算再挑要检测的模型；本机服务缺上下文窗口时给明确文案并停在表单；“设为默认写作帮手”是检测通过后的显式动作，main 已有绑定时不静默覆盖。
9. **3 分钟教程地址**：仓库里没有现成的文档地址常量，先占位到 Work README 的待填表。

## 切片与验证

1. 账号浏览器入口与回调完成页（unit + plugin.test）。
2. 书架头像与贡献点（dom + Lab）。
3. 向导宿主迁出、环境开关、遥测判断（unit + 改 e2e 夹具）。
4. 第 1、2、5 步组件。
5. 第 3 步与工作台设置读取方。
6. 第 4 步与连接控制器。
7. Spec、e2e（含 5 步外框 0px）、截图。

验证：只跑受影响的测试；typecheck 等负载低于 14 再跑；e2e 超过 8 个文件写 `NB_E2E_WIDE`。
