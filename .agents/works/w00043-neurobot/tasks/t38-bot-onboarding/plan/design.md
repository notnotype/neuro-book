# t38 设计细节

回到 [plan.md](../plan.md)。路径均在 `packages/` 下；标“已核实”的是读过代码确认，标“待实现时核对”的是从结构推断。

## S1 气泡去技术词（P5）

- 改 `nb-agent-ui/src/locales/zh-CN.ts` 与对应英文文件的 role、process、metrics 三段文案；键名不变，调用方不动。
- `nb-agent-ui/src/process-summary.ts` 里拼出来的摘要句同样只改措辞。
- 技术词（工具名、轮次、token 数）保留在详情展开里，这是 t36 已有的入口（待实现时核对展开是否覆盖 metrics；若不覆盖，只把 metrics 默认折进展开，不新增入口）。
- 并列文档 `AgentConversationTurn.md` 更新“显示什么词”。

## S2 bot 档的“这是谁”（P2、P3）

现状（已核实）：`session-host.ts:2554` 给 ctx 带 identity 头像；`:2565` bot 档 `canCreate: false`、`placement: "dock"`。`AgentConversationView.vue:277` 的 `showWelcome` 依赖 `canCreate`，所以 bot 档不出欢迎屏。

改动：

1. `nb-agent-ui/src/types.ts` 加 `ctx.partner?: {name: string; avatar?: string; blurb?: string}`，纯数据，不含行为。
2. `session-host.ts` 在 `owned` 时由 `identity(owner)` 填 `partner`；会话档不填。
3. `AgentConversationView.vue`：`showWelcome` 改为“无消息、可用性不在 loading、有 `welcome`”，去掉 `canCreate` 条件。会话档本来 `canCreate` 为真，行为不变；`canCreate` 仍管“新建会话”入口。
4. `plugin.ts:676` 的 `welcomeOf` 对 owned 会话返回带 `partner` 头像与名字的欢迎视图，起手式取 Profile 的 `starters`（`contracts.ts:113` 已有字段，已核实）。
5. `AgentWelcome.vue` 增加 `partner` 时的头像与名字区；没有 `partner` 时保持原样。
6. `AgentConversationHead.vue`：`ContactCover` 盖住期间头部显示 partner 替身（头像加名字），封面撤掉后过渡到正常标题。过渡用现有淡入时长，减弱动效时直接切换。
7. 星璃联系人卡：`MessagesHost.vue` 的未选联系人通用首屏里加一张卡，点击等价于点联系人列表里的星璃。不进 bot 档。

头像稿：S2 的评审板里同时出“助手”的中性简笔头像（开发者 2026-12-14 定名“助手”并配简笔头像），定稿后交 S4 入库。

数据流：owner provider → `identity` → ctx.partner → Head 与 Welcome；没有第二份存储。

## S3 模型接入（P4）

1. 模板：`nb-models/src/core/templates.ts` 加“本地服务”模板（OpenAI 兼容协议，`baseUrl` 预填 `http://localhost:11434/v1`，无密钥）。`settings-spec.ts:41` 与 `shapes.ts:19` 的空白模板规则不动：本地服务是一个具名模板，不是空白模板，所以不受“空白模板要密钥”约束（待实现时核对 `addProvider` 在 `core.ts` 约 863 行对无密钥模板的校验）。
2. 搜索：`AddProviderDialog.vue:71` 的 `matches()` 增加提示语与分组名；用现有的 `Template` 字段，不加新字段。
3. 窗口字段：`nb-harness/src/models/listing.ts` 约 242-269 行为 vLLM 与 LM Studio 读各自返回里的上下文窗口字段；读不到仍留空，不猜。字段名要拿真实服务的返回核对，核对不到的源记为已知限制，不写进去。
4. 添加后启用：添加成功后把列出的模型默认启用，用户不必再进编辑对话框；在 `core.ts` 的 `addProvider` 内完成，返回值与 UI 不新增字段，也不加反馈条（供应商页本来就显示各模型的启用状态）。
5. 不绑角色：添加后四个角色保持原样，不由添加流程写入（开发者 2026-12-14 定）。
6. 先搜仓库里断言“添加后模型未启用”的单测与 e2e，一起改成新行为。

## S4 通用预设（P6）

- 新建 `bots/backend/profile.ts` 旁的 `general` Profile，id `nbook.bots.general`，隐藏（不进 Profile 选择器）；不改写作助手的提示词与 `COMPANION`；提示词不含“写作助手”与写作段。因为模型不能自己知道 bot 的名字，persona 模板带名字占位，由预设声明里的名字填。
- `bots/plugin.ts:27` 的 descriptor 里在 lyra 之后加一条预设：`{name: "助手", avatar: "general/avatar.webp", profile: "nbook.bots.general", persona: "general/persona.md"}`；头像是中性简笔头像，取 S2 评审板上开发者选定的那张。
- 内置资源放进 `bots/backend/builtin/`，`scripts/pack-app.ts` 已复制整个 builtin 目录（280-281 行，已核实），不用改脚本，但打包产物里要核对含新文件。
- 记忆引导块 `memory_guide` 对通用预设同样生效（它挂在 `nbook.bots.memory` 扩展上，不绑岗位）。
- `NewBotDialog.vue` 的预设卡列表读 `bots.presets` 贡献，新增预设自动出现；不加新 UI。
- 星璃岗位 Profile 的 `VERSION` 不动；新 Profile 自带版本号起 "1"。

## 界面静态稿范围

只出一张评审板：bot 首屏加头部替身（含联系人卡），并在同一板里出“助手”的简笔头像候选。桌面猫与模型添加反馈条都不出稿（前者移出本 Task，后者不做）；其余沿用现有组件。静态稿从现有组件截图起步，不另起样式；评审板按 design-review 发布，答复读 values、note 与 comments。
