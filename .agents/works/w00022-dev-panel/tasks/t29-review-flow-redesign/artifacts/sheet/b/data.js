/* 六种情形的数据。题目与图取自 w00076 t07 的真实评审板。`figs` 是画布上这道题的图：[图, 裁切框（百分比 x,y,w,h）, 图上方那句话]。 */
(() => {
    const OTHER = "__other__";
    const Q = {
        tray: {
            label: "托盘里的“看一件”拿掉，行吗", desc: "主页和详情做好以后，托盘再展开查一件就成了第二份。", recommend: "line",
            options: [["line", "拿掉，只留一行"], ["keep", "留着，能就地看"]],
            figs: [["chat", [32.5, 72, 47, 14], "派出去的活收成一行，点开进详情"], ["home", [0, 0, 100, 42], "看全部活已经有主页"]],
        },
        wait: {
            label: "等你批准时，你说的话算不算拒绝", desc: "现在审批挂着时发一句话会直接否掉它。", recommend: "queue",
            options: [["queue", "不算，先排队"], ["reject", "维持现在，算拒绝"]],
            figs: [["chat", [32, 78, 56, 20], "平时一行“1 件等你”，点开就地答"], ["detail", [30, 10, 60, 34], "点“回复这张卡”以后，话才是对它说的"]],
        },
        delegate: {
            label: "“立为交办”要几个入口", desc: "输入框上的按钮和“已立为交办”卡，说的是同一件活。", recommend: "say",
            options: [["say", "按钮和卡都去掉"], ["button", "留按钮，去掉卡"], ["both", "都留，照稿子"]],
            figs: [["chat", [32.5, 73, 56, 24], "同一件活，在聊天里有两条"]],
        },
        narrow: {
            label: "右栏和浮动窗里长什么样", desc: "写作时面板常挂在三四百像素宽的右栏里。", recommend: "same",
            options: [["same", "同一套画面自己收窄"], ["page", "先只做整页"]],
            figs: [["why-draft", [0, 0, 100, 60], "整页"], ["chat-real", [0, 0, 100, 60], "真机现状"]],
        },
        name: {
            label: "Bot 的名字和头像写在哪", desc: "工作台顶栏和面板头都写，就变成双层顶栏。", recommend: "panel",
            options: [["panel", "写在面板头"], ["bench", "写在工作台顶栏"]],
            figs: [["why-draft", [0, 0, 100, 16], "写在面板头"], ["why-real", [0, 0, 100, 16], "写在工作台顶栏"]],
        },
        why: {
            label: "外观这 5 处照定稿重做，行吗", desc: "左边定稿，右边真机。", recommend: "all",
            options: [["all", "5 处都照做"], ["some", "有几处要改"]],
            figs: [["why-draft", [18, 6, 82, 62], "回复直接排正文，只留名字和时间"], ["why-real", [18, 6, 82, 62], "每句话装进灰气泡，模型和耗时全露着"]],
        },
        chat: {
            label: "聊天页这 4 处稿子没考虑好，这样改行吗", desc: "改法写在各自的图上方。", recommend: "all",
            options: [["all", "4 处都行"], ["some", "有几处要改"]],
            figs: [["chat", [60, 0, 40, 12], "昼夜切换重复，不放第二个"], ["chat", [32, 84, 56, 14], "表情、用量收进加号里"]],
        },
        screens: {
            label: "第 1 批先做哪几屏", desc: "没选的排进第 2 批。", type: "multi", recommend: "chat",
            options: [["chat", "聊天"], ["home", "主页"], ["detail", "交办详情"], ["settings", "设置"], ["memory", "记忆"]],
            figs: [["home", [0, 0, 100, 60], "主页"], ["settings", [0, 0, 100, 60], "设置"]],
        },
    };
    const pick = (id, extra = {}) => ({id, type: "single", onPage: true, ...Q[id], ...extra});
    const A = {
        name: {id: "a1", q: "why", fig: 0, box: [19, 27, 17, 9], where: "名字与时间", note: "名字旁留一个很淡的模型缩写，悬停看详情"},
        approve: {id: "a2", q: "chat", fig: 1, box: [22, 52, 18, 38], where: "审批按钮", note: "外观照稿子，字用应用里的“执行前先问”"},
        head: {id: "a3", q: "tray", fig: 0, box: [4, 16, 88, 34], where: "派出去的活", note: "做完的也算进这一行"},
    };
    const HISTORY = [
        {when: "今天 03:05", version: "第 1 版", read: true, note: "整体可以，先把聊天页做出来看", items: [
            ["这次还原包不包含设置页", "不包含，只做聊天与交办主链", ""],
            ["头像用圆的还是方的", "其他，按我说的来", "跟着应用里的头像走，不要另画一种"],
        ]},
        {when: "昨天 19:20", version: "第 1 版", read: true, note: "", items: [["定稿和真机怎么并排", "左右各半", ""]]},
    ];
    window.OTHER = OTHER;
    window.CASES = {
        default: {
            questions: [pick("tray"), pick("wait"), pick("delegate"), pick("name"), pick("why"), pick("screens")],
            values: {tray: "line", wait: "queue", delegate: OTHER, name: "panel", why: "all"},
            notes: {delegate: "按钮去掉，卡先留着。等主页做好再看要不要"},
            images: {delegate: ["settings-real"]},
            annotations: [A.name, A.head],
        },
        light3: {
            questions: [pick("tray"), pick("name"), pick("why")],
            values: {tray: "line", name: "panel", why: "all"},
        },
        dense8: {
            questions: ["tray", "wait", "delegate", "narrow", "name", "why", "chat", "screens"].map((id) => pick(id)),
            values: {tray: "line", wait: "queue", delegate: "say", narrow: "same", name: "panel", why: "some", chat: "all", screens: ["chat", "home"]},
            notes: {why: "输入框那一处不用和正文一样宽"},
            annotations: [A.head, A.name, A.approve],
        },
        missed: {
            questions: [pick("tray"), pick("wait"), pick("delegate"), pick("narrow"), pick("name", {required: true}), pick("why"), pick("chat"), pick("screens")],
            values: {tray: "line", wait: "queue", narrow: "same", why: "all", chat: "all"},
            annotations: [A.name],
        },
        offpage: {
            questions: [
                pick("tray"), pick("name"),
                {id: "keys", type: "single", onPage: false, label: "Ctrl+L 和浏览器地址栏撞了，怎么让", recommend: "ctrl-k", options: [["ctrl-k", "只留 Ctrl+K"], ["take", "画布里归我们"]]},
                {id: "dock", type: "single", onPage: false, label: "浮动窗最小化以后停在哪", stale: "第 1 版答过“右边缘”，选项改过，要重选", recommend: "bar", options: [["bar", "收进状态栏"], ["corner", "右下角"]]},
                {id: "word", type: "text", onPage: false, label: "“交办”这个词，你想换成什么", options: []},
            ],
            values: {tray: "line", name: "panel", keys: "ctrl-k"},
            annotations: [{...A.head, note: "这一行做完的也算进去", missing: true}],
        },
        long: {
            questions: [
                pick("why", {label: "“为什么总不如稿子好看”这 5 处，除了名字位置已经在前面单独问过以外，照定稿重做行吗", options: [["all", "5 处都照做，第 1 批直接按定稿样式重写，不沿用现在的气泡和卡片"], ["some", "有几处要改，已经在图上标出来了"]]}),
                pick("narrow"),
                pick("delegate"),
                {id: "word", type: "text", onPage: true, label: "聊天页空着的时候写什么", desc: "现在只有一行灰字。", options: [], figs: [["chat-real", [0, 0, 100, 60], "真机现状"]]},
            ],
            values: {why: "all", narrow: OTHER, delegate: "say", word: "不要写“开始对话吧”。直接列出星璃手上没做完的活，一件一行，点了就接着聊；一件都没有时，只留输入框。"},
            notes: {narrow: "右栏里先只放聊天，交办和记忆收进顶上的菜单，点了在编辑区打开。\n浮动窗不单独做一套，跟右栏用同一份。宽度到 520 以上再把会话列表放出来，别在三百多像素里硬挤两栏。", delegate: "跟 Bot 说一声就行"},
            images: {narrow: ["chat", "home"]},
            annotations: [{...A.name, note: "名字旁留一个很淡的模型缩写就够了，耗时、令牌数、会话编号这些全部收进悬停，平时一个都不要露出来"}],
            overall: "先做第 1 题，其它几题不急。",
        },
    };
    window.HISTORY = HISTORY;
})();
