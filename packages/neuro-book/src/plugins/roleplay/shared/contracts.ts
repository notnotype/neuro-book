/**
 * `nbook.roleplay` 的合同（docs/specs/roleplay/trial.md）：浏览器窗口调的远程服务、导入路由的地址与报告的形状。前后端共用，不引 Node。
 */

import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {Type} from "typebox";
import type {Static, TSchema} from "typebox";

import {REMOVED_GROUPS} from "@notnotype/nb-tavern-card";
import type {CardCapability, CardFailureCode, CardReport, CardSpec} from "@notnotype/nb-tavern-card";

import {TextSchema} from "nbook/shared/text";

import {CardAnswerSchema, CardBlockSchema, CardReportSchema} from "./card-client";
import {CheckSchema} from "./check";
import {PATTERN_MAX, REPLACE_MAX, RollSchema, RuleProblemSchema, RulesSchema, SAMPLE_MAX} from "./rules";
import {StateChangeSchema, StateTargetSchema, StateViewSchema} from "./state";

export const ROLEPLAY_PLUGIN = "nbook.roleplay";
export const ROLEPLAY_ROUTE_PREFIX = `/api/${ROLEPLAY_PLUGIN}`;

export const SAY_MAX = 8000;
export const NAME_MAX = 80;
export const PLAYER_NOTE_MAX = 2000;
/** 改写主持的一段与生成的一段都可能比发言长。 */
export const EDIT_MAX = 40_000;
/** 重来时带的一句要求。 */
export const HINT_MAX = 200;
/** 一次带来的走向至多这么多字：远程一条消息至多 1 MiB，中文一字三字节，另留设定与外壳的余量。更早的按页取。 */
export const VIEW_CHARS_MAX = 160_000;
export const VIEW_NODES_MAX = 120;
/** 采摘的原文合计至多这么多字：整理时一次全带给窗口。 */
export const PICK_CHARS_MAX = 160_000;
export const PICK_ROWS_MAX = 200;
export const CANDIDATES_MAX = 20;
/** 卡里一段文字至多这么长；人物、性格、场景发给主持时每项也至多带这么多。 */
export const CARD_FIELD_MAX = 30_000;
export const OPENINGS_MAX = 50;
export const CARD_TAGS_MAX = 20;
/** 一张卡的文字合计至多这么多字节：一条远程消息至多 1 MiB。 */
export const CARD_TEXT_BYTES = 900_000;
/** 设定比这还多的卡只改别的几项。 */
export const CARD_ENTRIES_MAX = 300;
/** 一批交给模型提炼设定的原文至多这么多字。 */
export const EXTRACT_CHARS_MAX = 60_000;

const strict = {additionalProperties: false} as const;
const Id = Type.String({minLength: 1, maxLength: 64});
const Name = Type.String({minLength: 1, maxLength: NAME_MAX, pattern: "\\S"});
const Nullable = <T extends TSchema>(schema: T) => Type.Union([schema, Type.Null()]);
const Empty = Type.Object({}, strict);

export const NodeKindSchema = Type.Union([Type.Literal("opening"), Type.Literal("user"), Type.Literal("director"), Type.Literal("host")]);
export type NodeKind = Static<typeof NodeKindSchema>;
export const LoreSwitchSchema = Type.Union([Type.Literal("on"), Type.Literal("off")]);
export const PlayerSchema = Type.Object({name: Name, description: Type.String({maxLength: PLAYER_NOTE_MAX})}, strict);
export type Player = Static<typeof PlayerSchema>;

const ZoneSchema = Type.Object({chars: Type.Integer(), tokens: Type.Integer()}, strict);
/** 一次请求四区各有多大；`tokens` 是粗估。 */
export const ZonesSchema = Type.Object({fixed: ZoneSchema, recap: ZoneSchema, history: ZoneSchema, tail: ZoneSchema}, strict);
export type Zones = Static<typeof ZonesSchema>;
export const TurnUsageSchema = Type.Object({
    /** 没有命中缓存的输入；命中与写入缓存的另计。 */
    input: Type.Number(),
    output: Type.Number(),
    cacheRead: Type.Number(),
    cacheWrite: Type.Number(),
    /** 请求中途断开时用量不全。 */
    complete: Type.Boolean(),
    /** 用的是第几份前情；0 是没有折过。 */
    epoch: Type.Integer({minimum: 0}),
    zones: ZonesSchema,
}, strict);
export type TurnUsage = Static<typeof TurnUsageSchema>;

/** 输入里命中缓存的份额（0 到 1）；没有用量时是 null。 */
export function hitRateOf(usage: Pick<TurnUsage, "input" | "cacheRead" | "cacheWrite">): number | null {
    const total = usage.input + usage.cacheRead + usage.cacheWrite;
    return total <= 0 ? null : usage.cacheRead / total;
}

const CardSummarySchema = Type.Object({
    id: Id,
    name: Type.String(),
    creator: Type.String(),
    tags: Type.Array(Type.String()),
    cover: Type.Boolean(),
    entries: Type.Integer(),
    openings: Type.Integer(),
    /** 第一段开场（没有时取人物说明）的头一句。 */
    excerpt: Type.String(),
    /** 导入时去掉的动态成分的处数。 */
    removed: Type.Integer(),
    importedAt: Type.Integer(),
}, strict);
export type CardSummary = Static<typeof CardSummarySchema>;

const GameSummarySchema = Type.Object({
    id: Id,
    cardId: Id,
    name: Type.String(),
    player: Type.String(),
    /** 当前走向上主持回复了几段。 */
    rounds: Type.Integer(),
    updatedAt: Type.Integer(),
    /** 当前走向末尾的一句，列表里给人认。 */
    excerpt: Type.String(),
    saves: Type.Integer(),
}, strict);
export type GameSummary = Static<typeof GameSummarySchema>;

const LibrarySchema = Type.Object({cards: Type.Array(CardSummarySchema), games: Type.Array(GameSummarySchema)}, strict);
export type Library = Static<typeof LibrarySchema>;

const CardDetailSchema = Type.Object({
    card: CardSummarySchema,
    description: Type.String(),
    scenario: Type.String(),
    creatorNotes: Type.String(),
    openings: Type.Array(Type.Object({title: Type.String(), text: Type.String()}, strict)),
}, strict);
export type CardDetail = Static<typeof CardDetailSchema>;

/** 旧卡的一段可能比 `CARD_FIELD_MAX` 长：照样读得出、存得回，只是不能再加长。 */
const CardProse = Type.String({maxLength: 200_000});
const CardEntryDraftSchema = Type.Object({
    /** 新加的一条是 null。 */
    id: Nullable(Type.String({minLength: 1, maxLength: 100})),
    name: Name,
    keys: Type.Array(Type.String({minLength: 1, maxLength: NAME_MAX, pattern: "\\S"}), {maxItems: 100}),
    constant: Type.Boolean(),
    enabled: Type.Boolean(),
    text: Type.String({minLength: 1, maxLength: 200_000, pattern: "\\S"}),
}, strict);
export type CardEntryDraft = Static<typeof CardEntryDraftSchema>;
/** 一张卡能改的文字：新建与编辑收的都是整份。 */
export const CardDraftSchema = Type.Object({
    name: Name,
    creator: Type.String({maxLength: NAME_MAX}),
    tags: Type.Array(Type.String({minLength: 1, maxLength: 24, pattern: "\\S"}), {maxItems: 50}),
    description: CardProse,
    personality: CardProse,
    scenario: CardProse,
    examples: CardProse,
    /** 第一段是缺省的开场，其余是备用开场。 */
    openings: Type.Array(Type.String({minLength: 1, maxLength: 200_000, pattern: "\\S"}), {maxItems: 1000}),
    /** 太多、不在这里改时是 null，存下时原样留着。 */
    entries: Nullable(Type.Array(CardEntryDraftSchema, {maxItems: CARD_ENTRIES_MAX})),
}, strict);
export type CardDraft = Static<typeof CardDraftSchema>;

const CleanedSchema = Type.Object({
    groups: Type.Array(Type.Object({group: Type.Unsafe<(typeof REMOVED_GROUPS)[number]>(Type.Union(REMOVED_GROUPS.map((group) => Type.Literal(group)))), count: Type.Integer(), samples: Type.Array(Type.String())}, strict)),
    /** 用不了、没有带进来的正则的名字。 */
    regexSkipped: Type.Array(Type.String()),
}, strict);
export type CardCleaned = Static<typeof CleanedSchema>;

const RolledCheckSchema = Type.Object({...CheckSchema.properties, roll: RollSchema}, strict);
export type RolledCheck = Static<typeof RolledCheckSchema>;

const StageNodeSchema = Type.Object({
    id: Id,
    parent: Nullable(Id),
    kind: NodeKindSchema,
    text: Type.String(),
    at: Type.Integer(),
    /** 停下时没写完的一段。 */
    partial: Type.Boolean(),
    /** 并列的几段：第几个（从 1 起）、共几个、前后各是哪一段。 */
    place: Type.Integer(),
    siblings: Type.Integer(),
    previous: Nullable(Id),
    next: Nullable(Id),
    picked: Type.Boolean(),
    /** 当时带上的设定的名字。 */
    lore: Type.Array(Type.String()),
    /** 主持的思考；没有是空串。 */
    thought: Type.String(),
    /** 这一段里掷的骰子。 */
    rolls: Type.Array(RollSchema),
    /** 用户的显示规则改过的样子；没有改是 null。存下的 `text` 不变。 */
    shown: Nullable(Type.String()),
    /** 照推演写的：重来时能选只换写法或重新推演。 */
    simulated: Type.Boolean(),
    /** 这一段里的检定与结果；玩家不该知道的不交出来。 */
    check: Nullable(RolledCheckSchema),
}, strict);
export type StageNode = Static<typeof StageNodeSchema>;

const LoreRowSchema = Type.Object({
    id: Type.String(),
    name: Type.String(),
    text: Type.String(),
    chars: Type.Integer(),
    /** `constant` 常驻、`pinned` 临时启用、`key` 触发到了、`dropped` 该带而超出上限、`idle` 没触发、`off` 临时停用、`project` 当前作品的设定。 */
    state: Type.Union([Type.Literal("constant"), Type.Literal("pinned"), Type.Literal("key"), Type.Literal("dropped"), Type.Literal("idle"), Type.Literal("off"), Type.Literal("project")]),
    /** 文字里出现了的触发词；没触发的给它的触发词，看得出怎么触发。 */
    words: Type.Array(Type.String()),
}, strict);
export type LoreRow = Static<typeof LoreRowSchema>;

const LoreViewSchema = Type.Object({
    chars: Type.Integer(),
    limit: Type.Integer(),
    rows: Type.Array(LoreRowSchema),
    /** 没触发的里没列出来的条数。 */
    more: Type.Integer(),
}, strict);
export type LoreView = Static<typeof LoreViewSchema>;

const SaveSchema = Type.Object({id: Id, name: Type.String(), node: Id, at: Type.Integer()}, strict);
export type SaveView = Static<typeof SaveSchema>;
const BranchSchema = Type.Object({node: Id, excerpt: Type.String(), rounds: Type.Integer(), at: Type.Integer(), current: Type.Boolean(), /** 在主持的第几段之后和当前走向分开；0 是一开始就不同。 */ forkedAfter: Type.Integer()}, strict);
export type BranchView = Static<typeof BranchSchema>;

const RunSchema = Type.Object({kind: Type.Union([Type.Literal("reply"), Type.Literal("retry"), Type.Literal("continue")]), text: Type.String(), /** 正在把更早的情节折成前情，还没开始写。 */ folding: Type.Boolean(), /** 正在推演，还没开始写。 */ simulating: Type.Boolean(), /** 这一轮照哪次检定写：骰子落定后先给玩家看，正文随后。 */ check: Nullable(RolledCheckSchema)}, strict);
export const RoundFailureSchema = Type.Object({code: Type.String(), detail: Type.String()}, strict);
export type RoundFailure = Static<typeof RoundFailureSchema>;

export const ModeSchema = Type.Union([Type.Literal("narrate"), Type.Literal("simulate")]);
export type Mode = Static<typeof ModeSchema>;

const GrantSchema = Type.Union([Type.Literal("draft"), Type.Literal("dice"), Type.Literal("vars"), Type.Literal("submit"), Type.Literal("generate"), Type.Literal("services")]);
/** 每项允许还是拒绝；没有写的是还没有决定。 */
export const GrantsSchema = Type.Partial(Type.Object({draft: Type.Boolean(), dice: Type.Boolean(), vars: Type.Boolean(), submit: Type.Boolean(), generate: Type.Boolean(), services: Type.Boolean()}, strict));
export type CardGrants = Static<typeof GrantsSchema>;
export const CardUsageSchema = Type.Object({calls: Type.Integer(), input: Type.Number(), output: Type.Number()}, strict);
export type CardUsage = Static<typeof CardUsageSchema>;
const CardAuditSchema = Type.Object({
    /** 一共挡下几次；`rows` 里同一件事合成一行，新近的在前。 */
    blocked: Type.Integer(),
    rows: Type.Array(Type.Object({at: Type.Integer(), action: Type.String(), reason: CardBlockSchema, times: Type.Integer()}, strict)),
}, strict);
export type CardAuditView = Static<typeof CardAuditSchema>;
const CardFrontendSchema = Type.Object({
    title: Type.String(),
    /** 卡要的、需要用户允许的能力。 */
    wants: Type.Array(GrantSchema),
    /** 能请模型写的几处，给用户看它们叫什么。 */
    slots: Type.Array(Type.String()),
    /** 用到了酒馆的接口；`compat` 是用户开了兼容。 */
    tavern: Type.Boolean(),
    compat: Type.Boolean(),
    on: Type.Boolean(),
    grants: GrantsSchema,
    audit: CardAuditSchema,
    /** 这一局里卡片界面额外请模型写了几次、用了多少。 */
    usage: CardUsageSchema,
}, strict);
export type CardFrontendView = Static<typeof CardFrontendSchema>;

const GameViewSchema = Type.Object({
    id: Id,
    name: Type.String(),
    card: CardSummarySchema,
    player: PlayerSchema,
    /** 当前走向靠后的一段连续的；`earlier` 是前面还有几段没带来。 */
    nodes: Type.Array(StageNodeSchema),
    earlier: Type.Integer(),
    head: Nullable(Id),
    /** 当前位置之前主持回复了几段。 */
    rounds: Type.Integer(),
    /** 各条走向的末尾；停在半路时没有一条是 `current`，选回去就能接着演。 */
    branches: Type.Array(BranchSchema),
    saves: Type.Array(SaveSchema),
    picks: Type.Integer(),
    /** 采摘的段，按发生的先后；至多列 `PICK_ROWS_MAX` 段。 */
    picked: Type.Array(Type.Object({node: Id, kind: NodeKindSchema, excerpt: Type.String()}, strict)),
    state: StateViewSchema,
    lore: LoreViewSchema,
    /** 带上哪部作品的设定（项目 id）；没开是 null。 */
    project: Nullable(Type.String()),
    run: Nullable(RunSchema),
    /** `narrate` 先写正文、事后记账；`simulate` 先推演、掷完检定再写。 */
    mode: ModeSchema,
    /** 停在这次检定上，等玩家掷。 */
    check: Nullable(CheckSchema),
    /** 上一轮没有成功的原因；下一轮开始时清掉，不存盘。 */
    failure: Nullable(RoundFailureSchema),
    rules: RulesSchema,
    /** 别的插件带来的清洗规则包；关掉的在 `rules.offPacks` 里。 */
    packs: Type.Array(Type.Object({id: Type.String(), title: TextSchema, rules: Type.Integer()}, strict)),
    /** 可以选的规则包，与这一局在用的（插件停了也还在）。 */
    rulesets: Type.Array(Type.Object({id: Type.String(), title: TextSchema, description: TextSchema}, strict)),
    ruleset: Nullable(Type.Object({id: Type.String(), title: TextSchema}, strict)),
    model: Type.Object({name: Nullable(Type.String()), problem: Nullable(Type.String())}, strict),
    /** 卡带来的网页；没有是 null。 */
    frontend: Nullable(CardFrontendSchema),
    cache: Type.Object({
        /** 当前走向上最近一次回复的用量。 */
        last: Nullable(TurnUsageSchema),
        /** 当前走向上全部回复合起来的命中份额。 */
        average: Nullable(Type.Number()),
        /** 前情收了几段、是不是没摘成。 */
        epoch: Type.Object({id: Type.Integer(), folded: Type.Integer(), degraded: Type.Boolean()}, strict),
    }, strict),
}, strict);
export type GameView = Static<typeof GameViewSchema>;

const PickSchema = Type.Object({node: Id, kind: NodeKindSchema, speaker: Type.String(), text: Type.String()}, strict);
export type PickView = Static<typeof PickSchema>;

const CandidateSchema = Type.Object({name: Type.String(), kind: Type.String(), text: Type.String()}, strict);
export type Candidate = Static<typeof CandidateSchema>;

const RuleTrialSchema = Type.Object({text: Type.String(), hits: Type.Integer(), problem: Nullable(RuleProblemSchema)}, strict);
export type RuleTrial = Static<typeof RuleTrialSchema>;

const NotFound = Type.Object({what: Type.Union([Type.Literal("card"), Type.Literal("game"), Type.Literal("node"), Type.Literal("save"), Type.Literal("ruleset")])}, strict);
const errors = {
    "not-found": NotFound,
    "write-failed": Type.Object({detail: Type.String()}, strict),
} as const;
const roundErrors = {...errors, "busy": Empty, "model-unavailable": Type.Object({code: Type.String()}, strict)} as const;

const read = <I extends TSchema, O extends TSchema>(input: I, output: O) => ({input, output, effect: "read", errors} as const);
const write = <I extends TSchema, O extends TSchema>(input: I, output: O) => ({input, output, effect: "write", errors} as const);
const round = <I extends TSchema, O extends TSchema>(input: I, output: O) => ({input, output, effect: "write", errors: roundErrors} as const);
const At = Type.Object({game: Id, node: Id}, strict);

/** 只给浏览器窗口：卡与局的文字不可信，不经它交给 Agent、Bot 或别的插件。 */
export const roleplayContract = defineRemoteService({
    id: "nbook.roleplay/stage",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        library: read(Empty, LibrarySchema),
        card: read(Type.Object({card: Id}, strict), CardDetailSchema),
        /** 一张卡的全部文字，给编辑用；太大时是 `limit-exceeded`。 */
        cardText: {input: Type.Object({card: Id}, strict), output: CardDraftSchema, effect: "read", errors: {...errors, "limit-exceeded": Empty}},
        createCard: write(Type.Object({draft: CardDraftSchema}, strict), Type.Object({card: Id}, strict)),
        /** 换掉这张卡的文字：已有的局从下一轮起用新的，演过的段与开场不变。 */
        updateCard: write(Type.Object({card: Id, draft: CardDraftSchema}, strict), Empty),
        /** 导入时去掉了什么：从留着的原文件重新检查得出。 */
        cardCleaned: read(Type.Object({card: Id}, strict), CleanedSchema),
        /** 确认导入：`token` 是导入路由交回的暂存号。 */
        confirmImport: {input: Type.Object({token: Id}, strict), output: Type.Object({card: Id}, strict), effect: "write", errors: {...errors, "import-expired": Empty}},
        discardImport: write(Type.Object({token: Id}, strict), Empty),
        deleteCard: round(Type.Object({card: Id}, strict), Empty),
        start: write(Type.Object({card: Id, opening: Nullable(Type.Integer({minimum: 0})), name: Name, player: PlayerSchema}, strict), Type.Object({game: Id}, strict)),
        renameGame: write(Type.Object({game: Id, name: Name}, strict), Empty),
        deleteGame: round(Type.Object({game: Id}, strict), Empty),
        /** `before` 给了就取它之前的一页（只有 `nodes`、`earlier` 换成那一页的）。 */
        game: read(Type.Object({game: Id, before: Type.Optional(Id)}, strict), GameViewSchema),
        say: round(Type.Object({game: Id, as: Type.Union([Type.Literal("user"), Type.Literal("director")]), text: Type.String({minLength: 1, maxLength: SAY_MAX, pattern: "\\S"})}, strict), Empty),
        /** 从当前位置接着演：末尾是发言时补上主持的回复，末尾是主持时再写一段。 */
        proceed: round(Type.Object({game: Id}, strict), Empty),
        /** `hint` 是只给这一次的要求，不留在局里。照推演写的一段缺省 `restyle`：同一份推演、同样的点数；`resimulate` 重新推演。 */
        retry: round(Type.Object({game: Id, node: Id, hint: Type.Optional(Type.String({maxLength: HINT_MAX})), mode: Type.Optional(Type.Union([Type.Literal("restyle"), Type.Literal("resimulate")]))}, strict), Empty),
        /** 掷推演要的检定，接着写正文；没有在等的是 `not-found`。 */
        rollCheck: round(Type.Object({game: Id}, strict), Empty),
        /** 放下这次检定，不往下写。 */
        skipCheck: {input: Type.Object({game: Id}, strict), output: Empty, effect: "write", errors: {...errors, "busy": Empty}},
        setMode: {input: Type.Object({game: Id, mode: ModeSchema}, strict), output: Empty, effect: "write", errors: {...errors, "busy": Empty}},
        rewrite: round(Type.Object({game: Id, node: Id, text: Type.String({minLength: 1, maxLength: EDIT_MAX, pattern: "\\S"})}, strict), Empty),
        /** 切到并列的一段：回到那一支上次演到的地方。 */
        turnTo: round(At, Empty),
        /** 停在这一段本身：分叉与读档。 */
        goTo: round(At, Empty),
        stop: write(Type.Object({game: Id}, strict), Empty),
        save: write(Type.Object({game: Id, name: Name}, strict), Empty),
        renameSave: write(Type.Object({game: Id, save: Id, name: Name}, strict), Empty),
        deleteSave: write(Type.Object({game: Id, save: Id}, strict), Empty),
        pick: {input: Type.Object({game: Id, node: Id, picked: Type.Boolean()}, strict), output: Empty, effect: "write", errors: {...errors, "picks-full": Empty}},
        picks: read(Type.Object({game: Id}, strict), Type.Array(PickSchema)),
        clearPicks: write(Type.Object({game: Id}, strict), Empty),
        /** `state` 为 null 时回到按触发词。 */
        switchLore: write(Type.Object({game: Id, entry: Type.String({minLength: 1, maxLength: 200}), state: Nullable(LoreSwitchSchema)}, strict), Empty),
        useProject: write(Type.Object({game: Id, project: Nullable(Type.String({minLength: 1, maxLength: 200}))}, strict), Empty),
        /** 换掉这一局的整份规则；有一条自写的规则用不了时整份不收。 */
        setRules: {input: Type.Object({game: Id, rules: RulesSchema}, strict), output: Empty, effect: "write", errors: {...errors, "bad-rule": Type.Object({rule: Type.String(), problem: RuleProblemSchema}, strict)}},
        /** 换规则包；`null` 是不用。正在生成时是 `busy`。 */
        setRuleset: {input: Type.Object({game: Id, ruleset: Nullable(Type.String({minLength: 1, maxLength: 200}))}, strict), output: Empty, effect: "write", errors: {...errors, "busy": Empty}},
        /** 改当前这一段的一项状态；数值超出精确范围是 `bad-value`。 */
        editState: {input: Type.Object({game: Id, change: StateChangeSchema}, strict), output: Empty, effect: "write", errors: {...errors, "busy": Empty, "bad-value": Empty}},
        /** 去掉这一段给某一项带来的变化，回到这一段之前的样子。 */
        revertState: {input: Type.Object({game: Id, target: StateTargetSchema}, strict), output: Empty, effect: "write", errors: {...errors, "busy": Empty}},
        /** 重新记当前这一段的状态；在后台做，结果经 `changed` 看到。 */
        resettle: {input: Type.Object({game: Id}, strict), output: Empty, effect: "write", errors: {...errors, "busy": Empty}},
        setAutoState: write(Type.Object({game: Id, on: Type.Boolean()}, strict), Empty),
        /** 开关卡带来的网页、它的能力与酒馆接口的兼容；只改给出的几项。 */
        setFrontend: write(Type.Object({game: Id, on: Type.Optional(Type.Boolean()), compat: Type.Optional(Type.Boolean()), grants: Type.Optional(GrantsSchema)}, strict), Empty),
        /** 卡片要做的一件事：服务端判。被挡下是正常的回答，不是失败。`gesture` 由窗口从沙箱的外框问来。 */
        cardCall: write(Type.Object({game: Id, method: Type.String({maxLength: 80}), params: Type.Unknown(), gesture: Type.Boolean()}, strict), CardAnswerSchema),
        /** 沙箱自己挡下的事。 */
        cardReport: write(Type.Object({game: Id, items: Type.Array(CardReportSchema, {maxItems: 20})}, strict), Empty),
        /** 拿一段样文试一条规则：不存、不碰局。 */
        tryRule: read(Type.Object({pattern: Type.String({maxLength: PATTERN_MAX}), replace: Type.String({maxLength: REPLACE_MAX}), ignoreCase: Type.Boolean(), sample: Type.String({maxLength: SAMPLE_MAX})}, strict), RuleTrialSchema),
        /** 请模型从这几段里提出设定候选（输出 15）；只交回候选，不写任何东西。 */
        extract: {
            input: Type.Object({game: Id, nodes: Type.Array(Id, {minItems: 1, maxItems: 200})}, strict),
            output: Type.Array(CandidateSchema),
            effect: "write",
            errors: {...roundErrors, "round-failed": RoundFailureSchema},
        },
    },
    events: {
        /** 卡库或某一局变了：窗口据此重取。`game` 为 null 时只有卡库变了。 */
        changed: {filter: Empty, payload: Type.Object({game: Nullable(Id)}, strict)},
        /** 正在生成的整段文字（不是增量：漏一条也不会错）。 */
        streaming: {filter: Type.Object({game: Id}, strict), payload: Type.Object({text: Type.String()}, strict)},
    },
});

/** 导入路由的回答：还没有存任何东西。 */
export interface ImportPreview {
    readonly token: string;
    readonly fileName: string;
    readonly spec: CardSpec;
    readonly cover: boolean;
    readonly name: string;
    readonly creator: string;
    readonly version: string;
    readonly tags: readonly string[];
    /** 会带来的各段文字的字数。 */
    readonly chars: Readonly<Record<"description" | "personality" | "scenario" | "examples" | "instructions", number>>;
    readonly openings: readonly {readonly title: string; readonly excerpt: string}[];
    readonly entries: number;
    readonly entryNames: readonly string[];
    /** 从变量脚本的声明转成的规则变量。 */
    readonly variables: readonly {readonly label: string; readonly initial: string}[];
    /** 卡带来的网页要用哪些能力、去掉了什么；没有网页是 null。 */
    readonly frontend: CardFrontendPreview | null;
    /** 带进“我的规则”的正则的名字。 */
    readonly regexRules: readonly string[];
    readonly report: CardReport;
}
export interface CardFrontendPreview {
    readonly title: string;
    readonly capabilities: readonly CardCapability[];
    readonly stCompatDetected: boolean;
    readonly strippedLinks: number;
    readonly strippedScripts: number;
    readonly remoteInScripts: number;
    readonly assets: number;
}

export type ImportFailureCode = CardFailureCode | "too-large" | "busy" | "cross-site" | "timeout" | "unavailable";
export type ImportAnswer = {readonly ok: true; readonly preview: ImportPreview} | {readonly ok: false; readonly code: ImportFailureCode; readonly detail: string};

/** 沙箱要的整页；太大，不走一条至多 1 MiB 的远程消息。 */
export const frontendUrl = (card: string): string => `${ROLEPLAY_ROUTE_PREFIX}/frontend/${encodeURIComponent(card)}`;
export const coverUrl = (card: string): string => `${ROLEPLAY_ROUTE_PREFIX}/cover/${encodeURIComponent(card)}`;
