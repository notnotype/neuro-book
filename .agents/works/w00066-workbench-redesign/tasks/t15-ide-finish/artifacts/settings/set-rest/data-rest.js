/* 其余八页的设置项。每一项都对着产品里现有的声明（括号里是产品的键，见 交回.md 的对照表），不添产品没有的。
   取值、上下限、缺省照声明抄；叫法换成作者听得懂的话，产品原来的叫法放进 old，搜索时也能搜到。
   shared：只有用户那一层（产品声明 layers: ["user"]），给单本书看时拨不动；bookOnly：只有作品那一层，看所有作品时不出现；
   desk：只在桌面版里出现；sub：紧挨控件的约束与后果（不是解释系统怎么做的话） */
(() => {
    const o = (...list) => list.map((x) => (Array.isArray(x) ? x : [x, x]));
    const I = window.ITEMS;
    // 换掉 set-4 里这八页的草稿项
    for (const [k, it] of Object.entries(I)) if (["work", "model", "bot", "skill", "net", "stat", "plug", "adv"].includes(it.page)) delete I[k];

    // 外观：查实以后，只有配色（nbook.workbench/theme）与明暗（appearance）两层都能写；稿纸三项（nbook.editor/markdown.*）、语言、拖动、缩放只有用户层
    I.mode.shared = false;
    for (const k of ["font", "size", "lead", "measure", "indent", "lang", "drag"]) I[k].shared = true;
    delete I.uisize;
    I.zoom = {page: "look", sec: "界面", t: "界面缩放", old: ["Zoom", "界面字号", "缩放"], def: 1, shared: true, desk: true, k: "sel", o: [0.5, 0.67, 0.75, 0.8, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2].map((v) => [v, `${Math.round(v * 100)}%`])};
    // 写作与编辑：代码字号只有用户层
    I.cs.shared = true;

    Object.assign(I, {
        /* ── 作品 ── */
        lib: {page: "work", sec: "书架", t: "新作品放在", old: ["作品目录", "library"], k: "path", v: "~/文档/NeuroBook", b: "更改…", shared: true},
        startup: {page: "work", sec: "书架", t: "打开 NeuroBook 时", old: ["启动时打开", "上次的作品", "书架"], def: "last", shared: true, k: "seg", o: o(["last", "接着写上次的作品"], ["shelf", "先到书架"])},
        newmode: {page: "work", sec: "新作品", t: "新作品先用", old: ["新作品的工作台模式", "场景模式", "IDE 模式", "写作偏好"], def: "scene", shared: true, k: "seg", o: o(["scene", "场景"], ["ide", "IDE"])},
        assist: {page: "work", sec: "新作品", t: "AI 助手", old: ["AI 辅助程度", "纯手搓", "轻量协作", "深度共创"], def: "light", shared: true, k: "seg", o: o(["manual", "纯手搓"], ["light", "轻量协作"], ["deep", "深度共创"])},
        guides: {page: "work", sec: "目录", t: "文件夹的层级线", old: ["缩进参考线", "资源管理器", "文件树"], def: "hover", k: "seg", o: o(["none", "不要"], ["hover", "指着时"], ["always", "一直有"])},
        hidemd: {page: "work", sec: "目录", t: "文件名后面不写 .md", old: ["隐藏 Markdown 扩展名"], def: false, k: "sw"},
        follow: {page: "work", sec: "目录", t: "换对话时，目录跟到它的会话文件夹", old: ["跟随当前对话"], def: true, k: "sw"},
        cal: {page: "work", sec: "故事时间", t: "历法", old: ["日历", "纪年"], bookOnly: true, k: "btn", v: "公历", b: "改历法"},
        dayone: {page: "work", sec: "故事时间", t: "故事的第 1 天", old: ["第 1 天", "第一天"], bookOnly: true, def: "", k: "text", ph: "例如 1999-10-04", sub: "填了以后，“第 12 天”这样的说法才认得出"},
        fuzzy: {page: "work", sec: "故事时间", t: "“几天”“多年”各算多久", old: ["模糊时间词"], bookOnly: true, k: "btn", v: "用内置的一份", b: "改"},

        /* ── 服务商与模型 ── */
        roles: {page: "model", sec: "谁来做", t: "每一档用哪个模型", old: ["模型角色", "默认模型", "主力", "轻量", "快速", "深度", "压缩", "思考档"], k: "none"},
        warn: {page: "model", sec: "花钱", t: "花到这么多时提醒我", old: ["费用告警线", "美元"], def: "", k: "text", unit: "美元", ph: "不提醒", sub: "每场对话到这条线提醒一次；没填单价的模型不算"},
        cap: {page: "model", sec: "花钱", t: "花到这么多就停", old: ["费用上限"], def: "", k: "text", unit: "美元", ph: "不设", sub: "连它派出去的活一起算，最后一次可能超出一点"},
        retry: {page: "model", sec: "请求不顺时", t: "失败了再发几次", old: ["模型请求重试次数", "重试", "运行可靠性"], def: 5, k: "num", min: 0, max: 20, unit: "次", f: (v) => `${v}`},
        first: {page: "model", sec: "请求不顺时", t: "发出去以后，最多等第一个字", old: ["等第一个事件的时限", "超时", "卡死"], def: 300, k: "num", min: 0, max: 3600, unit: "秒", f: (v) => `${v}`, sub: "0 是一直等；本机的大模型读长稿很慢，可以调大"},
        idle: {page: "model", sec: "请求不顺时", t: "写到一半停住，最多等", old: ["流中途的时限"], def: 300, k: "num", min: 0, max: 3600, unit: "秒", f: (v) => `${v}`},
        orattr: {page: "model", sec: "请求不顺时", t: "告诉 OpenRouter 请求来自 NeuroBook", old: ["向 OpenRouter 注明请求来自 NeuroBook"], def: true, k: "sw", sub: "只带应用名、版本与网址"},
        compact: {page: "model", sec: "对话太长时", t: "到多长就自动压缩", old: ["自动压缩的触发点", "上下文压缩", "compaction"], def: "reserve", k: "seg", o: o(["reserve", "留出余量"], ["percent", "按比例"], ["tokens", "定死长度"])},
        ext: {page: "model", sec: "别的 AI 程序", t: "让 Codex、Claude Code 读写作品", old: ["外部 Agent", "MCP", "允许外部 Agent 调用", "Codex", "Claude Code", "接入外部 Agent"], def: true, k: "sw"},
        extask: {page: "model", sec: "别的 AI 程序", t: "它们要写东西时", old: ["外部 Agent 的写入", "每次询问", "放行写入"], def: "ask", k: "seg", o: o(["ask", "每次问我"], ["writes", "直接写"])},
        extbook: {page: "model", sec: "别的 AI 程序", t: "接到哪本书", old: ["作品"], def: "xingxia", k: "sel", o: o(["xingxia", "《星瑕》"], ["wugang", "《雾港》"], ["-", "-"], ["none", "不指定作品"])},
        extway: {page: "model", sec: "别的 AI 程序", t: "怎么连", old: ["连接方式", "nbook 命令", "地址"], def: "address", k: "seg", o: o(["address", "地址"], ["command", "nbook 命令"])},

        /* ── Bot ── */
        job: {page: "bot", sec: "Bot", t: "岗位", old: ["Profile", "分工"], k: "none"},
        persona: {page: "bot", sec: "Bot", t: "人设", old: ["人设与记忆", "persona"], k: "none"},
        profiles: {page: "bot", sec: "岗位", t: "岗位", old: ["Profile 设置", "工具绑定", "Agent 工具绑定", "工具"], k: "none"},
        line: {page: "bot", sec: "聊天", t: "输入框下面那一行", old: ["状态栏", "对话状态栏"], k: "none"},
        packs: {page: "bot", sec: "聊天", t: "表情包", old: ["表情", "sticker"], k: "btn", v: "3 包，128 个", b: "管理表情包"},
        resume: {page: "bot", sec: "聊天", t: "停下后再继续，没发出去的几句", old: ["继续时怎么发暂停的待发消息", "待发消息"], def: "merge", k: "rad", o: o(["merge", "合成一条发"], ["followups", "按先后一条条发"], ["keep", "照原样留着，等我发"])},
        depth: {page: "bot", sec: "派出去的活", t: "活里还能再派活，最多几层", old: ["子代理最多几层", "子代理"], def: 3, k: "num", min: 1, max: 5, unit: "层", f: (v) => `${v}`},
        per: {page: "bot", sec: "派出去的活", t: "一场聊天同时派几件", old: ["每个会话同时的子代理"], def: 8, k: "num", min: 1, max: 16, unit: "件", f: (v) => `${v}`},
        jobs: {page: "bot", sec: "派出去的活", t: "所有聊天加起来，同时在做的", old: ["同时在跑的任务", "后台任务"], def: 16, k: "num", min: 1, max: 32, unit: "件", f: (v) => `${v}`},
        shbg: {page: "bot", sec: "派出去的活", t: "命令跑多久就转到后台", old: ["命令自动转后台"], def: 60, k: "num", min: 0, max: 3600, unit: "秒", f: (v) => `${v}`, sub: "0 是一直在前台等"},

        /* ── 本领与联网 ── */
        skills: {page: "skill", sec: "本领", t: "本领", old: ["Skill", "技能", "初始化", "SKILL.md"], k: "none"},
        web: {page: "skill", sec: "上网查资料", t: "用谁搜", old: ["搜索与网页", "使用", "Tavily", "联网搜索"], def: "deepseek", k: "seg", o: o(["deepseek", "DeepSeek"], ["tavily", "Tavily"])},
        webkey: {page: "skill", sec: "上网查资料", t: "密钥", old: ["API 密钥"], k: "none"},
        depthw: {page: "skill", sec: "上网查资料", t: "搜得多细", old: ["搜索深度"], def: "basic", k: "seg", o: o(["basic", "标准，每次 1 点"], ["advanced", "深一些，每次 2 点"])},
        webn: {page: "skill", sec: "上网查资料", t: "每次看几条", old: ["默认结果条数"], def: 5, k: "num", min: 1, max: 10, unit: "条", f: (v) => `${v}`},
        block: {page: "skill", sec: "上网查资料", t: "不去这些网站", old: ["屏蔽网站"], k: "none"},
        dsurl: {page: "skill", sec: "上网查资料", t: "DeepSeek 的接口地址", old: ["DeepSeek 接口地址"], def: "https://api.deepseek.com", k: "text"},
        tvurl: {page: "skill", sec: "上网查资料", t: "Tavily 的接口地址", old: ["Tavily 接口地址"], def: "https://api.tavily.com", k: "text"},

        /* ── 网络代理 ── */
        proxy: {page: "net", sec: "代理", t: "怎么连出去", old: ["代理方式", "网络", "VPN", "跟随系统", "自定义", "直连"], def: "system", k: "seg", o: o(["system", "跟随系统"], ["custom", "自己填"], ["direct", "不走代理"])},
        proxyurl: {page: "net", sec: "代理", t: "代理地址", old: ["http_proxy"], def: "", k: "text", ph: "http://127.0.0.1:7890", sub: "只认 http 或 https，不带用户名和密码"},
        catalog: {page: "net", sec: "模型名单", t: "自动更新模型名单", old: ["自动更新模型列表", "模型目录"], def: true, k: "sw"},

        /* ── 统计与隐私 ── */
        stats: {page: "stat", sec: "我写了多少", t: "统计", old: ["统计", "用量", "字数", "模型用量"], k: "none"},
        wipe: {page: "stat", sec: "我写了多少", t: "清除全部统计", old: ["清除全部统计数据"], k: "none"},
        basic: {page: "stat", sec: "发给 NeuroBook 的", t: "基础统计", old: ["隐私", "遥测"], def: true, k: "sw", sub: "每天一次：版本、系统、语言、大致地区"},
        beat: {page: "stat", sec: "发给 NeuroBook 的", t: "开着时报一声在线", old: ["在线心跳"], def: true, k: "sw", sub: "每 15 分钟一次，不记做了什么"},
        usage: {page: "stat", sec: "发给 NeuroBook 的", t: "出错和崩溃的次数", old: ["使用统计"], def: false, k: "sw", sub: "只数次数，不含稿子和日志"},
        sent: {page: "stat", sec: "发给 NeuroBook 的", t: "最近一次发送", old: ["发送内容", "下一份将要发送的内容"], k: "none"},
        invites: {page: "stat", sec: "问卷与反馈", t: "有问卷时邀请我", old: ["邀请我参加问卷", "反馈", "调查问卷"], def: true, k: "sw"},
        survey: {page: "stat", sec: "问卷与反馈", t: "当前问卷", old: ["问卷"], k: "none"},
        issues: {page: "stat", sec: "问卷与反馈", t: "Agent 碰到问题时", old: ["把 Agent 遇到的问题发给开发者", "Agent 遇到的问题", "问题报告"], def: null, k: "rad", o: o([null, "每次问我"], ["auto", "自动发给开发者"], ["never", "不发"])},
        tellus: {page: "stat", sec: "问卷与反馈", t: "写给开发者", old: ["反馈", "意见"], k: "btn", b: "写一封"},

        /* ── 插件 ── */
        plist: {page: "plug", sec: "装着的插件", t: "插件", old: ["扩展", "插件管理", "安装", "卸载", "插件市场", "市场"], k: "none"},
        autoup: {page: "plug", sec: "更新", t: "每天检查一次插件有没有新版", old: ["自动检查插件更新", "更新"], def: true, k: "sw"},
        mirrors: {page: "plug", sec: "下载镜像", t: "下载镜像", old: ["插件下载镜像", "镜像", "GitHub"], k: "none"},

        /* ── 高级 ── */
        trace: {page: "adv", sec: "模型请求记录", t: "记下每次模型请求", old: ["记录模型请求", "模型请求记录", "日志"], def: true, k: "sw"},
        body: {page: "adv", sec: "模型请求记录", t: "另存发出去的原文", old: ["存原始请求体"], def: true, k: "sw", sub: "全部加起来超过 1 GB 时从最旧的删起"},
        days: {page: "adv", sec: "模型请求记录", t: "留几天", old: ["保留天数"], def: 14, k: "num", min: 1, max: 365, unit: "天", f: (v) => `${v}`},
        heads: {page: "adv", sec: "模型请求记录", t: "记下请求头", old: ["记录请求头"], def: false, k: "sw", sub: "密钥会遮掉；自己的网关把密钥放在别的头里时遮不住"},
        loop: {page: "adv", sec: "防它打转", t: "同一个动作连做几次就提醒它", old: ["重复调用阈值"], def: 5, k: "num", min: 0, max: 100, unit: "次", f: (v) => `${v}`, sub: "提醒过还一样就停下；0 是不管"},
        shrink: {page: "adv", sec: "拖标签和面板", t: "拖着的卡片什么时候缩小", old: ["拖动的卡片什么时候缩小"], def: "strip", shared: true, k: "sel", o: o(["strip", "离开标签条就缩小"], ["panel", "离开面板才缩小"])},
        fps: {page: "adv", sec: "拖标签和面板", t: "卡片多久重排一次", old: ["拖动的卡片多久重新排版一次"], def: "display", shared: true, k: "sel", o: o(["display", "跟着屏幕刷新"], ["60", "每秒 60 次"], ["30", "每秒 30 次"])},
        split: {page: "adv", sec: "拖标签和面板", t: "拖到四周时", old: ["分屏"], def: "half", shared: true, k: "sel", o: o(["half", "只分这一块"], ["shared", "同方向的一起分"])},
        sectors: {page: "adv", sec: "拖标签和面板", t: "画出能放的位置", old: ["落点分区"], def: true, shared: true, k: "sw"},
        cfont: {page: "adv", sec: "代码编辑器", t: "代码字体", old: ["字体", "font-family"], def: "", k: "text", ph: "跟着主题的等宽字体"},
        clh: {page: "adv", sec: "代码编辑器", t: "代码行高", old: ["行高"], def: 0, k: "num", min: 0, max: 100, unit: "", f: (v) => `${v}`, sub: "0 按字号算；小于 8 是字号的倍数，8 以上是像素"},
        cdet: {page: "adv", sec: "代码编辑器", t: "按文件内容推测缩进", old: ["推测缩进"], def: true, k: "sw"},
        cmap: {page: "adv", sec: "代码编辑器", t: "右边的缩略图", old: ["缩略图", "minimap"], def: false, k: "sw"},
        login: {page: "adv", sec: "桌面版", t: "登录 Windows 时打开 NeuroBook", old: ["开机启动"], def: false, desk: true, k: "sw"},
        short: {page: "adv", sec: "桌面版", t: "在桌面放快捷方式", old: ["桌面快捷方式"], def: true, desk: true, k: "sw"},
        term: {page: "adv", sec: "桌面版", t: "在终端里能用 nbook", old: ["在终端里使用 nbook", "命令行"], def: false, desk: true, k: "sw", sub: "已经开着的终端要重开；卸载前先关掉"},
        lastwin: {page: "adv", sec: "桌面版", t: "关掉最后一个窗口时", old: ["托盘", "退出"], def: "quit", desk: true, k: "rad", o: o(["quit", "退出 NeuroBook"], ["tray", "留在系统托盘，后台照常运行"])},
        backdrop: {page: "adv", sec: "桌面版", t: "窗口背景", old: ["Mica", "Acrylic", "磨砂"], def: "off", desk: true, k: "seg", o: o(["off", "不透"], ["mica", "Mica"], ["acrylic", "Acrylic"]), sub: "要 Windows 11 22H2 以上；新开的窗口才生效"},
        issuer: {page: "adv", sec: "账号服务", t: "账号服务的地址", old: ["issuer", "登录"], def: "https://account.neurobook.net", k: "text"},
        client: {page: "adv", sec: "账号服务", t: "客户端 ID", old: ["clientId"], def: "neurobook-desktop", k: "text"},
        file: {page: "adv", sec: "别的", t: "设置文件", old: ["settings.json", "打开设置文件"], k: "btn", b: "打开"},
        other: {page: "adv", sec: "别的", t: "插件自己的设置", old: ["插件设置", "其它"], k: "btn", v: "番茄钟 2 项", b: "看看"},
    });

    window.PAGES.find((p) => p.id === "model").book = false;

    /* ── 页面上用到的样例数据 ── */
    window.BOTS = [
        {id: "lyra", name: "星璃", job: "pal", img: "assets/lyra-tea.webp", mem: 23},
        {id: "yan", name: "阿砚", job: "proof", glyph: "砚", tint: "#7b6549", mem: 9},
        {id: "man", name: "小满", job: "reader", glyph: "满", tint: "#5d7a5c", mem: 4},
    ];
    window.JOBS = [
        {id: "pal", name: "陪写搭档", role: "main", t: [0, 1, 2, 3, 5, 7], skills: 3},
        {id: "proof", name: "校对", role: "fast", t: [0], skills: 1},
        {id: "reader", name: "试读的人", role: "main", t: [0], skills: 0},
        {id: "lore", name: "查史料", role: "deep", t: [0, 3, 4], skills: 2},
    ];
    window.TOOLS = [["read", "看稿子和设定"], ["edit", "改正文、建新章节"], ["canon", "改设定"], ["web", "上网查资料"], ["shell", "在电脑上跑命令"], ["dispatch", "派活给别人"], ["image", "画插图"], ["remind", "定提醒"]];
    window.MODELS = [["ds-pro", "DeepSeek V4 Pro", "deepseek"], ["ds-flash", "DeepSeek V4 Flash", "deepseek"], ["ds-r", "DeepSeek R2", "deepseek"], ["qwen", "Qwen 3 32B", "ollama"]];
    window.ROLES = [
        {id: "tiny", name: "轻量", d: "起标题、打标签这类小事", ic: "feather", m: "ds-flash", e: null},
        {id: "fast", name: "快速", d: "判断要不要问你、要快的后台活", ic: "zap", m: "ds-flash", e: null},
        {id: "main", name: "主力", d: "聊天没指定模型时用它", ic: "sparkles", m: "ds-pro", e: "high"},
        {id: "deep", name: "深度", d: "要想得深的活", ic: "layers", m: "ds-r", e: "max"},
        {id: "comp", name: "压缩", d: "对话太长时写摘要", ic: "hourglass", m: "ds-flash", e: null, sp: true},
    ];
    window.VENDORS = [
        {id: "deepseek", name: "DeepSeek", c: "#4d6bfe", g: "D", rec: true, site: "DeepSeek 开放平台"},
        {id: "kimi", name: "Kimi", c: "#1f1f1f", g: "K", site: "Kimi 开放平台"},
        {id: "glm", name: "智谱 GLM", c: "#3859ff", g: "智", site: "智谱开放平台"},
        {id: "openai", name: "OpenAI", c: "#10a37f", g: "O", far: true, site: "OpenAI 平台"},
        {id: "gemini", name: "Gemini", c: "#4285f4", g: "G", far: true, site: "Google AI Studio", google: true},
    ];
    window.PLUGINS = [
        {id: "tts", name: "朗读", v: "1.2.0", from: "官方市场", c: "#3a8a70", on: true},
        {id: "pomo", name: "番茄钟", v: "0.4.1", from: "文件夹 ~/plugins/pomodoro", c: "#c24d34", on: true},
        {id: "epub", name: "导出 EPUB", v: "2.0.3", from: "官方市场", c: "#6f5d9a", on: false},
    ];
    window.SKILLS = [
        {g: "我的本领", list: [["章节体检", "挑出一章里重复的词、过长的句子和前后对不上的称呼", "ok"], ["写人物小传", "按设定里的条目给一个人物写三百字小传", "init"]]},
        {g: "剧情图谱（插件）", list: [["问剧情", "回答“谁在哪一章知道了什么”这类问题", "ok"]]},
        {g: "内置", list: [["写作规范", "引号、省略号、数字的写法", "ok"], ["读设定", "找到一个条目并读出它此刻的样子", "ok"]]},
    ];

    // 每个 Bot 的“想改稿子时”：缺省跟着动手前先问里那一处总的松紧（null），另设了才有值（产品里是 Bot 主聊天的审批模式）。阿砚是校对，样例里另设成每次先问
    const MODE_O = [["ask", "每次先问"], ["writes", "改稿放手"], ["auto", "拿不准再问"], ["yolo", "都放手"]];
    window.MODE_O = MODE_O;
    for (const b of window.BOTS) I[`bm.${b.id}`] = {page: "bot", sec: "Bot", t: `${b.name}想改稿子时`, s: "想改稿子时", old: ["主对话的审批模式", "审批模式", "另设松紧"], def: null, val: b.id === "yan" ? "ask" : null, shared: true, o: [[null, "跟着总的"], ...MODE_O]};
    // 岗位用哪一档模型（产品里是 Profile 的 model 或 role）
    for (const j of window.JOBS) I[`jr.${j.id}`] = {page: "bot", sec: "岗位", t: `${j.name}用哪一档`, s: "用哪一档", old: [], def: j.role, shared: true, k: "seg", o: window.ROLES.filter((r) => !r.sp).map((r) => [r.id, r.name])};
    // 角色绑哪个模型、思考到哪一档（nbook.models/roles）
    const EFF = [[null, "跟着模型"], ["off", "不思考"], ["low", "低"], ["medium", "中"], ["high", "高"], ["max", "最大"]];
    for (const r of window.ROLES) {
        // 不写 def：角色没有“还原”，值由页面的样例状态给（R.reset）
        I[`rm.${r.id}`] = {page: "model", sec: "谁来做", t: `${r.name}用的模型`, s: r.name, old: [], shared: true, o: [[null, "不绑定"], ...window.MODELS.map(([k, t]) => [k, t])]};
        I[`re.${r.id}`] = {page: "model", sec: "谁来做", t: `${r.name}的思考档`, s: "思考档", old: [], shared: true, o: EFF};
    }
})();
