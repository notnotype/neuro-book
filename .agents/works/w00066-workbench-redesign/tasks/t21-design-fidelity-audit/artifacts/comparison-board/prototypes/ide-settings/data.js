// 配色取自仓库的真实取值（workbench/shared/home-themes.ts、eye-care-themes.ts 与 macos 配色）。
// 顺序：窗体底、岛、正文纸、悬停、字、次要字、弱字、边线、强调色、强调色上的字
const P = (main, side, panel, hover, text, text2, muted, border, accent, on) => ({main, side, panel, hover, text, text2, muted, border, accent, on});
window.SCHEMES = {
    beige: {name: "米黄", glyph: "米",
        light: P("#e6e1d5", "#f5f2ea", "#fffdf7", "#e8e5dd", "#1f1c17", "#423f39", "#595650", "#dbd6cb", "#32577d", "#ffffff"),
        dark: P("#0e0e0c", "#191815", "#23221d", "#312f2a", "#e6e2d8", "#cdc9c0", "#aba79f", "#2e2c25", "#93b5da", "#13120f")},
    xiang: {name: "缃黄", glyph: "缃",
        light: P("#dfd7c4", "#f7f3e8", "#ede6d5", "#e1dac9", "#2a2212", "#463e2f", "#5e5748", "#ddd7ca", "#5a5716", "#ffffff"),
        dark: P("#11100b", "#1c1a13", "#28241b", "#353128", "#e9e2d0", "#d3cdbc", "#afaa9b", "#312d23", "#c6c27a", "#13120f")},
    sepia: {name: "素笺暖", glyph: "笺",
        light: P("#eae0c9", "#f1e8d4", "#faf4e6", "#e2d6bc", "#2a2319", "#4e4434", "#5c513e", "#d9ccb0", "#7b4e1e", "#fbf7ec"),
        dark: P("#1f1b16", "#26211b", "#2d2721", "#3e362d", "#eadfca", "#cdc2ad", "#b4a892", "#3f382f", "#d8b26a", "#1f1b16")},
    green: {name: "护眼绿", glyph: "绿",
        light: P("#d2e6d3", "#d9ecd9", "#e2f2e2", "#c6dfc7", "#1b281e", "#38493c", "#435547", "#bdd5bf", "#22653f", "#f4faf4"),
        dark: P("#19231d", "#1d2822", "#212d26", "#2f3f36", "#dfe9e1", "#c2d0c6", "#adbdb2", "#33443a", "#7fc79a", "#14201a")},
    moon: {name: "月影灰", glyph: "月",
        light: P("#e6e8ec", "#eff1f4", "#f9fafb", "#dde1e7", "#1b1f24", "#4a525d", "#5b636e", "#d5dae1", "#34597c", "#f9fafb"),
        dark: P("#16181c", "#1d2026", "#23272e", "#313742", "#e6eaf0", "#b9c2cf", "#9ca6b5", "#343b46", "#76a5cb", "#16181c")},
    macos: {name: "macOS", glyph: "素",
        light: P("#e9ebee", "#f5f5f7", "#ffffff", "#e6e8ec", "#111827", "#4b5563", "#616772", "#e0e2e7", "#076ce1", "#ffffff"),
        dark: P("#1c1c1e", "#232325", "#2c2c2e", "#3a3a3c", "#f2f2f5", "#d0d0d6", "#a9a9b2", "#3a3a3c", "#5eb0ff", "#101012")},
};

// 左栏十一项的图形：24×24，.a 是实的一层，.b 是浅的一层，.c 用色块自己的颜色挖空
window.GLYPHS = {
    look: `<circle class="b" cx="12" cy="12" r="6.8"/><path class="a" d="M12 5.2a6.8 6.8 0 0 1 0 13.6z"/>`,
    edit: `<g transform="rotate(42 12 12)"><rect class="b" x="9" y="3.4" width="6" height="3.5" rx=".9"/><path class="a" d="M8.7 7.9h6.6l1.5 4.3c.15.45.1.8-.15 1.2L12.5 20.2c-.25.35-.75.35-1 0l-4.15-6.8c-.25-.4-.3-.75-.15-1.2z"/><path class="cs" d="M12 19.4v-5.2" stroke-width="1"/><circle class="c" cx="12" cy="13" r="1.25"/></g>`,
    work: `<rect class="a" x="5.2" y="5.8" width="3.7" height="12.6" rx="1"/><rect class="b" x="9.7" y="5.8" width="3.7" height="12.6" rx="1"/><rect class="a" x="14.6" y="6" width="3.5" height="12.4" rx="1" transform="rotate(-13 16.35 12.2)"/>`,
    model: `<path class="a" d="M11.6 4.9a.9.9 0 0 1 .8 0l5.5 2.9c.35.2.35.7 0 .9l-5.5 2.9a.9.9 0 0 1-.8 0L6.1 8.7c-.35-.2-.35-.7 0-.9z"/><path class="m" d="M5.3 10.3c0-.35.4-.6.7-.4l5 2.65c.25.15.4.4.4.7v5.3c0 .4-.4.65-.75.45l-4.85-2.6a.95.95 0 0 1-.5-.85z"/><path class="b" d="M18.7 10.3c0-.35-.4-.6-.7-.4l-5 2.65c-.25.15-.4.4-.4.7v5.3c0 .4.4.65.75.45l4.85-2.6c.3-.15.5-.5.5-.85z"/>`,
    bot: `<rect class="b" x="3.7" y="11.4" width="1.7" height="4.4" rx=".85"/><rect class="b" x="18.6" y="11.4" width="1.7" height="4.4" rx=".85"/><path class="as" d="M12 8.4V6.2" stroke-width="1.5"/><circle class="a" cx="12" cy="5.6" r="1.55"/><rect class="a" x="6.2" y="8.3" width="11.6" height="10" rx="3.2"/><circle class="c" cx="9.7" cy="12.9" r="1.2"/><circle class="c" cx="14.3" cy="12.9" r="1.2"/>`,
    skill: `<path class="a" d="M10.3 5.4c.25 0 .42.17.47.42.75 3.75 1.85 4.85 5.6 5.6.25.05.42.22.42.47s-.17.42-.42.47c-3.75.75-4.85 1.85-5.6 5.6-.05.25-.22.42-.47.42s-.42-.17-.47-.42c-.75-3.75-1.85-4.85-5.6-5.6-.25-.05-.42-.22-.42-.47s.17-.42.42-.47c3.75-.75 4.85-1.85 5.6-5.6.05-.25.22-.42.47-.42z"/><path class="b" d="M17.2 4.2c.16 0 .27.1.3.27.35 1.6.8 2.06 2.4 2.4.17.04.28.15.28.3 0 .16-.1.27-.27.3-1.6.35-2.06.8-2.4 2.4-.04.17-.15.28-.3.28-.16 0-.27-.1-.3-.27-.35-1.6-.8-2.06-2.4-2.4-.17-.04-.28-.15-.28-.3 0-.16.1-.27.27-.3 1.6-.35 2.06-.8 2.4-2.4.04-.17.15-.28.3-.28z"/>`,
    ask: `<g class="as" stroke-width="1.95"><path d="M8.5 12.6V8.2"/><path d="M11 12V6"/><path d="M13.5 12V6.5"/><path d="M16 12.6V8.6"/><path d="M8.6 16.6 5.9 13.1"/></g><path class="a" d="M7.52 11.8h9.46v2.5c0 3-2 5-4.9 5-2 0-3.4-.8-4.4-2.5l-.6-1.1z"/>`,
    net: `<circle class="a" cx="12" cy="12" r="6.9"/><g class="cs" stroke-width="1.15"><ellipse cx="12" cy="12" rx="3" ry="7"/><path d="M4.8 9.7h14.4M4.8 14.3h14.4"/></g>`,
    stat: `<rect class="b" x="5.4" y="11.4" width="3.5" height="6.9" rx="1"/><rect class="a" x="10.25" y="5.7" width="3.5" height="12.6" rx="1"/><rect class="m" x="15.1" y="8.6" width="3.5" height="9.7" rx="1"/>`,
    plug: `<rect class="a" x="5.3" y="8.4" width="10.4" height="10.2" rx="1.7"/><circle class="a" cx="10.5" cy="7.5" r="2.15"/><circle class="b" cx="17" cy="13.5" r="2.15"/><rect class="a" x="14" y="12.6" width="1.7" height="1.8"/>`,
    adv: `<g class="a">${[0, 45, 90, 135, 180, 225, 270, 315].map((a) => `<rect x="10.75" y="4.5" width="2.5" height="4" rx=".75" transform="rotate(${a} 12 12)"/>`).join("")}<circle cx="12" cy="12" r="5.3"/></g><circle class="c" cx="12" cy="12" r="2.05"/>`,
};

// 左栏十一项。gap 表示这一项上面空一截；book 表示这一页可以给单本书另设
window.PAGES = [
    {id: "look", name: "外观", tile: "#3b72a8", book: true},
    {id: "edit", name: "写作与编辑", tile: "#45413b", book: true},
    {id: "work", name: "作品", tile: "#b0693a", book: true},
    {id: "model", name: "服务商与模型", tile: "#6f5d9a", gap: true, book: true},
    {id: "bot", name: "Bot", tile: "#b65270"},
    {id: "skill", name: "本领与联网", tile: "#c48d1c"},
    {id: "ask", name: "动手前先问", tile: "#c24d34", book: true},
    {id: "net", name: "网络代理", tile: "#3a8a70", gap: true},
    {id: "stat", name: "统计与隐私", tile: "#567a8f"},
    {id: "plug", name: "插件", tile: "#71893f"},
    {id: "adv", name: "高级", tile: "#8a8479"},
];

// 每一项设置。old 是以前的叫法，只给搜索用；shared 的不能给单本书另设
// k：seg 分段 | sel 下拉 | sw 开关 | range 滑块 | text 输入框 | btn 按钮
const o = (...list) => list.map((x) => (Array.isArray(x) ? x : [x, x]));
window.ITEMS = {
    scheme: {page: "look", sec: "配色", t: "配色", old: ["主题", "皮肤", "颜色"], def: "beige", o: Object.entries(window.SCHEMES).map(([k, v]) => [k, v.name])},
    mode: {page: "look", sec: "配色", t: "明暗", old: ["深色模式", "夜间"], def: "light", shared: true, k: "seg", o: o(["light", "浅色"], ["dark", "深色"], ["auto", "跟随系统"])},
    font: {page: "look", sec: "稿纸", t: "正文字体", old: ["字体"], def: "song", k: "seg", o: o(["song", "宋体"], ["kai", "楷体"], ["hei", "黑体"])},
    size: {page: "look", sec: "稿纸", t: "字号", old: ["正文字号"], def: 17, val: 18, k: "range", min: 14, max: 20, step: 1, f: (v) => `${v}`},
    lead: {page: "look", sec: "稿纸", t: "行距", old: ["行高", "正文行距"], def: 1.9, k: "range", min: 1.5, max: 2.4, step: 0.05, f: (v) => v.toFixed(2)},
    measure: {page: "look", sec: "稿纸", t: "每行字数", old: ["版心", "正文宽度"], def: 34, val: 32, min: 22, max: 34, step: 1, f: (v) => `${v} 字`},
    indent: {page: "look", sec: "稿纸", t: "段首空两格", old: ["首行缩进"], def: true, k: "sw"},
    uisize: {page: "look", sec: "界面", t: "界面字号", old: ["缩放"], def: "m", shared: true, k: "seg", o: o(["s", "小"], ["m", "标准"], ["l", "大"])},
    lang: {page: "look", sec: "界面", t: "界面语言", old: ["Language"], def: "简体中文", shared: true, k: "sel", o: o("简体中文", "繁體中文", "English", "日本語")},
    drag: {page: "look", sec: "界面", t: "拖标签和面板时", old: ["拖动手感", "实时布局", "落点指示"], def: "live", shared: true, k: "sel", o: o(["live", "旁边的跟着让开"], ["mark", "只画出会放在哪"])},
    mytheme: {page: "look", sec: "界面", t: "自己配一套颜色", old: ["主题编辑器", "自定义主题"], k: "btn", b: "打开配色台"},

    preview: {page: "edit", sec: "标签与工具栏", t: "单击先看看，双击才留下标签", old: ["预览标签页"], def: true, k: "sw"},
    wrap: {page: "edit", sec: "标签与工具栏", t: "标签太多时换行", old: ["多行标签"], def: false, k: "sw"},
    crumbs: {page: "edit", sec: "标签与工具栏", t: "标签下面写出文件路径", old: ["面包屑"], def: true, k: "sw"},
    toolbar: {page: "edit", sec: "标签与工具栏", t: "排版工具栏", old: ["编辑器工具栏", "工具栏位置", "并入面包屑那一行", "底部浮条"], def: "row", val: "float", k: "seg", o: o(["off", "不要"], ["row", "单独一行"], ["crumb", "和路径同一行"], ["float", "浮在底下"])},
    save: {page: "edit", sec: "自动保存", t: "什么时候存", old: ["自动保存", "失焦时"], def: "pause", k: "seg", o: o(["pause", "停手以后"], ["leave", "换到别的文件"], ["blur", "换到别的窗口"], ["off", "我自己存"])},
    delay: {page: "edit", sec: "自动保存", t: "停手多久以后存", old: ["自动保存延迟", "毫秒"], def: 1, min: 0.5, max: 5, step: 0.5, f: (v) => `${v} 秒`},
    imgat: {page: "edit", sec: "插图", t: "新插图放在", old: ["图片存放位置", "附件"], def: "folder", k: "sel", o: o(["folder", "作品里的一个文件夹"], ["beside", "稿子旁边的文件夹"], ["same", "和稿子放一起"])},
    imgdir: {page: "edit", sec: "插图", t: "文件夹叫", old: ["图片目录名"], def: "插图", k: "text"},

    hidemd: {page: "work", sec: "目录", t: "文件名后面不写 .md", old: ["隐藏 Markdown 扩展名", "资源管理器", "文件树"], def: true, k: "sw"},
    guides: {page: "work", sec: "目录", t: "文件夹的层级线", old: ["缩进参考线"], def: "hover", k: "seg", o: o(["none", "不要"], ["hover", "指着时"], ["always", "一直有"])},
    follow: {page: "work", sec: "目录", t: "换对话时，目录跟着跳过去", old: ["跟随当前对话"], def: false, k: "sw"},
    words: {page: "work", sec: "字数", t: "每天想写多少", old: ["今日目标", "字数"], def: "2000", k: "text", unit: "字"},

    provider: {page: "model", sec: "服务商", t: "DeepSeek", old: ["模型服务商", "API Key", "密钥"], k: "btn", b: "换密钥"},
    provider2: {page: "model", sec: "服务商", t: "本机的 Ollama", old: ["本地模型"], k: "btn", b: "看看有哪些模型"},
    mwrite: {page: "model", sec: "谁来做", t: "写正文", old: ["模型角色", "默认模型"], def: "DeepSeek V4 Pro", k: "sel", o: o("DeepSeek V4 Pro", "DeepSeek V4 Flash", "Qwen 3 32B（本机）")},
    mfast: {page: "model", sec: "谁来做", t: "起标题、写摘要这些小事", old: ["快速模型", "轻量模型"], def: "DeepSeek V4 Flash", k: "sel", o: o("DeepSeek V4 Pro", "DeepSeek V4 Flash", "Qwen 3 32B（本机）")},
    retry: {page: "model", sec: "谁来做", t: "没回音时再试几次", old: ["运行可靠性", "重试"], def: "3", k: "seg", o: o("0", "1", "3", "5")},

    profile: {page: "bot", sec: "分工", t: "每个 Bot 的分工和模型", old: ["Profile", "岗位", "角色"], k: "btn", b: "去分工"},
    botmain: {page: "bot", sec: "分工", t: "新对话先找谁", old: ["默认 Profile", "主对话"], def: "砚", k: "sel", o: o("砚", "满满")},
    sticker: {page: "bot", sec: "聊天", t: "聊天时发表情", old: ["表情包"], def: true, k: "sw"},
    line: {page: "bot", sec: "聊天", t: "输入框下面那一行写什么", old: ["状态栏", "对话状态栏"], k: "btn", b: "挑几样"},
    memory: {page: "bot", sec: "聊天", t: "记住聊过的事", old: ["记忆", "人设与记忆"], def: true, k: "sw"},

    skills: {page: "skill", sec: "本领", t: "学会的本领", old: ["Skill", "技能"], k: "btn", b: "看看有哪些"},
    web: {page: "skill", sec: "联网", t: "上网用谁搜", old: ["搜索与网页", "Tavily", "联网搜索"], def: "DeepSeek", k: "seg", o: o("DeepSeek", "Tavily")},
    webn: {page: "skill", sec: "联网", t: "每次看几条结果", old: ["默认结果条数"], def: "5", k: "seg", o: o("3", "5", "10")},
    block: {page: "skill", sec: "联网", t: "不去这些网站", old: ["屏蔽网站"], def: "", k: "text", ph: "example.com"},

    appr: {page: "ask", sec: "松紧", t: "新对话的松紧", old: ["权限规则", "审批模式", "每次询问", "放行写入", "自动判断", "全部放行"], def: "ask", val: "writes", shared: true, k: "seg", o: o(["ask", "每次先问"], ["writes", "改稿放手"], ["auto", "拿不准再问"], ["yolo", "都放手"])},
    ...Object.fromEntries([["read", "看稿子和设定"], ["web", "上网查资料"], ["edit", "改正文、建新章节", 1], ["canon", "改设定"], ["shell", "在电脑上跑命令"]].map(([k, t, val]) => [`r.${k}`, {page: "ask", sec: "松紧", t, old: [], def: null, val, o: [[null, "跟着松紧走"], [0, "直接做"], [1, "先问我"], [2, "不许做"]]}])),
    talk: {page: "ask", sec: "另外说好的", t: "只是讨论、列计划时，它想动稿子", old: ["讨论与计划模式下的写入"], def: "no", shared: true, k: "seg", o: o(["no", "不许"], ["ask", "先问我"])},

    proxy: {page: "net", sec: "代理", t: "怎么上网", old: ["代理方式", "网络"], def: "system", k: "seg", o: o(["system", "跟随系统"], ["custom", "自己填"], ["direct", "不走代理"])},
    proxyurl: {page: "net", sec: "代理", t: "代理地址", old: ["http_proxy"], def: "", k: "text", ph: "http://127.0.0.1:7890"},
    catalog: {page: "net", sec: "代理", t: "自动更新模型列表", old: ["模型目录"], def: true, k: "sw"},

    stats: {page: "stat", sec: "我写了多少", t: "每天的字数和用量", old: ["统计", "用量"], k: "btn", b: "打开统计"},
    tele: {page: "stat", sec: "发给 NeuroBook 的", t: "每天报一次版本和系统", old: ["基础统计", "隐私", "遥测"], def: true, k: "sw"},
    beat: {page: "stat", sec: "发给 NeuroBook 的", t: "开着的时候报一声在线", old: ["在线心跳"], def: true, k: "sw"},
    usage: {page: "stat", sec: "发给 NeuroBook 的", t: "出错和崩溃的次数", old: ["使用统计"], def: false, k: "sw"},

    plugins: {page: "plug", sec: "插件", t: "装了 3 个插件", old: ["扩展", "插件管理"], k: "btn", b: "去插件市场"},
    autoup: {page: "plug", sec: "插件", t: "自动更新插件", old: ["更新"], def: true, k: "sw"},

    reqlog: {page: "adv", sec: "排查问题", t: "留下和模型的来往记录", old: ["模型请求记录", "日志"], def: false, k: "sw"},
    file: {page: "adv", sec: "排查问题", t: "设置文件", old: ["settings.json", "打开设置文件"], k: "btn", b: "打开"},
    tellus: {page: "adv", sec: "排查问题", t: "写给开发者", old: ["反馈"], k: "btn", b: "写一封"},
    cs: {page: "edit", sec: "代码编辑器", t: "代码字号", old: ["代码编辑器"], def: 14, k: "num", min: 10, max: 24, step: 1, unit: "像素", f: (v) => `${v}`},
    ct: {page: "edit", sec: "代码编辑器", t: "Tab 宽度", old: ["缩进"], def: 4, k: "num", min: 1, max: 8, step: 1, unit: "格", f: (v) => `${v}`},
    cn: {page: "edit", sec: "代码编辑器", t: "行号", old: ["相对行号"], def: true, k: "sw"},
    cw: {page: "edit", sec: "代码编辑器", t: "太长就换行", old: ["自动换行"], def: true, k: "sw"},
};


window.CHAPTER = {
    title: "第八章　钟楼没有响",
    ps: [
        "雨是七点差五分停的。星瑾把伞收起来，抖了抖，水珠落在石阶上，很快看不见了。她站在钟楼底下，数着街对面的窗户，一扇一扇亮起来。",
        "她说，再等五分钟。",
        "守钟人没有答话。他把抹布搭在桶沿上，抬头等了等，又低下头去拧水。水从抹布里滴出来，一下，两下，她数到第七下，钟还是没有响。",
        "街口卖红薯的推着车往回走，铁皮桶里还剩一点红。他经过的时候看了一眼钟楼，像是想起了什么，又像是没有。",
        "星瑾把账本往怀里收了收。纸角已经湿了，墨洇开一小片，正好盖住那个沈字。她忽然觉得，这样也好。",
        "“他们说你听了三十年。”她问，“响和不响，有什么不一样？”",
        "守钟人想了很久。楼上的风把绳子吹得轻轻晃，影子在墙上来回地走，走得比钟还准。",
    ],
};
