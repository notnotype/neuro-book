# 给 AI 读的文档：各家做法调研（进行中，边看边写）

调研日期 2026-12-20。证据标记：【实测】= 我用 curl 或 Playwright 真打开过；【推断】= 没直接看到、靠旁证。
没打开成功的会单独写“没看到”。

## 一、已实测的“每页怎么取 Markdown”（第 2 项，先写）

| 站点 | 加 .md | Accept: text/markdown | 响应头里的线索 | 备注 |
|---|---|---|---|---|
| Claude 开发者平台文档（platform.claude.com/docs） | 能。`/docs/en/home.md` 返回 200、`text/markdown` | 我用 curl 带浏览器 UA 试，仍返回 HTML【实测】 | 网页版带 `link: <…home.md>; rel="alternate"; type="text/markdown"`；.md 版带 `link: <网页地址>; rel="canonical"` | .md 开头是 YAML 头（title、url、description），正文里还留着 `<HomePage>` 这样的自定义标签 |
| Claude Code 文档（code.claude.com/docs，Mintlify） | 能。`/docs/en/overview.md` 返回 200 | 我带浏览器 UA 试，仍返回 HTML【实测】 | 网页和 .md 响应都带 `link: </docs/llms.txt>; rel="llms-txt"`、`llms-full-txt`、`agent-skills`、`mcp-server-card`、`agent-card`；.md 带 `x-robots-tag: noindex`；网页 HTML 的 head 里还有一句写给 AI 的 HTML 注释，说“本页有 Markdown 版，发 Accept: text/markdown 也行” | .md 开头是一段 `agent:` YAML，告诉 AI 站内搜索接口 `/docs/.well-known/search?q={query}` |
| Svelte（svelte.dev/docs） | 能。`/docs/svelte/overview.md` 返回 200，`content-length: 955` | 未测 | 网页带 `link: <…overview.md>; rel="alternate"; type="text/markdown"`；.md 带 `rel="canonical"` 回网页 | .md 第一行就是 `# Overview`，没有 YAML 头 |
| Stripe（docs.stripe.com） | 能。`/payments/checkout.md` 返回 200，5811 字节，`x-robots-tag: none` | 带 `Accept: text/markdown` 直接返回 400（nginx）【实测，原因没查】 | 网页带 `link: </.well-known/skills/index.json>; rel="service-meta"`，`vary: Accept, User-Agent` | 站内链接在 .md 里都改写成了 `….md` 地址 |
| Nuxt（nuxt.com/docs） | 能。`/docs/4.x/getting-started/introduction.md` 返回 200 | 同一地址不加 .md、带 Accept，连接被服务器重置（curl 92），但返回的内容正是 Markdown【实测，行为不稳】 | .md 带 `link: <网页>; rel="canonical"` 和 `rel="alternate"; type="text/html"`；`x-robots-tag: index, follow…`（注意：Nuxt 的 .md 允许被索引） | YAML 头里有 `canonical_url` |
| Expo（docs.expo.dev） | 未测 .md | 未测 | 所有响应带 `x-llms-txt: /llms.txt` 和 `link: </llms.txt>; rel="llms-txt", </sitemap.xml>; rel="sitemap"`【实测】 | 把 llms.txt 和 sitemap 都放进响应头，很值得学 |

没看到：OpenAI 平台文档（platform.openai.com 对 curl 重定向到首页，没拿到正文）、Supabase、Cloudflare、Vercel 的 .md 还没测（后面补）。

## 二、已实测的“复制 Markdown / 在 AI 里打开”菜单（第 1 项，先写）

### Claude Code 文档（Mintlify 站）
- 位置：页面标题右侧的分体按钮“Copy page”，旁边有一个下拉箭头。【实测，Playwright 点开】
- 菜单三项，都不是普通链接，是点击后用脚本处理：
  1. Copy page（副标题 Copy page as Markdown for LLMs）：把 .md 全文放进剪贴板。我读回剪贴板，17824 字符，开头是 `agent:` YAML 和一段“Documentation Index：完整目录在 …/llms.txt，先看目录再探索”的引言，然后才是正文。
  2. View as Markdown：新开窗口，地址就是 `/docs/en/overview.md`。
  3. Open in Claude：新开窗口，地址格式（我从 window.open 参数里抄到的）：
     `https://claude.ai/new?q=Read%20from%20https%3A%2F%2Fcode.claude.com%2Fdocs%2Fen%2Foverview.md%20so%20I%20can%20ask%20questions%20about%20it.`
     预填提示词原文：`Read from https://code.claude.com/docs/en/overview.md so I can ask questions about it.`
- 这一家的菜单里没有 ChatGPT、Gemini。

### Vercel 文档
- 页面右上有“Ask AI”按钮，标题下有“Copy page”按钮【实测，Playwright 找到】。菜单内容还没点开，后面补。

### 平台文档（platform.claude.com）、Stripe
- 平台文档首屏我没找到“复制/在 AI 里打开”的按钮（只有无关链接）；Stripe 页面 45 秒打不开，没看到。后面补测。

### ElevenLabs 文档（Mintlify 站，菜单里是真链接，最好抄）【实测，Playwright 读 href】
位置：标题右侧“Copy page”下拉。九项（括号内是点了去的地址，提示词都是同一句，只换页面地址）：
- Copy page：把 Markdown 放进剪贴板（脚本处理，不是链接）
- View as Markdown：`https://elevenlabs.io/docs/overview/intro.md`
- LLMs index：`https://elevenlabs.io/docs/llms.txt`
- Open in Claude：`https://claude.ai/new?q=<提示词>`
- Open in ChatGPT：`https://chat.openai.com/?hint=search&q=<提示词>`
- Open in Perplexity：`https://www.perplexity.ai/search/new?q=<提示词>`
- Open in Grok：`https://grok.com/?q=<提示词>`
- Open in AI Studio：`https://aistudio.google.com/prompts/new_chat?prompt=<提示词>`
- Open in Devin：`https://app.devin.ai/?prompt=<提示词>`；Open in Windsurf：`https://windsurf.com/editor?q=<提示词>`；Copy MCP URL：复制文档 MCP 地址
提示词原文（解码后）：`Read https://elevenlabs.io/docs/overview/intro.md so I can ask questions about it.`

### Mintlify 官方说明（读它自己的文档 contextual-menu.md）
- 内置菜单项标识：copy、view、assistant、download-pdf、chatgpt、claude、perplexity、grok、aistudio、devin、windsurf、mcp；还能自定义项（title、description、href，href 可带 `$page`=整页 Markdown、`$path`=页面路径、`$mcp`=MCP 地址占位符）。
- 注意：Mintlify 给 Google 的入口是 **AI Studio（开发者调试台），不是 Gemini 聊天应用**。
- Claude Code 文档那一家是 Mintlify 站，只开了 copy / view / claude 三项；Firecrawl 开了 copy / view / ChatGPT / Claude 四项（点击地址没抓到，菜单项是脚本处理）。

### Gemini 能不能带提示词打开（重点，实测加查资料）
- Gemini 聊天应用（gemini.google.com）：**没有官方的带提示词地址**。我用无头 Chrome（未登录）打开 `gemini.google.com/app?q=PROBE_HELLO_123` 和 `?prompt=…`，输入框是空的，页面里也没有探针词【实测，未登录状态】。网上能搜到的 `?q=`、`?prompt=` 用法全是第三方浏览器扩展（它们自己读参数再往输入框里填），没有 Google 官方文档【查资料】。
- Google AI Studio（开发者调试台）：地址 `https://aistudio.google.com/prompts/new_chat?prompt=<提示词>`，ElevenLabs 的菜单实际在用。我没登录，被重定向到登录页（登录后回跳地址里保留了 prompt 参数），**预填是否生效没法验证**；Google 开发者论坛里有人提需求“让 AI Studio 支持用地址传提示词”，官方只回“谢谢反馈”，说明这也不是有文档承诺的功能【实测加查资料】。
- 各家怎么处理：Claude Code 文档、Firecrawl 不放 Google 入口；Mintlify 把 Google 入口做成 AI Studio（不是 Gemini）；ElevenLabs 同。没见到任何一家放“Open in Gemini”。结论：Gemini 只能“复制 Markdown 后手动粘贴”，或者给 AI Studio 一个尽力而为的链接。

### Vercel
- 标题右侧有“Copy page”分体按钮；“Ask AI”在页眉。我的无头浏览器点不开它的下拉菜单（试了坐标点击、按角色点击，弹出的都是页眉 Logo 菜单），所以**没看到 Vercel 菜单项与跳转地址**。页面里能确认的只有代码块上的“Open in v0”链接：`https://v0.app/chat?q=<提示词>`，提示词是“为这段代码做一个最小示例应用…”加几条要求。

## 二补：Markdown 怎么取（第 2 项补测，用 curl 的 UA，不用浏览器 UA）
重要发现：**很多站按 User-Agent 或 Accept 决定给 HTML 还是 Markdown**。我先用浏览器 UA 测，Claude 平台、Claude Code 文档、Stripe 都只回 HTML 或报错；换成 `curl` 的 UA 再测，结果如下（“无 Accept”指不带 Accept 头）：

| 页面 | 不带 Accept | 带 `Accept: text/markdown` | 加 .md |
|---|---|---|---|
| react.dev/learn | HTML | 返回 `text/plain` 的 MDX 源码 | `.md` 也行（同样 text/plain） |
| platform.claude.com 文档 | HTML | Markdown | 行 |
| code.claude.com 文档 | HTML | Markdown | 行 |
| docs.stripe.com | HTML | Markdown | 行（`x-robots-tag: none`） |
| vercel.com/docs | **直接给 Markdown** | Markdown | 行（Vary 含 UA） |
| developers.cloudflare.com | HTML | Markdown | 行（`/workers/index.md`） |
| supabase.com/docs | HTML | Markdown | 行 |
| docs.expo.dev | HTML | Markdown | 行 |
| nextjs.org/docs | **直接给 Markdown** | Markdown | 行 |
| developers.openai.com/api/docs | HTML | Markdown | 行（`.md`） |
| elevenlabs.io/docs | HTML | Markdown | 行 |
| svelte.dev/docs | HTML | 仍是 HTML | 行 |
| nuxt.com/docs | HTML | 返回 `text/plain`（内容是 Markdown） | 行 |
| tailwindcss.com/docs | HTML | 仍是 HTML | **404，没有 Markdown 版** |
| joshwcomeau.com | HTML | 未测 | 没有 .md、没有 llms.txt（404） |
| svelte.dev/tutorial | HTML | — | **教程页 .md 404** |
小结：十来家里，**“.md 后缀”加“Accept 协商”两条路同时支持是主流**；Vercel、Next.js 对非浏览器 UA 不带 Accept 也直接给 Markdown。Stripe 和 Claude 平台对浏览器 UA 不给 Markdown。

## 三、小组件在 Markdown 版里变成什么（第 3 项，重点）
对照方法：同一页的网页版（curl 下载 HTML 数元素）和 .md 版逐项看。

1. **react.dev/learn（Sandpack 在线编辑器）**：网页有 24 个 Sandpack 容器、3 个预览 iframe、示意图用 `<Diagram>`。.md 版是 **MDX 源码原样**：`<Sandpack>` 标签留着，里面是带文件名的代码块（初始代码，不含运行结果）；`<Diagram name=… alt="…">` 留着，图里的信息只剩 alt 文字。AI 能读到代码和图说，但要认得 `<Sandpack>` 是什么；运行效果完全丢。
2. **Stripe accept-a-payment（带“选集成方式”的交互页）**：网页上有一排选择器（Checkout/Elements/移动端，再选语言）。.md 版**只给“变体目录”**：`## Index` 里列出每种组合对应的 `.md?payment-ui=…&ui=…` 地址，让 AI 再取具体那一版（我取了“Stripe 托管页”那版 31 KB）。变体版里语言标签页被拍平成 `#### Ruby`、`#### Python`…，每个下面一段代码；“Try it out”演示变成一个普通链接。这是对“选择器类交互”最干净的处理。
3. **Claude Code 概览（标签页加折叠块）**：.md 里标签变成引用块加方括号标记：`> [tab] Terminal`，嵌套标签再多一层 `> > [tab] Native Install (Recommended)`；折叠块变成 `> [accordion] 标题`。内容全部展开、一个不丢，纯 Markdown，无自定义标签。
4. **Claude 平台文档（platform.claude.com）**：.md 里保留 MDX 组件：`<CodeGroup>`（多语言代码组，里面是 ```bash cURL 之类带标题的代码块）、`<CardGroup>/<Card title icon href>`、`<Note>`，首页还有 `<HomePrompt …>`。机器看得懂，但是要认识这些标签；比较“半成品”。
5. **Mintlify 组件页（tabs.md）**：同一套，`<Tabs><Tab title=…>` 在 .md 里保留为 MDX（它在讲组件，示例本就是源码），我没在这页确认渲染态。
6. **OpenAI API 快速开始**：网页有语言标签页（TypeScript/Python/C#/Java/Go…）。.md 里标签**只剩一行光秃秃的“TypeScript”文字加空行**，随后是代码块；标签名和代码靠相邻位置对应，略脆弱。
7. **Vercel / Next.js 文档**：图片变成标准 `![替代文字](图片地址)`，图的信息只剩 alt；`.md` 前面有 YAML 头（title、description、url、last_updated、related/prerequisites）。Next.js 还保留了 `<Image src alt …>` 这种示例代码里的组件。
8. **Expo**：.md 开头多出一段 `<AgentInstructions>`：告诉 AI 如何同步本地文档（`npx @expo/agent-cli docs:sync`）、怎么上报文档错误、本页所在小节的相邻页面清单。这是“给 Agent 的页内导航与反馈通道”。
9. **Josh Comeau 的 Flexbox 交互指南、Svelte 教程**：**没有 Markdown 版**。网页上 Josh 页有 9 个滑块、4 个 iframe（编辑器）、179 个 svg，正文文字约 3.5 万字，交互效果在文字里毫无痕迹；Svelte 教程页 HTML 只有约 3.5 千字，练习的代码编辑器靠前端加载，AI 抓到的几乎只有说明文字。这是“只做交互、不做 AI 版”的反例。
10. **Tailwind**：.md 404，且 Accept 协商无效；网页是 160 万字节的 HTML（`curl` 实测 1605933 字节）——AI 读的是被样式和脚本撑大的 HTML。

### 处理办法归纳（我的归纳）
- A. 原样吐 MDX 源码（React、Claude 平台、Mintlify 组件页）：实现最省；缺点是 AI 要认识自定义标签，运行效果丢，标签名各站不统一。
- B. 把组件翻译成普通 Markdown（Claude Code 的 `> [tab]` 引用块、Stripe 把语言标签拍平成小标题）：AI 最容易读，内容零丢失；缺点是要自己写转换器，“当前选中哪个”的状态没了。
- C. 变体目录加多个 URL（Stripe）：适合“选了才有不同内容”的向导页；缺点是 AI 要多取一次，站方要把组合都生成出来。
- D. 只留静态替代物（图片只留 alt、示意图只留说明、演示只留链接）：几乎所有家都这样；关键是 alt 与说明要写出“这个图在说什么”。
- E. 完全不提供（Tailwind、Josh、Svelte 教程）：AI 只能啃 HTML，交互内容基本读不到。

## 四、llms.txt 与 llms-full.txt（第 4 项）【实测，curl 下载】
| 站点 | llms.txt 大小 | 结构与每条写什么 | llms-full.txt |
|---|---|---|---|
| Claude Code 文档 | 57 KB，467 行、249 条 | 开头一句站点说明；按导航“大类 → 小类”分组；每条 `[标题](….md): 一句描述` | 11.9 MB |
| Stripe | 101 KB，759 行、514 条 | **开头先写给 Agent 的几句规矩**（装包要先查最新版本、新集成用沙盒）；`## Docs` 下每条 `[标题](….md): 一句描述`，有的无描述 | 404，没有 |
| Vercel 文档 | 15.7 KB，154 行 | 开头一句“Vercel 是什么”，说明“加 .md 或带 Accept 头取 Markdown”，再列“何时选 Vercel”，然后分区链接 | 1.5 MB |
| Cloudflare | 17 KB，144 行 | 两级结构：根 llms.txt 只列**每个产品自己的 llms.txt**，每个产品一个索引，再往下是页面；说明“推荐按产品进入” | 73.6 MB（全站） |
| Supabase | 99 KB，983 行、965 条 | 开头指向 llms-full.txt；按“指南分区、各 SDK、CLI、管理 API”各一段索引，只列链接不写描述 | 1.6 MB |
| Claude 平台文档 | 未单独看 | — | 73 MB |
| Mintlify 自家站 | 26 KB | 开头给 Agent 的几句话（如何连接编码 Agent）；按语言再分子索引（`_llms/en/…`） | 未测 |
归纳：
- 大站都分层：根文件小，产品或语言各有子索引（Cloudflare、Mintlify），否则单个文件会到 100 KB（Stripe、Supabase）。
- 条目格式统一：`- [标题](Markdown 版地址): 一句话描述`；链接指向 `.md` 而不是网页。
- 开头的“写给 Agent 的几句话”是新趋势（Stripe、Vercel、Mintlify）。
- llms-full.txt 动辄几 MB 到几十 MB，没有 AI 会整份读，只适合下载进本地向量库；我们站不必做，除非页数很少。

### llms.txt 有没有人真用（查资料，我没打开原文，只读到搜索摘要；标“查资料”）
- Ahrefs 约 13.7 万个域名的服务器日志：**97% 的 llms.txt 一次请求都没有**；请求里 ChatGPT、Perplexity 的检索爬虫只占约 1%，最多的是 Claude Code 和 GPTBot（经 Search Engine Journal 转述）：<https://www.searchenginejournal.com/97-of-llms-txt-files-got-no-requests-ahrefs-data-shows/579478/>
- Evil Martians 的两个月流量统计：只有一个 AI 助手会固定读 llms.txt——Claude Code：<https://evilmartians.com/chronicles/which-ai-actually-reads-your-site-two-months-of-llm-traffic-measured>
- John Mueller（Google）：转述说 llms.txt “不是给搜索做的”，是给编码工具省 token 的“临时拐杖”；我没找到 Google 原话，**只算二手**。
- 我的推断：llms.txt 对“编码 Agent 主动读文档”有用，对“搜索引擎收录、AI 搜索引用”基本没用；但便宜（一个静态文件），Claude Code 文档、Stripe、Vercel、Expo 的响应头都在主动宣传它。

## 五、跟着文档走的 Skill（第 5 项）【实测】
四种做法：
1. **只写“去哪里取”的导航型 Skill（Claude Code 文档）**：发现文件 `https://code.claude.com/docs/.well-known/agent-skills/index.json`，格式声明 `$schema: https://schemas.agentskills.io/discovery/0.2.0/schema.json`，里面只有一个技能 `claude`（type `skill-md`，带 url 和 `sha256` digest）。那份 `skill.md` 才 2.8 KB：一句“命令、参数、默认值每个版本都变，引用前先读对应页面”，再按主题列出若干 `.md` 页面链接，最后指向 llms.txt。**内容不随版本发，永远现取最新文档**，所以“一直最新”靠的是链接指向的页面。
2. **页面打包进 Skill，用 digest 防串改（Cloudflare）**：`https://developers.cloudflare.com/.well-known/skills/index.json`（301 到带 `agent-skills` 的新格式），每项 `type: archive`、`url: /.well-known/agent-skills/agents-sdk.tar.gz`、`digest: sha256:…`；同时 GitHub 上有 `cloudflare/skills`（3745 星，2026-12-17 仍在更新）。内容随包走，更新靠 digest 变化。
3. **Skill 清单带文件列表（Stripe）**：`https://docs.stripe.com/.well-known/skills/index.json`（8 KB，11 个技能：stripe-docs、stripe-best-practices、stripe-pay、connect-recommend…），每项 `description`（写成“用户问到…时使用”）和 `files`（`SKILL.md` + `references/*.md`）；文档页响应头里还有 `link: </.well-known/skills/index.json>; rel="service-meta"` 方便发现。
4. **GitHub 仓库里的 Skill + `npx skills`**：`vercel-labs/agent-skills`（36153 星）、`supabase/agent-skills`、`stripe/ai`（都在 2026-12 有提交）。装法（读 vercel-labs/skills 的说明）：`npx skills add <owner/repo>`、`--skill <名> -a claude-code`、`-g` 装用户级；`npx skills check` 查更新、`npx skills update` 更新、`skills-lock.json` 记每个技能的 `computedHash`；要求 Node 22.20 以上；`npx skills find` 搜 skills.sh。
5. **Mintlify 自动生成 skill.md**：用 AI 读文档生成，文档更新后自动更新，无需维护；访问 `<站点>/skill.md`；多技能时 `/skill.md` 跳到 `/.well-known/skills/index.json`；用户装法 `npx skills add https://你的文档域名`（Mintlify 文档里写的）；也能通过 MCP 资源取到。我没亲自运行安装（任务不允许）。
“一直最新”的两条路：**Skill 只写入口、现取页面（1）**——零维护，缺点是 AI 要多发几次请求；**内容进包（2、3、4）**——离线可用、可锁版本，缺点是要发版、会过期。

## 六、文档 MCP（第 6 项）【实测，用 curl 发 tools/list】
| 谁 | 地址 | 工具名 |
|---|---|---|
| Cloudflare | `https://docs.mcp.cloudflare.com/mcp` | `search_cloudflare_documentation`（返回语义相近的片段）、`migrate_pages_to_workers_guide` |
| Mintlify 自家 | `https://www.mintlify.com/docs/mcp` | `search_mintlify`、`query_docs_filesystem_mintlify`（像 shell 一样 head/cat 页面，路径后加 `.mdx`）、`submit_feedback` |
| Claude Code 文档 | `https://code.claude.com/docs/mcp` | `search_claude_code_docs`（工具描述里提到可再用 query_docs_filesystem 读页面；Mintlify 站自带） |
| Svelte | `https://mcp.svelte.dev/mcp` | `list-sections`、`get-documentation`、`playground-link`、`svelte-autofixer`（超出文档，带代码检查） |
Stripe、Supabase、Vercel 的 MCP 需要登录，没测。
和 llms.txt 比：MCP 多了“按问题搜索”（语义检索，省 token），llms.txt 只能“列目录再取页”；MCP 要自己托管一个服务（Mintlify 站自动给，其余要写）。我的推断：我们的站是静态站，**第一阶段不做 MCP**，把 `.md`、llms.txt、站内搜索接口做好就够；以后若要做，抄 Mintlify 的三个工具（搜索、按路径读页面、提交反馈）。Claude Code 文档的 .md 开头已经写了一个 `.well-known/search?q=` 接口告诉 AI 怎么搜——这是静态站也能做的轻量替代。

## 七、sitemap 与搜索引擎（第 7 项）【实测】
- sitemap 里**不放 .md**：Claude Code 文档 2821 条、Expo 2028 条、Nuxt 917 条，`.md` 结尾的都是 0 条。
- 防重复收录三种做法：Claude Code 的 `.md` 响应带 `x-robots-tag: noindex`；Stripe 的 `.md` 带 `x-robots-tag: none`；Svelte、Claude 平台的 `.md` 带 `link: <网页>; rel="canonical"` 回到网页。Nuxt 的 `.md` 同时带 canonical 和 `x-robots-tag: index, follow`（允许索引，算个例外）。Cloudflare 的 `.md` 我没看到任何 robots 或 canonical 头。
- 反向发现：网页响应里放 `link: <….md>; rel="alternate"; type="text/markdown"`（Claude 平台、Svelte、Claude Code 文档都有），Expo 还放 `x-llms-txt` 与 `link rel=llms-txt, sitemap`。
- Svelte、Vercel 的 sitemap.xml 在我测的地址是 404（路径可能不同，没继续查）。

## 八、给我们的建议（不超过 10 条）
1. 每页提供 `<页面地址>.md`，并同时支持 `Accept: text/markdown`；这是十来家里的主流做法，参考 Vercel 的说明 <https://vercel.com/docs/llms.txt>。
2. 小组件写“转换器”，不要让 AI 读 MDX 源码：标签页写成 `> [tab] 名字`、折叠块写成 `> [accordion] 标题`（Claude Code 的做法 <https://code.claude.com/docs/en/overview.md>），选择器类交互拍平成小标题加代码（Stripe <https://docs.stripe.com/payments/accept-a-payment.md>）。
3. 每个交互小组件在 Markdown 里写三样：它是什么、初始状态/默认值、操作后会发生什么，并给出一个等价的静态表格或代码。示例见下面。
4. 图片只留 alt，所以 alt 要写出图说了什么；视频与演示写成“标题加链接加一句文字稿”。React 的 `<Diagram alt=…>` 就是靠 alt 传信息 <https://react.dev/learn.md>。
5. 向导类页面（选了才有不同内容）学 Stripe：`.md` 只给变体目录，每个组合一个带查询参数的地址。
6. 放一个 llms.txt：条目格式 `- [标题](.md 地址): 一句描述`，开头几句写给 Agent 的话；不做 llms-full.txt（几十 MB 没人整读）。参考 <https://docs.stripe.com/llms.txt>。
7. 响应头里宣传：页面 `link rel=alternate type=text/markdown`、`link rel=llms-txt`、`x-llms-txt`（Expo、Claude Code 文档的做法）；`.md` 加 `canonical` 回网页，sitemap 不收 `.md`。
8. “复制页面 / 在 AI 里打开”菜单抄 Mintlify：复制 Markdown、查看 Markdown、Claude（`claude.ai/new?q=`）、ChatGPT（实测 ElevenLabs 用 `https://chat.openai.com/?hint=search&q=`，新域名 chatgpt.com 是否同样可用我没测）、Perplexity；**Gemini 聊天应用没有官方带提示词的地址**，只能放 Google AI Studio 的 `aistudio.google.com/prompts/new_chat?prompt=` 且标注“预填不保证”，或只留“复制”。提示词沿用行业通行一句：`Read <页面 .md 地址> so I can ask questions about it.` <https://www.mintlify.com/docs/ai/contextual-menu.md>
9. Skill 做成“导航型”：发现文件 `/.well-known/agent-skills/index.json`（带 digest）加一份几 KB 的 `skill.md`（常见主题 → `.md` 页面链接，最后指向 llms.txt），内容不随版本发所以永远最新；参考 <https://code.claude.com/docs/.well-known/agent-skills/claude/skill.md>。
10. 先不做 MCP；在 `.md` 开头放一段 `agent:` 头说明站内搜索接口（静态站可用预建索引做）。需要时参考 Cloudflare 的 <https://docs.mcp.cloudflare.com/mcp>。

### 建议 3 的示例写法（小组件在 Markdown 版里该写成什么样）
网页上是一个“滑块调颜色深浅”的小组件，Markdown 版写成：

```markdown
> [widget] 颜色深浅滑块（交互，网页版可操作）
>
> - 作用：拖动滑块，下面的色块从浅到深变化。
> - 初始状态：滑块在 50%，色块为 `#7a9cff`。
> - 参数范围：0% 到 100%，步长 10%。
>
> | 滑块值 | 色块 |
> |---|---|
> | 0% | `#e8eeff` |
> | 50% | `#7a9cff` |
> | 100% | `#1d3a9a` |
>
> 本组件网页版地址：https://example.com/guide/color#slider
```
同一页多标签用 `> [tab] 名字`，折叠块用 `> [accordion] 标题`，都保持展开。
