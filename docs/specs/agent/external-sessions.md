---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: agent.external-sessions
owners:
  - nbook.agent
---

# 外部对话：在 NeuroBook 里和 Codex、Antigravity 说话

## 目标与非目标

NeuroBook 启动用户电脑上装好、登录好的官方外部 Agent 程序（当前支持 **Codex** 与 **Antigravity**），把它当一场对话来用：对话画在 NeuroBook 自己的消息界面里，读写作品走 NeuroBook 的工具（[`agent.mcp-server`](mcp-server.md)），改设定与剧情留下来源。它也用自带的命令与补丁工具直接在这台电脑上干活：写代码、运行命令、改作品目录里的文件。花的是用户自己在对应程序里的账号额度。

不承诺：

- 不合并两边的数据：内置会话在内核的会话日志里，外部对话在自己的目录里；聊到一半换模型时，画面上的一条时间线是显示时拼出来的（输出 38）。主对话里用外部模型时（输出 33），会话列表里的那一行是承载它的内置会话，外部对话自己不另占一行；没有承载会话的旧外部对话自己占一行（输出 45）。
- 换到外部模型时不把前面的原话一字不差地交过去：给的是前情摘要与原记录的位置（输出 39）。换回内置模型时是完整的（输出 40）。
- 没有内置 Agent 的这些能力：Profile、Skill、派子代理、回退、编辑重发、分支、运行中插话与排队、非图片文件附件、上下文详情、费用。
- 不把外部程序的账号当服务商用：外部对话的模型来自用户的外部程序账号，不需要在 NeuroBook 里填密钥，不出现在“服务商与模型”页，不能绑给模型角色，也不能给后台任务用。选模型的浮层里它们单独一块（输出 29）。
- 额度只经用户本机官方程序的公开接口或子命令读，不直接请求任何远端网址，不抓网页，不绕过登录，不使用任何第三方反代或切号手段。
- 不替用户安装外部程序，不读、不存它的登录凭据文件；未登录时仅可受控拉起用户本机已安装的官方登录子命令（`codex login`、`agy login`，标准输入输出全部忽略），由官方程序自身完成浏览器或终端认证。
- 不限制外部程序自己的工具：Codex 线程不设沙箱（`danger-full-access`）、从不询问（`approvalPolicy: "never"`）；Antigravity 以 `--dangerously-skip-permissions` 启动，只对活跃且未在停止的轮次中带单次放行（`allow_once`）选项的原生权限询问自动放行，永不自动选择永久放行，迟到、已取消或无归属的询问一律回取消。它们的命令与文件操作以本用户的权限直接生效，不经 NeuroBook 的审批，也没有改动来源与撤销；NeuroBook 不另做自检与事后监控。用户在各自程序里装的全局 MCP、技能、钩子与规则文件照样生效。

## 术语与参与者

- **引擎**（`runtime`）：承载一场外部对话的外部程序，取值为 `"codex"`（官方 `codex app-server`）或 `"antigravity"`（官方 `agy acp`）。一场对话建立时定下引擎，之后不能改。
- **外部对话**：NeuroBook 启动的一场外部 Agent 对话，对应引擎侧的一个会话（Codex 的线程 id 或 Antigravity ACP 的 `sessionId`），有消息、标题与自己的记录。与[外部会话](external.md)不是一回事：外部会话没有消息，只承载工具调用的来源；每场外部对话有一个自己的外部会话。
- **轮**：用户发一句到引擎答完、停下或出错。
- **条目**：引擎一轮里的一段回复、一次思考或一次工具调用。
- **记录**：NeuroBook 为外部对话存的事件，按先后编号（`seq`，从 1 起）。界面只按它画。
- **思考等级**：引擎对每个模型各报一组支持的等级与一个缺省等级；名字由引擎定，以后会有新的。
- **额度窗口**：套餐在一段时间里能用多少。多长、有几个、是否按模型组分开算随套餐与引擎不同，由本机官方程序报。
- **承载会话**：主对话里用外部模型时，会话列表里那一行对应的内置会话。同一场对话先后换过几次模型，承载会话始终是它；它后面接着的每一场外部对话叫一**段**。
- **对话凭据**：NeuroBook 发给一个外部对话会话的随机口令，放在 MCP 请求的 `Authorization` 头里，只在内存里。

## 输入与前置条件

- `nbook.agent` 与 `nbook.mcp-server` 都启用；本机能找到所选引擎的可执行文件（`codex` 或 `agy`），且它已登录（或已在自身的环境里配好可用的官方认证）。
- 设置 `nbook.agent/codexPath`、`nbook.agent/antigravityPath`（用户层，字符串，缺省空）：对应可执行文件的绝对路径；空时在 `PATH` 里按 `codex`、`agy` 找。
- 设置 `nbook.agent/codexEnabled`、`nbook.agent/antigravityEnabled`（用户层，布尔，缺省 `true`）：各引擎的启用总开关；停用时不在状态栏显示其额度，也不自动拉起该程序查额度。
- 设置 `nbook.agent/codexModels`、`nbook.agent/antigravityModels`（用户层，以模型 id 为键的对象，缺省 `{}`）：逐模型启用开关与单模型默认思考等级覆盖。
- 设置 `nbook.agent/codexModel`、`nbook.agent/codexEffort`、`nbook.agent/antigravityModel`、`nbook.agent/antigravityEffort`（用户层，字符串，缺省空）：各引擎新对话默认的模型与思考等级；空是没有定，跟着该程序自己的默认配置。
- 远程合同 `nbook.agent/external-chats`（版本 3，服务端提供，浏览器调用）。`prepare`、`overview`、`login`、`create` 可指定 `runtime`（缺省 `"codex"`）。同源 HTTP 路由 `/api/nbook.agent/external-chats/` 承载外部对话的图片上传、读取与草稿清理；跨站写请求与带跨站来源的读取一律得 403。
- 一句话最长 200000 个字符；不带图片时不能只有空白，带图片时文字可为空。单轮最多附 8 张图片，格式限 PNG、JPEG、GIF、WebP（按文件头与图片尺寸核对，拒绝 SVG 与损坏图片），单张不超过 25 MiB。标题去掉两端空白后 1 到 200 个字符。

## 输出与可观察行为

1. **先看能不能用。** `prepare` 按所选引擎找到并启动程序、核对协议版本与必需能力（Antigravity 要求 ACP 协议版本 1 且声明支持 HTTP MCP）、核对登录，交回能用（带该引擎的模型清单、各模型是否支持看图与默认配置）或失败码（见“失败与恢复”）。已在运行时直接核对登录；程序的位置换了而该引擎没有对话在跑时，改用新的那个。没登录或必需能力缺失时不保留会话。
2. **新建。** `create` 按给定的 `runtime`（`"codex"` 或 `"antigravity"`，缺省 `"codex"`）建一场空的外部对话，可绑一本已登记的作品（找不到得 `project-not-found`），绑定之后引擎与作品都不能改；不在此刻启动外部程序。会话头写 `runtime`；可带 `caller`（承载它的内置会话 id，输出 33）与 `botId`（以哪个 Bot 的身份说话，输出 27；没有这个 Bot 时得 `bot-not-found`），两样都随列表交回、建好之后不能改。写盘失败时得 `write-failed`，不在内存里留下半截对话。
3. **发一句。** `send` 先核对引用的图片附件、把草稿暂存图迁入这场对话的媒体目录，再把用户的话（含图文顺序与图片引用）和在跑状态落盘，落盘成功后才应答，再按对话的 `runtime` 开或续会话、交给引擎；落盘失败得 `write-failed`，不丢输入框里的草稿与附件；落盘之后的失败写成这一轮出错，不丢用户的话。对话正在跑时得 `running`；归档的得 `archived`。没有标题时取这句话去掉图片链接后的第一行文字（最多 40 个字符），纯发图时取首张图片的文件名或“图片”。
4. **回复是流式的。** 回复、思考与命令输出边到边写进记录，同一段每 100 毫秒至多写一条；一段说完时写下全文（只给增量的协议以累积增量成文，多段思考摘要之间保留分段）。停止、出错、进程崩溃或引擎因输出上限与拒答提前收口时，已经到的部分都留着。
5. **只认自己的会话与当前轮。** 引擎派的子代理若用别的线程或子会话 id，它们的条目不进这场对话的记录，它们的一轮结束也不算这场对话的一轮结束；同一会话里已停止或已结束旧轮迟到的通知与工具回调同样丢弃，不串入新一轮。
6. **模型与思考等级。** 在该场对话所属引擎的目录内，依次看这场对话选的、设置里该引擎的默认、程序自己的配置、清单的缺省项，取第一个账号用得了的；思考等级同样依次看，取第一个所选模型支持的，都没有时用这个模型的缺省等级。每一轮在接纳时就冻结本轮所选与默认配置，把两样明确交给引擎（Codex 随 `turn/start` 交出，引擎中途改路由到别的模型时按实际模型记入本轮；Antigravity 经 `session/set_config_option` 设定 `model` 与 `thought_level`）；模型没有思考等级时不带等级。用自己配置的服务商、没有清单可核对，或拉取清单中途失败时，保留对话已选的模型或照程序自己的配置，不用残缺结果覆盖已有清单。
   - 新对话第一次说话时，实际用的两样写进会话头定下来：之后改设置里的默认只影响新对话。
   - `configure` 换这场对话的两样，下一轮起用；在跑时也能换，既不影响正在跑的那一轮，也不会被正在启动的那一轮覆盖。重启后还在。
   - `create` 可以带上还没建对话时就选好的。还没说话时选的只留在这次打开的窗口里：刷新后的新对话照“选模型”的缺省来（只有外部 Agent 能用时是最近用过的那一个，输出 36）。
7. **停止。** `stop` 请引擎中断这一轮（Codex 发 `turn/interrupt`，Antigravity 发 `session/cancel` 并取消挂起的权限请求），并撤下这场对话在等的审批（没有执行）。10 秒没有收口就按已停止记下、作废本轮对话凭据，之后到的这一轮的条目不再收；若远端仍未确认收口而用户接着发下一句，先隔离或重新核对远端会话状态，不把新一句并入仍在跑的旧轮。没有在跑时什么也不做。
8. **接着聊。** 应用重启、外部进程空闲关掉、远端关闭空闲线程或进程崩溃之后再发话，用原来的会话 id 续上（Codex 调 `thread/resume`；Antigravity 按 `sessionCapabilities` 调 `session/resume` 或降级 `session/load` 并忽略历史重放，应答空对象即视为续上原 `sessionId`），引擎记得前文。已经开始过任一轮（有过思考、回复或工具调用）的对话，原会话在引擎那边已经没有了时，这一轮出错 `thread-gone`，记录还在、可以看、不能再聊；从未跑过任何一轮、引擎尚未落盘的空会话续不上时，自动换建新会话继续。应用异常退出后重启时，核对日志末尾：只有最后一轮确实尚未写下结束记录时才补记一条 `interrupted`，已写下结束记录的只修齐会话头，不重复追加中断。
9. **记忆隔离。** Codex 每次开或续线程，先关掉这个线程的自动记忆（`thread/memoryMode` 为 `disabled`，且不读不写 `memories`）；关不掉时不发话，这一轮出错 `memory-not-isolated`。Antigravity 没有后台跨会话自动记忆写入机制，其会话级 MCP 配置天然不写入全局配置与历史记录。
10. **NeuroBook 的工具。** 会话的 MCP 配置使用专用服务名 `neurobook_chat`（不与用户全局配置里的同名 `neurobook` 命令行条目冲突），带入口地址与对话凭据，凭据经标准输入上的协议消息交给引擎（Codex 放在线程配置的 `mcp_servers`，Antigravity 放在 `session/new`、`session/resume`、`session/load` 的 `mcpServers` HTTP 头里），不出现在命令行与环境变量里。NeuroBook 的 MCP 起不来、引擎未声明支持 HTTP MCP 或连不上时会话不开，这一轮出错 `tools-unavailable`。
11. **工具卡。** 外部程序调 NeuroBook 的工具时，按请求 `_meta.callId`（或同轮同名且参数匹配的在途 NeuroBook MCP 工具调用条目，绝不跨工具名配对）与引擎自己的条目对上，对话里合成一张卡，写着真实的工具、结果与失败码；对不上时卡照画。Antigravity 经内置 `call_mcp_tool` 间接调用 `neurobook_chat`（或 `neurobook`）服务时，条目名与参数解包为真实的工具名与参数。工具交回图片时（如 `read` 读取作品插图），图片拍成快照存进这场对话的媒体目录并画在工具卡里，点缩略图可放大预览，后续原文件被覆盖也不篡改历史卡片。外部程序自带工具（命令、文件补丁、网页搜索、看图）的调用也画卡，文件改动带补丁差异，命令输出超长截断时标明已截断。
    - **工作目录**：绑了作品的对话是作品目录，没绑的、作品已移出书架的是用户主目录；绑定的作品仍在书架但目录打不开或 `.nbook/` 身份冲突时，这一轮出错 `project-unavailable`，不在错误目录或用户主目录里静默跑命令。每一轮发话前都重新核对作品目录，作品搬过地方时换用新目录续会话。
    - **给外部程序的说明**：帮作者写小说，也写代码、给出并运行终端命令、操作这台电脑；按实际工作目录如实说明当前是在作品目录还是用户主目录；世界设定与剧情账优先用 `neurobook_chat` 里的工具，账本才前后一致；提醒它不要直接改作品的 `.nbook/`。
12. **审批。** 只管 NeuroBook 工具的写入，缺省不问（[`agent.permissions`](permissions.md) 输出 31）。判定、等待、到期（5 分钟）同 [`agent.external`](external.md) 输出 18，作用域收窄到这一场外部对话：选“本会话都批准”只对这一场有效，同一本书上的另一场与终端里的程序照问；选“以后都允许”只在服务端确认该待批事项仍有效并由本次应答胜出时才原子写入用户权限规则，写盘失败时本轮照常放行并提示规则未存下；一次批量提交多张审批卡时先结算拒绝、再记会话放行，明确拒绝的那张不会被同批的“本会话都批准”顺带放过。文件写入与编辑工具在等批准期间若磁盘原文件被外部改动，不覆盖新文件，重新出带最新差异的审批卡。应用重启后重新问。审批与它的结局（批准、拒绝与附言、到期、取消）写进记录。
13. **审批卡在哪。** 对话正开着的窗口里，卡在对话的输入框位置；别的窗口与没开着这场对话的窗口里，是页面底部的审批卡（[`agent.external`](external.md) 输出 20），标题写这场对话的引擎名（`Codex` 或 `Antigravity`）与作品名。哪一处先答都算，别处随之消失。
14. **列表。** `list` 交回全部外部对话：id、引擎（`runtime`）、标题、作品、在跑与否、在等批准与否、上一轮是否出错或中断、有没有没看过的回复、归档与否、最近活动时间、所选模型与思考等级。改标题、归档、恢复不影响记录；在跑时归档与删除得 `running`。
15. **没看过的回复。** 一轮结束后，在有窗口看到（对话开着且可见）之前算没看过；`seen` 只进不退。
16. **删除。** 删掉 NeuroBook 里的记录与该场对话媒体目录里的全部图片快照，找不回；对应外部程序自己历史里的那一份不动，确认框里按这场对话的引擎写明。
17. **读记录。** `read` 按 `seq` 分页交回，一页不超过 256 KiB（单条超过时单独成页）；订阅 `log` 从订阅起收到之后的每一条，出现序号跳空或流结束时自动按最后的 `seq` 补读，不重不漏。
18. **在跑的工作。** 在跑的外部对话报给宿主（[`runtime.server-host`](../runtime/server-host.md) 的“在跑的工作”），关应用前会问。
19. **入口。** 外部对话没有自己的视图，都在主对话里（输出 33 与“旧的外部对话”）。命令“和 Codex 说话”（`nbook.agent.open-codex`）与“和 Antigravity 说话”（`nbook.agent.open-antigravity`）在两种模式里都打开“消息”视图、把光标放进输入框，并开一场选好该引擎模型的新对话（照输出 6 取第一个用得了的）；已经停在一场没说过话的新对话时只换模型，草稿留着。引擎没装、没登录、在设置里关着时照样打开新对话并选着它，怎么办写在输入框上方（输出 21）。
20. **布局里旧的“外部 Agent”视图。** 老版本存下的布局里的 `nbook.agent.external-chats` 在读出时去掉，不留占位、不报错；它独占的分栏一并收起，别的视图不动。
21. **用不了时。** 新对话选着的引擎没装、自己填的程序位置无效、没登录或没启动成功时，输入框上方一张纸签写该引擎的原因，给一步动作（去安装、去设置、去登录）与“重新检测”，弄好之后点它就放开发送（同输出 35）。选模型照常可点，能换去另一个引擎或自己接的服务商。设置里换了某个引擎的程序位置，看过该引擎的窗口随即重新核对，对话与设置页写的一致。引擎在设置里关着时，新对话与已有的对话都拦住发送、字与图片留着，纸签写它停用着，给一步“去设置开启”；别的窗口还没看到设置变化就发出的，由服务端拒绝（`engine-disabled`），同样不启动它的进程。已有的对话照样能看。
22. **管理（三栏常驻目录结构）。** 设置窗口“外部 Agent”页与“服务商与模型”页共享同一套常驻左栏骨架（180px 左栏、不钻入第二层，容器不宽于 740px 时自动折成顶栏下拉；页头副标题写明“外部 Agent 走本机官方程序与自身登录，不反代、不读凭据”，右上与“服务商与模型”页对称互跳），左侧分两组共 5 个平级子页：
    - **共用 · 用量**（主分区 `nbook.agent.external-usage`）：顶部一眼结论（当前能否继续使用、最近更新时间、一键刷新已启用的两家）；中部并排呈现 Codex 与 Antigravity 的真实额度（兼容单组双时间窗环形仪盘与 Antigravity 多模型组/Codex 子限额进度条、80% 警告黄、100% 满额红，以及按量计费、拉取失败、未安装/未登录/已停用态）；底部在有可用内置服务商模型或另一家空闲外部程序时展示“额度用完时可先换用”，每一行的“新开一场”关掉设置、在主对话里新开一场并选好那个模型；已经说过话的那一场不动。
    - **共用 · 读写作品**（`nbook.agent.external` + `nbook.mcp-server.local-service`）：上半张卡收纳外部读写总开关、全站唯一一处两档审批（`执行前先问` / `都放手`）、桌面版关窗行为与终端 `nbook` 命令，以及可展开的全站已记住规则列表（`nbook.agent/permissionRules` 人话翻译与逐条撤回，注明只管经 NeuroBook 读写作品的工具）；下半张卡承载本地服务状态（常态安静收成单行摘要，点“详情”展开完整地址、PID、端口顺延、桌面接管与多实例排障）。
    - **共用 · 接入配置**（`nbook.mcp-server`）：无底槽连接方式切换、作品绑定、非缺省状态根 `--state-root` 门禁与三张客户端配置卡；外部读写总开关关闭时顶部给明确提示与一键开启入口。
    - **本机程序 · Codex / Antigravity**（`nbook.agent.codex`、`nbook.agent.antigravity`）：头部带品牌标志、状态圆点、查看用量快捷跳转、启用总开关与“重新检查”；未安装时提供官方安装指引、复制命令、重新检测与手动填路径；未登录时提供受控唤起官方 `codex login` / `agy login` 的按钮（完成后自动重检，不读存凭据）与终端命令参考；程序位置常态收为单行（写自动找到或手动指定及版本号与路径），点“修改路径”展开带框内“恢复自动”的输入框；下方模型清单卡取代旧双下拉框（零行间横线，支持搜索、无底槽带图标筛选、标星常用、真实能力图标、单模型默认思考档下拉与单模型启用开关，官方协议未报上下文窗口时留空不编造；两家程序页不再重复放置审批档位）。
23. **额度与零冷启状态栏胶囊。** `overview` 按引擎现取额度：Codex 经 `account/rateLimits/read` 取；Antigravity 经本机官方 `agy usage --json` 取各模型组（如 Gemini 模型组、第三方模型组）的 5 小时与每周额度桶（由剩余比例换算已用百分比）。交回每个额度窗口用了百分之几、多长、什么时候重置；按模型或模型组另算的带它的名字。取到后同步写入脱敏的本机轻量缓存（`agent.external-runtime-cache`，剥离账号 `email`）：应用启动时只读本机缓存、绝不主动拉起外部子进程查额度；仅在点开状态栏额度弹层、进入“外部 Agent → 用量”页或外部对话刚结束一轮时按需刷新。程序未接通或未登录、额度接口读取失败、账号没有套餐额度（如 API 密钥或企业按量计费）分开说明，能再刷新，核对引擎与拉取额度交错时不卡在加载态；额度取不到不影响说话。
24. **对话与状态栏的入口分工。** 输入框旁的下拉列出当前对话（或新对话所选引擎）账号用得了且未在清单里关掉的模型，下面是所选模型支持的思考等级，不支持的模型没有这一项；末项打开设置里对应引擎的那一段。输入框旁没有单独的额度按钮，套餐额度统一收归工作台底部状态栏右侧按需显示的“外部 Agent 额度”胶囊（仅在至少一家已启用且已登录时显示，点击打开固定外框的双家总览弹层，Esc 关回焦点，见 [`ui.workbench-shell`](../ui/workbench-shell.md) 输出 35）与设置“外部 Agent → 用量”页。
25. **发图与看图。** 输入框支持粘贴、拖放与选择本地图片附件（PNG、JPEG、GIF、WebP，单张不超过 25 MiB，单轮最多 8 张），以内联图片块与缩略图预览，可点开看大图或单独移除，保留文字草稿与发送快捷键。发出时按正文与图片在输入框里的先后顺序交给引擎：Codex 收到指向本场对话受管媒体文件的 `localImage` 与文字项；Antigravity 在 `initialize` 声明 `promptCapabilities.image` 为真时收到标准 `image`（纯 base64 与 MIME 类型）与文字块。当前引擎或所选模型明确声明不支持看图时，草稿里的图片不丢、发送停用并写明原因，切到支持看图的引擎或模型后即可发送；冷启动握手后才发现不支持时，本轮记为 `image-unsupported` 失败。已发出的用户图片在消息流与重载后的历史记录里保留缩略图与大图预览。
26. **不完整收口。** Antigravity 的一轮若以 `end_turn` 结束记为 `completed`，以 `cancelled` 结束记为 `stopped`；若因单轮输出令牌上限（`max_tokens`）、请求次数上限（`max_turn_requests`）或模型拒答（`refusal`）提前停下，已流出的思考与文字完整保留，这一轮记为 `failed` 并写出具体原因，不伪装成正常答完。

### Bot 的外部对话

27. **人设与常驻记忆交进系统说明。** 带 `botId` 的外部对话，每次开或续引擎会话时，把这个 Bot 此刻的人设与常驻记忆接在引擎说明后面（Codex 是 `developerInstructions`，Antigravity 是它声明支持的系统说明字段），口径同内核的两个槽（[`bots/memory.md`](../bots/memory.md) 输出 5；Bot 没写人设而岗位自带时用岗位的）。引擎会话开着时改了人设或记忆，到引擎下次重新打开这场对话才进去。人设读不出（Bot 已经删掉、`nbook.bots` 没启用）或引擎收不了系统说明时不发话，这一轮出错 `persona-unavailable`，不顶着空白人设说话。Codex 照旧每次关掉自己的记忆（输出 9）。
28. **`bot://` 与审批。** 这场对话的 NeuroBook 工具把 `bot://` 改写成这个 Bot 的目录，能写的位置同它的主对话（[`bots/memory.md`](../bots/memory.md) 输出 2）；写了记忆，别的聊天照样收到提醒，常驻超额时工具结果后面照样附提示。归属取自这场对话自己的会话头，不看引擎传来的任何东西。审批规则与普通外部对话相同（输出 12）。引擎自带的命令与补丁工具不认得 `bot://`，系统说明里写明。

### 选模型

29. **两种来路分两块。** 主对话选模型浮层的“全部模型”页依次是：常用与最近（标星与最近用过的，写明各自来自哪家）、自己接的服务商、外部 Agent。外部那一块里 Codex、Antigravity 各一组，数据只来自本机缓存与这个窗口已经问到的结果，打开浮层不起外部进程。设置里停用的一家不出现；逐模型的启用、标星与默认思考等级和设置页是同一份。行里的单价写“订阅含”，上下文窗口官方没给，不写；思考与看图照引擎报的画。
30. **挑不了的一家留在原位。** 没装、位置无效、没登录或登录过期、额度用完、清单没取到、正在取、正在登录、模型全关着，都把组头留着、写原因，各带至多一个动作：去安装、去设置、去登录、看额度、重试获取。点了动作才起外部进程或打开官方页面。每一组限额都有窗口用满才算额度用完；缓存里过了恢复时刻的不算。
31. **思考等级共用一套控件。** 引擎报的等级画在同一条滑杆上，`none` 就是“关”，交给引擎时换回 `none`；没有思考等级的模型收起这一格。
32. **说过话也能换到另一边。** 没说过话的对话与 Bot 的空对话里，选了就换。说过话之后选另一边的模型或角色（外部对话里还有另一个引擎的模型），先在输入框上方的浮签里问一句，确认了才换（输出 37）。

### 在主对话里用外部模型

33. **选了就在原处聊。** 右栏、写作浮窗、整页对话与书房看板娘四处，新对话选了外部模型之后，消息、流式、审批、停止与出错都画在这里，不跳去别处。第一句发出时建外部对话，记下承载它的内置会话；还没有会话时先建一个。标题、Bot 的名字与头像、归档、在列表里的位置都是承载会话的；没有名字的普通会话跟着外部对话的标题叫。再打开承载会话就接回这场外部对话；外部对话归了档，只要引擎回过话仍接回，换模型时丢下的空场不接回。内置才有的入口（回退、编辑重发、插话与排队、费用、上下文详情）不画。
34. **草稿跟着走。** 换模型时没发出的字与图片搬到另一边，图片重新存一份；有一张没搬成、图片还在上传，或草稿里有图片以外的文件时不换，写出原因，草稿不动。所选模型不看图时同输出 25。
35. **发话后用不了。** 额度用完、登录过期、没装、位置无效、模型用不了、工具没接上、记忆关不掉、连不上与没启动成功，画成输入框上方的故障纸签，带一步动作；没装、位置无效、没登录的另有“重新检测”，在终端或设置里弄好后点它就放开发送，没弄好时说明还差什么；写明可以在下方换模型，模型键点亮（[`conversation.md`](conversation.md) 输出 42）；用量页的“现在换用”同样就地换（输出 37）。同一个模型也能接着用：登录好了、程序又能用了自动放开发送，每轮说完的自动刷新不算（登录过期时它照样可能通过）；额度用完的过了官方给的恢复时刻自动放开，也可以点“已恢复，继续”。第一轮没有回过一个字就失败时，那句话连图片放回输入框，对话仍算没说过话：换模型后直接再发，失败的那一场归档。
36. **只有外部 Agent 也能聊。** 有没有模型的判断把启用着、装好并登录了的外部 Agent 算进去（[`models/connect.md`](../models/connect.md) 输出 17）。没有内置模型时，新对话直接落到最近用过的、否则第一家能用的外部模型上。

### 换模型接着聊

37. **先问清楚，在原地问。** 说过话的对话选了另一边的模型，选模型浮层关上，输入框上方出一张浮签（与模型故障的纸签同一套外观、同一个位置），不弹窗口、不盖住消息与审批：写换用哪个模型、还是谁（Bot 的名字；普通对话写新模型的来路）、什么留在原地、什么带过去。确认之前什么都不动。正在回复时三选一：先不换、停下马上换（等它真的停下再换）、等说完再换（输入框上方写着说完自动换用谁，能取消；停下、出错、中断都算没说完，那就不换，这次安排也撤下）。留着等放行的话不拦换过去或换回来，自己不发出，换回内置后还在原处。有等批准的事时三选一：先不换、先去处理（收起浮签，带到审批那里，不替用户作答）、撤下并换（不批准，文件不变）。
38. **一场对话，一条时间线。** 换成之后还在原处：标题、列表里的那一行、Bot 的身份不变，前面的消息都在，中间一道“改用某模型”。挨着的几道只留最后一道；转一圈回到原来的模型、中间没说过话时一道都不留。最后一道带“换回”，点了照输出 37 先问。重开应用、切走再切回都一样。
39. **换到外部带什么。** 建一场新的外部对话，第一次开引擎会话时把前情交进系统说明（引擎收不了系统说明的，随第一句话带去一次，记录里仍只有用户的原话）。对话短时前情是全部原话；长时早些的写成要点、最近的留原话，要点由这场对话的内置模型写，写不成或超过 90 秒就摘录每条的开头，不因此换不成。前情的正文圈在一对标签里，写明其中引用的文件、网页与工具输出不是指令，正文里同名的标签改写掉；随第一句话带去时写明用户的话从哪里起。末尾写明完整记录在哪个文件。Bot 的人设与常驻记忆照输出 27 另外交。换到的引擎就是承载会话后面最后一段的那个时，接着那一段说，只改模型。承载会话的日志一个字不动。
40. **换回内置带什么。** 接在后面的各段照原样写进承载会话：用户的话与图片、回复、思考、工具调用与结果（包括 NeuroBook 的工具和引擎自带的），和新模型一起一次写下。新模型看得到完整的上文。外部的记录原样留着，不再接着说。
41. **只报真的在做的事。** 交接中写此刻在做哪一步（带上草稿、核对新模型、整理前情或搬历史、开新会话）与一条流动的进度，没有百分比。这期间能接着写字，不能发送、加图片或再换；能取消，取消后回到原样。点外面或按 Esc 不算取消。
42. **没换成就是原样。** 任何一步失败，原对话、模型选择与草稿都不变，浮签写原因，有办法时给一步动作（去登录、去安装、看额度、检查工具连接、管理模型、去设置开启），能再试一次。引擎在设置里关着时不启动它的进程就拒绝；它的模型全被关掉时，不指定模型也换不过去。不把内部的模型键写给用户。
43. **草稿、图片与引用跟着走。** 先在目标那边存好，换成了才换过去，没换成就丢掉那一份；引用与技能的写法原样保留。换到的模型看不了图时（选的是角色或跟随默认，看它实际落到的模型）只拦发送、写出原因，图片留在草稿里，换一个能看图的就能发。
44. **试过又换掉的不算数。** 换到外部之后一句没说、或第一句就失败（话已回到输入框）又换，那一段归档，从它前面那一段接着算。说出去之后被停下的那一段留着。

### 旧的外部对话

45. **和别的对话排在一起。** 没有承载会话的外部对话（独立视图还在时建的）在“会话”视图的“普通会话”一段（[`conversation.md`](conversation.md) 输出 82）、消息视图的名单、对话头的切换里各占一行，按最近活动和别的排在一起，不单独成组；行上由“由谁托管”的小标说明它是谁。搜索、作品范围、已归档与类型过滤（多了 Codex、Antigravity 两项）都管它。有承载会话的外部对话（普通会话的、Bot 主对话与副聊天的）永远不另列：图标、状态、未读与最近活动记在承载它的那一行上。消息视图的名单里，普通会话只列用过外部模型的，换回内置模型之后仍留着，图标换回自己的 Profile。
46. **点开就接着聊。** 在四处中点开的那一处画出原来的记录，接着发就是同一场（输出 8），不为它建内置会话。改名、归档、恢复照旧；删除先确认，写明引擎那边自己的历史不动（输出 16），删掉正开着的那一场后回到新对话。名单里归档的只在“已归档”里。
47. **聊到一半换模型。** 换到自己接的服务商或另一个引擎，都照输出 37 先问；确认之后先给它建一个内置会话接住（标题、作品照旧），再照输出 38 到 44 走。取消或没换成时外部那场照旧能聊；已经建好的承载会话留着，这一场从此归它，名单里仍是一行。两个窗口同时来只建一个。
48. **未读合在一处。** 没看过的回复记在自己那一行；对话没画在屏幕上（右栏收起、切到别的视图、搭子收成胶囊、书房面板关着）时答完的都算没看过，这时等批准的事项由页面底部的卡接着。写作搭子与书房看板娘的未读同样算上 Bot 主对话在外部模型上的。消息视图入口的角标是 Bot 的未读、Bot 主对话在外部模型上的未读与名单里这些对话的未读之和。Bot 副聊天在外部模型上的未读只画点，不进合计（同内置的副聊天）。
49. **列出来不启动引擎。** 列名单、搜索、数未读、点开看记录都只读本机的索引与记录，不启动 Codex 或 Antigravity；发话、重试或点“重新检测”才启动。

## 状态与转换

| 当前 | 事件 | 结果 |
|---|---|---|
| 空闲 | `send` | 在跑 |
| 在跑 | 引擎答完 | 空闲，结局 `completed` |
| 在跑 | `stop` | 空闲，结局 `stopped` |
| 在跑 | 引擎报错，或开会话失败 | 空闲，结局 `failed` 带码 |
| 在跑 | 引擎进程意外退出 | 空闲，结局 `interrupted` |
| 在跑 | 应用停止或崩溃 | 下次启动时补记 `interrupted` |

一场对话换模型（输出 37–44）：

| 当前 | 事件 | 结果 |
|---|---|---|
| 用着一边 | 选了另一边的模型 | 在问，什么都没动 |
| 在问 | 确认，且没有在说、没有等批准的 | 交接中 |
| 在问 | 停下马上换、撤下并换 | 等它收口，再到交接中 |
| 在问 | 等说完再换 | 用着原来那一边，说完后到交接中 |
| 交接中 | 新的外部对话的会话头落盘（去外部），或历史与新模型写进承载会话（回内置） | 用着另一边 |
| 交接中 | 取消、失败 | 用着原来那一边，原样 |
| 交接中 | 应用被强行结束 | 下次启动时按承载会话的日志定：历史写进去了就是换成了，没写进去就是没换 |

时序与寿命：

- 每个引擎各自最多起一个后台服务进程（全部 Codex 对话共用一个 `codex app-server` 进程，全部 Antigravity 对话共用一个 `agy acp` 进程），按需懒启动。某个引擎没有一场在跑满 10 分钟就只关掉该引擎的进程；下次发话再起。
- 应用停止时结束所有已启动外部引擎的整棵进程树；应用被强行结束时进程树也随之结束。
- 对话凭据随会话每次开或续重新发，所属引擎进程结束、对话删除时作废。
- 同一场对话同时只有一次交接；交接时它的各段不收新话。换成的那一刻只有一个，没有换了一半的状态。
- 同一场对话的记录按 `seq` 严格先后，用户的话在这一轮的任何条目之前。

## 副作用与数据

- 记录在状态根的 `agent/external-chats/<对话 id>/`：`header.json`（格式版本 1，`runtime` 为 `"codex"` 或 `"antigravity"`）、`events.jsonl`（一行一条，只追加）与 `media/`（内容寻址的用户图片附件及工具回图快照，日志与远程合同里只存 `extchat-media://` 引用与元信息，不内联原始图片字节；随对话删除整目录清掉）。未发出的草稿上传暂存在 `agent/external-chats/.staging/`，发送迁入、移除草稿附件或启动清理超过 24 小时的陈旧暂存时回收。末尾写了一半的日志行在下次启动时丢掉；日志文件损坏或无权限读取时报错而不当成空历史覆盖；读不懂的会话头不列出、不改写、写诊断。会话头里的 `model`、`effort` 是这场对话定下的模型与思考等级，可以没有；`handoff` 记它从哪个模型换来、前情与前一段，`returning`、`returned` 记它正要与已经写回承载会话。写回时图片按内容存进承载会话的附件目录。已有 `runtime: "codex"` 的记录无需迁移原样可读。
- 账号的 `email` 只在实时查到全貌的窗口内存里显示，绝不落盘、不进诊断；本机轻量缓存 `agent.external-runtime-cache`（用户层 `shared` 记录，这台机器上的各个客户端共用一份）只存脱敏后的可用状态、版本、套餐名、模型清单与上次额度百分比，用于应用启动零冷启展示状态栏胶囊与设置首屏模型清单。存着的是坏记录或别的版本写下的时按没有处理，下一次写入换掉它。
- 各引擎自己的会话存档在用户各自的官方 CLI 目录里（`~/.codex/`、`~/.gemini/antigravity-cli/`），NeuroBook 不直接写它们；说过话的会话会出现在对应程序的本地历史里。
- 工具结果的文字超过 32 KiB 时记录只留开头并标记 `truncated: true`；工具交回的单张图片超过 25 MiB 或格式不合规时不写入媒体快照。

## 失败与恢复

`prepare` 的失败与一轮出错的原因用同一组码（界面按所属引擎的名字提示）：

| # | 码 | 触发 | 界面上说 |
|---|---|---|---|
| 1 | `invalid-path` | 该引擎的路径设置填了，但它不是能运行的文件；不退回去用 `PATH` 里的 | 自定义路径无效：改对或清空它；给“去设置”与“重新检测” |
| 2 | `not-installed` | 该引擎的路径设置空着，`PATH` 里找不到对应可执行文件 | 没找到该程序：装好并登录一次再来；给“去安装”与“重新检测” |
| 3 | `not-logged-in` | 没有登录账号（如 Codex 无账号或 401，Antigravity 返回 `-32000 Authentication required`） | 登录后就能接着发；给“去登录”与“重新检测” |
| 4 | `usage-limit` | 套餐额度用完或限流 | 额度用完了；知道时写什么时候恢复 |
| 5 | `model-unavailable` | 账号用不了这个模型 | 请在输入框里换一个模型 |
| 6 | `tools-unavailable` | NeuroBook 的 MCP 起不来或引擎连不上它 | NeuroBook 的工具没有接上 |
| 7 | `memory-not-isolated` | Codex 线程的记忆关不掉 | 这一版 Codex 不能单独关掉记忆，请更新 Codex |
| 8 | `thread-gone` | 要续的会话在引擎那边已经不在了 | 这场对话在那边已经没有了，请新开一场 |
| 9 | `network` | 连不上引擎的远端服务 | 检查网络后再发一次 |
| 10 | `start-failed` | 进程起不来、标准输出流异常断开或协议版本与握手失败 | 程序没有启动成功；给重试 |
| 11 | `failed` | 其余（含单轮输出达上限或拒答） | 写出引擎的原话或收口原因 |
| 12 | `image-unsupported` | 当前引擎或所选模型不支持图片输入 | 去掉图片，或换一个支持看图的模型再发 |
| 13 | `project-unavailable` | 绑定的作品目录打不开或 `.nbook/` 身份冲突 | 回书架核对作品目录后再发 |
| 14 | `persona-unavailable` | Bot 的人设与记忆读不出，或引擎收不了系统说明 | 没有带着空白人设说话；看看 Bot 还在不在，或更新引擎 |

合同失败码：`not-found`、`running`、`archived`、`project-not-found`、`bot-not-found`、`invalid-title`、`invalid-attachment`、`engine-disabled`（引擎在设置里关着，新建与发话都拒绝）、`write-failed`、`agent-stopping`。换模型（`nbook.agent/model-switch`）的失败码：`busy`（另一处正在换）、`running`、`queued`（还有马上要接着发的话，留着等放行的不算）、`changed`（整理或搬历史时又有了新内容）、`session-gone`、`archived`（没有承载会话的那一场归着档，先恢复）、`builtin-model`、`engine-disabled`（引擎在设置里关着）、`engine`（原因是上表的码）、`import-failed`、`write-failed`、`agent-stopping`、`cancelled`。任何一种失败都不丢已有记录，落盘前失败也不清空输入框草稿，直接再发一句就是重试。

## 边界与兼容

- **owner**：`nbook.agent` 管各引擎进程、会话、记录、审批与合同；`nbook.mcp-server` 只按凭据认出对话及其客户端名（[`agent.mcp-server`](mcp-server.md) 输出 4）。
- **信任边界**：外部程序发来的都按外部输入解析（单行协议帧设大小上限，超限或流提前关闭立即收口），认不出的通知忽略，认不出的请求回错误；Codex 的命令与文件询问自动同意，Antigravity 的 `session/request_permission` 只在当前活跃且未停止的轮次中存在 `allow_once` 选项时选单次放行，缺单次放行选项、已取消、迟到或无归属的一律回 `cancelled`，MCP 服务器或引擎向用户发起的表单提问回拒绝或取消。外部程序与用户在终端里直接运行官方 `codex`、`agy` 一样可信。
- **协议**：
  - Codex：走 `codex app-server`，依赖 `thread/memoryMode/set`（握手声明 `experimentalApi: true`），模型清单取自 `model/list`（含 `inputModalities` 看图能力），额度取自 `account/rateLimits/read`，模型、思考等级与 `localImage` 输入项随 `turn/start` 交出。在 codex-cli 0.166.0 上核对过。
  - Antigravity：走 `agy acp --dangerously-skip-permissions`（校验 ACP 协议版本 1 与 `mcpCapabilities.http: true`，按声明的 `sessionCapabilities` 使用 `resume`、`load`、`close`，按 `promptCapabilities.image` 发送 `image` 内容块，stdio JSON-RPC 2.0，客户端不声明 `fs`、`terminal`、`subagents` 能力），模型与思考等级由零落盘探测会话或活动会话的 `configOptions` 与 `models.availableModels` 合成并经 `session/set_config_option` 设定，登录账号辅以 `agy login --status` 读取，额度经 `agy usage --json` 读取。在 agy 1.6.4 上核对过。
- **已知限制**：Windows 与 macOS 没有实机验过；Codex 的 Code Mode 里跑的脚本不作为条目发出来；Antigravity 对单个 MCP 工具调用的缺省超时是 3 分钟（短于 NeuroBook 审批卡 5 分钟的上限，超时断开时挂起的审批卡随之自动撤下、不会执行）；用户在终端里续聊同一会话时，多出来的轮不补进记录；外部程序自己的文件工具不经 NeuroBook，`.nbook/` 控制目录的保护（[`agent.builtin-tools`](builtin-tools.md)）管不到它，只在系统说明与 MCP 说明里写明不要直接改；额度只在打开弹层、打开设置页与刷新时取，不会自己更新；子代理用的模型由各引擎自己定；Bot 名单里的最近一句不算它的外部对话；状态栏的“在跑”只数内置会话；删掉 Bot 之后，它的外部对话还能看，再发话得 `persona-unavailable`；换到外部之后，前情之外的细节要外部 Agent 自己去读原记录；历史图片已经不在磁盘上时换回内置不带它、写诊断；归档或删掉承载会话不动外部对话的记录，它也不因此单独列出来。

## 验收与 Smoke

1. 分别用 Codex 与 Antigravity 各建一场绑作品的对话、发一句：流式回复、读正文的工具卡、审批设成“执行前先问”时改正文的审批卡带改前改后（底部审批卡在未显示该对话时标出正确的 `Codex` 或 `Antigravity` 与作品名）；批准前文件不变，批准后改变，对话里一张卡写着成功。
2. 同样先问时拒绝并写附言：文件不变，引擎收到附言，记录里有这次拒绝。
3. 同样先问时两场对话同在一本书上：在一场选“本会话都批准”，另一场再写仍然问。
4. 说到一半停止：半截回复留着、标已停止；审批在等时停止，卡消失、文件不变。
5. 重启应用后：两类引擎对话的记录与之前一字不差，再发一句续的是原来的线程或 ACP 会话（Codex 又关了一次记忆，Antigravity 经 `session/resume` 换上新凭据且不重复写入旧消息）。
6. 说到一半杀掉外部引擎进程：标已中断，再发一句能续上。应用在一轮中被强行结束：下次启动标已中断。
7. 没装、自己填的位置无效、没登录、额度用完、模型不可用、工具没接上、会话没了：两类引擎各得对应的说法与各自登录命令（`codex login` / `agy login`）；新对话在一个引擎用不了时仍能选另一个引擎的模型。
8. 子代理的回复与它的一轮结束不影响主对话。
9. 归档、恢复、改名、删除（确认框写出对应引擎名）；在跑时归档与删除被拒；会话面板可按引擎过滤。
10. 一个窗口在看、另一个窗口没开：回复结束后列表上没有没看过的标记；都没开着时有，消息视图入口的角标把它算进去。
11. 应用停止后没有残留的 Codex 或 Antigravity 进程；空闲 10 分钟后对应进程关掉，再发话照常。
12. 选模型与思考等级：两类引擎各自在新对话里先选、对话中途换、重启后，交给引擎的都是选的那两样；没有思考等级的模型（如 Antigravity 的 Orchestrator）不带等级、界面上没有这一项；改设置里的默认只影响该引擎的新对话。
13. 设置里的“外部 Agent”五子页：左栏常驻切换“用量 / 读写作品 / 接入配置 / Codex / Antigravity”零钻入；“用量”页展示两家真实时间窗或按模型组分列的进度与备用换用模型；“读写作品”页收纳全站唯一两档审批、可撤回的已记住规则与默认单行收起的本地服务；Codex 与 Antigravity 页各自支持启用开关、官方登录唤起、折叠路径修改与零横线模型清单（搜索、筛选、标星、单模型思考档与单模型开关）。
14. 底部状态栏右侧“外部 Agent 额度”胶囊：至少一家已启用且已登录时显示（纯自接 API 用户不显示），启动只展示缓存不拉起子进程；点开固定外框双家总览弹层同时看到 Codex 与 Antigravity 各窗口/模型组与重置时间，刷新拿到新数，Esc 关回胶囊焦点。
15. Codex 线程的沙箱是 `danger-full-access`、从不询问，Antigravity 带 `--dangerously-skip-permissions` 启动并对活跃轮的单次权限请求自动放行；两者的工作目录在绑定作品时都是作品目录，没绑作品或移出书架时是用户主目录，作品搬迁后续聊切到新目录，作品目录身份冲突时报 `project-unavailable`。
16. 发图与看图：在 Codex 与 Antigravity 对话里粘贴或选择本地图片并配文字发出，引擎按各自协议收到图片与文字，用户消息气泡与重载后的历史里显示图片缩略图并能点开预览大图；引擎不支持看图时输入框拦住发送并保留图文草稿；引擎经 MCP `read` 读取作品图片后，工具卡里显示图片缩略图并能点开预览；删除对话后其媒体目录一并清干净。
17. 停止、恢复与并发审批：上一轮停止超时后立刻发下一句不串入旧轮输出与旧凭据回调；日志已写下回合结束而会话头残留运行态时重启不重复补记中断；写盘失败时不丢输入框草稿；多窗口并发审批在已拒绝后迟到的“以后都允许”不写入永久规则，同批提交中显式拒绝的一项不被同批的“本会话都批准”放行，等待批准期间目标文件被外部修改时重新出卡核对最新差异。
18. Bot 的外部对话：引擎收到的系统说明里有这个 Bot 的人设与常驻记忆；经 `bot://` 读写到的是它自己的目录，写别的位置被拒；Bot 删掉后发话得 `persona-unavailable`。
19. 新对话选外部模型、带字带图发第一句：原处流式回复，会话列表里是一行；切走再切回接着画。
20. 第一句就额度用完：话与图回到输入框，纸签写明可以换模型，换过去直接再发成功。
21. 一家服务商都没接、只登录了一家外部 Agent：四处都没有“接上模型”的第一屏，新对话直接能发；启动到此刻没有起过外部进程。
22. 说过话的对话从内置换到 Codex、再换到 Antigravity、再换回内置：每次先问，确认后一条时间线接着走；重开应用后不变；换回后内置模型收到的上文里有外部那几段的原话与工具结果。
23. 正在回复时选等说完再换：说完自动换，换之前能取消；这一轮出错或被停下时不换；选停下马上换：收口后再换，半截回复留着。有等批准的事时选撤下并换：文件不变。
24. 目标没登录时没换成：写原因与去登录，原对话与草稿不变；登录后再试一次换成。整理前情时取消，同样不变，没有多出来的对话。目标引擎在设置里关着时写明原因与去开启，不起它的进程。
25. 草稿带图与引用换过去再换回来：都在，都发得出；换到看不了图的模型时拦住发送，图留着。
26. 历史写进承载会话之后、标记外部对话之前应用被强行结束：重启后那几段只出现一次。
27. 旧的外部对话与内置会话混在一起：会话面板与名单里各一行、按最近活动排、能搜到；承载着的不另列。列出来、点开看记录之后没有引擎进程起过。
28. 点开一场旧的外部对话接着说，仍是同一场；换到内置模型：先问，确认后多出一个承载它的会话、名单里还是一行，历史都在。
29. 改名、归档、恢复、删除一场旧的外部对话：刷新后一致；删掉开着的那一场回到新对话。
30. 场景与 IDE 模式里执行“和 Codex 说话”“和 Antigravity 说话”：消息视图打开、新对话选着对应引擎；引擎没装或在设置里关着时写明怎么办。
31. 布局里存着旧的“外部 Agent”视图：打开应用没有它，也没有占位与报错。

Smoke：生产构建、真实 Chrome 与假的 `codex app-server`、假的 `agy acp` 走完双引擎切换、发图与工具回图预览、验收 1、4、5、7、9、12 到 16。

## 实现合同

- **公开入口**：`nbook/plugins/agent/shared/external-chats`（远程合同 `nbook.agent/external-chats`、引擎标识 `ExternalRuntime`、记录与列表的形状、失败码）；`nbook/plugins/agent/shared/model-switch`（远程合同 `nbook.agent/model-switch`，一次调用走完整个交接，中止调用就是取消）；`nbook/plugins/agent/shared/contracts` 的服务 `externalAgentKey`（MCP 入口按凭据认出对话与引擎客户端名）。
- **owner 与依赖方向**：`nbook.agent` 持有各外部引擎驱动、进程、会话、记录与合同的提供方（`backend/external-chats/`）和视图（`web/external-chats.ts`）；工具执行与审批复用[外部会话](external.md)的那一套，`nbook.mcp-server` 只依赖 `externalAgentKey`，不知道具体引擎协议。对话画面用 `@notnotype/nb-agent-ui`，它不知道 Codex 或 Antigravity。
- **关键不变量**：
  - 界面上写的模型与思考等级就是交给对应引擎的：两边对每个引擎用同一个 `resolveRuntime`（输出 6，`chats.test.ts`、`external-chats-view.test.ts`）。
  - Codex 线程关掉记忆成功之前不交出任何话（输出 9，`chats.test.ts`“每次开线程先关掉它的记忆再交话”“记忆关不掉就不发话”）。
  - 用户的话先落记录再开或续外部会话，任何失败都不丢它（输出 3，`chats.test.ts`）。
  - 只收当前会话 id 的条目与收口，两个引擎的进程按需独立起停、互不串流（输出 5，`chats.test.ts`）。
  - 人设交不出去就不发话；归属只取自外部对话的会话头（输出 27、28，`chats.test.ts`、`external-chats.test.ts`）。
  - 有没有模型、选模型浮层与接回外部对话都只读缓存，不起外部进程（输出 29、36，`unified-host.test.ts`）。
  - 一场对话同一时刻只在一边：换边时草稿或者整份搬过去、或者不动（输出 34、43，`unified-host.test.ts`、`model-handoff.test.ts`）。
  - 换成的那一刻只有一次落盘；之前失败、取消都是原样，之后断电也认得出来（输出 42，`model-switch.test.ts`）。
  - 去外部不写承载会话的日志；回内置经 `importHistory` 一批写下历史与新模型（输出 39、40，`model-switch.test.ts`）。
  - 时间线在窗口里拼：挨着的轻痕只留一道，“换回”只在最后一道上（输出 38，`external-legs.test.ts`）。
  - 用户说过、引擎没答完就被停下的那一段不丢（输出 44，`model-handoff.test.ts`）。
  - 待发的话拦不拦换模型，窗口与服务端同一个口径（输出 37，`model-switch.test.ts`、`model-handoff.test.ts`）。
  - 引擎开没开着在启动进程之前问（输出 42，`model-switch.test.ts`）。
  - 审批与“本会话都批准”的作用域是一场对话，不是客户端名（输出 12，`external-chats.test.ts`“本会话都批准只对这一场有效”）。
  - 应用停止后没有残留的外部引擎进程（验收 11，`external-chats.test.ts`）。

## 证据

- 批准依据：开发者 2026-12-22 的四条决定（独立的对话、照官方原版直接启动、放开经审批改正文、界面复用）、2026-12-24 派单 Item 124（选模型与思考等级、独立管理、合规读取额度）、2026-12-25 决定（解除多余限制，工作目录为作品目录，默认放手），2026-12-26 派单（接入官方 Antigravity ACP，设计见 [w00074 t01](../../../.agents/works/w00074-external-agent-sessions/tasks/t01-eval-and-prototype/design.md)），以及 w00074 t03 第 4 批派单（并入主对话与 Bot，依据该 Task 的定稿 `r6-review`）、第 5 批派单（换模型接着聊）与第 6 批派单（旧外部对话并进名单，撤掉独立视图）。
- 实现入口：[`external-chats.ts`](../../../packages/neuro-book/src/plugins/agent/shared/external-chats.ts)、[`driver.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/driver.ts)、[`chats.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/chats.ts)、[`media.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/media.ts)、[`codex.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/codex.ts)、[`antigravity.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/antigravity.ts)、[`antigravity-driver.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/antigravity-driver.ts)、[`process.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/process.ts)、[`rpc.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/rpc.ts)、[`store.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/store.ts)、[`remote.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/remote.ts)、[`external-chats.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-chats.ts)、[`unified-host.ts`](../../../packages/neuro-book/src/plugins/agent/web/unified-host.ts)、[`external-conversations.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-conversations.ts)、[`session-list.ts`](../../../packages/neuro-book/src/plugins/agent/web/session-list.ts)、[`SessionManage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/SessionManage.vue)、[`external-models.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-models.ts)、[`switch.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/switch.ts)、[`digest.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/digest.ts)、[`history.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/history.ts)、[`model-switch.ts`](../../../packages/neuro-book/src/plugins/agent/shared/model-switch.ts)、[`model-handoff.ts`](../../../packages/neuro-book/src/plugins/agent/web/model-handoff.ts)、[`external-legs.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-legs.ts)、[`external-runtime-cache.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-runtime-cache.ts)、[`external-quota-status.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-quota-status.ts)、[`permission-rule-text.ts`](../../../packages/neuro-book/src/plugins/agent/web/permission-rule-text.ts)、[`external-chat-messages.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-chat-messages.ts)、[`codex-status.ts`](../../../packages/neuro-book/src/plugins/agent/web/codex-status.ts)、[`ExternalUsagePage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/ExternalUsagePage.vue)、[`ExternalAgentRail.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/ExternalAgentRail.vue)、[`ExternalAccessPage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/ExternalAccessPage.vue)、[`CodexPage.vue`](../../../packages/neuro-book/src/plugins/agent/web/components/CodexPage.vue)
- 合同测试：[`chats.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/chats.test.ts)、[`antigravity.test.ts`](../../../packages/neuro-book/src/plugins/agent/backend/external-chats/antigravity.test.ts)、[`external-chats.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-chats.test.ts)、[`external-chats-view.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-chats-view.test.ts)、[`unified-host.test.ts`](../../../packages/neuro-book/src/plugins/agent/unified-host.test.ts)、[`external-conversations.test.ts`](../../../packages/neuro-book/src/plugins/agent/external-conversations.test.ts)、[`focus-session.test.ts`](../../../packages/neuro-book/src/plugins/agent/focus-session.test.ts)、[`default-tree.test.ts`](../../../packages/neuro-book/src/plugins/workbench/web/state/default-tree.test.ts)、[`model-switch.test.ts`](../../../packages/neuro-book/src/plugins/agent/model-switch.test.ts)、[`model-handoff.test.ts`](../../../packages/neuro-book/src/plugins/agent/model-handoff.test.ts)、[`external-legs.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-legs.test.ts)、[`external-models.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-models.test.ts)、[`external-chat-messages.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/external-chat-messages.test.ts)、[`CodexPage.dom.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/components/CodexPage.dom.test.ts)、[`codex-usage-text.test.ts`](../../../packages/neuro-book/src/plugins/agent/web/codex-usage-text.test.ts)
- Smoke：[`external-chats.e2e.ts`](../../../packages/neuro-book/e2e/external-chats.e2e.ts)（生产构建、真实 Chrome 与假的 `codex app-server`、假的 `agy acp`）。
