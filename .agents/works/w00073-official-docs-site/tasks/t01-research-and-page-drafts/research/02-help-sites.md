# 02 新手帮助站调研（边看边记）

调研日期 2026-12-20。方法：用 Chrome 无头打开真实页面，桌面 1280 宽与手机 390 宽各截一张，读正文文字；抓不到的写明“没看到”。下面每条结论后面的链接都是实际打开过的页面。
截图与脚本在临时目录里，不入库。

## A. Notion（中英文都看）

**页面 1：英文 Create a page** https://www.notion.com/help/create-your-first-page
- 第一屏：标题“Create a page” + 一个 YouTube 嵌入的官方课程视频封面（Academy 课程），再往下一句话说明“每个页面都是一块空白画布，照下面几步建第一个”。没有产品介绍，直接上手。
- 一页 3 小节：Create a page、Start writing、Try a slash command。每节 1 到 3 句话加 2 到 3 个要点，每个要点 15 到 30 个英文词。
- 配图：第 1 节是一张静态截图，用红色箭头指着“新建页面”按钮，图下有一行图注“New page”；第 2、3 节是无声短视频（页面里量到的时长：8.5 秒、5 秒，静音、不循环、无控件，点一下才播）。静图负责“点哪里”，短视频负责“一连串动作”。
- 怎么告诉人做对了：没有明说“你应该看到……”。靠截图本身（图里就是做完后的样子）和 `/h1`、`/todo` 这种可以马上试的小例子。
- 做不成怎么办：这页没有。只有页尾“这篇有帮助吗？”点赞点踩，和“下一篇：Create a subpage”卡片。排错放在左侧栏的独立分类“Troubleshoot”。
- 手机 390 宽：不出横向滚动条；侧栏收成一个“← Notion basics”返回键和搜索框；截图缩到一屏宽，图里的字看不清（只能看出大概位置，红箭头仍看得见）；短视频占位是空白框。

**页面 2：英文 Start here** https://www.notion.com/help/start-here
- 第一屏就是一个大视频（Notion is……），文字只有两三句：“Notion 是一堆积木，可以搭文档、数据库、网站……别担心一下子学不完，我们一起慢慢发现”。没有步骤。
- 末尾“下一篇：What is a block?”，把一组页面串成一条线（页尾卡片：Start here 到 What is a block；Create a page 到 Create a subpage）。
- 价值：新手第一页不教操作，先给一句“不用一次学会”的安心话。弱点：整页没有可以动手的事，视频没点开就几乎是空页。

**页面 3：中文 创建页面** https://www.notion.com/zh-cn/help/create-your-first-page
- 结构与英文完全一致，页首有一条浅蓝提示“此内容可能由 AI 翻译”。
- 发现的问题：正文有错字“假如果你需要一些灵感”；英文 `/todo` 在中文版写成 `/待办`（跟界面语言走，这点是好做法）；其余图与视频仍是英文界面（截图里的 Acme Inc.、Company Home 都是英文），中文读者对着英文截图找按钮。
- 手机 390 宽：与英文版一样可读。

小结：Notion 新手页的套路是“一个动作一小节 + 图只负责定位 + 页尾串下一篇”，不做“你做对了”的检查点，也不在页内放排错。

## B. “AI 改东西前先问你”和“撤销”：Notion AI、Cursor、Claude Code、Codex

**Notion AI / Notion Agent** https://www.notion.com/help/notion-agent 、 https://www.notion.com/help/notion-ai-faqs
- 开头第三句就讲边界：“Agent 的权限和你一样，你看不到、改不了的内容它也看不到、改不了。”一句话把“它会不会乱动别人的东西”答完。
- 先问再做：写在各个连接器小节里的一句话，例如连了 Gmail 后“发送这类写操作会先请你确认”；设置里另有开关“对外部网页请求要求确认”。也就是说确认写在具体动作旁边，不是单独一页大道理。
- 撤销：在这两页里没搜到“撤销 AI 的改动”的说明。官方页只说 Agent 能读版本历史；撤回要靠通用的页面历史（第三方文章讲了做法，官方这两页没写）。
- 没看到：官方页 https://www.notion.com/help/review-and-approve-plans-before-notion-ai-runs（FAQ 里列了这个标题，“运行前审阅并批准计划”）打开后被跳回分类页，页面已不存在或改了地址，内容没看到。

**Cursor（现在文档站显示的品牌是 Grok Build / SpaceXSI Docs，这是我打开 cursor.com 地址时看到的，我没去核对这是不是同一个产品）；页面里没提一键撤销** https://cursor.com/docs/agent/security
- 开头两句：“AI 可能出乎意料，所以给它加护栏。默认情况下，敏感操作要你手动批准。”然后按“它能碰什么”分五块：读文件、改文件、终端命令、外部工具（MCP）、网络请求。每块一两段，读完就知道哪些会弹确认。
- 老实话：“智能体改工作区文件不用批准，改动立刻写盘。请一直用版本控制，这样能撤回。”也就是它不提供一键撤销，让你靠 Git。还有一句黄色警告：开了自动重载，改动可能在你看到前就生效。
- 写法特点：不用“危险模式”这类吓人词，写“默认怎样、想放宽去哪里设”。

**Claude Code** 权限 https://code.claude.com/docs/en/permissions 、 撤销 https://code.claude.com/docs/en/checkpointing
- 权限页是参考手册，写给开发者：模式表（default、acceptEdits、plan、auto、bypassPermissions）一行一个，每个模式一句“它自动批准什么”。对新手太密，但“用户一眼能看出每档默认多放权”这个表格形式值得学。
- 一句最关键的话：“权限规则由 Claude Code 执行，不由模型执行；你在提示词里写的话不会改变这些规则。”这是在回答“AI 会不会不听话”。
- 撤销页：第一句就给命令“/rewind 或 /undo”；然后讲“每发一条消息自动存一个还原点、保留最近 100 个、约 30 天后清理”；后面有一整节“限制”，直说哪些撤不回（终端命令改的文件、子任务改的文件、你自己在期间改的内容），最后一句“这不能代替 Git”。
- 好处：先说能做什么，再老实说不能做什么，具体到时限和数量，读者知道该不该信。

**Codex** https://learn.chatgpt.com/docs/agent-approvals-security （从 developers.openai.com/codex/agent-approvals-security 跳转而来）
- 用沙盒加批准两个旋钮讲：只读、可写工作区、完全放开；“需要时才问”“从不问”。开头就说“默认没有网络”。
- 撤销：页面里没有产品内撤销，只在“版本控制”一节建议“用分支和小步提交，方便小步回滚”。
- 弱点：枚举名（`workspace-write`、`on-request`）直接当标题，不懂技术的人看不下去；它还夹着一个“已退休的策略”小节，对新人是噪音。
- 没打开成功：我用浏览器脚本抓这个页面失败（页面脚本异常），内容来自搜索工具的网页读取摘要，没有亲眼看版面。

小结：四家的共同点是三件事——默认什么要问、你能放宽到哪、改坏了怎么回去；做得最好的是 Claude Code 撤销页的“限制”一节（承认撤不回的部分），和 Notion 把确认写在具体动作旁边。

## C. “接 AI 模型、填密钥”怎么写：Novelcrafter、Obsidian Copilot、Cherry Studio、沉浸式翻译、Chatbox、LobeChat

**Novelcrafter（写小说的软件，最接近我们）**
- 密钥是什么：https://www.novelcrafter.com/help/faq/ai-connections/what-is-an-api-key 一页只有一分钟读完，分两段：先写“技术版”（API 是什么缩写），再写“简单版”：“API 密钥像一个密码，让一个程序能和另一个程序说话；就像你要用钥匙开前门。”读者可以只读第二段。
- 接 OpenRouter：https://www.novelcrafter.com/help/docs/ai-connections/openrouter 标注“3 分钟读完、最后更新 2026 年 2 月 8 日”（页头就带日期，读者能自己判断旧不旧）。步骤是“点头像 → 设置 → 找到 OpenRouter 点连接 → 登录或注册 → 回主页”，一共 8 步、一步一行；每步都有一张截图，左边一条竖线串起黑色圆形编号。关键设计：点“连接”后跳到 OpenRouter 授权，用户全程不用复制粘贴密钥。
- 花多少钱：用一个蓝色提示框写“OpenRouter 需要你先充值，像预付费手机卡，用来管住花销；便宜或免费模型，第一次充的钱可能用上几个月”。页面还写了“可以设个额度上限，也可以不设，不用设”。另有一页 https://www.novelcrafter.com/help/faq/ai-and-prompting/ai-cost 用一个假想的生成（输入约 4,176 个词元、输出约 500）算美元；它直接注明“数字截至 2024 年 11 月”，并说不同模型的“词元”算法不同。弱点：全是美元、词元，没换成“写一章大约几分钱”；https://www.novelcrafter.com/help/faq/ai-and-prompting/high-ai-costs 列了贵的五个原因，这页对新手有用。
- 做不成：同一页末尾“排错”小节，写的是真实最常见的两个：看不到 Claude、GPT-4 模型（多半是余额不够，并提醒充 5 美元不会全到账，有手续费）；提示“密钥无效”（多半是给密钥设了额度上限用完了，怎么改写得很具体）。
- 入口页：https://novelcrafter.com/docs/guides/connecting-ai 标题直接写“第一次连接 AI（可选）”。“可选”两个字告诉新手：不连也能先用。里面还说“很多用户一天只花几分钱”。
- 其它：有一条 FAQ 专门回答“我已经订了 ChatGPT Plus / Claude Pro 能不能用”（标题见 https://www.novelcrafter.com/help/faq/ai-connections/what-is-an-api-key 页内的上一篇链接；这条我没点开）。别家改版的办法：整页没有“别家改版了怎么办”，只在截图里偶尔出现第三方界面。

**Obsidian Copilot 插件（文档在代码仓库里的 Markdown）** https://raw.githubusercontent.com/logancyang/obsidian-copilot/master/docs/getting-started.md
- 新版（V4）基本把“填密钥”降为备选：推荐路径是“下载并安装 OpenCode，由插件托管”；要自带密钥再去“BYOK”页签，说“密钥存放在这台设备的 Obsidian 钥匙串里”；链接已有的 Claude Code、Codex 时直接写“用的是命令行里的登录账号，不用把那个账号的密钥粘进 Copilot”。
- 第一次对话那一节有现成的安心话：“选 Default 时，聊天会显示它在做什么，需要你批准的动作会先问你。”并给了一句可直接复制的第一条指令“看看这个库里没做完的待办，列个简短计划”。
- 弱点：整页没解释“密钥是什么”“花多少钱”，默认读者知道；页面是 GitHub 上的原始文字，没有图。

**Cherry Studio（中文 AI 客户端）** https://docs.cherry-ai.com/pre-basic/settings/providers
- 一句话化解叫法混乱：“不同服务商把它叫密钥、Key、API Key、令牌，指的是同一个东西。”
- 有“检测”按钮和成功标志：填完点“检测”、选个模型试；并在页尾提醒“务必打开服务商右上角的启用开关，否则模型不会出现在列表里”——这是新手最常卡的一步，被单独写出。
- 弱点：这一页是“设置页每一项的说明”，没写怎么去服务商申请密钥，也没写花多少钱（它指向另一页“服务商配置”，我没点开）；逗号分隔多个密钥、`#` 结尾地址这些进阶内容混在第一屏旁边。

**沉浸式翻译（浏览器翻译插件）** https://immersivetranslate.com/zh-Hans/docs/services/openai/
- 先把最大的误解说破：“OpenAI 的 API 和 ChatGPT 是两个不同的服务，要开通的是 API，而不是 ChatGPT Plus。”
- 先给“省事路线”：第一条就是“开通沉浸式翻译 Pro 会员后直接用（推荐）”，自己填密钥放在第二条。
- 花多少钱：用具体事实“约 66 万英文字符花 1 美元（gpt-3.5-turbo）”，同时提示新账号每分钟只能请求 3 次、出错正常。弱点：价格数据是旧模型的；“OpenAI 不开放中国大陆手机号注册”只一句带过，没给办法。

**Chatbox** https://docs.chatboxai.app/en/guides/providers/openrouter
- 结构最规整：先“拿密钥”（5 步：访问网站、注册、进 API Keys 页、点 Create Key、复制，并告诉你密钥长什么样 `sk-or-v1-...`），再“在 Chatbox 里填”，再“点 Check 验证，成功会提示”，再“Fetch 拉模型列表”，最后常见问题三条（密钥格式、价格、连接问题）。
- 图：页内量到 3 张 768×480 的静图（欢迎页、服务商列表、配置页），不是每步一张；页脚写“最后更新 11 个月前”，没人维护的信号很明显。弱点：“在中国大陆可能需要代理”一句话带过。

**LobeChat / LobeHub** https://lobehub.com/docs/usage/providers/openai
- 两步：“第一步拿 OpenAI 密钥”“第二步在 LobeHub 里填”。重要的坑写在第一步里：“要国际手机号和非中国大陆邮箱”“新用户送 5 美元，3 个月有效”“使用 API 可能产生费用”。
- 手机上看：见下面 E 部分。别家截图小到看不清字，没有任何标注；密钥创建的三张图是 OpenAI 网站的原始截图。

小结：1）最好的做法是 Novelcrafter 的“授权一键连接”，用户根本看不到密钥；做不到时用 Chatbox 的“拿密钥、填密钥、点检查”三段。2）“花多少钱”几乎都写成美元和词元，没人换成“写一章要几分钱”，是个缺口。3）没有一家写“别家网站改版了怎么办”；实际做法只有页头带更新日期和“数字截至某月”。

## D. 其余站的新手页：Obsidian、Figma、CapCut

**Obsidian 帮助站** https://help.obsidian.md/ 、 https://help.obsidian.md/Getting+started/Create+a+vault
- 首页“开始”只有 6 行链接，顺序就是第一次用的顺序：下载安装、创建库、创建第一条笔记、链接笔记、导入笔记、跨设备同步。
- “创建库”页：一句话说第一次打开会问你什么，然后两个小标题“创建空库”“打开已有文件夹”，各 3 到 4 步，每步是“点哪个按钮/填哪一项”，10 个词以内。末尾一句“库已设好，可以去创建第一条笔记了”并带链接，当成交接。
- 打开的这两页没有图、没有视频、没有“做不成怎么办”，也没有“做对了”的检查；纯文字、最短路径。适合会操作的人，不太会的人缺乏对照。
- 手机宽度没单独截，页面是文字站，不出横向滚动条的概率高，但我没验证。

**Figma 的“做第一个按钮”项目页** https://help.figma.com/hc/articles/14078912322199-Design-your-first-button
- 第一屏：标题、一个“项目概览”小盒子（产品、涉及的功能、时长 10 分钟）、一段话说“这个项目做什么”、然后第一张图就是做完后的成品动图（图注写“我们要做的按钮的动画”）。右侧目录顶上写“本文约 7 分钟”。
- 结构：先给结果，再 4 小节动手（加文字、自动布局、上样式、测试）。每小节 2 到 4 步，步骤里的按钮名、键盘键、要填的值都画成小方框（如 `T`、`Label`、`16`），一眼找到要打的字。
- 把“为什么”从步骤里拿出去：紫色提示框“为什么要给图层起名”“为什么按钮要圆角”，想知道的人才读；步骤本身保持短。
- 怎么告诉你做对了：专门一节“试试你的按钮”：“双击文字，输入 Sign up，按钮会自己变宽”，让读者自己验证；结尾“恭喜！你刚设计了一个会自动变宽的按钮”，下面还有一道“检查你学会了没”的判断题和“下一个项目”。
- 做不成怎么办：这页没有。
- 手机 390 宽：不出横向滚动条；整页很长（约 13,400 像素，十几屏）；图缩到一屏宽，只能看大意。

**Figma 的“What is Figma?”** https://help.figma.com/hc/en-us/articles/14563969806359 （打开的页面标题是“What is Figma?”）：一页罗列 10 个产品，每个一段 40 到 60 词，页尾有“选你的角色”（设计师、开发、产品经理）入口。这是产品清单，不是新手页；只有“按角色分流”这一点值得学。

**CapCut（剪映国际版）** https://www.capcut.com/resource/how-to-start-video-editing-as-a-complete-beginner
- 它没有传统帮助中心的新手页，我搜到的最接近的是官网“资源”栏目这篇（2026 年 12 月 4 日）：“用 30 分钟做第一个作品”。
- 做法：定死目标（三段你自己拍的素材、加一条字幕、配音乐、导出），用一个小故事贯穿（美术室里放画笔），6 步，每步先写手机版再写电脑版，每步约 60 到 100 词，偏长。
- 最有价值的是最后一步“导出后回头验收”：先看一遍有声的，再看一遍静音的，并附问题清单：“洗刷子的镜头在不在架子之前？每个字都在画面里吗？”这样把“怎么知道做对了”写成可勾的问题。
- 它是营销文章：页头有“免费试用”按钮，文末有“热门推荐”。手机上，右下角“注册送积分”弹窗盖住了正文，要自己点叉关掉（我亲眼看到）。
- 没看到：剪映国内版（capcut.cn）官方帮助中心搜不到，只看到第三方教程，没引用。

## E. 写作与效率类产品：Sudowrite、Scrivener、Linear、Raycast、飞书

**Sudowrite（AI 写小说）快速开始** https://docs.sudowrite.com/getting-started/dQph1snuwbfMWG9wRjsNug/quick-start/2A4FjtiocrtxHPUyz6WZgR （页尾标“最后更新 2026 年 1 月 7 日”）
- 整页只有三块：“不到 11 分钟上手”的视频、一句“更喜欢读文字的话，下面有完整文字稿”（折叠开关）、“第一次注册会直接进入产品导览；想重看，点右上角问号选 Quickstart Tour”。
- 价值：新手第一步不是读页面，而是进软件走导览；页面只负责“补课”。页尾三个表情“有帮助吗”（😞😐🤩）。
- 花多少钱：https://docs.sudowrite.com/plans--account/wBnmhtSyMcWtk2BLzifGkz/what-are-credits/qzSpgs9UDPEtwYcdczkLd3 （更新于 2026 年 12 月 8 日）用“游戏厅代币”打比方，并直接折算成字数：“专业版 150 万点数，一个月可能生成 7.5 万到 75 万 AI 字，看你怎么用。”这是我看到的唯一一家把花费说成“字数”的（它自带模型，没有“密钥”这一步）。

**Scrivener（长篇写作软件）** https://www.literatureandlatte.com/learn-and-support/video-tutorials
- 新手路径：软件自带“互动教程”（帮助菜单里打开，本身就是一个可编辑的 Scrivener 项目），官网视频是补充。
- 视频页：每条标题上方标“入门 / 10 分 20 秒”这样的时长和分类，下面一句话说明，如“一部《Scrivener 的核心概念》动画，1 分 56 秒”；有平台筛选“我想看 macOS 的视频”。
- 没看到：互动教程项目本身（要装软件）；只看到官网页。
- 手机 390 宽：第一屏被整屏的 Cookie 同意窗盖住（见 H）。

**Linear** https://linear.app/docs/start-guide ：第一句“这份指南帮你从新工作区到把事做起来”，然后上来一个带变速（0.25 到 2 倍）的视频；“先看演示工作区，不用注册”“也可以预约现场上手课”，然后才是“创建工作区”。值得学：先让人不注册、不填信息就能摸一遍。

**Raycast** https://manual.raycast.com/quickstart ：4 步编号，每步一个粗体名词标题 + 2 到 3 句话（30 到 50 词），页内没有截图，每步结尾“详见某某页”。第 4 步写“现在试试刚才的动作：选一个常用应用，按 Cmd+K……”，用上一步的成果当练习。

**飞书“在群组中使用机器人”** https://www.feishu.cn/hc/zh-CN/articles/360024984973 ：标题下写“本文阅读时长：5 分钟”；分“功能简介、操作流程”；操作又拆“桌面端”“移动端”。手机上可读（文字不小）。但第一屏被一个灰蓝说明框占满：内部群外部群的区别、版本号要求，之后才讲怎么做（见 H）。

没找到：橙瓜码字、墨者写作的官方帮助页（搜索没有结果，只有应用商店和第三方教程）；语雀帮助页抓回来是空的；剪映国内版官方帮助搜不到。

## F. 图和短动画怎么配（回答第 2 问）

- 静图与动图的分工（从 Notion、Figma 实测）：静图回答“在哪里点”，短视频回答“一连串动作”。Notion 同一页里：新建页面是一张静图，斜杠命令是 5 秒短视频，输入内容是 8.5 秒视频，都静音、点了才播、没控件（我在页面里量到的）；Figma 的页头图是成品动图，步骤里全是静图。
- 视频长度：Splunk 风格指南规定动图不超过 20 秒，要旁白、复杂标注、要暂停就改用视频（https://help.splunk.com/splunk-style-guide/images/gifs ）；Notion 的短视频 5 到 8.5 秒；长视频一律放“入门概览”：Sudowrite 约 11 分钟、Scrivener 10 分 20 秒，且标时长。声音：短动画没声音；长视频有讲解，Sudowrite 同时给文字稿折叠。
- 标注怎么画：Notion 用红色箭头；Novelcrafter 用黑箭头加黑色方框，并且箭头旁的数字与步骤编号对上（我在手机上亲眼看到）；GitHub 文档规定画橙色方框（它没提箭头）、圆角 4 像素、不挡内容、不塞整句话进图、不放真实用户名、用浅色主题、PNG、144 dpi、250 KB 以内（https://docs.github.com/en/enterprise-cloud@latest/contributing/writing-for-github-docs/creating-screenshots ）。GitHub 还有一条：“文字就能讲清的步骤不要截图；只有界面元素难找（小、藏在下拉里、选项多）才配图。”
- 无障碍与文字稿：动图读者不能暂停，难写替代文字（Splunk）；Figma 给首图写了替代文字“展示我们要做的按钮的动画”。
- 图过时了怎么办：
  - 页头页脚写日期：Novelcrafter（2026 年 2 月 8 日）、Sudowrite（2026 年 12 月 8 日）、Chatbox（页脚“11 个月前更新”，也是过期信号）。
  - 数字标注截止时间：Novelcrafter 费用页“数字截至 2024 年 11 月”。CapCut 文章写“截至 2026 年 12 月，部分特效和导出选项……”。
  - 自动重拍：Tallyfy 的做法（https://tallyfy.com/engineering-docs-screenshot-maintenance/ ）：每张主截图写成“登录演示账号、打开页面、去掉弹窗、截图、加标注”的脚本，定时重拍对比；日期、邮箱这类小变化自动通过，其余人工并排看；变化合成 GitHub 合并请求，只许改图片。他们 2024 年四次审计，每次检查 264 到 328 张，其中 23 到 69 张已与产品不符。作者自称是厂商，属一手经验但带推销，我没独立验证。
  - 换图不换文件名：GitHub 规定“替换旧图时保留文件名”，改名要全仓搜引用。
  - 少放图：GitHub 的“能用文字就不截图”本身就是降低过期面。

## G. 手机上看（390 宽，回答第 5 问）

- 没有横向滚动条：Notion、Figma、Novelcrafter、Lobe、飞书、CapCut、Scrivener 官网共 7 个页面量过，`scrollWidth` 都等于 390。
- 真正的问题是第一屏：Scrivener 视频页整屏盖着 Cookie 同意窗（要点“拒绝”才见正文）；CapCut 文章右下角有注册积分弹窗盖住正文；Notion 底部一块 Cookie 条盖住视频下半。
- 图：Notion、Figma、Lobe 的截图缩到一屏宽，界面里的字完全看不清，只能看形状；Lobe 的图下方还留着一大块空白灰框；Novelcrafter 的黑箭头与数字在手机上仍然看得见，所以“标注比界面小字更可靠”。
- 排版：Novelcrafter 的编号圆圈在手机上仍然好认，文字约 16 像素；飞书文字大，读起来舒服；Figma 项目页手机上约 13,400 像素高，十几屏。
- 侧栏：Notion 与 Figma 把目录收成“返回上一级”和汉堡按钮；Novelcrafter 的站内目录手机上藏起来。
- 没看到：我没有对 Obsidian 做手机截图。

## H. 反例：哪几页让新手看不下去

1. Notion Start here https://www.notion.com/help/start-here ：整页就是一个要点开的视频和三句话；没点开视频就几乎没有信息，也没有一步可做的事。
2. Notion 中文页 https://www.notion.com/zh-cn/help/create-your-first-page ：机器翻译提示条、一个错字“假如果”、图仍是英文界面。
3. Figma What is Figma? https://help.figma.com/hc/en-us/articles/14563969806359 ：产品清单，不教任何一步。
4. Codex 批准与沙盒 https://learn.chatgpt.com/docs/agent-approvals-security ：标题和正文直接用配置值（`workspace-write`、`on-request`），夹着“已退休策略”迁移说明，外行读不下去。
5. Claude Code 权限页 https://code.claude.com/docs/en/permissions ：整页约 8 万字符，是参考手册；新手看到的是规则语法，不是“它会不会乱动我的文件”。（撤销页相反，是正例。）
6. 飞书群机器人页：第一屏是版本号与内外部群规则框，操作步骤在后面。
7. Lobe 的 OpenAI 页 https://lobehub.com/docs/usage/providers/openai ：第一条就要“国际手机号和非大陆邮箱”，没给办法；3 张 OpenAI 网站截图缩小后看不清；没有“怎么知道成功了”。
8. Notion 的“运行前审阅批准计划”页面：官方 FAQ 里还挂着链接，打开却回到分类页（链接腐烂）。
9. Cursor 的旧地址 docs.cursor.com/en/agent/terminal 现在显示成“Grok Build”文档，文档站换牌后读者找不到原来的页面。

## I. 回答第 1 问：挑 5 页逐步看

1. Notion Create a page（A）：第一屏 = 课程视频；3 小节，每小节 1 到 3 句；静图红箭头 + 短视频；无检查点；排错不放页内。
2. Figma 做按钮项目（D）：第一屏 = 概览盒（10 分钟）+ 成品动图；4 小节每节 2 到 4 步；“试试你的按钮”做验证；“为什么”放提示框；末尾判断题。
3. Novelcrafter 接 OpenRouter（C）：第一屏 = 3 分钟阅读 + 日期 + 视频 + 一个“预付费手机卡”提示框；8 步一步一行，每步一图带编号箭头；排错在页尾，写最常见的 2 个；说明密钥另有一页两段式。
4. Sudowrite Quick Start（E）：第一屏 = 11 分钟视频；不教步骤，教“回到软件里重走导览”；文字稿折叠。
5. Raycast Quickstart（E）：第一屏 = 一句话说它是什么；4 步，每步 30 到 50 词，没有图，下一步用上一步的成果。

## J. 我们可以直接学的做法（10 条以内）

1. 第一屏先给“做完是什么样”：成品动图加“约 10 分钟”的概览盒。 https://help.figma.com/hc/articles/14078912322199-Design-your-first-button
2. 步骤里的按钮名、键盘键、要填的字用小方框标出来，原因与背景放进可展开的提示框，步骤保持一两行。 同上
3. 每个小任务结尾写一个读者自己能做的验证：“双击文字输入 Sign up，按钮会自己变宽”；或给问题清单（“静音再看一遍，字都在画面里吗”）。 同上；https://www.capcut.com/resource/how-to-start-video-editing-as-a-complete-beginner
4. 接 AI 模型尽量做成“点连接、登录授权”，用户不碰密钥；不得不填时用“拿密钥、填密钥、点检查、拉模型列表”四段，并把“要先打开启用开关”这类常见坑单独写一行。 https://www.novelcrafter.com/help/docs/ai-connections/openrouter 、 https://docs.chatboxai.app/en/guides/providers/openrouter 、 https://docs.cherry-ai.com/pre-basic/settings/providers
5. 解释“密钥是什么”写两段：外行版一句（像开门的钥匙或密码），技术版另起一段；入口页标“可选”，告诉新手可以先不接。 https://www.novelcrafter.com/help/faq/ai-connections/what-is-an-api-key 、 https://novelcrafter.com/docs/guides/connecting-ai
6. 花钱要换成作者看得懂的单位（写一章约几分钱、一个月约多少字），不要只给美元和词元；Sudowrite 的“折合字数”和 Novelcrafter 的“预付费手机卡”都值得学。 https://docs.sudowrite.com/plans--account/wBnmhtSyMcWtk2BLzifGkz/what-are-credits/qzSpgs9UDPEtwYcdczkLd3
7. 把“AI 改东西前先问你、改完怎么回去”拆成三句固定话：默认什么会先问、你能放宽到哪、撤不回的是什么；撤销页要有“限制”小节。 https://code.claude.com/docs/en/checkpointing 、 https://www.notion.com/help/notion-agent
8. 配图规矩：只在“难找”的地方配静图，标注用带编号的箭头加方框、编号与步骤对上；连续动作用 5 到 20 秒无声短视频；换图保留文件名；页头写“最后更新”。 https://docs.github.com/en/enterprise-cloud@latest/contributing/writing-for-github-docs/creating-screenshots 、 https://help.splunk.com/splunk-style-guide/images/gifs
9. 别家网站的截图当易腐品：每张截图登记来源页面与截图日期，数字写“截至某月”，写成可重跑的脚本定期重拍（Tallyfy 做法）。 https://tallyfy.com/engineering-docs-screenshot-maintenance/
10. 手机上先保证第一屏干净（不放弹窗和说明框），图里的关键信息靠箭头与编号，不靠界面里的小字；长视频配文字稿折叠。 https://docs.sudowrite.com/getting-started/dQph1snuwbfMWG9wRjsNug/quick-start/2A4FjtiocrtxHPUyz6WZgR

## 没做到的与不确定处

- 没有一家写“别家改版了怎么办”；第 9 条是从 Tallyfy 的通用截图维护做法推到“别家网站截图”上，属我的推断。
- 没打开：Scrivener 互动教程本体、剪映国内版官方帮助、橙瓜码字、墨者写作、语雀官方帮助。
- Cursor 文档显示 Grok Build 品牌，我没核对与 Cursor 产品的关系。
- Codex 页由网页读取工具摘要，不是我亲眼看版面。
- 搜索工具给出的网页读取摘要（Novelcrafter 之外的搜索结果、Notion 撤销方式的第三方文章）只当线索，没有当结论。
