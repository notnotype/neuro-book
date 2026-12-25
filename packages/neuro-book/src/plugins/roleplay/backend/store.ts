/**
 * 卡库与局的存盘（docs/specs/roleplay/trial.md 的“副作用与数据”）：状态根的 `roleplay/` 下，`cards/<id>/card.json` 与原文件
 * `source.png`/`source.json`、带来的网页 `frontend.html`，`games/<id>.json`。第一次用到时全部读进内存，之后内存里的是真相，每次改动先写盘再换内存。
 *
 * 不放进 `user://`：那里 Agent 与 Bot 的文件工具读得到，而卡与局的文字不可信。状态根由一个服务端进程认领，所以不用跨进程锁。
 */

import {randomUUID} from "node:crypto";
import {mkdir, open, readdir, readFile, rename, rm} from "node:fs/promises";
import {dirname, join} from "node:path";

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import {CARD_CAPABILITIES} from "@notnotype/nb-tavern-card";
import type {CardFrontendManifest, TavernCard} from "@notnotype/nb-tavern-card";

import {CardUsageSchema, GrantsSchema, LoreSwitchSchema, NodeKindSchema, PlayerSchema, TurnUsageSchema} from "../shared/contracts";
import {OutcomeSchema, RollSchema, RulesSchema, RuleStageSchema, VisibilitySchema} from "../shared/rules";
import {StateChangeSchema} from "../shared/state";
import {VarDefSchema, VarSpecSchema, VARS_MAX} from "../shared/vars";
import {SimSchema} from "./simulate";
import {TextSchema} from "nbook/shared/text";

const FORMAT = 1;
const FRONTEND_FILE = "frontend.html";
const Text = Type.String();

/** 重来的是哪一段、带了什么要求、换写法还是重新推演。 */
export const RetryModeSchema = Type.Union([Type.Literal("restyle"), Type.Literal("resimulate")]);
export type RetryMode = Static<typeof RetryModeSchema>;
const AgainSchema = Type.Object({node: Text, hint: Text, mode: Type.Optional(RetryModeSchema)});
export type Again = Static<typeof AgainSchema>;

const NodeSchema = Type.Object({
    id: Text,
    parent: Type.Union([Text, Type.Null()]),
    kind: NodeKindSchema,
    text: Text,
    at: Type.Integer(),
    partial: Type.Optional(Type.Boolean()),
    lore: Type.Optional(Type.Array(Text)),
    /** 生成这一段的那次请求用了多少。 */
    usage: Type.Optional(TurnUsageSchema),
    /** 主持的原文，与 `text` 一样时不存；卡里的开场总有，还没往下演时换规则从它重新清洗。 */
    rawText: Type.Optional(Text),
    /** 主持的思考，从正文里拿出来的或模型另给的。不发给主持。 */
    thought: Type.Optional(Text),
    /** 说出这句话那一刻清洗过的样子：发给主持的一直是它，以后改规则不改写历史。 */
    input: Type.Optional(Type.Object({text: Text, asides: Type.Array(Text), rolls: Type.Array(RollSchema)})),
    /** 这一版带来的状态变化，各版各存各的；用户从它往下演时才认进 `settled`。 */
    pendingState: Type.Optional(Type.Object({status: Type.Union([Type.Literal("ready"), Type.Literal("failed"), /** 还没记过，只有卡片改的。 */ Type.Literal("idle")]), changes: Type.Array(StateChangeSchema), /** 卡片界面在这一段上改的变量；重记时留着。 */ card: Type.Optional(Type.Array(StateChangeSchema)), code: Type.Optional(Text), at: Type.Integer(), /** 只有推演定下的，检定带来的还没补记。 */ more: Type.Optional(Type.Boolean())})),
    /** 推演优先时，这一段照哪份推演写的；换写法照用它。 */
    sim: Type.Optional(SimSchema),
    /** 认下的状态变化；有这一项（哪怕是空的）就是已经从它往下演过。 */
    settled: Type.Optional(Type.Array(StateChangeSchema)),
    /** 在一段已经认过的后面分叉时，用户在分叉处改的几项：只算在这条走向上。 */
    carry: Type.Optional(Type.Array(StateChangeSchema)),
});
export type GameNode = Static<typeof NodeSchema>;

const EpochSchema = Type.Object({
    id: Type.Integer({minimum: 1}),
    /** 收到这一段为止（含）。 */
    upTo: Text,
    text: Text,
    /** 摘要请求没成，用各段的头一句代替的。 */
    degraded: Type.Optional(Type.Boolean()),
    at: Type.Integer(),
});
export type Epoch = Static<typeof EpochSchema>;

const SupplySchema = Type.Array(Type.Object({id: Text, text: Text}));
/** 选用的规则包，整份抄下来：插件停了、换了版本，这一局照旧。 */
const RulesetCopySchema = Type.Object({id: Text, title: TextSchema, dice: Text, guidance: Text, spec: VarSpecSchema});
export type RulesetCopy = Static<typeof RulesetCopySchema>;

const RollRecordSchema = Type.Object({
    rollId: Text, gameId: Text, seq: Type.Integer({minimum: 1}), rollerId: Text, expr: Text, rawDice: Type.Array(Type.Integer()), dropped: Type.Array(Type.Integer()), bonus: Type.Integer(), total: Type.Integer(),
    against: Type.Union([Type.Integer(), Type.Null()]), outcome: Type.Union([OutcomeSchema, Type.Null()]), visibility: VisibilitySchema, timestamp: Type.Integer(), hash: Text,
});
export type RollRecord = Static<typeof RollRecordSchema>;

const GameSchema = Type.Object({
    version: Type.Literal(FORMAT),
    id: Text,
    cardId: Text,
    name: Text,
    player: PlayerSchema,
    createdAt: Type.Integer(),
    updatedAt: Type.Integer(),
    /** 按生成的先后；父一定在子前面。 */
    nodes: Type.Array(NodeSchema),
    head: Type.Union([Text, Type.Null()]),
    switches: Type.Record(Text, LoreSwitchSchema),
    saves: Type.Array(Type.Object({id: Text, name: Text, node: Text, at: Type.Integer()})),
    picks: Type.Array(Text),
    project: Type.Union([Text, Type.Null()]),
    // 下面几项是后加的：没有它们的局照样读，格式版本不变。
    epochs: Type.Optional(Type.Array(EpochSchema)),
    rules: Type.Optional(RulesSchema),
    /** 每一段上次选中的后续；键是父段的 id，最早一段的键是空串。 */
    activeChildByParent: Type.Optional(Type.Record(Text, Text)),
    /** 用户停在某一段时改的状态，还没往下演；键是那一段的 id。 */
    headEdits: Type.Optional(Type.Record(Text, Type.Array(StateChangeSchema))),
    /** 回复完成后自动记状态；没有是开着。 */
    autoState: Type.Optional(Type.Boolean()),
    ruleset: Type.Optional(RulesetCopySchema),
    /** 先推演再写正文；没有是叙事优先。 */
    mode: Type.Optional(Type.Literal("simulate")),
    /** 推演完、正文还没写成的一份：等玩家掷骰，或写正文时失败了等着再试。重启应用后还在。 */
    pendingSim: Type.Optional(Type.Object({parent: Type.Union([Text, Type.Null()]), again: Type.Union([AgainSchema, Type.Null()]), sim: SimSchema})),
    /** 骰子记录与算校验值的密钥：密钥不出这个文件。 */
    rolls: Type.Optional(Type.Array(RollRecordSchema)),
    secret: Type.Optional(Type.String({pattern: "^[0-9a-f]{64}$"})),
    /** 卡带来的网页：开没开、允许了哪几项、兼不兼容酒馆的接口。没有是从没开过。 */
    frontend: Type.Optional(Type.Object({on: Type.Boolean(), compat: Type.Boolean(), grants: GrantsSchema})),
    cardUsage: Type.Optional(CardUsageSchema),
    /** 别的插件给前两区补充的资料，按前情的编号冻结；`from` 是当时问过哪几个，换了才重问。 */
    supplies: Type.Optional(Type.Record(Text, Type.Object({from: Type.Array(Text), fixed: SupplySchema, recap: SupplySchema}))),
});
export type Game = Static<typeof GameSchema>;

const Strings = Type.Array(Text);
const CardFileSchema = Type.Object({
    version: Type.Literal(FORMAT),
    id: Text,
    fileName: Text,
    importedAt: Type.Integer(),
    cover: Type.Boolean(),
    removed: Type.Integer(),
    card: Type.Object({
        name: Text, nickname: Text, description: Text, personality: Text, scenario: Text, examples: Text, instructions: Text, creatorNotes: Text, creator: Text, version: Text,
        tags: Strings,
        openings: Type.Array(Type.Object({title: Text, text: Text})),
        entries: Type.Array(Type.Object({id: Text, name: Text, keys: Strings, secondary: Strings, logic: Text, constant: Type.Boolean(), enabled: Type.Boolean(), priority: Type.Number(), text: Text})),
        /** 从卡里转成的规则变量；后加的，旧卡没有。 */
        variables: Type.Optional(Type.Array(VarDefSchema, {maxItems: VARS_MAX})),
        /** 卡附带、已经换成这里写法的正则；开局时抄进局里。后加的，旧卡没有。 */
        regexScripts: Type.Optional(Type.Array(Type.Object({name: Text, pattern: Text, ignoreCase: Type.Boolean(), replace: Text, stage: RuleStageSchema, on: Type.Boolean()}))),
    }),
    /** 卡带来的网页；整页另存在 `frontend.html`，用到才读。 */
    frontend: Type.Optional(Type.Object({
        source: Type.Union([Type.Literal("native"), Type.Literal("tavern")]), title: Text, capabilities: Type.Array(Type.Union(CARD_CAPABILITIES.map((name) => Type.Literal(name)))), stCompatDetected: Type.Boolean(),
        strippedLinks: Type.Integer(), strippedScripts: Type.Integer(), remoteInScripts: Type.Integer(), assets: Type.Array(Type.Object({type: Text, bytes: Type.Integer()})), slots: Type.Array(Type.Object({id: Text, title: Text, prompt: Text})),
    })),
});
export type StoredFrontend = Omit<CardFrontendManifest, "entry">;
export interface StoredCard {
    readonly version: 1;
    readonly id: string;
    readonly fileName: string;
    readonly importedAt: number;
    readonly cover: boolean;
    readonly removed: number;
    readonly card: Omit<TavernCard, "frontend">;
    readonly frontend?: StoredFrontend;
}

export type Report = (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

/** 写到旁边的临时文件、落盘后改名：中途断电留下的是完整的旧文件。 */
async function replace(file: string, content: string | Uint8Array): Promise<void> {
    await mkdir(dirname(file), {recursive: true});
    const temporary = `${file}.${randomUUID()}.tmp`;
    try {
        const handle = await open(temporary, "wx", 0o600);
        try {
            await handle.writeFile(content);
            await handle.sync();
        } finally {
            await handle.close();
        }
        await rename(temporary, file);
    } catch (error) {
        await rm(temporary, {force: true}).catch(() => undefined);
        throw error;
    }
}

async function names(directory: string): Promise<string[]> {
    try {
        return await readdir(directory);
    } catch (error) {
        if ((error as {code?: unknown}).code === "ENOENT") return [];
        throw error;
    }
}

export class RoleplayStore {
    readonly cards = new Map<string, StoredCard>();
    readonly games = new Map<string, Game>();
    #loading: Promise<void> | null = null;

    constructor(readonly root: string, readonly report: Report) {}

    /** 读不出的文件只记诊断：不改写也不删，换回能读它的版本还在。读目录本身失败时下次再试。 */
    load(): Promise<void> {
        this.#loading ??= this.#read().catch((error: unknown) => {
            this.#loading = null;
            throw error;
        });
        return this.#loading;
    }

    async #read(): Promise<void> {
        const one = async <T>(file: string, check: (value: unknown) => value is T): Promise<T | null> => {
            try {
                const value: unknown = JSON.parse(await readFile(file, "utf8"));
                if (check(value)) return value;
                this.report("unreadable", "扮演的一个文件认不出，没有列出来", {file, detail: "shape"});
            } catch (error) {
                this.report("unreadable", "扮演的一个文件读不出，没有列出来", {file, detail: String(error)});
            }
            return null;
        };
        const cards = await Promise.all((await names(join(this.root, "cards"))).map((id) => one(join(this.root, "cards", id, "card.json"), (value): value is StoredCard => Value.Check(CardFileSchema, value) && value.id === id)));
        const games = await Promise.all((await names(join(this.root, "games"))).filter((name) => name.endsWith(".json")).map((name) => one(join(this.root, "games", name), (value): value is Game => Value.Check(GameSchema, value) && `${value.id}.json` === name && whole(value))));
        for (const card of cards) if (card !== null) this.cards.set(card.id, card);
        for (const game of games) if (game !== null) this.games.set(game.id, game);
    }

    /** 先写原文件再写 `card.json`：列出一张卡以 `card.json` 为准，半途失败的不会列出来。 */
    async addCard(card: StoredCard, source: Uint8Array, entry: string | null = null): Promise<void> {
        const directory = join(this.root, "cards", card.id);
        try {
            await replace(join(directory, card.cover ? "source.png" : "source.json"), source);
            if (entry !== null) await replace(join(directory, FRONTEND_FILE), entry);
            await replace(join(directory, "card.json"), JSON.stringify(card));
        } catch (error) {
            await rm(directory, {recursive: true, force: true}).catch(() => undefined);
            throw error;
        }
        this.cards.set(card.id, card);
    }

    /** 只换文字：原文件与带来的网页不动。 */
    async putCard(card: StoredCard): Promise<void> {
        await replace(join(this.root, "cards", card.id, "card.json"), JSON.stringify(card));
        this.cards.set(card.id, card);
    }

    async readSource(card: StoredCard): Promise<Uint8Array> {
        return await readFile(join(this.root, "cards", card.id, card.cover ? "source.png" : "source.json"));
    }

    coverFile(id: string): string | null {
        return this.cards.get(id)?.cover === true ? join(this.root, "cards", id, "source.png") : null;
    }

    frontendFile(id: string): string | null {
        return this.cards.get(id)?.frontend === undefined ? null : join(this.root, "cards", id, FRONTEND_FILE);
    }

    async deleteCard(id: string): Promise<void> {
        await rm(join(this.root, "cards", id), {recursive: true, force: true});
        this.cards.delete(id);
    }

    async putGame(game: Game): Promise<void> {
        await replace(join(this.root, "games", `${game.id}.json`), JSON.stringify(game));
        this.games.set(game.id, game);
    }

    async deleteGame(id: string): Promise<void> {
        await rm(join(this.root, "games", `${id}.json`), {force: true});
        this.games.delete(id);
    }
}

/** 每段的父都在它前面、当前位置与存档指的段都在：后面的遍历靠它不成环。 */
function whole(game: Game): boolean {
    const seen = new Set<string>();
    for (const node of game.nodes) {
        if (seen.has(node.id) || (node.parent !== null && !seen.has(node.parent))) return false;
        seen.add(node.id);
    }
    const {pendingSim} = game;
    if (pendingSim !== undefined && pendingSim.parent !== null && !seen.has(pendingSim.parent)) return false;
    return (game.head === null || seen.has(game.head)) && game.saves.every((save) => seen.has(save.node));
}
