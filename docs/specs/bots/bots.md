---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: bots.bots
owners:
  - nbook.bots
---

# bot 与预设

## 目标与非目标

给 NeuroBook 一个常驻的 bot：它有名字、人设和自己的目录，和用户在一条主对话里长期聊下去（主对话见 [`main-conversation.md`](main-conversation.md)）。bot 按插件交出的预设建出来，建出来以后是用户数据。用户在设置窗口的“Bot”页改 bot 的名字、换头像、改主对话的审批模式、跳到 bot 岗位的 Profile，并从那里打开人设与记忆（输出 10–19）。

不承诺：

- 第一版只有一个 bot：没有新建、删除 bot 的入口，缺省 bot 的 id 固定；数据形状按多个 bot 设计。
- 头像在消息视图里怎样画（[`view.md`](view.md)）、人设与记忆怎样进提示词、`bots://` 方案与写授权（[`memory.md`](memory.md)）、日程，不在这里。
- 预设更新以后不覆盖已经建出来的 bot。
- 不经本 Spec 的方法改了 bot 目录里的头像文件（例如在资源管理器里替换）时，`list()` 的头像版本到下一次启动才跟上，这之前消息视图可能还显示旧图（已知限制）。
- 换头像或恢复预设头像删旧用户头像的几个文件时，中途失败可能已删掉一部分（包括新旧扩展名相同时撤回后旧头像也不在），回执仍是 `write-failed`，`list()` 与 `botsChanged` 照磁盘上实际的文件；bot 目录里有名为 `avatar-user.*` 的目录时换头像、恢复预设头像都得 `write-failed`，要在资源管理器的用户资产根下 `bots/<bot id>/` 里删掉它（“Bot”根下浏览器不能删头像位置的条目，[`memory.md`](memory.md) 输出 2；状态根数据的统一迁移把 bot 目录搬出 `user://` 之后，这条出路由那次迁移另定）（已知限制）。
- “Bot”页不设等用户的期限（[`main-conversation.md`](main-conversation.md) 输出 8 的值以后加在“主对话”一组的末尾），不新建、删除 bot。

## 术语与参与者

- **bot**：常驻的员工，有身份（名字、头像）、人设、自己的目录与一条主对话。
- **预设**：插件交出的模板，建 bot 时用一次。
- **岗位 Profile**：bot 所用的 Profile，只定义工具与岗位；人设不在 Profile 里。
- **可用的预设**：声明被平台接受、而且声明的文件都在、都合规的预设。
- **预设头像**：建 bot 时从预设复制进 bot 目录的 `avatar.<扩展名>`（输出 5）。
- **用户头像**：用户在“Bot”页换上的头像，bot 目录里的 `avatar-user.<扩展名>`；有它时显示它，没有时显示预设头像。
- **头像版本**：头像路由此刻会给出的那份图的 ETag 值（不带引号）；路由给不出图时为 null。

## 输入与前置条件

- 贡献点 `bots.presets`：插件在清单里声明预设，贡献 id 就是预设 id（以插件 id 开头，例如 `nbook.bots.lyra`）

  ```ts
  interface BotPresetDeclaration {
      name: string;        // 同 bot 名字的规则：1–40 个码点、不含控制字符、首尾没有空白（原样成为 bot 的名字）
      avatar: string;      // 插件包里的图片文件（png、jpg、jpeg、webp），不大于 1 MiB
      profile: string;     // Profile 的 key
      persona: string;     // 插件包里的一个 Markdown 文件（.md），不大于 256 KiB
      memorySeed?: string; // 插件包里的一个目录：至多 200 个普通文件、合计不大于 4 MiB，不含链接
  }
  ```

  路径相对插件包的根，用 `/` 分段，不能有空段、`.`、`..`，不能越出插件包。内置插件的文件在应用包里（源码运行与安装包用同一套查找），第三方插件的在它的插件包目录里。
- 依赖：`nbook.agent`（`agentKey`）、状态根、插件存储。
- bot 的名字：去掉首尾空白之后 1–40 个字符（按码点数），不含控制字符（Unicode 的 Cc 类，含换行与制表）。
- 写头像与改名的入口：

  | 入口 | 形状 | 成功时 |
  |---|---|---|
  | 远程方法 `rename({botId, name})` | `name` 是字符串，至多 1000 个字符（超过的是通道的 `invalid-input`） | `{name}`：存下的名字（去掉了首尾空白） |
  | `PUT /api/nbook.bots/avatar/<bot id>` | multipart 表单，字段 `file` 是图片 | 200，`{avatar: {version, custom: true}}` |
  | `DELETE /api/nbook.bots/avatar/<bot id>` | 无请求体 | 200，`{avatar: {version, custom: false}}` |

- “Bot”页依赖：设置窗口的 page 分区（[`settings/settings-window.md`](../settings/settings-window.md)）、`nbook.agent/sessions` 的 `snapshot`、`frames`、`changeSettings` 与 `profiles`（“岗位”一行取 Profile 的名字）（[`agent/sessions.md`](../agent/sessions.md)）、命令 `nbook.settings.open` 与 Profile 页认 `focus`（[`agent/profile-settings.md`](../agent/profile-settings.md) 输出 30）；“人设与记忆”一组另依赖 `bots://` 方案已登记（`nbook.agent` 的资源地址）与命令 `nbook.editor.open`、`nbook.files.reveal`（[`workbench/editor.md`](../workbench/editor.md)、[`workbench/files-explorer.md`](../workbench/files-explorer.md)）。可选依赖：窗口的作品绑定（有它才显示“人设与记忆”，输出 18）与工作台通知（这一组的命令失败时用）。

## 输出与可观察行为

1. 预设的声明照平台的贡献点规则校验（[`runtime/plugins.md`](../runtime/plugins.md)）：结构不合的平台不接受；同一个预设 id 有两份声明时两份都不接受。被接受的声明，`nbook.bots` 在接收时核对文件：不在、越出插件包、不是普通文件、超出大小或数量的，这个预设不可用，写诊断 `bots.preset-invalid`（带插件、预设 id 与原因）；别的预设不受影响。
2. `nbook.bots` 自带缺省预设 `nbook.bots.lyra`：名字“星璃”，岗位 Profile 是 `nbook.bots.companion`，人设是星璃的人设文件，没有记忆种子。
3. `nbook.bots` 经 `agent.profiles` 交出内置岗位 Profile `nbook.bots.companion`：工具与 Agent 模式同主创（`nbook.agent.main`；声明里同样按 id 引用模式扩展 `nbook.agent.modes`，[`agent/contributions.md`](../agent/contributions.md) 输出 26；`shell` 照主创是可选、缺省装上；（planned）另有日程的四个工具 `nbook.schedule.list`、`add`、`update`、`remove`，同样可选、缺省装上，[`schedule.md`](schedule.md) 输出 4），系统提示词只写岗位（用户身边常驻的助手），不写人设。人设与常驻记忆是官方槽位 `persona`、`memory`，由 `nbook.bots` 的扩展只在归属 bot 的会话里交内容（[`memory.md`](memory.md) 输出 5）；系统提示词仍不写人设。它的模板把两个槽摆好：系统块是 Profile 的 `system`（岗位）、槽 `persona`、其余稳定的槽；接着一条 user 消息依次是槽 `memory` 与开场槽 `opening`；之后同缺省布局（已提交的轮、进行中的这一轮、会变的槽，[`harness/profile.md`](../harness/profile.md) 输出 1）。改了模板，Profile 的 `version` 升一版。用别的 Profile 的 bot，两个槽摆在哪由那个 Profile 定（[`memory.md`](memory.md) 输出 5）。它标 `hidden`：只给 bot 的主对话用，新建会话时不列出。
4. 启动：`nbook.bots` 自己的缺省预设声明交到接收方之后（这时它交出的岗位 Profile 已交给 `nbook.agent`），在后台读 bot 记录、持有已有的主对话（[`main-conversation.md`](main-conversation.md) 输出 2），这一步不看缺省预设的文件是否可用。一个 bot 都没有时，等缺省预设的文件核对有了结果：可用就建 bot `lyra`，不可用就写诊断 `bots.default-preset-missing`、不建。缺省预设的声明由 `nbook.bots` 自己交出，平台不接受它是发版缺陷。建 bot 不需要模型。
5. 建 bot：
   1. 在 `<状态根>/user/bots/` 下建暂存目录 `.staging-<随机>/`，把人设复制成 `persona.md`、头像复制成 `avatar.<原扩展名，小写>`、记忆种子复制进 `memory/`（没有种子时建一个空的 `memory/`），最后写创建凭据 `.created.json`（格式版本、bot id 与这次要写的 bot 记录）；
   2. 把暂存目录改名成 `<bot id>/`；
   3. 照凭据写 bot 记录，再读回确认。

   启动时，`<bot id>/` 在、记录不在：凭据读得懂、bot id 对得上，就是上次改名之后没写下记录的那份，照凭据补写记录，不再复制；没有凭据或读不懂的目录不登记、不覆盖，写诊断 `bots.directory-unknown`。`.staging-*` 里有凭据或是空的，是没做完的复制，删掉；别的不动。记录写下之后不再复制，bot 目录里的文件归 bot 自己演进。bot id 是 `[a-z0-9-]`、1–40 个字符。
6. bot 记录：`{id, name, preset, profile, createdAt}`，`profile` 是建时预设的岗位 Profile。bot 必须能用它：它不能用时 bot 不可用，主对话不打开，也不换成别的 Profile（[`main-conversation.md`](main-conversation.md) 输出 10）。`name` 经 `rename` 改（输出 10），别的字段建好以后不变；用户头像不记在记录里，以 bot 目录里有没有用户头像文件为准。主对话的 id 由 bot id 定（[`main-conversation.md`](main-conversation.md) 输出 1），不另存；所用的模型、推理档、审批模式都以主对话的会话设置为准，不在记录里另存。记录读不懂（损坏、版本不认识）时不当成没有 bot：不建新的，写诊断 `bots.record-unreadable`。
7. 远程服务 `nbook.bots/bots`，版本 2（planned：版本 2 的 `list()` 项多了必有的 `last`，版本 1 的客户端读不了；之前是版本 1），服务端提供，调用方 `browser`：
   - `list()` → `[{id, name, main, unread, latestSeq, seenSeq, last}]`，`main` 是主对话的持有状态（[`main-conversation.md`](main-conversation.md) 输出 3），`unread`、`latestSeq`、`seenSeq` 见同一份的输出 7；
   - `last` 是最后一条计数消息的摘要 `{text, at}`：持有之后在线收到计数消息就换；补数时“看到”之后那段里有计数消息取最后一条，那段是空的就从日志尾部往前找（（planned）至多 200 条，找不到、没有持有时为 null）。（planned）不存记录。摘要：只取文字块，表情写法换成“[表情]”，转义的表情写法（`\:lyra/开心:`）去掉反斜杠、照字面留着，空白折叠成一个空格，按码点取前 80 个、超了加“…”；没有文字时有图片写“[图片]”，否则写“[消息]”；（planned）Markdown 标记原样留着（已知限制）；
   - `ensureMain({botId})`：见 [`main-conversation.md`](main-conversation.md) 输出 1；
   - 事件 `botsChanged`：`list()` 的结果变了时推一份新的。先订阅后取 `list()`，`onResync` 重取。
   - 版本 3：`ensureMain` 会得 `session-incomplete`（[`main-conversation.md`](main-conversation.md) 输出 9），旧窗口照通道的规则得 `version-changed`。
   - 版本 4：`list()` 的项多了必有的 `profile`（记录里岗位 Profile 的 key，“Bot”页的“岗位”一行用它）与 `avatar: {version, custom}`（`version` 是头像版本；`custom` 是按输出 9 的先后找到的第一个头像文件是不是用户头像，不合规的用户头像也算，“恢复预设头像”能删掉它），多了方法 `rename`（输出 10）；版本 3 的客户端照通道的规则得 `version-changed`。
   - 在版本 4 之上再升一版（版本 5）：`list()` 项的 `main` 多了 `{state: "unavailable", code, profile, problem?}`，`ensureMain` 多了失败码 `bot-unavailable`（[`main-conversation.md`](main-conversation.md) 输出 3、10）；版本 4 的客户端照通道的规则得 `version-changed`。

   不认识的 `botId` 得 `unknown-bot`。
8. 内置插件显示名表登记 `nbook.bots`（“bot”）。
9. **头像。** `GET /api/nbook.bots/avatar/<bot id>`：只给 bot 记录里有的 bot；在 bot 目录里按 `avatar.png`、`.jpg`、`.jpeg`、`.webp` 找，逐段核对、不跟链接；类型按文件开头的字节判定，判不出的、超过 1 MiB 的都得 404。安全头同表情包的取图路由（`Content-Security-Policy: sandbox`、`nosniff`），别的网页来的请求得 403；`cache-control: no-cache` 加 ETag，同一个 ETag 回 304。先按 `avatar-user.webp`、`.png`、`.jpg` 找用户头像，没有再找预设头像；找到的第一个文件决定结果（它不合规就是 404，不再往下找）；地址上的查询参数（例如 `?v=<头像版本>`）不影响结果。
10. **改名。** `rename({botId, name})`：去掉首尾空白之后按名字的规则（“输入与前置条件”）核对，不合得 `invalid-name`（详情 `{problem, detail}`：`problem` 是 `empty`、`too-long` 或 `control`，页面按它写原因；`detail` 是说明），记录不变；合了就以读改写只改这个 bot 的 `name`，交回 `{name}`。与存着的名字相同时不写、不推。后台任务读完记录之前到的等它，同 `ensureMain`。插件存储写不了、记录读不懂时得 `storage-failed`（详情 `{detail}`），名字不变。交回 `{name}` 时 `list()` 已是新名字、`botsChanged` 已推出。
11. **换头像。** `PUT /api/nbook.bots/avatar/<bot id>`，表单字段 `file`：
    - 只收 PNG、JPEG、WebP，类型按文件开头的字节判定，不信请求里写的类型；不核对图片的尺寸；
    - 失败：记录里没有的 bot 得 404 `unknown-bot`；不是 multipart 表单、没有 `file` 字段得 400 `invalid-upload`；文件超过 1 MiB 得 413 `too-large`（请求体在接收时就限长，超了不整个读进内存）；类型判不出得 415 `unsupported-type`；写不进去得 500 `write-failed`（详情写哪一步与错误码，不带服务端路径；完整路径与原因进诊断 `bots.avatar-write-failed`）；启动时 bot 记录读不到、或 bot 目录不在、不是目录、经过链接（含容器本身）时同样得 500 `write-failed`，不动文件；跨站请求同输出 9 得 403；
    - 写成 bot 目录里的 `avatar-user.<webp|png|jpg>`（扩展名按判出的类型），bot 目录里同一时刻至多一个用户头像文件。先整个写进暂存文件、再改名就位，路由不会读到半个文件；任何一步失败时，用户头像仍是写之前的样子（原来有的还在、原来没有的仍没有）；请求在就位之前被取消的同样不改；
    - 成功交回 `{avatar: {version, custom: true}}`，这时 `list()` 已是新的头像版本、`botsChanged` 已推出。
12. **恢复预设头像。** `DELETE /api/nbook.bots/avatar/<bot id>`：删掉这个 bot 的用户头像文件，之后路由给预设头像；本来就没有用户头像时什么都不做，照样成功。成功交回 `{avatar: {version, custom: false}}`（预设头像也不在时 `version` 为 null），这时 `list()` 与 `botsChanged` 已是新的。失败：404 `unknown-bot`；删不掉得 500 `write-failed`，用户头像照旧（部分删除见开头的已知限制）；记录读不到、bot 目录不是真实目录同输出 11 得 500 `write-failed`；回包与诊断同输出 11；跨站请求得 403。
13. **并发。** 同一个 bot 的头像写入（换、恢复）按到达的先后一个一个做，后做的盖掉先做的；每个请求交回自己那次做完时的结果。改名经插件存储的条件保存，几个窗口同时改同一个 bot，后写下的赢，各自交回自己存下的名字，`botsChanged` 最后推出的是最后写下的那个。改名与换头像互不等待。
14. **“Bot”页。** `nbook.bots` 的浏览器入口贡献设置窗口的 page 分区 `nbook.bots`：标题“Bot”、图标 `i-lucide-bot`、分类 `ai`、排在 Profile 页之后、`layout: "fill"`、只有用户层（`layers: ["user"]`），搜索词按界面语言给出（中文“头像”“名字”“人设”“记忆”“岗位”“审批模式”，英文同义）。没有绑定作品的窗口（书房）里照样列出、可用；绑定作品的窗口在“本作品”标签下照设置窗口的规则停用（[`settings/settings-window.md`](../settings/settings-window.md) 输出 8）。页面不读写设置文件，不看这一层能不能写（`context.writable`），不报未保存。
    - 左边一列是 `list()` 的 bot，一个 bot 一行：小圆头像与名字。行与键盘同 Profile 页的左栏（[`agent/profile-settings.md`](../agent/profile-settings.md) 输出 2：当前项一层淡底色，上下键、Home、End 移动并选中，只有当前项在 Tab 序列里）。第一次打开选中第一个；选中的 bot 不在了时回到第一个。页面窄于 600px 时左列收成顶上的下拉，同 Profile 页（同一份输出 1）。
    - 右边是选中的 bot，自上而下三组：身份（输出 15、16）、主对话（输出 17）、人设与记忆（输出 18）。
    - bot 列表读取中时是加载占位；订阅或 `list()` 失败时写原因与“重试”（重新订阅、重读，同 [`view.md`](view.md) 输出 1）；一个 bot 都没有时写“还没有 bot”。
15. **身份。** 一个圆头像加名字框，名字框下面一行留给失败的原因：
    - 头像是按钮（可访问名称“更换头像”），图是头像路由带头像版本的地址；取不到图时画名字的第一个字；右下角常驻一个相机角标，悬停或聚焦时角标换成强调色。
    - 名字框是这一页的标题：字号同页面标题，平时不画边框，悬停与编辑时才露出输入框的底。显示存着的名字，框里不截断输入。失去焦点或按回车时提交：去掉首尾空白后是空的，不存，框里回到存着的名字；与存着的名字相同时不发请求；不合名字的规则（按码点数超过 40 个、含控制字符）的不发请求，在失败原因一行写原因、框里回到存着的名字；其余调 `rename`，等结果时框里是提交的名字，成功不提示，失败时框里回到存着的名字。在名字框里按 Esc 放弃这次编辑、回到存着的名字，不关设置窗口。页面卸载时还没提交的改动按失去焦点处理。别处改了名字（`botsChanged`）时：名字框没有焦点就换成新名字；有焦点时不动框里的字，提交时与最新存着的名字比较。
    - 失败原因一行：平时没有字；改名、换头像、恢复预设头像失败时用危险色写“名字没有保存：<原因>”“头像没有换上：<原因>”或“没有恢复预设头像：<原因>”，读屏念出、不移焦点；下一次改名、换头像或恢复开始时清掉，换选中的 bot 时清掉。这一行有没有字，下面的内容位置不变。
16. **换头像的流程。**
    - 点头像（或聚焦后按回车、空格）出菜单：“上传图片…”“恢复预设头像”。没有用户头像（`custom` 为假）时“恢复预设头像”停用。写入进行中头像按钮停用（`aria-disabled`，焦点仍能回到它上面，菜单打不开）。
    - “上传图片…”打开系统的选文件框，只列 PNG、JPEG、WebP。选中的文件超过 20 MiB、类型不是这三种、浏览器解不出、或超过 4000 万像素时不往下走，失败原因一行写明是哪一种。
    - 解得出就开模态对话框“调整头像”：一块方形的取景区，中间是圆形取景框，框外压暗。打开时图片居中、短边刚好填满取景框。拖动图片换位置；滑块缩放，1 到 3 倍（1 是短边刚好填满取景框），缩放以取景框中心为准；图片总是盖满取景框，拖不出空白。焦点在取景区时方向键移动图片。按钮“取消”“使用”；取消或 Esc 关掉对话框，头像不变，焦点回到头像按钮。
    - “使用”：把取景框外接的正方形按原图的像素画成 256×256 的图，编成 WebP（浏览器编不出 WebP 时用 PNG），关掉对话框，以输出 11 上传，焦点回到头像按钮。上传中头像盖淡幕与转圈（`aria-busy`）；成功后换成新头像；失败时头像不变，失败原因一行按失败码写原因（太大、格式不对、写不进去、连不上）。
    - “恢复预设头像”：不先确认，以输出 12 删掉用户头像；进行中与失败同上传。
17. **主对话。** 两行，标题在左、控件在右。模型与推理档不在这页，在对话里选。
    - 岗位：标题“岗位”，说明写 bot 记录里岗位 Profile 的名字（内置的是“常驻助手”）；按钮“在 Profile 中打开”执行 `nbook.settings.open {section: "nbook.agent.profiles", focus: <岗位 Profile 的 key>}`，设置窗口切到 Profile 页并选中它（[`agent/profile-settings.md`](../agent/profile-settings.md) 输出 30）；工具、Skill、表情包都在那里改。Profile 解析不到时说明写 Profile 的 key，按钮照常。
    - 审批模式：每次询问、放行写入、自动判断、全部放行四档，名字与说明同对话里的审批模式菜单（[`agent/conversation.md`](../agent/conversation.md) 输出 8）。值是这个 bot 主对话自己的会话设置 `core.approvalMode`，与对话里的选择器是同一份：这里改了，对话里跟着变；对话里或别的窗口改了，这里跟着变，不用重开页面。
    - 页面显示一个 bot 时先对它调 `ensureMain`（主对话还没建的这时建出来），取到后读主对话的快照、订阅它的帧；离开页面或换选中的 bot 时退订。取的过程中审批模式一行是占位、不能操作。`ensureMain` 失败或审批模式控件取不到时，这一行只写原因与“重试”（重新调 `ensureMain`）：原因在这一行下面整行宽、会折行，控件位只留“重试”。得 `bot-unavailable` 时原因按 [`view.md`](view.md) 输出 7 写。页面开着时 `botsChanged` 推来这个 bot 的主对话是 `unavailable`：放下审批模式控件（退订主对话的帧，不再引用它），这一行写同样的原因与“重试”；之后推来它不再是 `unavailable` 时自己重新调一次 `ensureMain`，不用点。
    - 写入：选了就经 `changeSettings` 写（每次一个新的 `commandId`），回执之前显示这次选的值；失败时回到会话里的实际值，经设置窗口的写入失败通知报出（[`settings/settings-window.md`](../settings/settings-window.md) 输出 14 的 `reportWriteFailure`，项名写“主对话的审批模式”），结果未知时按“可能没有保存”报。会话不能写（只读、日志损坏）时停用，停用的原因写会话交来的原因。
18. **人设与记忆。** 两行：“人设”一行的按钮“打开”执行 `nbook.editor.open {address: "bots://<bot id>/persona.md", mode: "permanent"}`；“记忆”一行的按钮“在资源管理器中显示”执行 `nbook.files.reveal {address: "bots://<bot id>", expand: true}`，定位并展开这个 bot 的目录，`persona.md` 与 `memory/` 都在下面（不直接定位 `memory/`：旧版本建出的 bot 与用户删过的没有它；地址不带末尾的 `/`；命令收挂载方案的地址见 [`workbench/files-explorer.md`](../workbench/files-explorer.md) 的命令表）。设置窗口不关。命令失败时发工作台通知写原因。只在绑定作品的窗口里显示（那里有编辑器与资源管理器）；没有绑定作品的窗口（书房）里这一组不显示，别的两组照常。
19. **几个窗口。** 几个窗口同时开着“Bot”页时，一处改的名字、头像经 `botsChanged` 到别处，主对话的审批模式经会话的帧到别处；消息视图里的名字与头像怎样跟着变见 [`view.md`](view.md) 输出 6。

## 状态与转换

| bot 的状态 | 进入 | 离开 |
|---|---|---|
| 不存在 | 初始；记录写下之前 | 记录写下 |
| 已建 | bot 记录写下 | 第一版没有删除 |

头像：

| 头像 | 进入 | 离开 |
|---|---|---|
| 预设头像（`custom` 为假） | 建 bot；恢复预设头像成功 | 换头像成功 |
| 用户头像（`custom` 为真） | 换头像成功 | 恢复预设头像成功 |

时序与寿命：

- 激活里不读写会话（[`agent/contributions.md`](../agent/contributions.md) 输出 3）。后台任务从 `nbook.bots` 自己的预设接收方收到缺省预设的声明时开始：这时它交出的岗位 Profile 已交给 `nbook.agent`、能解析，调 `agentKey` 不等自己的激活。
- 预设的文件核对是异步的：撤回之后才查完的结果作废，不把撤回了的预设记成可用，也不盖掉同一个 id 后来发布的那份。
- `nbook.bots` 的停止信号一到，后台任务不再开始新的工作、不再排重试；在途的建 bot 与持有做完一步后停下，迟到交回的持有立即放掉。服务端停止时 `nbook.agent` 同时开始停止、照它的规则关闭会话，不等 `nbook.bots` 放掉持有（[`agent/sessions.md`](../agent/sessions.md) 输出 14、24）。
- 后台任务读到记录之前，`list()` 交回空表，读到、建好之后推 `botsChanged`；这之前到的 `ensureMain` 等它，读完、建完再查 bot。
- `rename` 与头像写入（换、恢复）同样等后台任务读完记录。改名、换头像、恢复预设头像交回成功时，`list()` 已是新值、`botsChanged` 已推出：调用方拿到回执之后不会再收到旧值。
- `nbook.bots` 的停止信号到时还没开始的头像写入（排着队的、请求体还没收完的）得 503 `unavailable`，不等前面的写入、不读完请求体；之后到的同样。已经开始的做完这一次（就位或失败）再停。改名在停止之后照通道的规则得 `unavailable`。
- 启动时后台任务读完记录之后算出每个 bot 的头像版本；这之前 `list()` 是空表，不会交出没算过的版本。

## 副作用与数据

- bot 记录在 `nbook.bots` 的插件存储里（应用级，不按作品），记录格式版本 1，不认识的版本不改写。改名不改记录的格式版本。
- bot 目录 `<状态根>/user/bots/<bot id>/`：`persona.md`、`avatar.<扩展名>`、`memory/`；暂存目录 `<状态根>/user/bots/.staging-<随机>/`。用户头像 `avatar-user.<webp|png|jpg>`，至多一个；头像写入的暂存文件 `<状态根>/user/bots/.upload-<随机>`，写完改名或失败时删掉，启动时把留下的 `.upload-*` 删掉。
- 主对话存在 `nbook.agent` 的会话库里（[`agent/sessions.md`](../agent/sessions.md)）。

## 失败与恢复

| 码 | 含义 | 调用方怎么办 |
|---|---|---|
| `unknown-bot` | 没有这个 bot | 重新 `list()` |
| `bots.preset-invalid`（诊断） | 预设的文件不合，不可用 | 插件作者按原因改 |
| `bots.default-preset-missing`（诊断） | 缺省预设不可用，没有建 bot | 查 `nbook.bots` 的安装 |
| `bots.record-unreadable`（诊断） | bot 记录读不懂（读到的、或建 bot 写记录时碰到的） | 查状态根；不自动重建 |
| `bots.avatar-stale-upload`（诊断） | 头像写入的暂存文件（`<状态根>/user/bots/.upload-*`，不在 bot 目录里）删不掉：启动时清理留下的删不掉，或写入失败、取消后删不掉 | 查状态根的权限；不影响头像 |
| `bots.avatar-undo-failed`（诊断） | 换头像删旧扩展名失败、撤回新文件也失败 | 头像按实际在的文件算；查状态根 |
| `bots.avatar-unreadable`（诊断） | 头像文件在、读不了 | 这个 bot 的头像版本为 null（按取不到算），别的照常；查文件权限 |
| `bots.avatar-request-failed`（诊断） | 服务端与浏览器都用这一个码。服务端：停止时被拒的头像写入，之后处理以错误结束；浏览器：头像请求发不出去，或头像路由交回认不出的失败码 | 无需处理；浏览器那边头像照旧 |
| `bots.avatar-receipt-unreadable`（诊断，浏览器） | 头像写入成功，但回执里读不出头像 | 无需处理：头像跟着 `botsChanged` 换 |
| `bots.avatar-write-failed`（诊断） | 头像写入失败，带完整路径与原因 | 查 bot 目录的权限与磁盘 |
| `bots.directory-unknown`（诊断） | bot 目录在、记录不在，又没有读得懂的创建凭据 | 查状态根；不自动登记 |
| `bots.create-failed`（诊断） | 建 bot 没做成：`<bot id>/` 已经在了（不覆盖），或记录没写下 | 查状态根；下次启动再试 |
| `bots.record-failed`（诊断） | 插件存储读写失败（区别于读不懂） | 查存储；下次启动再试 |
| `bots.start-failed`（诊断） | 后台任务出了意外的错（例如复制预设文件时读写出错） | 按诊断里的原因查；下次启动再试 |
| `bots.builtin-missing`（诊断） | 应用的安装里没有 `nbook.bots` 的内置资源目录，缺省预设随之不可用 | 查安装 |
| `invalid-name` | `rename` 的名字去掉首尾空白后是空的、超过 40 个字符或含控制字符 | 改名字再提交；“Bot”页在失败原因一行写出 |
| `storage-failed` | `rename` 时插件存储写不了或记录读不懂，名字不变 | “Bot”页写原因；查存储后重试 |
| `invalid-upload`（400） | 换头像的请求不是 multipart 表单或没有 `file` | 调用方修正请求 |
| `too-large`（413） | 换头像的文件超过 1 MiB | 缩小后再传（“Bot”页传的是 256×256 的小图，正常碰不到） |
| `unsupported-type`（415） | 换头像的文件不是 PNG、JPEG、WebP | 换格式 |
| `write-failed`（500） | 头像文件写不进、改名或删除失败（头像照旧，部分删除见开头的已知限制）；记录读不到；bot 目录不是真实目录 | 查 bot 目录的权限与磁盘后重试 |
| `unavailable`（503） | `nbook.bots` 正在停止，头像写入没有开始 | 服务端起来后重试 |
| `cross-site`（403） | 别的网页来的头像写入（宿主先拦下的不允许的来源是 403 `origin-not-allowed`） | 不处理 |

## 边界与兼容

- 公开接口：贡献点 `bots.presets` 的声明形状、远程服务 `nbook.bots/bots` 版本 5（输出 7）、Profile `nbook.bots.companion`；头像路由的 `PUT`、`DELETE` 与它们的回执与失败码（输出 11、12），设置分区 id `nbook.bots`（输出 14）。
- 信任边界：浏览器是用户本人；远程方法不收会话身份。头像写入只认同源页面：跨站的请求拒绝，类型按文件内容判定，大小在接收时限住。

## 验收与 Smoke

1. 全新的状态根启动：建出 bot `lyra`，目录里有 `persona.md` 与头像（还有空的 `memory/`），`list()` 里它的主对话是 `none`；再启动不再建、不覆盖 `persona.md` 的改动。改名之后、写记录之前进程被杀：下次启动照凭据补写记录，不再复制，没有第二个 bot；同一处放一个没有凭据的 `lyra/` 目录时不登记、有诊断。缺省预设的头像不在了：已有的 bot 照常持有主对话。安装包形态（解出的应用包）里同样建得出来。
2. 经真实的插件安装装一个第三方插件，带一个合法的预设和一个人设文件越出插件包的预设：合法的可用，越界的有诊断，缺省 bot 照常建。
3. 真实浏览器、打开作品的窗口：设置里打开“Bot”页，把名字改成“小璃”并回车，消息视图头像列与面板头随即写“小璃”；上传一张 1200×800 的 PNG，在“调整头像”里拖到右边、放大到 2 倍后“使用”，bot 目录里出现 256×256 的 `avatar-user.webp`，消息视图里的头像换成新图（地址带新的版本）；“恢复预设头像”后 `avatar-user.*` 不在、头像回到预设；在页面上把审批模式改成“全部放行”，对话里的审批模式控件随即是“全部放行”，再在对话里把审批模式改成“每次询问”，页面上随即是“每次询问”；点“岗位”一行的按钮，设置窗口切到 Profile 页、选中“常驻助手”。重启服务端后名字与头像照旧。
4. 真实浏览器、书房：点齿轮打开设置，“Bot”页列出、可用，有身份与主对话两组，没有“人设与记忆”；名字改空后失去焦点，框里回到原名、没有请求；选一个 30 MiB 的文件，不开“调整头像”，失败原因一行写明太大。

Smoke：`packages/neuro-book/src/plugins/bots/` 的插件测试；验收 3、4 是 `e2e/bot-settings.e2e.ts`。

## 实现合同

- **公开入口**：`nbook/plugins/bots/shared/contracts`（贡献点 `presetsPoint` 与 `BotPresetDeclaration`、远程合同 `botsContract` 与 `BotItem`、`COMPANION_PROFILE`、`mainSessionId`）。
- **owner 与依赖方向**：`nbook.bots` 的服务端入口（`backend/plugin.ts`）持有预设表、bot 记录与创建流程、主对话的持有与远程服务；经 `agentKey` 用 `nbook.agent`，经插件存储记 bot 记录，经平台的插件包查询找第三方预设的文件；`nbook.agent` 不依赖 `nbook.bots`，会话头的 `owner` 只是它给归属插件留的一个字段（[`agent/sessions.md`](../agent/sessions.md) 输出 23）。
- **关键不变量**：
  - 激活里不读写会话：后台任务从自己的缺省预设声明交到接收方时开始，建 bot 与核对文件都在它里面（输出 4，`bots.test.ts`、`backend/service.test.ts`）。
  - 建 bot 先在暂存目录里做完全部复制、写下创建凭据，再改名成 `<bot id>/`，最后写记录并读回；任何一步之后被杀，下次启动都能补完或不登记，不留两份（输出 5，`bots.test.ts`“bot 输出 5”）。
  - 预设的文件核对按代次：撤回之后才查完的结果作废，不复活、也不盖掉同一个 id 后来发布的那份（输出 1，`backend/presets.test.ts`）。
  - 记录读不懂（损坏、版本不认识、bot id 不合规则）时整份当读不懂：不建新的、不登记、不改写原数据（输出 6，`bots.test.ts`）。
  - 停止信号一到就封住：不开始新的工作、不排重试，迟到交回的持有立即放掉（“时序与寿命”，`backend/main.test.ts`）。
  - 头像先整个写进暂存文件（`user/bots/.upload-*`），再改名就位，路由读不到半个文件；任何一步失败，用户头像仍是写之前的样子（输出 11，`backend/avatar.test.ts`）。
  - 同一个 bot 的头像写入排队、一个一个做；改名与头像写入互不等待（输出 13，`backend/avatar.test.ts`、`bots.test.ts`“bot 的改名与头像”）。
  - 改名、换头像、恢复预设头像的回执交回时，`list()` 与 `botsChanged` 已是新值（输出 10–12、“时序与寿命”，`bots.test.ts`“bot 的改名与头像”、`backend/service.test.ts`）。

## 证据

- 批准依据：[提案：NeuroBook 的 bot](../../proposals/neurobot.md)（2026-11-18 接受）第四节第 3、4、12 小节与 2026-11-19 的决策记录；[w00043 t06](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/README.md) 的决定与设计审查的处理；开发者 2026-11-20 批准晋升为 `implemented`，逐句核对后晋升（[核对处理](../../../.agents/works/w00043-neurobot/tasks/t06-main-conversation/evidences/promotion-check-disposition.md)）；岗位 Profile 装日程工具（输出 3，planned）见提案 2026-11-18 的决策记录与 [w00043 t10](../../../.agents/works/w00043-neurobot/tasks/t10-schedule/README.md)。“Bot”页、改名与换头像（输出 9 的用户头像句、输出 10–19、验收 3、4）：开发者 2026-11-30 定的范围与评审板第 1 轮的决定（[w00043 t21](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/README.md) 的“决定”），开发者 2026-12-02 批准晋升，逐句核对见 w00043 t21 的 [`evidences/promotion-check-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-back.txt)、[`promotion-check-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-check-front.txt)，补测见 [`promotion-tests-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-back.txt)、[`promotion-tests-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-front.txt)。人设与记忆做成官方槽位、岗位 Profile 的模板摆好两个槽（输出 3）、没有种子时建空的 `memory/`（输出 5 与验收 1）见 [`memory.md`](memory.md) 的批准依据；bot 必须能用它的 Profile（输出 6、输出 7 的版本 5、输出 17 的 `bot-unavailable` 一句）见 [`main-conversation.md`](main-conversation.md) 的批准依据；这几处开发者 2026-12-02 批准晋升，逐句核对见 w00043 各 Task 的 `evidences/promotion-check-*.txt`。
- 实现入口：[`backend/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/backend/plugin.ts)（服务端入口、远程服务）、[`backend/bots.ts`](../../../packages/neuro-book/src/plugins/bots/backend/bots.ts)（启动与 bot 列表）、[`backend/create.ts`](../../../packages/neuro-book/src/plugins/bots/backend/create.ts)（建 bot 与创建凭据）、[`backend/presets.ts`](../../../packages/neuro-book/src/plugins/bots/backend/presets.ts)（预设的文件核对）、[`backend/store.ts`](../../../packages/neuro-book/src/plugins/bots/backend/store.ts)（bot 记录）、[`backend/profile.ts`](../../../packages/neuro-book/src/plugins/bots/backend/profile.ts)（岗位 Profile）、[`shared/contracts.ts`](../../../packages/neuro-book/src/plugins/bots/shared/contracts.ts)；换头像与改名、“Bot”页：[`backend/avatar.ts`](../../../packages/neuro-book/src/plugins/bots/backend/avatar.ts)（头像路由的读写与排队）、[`web/plugin.ts`](../../../packages/neuro-book/src/plugins/bots/web/plugin.ts)（分区声明与页面入口）、[`web/page-host.ts`](../../../packages/neuro-book/src/plugins/bots/web/page-host.ts)、[`web/settings-page.ts`](../../../packages/neuro-book/src/plugins/bots/web/settings-page.ts)（页面模型）、[`web/avatar-http.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-http.ts)、[`web/avatar-crop.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-crop.ts)、[`web/failure-text.ts`](../../../packages/neuro-book/src/plugins/bots/web/failure-text.ts)、[`web/memory-actions.ts`](../../../packages/neuro-book/src/plugins/bots/web/memory-actions.ts)、[`web/components/BotSettingsPage.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotSettingsPage.vue)、[`BotIdentity.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotIdentity.vue)、[`BotMainGroup.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotMainGroup.vue)、[`BotMemoryGroup.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/BotMemoryGroup.vue)、[`AvatarCropDialog.vue`](../../../packages/neuro-book/src/plugins/bots/web/components/AvatarCropDialog.vue)
- 合同测试：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实内核与 `nbook.agent`，输出 1–7 与验收 1、2）、[`backend/presets.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/presets.test.ts)（输出 1）、[`backend/service.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/service.test.ts)（输出 4、时序与寿命）、[`backend/main.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/main.test.ts)（停止的先后）；输出 3 的模板与两个槽、输出 5 的空 `memory/`、输出 7 的版本 5：`bots.test.ts`（“人设与常驻记忆”的验收 1、6，bot 验收 1，按版本 4 调得 `version-changed`）；输出 17 的 `bot-unavailable` 一句：[`web/settings-page.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/settings-page.test.ts)、[`bot-settings-page.dom.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/bot-settings-page.dom.test.ts)；输出 9 的用户头像句、输出 10–13、失败表的头像与改名诊断：[`backend/avatar.test.ts`](../../../packages/neuro-book/src/plugins/bots/backend/avatar.test.ts)（头像路由）、[`shared/contracts.test.ts`](../../../packages/neuro-book/src/plugins/bots/shared/contracts.test.ts)（名字规则）、`bots.test.ts`（“改名与头像”）、`backend/service.test.ts`（时序与寿命）；输出 14–19：[`web/settings-page.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/settings-page.test.ts)、[`web/page-declaration.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/page-declaration.test.ts)、[`web/avatar-crop.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-crop.test.ts)、[`web/avatar-http.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/avatar-http.test.ts)、[`web/failure-text.test.ts`](../../../packages/neuro-book/src/plugins/bots/web/failure-text.test.ts)、`web/bot-settings-page.dom.test.ts`、[`e2e/bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)（验收 3、4）；没有用例：失败表的 `bots.avatar-undo-failed`（真实运行时造不出，见 [`promotion-tests-back.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-back.txt)）、输出 14 页面窄于 600px 时左列收成下拉的切换（happy-dom 量不到布局，见 [`promotion-tests-front.txt`](../../../.agents/works/w00043-neurobot/tasks/t21-bot-settings/evidences/promotion-tests-front.txt)）
- Smoke：[`bots.test.ts`](../../../packages/neuro-book/src/plugins/bots/bots.test.ts)（真实内核、真实 `nbook.agent`、本机假端点）；验收 3、4：[`e2e/bot-settings.e2e.ts`](../../../packages/neuro-book/e2e/bot-settings.e2e.ts)（真实浏览器）
