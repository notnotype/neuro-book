/**
 * 因果网图侧栏四个页签的数据。侧栏只画宿主拼好的行（拼法在 `StoryBeatNet.vue` 里），行高也由宿主给，所以这里直接写行；
 * 内容取自《雾港》那份样本（`beat-sample.ts`），每种行至少有一条。
 */
import type {BeatPanel, ChecksData, OutlineData, ResultsData} from "../components/beats/StoryBeatNetSide.vue";

const OLD = "oklch(0.53 0.12 352)";

export const RESULTS: ResultsData = {
    hasQuery: true, total: 4, summary: "4 拍，分在 2 场", position: "2 / 4", mode: "mark", activeKey: "b:b-confess", emptyText: null, others: [], quick: [],
    rows: [
        {key: "g:s-tower", kind: "group", h: 28, expanded: false, title: "钟楼夜谈", meta: "钟楼 · 第 2 天", count: 2},
        {key: "g:s-letter", kind: "group", h: 28, expanded: true, title: "没有寄出的信", meta: "旧码头的雨棚下 · 第 8 到 9 天", count: 2},
        {key: "b:b-meet", kind: "item", h: 44, title: "沈砚约陆停到旧码头见面", parts: [{t: "沈砚约", hl: false}, {t: "陆停", hl: true}, {t: "到旧码头见面", hl: false}], sub: "参与者：陆停", meta: "未写"},
        {key: "b:b-confess", kind: "item", h: 30, title: "陆停承认那封信是他藏的", parts: [{t: "陆停", hl: true}, {t: "承认那封信是他藏的", hl: false}], meta: "可能 · 未写"},
    ],
};

export const QUICK_RESULTS: ResultsData = {
    hasQuery: false, total: 0, summary: "", position: null, mode: "mark", rows: [], activeKey: null, emptyText: null, others: [],
    quick: [
        {key: "status:unwritten", group: "状态", label: "未写", count: 5},
        {key: "status:idea", group: "状态", label: "设想", count: 1},
        {key: "problem:time", group: "问题", label: "时间打架", count: 2},
        {key: "problem:dangling", group: "问题", label: "写了没下文", count: 1},
    ],
};

export const NO_RESULTS: ResultsData = {
    hasQuery: true, total: 0, summary: "", position: null, mode: "mark", rows: [], activeKey: null, quick: [],
    emptyText: "没找到「完好」。能搜一句话、描述、场名、地点、人物、标签，也能搜状态（未写）与时间（第 42 天）。",
    others: [{worldId: "line-rewind", name: "重来的那一晚", count: 1}],
};

export const OUTLINE: OutlineData = {
    activeKey: "o:s-tower",
    rows: [
        {key: "og:1", kind: "group", h: 32, option: false, title: "第 1 到 2 天", meta: "7 拍"},
        {key: "o:s-dock", kind: "item", h: 44, title: "码头接船", meta: "旧码头 · 3 拍", scene: true, problems: 0, visible: false},
        {key: "o:s-tower", kind: "item", h: 44, title: "钟楼夜谈", meta: "钟楼 · 3 拍", scene: true, problems: 0, visible: true},
        {key: "o:b-salt", kind: "item", h: 44, title: "阿芜照旧在窗台上放一杯盐", meta: "未写", scene: false, visible: true},
        {key: "og:2", kind: "group", h: 32, option: false, title: "第 4 天以后", meta: "8 拍"},
        {key: "o:s-fire", kind: "item", h: 44, title: "档案馆起火", meta: "档案馆 · 3 拍 · 未写 1", scene: true, problems: 0, visible: false},
        {key: "o:s-letter", kind: "item", h: 44, title: "没有寄出的信", meta: "旧码头的雨棚下 · 3 拍 · 未写 3", scene: true, problems: 2, visible: false},
    ],
};

export const CHECKS: ChecksData = {
    activeKey: "time:0", position: "1 / 4", total: 2, listed: 2,
    rows: [
        {key: "time", kind: "group", h: 30, expanded: true, title: "时间打架", meta: "几条时间说法对不上", count: 1, counted: true},
        {
            key: "time:0", kind: "item", h: 126, title: "沈砚约陆停到旧码头见面、陆停承认那封信是他藏的", meta: "依据：第 9 天 · 第 8 天",
            lines: [{text: "沈砚约陆停到旧码头见面", time: "第 9 天"}, {text: "陆停承认那封信是他藏的", time: "第 8 天"}],
            actions: [{id: "move", label: "按时间挪先后", icon: "i-lucide-arrow-left-right"}, {id: "time:b-confess", label: "改「陆停承认…」的时间", icon: "i-lucide-clock"}],
        },
        {key: "dangling", kind: "group", h: 30, expanded: true, title: "写了没下文", meta: "已写的拍有前因、还没有后果", count: 1, counted: true},
        {key: "dangling:b-pass", kind: "item", h: 44, title: "巡警收走了沈砚的通行证", meta: "没归场", visited: true},
        {key: "unplaced", kind: "group", h: 30, expanded: false, title: "没排先后", meta: "还没定在哪两拍之间", count: 1, counted: false},
        {key: "rootless", kind: "group", h: 30, expanded: false, title: "没有起因", meta: "有后果、没有前因，也没标开端", count: 1, counted: false},
    ],
};

export const BEAT_PANEL: BeatPanel = {
    beatId: "b-confess", text: "陆停承认那封信是他藏的", scene: "没有寄出的信 · 旧码头的雨棚下", time: "第 8 天", timeConflict: true, look: "未写", told: "讲在第 4 章",
    tags: [{name: "旧情", hue: OLD}], people: ["沈砚", "陆停"], description: "他把信折成很小的一块，十二年来一直放在怀表后盖里。",
    problems: [{key: "time:0", label: "时间打架", hint: "几条时间说法对不上"}], opening: false, sceneTitle: "没有寄出的信",
    causes: [{beatId: "b-meet", text: "沈砚约陆停到旧码头见面", why: ""}, {beatId: "b-box", text: "两个孩子在堤上埋下一只铁盒", why: "信里问的就是那只铁盒"}],
    effects: [{beatId: "b-date", text: "信里写着下一次停钟的日子", why: ""}],
    forks: [], layerMode: "direct", layerDepth: 1, tree: [], chain: null, canMerge: false,
};
