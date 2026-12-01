# t21 实施计划：bot 的设置页（第 2 稿）

## Context

开发者 2026-11-30 指出“设置里没有 bot 的设置”，选“身份加对话设置”；评审板第 1 轮定了左列加详情的版式与“调整头像”对话框（见 [README](README.md) 的决定）。本计划把这些做成正式代码。

- 合同：[`bots/bots.md`](../../../../../docs/specs/bots/bots.md) 输出 6、7、9 的 planned 句与新输出 10–19、失败表的 planned 行、验收 3、4；[`bots/view.md`](../../../../../docs/specs/bots/view.md) 输出 2 的 planned 句、输出 6、验收 5（提交 `619ab220d`）。会话设置的读写沿用 [`agent/sessions.md`](../../../../../docs/specs/agent/sessions.md) 与 [`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 输出 7、8 的现有合同。
- 草稿只作参照：`.worktree/w00043-t21-drafts` 的 `packages/neuro-book/src/plugins/lab/web/drafts/w00043-t21/`（`BotSettingsDraft.vue`、`AvatarCropDraftDialog.vue`）。草稿里的状态是写死的样本、裁切只画不出图、审批模式只有三项、头像下常驻一行“PNG、JPG 或 WebP，不超过 1 MiB”，按重写估：组件按 [`components.md`](../../../../../docs/standards/code/components.md) 拆分并写同名 `.md`，文字走插件的 locales，常驻说明行去掉（UI Skill 第 5 条，限制只在失败时说），审批模式按对话里的四项。
- 第 2 稿（2026-12-01）按后来的决定改：第 2 轮静态稿定稿（`r2-look` 同意，外观以 `BotSettingsR2.vue` 为准：72 的圆头像、常驻相机角标、名字就是标题）；设置窗口版式归 t24（已定稿）；表情包留在 Profile 上；“主对话”一组去掉模型、推理档两行，只留审批模式，另加“岗位”一行跳到 Profile 页（bots.md 输出 17、profile-settings.md 输出 30）。

## 技术选型

| 问题 | 选用 | 理由 | 否决 |
|---|---|---|---|
| 浏览器里裁切 | 手写：`createImageBitmap` 解码，`<canvas>` 画取景框内的部分，`canvas.toBlob("image/webp")`，得不到 WebP 时退 PNG | 只要平移、缩放两种操作与一次导出，几十行纯几何；输出格式退路要自己控制 | cropperjs、vue-advanced-cropper：体积与自带样式都与 nb-ui 冲突，旋转、自由比例等用不上 |
| 上传体的大小上限 | hono `bodyLimit`（上限加 64 KiB 的表单开销），同项目封面 | 仓库已有，接收时就截断 | 读完再判：大文件先占满内存 |
| 文件类型 | 现有 `sniffImageType`（头像路由已在用） | 看字节不看扩展名与 MIME | 无 |
| 写文件 | 临时文件加改名，同 `projects/backend/cover-routes.ts` | 失败时旧头像不受影响 | 无 |

不加新依赖。

## 关键设计

### `packages/neuro-book/src/plugins/bots/shared/contracts.ts`

- `botsContract` 升到 4（t17 已升到 3）：`BotItemSchema` 加必填 `avatar: {version: string | null; custom: boolean}`；加方法 `rename({botId, name}) → {name}`，`name` 的 schema 上限 1000 字（更长的由通道按 `invalid-input` 拒，输出 10）。
- `avatarUrl(botId, version)`：`version` 非空时带 `?v=<version>`。旧的单参调用全部迁移（`bots/web/plugin.ts` 一处；`agent/session-host.test.ts` 里写死的地址不经它，不用改）。
- 名字规则 `normalizeBotName(raw): {ok: true, name} | {ok: false}`：去掉首尾空白后 1–40 个码点、没有 Cc 控制字符；前后端共用，预设的校验也改用它，避免两份规则。
- 失败码常量：`invalid-name`、`storage-failed`；头像路由的 `invalid-upload`、`too-large`、`unsupported-type`、`write-failed`、`unavailable`。

### `packages/neuro-book/src/plugins/bots/backend/`

- `store.ts`：`BotStore.rename(botId, name)` 用 `handle.update` 条件保存（最多 5 次重试，`unknown-outcome` 后重读），名字没变时不写。
- `bots.ts`：`BotService.rename` 等 `#loaded`、校验、写、更新内存列表、推 `botsChanged` 之后才返回（输出 10 的先后）。`list()` 的每项带头像版本：版本由 `avatar.ts` 的同一个查找函数算（先用户头像、后预设，取第一个找到的文件的 sha256 前 32 位），在读完记录之后算（bots.md 的“时序与寿命”）。头像写入完成时只重算这一个 bot 的版本并推送。
- `avatar.ts`：
  - 抽出 `resolveAvatar(root, botId): {file, version, custom} | null`，GET 与版本计算都用它；查找顺序 `avatar-user.webp`、`.png`、`.jpg`，再预设的 `avatar.png`、`.jpg`、`.jpeg`、`.webp`（输出 9）。
  - `PUT`：`bodyLimit`，multipart 取 `file`，`sniffImageType` 只收 PNG、JPEG、WebP，写 `<状态根>/user/bots/.upload-<随机>` 再改名为 `avatar-user.<ext>`，删掉另两种扩展名的旧用户头像（先改名后删，任何一步失败时用户头像要么是旧的、要么是新的）。
  - `DELETE`：删全部 `avatar-user.*`，没有也算成功。
  - 同一 bot 的头像写入按到达顺序串行：每个 botId 一条 Promise 链，在 `avatar.ts` 里持有；改名不进这条链（输出 13）。
  - 停止信号之后的写入回 503 `unavailable`；跨站由现有 `sec-fetch-site` 判断与宿主的来源检查拦。
- `create.ts`：启动恢复时删 `user/bots/.upload-*` 残留（bots.md“副作用与数据”）。
- `plugin.ts`：`HTTP_ROUTES_POINT` 里注册 PUT、DELETE；`provideRemote(botsContract)` 的实现加 `rename`。

要守住的：用户头像不进 bot 记录（记录格式不变，“换过没有”看文件在不在）；预设文件从不被改写或删除。

### `packages/neuro-book/src/plugins/bots/web/`

- `plugin.ts`：会话主人（`SESSION_OWNERS_POINT`）的头像改用 `avatarUrl(id, item.avatar.version)`；名字与头像随 `store.ts` 已有的 `botsChanged` 订阅更新（view.md 输出 6），不重开主对话。核对联系人行、窄列头像、bot 模式面板头、书房看板娘四处都从同一份主人信息取，取不到的改成取它。
- 设置页：`SETTINGS_PAGES_POINT` 贡献 `nbook.bots` 分区，声明 `{title: "Bot", icon: "i-lucide-bot", category: "ai", order: 26, layout: "fill", layers: ["user"], keywords}`，组件用 `settingsPage(async () => …)` 按需加载，同 `agent/web/plugin.ts` 的 Profile 页。
- 页面模型 `settings-page.ts`（纯 TS，可单测）：选中的 bot、名字字段的草稿与提交（空名还原、没变不发、失败还原、卸载时按失焦提交、外部变化只在没聚焦时替换）、失败行文字与清除时机、头像写入中的状态。组件只做呈现。
- 新组件（各带同名 `.md`）：
  - `BotSettingsPage.vue`：左列加详情，600px 以下左列收成下拉（profile-settings 输出 1）；加载、失败加重试、“还没有 bot”三种状态。
  - `BotRail.vue`：每项圆头像加名字；选择与键盘行为照 `models` 的 `ProviderRail` 与 `agent` 的 `ProfileRail`（见“待定”第 9 项）。
  - `BotIdentity.vue`：72 的圆头像按钮（右下角常驻相机角标，悬停聚焦时换强调色；写入中图变淡加转圈与 `aria-busy`）、头像菜单（nb-ui 菜单，“上传图片…”“恢复预设头像”）、名字输入、失败行（`role="status"`，固定高度不挤动布局）。
  - `AvatarCropDialog.vue`：nb-ui `Dialog` 加 `Slider`；正方形舞台、圆形取景框、拖动平移、1–3 倍缩放绕中心、不露空白、方向键平移、“取消”与 Esc 还焦点。几何与导出放 `avatar-crop.ts`（纯函数：初始缩放、夹紧平移、取景框对应的源矩形、导出与格式退路），单测覆盖。
  - 主对话一组两行：“岗位”写岗位 Profile 的名字，按钮执行 `nbook.settings.open {section: "nbook.agent.profiles", focus: <key>}`；“审批模式”嵌 agent 提供的组件（下一节），本插件只负责 `ensureMain` 与传 `sessionId`。
  - 人设与记忆一组（S6）：两个按钮执行 `nbook.editor.open` 与 `nbook.files.reveal`；只在绑定项目的窗口显示，判断用 `windowProjectKey`。
- Lab：`bots/web/lab/fixtures.ts` 用 `defineLabFixture` 登记页面（有 bot、加载中、失败、没有 bot、窄宽）与裁切对话框（横图、竖图、极小图）；服务用样本替身。

### `packages/neuro-book/src/plugins/agent/`：会话设置服务

bots 插件不能深导入 agent 的网页内部，审批模式一行要由 agent 提供，先例是表情包的 `stickerPickerKey`（服务里带按需加载的面板组件）。

- `agent/shared/contracts.ts`（或同目录新文件）：`sessionSettingsKey: ServiceKey<SessionSettingsPanel>`，`SessionSettingsPanel` 提供按需加载的组件 `load(): Promise<Component>`，组件 props `{sessionId: string; report(subject, failure): void}`，`report` 由设置页接到 `reportWriteFailure`。
- 组件内部：订阅 `snapshot` 与 `frames`（看 `settingsChanged`），用 `changeSettings` 写 `core.approvalMode`，每次新的 `commandId`；乐观显示、失败还原。审批模式的四档用 `session-host.ts` 现在私有的 `APPROVAL_OPTIONS`，挪到 `agent/web/session-settings.ts` 共用，`session-host.ts` 改为从那里导入，对话里的选择器与设置页用同一份列表。
- Profile 页认 `focus`（profile-settings 输出 30）：`ProfileSettingsPage` 在列表数据到了之后 `takeFocus()`，是某个 Profile 的 key 就选中并滚进视野。
- Spec：这项服务属于 agent，要在 `agent/conversation.md` 追加一条 planned 输出（服务键、props、写失败的报告方式）。t13 正在改 agent 的 Spec，本稿没有动；S3 开工前与 t13 的进度对一下再写。

## Spec 与文档改动

| 文件 | 改什么 |
|---|---|
| `docs/specs/bots/bots.md`、`bots/view.md` | 已写 planned（`619ab220d`）；实现后逐条核对再晋升 |
| `docs/specs/agent/conversation.md` | S3：追加会话设置服务一条（planned） |
| `docs/specs/bots/bots.md` 输出 7、证据 | 晋升时顺带改正：协议 2 与头像路由早已实现，证据里仍记为 planned |
| `bots/locales/*.json`、`agent/locales/*.json` | 页面与对话框的文字 |

## 切片

| 片 | 内容 | 关键设计 | 自跑验证 |
|---|---|---|---|
| S1 | 合同 v3、名字规则、`rename`、头像路由 PUT 与 DELETE、版本、串行链、`.upload-*` 清理 | shared、backend | `bun test src/plugins/bots`；`bun run typecheck` |
| S2 | 网页端头像地址带版本、主人信息随 `botsChanged` 更新 | web `plugin.ts` | 上一行加 `bun run test:vitest src/plugins/bots src/plugins/agent/web`；`e2e/bots-chat.e2e` |
| S3 | agent 的审批模式组件与服务、`APPROVAL_OPTIONS` 共用、Profile 页认 `focus` | agent | `bun test src/plugins/agent`；`bun run test:vitest src/plugins/agent`；`e2e/agent-*.e2e` 里覆盖对话选择器的文件 |
| S4 | 设置页、左列、身份组、主对话组（嵌 S3）、Lab 场景与 `.md` | web 设置页 | `bun run test:vitest src/plugins/bots`；`e2e/lab-scenes.e2e`；`e2e/settings.e2e` |
| S5 | 裁切对话框与 `avatar-crop.ts`，接上传 | web 裁切 | 同 S4；`avatar-crop` 单测 |
| S6 | 人设与记忆一组（等 t09 注册 `bots://`） | web 设置页 | 同 S4 |
| S7 | `e2e/bot-settings.e2e.ts`（验收 3、4）与 view.md 验收 5 | e2e | 见“验证” |

每片一个提交，从 `packages/neuro-book` 运行。收口跑 `bun run test:affected --since master`。

## 验收映射

| Spec 编号 | 覆盖 |
|---|---|
| bots 输出 6、7、10，失败码 `invalid-name`、`storage-failed` | `bots/backend/service.test.ts` 新用例；`bots.test.ts` 的远程合同用例 |
| bots 输出 9、11、12、13，失败码 `invalid-upload`、`too-large`、`unsupported-type`、`write-failed`、`unavailable`、跨站 | `bots/backend/avatar.test.ts` 新用例（真实 hono 应用与临时状态根；并发两次 PUT 断言后到者赢） |
| bots 输出 14、15、16、17 | `bots/web` 的页面模型单测与 dom 测试；Lab 场景；`bot-settings.e2e.ts` |
| bots 输出 16 的裁切几何与格式退路 | `avatar-crop.test.ts` |
| bots 输出 18 | dom 测试（命令与参数）；`bot-settings.e2e.ts` 在项目窗口点两个按钮 |
| bots 输出 19、view 输出 6、view 验收 5 | `bot-settings.e2e.ts` 开两个窗口 |
| view 输出 2 | `bots/web` 单测断言主人头像地址带 `?v=` |
| bots 验收 3、4 | `bot-settings.e2e.ts` |

## 验证

- 合入前一次：`e2e/bot-settings.e2e`、`e2e/bots-chat.e2e`、`e2e/settings.e2e`、`e2e/lab-scenes.e2e`，以及 S3 动到的对话选择器所在的 agent e2e（S3 时按 grep `data-model-picker` 定，预计 1 到 2 个），不超过 8 个文件。开工前在起点上各跑一遍记基线。
- 实施中只重跑改动覆盖到的文件与失败项。
- 交付前在开发服务（`nbdev dev start`）上真实页面点一遍：上传、裁切、恢复、改名、改审批模式后在对话里看到同一个值；截图用亮色。
- 留下的未验证边界：macOS WKWebView 里 WebP 导出退 PNG 只靠单测替身，桌面包上没有自动化验证，交开发者在 Mac 上手测一次。

## 测试分工

本 Task 不大，e2e 不另派子代理也行；要派时按本节写用例。主会话照下列属性实现，用例只靠它们与可见文字定位。

| 属性 | 在哪 | 可观察状态 |
|---|---|---|
| `data-bot-settings` | 页面根 | `data-state="loading|failed|empty|ready"` |
| `data-bot-rail`、`data-bot-rail-item="<id>"` | 左列与每项 | 当前项 `aria-current="page"` |
| `data-bot-avatar` | 头像按钮 | `data-bot-avatar-state="preset|custom|uploading"`；写入中 `aria-busy="true"`；内部 `img` 的 `src` 含 `?v=` |
| `data-bot-avatar-upload`、`data-bot-avatar-reset` | 头像菜单两项 | 恢复项没换过时 `aria-disabled="true"` |
| `data-bot-name` | 名字输入 | 值 |
| `data-bot-identity-error` | 失败行 | 文字；平时为空 |
| `data-avatar-crop` | 裁切对话框根 | 打开即存在 |
| `data-avatar-crop-stage`、`data-avatar-crop-zoom` | 舞台、缩放滑块 | 滑块值 |
| `data-bot-main` | 主对话一组 | `data-bot-main-state="loading|ready|failed|read-only"` |
| `data-bot-profile` | 岗位一行与它的按钮 | 文字是 Profile 名 |
| `data-bot-approval` | 审批模式 | 选中项 `aria-checked` 或 `aria-selected`（S3 定，以组件实际控件为准） |
| `data-bot-memory-group`、`data-bot-open-persona`、`data-bot-reveal-memory` | 人设与记忆一组 | 书房窗口里不存在 |

文件选择用 Playwright 的 `setInputFiles`，图片在用例里用 canvas 造（1200×800 PNG、30 MiB 的大文件），不进仓库。

## 待定（交开发者）

第 1、2 项已答；第 3–12 项开发者 2026-12-01 答“都按推荐”（见 README 决定）。

1. **“Bot”页重新设计**：评审板附言说“有点丑，重新设计一下”，但同一份答复里版式选了 B、流程选了裁切。推荐：版式与流程按已选的不变，S1–S3 照常开；开 S4 前出第 2 轮静态稿只改外观（行距、分组、头像大小、主对话组的控件样式），从现有设置页的行组件起步。
2. **设置窗口本身与表情包、槽**：左栏太多与搜索框上边距、宽窗右侧留白、二级菜单、默认高度，属于 [`settings/settings-window.md`](../../../../../docs/specs/settings/settings-window.md)，影响所有设置页；“bot 设表情包”“插件的槽在设置里装（表情包、Skill 目录）”是新能力。推荐：前一组另建一个设置窗口的 Task；后两条先写进 Work 的后续清单，等开发者说要不要再出提案。本 Task 不做。
3. **裁切在哪做、输出什么**：推荐浏览器裁，输出 256×256 WebP，编码不了时 PNG。理由：只传小图，服务端不用解码库；WKWebView 不能编码 WebP，所以要有退路。候选：服务端裁（要引入图像库，上传原图受 1 MiB 限制）。
4. **大小上限**：推荐服务端上传与读取仍是 1 MiB；选文件时源图放宽到 20 MiB、4000 万像素以内（只在浏览器里解码）。候选：源图也限 1 MiB（手机照片常超）。
5. **恢复预设**：推荐删用户头像文件、预设副本留着不动。理由：预设被卸载或缺失时也能恢复成“没有用户头像”，“换过没有”由文件在不在推出，记录格式不变。候选：再拷一遍预设（预设没了就失败）。
6. **改名与头像的接口与并发**：推荐改名走远程方法（输出 10），头像走 HTTP PUT、DELETE（同项目封面，二进制不走 RPC）；同一 bot 的头像写入按到达顺序串行、后到者赢，改名条件保存、后写者赢，两者互不影响。
7. **名字长度**：推荐 1–40 个码点、不含控制字符，与预设的规则同一份。
8. **消息视图怎样跟随**：推荐 `list()` 每项带头像版本，图片地址带 `?v=<版本>`，`botsChanged` 推送后各处换地址（浏览器对同一地址会复用旧图）。候选：每次加时间戳（每次都重下，换窗口也不共享缓存）。
9. **左列写第三份**：models 的 `ProviderRail`、agent 的 `ProfileRail` 已是两份同样选择与键盘行为的左列，本页是第三份。推荐本 Task 写 `BotRail`（项里是头像不是图标），把“三份左列收成 `src/ui/settings/` 的共用组件”记进后续；要现在就收，S4 多改两个插件。
10. **书房的设置层**：推荐 `layers: ["user"]`，同其它 AI 页；书房窗口只有用户层，页面在书房可用，人设与记忆一组隐藏。
11. **页面位置**：推荐 AI 类别里排在 Profile 之后（order 26）。候选：AI 类别第一项。
12. **名字框里按 Esc**：推荐还原、不关设置窗口（推断，沿用 Profile 页改名的习惯要再核）。

## 不做与风险

- 不做：等用户的期限（以后加在“主对话”组末尾）、新建与删除 bot、bot 的表情包与槽的设置。
- **`session-host.ts` 有并行改动**：t13 已合入；t22 S4 也改这个文件（命令分派），S3 挪 `APPROVAL_OPTIONS` 时在 t22 合入之后开，或开工时变基一次。
- **t09 没开工**：`bots://` 没注册，S6 等它；S4 先不渲染这一组，不留停用的空壳。
- **头像版本不随外部改文件更新**：在这些方法之外改了头像文件，版本到重启前不变（bots.md 已记为已知限制）。
- **WebP 退路**：只有单测替身覆盖，靠开发者在 Mac 上手测一次。
- 并发写入的后到者赢由 `avatar.test.ts` 用真实路由、两个并发请求兜底，不用替身模拟串行。
