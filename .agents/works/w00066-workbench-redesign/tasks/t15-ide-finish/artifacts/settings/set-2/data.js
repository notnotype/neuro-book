// 目录、配色与设置项。每一项写一次，页面、搜索、“改过的”三处都从这里取。

/* 目录的 11 个图形：24 格，实心，fill 用 currentColor（白），要镂空的地方用 var(--tile) 填回底色 */
window.GLYPHS = {
    look: `<path d="M12 21a9 9 0 1 1 9-9c0 3-2.2 4.6-4.6 4.6h-1.9c-1.5 0-2.2 1.5-1.3 2.6.7.9.2 1.8-1.2 1.8z"/><g fill="var(--tile)"><circle cx="7.4" cy="12.6" r="1.5"/><circle cx="9.5" cy="8" r="1.5"/><circle cx="14.4" cy="7.4" r="1.5"/><circle cx="17.3" cy="11.2" r="1.5"/></g>`,
    write: `<rect x="6" y="1.8" width="12" height="4" rx="1.3"/><path d="M7 7.4h10l2.2 6c.2.7.1 1.4-.3 2L12 23l-6.9-7.6c-.4-.6-.5-1.3-.3-2z"/><path d="M12 22v-7" stroke="var(--tile)" stroke-width="1.6"/><circle cx="12" cy="13.6" r="2" fill="var(--tile)"/>`,
    works: `<rect x="1.8" y="3" width="5.8" height="18" rx="1.5"/><rect x="8.8" y="6" width="4.8" height="15" rx="1.4" opacity=".74"/><rect x="15.6" y="3.6" width="5.2" height="17.2" rx="1.5" transform="rotate(-12 18.2 12.2)"/><path d="M3.9 7.2h1.6M3.9 16.8h1.6" stroke="var(--tile)" stroke-width="1.5" stroke-linecap="round"/>`,
    models: `<rect x="5.4" y="5.4" width="13.2" height="13.2" rx="3"/><rect x="9.2" y="9.2" width="5.6" height="5.6" rx="1.3" fill="var(--tile)"/><path d="M9 2.8v2M15 2.8v2M9 19.2v2M15 19.2v2M2.8 9h2M2.8 15h2M19.2 9h2M19.2 15h2" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"/>`,
    bot: `<g transform="translate(-1.1 -2.9) scale(.33)"><path fill-rule="evenodd" d="M9.48 54.8 Q10.75 37.84 13.71 16.89 A3.2 3.2 0 0 1 18.96 14.92 L30.66 25 A2.8 2.8 0 0 0 32.69 25.67 C35.02 25.51 37.38 25.45 39.73 25.45 C42.09 25.45 44.45 25.51 46.78 25.67 A2.8 2.8 0 0 0 48.8 25 L60.5 14.92 A3.2 3.2 0 0 1 65.75 16.89 Q68.72 37.84 69.98 54.8 C69 62 58 67 39.73 67 C21 67 10.5 62 9.48 54.8 Z M22.2 48.2 A5.2 5.2 0 1 0 32.6 48.2 A5.2 5.2 0 1 0 22.2 48.2 Z M47 48.2 A5.2 5.2 0 1 0 57.4 48.2 A5.2 5.2 0 1 0 47 48.2 Z"/></g>`,
    skills: `<path d="M8.2 7V5.8C8.2 4.2 9.3 3 10.9 3h2.2c1.6 0 2.7 1.2 2.7 2.8V7" fill="none" stroke="currentColor" stroke-width="1.9"/><path d="M5 6.8h14a2.2 2.2 0 0 1 2.2 2.2v3.4H2.8V9A2.2 2.2 0 0 1 5 6.8z"/><path d="M2.8 13.9h6.4v.9c0 .7.5 1.2 1.2 1.2h3.2c.7 0 1.2-.5 1.2-1.2v-.9h6.4v3.9a2.2 2.2 0 0 1-2.2 2.2H5a2.2 2.2 0 0 1-2.2-2.2z"/>`,
    ask: `<g stroke="currentColor" stroke-width="2.7" stroke-linecap="round"><path d="M8.6 12V5.9M11.9 11V3.9M15.2 11.4V5.2M18.5 13V8"/></g><path d="M7.25 11h12.6v3.4c0 4.2-2.8 7.1-6.8 7.1-3 0-4.9-1.2-6.5-3.6l-3-4.6c-.5-.8-.3-1.7.4-2.2.7-.5 1.6-.3 2.2.3l1.1 1.3z"/>`,
    proxy: `<circle cx="12" cy="12" r="9.2"/><g fill="none" stroke="var(--tile)" stroke-width="1.5"><ellipse cx="12" cy="12" rx="4" ry="9.4"/><path d="M3 9h18M3 15h18"/></g>`,
    stats: `<rect x="3.4" y="12" width="4.4" height="8.4" rx="1.4"/><rect x="9.8" y="3.6" width="4.4" height="16.8" rx="1.4"/><rect x="16.2" y="8.4" width="4.4" height="12" rx="1.4"/>`,
    plugins: `<path d="M9.2 6.2a2.6 2.6 0 1 1 5.1 0h3a1.9 1.9 0 0 1 1.9 1.9v2.9a2.6 2.6 0 1 1 0 5.1v2.4a1.9 1.9 0 0 1-1.9 1.9H5.7a1.9 1.9 0 0 1-1.9-1.9V15.7a2.5 2.5 0 1 0 0-4.6v-3a1.9 1.9 0 0 1 1.9-1.9z"/>`,
    advanced: `<g stroke="currentColor" stroke-width="2.1" stroke-linecap="round"><path d="M3.4 7.6h17.2M3.4 16.4h17.2"/></g><circle cx="15.4" cy="7.6" r="3.6"/><circle cx="8.6" cy="16.4" r="3.6"/><g fill="var(--tile)"><circle cx="15.4" cy="7.6" r="1.35"/><circle cx="8.6" cy="16.4" r="1.35"/></g>`,
};

/* 颜色就是分组：写作三项暖，AI 四项冷，其余墨灰 */
window.NAV = [
    [
        {id: "look", name: "外观", c: "#bb5046"},
        {id: "write", name: "写作与编辑", c: "#bd6c32"},
        {id: "works", name: "作品", c: "#ad8220"},
    ],
    [
        {id: "models", name: "服务商与模型", c: "#6e64a5"},
        {id: "bot", name: "Bot", c: "#3f73a6"},
        {id: "skills", name: "本领与联网", c: "#2f8482"},
        {id: "ask", name: "动手前先问", c: "#488858"},
    ],
    [
        {id: "proxy", name: "网络代理", c: "#857e71"},
        {id: "stats", name: "统计与隐私", c: "#857e71"},
        {id: "plugins", name: "插件", c: "#857e71"},
        {id: "advanced", name: "高级", c: "#857e71"},
    ],
];

const light = (ground, island, paper, nav, body, card, ink, accent) => ({ground, island, paper, nav, body, card, ink, accent, on: "#ffffff", pop: "#ffffff", dark: 0});
const dark = (ground, island, paper, nav, body, card, ink, accent) => ({ground, island, paper, nav, body, card, ink, accent, on: "#14120f", pop: "#4b453d", dark: 1});

window.PALETTES = {
    rice: {name: "米黄", l: light("#e6e1d5", "#f5f2ea", "#fffdf7", "#eeeadf", "#f9f7f0", "#fffdf8", "#211f1b", "#32577d"), d: dark("#181614", "#201d1a", "#26231f", "#211e1b", "#282521", "#322e29", "#ede7dc", "#7eb5d6")},
    straw: {name: "缃黄", l: light("#dbcfb5", "#f6f0e1", "#efe6d2", "#eae1cb", "#f6f0e1", "#fdf9ee", "#282317", "#615a1a"), d: dark("#1a170f", "#221f15", "#29251a", "#231f15", "#2b271b", "#353023", "#ece5d0", "#cbbf6b")},
    note: {name: "素笺", l: light("#ecdcc0", "#f7ecd8", "#fff8ec", "#f3e7d0", "#fbf4e7", "#fffbf2", "#2b2118", "#8a4a22"), d: dark("#1b1511", "#241c17", "#2b221c", "#251d17", "#2d241e", "#382d25", "#f0e4d6", "#e0a37c")},
    green: {name: "豆绿", l: light("#cfe1cf", "#e4f0e2", "#f1f9ef", "#dbebda", "#edf6eb", "#f8fcf6", "#1a251d", "#2a6748"), d: dark("#121814", "#18201a", "#1e2721", "#18211b", "#202923", "#29342c", "#dfeade", "#82c49d")},
    moon: {name: "月影灰", l: light("#dee1ea", "#eef0f5", "#fafbfd", "#e7e9f0", "#f4f5f9", "#fdfdff", "#1d2027", "#3b5a91"), d: dark("#131419", "#1a1c22", "#202229", "#1a1c22", "#23252d", "#2d3039", "#e4e6ee", "#93b1e6")},
    mac: {name: "macOS", l: light("#e3e4e8", "#f3f3f6", "#ffffff", "#ececf0", "#f7f7f9", "#ffffff", "#1d1d1f", "#0a60d0"), d: dark("#141416", "#1c1c1e", "#222225", "#1d1d1f", "#262629", "#313135", "#ececf0", "#5aa9ff")},
};

/* 设置项。per：能不能只改这一部作品；old：以前叫什么；words：还会怎么搜 */
const seg = (...o) => o.map(x => Array.isArray(x) ? {v: x[0], t: x[1], icon: x[2]} : {v: x, t: x});

window.PAGES = {
    look: {per: true, groups: [
        {title: "配色", items: [
            {id: "palette", label: "配色", type: "palette", def: "rice", per: true, old: ["主题"], words: "颜色 皮肤 护眼 米黄 缃黄 素笺 豆绿 月影灰 macos"},
            {id: "appearance", label: "明暗", type: "seg", def: "light", options: seg(["light", "浅色", "sun"], ["dark", "深色", "moon"], ["system", "跟随系统"]), words: "夜间 黑夜 暗色 深色模式"},
        ]},
        {title: "稿纸", items: [
            {id: "font", label: "正文字体", type: "seg", def: "song", per: true, options: seg(["song", "宋体"], ["kai", "楷体"], ["hei", "黑体"]), old: ["Markdown 正文字体"], words: "字形"},
            {id: "size", label: "正文字号", type: "slider", def: 17, min: 15, max: 24, step: 1, per: true, ends: "font", unit: (v) => `${v} 像素`, words: "文字大小"},
            {id: "leading", label: "行距", type: "slider", def: 1.9, min: 1.4, max: 2.4, step: 0.05, per: true, unit: (v) => `${v.toFixed(2)} 倍`, old: ["行高"]},
            {id: "measure", label: "每行字数", type: "slider", def: 34, min: 22, max: 40, step: 1, per: true, unit: (v) => `${v} 字`, words: "版心 宽度 页边"},
            {id: "indent", label: "段首空两格", type: "switch", def: true, per: true, words: "缩进"},
        ]},
        {title: "界面", items: [
            {id: "uisize", label: "界面文字", type: "seg", def: "m", options: seg(["s", "小"], ["m", "标准"], ["l", "大"]), words: "界面字号"},
            {id: "lang", label: "语言", type: "select", def: "zh", options: seg(["zh", "简体中文"], ["en", "English"]), words: "language 英文"},
            {id: "pace", label: "拖动面板时", type: "select", def: "live", options: seg(["live", "旁边的跟着让位"], ["mark", "只画落点，松手再动"]), old: ["拖动手感"], words: "布局 标签"},
        ]},
    ]},
    write: {per: true, groups: [
        {title: "编辑器", items: [
            {id: "toolbar", label: "排版工具条", type: "switch", def: false, part: "bar", per: true, old: ["编辑器工具栏"], words: "加粗 引用"},
            {id: "barplace", label: "工具条放在", type: "seg", def: "merged", part: "bar", per: true, when: ["toolbar", true], options: seg(["full", "单独一行"], ["merged", "路径右边"], ["bottom", "浮在底下"]), old: ["工具栏位置"]},
            {id: "crumbs", label: "显示路径", type: "switch", def: true, part: "crumbs", per: true, old: ["面包屑"], words: "卷 章节 位置"},
            {id: "wrap", label: "标签放不下就换行", type: "switch", def: false, part: "tabs", old: ["多行标签"]},
            {id: "preview", label: "单击只是看看，双击才留下标签", type: "switch", def: true, part: "peek", old: ["预览标签页"]},
        ]},
        {title: "保存", items: [
            {id: "autosave", label: "自动保存", type: "select", def: "blur", options: seg(["blur", "离开这一篇时"], ["delay", "停笔以后"], ["window", "切到别的程序时"], ["off", "不自动保存"]), words: "失焦 存盘"},
            {id: "delay", label: "停笔多久", type: "slider", def: 1, min: 0.5, max: 5, step: 0.5, when: ["autosave", "delay"], unit: (v) => `${v} 秒`, old: ["自动保存延迟"]},
        ]},
        {title: "图片", items: [
            {id: "imgplace", label: "新图片放在", type: "select", def: "folder", per: true, options: seg(["folder", "作品里的固定目录"], ["root", "作品最外层"], ["same", "和这一篇放一起"], ["sibling", "这一篇旁边的目录"]), old: ["图片存放位置"], words: "插图"},
            {id: "imgdir", label: "目录名", type: "text", def: "插图", per: true, when: ["imgplace", "folder", "sibling"], old: ["图片目录名"]},
            {id: "imgpath", type: "path"},
        ]},
        {title: "代码文件", items: [
            {id: "codesize", label: "字号", find: "代码字号", type: "stepper", def: 13, min: 10, max: 22, unit: (v) => `${v}`, words: "编辑器 等宽"},
            {id: "tab", label: "Tab 等于几格", type: "stepper", def: 4, min: 2, max: 8, unit: (v) => `${v}`, old: ["Tab 宽度"]},
            {id: "lineno", label: "行号", type: "seg", def: "on", options: seg(["on", "显示"], ["relative", "按光标算"], ["off", "不显示"])},
        ]},
    ]},
    works: {groups: [
        {items: [
            {id: "workdir", label: "作品放在", type: "text", def: "~/NeuroBook", wide: true, old: ["作品目录"]},
            {id: "start", label: "启动时打开", type: "seg", def: "last", options: seg(["last", "上次的作品"], ["shelf", "书架"])},
        ]},
        {title: "文件树", items: [
            {id: "hidemd", label: "不显示 .md 后缀", type: "switch", def: false, old: ["隐藏 Markdown 扩展名", "资源管理器"]},
            {id: "guides", label: "层级线", type: "seg", def: "hover", options: seg(["hover", "指到才有"], ["always", "一直有"], ["off", "没有"]), old: ["缩进参考线"]},
            {id: "follow", label: "跟着对话跳到正在改的文件", type: "switch", def: true, old: ["跟随当前对话"]},
        ]},
    ]},
    models: {groups: [
        {title: "服务商", items: [
            {id: "p1", label: "DeepSeek", type: "link", note: "2 个模型", words: "密钥 api key 接口"},
            {id: "p2", label: "本机的 Ollama", type: "link", note: "没在运行", words: "本地"},
            {id: "padd", type: "add", label: "添加服务商"},
        ]},
        {title: "谁来做什么", items: [
            {id: "rwrite", label: "写正文", type: "select", def: "pro", options: seg(["pro", "DeepSeek V4 Pro"], ["flash", "DeepSeek V4 Flash"], ["local", "qwen3:8b"]), old: ["模型角色"]},
            {id: "rlight", label: "起标题、做摘要", type: "select", def: "flash", options: seg(["pro", "DeepSeek V4 Pro"], ["flash", "DeepSeek V4 Flash"], ["local", "qwen3:8b"]), old: ["模型角色"]},
        ]},
        {title: "断线时", items: [
            {id: "retry", label: "自动重试几次", type: "stepper", def: 3, min: 0, max: 8, unit: (v) => `${v}`, old: ["运行可靠性", "模型请求重试次数"]},
        ]},
    ]},
    bot: {groups: [
        {title: "谁在陪你写", items: [
            {id: "b1", label: "墨", type: "link", face: "#48627d", note: "写正文、改稿", words: "agent 助手"},
            {id: "b2", label: "砚", type: "link", face: "#7b5a43", note: "查设定、对时间线", words: "agent 助手"},
            {id: "persona", label: "人设", type: "link", note: "5 份", old: ["Profile"], words: "角色 提示词 agent 设定"},
        ]},
        {title: "对话", items: [
            {id: "statusline", label: "输入框下面显示", type: "select", def: "model", options: seg(["model", "用的模型"], ["cost", "用的模型和花费"], ["none", "什么都不显示"]), old: ["状态栏"], words: "底部"},
            {id: "stickers", label: "可以发表情", type: "switch", def: true, old: ["表情包"]},
            {id: "resume", label: "停下后再继续，没发出去的话", type: "select", def: "merge", options: seg(["merge", "合在一起发"], ["each", "一条一条发"]), words: "待发消息"},
        ]},
    ]},
    skills: {groups: [
        {title: "本领", items: [
            {id: "s1", label: "校对错别字", type: "switch", def: true, old: ["Skill"]},
            {id: "s2", label: "整理人物小传", type: "switch", def: true, old: ["Skill"]},
            {id: "s3", label: "把大纲拆成章节", type: "switch", def: false, old: ["Skill"]},
        ]},
        {title: "联网", items: [
            {id: "engine", label: "用谁搜", type: "seg", def: "ds", options: seg(["ds", "DeepSeek"], ["tv", "Tavily"]), old: ["搜索与网页"], words: "搜索引擎 上网"},
            {id: "count", label: "一次找几条", type: "stepper", def: 5, min: 1, max: 20, unit: (v) => `${v}`, old: ["默认结果条数"]},
            {id: "block", label: "不看这些网站", type: "tags", def: ["baike.baidu.com"], old: ["屏蔽网站"]},
        ]},
    ]},
    ask: {per: true, groups: [
        {title: "AI 能自己做到哪一步", items: [
            {id: "askmode", label: "AI 能自己做到哪一步", type: "ask", def: "each", per: true, old: ["审批模式", "权限规则"], words: "批准 放行 询问 拒绝 许可"},
            {id: "askmoves", label: "单独挪过的", type: "ask", def: {}, per: true, hidden: true},
        ]},
        {title: "特别情况", items: [
            {id: "planwrite", label: "只讨论的时候它想动手", type: "seg", def: "deny", options: seg(["deny", "不让"], ["ask", "问我一声"]), old: ["讨论与计划模式下的写入"], words: "计划模式"},
            {id: "stopwords", label: "提到这些词先停下", type: "tags", def: [], per: true, words: "关键词 敏感词"},
        ]},
    ]},
    proxy: {groups: [
        {items: [
            {id: "proxymode", label: "连接方式", type: "seg", def: "system", options: seg(["system", "跟随系统"], ["custom", "自己填"], ["direct", "直连"]), old: ["网络", "代理方式"]},
            {id: "proxyurl", label: "代理地址", type: "text", def: "http://127.0.0.1:7890", wide: true, when: ["proxymode", "custom"]},
        ]},
    ]},
    stats: {groups: [
        {title: "只留在这台电脑上", items: [
            {id: "wordlog", label: "记下每天写了多少字", type: "switch", def: true, old: ["统计"]},
            {id: "trace", label: "记下和模型说过的每句话", type: "switch", def: false, old: ["模型请求记录"], words: "日志 调试"},
        ]},
        {title: "发给开发者", items: [
            {id: "basic", label: "版本和系统", type: "switch", def: true, old: ["基础统计", "隐私"]},
            {id: "usage", label: "常用哪些功能", type: "switch", def: false, old: ["使用统计"]},
            {id: "survey", label: "偶尔请我填问卷", type: "switch", def: true, old: ["反馈", "邀请我参加问卷"]},
        ]},
    ]},
    plugins: {groups: [
        {title: "装着的", items: [
            {id: "g1", label: "设定集", type: "switch", def: true, words: "世界观 canon"},
            {id: "g2", label: "剧情图谱", type: "switch", def: true, words: "plot 时间线"},
            {id: "g3", label: "写作桌宠", type: "switch", def: false, words: "pet"},
            {id: "gadd", type: "add", label: "去插件市场看看"},
        ]},
    ]},
    advanced: {groups: [
        {items: [
            {id: "cli", label: "在终端里用 nbook 命令", type: "switch", def: false, words: "命令行 cli"},
            {id: "external", label: "让别的 AI 工具读设定和剧情", type: "switch", def: true, old: ["允许外部 Agent 调用"], words: "claude codex"},
            {id: "jobs", label: "同时最多跑几件事", type: "stepper", def: 6, min: 1, max: 20, unit: (v) => `${v}`, old: ["同时在跑的任务"], words: "后台 子代理"},
            {id: "file", label: "设置文件", type: "link", note: "settings.json", words: "json 配置"},
        ]},
    ]},
};

/* 动手前先问：AI 会做的事，和四种起点各把它们放在哪一格 */
window.DEEDS = [
    {id: "read", label: "看稿子和设定", icon: "eye"},
    {id: "draft", label: "写自己的草稿本", icon: "notebook-pen"},
    {id: "web", label: "上网查资料", icon: "globe"},
    {id: "edit", label: "改正文", icon: "file-pen"},
    {id: "create", label: "新建章节", icon: "file-plus"},
    {id: "canon", label: "改设定和时间线", icon: "book-user"},
    {id: "cmd", label: "运行命令", icon: "terminal"},
    {id: "del", label: "删文件", icon: "trash-2"},
    {id: "self", label: "改你的设置", icon: "settings-2", locked: true},
];
window.MODES = {
    each: {name: "事事先问", allow: ["read", "draft"]},
    writes: {name: "改稿不用问", allow: ["read", "draft", "web", "edit", "create", "canon"]},
    auto: {name: "让它掂量着办", allow: ["read", "draft", "web", "edit", "create", "canon"], weigh: ["cmd", "del"]},
    all: {name: "都不用问", allow: ["read", "draft", "web", "edit", "create", "canon", "cmd", "del"]},
};
