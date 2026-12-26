/** 扮演场景用的样本：文字全部自造。 */

import type {CardCleaned, CardDraft, CardFrontendView, CardSummary, GameSummary, GameView, ImportPreview, Library, LoreRow, PickView, StageNode} from "nbook/plugins/roleplay/shared/contracts";
import type {Check} from "nbook/plugins/roleplay/shared/check";
import type {Roll, Rules} from "nbook/plugins/roleplay/shared/rules";
import type {FieldView, SecretView, StateView, VarView} from "nbook/plugins/roleplay/shared/state";

const card = (id: string, name: string, creator: string, tags: string[], openings: number, entries: number, excerpt: string, removed = 0): CardSummary => ({id, name, creator, tags, cover: false, entries, openings, excerpt, removed, importedAt: 1});

export const CARDS: CardSummary[] = [
    card("c-tide", "雾港守灯人", "半盏", ["轻悬疑", "海港"], 3, 6, "雾从堤外漫上来的时候，灯塔的门是虚掩着的。沈砚没有抬头，只把第二只茶杯推到桌子对面。", 4),
    card("c-inn", "山寺借宿", "竹里", ["志怪"], 1, 2, "雪落得没有声音，廊下那盏纸灯笼却自己转了半圈。"),
    card("c-tram", "末班电车", "", ["现代", "轻悬疑"], 2, 0, "车厢里只剩你和一位抱着鱼缸的老人。"),
];
export const GAMES: GameSummary[] = [
    {id: "g-1", cardId: "c-tide", name: "雨夜登岸", player: "林砚", rounds: 3, updatedAt: 3, excerpt: "灯灭了一瞬，又亮起来。", saves: 1},
    {id: "g-2", cardId: "c-tide", name: "第 2 局", player: "旅人", rounds: 1, updatedAt: 2, excerpt: "你来得比信上说的早。", saves: 0},
];
export const LIBRARY: Library = {cards: CARDS, games: GAMES};

const node = (id: string, kind: StageNode["kind"], text: string, extra: Partial<StageNode> = {}): StageNode => ({id, parent: `before-${id}`, kind, text, at: 1, partial: false, place: 1, siblings: 1, previous: null, next: null, picked: false, lore: [], thought: "", rolls: [], shown: null, simulated: false, check: null, ...extra});
export const OPENING = node("n-1", "opening", "雾从堤外漫上来的时候，灯塔的门是虚掩着的。\n\n沈砚没有抬头，只把第二只茶杯推到桌子对面。“你来得比信上说的早。”");
export const SAID = node("n-2", "user", "我把滴水的油纸伞倚在门边，没有坐下。“信是谁寄的？”");
export const DIRECTED = node("n-3", "director", "让灯在这一段里灭一次，先别解释原因。");
export const REPLY = node("n-4", "host", "灯灭了一瞬，又亮起来。\n\n*他数过，这是今晚的第三次。*\n\n沈砚的手停在茶壶上，像在听堤外的什么。“寄信的人，去年冬天就不在雾港了。”", {place: 2, siblings: 3, previous: "n-4a", next: "n-4c", picked: true, lore: ["雾港灯塔"]});

const lore = (id: string, name: string, state: LoreRow["state"], text: string, words: string[] = []): LoreRow => ({id, name, text, chars: text.length, state, words});
export const LORE: LoreRow[] = [
    lore("l-1", "雾港", "constant", "北岸的旧港，一年有两百天起雾，船只靠灯塔的钟声认路。"),
    lore("l-2", "雾港灯塔", "key", "塔上的灯每夜会灭三次，守灯人从不向外人解释。", ["灯塔", "灯"]),
    lore("l-3", "寄信人", "pinned", "去年冬天离港的测绘员，留下一箱没寄出的信。", ["信"]),
    lore("l-4", "堤外沉船", "dropped", "退潮时能看见三根桅杆。", ["堤外"]),
    lore("l-5", "旧历铺", "idle", "只卖去年的日历。", ["日历", "旧历"]),
    lore("l-6", "盐税", "off", "港口的旧税。", ["税"]),
];

export const CACHE: GameView["cache"] = {
    last: {input: 940, output: 412, cacheRead: 6480, cacheWrite: 0, complete: true, epoch: 1, zones: {fixed: {chars: 3900, tokens: 3710}, recap: {chars: 820, tokens: 790}, history: {chars: 2300, tokens: 2180}, tail: {chars: 760, tokens: 740}}},
    average: 0.81,
    epoch: {id: 1, folded: 24, degraded: false},
};

export const RULES: Rules = {
    off: ["dice"],
    aliases: [{from: "旅者", to: "林砚"}],
    custom: [
        {id: "r-1", name: "统一省略号", pattern: "\\.{3,}|。{3,}", replace: "……", ignoreCase: false, stage: "reply", on: true},
        {id: "r-2", name: "时间不显示秒", pattern: "(\\d{2}:\\d{2}):\\d{2}", replace: "$1", ignoreCase: false, stage: "display", on: false},
    ],
};
/** 一段里各种文字都有：思考、对白、动作、播报、剧透。 */
export const RICH = node("n-5", "host", "【钟声：第七下】\n\n灯塔的灯又暗了一截。*他把手笼在灯芯旁边。*\n\n“堤外那条船，”沈砚说，“不是来接人的。”\n\n他压低了声音：||船上的人去年就写好了自己的讣告。||", {place: 2, siblings: 3, previous: "n-5a", next: "n-5c", thought: "玩家在追问船。先不揭底，让灯再暗一次。\n剧透放在遮罩里。"});
export const ROLLED = node("n-6", "user", "我顺着石阶往上摸。((节奏慢一点)) /r 2d6+3", {rolls: [{text: "2d6+3", dice: [4, 5], bonus: 3, total: 12}]});

const field = (key: string, group: FieldView["group"], value: FieldView["value"], extra: Partial<FieldView> = {}): FieldView => ({key, group, value, max: null, was: null, ...extra});
const variable = (key: string, extra: Partial<VarView>): VarView => ({key, label: key, type: "number", display: "counter", value: 0, was: null, min: null, max: null, options: [], ...extra});
export const VARS: VarView[] = [
    variable("生命", {display: "gauge", value: 14, was: 20, min: 0, max: 20}),
    variable("体力", {display: "gauge", value: 8, min: 0, max: 10}),
    variable("灵感", {value: 1, was: 0, min: 0, max: 5}),
    variable("沈砚.信任", {label: "沈砚 · 信任", type: "enum", display: "tag", value: "观望", options: ["戒备", "观望", "信任"]}),
    variable("灯还亮着", {type: "boolean", display: "tag", value: false, was: true}),
    variable("线索", {type: "string", display: "text", value: "信封里只有一张空白的潮汐表"}),
    variable("伤势", {type: "derived", display: "tag", value: "带伤", was: "无伤"}),
];
export const SECRETS: SecretView[] = [
    {title: "信是谁写的", text: "写信的人就是沈砚自己，邮戳是他在旧历铺补盖的。", level: "secret", changed: true, people: [{who: "沈砚", state: "knows", belief: "", was: null}, {who: "林砚", state: "believes_false", belief: "信是去年冬天离港的测绘员寄的", was: "unaware"}, {who: "送信的孩子", state: "unaware", belief: "", was: null}]},
    {title: "沉船那一夜", text: "沈砚灭了灯，船才撞上堤外的礁石。", level: "topSecret", changed: false, people: [{who: "沈砚", state: "knows", belief: "", was: null}, {who: "林砚", state: "unaware", belief: "", was: null}, {who: "送信的孩子", state: "unaware", belief: "", was: null}]},
];
export const CHECK: Check = {label: "撬开灯室的旧锁", who: "林砚", expr: "2d20kh1+2>=15", stakes: "成了门悄悄开；不成，锁芯的响动会传到楼下。", visibility: "public"};
export const CHECKED = {...CHECK, roll: {text: CHECK.expr, dice: [7, 16], dropped: [0], bonus: 2, total: 18, outcome: "success", id: "r", hash: "h"} satisfies Roll};

export const STATE: StateView = {
    scene: {time: {value: "入夜，钟响第七下", was: "傍晚"}, place: {value: "旧灯塔二层", was: null}, mood: {value: "雾压得很低", was: ""}},
    cast: [
        {who: "林砚", present: true, moved: false, fields: [field("生命", "vital", 8, {max: 10, was: 10}), field("体力", "vital", 5, {max: 10}), field("银元", "number", 12.5), field("空信封", "item", 1, {was: ""}), field("火柴", "item", null, {was: 1})]},
        {who: "沈砚", present: true, moved: false, fields: [field("对你的态度", "relation", "戒备松了一点", {was: "戒备"}), field("左手", "text", "旧烫伤")]},
        {who: "送信的孩子", present: false, moved: true, fields: []},
    ],
    vars: VARS,
    secrets: SECRETS,
    status: "ready", code: "", canSettle: true, auto: true,
};
export const NO_STATE: StateView = {scene: {time: {value: "", was: null}, place: {value: "", was: null}, mood: {value: "", was: null}}, cast: [], vars: [], secrets: [], status: "idle", code: "", canSettle: true, auto: true};

export const GAME: GameView = {
    id: "g-1", name: "雨夜登岸", card: CARDS[0]!, player: {name: "林砚", description: "刚到港口的记者"},
    nodes: [OPENING, SAID, DIRECTED, REPLY], earlier: 0, head: "n-4", rounds: 1,
    branches: [{node: "n-4", excerpt: "灯灭了一瞬，又亮起来。", rounds: 3, at: 3, current: true, forkedAfter: 3}, {node: "n-4a", excerpt: "他终于抬起头。", rounds: 3, at: 2, current: false, forkedAfter: 2}],
    saves: [{id: "s-1", name: "登岸之前", node: "n-1", at: 1}, {id: "s-2", name: "第一次灭灯，名字写得特别长的一个存档看看会不会截断", node: "n-4", at: 2}],
    picks: 2, picked: [{node: "n-3", kind: "director", excerpt: DIRECTED.text}, {node: "n-4", kind: "host", excerpt: "灯灭了一瞬，又亮起来。"}], state: STATE, lore: {chars: 1240, limit: 8000, rows: LORE, more: 3}, project: null, run: null, mode: "narrate", check: null, failure: null, model: {name: "p/m", problem: null},
    cache: CACHE, rules: RULES, frontend: null,
    packs: [{id: "acme.punctuation.quotes", title: "统一引号", rules: 4}], ruleset: null,
    rulesets: [{id: "nbook.roleplay.d20", title: "通用二十面骰", description: "生命、体力与灵感，1d20 对难度"}, {id: "nbook.roleplay.investigator", title: "调查员", description: "生命、理智与线索，百分骰往低里掷"}],
};

export const CARD_FRONTEND: CardFrontendView = {
    title: "守灯人的案头", wants: ["draft", "dice", "vars", "submit", "generate"], slots: ["占一句"], tavern: false, compat: false, on: true,
    grants: {draft: true, dice: true, vars: true, submit: false, generate: false},
    audit: {blocked: 0, rows: []}, usage: {calls: 0, input: 0, output: 0},
};
export const CARD_AUDIT: CardFrontendView["audit"] = {blocked: 13, rows: [
    {at: Date.UTC(2026, 11, 24, 20, 14), action: "generateScoped", reason: "quota", times: 8},
    {at: Date.UTC(2026, 11, 24, 20, 13), action: "connect-src https://evil.example/steal?x=1", reason: "network", times: 3},
    {at: Date.UTC(2026, 11, 24, 20, 12), action: "window.parent.document", reason: "host", times: 1},
    {at: Date.UTC(2026, 11, 24, 20, 11), action: "submitAction", reason: "gesture", times: 1},
]};
export const PREVIEW: ImportPreview = {
    token: "t", fileName: "雾港守灯人.png", spec: "v3", cover: true, name: "雾港守灯人", creator: "半盏", version: "1.2", tags: ["轻悬疑", "海港"],
    chars: {description: 1840, personality: 220, scenario: 160, examples: 640, instructions: 380},
    openings: [{title: "雨夜登岸", excerpt: "雾从堤外漫上来的时候"}, {title: "", excerpt: "钟响到第七下"}, {title: "", excerpt: "信封是空的"}],
    entries: 6, entryNames: ["雾港", "雾港灯塔", "寄信人", "堤外沉船", "旧历铺", "盐税"],
    variables: [],
    frontend: null,
    regexRules: ["统一省略号"],
    report: {
        verdict: "light",
        removed: [{group: "variables", count: 3, samples: ["{{setvar::好感::3}}"]}, {group: "markup", count: 1, samples: ["<div class=\"hud\">"]}, {group: "scripts", count: 1, samples: ["<script>"]}],
        sample: {removed: "<script>renderStatusBar({affection: 12});</script>{{setvar::好感::3}}", kept: "沈砚没有抬头，只把第二只茶杯推到桌子对面。"},
        emptyOpenings: 1, emptyEntries: 0, disabledEntries: 1, regexEntries: ["盐税"], regexSkipped: [], unknownMacros: [], unknownFields: ["hud_theme"], constantChars: 620, totalChars: 4200,
    },
} as ImportPreview;

export const DRAFT: CardDraft = {
    name: "雾港守灯人", creator: "半盏", tags: ["轻悬疑", "海港"], description: "沈砚，三十出头，守着雾港北堤的灯塔。左手缺了半截小指，倒茶总多摆一只杯子。", personality: "话少，不撒谎，只会不说。", scenario: "雾季的头一个雨夜。", examples: "",
    openings: [OPENING.text, "钟响到第七下，堤上的人都停住了脚。"],
    entries: [
        {id: "l-1", name: "雾港", keys: [], constant: true, enabled: true, text: "北岸的旧港，一年有两百天起雾，船只靠灯塔的钟声认路。"},
        {id: "l-2", name: "雾港灯塔", keys: ["灯塔", "灯"], constant: false, enabled: true, text: "塔上的灯每夜会灭三次，守灯人从不向外人解释。"},
        {id: "l-6", name: "盐税", keys: ["税"], constant: false, enabled: false, text: "港口的旧税。"},
    ],
};
export const CLEANED: CardCleaned = {
    groups: [{group: "scripts", count: 1, samples: ["<script>renderStatusBar({affection: 12});</script>"]}, {group: "variables", count: 3, samples: ["{{setvar::好感::3}}", "{{getvar::好感}}"]}],
    regexSkipped: ["只改提示词的一条"],
};

export const PICKS: PickView[] = [
    {node: "n-1", kind: "opening", speaker: "雾港守灯人", text: OPENING.text},
    {node: "n-3", kind: "director", speaker: "", text: DIRECTED.text},
    {node: "n-4", kind: "host", speaker: "雾港守灯人", text: REPLY.text},
];
export const CANDIDATES = [
    {name: "雾港灯塔", kind: "地点", text: "北岸灯塔，每夜灭灯三次。守灯人沈砚不向外人解释原因。"},
    {name: "沈砚", kind: "人物", text: "雾港的守灯人，习惯多备一只茶杯。"},
];
export const DETAIL = {card: CARDS[0]!, description: "", scenario: "", creatorNotes: "", openings: [{title: "雨夜登岸", text: OPENING.text}, {title: "", text: "钟响到第七下，堤上的人都停住了脚。"}, {title: "", text: "信封是空的，邮戳却是明天的日期。"}]};
