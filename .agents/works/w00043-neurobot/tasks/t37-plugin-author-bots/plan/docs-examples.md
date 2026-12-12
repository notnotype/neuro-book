# t37 关键设计 3.6：作者文档与示例（plan.md 的切片 S5、S6）

路径相对 `packages/neuro-book/`；计划正文 [plan.md](../plan.md) 只留摘要，这里是实施细节。

## 3.6 作者文档与示例（pkg/plugin-sdk/）
- README 新增“做一个 bot”，放在“给插件的 Profile 加上 Agent 模式”之后。顺序（审查 F8）：版本与前置、眼下没有什么、最小可跑清单、记忆与 `bot://`、命令的返回值、调测与诊断。每个子主题给一段能运行的最小片段并指向 proofreader 的文件，不转述。
  - 版本与前置放第一段：写自查办法（装上后 `node_modules/@notnotype/nb-plugin-sdk/package.json` 的 `exports` 里有没有 `./bots`，没有就是旧版，要升级），不写版本数字也不写占位，不指向不随包的 CHANGELOG。数字由发版的人在发版提交里补，列入交开发者的清单（决定 5 的“见变更记录”与审查 F7 在此调和：随包文档里读不到变更记录，所以改成自查办法加发版时补数字）。
  - 眼下没有的（周期任务、程序化新建 bot、主动发话）紧跟其后。
  - 最小清单：预设声明（`botPreset`、字段与上限、构建会带文件、缺文件构建失败）；岗位 Profile（不写 `prompt` 时缺省布局收进 persona、memory 两个槽）；专属工具与命令三件事（`agentExtension(id, {install: "on-request"})`、Profile 的 `referencedExtensions`、命令 `sessions: "owned"`；用 `ToolSessionContext.owner` 判是不是 bot 主对话）；记忆种子（`alwaysLoad: true` 常驻，其余按需）；`bot://` 的权限。
  - 命令的返回值写全：不返回值（不显示）、三种效果与构造函数、`{reject: {code, text}}`（给用户看一句拒绝原因）、字面串与文字引用（自动补插件命名空间）、抛异常显示“出错了”；读不懂时去状态根 `logs/` 找诊断 `agent.slash-effect-invalid`，界面只会说“已执行但结果没有显示”。
  - 调测：工具线名里的 `.` 写成 `__`；预设自检用 `buildPlugin`（`/build`）在 `bun test` 里构建并断言，附 8 行写法，命令返回值用 `isSlashEffect` 断言。
  - 分工：README 管作者要做的事与规则；随包 Spec 副本（新增 bots/bots.md 76 KB、bots/memory.md 42 KB，specs/ 约 660 KB 变约 780 KB）管细节与边界，每节末链接；agent/conversation.md 不链。
- 同步改：README.md:396 的“测试业务逻辑”（说明进程内测试第三方还用不了，示例场景在仓库里依赖应用内部路径）；examples/README.md 的插件表与场景表。
- 示例 `examples/plugins/proofreader`（publisher `example`）：`plugin.ts`（`botPreset`）、`shared/contracts.ts`、`backend/plugin.ts`（岗位 Profile 不写 prompt、两个工具、`on-request` 扩展与 `/proof` 返回 `slashNotice`）、`preset/avatar.png`（几百字节）、`preset/persona.md`、`preset/memory/`（常驻一个、按需一个）、`locales/zh-CN.json`。注释按教学材料写，只从 SDK 导入。
- 场景 `scenarios/11-bot-preset.test.ts`：先 `buildExample("proofreader", out)`，以 `out` 作插件包根装进真实内核、`nbook.agent`、`nbook.bots` 与 fakeEndpoint（装配抄 scenarios/10 与 bots.test.ts:498，去掉 console.log）；经 `agentWorld().window().client` 调用，所以效果校验也被它拦住。断言：预设可用；新建 bot；主对话请求里有人设与常驻记忆而没有按需文件；两个工具被调；`note-correction` 写进 bots/<id>/memory/；`/proof` 只在小禾的命令清单里；`/proof` 的返回值 `isSlashEffect` 为真。
- 不加 `nbooke create --kind bot`（决定 4）。
