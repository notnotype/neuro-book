/**
 * 扮演的核心（docs/specs/roleplay/trial.md）：卡库、局、一轮的运行与整理。远程服务与路由都经它。
 *
 * 并发：一局的改动按局排队，每次改动从最新的一局算出新的一局，写盘成功才换进内存、才通知窗口。一轮占着 `#runs` 里这一局的位置，
 * 从收下发言之前占到回复存完之后，所以生成期间别的走向改动都得到 `busy`；停下、采摘、存档不占它。
 */

import {randomUUID} from "node:crypto";

import type {CoreSettings, ModelPort, ModelResolution} from "@notnotype/nb-harness/kernel/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {fillUser, LORE_BUDGET, openingTitle, plainName} from "@notnotype/nb-tavern-card";
import type {LoreBudget, LoreHit, TavernCard} from "@notnotype/nb-tavern-card";
import {Type} from "typebox";
import {Value} from "typebox/value";

import {modelFailureLogFields, sanitizeErrorSummary} from "nbook/backend/model-failure-log";
import type {EntriesItem} from "nbook/plugins/canon/shared/contracts";
import {ENTRY_KINDS} from "nbook/plugins/canon/shared/contracts";

import {CARD_GRANTS} from "../shared/card-client";
import type {CardGrant, CardRoll, CardSnapshot, VarOp} from "../shared/card-client";
import {CANDIDATES_MAX, CARD_ENTRIES_MAX, CARD_FIELD_MAX, CARD_TEXT_BYTES, EDIT_MAX, EXTRACT_CHARS_MAX, hitRateOf, NAME_MAX, OPENINGS_MAX, PICK_CHARS_MAX, PICK_ROWS_MAX, ROLEPLAY_PLUGIN, SAY_MAX, VIEW_CHARS_MAX, VIEW_NODES_MAX} from "../shared/contracts";
import type {Candidate, CardCleaned, CardDetail, CardDraft, CardFrontendView, CardGrants, CardSummary, GameView, Library, LoreRow, LoreView, PickView, Player, RolledCheck, RoundFailure, StageNode, TurnUsage} from "../shared/contracts";
import {onlyDice, parseDice, rollDice} from "../shared/dice";
import type {DicePlan, DiceResult} from "../shared/dice";
import type {RollFacts} from "../shared/points";
import {NO_RULES} from "../shared/rules";
import type {Roll, RuleProblem, Rules, Visibility} from "../shared/rules";
import type {StateChange, StateTarget, StateView} from "../shared/state";
import {activeTriggers, coerceVar, mergeSpecs, NO_VARS} from "../shared/vars";
import type {VarSpec, VarValue} from "../shared/vars";
import {CardGateway} from "./card-gateway";
import type {CardAccess, StageRefusal, StageResult} from "./card-gateway";
import type {Extensions, Supplement} from "./extensions";
import {digest, foldCount, RECAP_MAX, spanOf, watermarksFor} from "./epochs";
import type {Span} from "./epochs";
import {PendingImports, readChecked, trimmed} from "./imports";
import {recordRoll, rollsForPlayer, verifyRecord} from "./ledger";
import {chooseLore} from "./lore";
import {answerText, answerTool, arbiterKey, callModel, cardKey, failureOf, hostKey, REPLY_TOKENS, scribeKey} from "./model-call";
import type {Resolved} from "./model-call";
import {arbiterPrompt, EXTRACT_RULES, extractMessage, HOST_RULES, hostPrompt, messageOf, RECAP_RULES, recapMessage, scanText, SLOT_RULES, slotMessage, speakerOf, STATE_ANSWER, STATE_RULES, stateMessage} from "./prompt";
import type {HostPrompt} from "./prompt";
import {cleanInput, cleanOpening, cleanReply, cleanStream, ruleProblem, rulesOfCard, runCustom, THOUGHT_MAX} from "./rules";
import type {Names, ThrownDice} from "./rules";
import {changesText, claimHead, compareState, dropTarget, foldState, knowledgeText, looseAt, patchCard, readChanges, replaceEdit, settledOn, soundChange, stateText, varGuide} from "./state";
import type {StageState} from "./state";
import {ARBITER_ANSWER, ARBITER_RULES, awaiting, DEFAULT_DICE, readSim, simText} from "./simulate";
import type {Sim} from "./simulate";
import type {Again, Epoch, Game, GameNode, Report, RetryMode, RoleplayStore, StoredCard, StoredFrontend} from "./store";
import {excerptOf, leaves, pathTo, remember, restoredLeaf, roundsOf, siblingsOf} from "./tree";
import {matchWorld} from "./world-notes";
import type {ReadWorld, WorldHit} from "./world-notes";

interface Details {
    readonly "not-found": {what: "card" | "game" | "node" | "save" | "ruleset"};
    readonly "busy": Empty;
    readonly "model-unavailable": {code: string};
    readonly "write-failed": {detail: string};
    readonly "import-expired": Empty;
    readonly "limit-exceeded": Empty;
    readonly "picks-full": Empty;
    readonly "bad-rule": {rule: string; problem: RuleProblem};
    readonly "bad-value": Empty;
    readonly "round-failed": RoundFailure;
}
type Code = keyof Details;
export type Failed<C extends Code = Code> = C extends Code ? {readonly ok: false; readonly code: C; readonly detail: Details[C]} : never;
export type Done<T, C extends Code = Code> = {readonly ok: true; readonly value: T} | Failed<C>;
type Common = "not-found" | "write-failed";
type Round = Common | "busy" | "model-unavailable";
type Empty = Record<never, never>;

const done = <T>(value: T): {readonly ok: true; readonly value: T} => ({ok: true, value});
const DONE = done<Empty>({});
const missing = (what: Details["not-found"]["what"]): Failed<"not-found"> => ({ok: false, code: "not-found", detail: {what}});
const BUSY: Failed<"busy"> = {ok: false, code: "busy", detail: {}};

const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const EXTRACT_TOOL = "roleplay.answer";
const STATE_TOOL = "roleplay.state";
const ARBITER_TOOL = "roleplay.arbiter";
const STATE_MS = 60_000;
/** 推演挡着正文：到时改按叙事优先写。 */
const ARBITER_MS = 90_000;
/** 记账时往回看至多这么多段：上一次记到哪，就从哪接着看。 */
const STATE_NODES_MAX = 6;
const HEAD_EDITS_MAX = 100;
/** 流式文字至多这么频繁地推给窗口：再快人眼看不出，白占链路。 */
const STREAM_MS = 80;
/** 历史之外给资料与规则留的字数。 */
const MATERIAL_CHARS = 45_000;
const HISTORY_MIN = 8000;
/** 折前情不能一直拖着这一轮：到时按没摘成处理。 */
const RECAP_MS = 90_000;
const IDLE_ROWS_MAX = 100;
const ROW_CHARS = 300;
const BRANCHES_MAX = 50;
const SAVES_MAX = 200;
const NODE_LORE_MAX = 20;
/** 读作品条目的缓存：看一眼局不该每次都重读整部作品。 */
const WORLD_TTL_MS = 15_000;

const CandidatesSchema = Type.Object({items: Type.Array(Type.Object({name: Type.String(), kind: Type.String(), text: Type.String()}))});
const KINDS: readonly string[] = [ENTRY_KINDS.person, ENTRY_KINDS.place, ENTRY_KINDS.item, ENTRY_KINDS.organization];

type RunKind = "reply" | "retry" | "continue";
interface Run {
    readonly kind: RunKind;
    /** 回复接在哪一段后面；生成期间显示的走向停在它。 */
    parent: string | null;
    text: string;
    /** 正在折前情，还没开始写。 */
    folding: boolean;
    /** 正在推演，还没开始写。 */
    simulating: boolean;
    /** 照哪份推演写；还没有的在这一轮里推演（推演优先时）。 */
    sim: Sim | null;
    /** 重来的是哪一段、带了什么要求：没成时“再试一次”照原样重来，不接着往下写。 */
    readonly again: Again | null;
    readonly controller: AbortController;
}

export interface RoleplayServiceOptions {
    readonly store: RoleplayStore;
    readonly clock: RuntimeClock;
    readonly port: ModelPort | null;
    readonly world: ReadWorld;
    readonly report: Report;
    /** 别的插件带来的规则、资料与时机。 */
    readonly extensions: Extensions;
    /** 掷一颗骰子：交回 1 到 `sides`。 */
    readonly roll: (sides: number) => number;
}

export class RoleplayService {
    readonly imports: PendingImports;
    /** 卡片界面要做的事都从这里过。 */
    readonly cards: CardGateway;
    readonly #options: RoleplayServiceOptions;
    readonly #store: RoleplayStore;
    readonly #runs = new Map<string, Run>();
    readonly #failures = new Map<string, RoundFailure & {readonly again: Again | null}>();
    /** 正在记账的段；键是段的 id。不占 `#runs`：记账期间照样能往下演、换版本。 */
    readonly #scribes = new Map<string, {readonly game: string; readonly controller: AbortController}>();
    readonly #queues = new Map<string, Promise<unknown>>();
    readonly #rounds = new Set<Promise<void>>();
    readonly #changed = new Set<(game: string | null) => void>();
    readonly #streaming = new Set<(game: string, text: string) => void>();
    readonly #world = new Map<string, {readonly at: number; readonly items: Promise<readonly EntriesItem[] | null>}>();
    readonly #display = new WeakMap<GameNode, {readonly rules: Rules; readonly text: string | null}>();
    readonly #stopping = new AbortController();

    constructor(options: RoleplayServiceOptions) {
        this.#options = options;
        this.#store = options.store;
        this.imports = new PendingImports(options.clock);
        this.cards = new CardGateway(options.clock, {
            access: (game) => this.#cardAccess(game),
            snapshot: (game) => this.#cardSnapshot(game),
            roll: (game, expr, label) => this.#cardRoll(game, expr, label),
            patch: (game, ops) => this.#cardPatch(game, ops),
            say: async (game, text) => {
                const said = await this.say(game, "user", text);
                return said.ok ? {ok: true, value: null} : unable(said.code);
            },
            generate: (game, slot, vars) => this.#cardGenerate(game, slot, vars),
            service: (game, service, method, args) => options.extensions.callService(game, service, method, args, this.#stopping.signal),
        }, (game) => this.#notify(game));
        options.extensions.onChanged(() => {
            for (const id of this.#store.games.keys()) this.#notify(id);
        });
    }

    onChanged(listener: (game: string | null) => void): () => void {
        this.#changed.add(listener);
        return () => this.#changed.delete(listener);
    }

    onStreaming(listener: (game: string, text: string) => void): () => void {
        this.#streaming.add(listener);
        return () => this.#streaming.delete(listener);
    }

    /** 应用停止：中止正在生成的，等已有的文字存完。 */
    async close(): Promise<void> {
        this.#stopping.abort();
        for (const run of this.#runs.values()) run.controller.abort();
        await Promise.allSettled([...this.#rounds]);
        await Promise.allSettled([...this.#queues.values()]);
    }

    // 卡库

    async library(): Promise<Done<Library, never>> {
        await this.#store.load();
        const cards = [...this.#store.cards.values()].sort((a, b) => b.importedAt - a.importedAt).map(summaryOf);
        const games = [...this.#store.games.values()].sort((a, b) => b.updatedAt - a.updatedAt).map((game) => {
            const path = pathTo(game, game.head);
            return {id: game.id, cardId: game.cardId, name: game.name, player: game.player.name, rounds: roundsOf(path), updatedAt: game.updatedAt, excerpt: excerptOf(path.at(-1)?.text ?? ""), saves: game.saves.length};
        });
        return done({cards, games});
    }

    async card(id: string): Promise<Done<CardDetail, "not-found">> {
        await this.#store.load();
        const stored = this.#store.cards.get(id);
        if (stored === undefined) return missing("card");
        const {card} = stored;
        return done({
            card: summaryOf(stored),
            description: card.description.slice(0, 4000),
            scenario: card.scenario.slice(0, 2000),
            creatorNotes: card.creatorNotes.slice(0, 4000),
            openings: card.openings.slice(0, OPENINGS_MAX).map((opening) => ({title: openingTitle(opening.text), text: opening.text.slice(0, 3000)})),
        });
    }

    async confirmImport(token: string): Promise<Done<{card: string}, "import-expired" | "write-failed">> {
        await this.#store.load();
        const pending = this.imports.take(token);
        if (pending === null) return {ok: false, code: "import-expired", detail: {}};
        const {frontend, ...plain} = pending.card;
        const {entry = null, ...manifest} = frontend ?? {};
        const card: StoredCard = {version: 1, id: randomUUID(), fileName: pending.fileName, importedAt: this.#options.clock.now(), cover: pending.card.format === "png", removed: pending.removed, card: plain, ...(frontend === undefined ? {} : {frontend: manifest as StoredFrontend})};
        try {
            await this.#store.addCard(card, pending.bytes, entry);
        } catch (error) {
            this.imports.putBack(token, pending);
            return this.#writeFailed(error);
        }
        this.#notify(null);
        return done({card: card.id});
    }

    /** 设定太多时先不带它们，还是太大就读不出来：一条远程消息装不下。 */
    async cardText(id: string): Promise<Done<CardDraft, "not-found" | "limit-exceeded">> {
        await this.#store.load();
        const card = this.#store.cards.get(id)?.card;
        if (card === undefined) return missing("card");
        const {name, creator, tags, description, personality, scenario, examples, openings, entries} = card;
        const draft: CardDraft = {name, creator, tags: [...tags], description, personality, scenario, examples, openings: openings.map((opening) => opening.text), entries: null};
        const whole: CardDraft = {...draft, entries: entries.map((entry) => ({id: entry.id, name: entry.name, keys: [...entry.keys], constant: entry.constant, enabled: entry.enabled, text: entry.text}))};
        const fits = (value: CardDraft): boolean => Buffer.byteLength(JSON.stringify(value)) <= CARD_TEXT_BYTES;
        if (entries.length <= CARD_ENTRIES_MAX && fits(whole)) return done(whole);
        return fits(draft) ? done(draft) : {ok: false, code: "limit-exceeded", detail: {}};
    }

    async createCard(draft: CardDraft): Promise<Done<{card: string}, "write-failed">> {
        await this.#store.load();
        const card: StoredCard = {version: 1, id: randomUUID(), fileName: "", importedAt: this.#options.clock.now(), cover: false, removed: 0, card: written(BLANK_CARD, draft)};
        // 原文件的位置放一份酒馆认得的卡：和导入的一样，这张卡离开本应用也读得出。
        const {name, creator, tags, description, personality, scenario, examples, openings, entries} = card.card;
        const source = {spec: "chara_card_v2", spec_version: "2.0", data: {name, creator, tags, description, personality, scenario, mes_example: examples, first_mes: openings[0]?.text ?? "", alternate_greetings: openings.slice(1).map((opening) => opening.text), character_book: {entries: entries.map((entry) => ({keys: entry.keys, comment: entry.name, content: entry.text, constant: entry.constant, enabled: entry.enabled}))}}};
        try {
            await this.#store.addCard(card, new TextEncoder().encode(JSON.stringify(source)));
        } catch (error) {
            return this.#writeFailed(error);
        }
        this.#notify(null);
        return done({card: card.id});
    }

    async updateCard(id: string, draft: CardDraft): Promise<Done<Empty, Common>> {
        await this.#store.load();
        return this.#queued<Done<Empty, Common>>(`card:${id}`, async () => {
            const stored = this.#store.cards.get(id);
            if (stored === undefined) return missing("card");
            try {
                await this.#store.putCard({...stored, card: written(stored.card, draft)});
            } catch (error) {
                return this.#writeFailed(error);
            }
            this.#notify(null);
            // 开着的局里也有它的名字与设定。
            for (const game of this.#store.games.values()) if (game.cardId === id) this.#notify(game.id);
            return DONE;
        });
    }

    async cardCleaned(id: string): Promise<Done<CardCleaned, "not-found">> {
        await this.#store.load();
        const stored = this.#store.cards.get(id);
        if (stored === undefined) return missing("card");
        const result = await this.#store.readSource(stored).then((bytes) => readChecked(bytes, stored.fileName), () => null);
        if (result?.ok !== true) return missing("card");
        const {removed, regexSkipped} = trimmed(result.report);
        return done({groups: removed.filter((group) => group.count > 0).map(({group, count, samples}) => ({group, count, samples: [...samples]})), regexSkipped: [...regexSkipped]});
    }

    async deleteCard(id: string): Promise<Done<Empty, Common | "busy">> {
        await this.#store.load();
        if (!this.#store.cards.has(id)) return missing("card");
        const games = [...this.#store.games.values()].filter((game) => game.cardId === id);
        if (games.some((game) => this.#runs.has(game.id))) return BUSY;
        // 先删局：半途失败时留下的是一张能再删的卡，不是没有卡的局。
        for (const game of games) {
            const deleted = await this.deleteGame(game.id);
            if (!deleted.ok && deleted.code !== "not-found") return deleted;
        }
        try {
            await this.#store.deleteCard(id);
        } catch (error) {
            return this.#writeFailed(error);
        }
        this.#notify(null);
        return DONE;
    }

    // 局

    async start(input: {readonly card: string; readonly opening: number | null; readonly name: string; readonly player: Player}): Promise<Done<{game: string}, Common>> {
        await this.#store.load();
        const stored = this.#store.cards.get(input.card);
        if (stored === undefined) return missing("card");
        const now = this.#options.clock.now();
        const player = {name: input.player.name.trim(), description: input.player.description};
        const names = {user: player.name, char: stored.card.name};
        const custom = rulesOfCard(stored.card.regexScripts ?? [], names);
        let game: Game = {version: 1, id: randomUUID(), cardId: stored.id, name: input.name.trim(), player, createdAt: now, updatedAt: now, nodes: [], head: null, switches: {}, saves: [], picks: [], project: null, ...(custom.length === 0 ? {} : {rules: {...NO_RULES, custom}})};
        // 几段开场并列放好，和重来的几版一样能左右翻；从选中的那一段开始。
        if (input.opening !== null) for (const opening of stored.card.openings.slice(0, OPENINGS_MAX)) {
            const opened = this.#opened(game, {id: randomUUID(), parent: null, kind: "opening", text: "", rawText: fillUser(opening.text, player.name), at: now}, names);
            game = {...opened.game, nodes: [...opened.game.nodes, opened.node]};
        }
        if (input.opening !== null) game = {...game, head: game.nodes[input.opening]?.id ?? game.nodes[0]?.id ?? null};
        try {
            await this.#store.putGame(game);
        } catch (error) {
            return this.#writeFailed(error);
        }
        this.#notify(game.id);
        return done({game: game.id});
    }

    async deleteGame(id: string): Promise<Done<Empty, Common | "busy">> {
        await this.#store.load();
        if (this.#runs.has(id)) return BUSY;
        return this.#queued(id, async () => {
            if (!this.#store.games.has(id)) return missing("game");
            try {
                await this.#store.deleteGame(id);
            } catch (error) {
                return this.#writeFailed(error);
            }
            this.#failures.delete(id);
            this.cards.forget(id);
            for (const scribe of this.#scribes.values()) if (scribe.game === id) scribe.controller.abort();
            this.#notify(id);
            return DONE;
        });
    }

    async game(id: string, before?: string): Promise<Done<GameView, "not-found">> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        const stored = game === undefined ? undefined : this.#store.cards.get(game.cardId);
        if (game === undefined || stored === undefined) return missing("game");
        const run = this.#runs.get(id);
        const failure = this.#failures.get(id);
        const model = this.#resolve();
        const waiting = run === undefined ? checkOf(game) : null;
        const path = pathTo(game, run !== undefined ? run.parent : waiting !== null ? waiting.parent : game.head);
        const end = before === undefined ? path.length : path.findIndex((node) => node.id === before);
        if (end < 0) return missing("node");
        const own = game.rules ?? NO_RULES;
        const rules = this.#rules(game);
        const hasDisplay = rules.custom.some((rule) => rule.on && rule.stage === "display");
        let from = end;
        for (let chars = 0; from > 0 && end - from < VIEW_NODES_MAX; from -= 1) {
            const node = path[from - 1]!;
            chars += node.text.length + (node.thought?.length ?? 0) + (hasDisplay ? this.#shown(node, rules)?.length ?? 0 : 0);
            if (chars > VIEW_CHARS_MAX && from < end) break;
        }
        const picks = new Set(game.picks);
        const names = new Map(stored.card.entries.map((entry) => [entry.id, entry.name]));
        const nodes = path.slice(from, end).map((node): StageNode => {
            const siblings = siblingsOf(game, node);
            const at = siblings.findIndex((other) => other.id === node.id);
            return {id: node.id, parent: node.parent, kind: node.kind, text: node.text, at: node.at, partial: node.partial === true, place: at + 1, siblings: siblings.length, previous: siblings[at - 1]?.id ?? null, next: siblings[at + 1]?.id ?? null, picked: picks.has(node.id), lore: (node.lore ?? []).flatMap((entry) => names.get(entry) ?? []), thought: node.thought ?? "", rolls: rollsForPlayer(game, node.input?.rolls ?? []), shown: hasDisplay ? this.#shown(node, rules) : null, simulated: node.sim !== undefined, check: checkedFor(game, node.sim)};
        });
        const world = await this.#worldHits(game, path);
        // 没有往下演过的开场不算一条走向：在开场那里左右翻就能换。
        const ends = leaves(game).filter((leaf) => leaf.kind !== "opening" || leaf.id === game.head);
        const here = new Set(path.map((node) => node.id));
        return done({
            id,
            name: game.name,
            card: summaryOf(stored),
            player: game.player,
            nodes,
            earlier: from,
            head: game.head,
            rounds: roundsOf(path),
            branches: ends.slice(0, BRANCHES_MAX).map((leaf) => {
                const way = pathTo(game, leaf.id);
                return {node: leaf.id, excerpt: excerptOf(leaf.text), rounds: roundsOf(way), at: leaf.at, current: leaf.id === game.head, forkedAfter: roundsOf(way.filter((node) => here.has(node.id)))};
            }),
            saves: [...game.saves],
            picks: game.picks.length,
            picked: game.nodes.filter((node) => picks.has(node.id)).slice(0, PICK_ROWS_MAX).map((node) => ({node: node.id, kind: node.kind, excerpt: excerptOf(node.text)})),
            state: this.#stateView(game, path, run !== undefined || waiting !== null),
            lore: loreView(stored.card, this.#moment(game, path, looseAt(game, path.at(-1))).switches, path, budgetFor(model), world, game.switches),
            project: game.project,
            run: run === undefined ? null : {kind: run.kind, text: cleanStream(run.text, rules), folding: run.folding, simulating: run.simulating, check: checkedFor(game, run.sim)},
            mode: game.mode ?? "narrate",
            check: waiting?.sim.check ?? null,
            failure: failure === undefined ? null : {code: failure.code, detail: failure.detail},
            model: model === null ? {name: null, problem: "no-model"} : model.ok ? {name: model.info.id, problem: null} : {name: null, problem: model.code},
            rules: own,
            packs: this.#options.extensions.packs().map(({id: pack, declaration}) => ({id: pack, title: declaration.title, rules: declaration.rules.length})),
            rulesets: this.#options.extensions.rulesets().map(({id: pack, declaration}) => ({id: pack, title: declaration.title, description: declaration.description ?? ""})),
            ruleset: game.ruleset === undefined ? null : {id: game.ruleset.id, title: game.ruleset.title},
            cache: cacheView(game, path),
            frontend: this.#frontendView(game, stored),
        });
    }

    // 卡片界面

    #frontendView(game: Game, {frontend}: StoredCard): CardFrontendView | null {
        if (frontend === undefined) return null;
        const {on, compat, grants} = game.frontend ?? NO_FRONTEND;
        return {title: frontend.title, wants: wantsOf(frontend), slots: frontend.slots.map((slot) => slot.title), tavern: frontend.stCompatDetected, on, compat, grants, audit: this.cards.audit(game.id), usage: game.cardUsage ?? {calls: 0, input: 0, output: 0}};
    }

    /** 只收卡声明过的能力：别的键存下来也没有用，反而让人以为给过。 */
    setFrontend(id: string, change: {readonly on?: boolean; readonly compat?: boolean; readonly grants?: CardGrants}): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => {
            const frontend = this.#store.cards.get(game.cardId)?.frontend;
            if (frontend === undefined) return missing("card");
            const before = game.frontend ?? NO_FRONTEND;
            const wants = wantsOf(frontend);
            const grants = Object.fromEntries(Object.entries({...before.grants, ...change.grants}).filter(([name]) => wants.includes(name as CardGrant)));
            return {...game, frontend: {on: change.on ?? before.on, compat: change.compat ?? before.compat, grants}};
        });
    }

    async #cardAccess(id: string): Promise<CardAccess | null> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        const frontend = game === undefined ? undefined : this.#store.cards.get(game.cardId)?.frontend;
        return game === undefined || frontend === undefined ? null : {on: game.frontend?.on === true, declared: wantsOf(frontend), grants: game.frontend?.grants ?? {}, head: game.head};
    }

    /**
     * 给卡片的快照从给窗口的样子里挑，不另从局里取：玩家看不到的（暗骰、绝密的检定）本来就不在里面。秘密整栏不给；玩家不知道的秘密，
     * 原文碰巧写在别处的也盖掉。
     */
    async #cardSnapshot(id: string): Promise<CardSnapshot | null> {
        const read = await this.game(id);
        const game = this.#store.games.get(id);
        if (!read.ok || game === undefined) return null;
        const {value: view} = read;
        const head = game.nodes.find((node) => node.id === game.head);
        const tip = view.nodes.at(-1);
        const hidden = view.state.secrets.filter((secret) => secret.level === "topSecret" || (secret.level !== "common" && secret.people.find((person) => person.who === view.player.name)?.state !== "knows")).map((secret) => secret.text).filter((text) => text.length >= SECRET_MATCH_MIN);
        const snapshot: CardSnapshot = {
            game: {name: view.name, card: view.card.name, player: view.player.name, rounds: view.rounds},
            turn: {node: view.head, place: tip?.place ?? 1, siblings: tip?.siblings ?? 1, settled: head !== undefined && passed(game, head), busy: this.#engaged(game)},
            scene: {time: view.state.scene.time.value, place: view.state.scene.place.value, mood: view.state.scene.mood.value},
            cast: view.state.cast.map(({who, present, fields}) => ({who, present, fields: fields.filter((field) => field.value !== null).map(({key, group, value, max}) => ({key, group, value, max}))})),
            vars: Object.fromEntries(view.state.vars.map((item) => [item.key, item.value])),
            turns: view.nodes.flatMap((node) => (node.kind === "director" ? [] : [{id: node.id, kind: node.kind, speaker: node.kind === "user" ? view.player.name : view.card.name, text: (node.shown ?? node.text).replace(/\|\|[^|]{1,4000}\|\|/gu, "〔遮住了〕").replace(/[（(]{2}[\s\S]{0,2000}?[)）]{2}/gu, "").slice(0, CARD_TURN_CHARS)}])).slice(-CARD_TURNS),
            grants: CARD_GRANTS.filter((grant) => view.frontend?.grants[grant] === true),
        };
        return hidden.length === 0 ? snapshot : covered(snapshot, hidden) as CardSnapshot;
    }

    async #cardRoll(id: string, expr: string, label: string): Promise<StageResult<CardRoll>> {
        if (parseDice(expr) === null) return {ok: false, reason: "schema", message: "不是一条骰子的写法"};
        const player = this.#store.games.get(id)?.player.name ?? "";
        const roll = await this.roll({game: id, expr, roller: label.trim() === "" ? player : `${player}（${label.trim()}）`});
        if (roll === null) return {ok: false, reason: "busy", message: "没有掷成"};
        const {visibility: _public, ...facts} = roll;
        return {ok: true, value: facts};
    }

    /** 只写进当前这一段还没认下的状态：换版本、回退时跟着那一段走；已经往下演过的一段是历史，不改。 */
    async #cardPatch(id: string, ops: readonly VarOp[]): Promise<StageResult<Readonly<Record<string, VarValue>>>> {
        let refused: StageResult<never> | null = null;
        let vars: Readonly<Record<string, VarValue>> = {};
        const stored = await this.#change<"busy" | "bad-value">(id, (game) => {
            const no = (reason: "schema" | "claimed", message: string): Failed<"bad-value"> => {
                refused = {ok: false, reason, message};
                return {ok: false, code: "bad-value", detail: {}};
            };
            if (this.#engaged(game)) return BUSY;
            const head = game.nodes.find((node) => node.id === game.head);
            if (head === undefined) return missing("node");
            if (passed(game, head)) return no("claimed", "这一段已经往下演过，不能再改");
            const path = pathTo(game, head.id);
            const patched = patchCard(head.pendingState?.card ?? [], new Map(Object.entries(this.#moment(game, path, looseAt(game, head)).vars)), ops, this.#spec(game));
            if (typeof patched === "string") return no("schema", patched);
            vars = Object.fromEntries(patched.vars);
            const pendingState = {...(head.pendingState ?? {status: "idle" as const, changes: [], at: this.#options.clock.now()}), card: patched.card};
            return {...game, nodes: game.nodes.map((node) => (node === head ? {...node, pendingState} : node))};
        });
        return refused ?? (stored.ok ? {ok: true, value: vars} : unable(stored.code));
    }

    /** 照卡里写好的一处提示词写一小段：没有工具，不带走向与设定，用量记在局里。 */
    async #cardGenerate(id: string, slot: string, vars: Readonly<Record<string, string | number | boolean>>): Promise<StageResult<{text: string}>> {
        const game = this.#store.games.get(id);
        const prompt = game === undefined ? undefined : slot === TAVERN_SLOT && game.frontend?.compat === true ? "{{prompt}}" : this.#store.cards.get(game.cardId)?.frontend?.slots.find((item) => item.id === slot)?.prompt;
        if (game === undefined || prompt === undefined) return {ok: false, reason: "schema", message: "卡里没有写这一处提示词"};
        const fast = this.#resolve("fast", "card");
        const model = fast?.ok === true ? fast : this.#resolve("main", "card");
        if (model === null || !model.ok) return {ok: false, reason: "busy", message: "没有能用的模型"};
        try {
            const response = await callModel(model, {system: SLOT_RULES, messages: [{role: "user", text: slotMessage(prompt, vars)}], cacheKey: cardKey(id), maxTokens: CARD_TOKENS, signal: AbortSignal.any([this.#stopping.signal, AbortSignal.timeout(CARD_MS)])});
            const {input, output, cacheRead, cacheWrite} = response.usage;
            await this.#change(id, (now) => {
                const {calls, input: sent, output: written} = now.cardUsage ?? {calls: 0, input: 0, output: 0};
                return {...now, cardUsage: {calls: calls + 1, input: sent + input + cacheRead + cacheWrite, output: written + output}};
            });
            const text = answerText(response).trim().slice(0, CARD_TEXT_CHARS);
            if (text !== "" && response.stopReason !== "error" && response.stopReason !== "aborted") return {ok: true, value: {text}};
            const fields = response.stopReason === "error" ? modelFailureLogFields(response.error) : null;
            this.#options.report("card-generate-failed", "卡片界面请模型写的一段没有写成", {
                ...(fields ?? {}),
                code: response.error?.kind ?? response.stopReason,
                ...(fields?.code === undefined ? {} : {errorCode: fields.code}),
                model: response.model || model.info.id,
            });
        } catch (error) {
            this.#options.report("card-generate-failed", "卡片界面请模型写的一段没有写成", {detail: sanitizeErrorSummary(error instanceof Error ? error.message : String(error))});
        }
        return {ok: false, reason: "busy", message: "没有写成"};
    }

    /** 用户的显示规则跑过的样子。段与规则都是换新不改旧的对象，同一段配同一份规则只算一次。 */
    #shown(node: GameNode, rules: Rules): string | null {
        let kept = this.#display.get(node);
        if (kept?.rules !== rules) {
            const text = runCustom(node.text, rules, "display");
            kept = {rules, text: text === node.text ? null : text.slice(0, EDIT_MAX)};
            this.#display.set(node, kept);
        }
        return kept.text;
    }

    setRules(id: string, rules: Rules): Promise<Done<Empty, Common | "bad-rule">> {
        return this.#change<"bad-rule">(id, (game) => {
            for (const rule of rules.custom) {
                const problem = ruleProblem(rule);
                if (problem !== null) return {ok: false, code: "bad-rule", detail: {rule: rule.id, problem}};
            }
            // 还没往下演的开场照新规则重新清洗；演过的是历史，和说过的话一样不改。
            let next: Game = {...game, rules};
            for (const node of game.nodes) {
                if (node.kind !== "opening" || node.rawText === undefined || passed(game, node)) continue;
                const opened = this.#opened(next, node, this.#names(game));
                next = {...opened.game, nodes: opened.game.nodes.map((item) => (item.id === node.id ? opened.node : item))};
            }
            return next;
        });
    }

    /** 把一段开场的原文按这一局现在的规则清洗出来；掷过的骰子不重掷。 */
    #opened(before: Game, {input, thought: _old, ...node}: GameNode, names: Names): {readonly node: GameNode; readonly game: Game} {
        const {text, thought, rolls} = cleanOpening(node.rawText ?? node.text, names, this.#rules(before), this.#options.roll);
        const recorded = rolls.length > 0 && input?.rolls.length !== rolls.length ? this.#recordAll(before, rolls) : {game: before, rolls: input?.rolls ?? []};
        return {game: recorded.game, node: {...node, text, ...(thought === "" ? {} : {thought}), ...(rolls.length === 0 ? {} : {input: {text, asides: [], rolls: recorded.rolls}})}};
    }

    /** 换规则包：整份抄进局里；`null` 是不用。 */
    setRuleset(id: string, ruleset: string | null): Promise<Done<Empty, Common | "busy">> {
        return this.#change<"busy">(id, (game) => {
            if (this.#engaged(game)) return BUSY;
            const {ruleset: _old, ...rest} = game;
            if (ruleset === null) return rest;
            const declaration = this.#options.extensions.rulesets().find((item) => item.id === ruleset)?.declaration;
            if (declaration === undefined) return missing("ruleset");
            const {title, dice, guidance, spec} = declaration;
            return {...rest, ruleset: structuredClone({id: ruleset, title, dice, guidance, spec})};
        });
    }

    /** 先写正文，还是先推演再写。 */
    setMode(id: string, mode: "narrate" | "simulate"): Promise<Done<Empty, Common | "busy">> {
        return this.#change<"busy">(id, (game) => {
            if (this.#engaged(game)) return BUSY;
            const {mode: _old, ...rest} = game;
            return mode === "simulate" ? {...rest, mode} : rest;
        });
    }

    // 骰子（别的插件经 `roleplayKey` 用）

    async roll({game: id, expr, roller, visibility = "public"}: {readonly game: string; readonly expr: string; readonly roller: string; readonly visibility?: Visibility}): Promise<RollFacts | null> {
        const plan = parseDice(expr);
        if (plan === null) return null;
        let made: RollFacts | null = null;
        const stored = await this.#change(id, (game) => {
            const {game: next, roll} = this.#record(game, this.#throw(plan), visibility, roller.trim().slice(0, NAME_MAX));
            made = {id: roll.id, expr: roll.text, dice: roll.dice, total: roll.total, outcome: roll.outcome ?? null, visibility};
            return next;
        });
        return stored.ok ? made : null;
    }

    async verifyRoll(id: string, roll: string): Promise<boolean> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        return game !== undefined && verifyRecord(game, roll);
    }

    /** 当前这一段之后的规则变量；没有这一局是 null。 */
    async variables(id: string): Promise<Readonly<Record<string, VarValue>> | null> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        if (game === undefined) return null;
        const path = pathTo(game, game.head);
        return this.#moment(game, path, looseAt(game, path.at(-1))).vars;
    }

    /** 这一局有哪些规则变量：规则包的在前，卡里带来的在后，同名的以规则包为准。 */
    #spec(game: Game): VarSpec {
        const {variables = []} = this.#store.cards.get(game.cardId)?.card ?? {};
        return mergeSpecs(game.ruleset?.spec ?? NO_VARS, {vars: [...variables]});
    }

    /** 走到这里时的状态，以及由它定下的：写进提示词的文字、触发了哪些设定与话。 */
    #moment(game: Game, path: readonly GameNode[], loose: readonly StateChange[]): Moment {
        const spec = this.#spec(game);
        const state = foldState([...settledOn(path), ...loose], spec);
        const triggers = activeTriggers(spec, state.vars);
        const wanted = new Set(triggers.flatMap((trigger) => trigger.lore ?? []));
        const entries = wanted.size === 0 ? [] : this.#store.cards.get(game.cardId)?.card.entries.filter((entry) => wanted.has(entry.name)) ?? [];
        return {
            spec,
            state,
            text: stateText(state, spec),
            events: triggers.flatMap((trigger) => trigger.event ?? []).join("\n"),
            // 用户停用的不因为触发又带上。
            switches: {...Object.fromEntries(entries.map((entry) => [entry.id, "on" as const])), ...game.switches},
            vars: Object.fromEntries(state.vars),
        };
    }

    // 状态

    editState(id: string, change: StateChange): Promise<Done<Empty, Common | "busy" | "bad-value">> {
        return this.#change<"busy" | "bad-value">(id, (game) => {
            const sound = soundChange(change);
            const def = sound !== null && "var" in sound ? this.#spec(game).vars.find((item) => item.key === sound.var) : undefined;
            const wrong = sound === null || ("var" in sound && (def === undefined || (sound.kind === "var" ? coerceVar(def, sound.value) === null : def.type !== "number")));
            if (wrong) return {ok: false, code: "bad-value", detail: {}};
            // 生成期间显示的是回复要接在哪之后，不一定是 `head`。
            if (this.#engaged(game)) return BUSY;
            if (game.head === null) return missing("node");
            const edits = replaceEdit(game.headEdits?.[game.head] ?? [], sound).slice(-HEAD_EDITS_MAX);
            // 用户定的值算数：卡片先前改它的几条不再压在上面。
            const nodes = sound.kind !== "var" ? game.nodes : game.nodes.map((node) => (node.id === game.head && node.pendingState?.card !== undefined ? {...node, pendingState: {...node.pendingState, card: dropTarget(node.pendingState.card, {var: sound.var})}} : node));
            return {...game, nodes, headEdits: {...game.headEdits, [game.head]: edits}};
        });
    }

    revertState(id: string, target: StateTarget): Promise<Done<Empty, Common | "busy">> {
        return this.#change<"busy">(id, (game) => {
            if (this.#engaged(game)) return BUSY;
            const {head} = game;
            if (head === null) return missing("node");
            const isNew = "who" in target && !("key" in target) && !("secret" in target) && !foldState(settledOn(pathTo(game, head))).cast.has(target.who);
            const drop = (changes: readonly StateChange[]): StateChange[] => dropTarget(changes, target, isNew);
            return {
                ...game,
                headEdits: {...game.headEdits, [head]: drop(game.headEdits?.[head] ?? [])},
                nodes: game.nodes.map((node) => (node.id === head && node.settled === undefined && node.pendingState !== undefined ? {...node, pendingState: {...node.pendingState, changes: drop(node.pendingState.changes), ...(node.pendingState.card === undefined ? {} : {card: drop(node.pendingState.card)})}} : node)),
            };
        });
    }

    /** 只能重记还没往下演的一段：认下的是历史，分叉的走向都靠它。 */
    async resettle(id: string): Promise<Done<Empty, Common | "busy">> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        if (game === undefined) return missing("game");
        if (this.#engaged(game) || this.#stopping.signal.aborted) return BUSY;
        const head = game.nodes.find((node) => node.id === game.head);
        if (head === undefined || !canSettle(head)) return missing("node");
        this.#settle(id, head.id);
        this.#notify(id);
        return DONE;
    }

    setAutoState(id: string, on: boolean): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => ({...game, autoState: on}));
    }

    #stateView(game: Game, path: readonly GameNode[], running: boolean): StateView {
        const tip = path.at(-1);
        const settled = settledOn(path);
        const spec = this.#spec(game);
        const scribing = tip !== undefined && this.#scribes.has(tip.id);
        return {
            ...compareState(foldState(settled, spec), foldState([...settled, ...looseAt(game, tip)], spec), spec, game.player.name),
            status: scribing ? "running" : tip?.settled !== undefined ? "settled" : tip?.pendingState?.status ?? "idle",
            code: tip?.settled === undefined ? tip?.pendingState?.code ?? "" : "",
            canSettle: !running && !scribing && tip !== undefined && canSettle(tip),
            auto: game.autoState !== false,
        };
    }

    #settle(id: string, node: string): void {
        if (this.#stopping.signal.aborted) return;
        this.#scribes.get(node)?.controller.abort();
        const job = {game: id, controller: new AbortController()};
        this.#scribes.set(node, job);
        const work = this.#scribe(id, node, job.controller.signal).finally(() => {
            this.#rounds.delete(work);
            // 重新记时换上了新的一份，旧的不能把它的位置放掉。
            if (this.#scribes.get(node) !== job) return;
            this.#scribes.delete(node);
            this.#notify(id);
        });
        this.#rounds.add(work);
    }

    /**
     * 请模型记一段带来的状态变化，存在那一段自己身上。记的时候用户可能已经换了版本或往下演了：结果仍归那一段；已经被认下的，补在认下的
     * 最前面，用户改过的几项还是压在它上面。没记成只留原因，不影响演下去。
     */
    async #scribe(id: string, nodeId: string, signal: AbortSignal): Promise<void> {
        const game = this.#store.games.get(id)!;
        const path = pathTo(game, nodeId);
        const target = path.at(-1);
        /** 推演已经定下的：照留，只补它没有的。 */
        const counted = target?.sim?.state ?? [];
        const last = path.findLastIndex((node, index) => index < path.length - 1 && node.pendingState?.status === "ready");
        let changes: StateChange[] | null = null;
        let code = "";
        const model = this.#resolve("fast");
        const usable = model?.ok === true ? model : this.#resolve();
        if (usable === null || !usable.ok) code = "model-unavailable";
        else try {
            const {user, char} = this.#names(game);
            const spec = this.#spec(game);
            const state = foldState([...settledOn(path), ...(target?.settled === undefined ? counted : [])], spec);
            const nodes = path.slice(Math.max(last + 1, path.length - STATE_NODES_MAX)).filter((node) => node.kind !== "director");
            const response = await callModel(usable, {system: STATE_RULES, messages: [{role: "user", text: stateMessage({state: stateText(state, spec), vars: varGuide(spec), knowledge: knowledgeText(state, user, "arbiter"), counted: changesText(counted), nodes, player: user, host: char})}], cacheKey: scribeKey(id), signal: AbortSignal.any([signal, this.#stopping.signal, AbortSignal.timeout(STATE_MS)]), tool: answerTool(STATE_TOOL, "交回这一段带来的状态变化。", STATE_ANSWER)});
            if (response.stopReason === "error" || response.stopReason === "aborted") {
                ({code} = failureOf(response));
                if (response.stopReason === "error") {
                    this.#options.report("state-failed", "这一段的状态没有记成", {model: response.model || usable.info.id, ...modelFailureLogFields(response.error)});
                }
            }
            else {
                changes = readChanges(response.toolCalls.find((item) => item.tool === STATE_TOOL)?.args, spec);
                if (changes === null) code = "empty-answer";
            }
        } catch (error) {
            code = "provider";
            this.#options.report("state-failed", "这一段的状态没有记成", {detail: sanitizeErrorSummary(error instanceof Error ? error.message : String(error))});
        }
        if (signal.aborted || this.#stopping.signal.aborted) return;
        const at = this.#options.clock.now();
        await this.#change(id, (now) => ({...now, nodes: now.nodes.map((node) => {
            if (node.id !== nodeId) return node;
            const {pendingState: before} = node;
            if (before?.status === "ready" && before.more === true) {
                // 推演的那一份已经在了，用户也许撤过几项：补在它后面，用户改的还是压在最上面。
                const {more: _more, ...kept} = before;
                const added = changes ?? [];
                const whole = {...kept, changes: [...before.changes, ...added]};
                return node.settled === undefined ? {...node, pendingState: whole} : {...node, pendingState: whole, settled: [...node.settled.slice(0, before.changes.length), ...added, ...node.settled.slice(before.changes.length)]};
            }
            const card = before?.card === undefined ? {} : {card: before.card};
            if (changes === null) return node.pendingState?.status === "ready" ? node : {...node, pendingState: {status: "failed", changes: [], code, at, ...card}};
            if (node.settled === undefined) return {...node, pendingState: {status: "ready", changes: [...counted, ...changes], at, ...card}};
            // 认下时已经记好过一份（这是重记的）：历史以认下的为准，不能再加一遍。
            return node.pendingState?.status === "ready" ? node : {...node, pendingState: {status: "ready", changes, at}, settled: [...changes, ...node.settled]};
        })}));
    }

    renameGame(id: string, name: string): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => ({...game, name: name.trim()}));
    }

    save(id: string, name: string): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => (game.head === null ? missing("node") : {...game, saves: [...game.saves, {id: randomUUID(), name: name.trim(), node: game.head, at: this.#options.clock.now()}].slice(-SAVES_MAX)}));
    }

    renameSave(id: string, save: string, name: string): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => (game.saves.some((item) => item.id === save) ? {...game, saves: game.saves.map((item) => (item.id === save ? {...item, name: name.trim()} : item))} : missing("save")));
    }

    deleteSave(id: string, save: string): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => (game.saves.some((item) => item.id === save) ? {...game, saves: game.saves.filter((item) => item.id !== save)} : missing("save")));
    }

    pick(id: string, node: string, picked: boolean): Promise<Done<Empty, Common | "picks-full">> {
        return this.#change<"picks-full">(id, (game) => {
            if (!game.nodes.some((item) => item.id === node)) return missing("node");
            const rest = game.picks.filter((item) => item !== node);
            if (!picked) return {...game, picks: rest};
            const wanted = new Set([...rest, node]);
            const chars = game.nodes.reduce((sum, item) => sum + (wanted.has(item.id) ? item.text.length : 0), 0);
            return chars > PICK_CHARS_MAX ? {ok: false, code: "picks-full", detail: {}} : {...game, picks: [...rest, node]};
        });
    }

    clearPicks(id: string): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => ({...game, picks: []}));
    }

    /** 按发生的先后交出采摘的段（`nodes` 就是生成的先后）。 */
    async picks(id: string): Promise<Done<PickView[], "not-found">> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        const stored = game === undefined ? undefined : this.#store.cards.get(game.cardId);
        if (game === undefined || stored === undefined) return missing("game");
        const wanted = new Set(game.picks);
        return done(game.nodes.filter((node) => wanted.has(node.id)).map((node) => ({node: node.id, kind: node.kind, speaker: speakerOf(game, stored.card, node.kind), text: node.text})));
    }

    switchLore(id: string, entry: string, state: "on" | "off" | null): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => {
            const switches = Object.fromEntries(Object.entries(game.switches).filter(([key]) => key !== entry));
            // 只收这张卡里有的条目，免得别的键越攒越多。
            const known = this.#store.cards.get(game.cardId)?.card.entries.some((item) => item.id === entry) === true;
            return {...game, switches: state === null || !known ? switches : {...switches, [entry]: state}};
        });
    }

    useProject(id: string, project: string | null): Promise<Done<Empty, Common>> {
        return this.#change(id, (game) => ({...game, project}));
    }

    // 走向

    turnTo(id: string, node: string): Promise<Done<Empty, Common | "busy">> {
        return this.#move(id, node, (game) => restoredLeaf(game, node));
    }

    goTo(id: string, node: string): Promise<Done<Empty, Common | "busy">> {
        return this.#move(id, node, () => node);
    }

    async say(id: string, as: "user" | "director", text: string): Promise<Done<Empty, Round>> {
        const said = await this.#beforeInput(id, as, text);
        const spoken = (game: Game): {readonly parent: string; readonly game: Game} => {
            const {game: claimed, carry} = claimHead(game);
            const one = this.#said(claimed, game.head, as, said);
            const node = {...one.node, ...carried(carry)};
            return {parent: node.id, game: {...one.game, nodes: [...claimed.nodes, node], head: node.id}};
        };
        // 没有模型时，只有骰子的一句照样掷：结果由程序给，不用等主持。
        if (as === "user" && this.#resolve()?.ok !== true && onlyDice(said) && !this.#rules(this.#store.games.get(id)).off.includes("dice")) return this.#change<"busy">(id, ({pendingSim: _left, ...game}) => {
            if (this.#engaged(game)) return BUSY;
            this.#failures.delete(id);
            return spoken(game).game;
        });
        return this.#begin(id, "reply", spoken);
    }

    proceed(id: string): Promise<Done<Empty, Round>> {
        const again = this.#failures.get(id)?.again ?? null;
        if (again !== null) return this.retry(id, again.node, again.hint, again.mode, true);
        // 上次推演完没写成的：照用那一份，掷出的点数也不变。
        return this.#begin(id, "continue", (game) => ({parent: game.head, game, sim: game.pendingSim?.again === null && game.pendingSim.parent === game.head ? game.pendingSim.sim : null}));
    }

    /** 掷推演要的那一次，接着写正文。点数先存下再写：写不成再试时还是它。 */
    rollCheck(id: string): Promise<Done<Empty, Round>> {
        return this.#resume(id, (game, sim) => this.#rolled(game, sim));
    }

    /** 放下这次检定，不往下写；重来时回到原来的那一版。 */
    skipCheck(id: string): Promise<Done<Empty, Common | "busy">> {
        return this.#change<"busy">(id, ({pendingSim, ...game}) => (this.#runs.has(id) ? BUSY : pendingSim === undefined || !awaiting(pendingSim.sim) ? missing("node") : game));
    }

    #resume(id: string, next: (game: Game, sim: Sim) => {readonly game: Game; readonly sim: Sim}): Promise<Done<Empty, Round>> {
        const again = this.#store.games.get(id)?.pendingSim?.again ?? null;
        return this.#begin(id, again === null ? "reply" : "retry", (game) => {
            const waiting = checkOf(game);
            return waiting === null ? missing("node") : {parent: waiting.parent, ...next(game, waiting.sim)};
        }, again, true);
    }

    #rolled(before: Game, sim: Sim): {readonly game: Game; readonly sim: Sim} {
        const check = sim.check!;
        const {game, roll} = this.#record(before, this.#throw(parseDice(check.expr) ?? parseDice(DEFAULT_DICE)!), check.visibility, check.who);
        return {game, sim: {...sim, roll}};
    }

    /** 正在生成，或停在一次检定上等玩家掷。 */
    #engaged(game: Game): boolean {
        return this.#runs.has(game.id) || checkOf(game) !== null;
    }

    /**
     * `hint` 是只给这一次的要求，加在请求最末尾，不留在局里。那一版是照推演写的时，缺省只换写法：同一份推演、同样的点数；
     * `resimulate` 才重新推演。`resume` 是上次没写成再试：已经推演完的不再推演。
     */
    retry(id: string, node: string, hint = "", mode: RetryMode = "restyle", resume = false): Promise<Done<Empty, Round>> {
        return this.#begin(id, "retry", (game) => {
            const target = game.nodes.find((item) => item.id === node && item.kind === "host");
            if (target === undefined) return missing("node");
            const left = resume && game.pendingSim?.again?.node === node ? game.pendingSim.sim : null;
            return {parent: target.parent, game, sim: left ?? (mode === "restyle" ? target.sim ?? null : null)};
        }, {node, hint: hint.trim(), ...(mode === "restyle" ? {} : {mode})});
    }

    async rewrite(id: string, node: string, text: string): Promise<Done<Empty, Round>> {
        await this.#store.load();
        const target = this.#store.games.get(id)?.nodes.find((item) => item.id === node);
        if (target === undefined) return missing(this.#store.games.has(id) ? "node" : "game");
        const next = (game: Game, node: GameNode): Game => ({...game, nodes: [...game.nodes, {...node, ...carried(target.carry)}], head: node.id});
        if (target.kind === "user" || target.kind === "director") {
            const {kind} = target;
            const words = await this.#beforeInput(id, kind, text);
            return this.#begin(id, "reply", (game) => {
                const spoken = this.#said(game, target.parent, kind, words);
                return {parent: spoken.node.id, game: next(spoken.game, spoken.node)};
            });
        }
        const twin: GameNode = {id: randomUUID(), parent: target.parent, kind: target.kind, text: text.trim(), at: this.#options.clock.now()};
        if (this.#engaged(this.#store.games.get(id)!)) return BUSY;
        const stored = await this.#change(id, ({pendingSim: _left, ...game}) => next(game, twin));
        if (stored.ok) this.#autoSettle(id, twin.id);
        return stored;
    }

    async stop(id: string): Promise<Done<Empty, "not-found">> {
        await this.#store.load();
        if (!this.#store.games.has(id)) return missing("game");
        this.#runs.get(id)?.controller.abort();
        return DONE;
    }

    // 整理

    async extract(id: string, nodes: readonly string[], signal: AbortSignal): Promise<Done<Candidate[], Round | "round-failed">> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        if (game === undefined) return missing("game");
        const wanted = new Set(nodes);
        const parts = game.nodes.filter((node) => wanted.has(node.id) && node.kind !== "director").map((node) => node.text);
        if (parts.length === 0) return missing("node");
        const model = this.#resolve();
        if (model === null || !model.ok) return unavailable(model);
        const tool = answerTool(EXTRACT_TOOL, "交回整理出来的设定。", {
            type: "object",
            properties: {items: {type: "array", items: {type: "object", properties: {name: {type: "string"}, kind: {type: "string", enum: [...KINDS]}, text: {type: "string"}}, required: ["name", "kind", "text"], additionalProperties: false}}},
            required: ["items"],
            additionalProperties: false,
        });
        const response = await callModel(model, {system: EXTRACT_RULES, messages: [{role: "user", text: extractMessage([parts.join("\n\n").slice(0, EXTRACT_CHARS_MAX)])}], cacheKey: scribeKey(id), signal: AbortSignal.any([signal, this.#stopping.signal]), tool});
        if (response.stopReason === "error" || response.stopReason === "aborted") {
            if (response.stopReason === "error") {
                this.#options.report("extract-failed", "提取设定的模型调用失败", {model: response.model || model.info.id, ...modelFailureLogFields(response.error)});
            }
            return {ok: false, code: "round-failed", detail: failureOf(response)};
        }
        const answer = response.toolCalls.find((item) => item.tool === EXTRACT_TOOL)?.args;
        if (!Value.Check(CandidatesSchema, answer)) return {ok: false, code: "round-failed", detail: {code: "empty-answer", detail: ""}};
        const seen = new Set<string>();
        const candidates: Candidate[] = [];
        for (const item of answer.items) {
            const name = item.name.trim().slice(0, NAME_MAX);
            const text = item.text.trim().slice(0, 4000);
            if (name === "" || text === "" || seen.has(name)) continue;
            seen.add(name);
            candidates.push({name, kind: KINDS.includes(item.kind) ? item.kind : KINDS[0]!, text});
            if (candidates.length >= CANDIDATES_MAX) break;
        }
        return done(candidates);
    }

    // 内部

    /** 玩家或导演的一段：清洗的结果当场冻结，骰子也在这时掷，之后重来用的是同一个点数。 */
    #said(before: Game, parent: string | null, kind: GameNode["kind"], text: string): {readonly node: GameNode; readonly game: Game} {
        const clean = cleanInput(text, this.#names(before), this.#rules(before), this.#options.roll);
        const {game, rolls} = this.#recordAll(before, clean.rolls);
        const input = {...clean, rolls};
        const plain = input.text === text.trim() && input.asides.length === 0 && input.rolls.length === 0;
        return {game, node: {id: randomUUID(), parent, kind, text: text.trim(), at: this.#options.clock.now(), ...(plain ? {} : {input})}};
    }

    #recordAll(before: Game, thrown: readonly ThrownDice[]): {readonly game: Game; readonly rolls: Roll[]} {
        let game = before;
        const rolls = thrown.map(({result, visibility}) => {
            const recorded = this.#record(game, result, visibility, before.player.name);
            game = recorded.game;
            return recorded.roll;
        });
        return {game, rolls};
    }

    /** 判成败、记进骰子记录；所有掷骰都从这里过。 */
    #record(game: Game, result: DiceResult, visibility: Visibility, roller: string): {readonly game: Game; readonly roll: Roll & {readonly id: string}} {
        return recordRoll(game, {result: {...result, outcome: this.#options.extensions.judge(result)}, visibility, roller, at: this.#options.clock.now()});
    }

    #throw(plan: DicePlan): DiceResult {
        return rollDice(plan, this.#options.roll);
    }

    /** 用户的规则加上没有关掉的规则包。 */
    #rules(game: Game | undefined): Rules {
        return this.#options.extensions.rulesWith(game?.rules ?? NO_RULES);
    }

    /** 存下之前先问插件；改得太长、改成空的都不算。正在生成时不问：这句话反正会被拒绝。 */
    async #beforeInput(id: string, as: "user" | "director", text: string): Promise<string> {
        await this.#store.load();
        const game = this.#store.games.get(id);
        if (game === undefined || this.#engaged(game)) return text;
        const event = await this.#options.extensions.hook("beforeInput", {game: id, as, text}, this.#stopping.signal, (now, answer) => {
            const next = answer["text"];
            return typeof next === "string" && next.trim() !== "" && next.length <= SAY_MAX ? {...now, text: next} : now;
        });
        return event.text;
    }

    /** 事后告诉插件一声：不挡住界面，停止应用时等它们完。 */
    #tell(work: Promise<unknown>): void {
        const told: Promise<void> = work.then(() => void this.#rounds.delete(told));
        this.#rounds.add(told);
    }

    #names(game: Game): Names {
        return {user: game.player.name, char: this.#store.cards.get(game.cardId)?.card.name ?? ""};
    }

    #notify(game: string | null): void {
        for (const listener of this.#changed) listener(game);
    }

    #writeFailed(error: unknown): Failed<"write-failed"> {
        this.#options.report("write-failed", "扮演的数据没有存下", {detail: String(error)});
        return {ok: false, code: "write-failed", detail: {detail: String((error as {code?: unknown}).code ?? "unknown")}};
    }

    #resolve(role: "main" | "fast" = "main", who = role === "main" ? "host" : "scribe"): ModelResolution | null {
        return this.#options.port?.resolve({settings: SETTINGS, purpose: "background", profile: `${ROLEPLAY_PLUGIN}.${who}`, role}) ?? null;
    }

    #autoSettle(id: string, node: string): void {
        if (this.#store.games.get(id)?.autoState === false) return;
        this.#settle(id, node);
        this.#notify(id);
    }

    #queued<T>(id: string, work: () => Promise<T>): Promise<T> {
        const next = (this.#queues.get(id) ?? Promise.resolve()).then(work, work);
        this.#queues.set(id, next);
        const clear = (): void => {
            if (this.#queues.get(id) === next) this.#queues.delete(id);
        };
        next.then(clear, clear);
        return next;
    }

    /** 排进这一局的队，从最新的一局算出新的、写盘、换上、通知。 */
    async #change<C extends Code = never>(id: string, next: (game: Game) => Game | Failed<Common | C>): Promise<Done<Empty, Common | C>> {
        await this.#store.load();
        return this.#queued<Done<Empty, Common | C>>(id, async () => {
            const game = this.#store.games.get(id);
            if (game === undefined) return missing("game");
            const changed = next(game);
            if ("ok" in changed) return changed;
            try {
                await this.#store.putGame({...changed, ...(changed.head === game.head ? {} : {activeChildByParent: remember(changed)}), updatedAt: this.#options.clock.now()});
            } catch (error) {
                return this.#writeFailed(error);
            }
            this.#notify(id);
            return DONE;
        });
    }

    async #move(id: string, node: string, head: (game: Game) => string): Promise<Done<Empty, Common | "busy">> {
        await this.#store.load();
        let to = node;
        const moved = await this.#change<"busy">(id, (game) => {
            if (this.#runs.has(id)) return BUSY;
            if (!game.nodes.some((item) => item.id === node)) return missing("node");
            this.#failures.delete(id);
            to = head(game);
            const {pendingSim: _left, ...rest} = game;
            return {...rest, head: to};
        });
        if (moved.ok) this.#tell(this.#options.extensions.hook("onRewind", {game: id, node: to}, this.#stopping.signal));
        return moved;
    }

    /** 开始一轮：先认模型、占住这一局、存下发言，再放回调用方；回复在后台生成。 */
    async #begin(id: string, kind: RunKind, prepare: (game: Game) => {readonly parent: string | null; readonly game: Game; readonly sim?: Sim | null} | Failed<"not-found">, again: Again | null = null, answering = false): Promise<Done<Empty, Round>> {
        await this.#store.load();
        const before = this.#store.games.get(id);
        if (before === undefined) return missing("game");
        if (this.#runs.has(id) || this.#stopping.signal.aborted || (!answering && checkOf(before) !== null)) return BUSY;
        const model = this.#resolve();
        if (model === null || !model.ok) return unavailable(model);
        const run: Run = {kind, parent: before.head, text: "", folding: false, simulating: false, sim: null, again, controller: new AbortController()};
        this.#runs.set(id, run);
        const stored = await this.#change(id, (game) => {
            const prepared = prepare(game);
            if ("ok" in prepared) return prepared;
            run.parent = prepared.parent;
            run.sim = prepared.sim ?? null;
            this.#failures.delete(id);
            const {pendingSim: _left, ...rest} = prepared.game;
            return run.sim === null ? rest : {...rest, pendingSim: {parent: run.parent, again, sim: run.sim}};
        });
        if (!stored.ok) {
            this.#runs.delete(id);
            this.#notify(id);
            return stored;
        }
        const round = this.#round(id, run, model).finally(() => this.#rounds.delete(round));
        this.#rounds.add(round);
        return DONE;
    }

    async #round(id: string, run: Run, model: Resolved): Promise<void> {
        let failure: RoundFailure | null = null;
        let lore: string[] = [];
        let usage: TurnUsage | null = null;
        let partial = false;
        let thought = "";
        let cancelPush: (() => void) | null = null;
        const push = (): void => {
            cancelPush = null;
            for (const listener of this.#streaming) listener(id, cleanStream(run.text, this.#rules(this.#store.games.get(id))));
        };
        try {
            const game = this.#store.games.get(id)!;
            const card = clipped(this.#store.cards.get(game.cardId)!.card);
            const path = pathTo(game, run.parent);
            const again = game.nodes.find((node) => node.id === run.again?.node);
            const span = await this.#fold(id, run, model, path);
            if (span === null) throw new Aborted();
            const world = await this.#worldHits(game, path);
            // 接着往下写时用户刚改的几项还没认下，也要让主持看到；重来用和上一版同样的状态。
            const loose = again !== undefined ? again.carry ?? [] : game.head === run.parent ? looseAt(game, path.at(-1)) : [];
            const moment = this.#moment(game, path, loose);
            const choice = chooseLore(card, scanText(path), budgetFor(model), moment.switches);
            lore = [...choice.steady, ...choice.moving].slice(0, NODE_LORE_MAX).map((hit) => hit.entry.id);
            const epoch = span.epoch?.id ?? 0;
            const supplies = await this.#supplies(id, span, path, moment.vars, run.controller.signal);
            const parts = {supplies, state: moment.text, events: moment.events, knowledge: knowledgeText(moment.state, game.player.name, "narrator"), card, player: game.player, steady: choice.steady, moving: choice.moving, world, recap: span.epoch?.text ?? "", history: span.rest, hint: run.again?.hint ?? ""};
            if (run.sim === null && game.mode === "simulate") {
                run.sim = await this.#simulate(id, run, model, moment, hostPrompt(parts), choice.moving, world, path);
                if (run.controller.signal.aborted) throw new Aborted();
                if (run.sim !== null && awaiting(run.sim)) {
                    this.#runs.delete(id);
                    this.#notify(id);
                    return;
                }
            }
            const note = await this.#options.extensions.notes("beforeNarrate", {game: id, recent: scanText(path), vars: moment.vars}, run.controller.signal);
            if (run.controller.signal.aborted) throw new Aborted();
            const {messages, zones} = hostPrompt({...parts, supplies: {...supplies, tail: [...supplies.tail, ...(note === "" ? [] : [note])]}, sim: run.sim === null ? "" : simText(run.sim)});
            const response = await callModel(model, {system: HOST_RULES, messages, cacheKey: hostKey(id, epoch), signal: run.controller.signal, onText: (text) => {
                run.text += text;
                cancelPush ??= this.#options.clock.schedule(push, STREAM_MS);
            }});
            const {input, output, cacheRead, cacheWrite, complete} = response.usage;
            usage = {input, output, cacheRead, cacheWrite, complete, epoch, zones};
            const answer = answerText(response);
            // 出错或停下的回复里不一定带着已经流出来的文字。
            if (answer.trim() !== "") run.text = answer;
            thought = response.content.flatMap((block) => (block.kind === "thinking" && block.redacted !== true ? [block.text.trim()] : [])).join("\n\n");
            partial = response.stopReason !== "stop" && response.stopReason !== "tool";
            if (response.stopReason === "error") {
                failure = failureOf(response);
                this.#options.report("round-failed", "这一轮没有完成", {model: response.model || model.info.id, ...modelFailureLogFields(response.error)});
            }
        } catch (error) {
            partial = true;
            if (!(error instanceof Aborted)) {
                failure = {code: "provider", detail: ""};
                this.#options.report("round-failed", "这一轮没有完成", {detail: sanitizeErrorSummary(error instanceof Error ? error.message : String(error))});
            }
        }
        (cancelPush as (() => void) | null)?.();
        const raw = run.text.trim();
        const now = this.#store.games.get(id)!;
        const clean = cleanReply(raw, this.#names(now), this.#rules(now));
        const {text} = clean;
        thought = [thought, clean.thought].filter((part) => part !== "").join("\n\n").slice(0, THOUGHT_MAX);
        if (failure === null && text === "" && !run.controller.signal.aborted) failure = {code: "empty-answer", detail: ""};
        // 出错时丢掉半截文字：重试会从头再写，留着像一段写完的回复。用户自己停下的才留。
        if (failure === null && text !== "") {
            const node: GameNode = {id: randomUUID(), parent: run.parent, kind: "host", text, at: this.#options.clock.now(), ...(partial ? {partial: true} : {}), ...(lore.length === 0 ? {} : {lore}), ...(usage === null ? {} : {usage}), ...(raw === text ? {} : {rawText: raw}), ...(thought === "" ? {} : {thought}), ...(run.sim === null ? {} : {sim: run.sim, pendingState: {status: "ready", changes: run.sim.state, at: this.#options.clock.now(), ...(run.sim.roll === undefined ? {} : {more: true})}})};
            const stored = await this.#change(id, ({pendingSim: _done, ...game}) => {
                // 不说话接着写时，上一段的状态到这里才认下：没写成就还能改。
                const {game: claimed, carry} = run.again === null && game.head === run.parent ? claimHead(game) : {game, carry: game.nodes.find((item) => item.id === run.again?.node)?.carry};
                return {...claimed, nodes: [...claimed.nodes, {...node, ...carried(carry)}], head: node.id};
            });
            if (!stored.ok) failure = {code: stored.code, detail: ""};
            else {
                // 没有检定时推演已经把变化定完了，不用再记。
                if (!partial && now.autoState !== false && (run.sim === null || run.sim.roll !== undefined)) this.#settle(id, node.id);
                this.#tell(this.#options.extensions.hook("afterTurnCommit", {game: id, node: node.id, text}, this.#stopping.signal));
            }
        }
        // 存完再放开：窗口取到的不会是既没有正在写、也没有新的一段。
        this.#runs.delete(id);
        if (failure !== null) this.#failures.set(id, {...failure, again: run.again});
        this.#notify(id);
    }

    /**
     * 这一轮用哪份前情、带哪些原文；历史到了高水位就先折一次。折好的先存下再用：以后每轮都从同一份字节开始。用户停下时交回 null，
     * 摘要请求没成时用各段的头一句代替，不挡住这一轮，原来的段都还在局里。
     */
    async #fold(id: string, run: Run, model: Resolved, path: readonly GameNode[]): Promise<Span | null> {
        const game = this.#store.games.get(id)!;
        const span = spanOf(game, path);
        const count = foldCount(span.rest, (node) => messageOf(node).text.length, watermarksFor(Math.max(HISTORY_MIN, model.info.contextWindow - REPLY_TOKENS - MATERIAL_CHARS)));
        if (count === 0) return span;
        const folded = span.rest.slice(0, count);
        const previous = span.epoch?.text ?? "";
        run.folding = true;
        this.#notify(id);
        let text = "";
        try {
            const response = await callModel(model, {system: RECAP_RULES, messages: [{role: "user", text: recapMessage(previous, folded, game.player.name)}], cacheKey: scribeKey(id), signal: AbortSignal.any([run.controller.signal, AbortSignal.timeout(RECAP_MS)])});
            if (response.stopReason === "stop") text = answerText(response).trim().slice(0, RECAP_MAX);
            else {
                const fields = response.stopReason === "error" ? modelFailureLogFields(response.error) : null;
                this.#options.report("recap-failed", "更早的情节没有摘成，改用各段的头一句", {
                    ...(fields ?? {}),
                    code: response.error?.kind ?? response.stopReason,
                    ...(fields?.code === undefined ? {} : {errorCode: fields.code}),
                    model: response.model || model.info.id,
                });
            }
        } catch (error) {
            this.#options.report("recap-failed", "更早的情节没有摘成，改用各段的头一句", {detail: sanitizeErrorSummary(error instanceof Error ? error.message : String(error))});
        }
        run.folding = false;
        if (run.controller.signal.aborted) return null;
        const degraded = text === "";
        const upTo = folded.at(-1)!.id;
        const stored = await this.#change(id, (now) => {
            const epoch: Epoch = {id: Math.max(0, ...(now.epochs ?? []).map((item) => item.id)) + 1, upTo, text: degraded ? digest(previous, folded) : text, at: this.#options.clock.now(), ...(degraded ? {degraded} : {})};
            return {...now, epochs: [...(now.epochs ?? []), epoch]};
        });
        // 没存下也照用这一份，免得这一轮超长；下一轮再折。
        if (!stored.ok) return {epoch: {id: (span.epoch?.id ?? 0) + 1, upTo, text: degraded ? digest(previous, folded) : text, at: 0}, rest: span.rest.slice(count)};
        return spanOf(this.#store.games.get(id)!, path);
    }

    /**
     * 请裁判推演这一段，结论先存下再往下走。要检定的停在这里等玩家掷；玩家不该知道的检定当场掷完。推演没成时交回 null，
     * 这一轮改按叙事优先写。
     */
    async #simulate(id: string, run: Run, model: Resolved, moment: Moment, host: HostPrompt, lore: readonly LoreHit[], world: readonly WorldHit[], path: readonly GameNode[]): Promise<Sim | null> {
        const game = this.#store.games.get(id)!;
        const {extensions} = this.#options;
        const {signal} = run.controller;
        const player = game.player.name;
        run.simulating = true;
        this.#notify(id);
        try {
            const note = await extensions.notes("beforeSimulate", {game: id, recent: scanText(path), vars: moment.vars}, signal);
            const messages = arbiterPrompt({host, state: moment.text, events: moment.events, knowledge: knowledgeText(moment.state, player, "arbiter"), lore, world, player, said: path.at(-1), guidance: game.ruleset?.guidance ?? "", vars: varGuide(moment.spec), note});
            const fast = this.#resolve("fast", "arbiter");
            const chars = messages.reduce((sum, message) => sum + message.text.length, 0);
            // 快的模型窗口常常小些：装不下就用主持的。
            const usable = fast?.ok === true && chars + REPLY_TOKENS < fast.info.contextWindow ? fast : model;
            const response = await callModel(usable, {system: ARBITER_RULES, messages, cacheKey: arbiterKey(id), signal: AbortSignal.any([signal, AbortSignal.timeout(ARBITER_MS)]), tool: answerTool(ARBITER_TOOL, "交回这一段的推演。", ARBITER_ANSWER)});
            if (signal.aborted) return null;
            const read = response.stopReason === "error" || response.stopReason === "aborted" ? null : readSim(randomUUID(), response.toolCalls.find((item) => item.tool === ARBITER_TOOL)?.args, {spec: moment.spec, dice: game.ruleset?.dice ?? DEFAULT_DICE, player});
            if (read === null) {
                const fields = response.stopReason === "error" ? modelFailureLogFields(response.error) : null;
                this.#options.report("simulate-failed", "这一段没有推演成，直接写正文", {
                    ...(fields ?? {}),
                    code: response.error?.kind ?? response.stopReason,
                    ...(fields?.code === undefined ? {} : {errorCode: fields.code}),
                    model: response.model || usable.info.id,
                });
                return null;
            }
            const said = await extensions.notes("afterSimulate", {game: id, brief: read.brief, check: read.check?.expr ?? null}, signal);
            if (signal.aborted) return null;
            let sim: Sim = said === "" ? read : {...read, note: said};
            const stored = await this.#change(id, (now) => {
                let next = now;
                if (sim.check?.visibility === "dm_only") ({game: next, sim} = this.#rolled(now, sim));
                return {...next, pendingSim: {parent: run.parent, again: run.again, sim}};
            });
            // 没存下的不用：点数不在记录里，玩家也掷不了。
            return stored.ok ? sim : null;
        } catch (error) {
            if (!signal.aborted) this.#options.report("simulate-failed", "这一段没有推演成，直接写正文", {detail: sanitizeErrorSummary(error instanceof Error ? error.message : String(error))});
            return null;
        } finally {
            run.simulating = false;
            this.#notify(id);
        }
    }

    /**
     * 别的插件给这一轮补充的资料。前两区按前情的编号冻结在局里：同一份前情期间照用，请求的前缀才一字不差；装了、停了插件才重问。
     * 本轮的每次现问，放在末尾。
     */
    async #supplies(id: string, span: Span, path: readonly GameNode[], vars: Moment["vars"], signal: AbortSignal): Promise<{fixed: string[]; recap: string[]; tail: string[]}> {
        const {extensions} = this.#options;
        const game = this.#store.games.get(id)!;
        const facts = {game: id, card: this.#store.cards.get(game.cardId)?.card.name ?? "", player: game.player.name};
        const from = extensions.suppliers();
        const epoch = String(span.epoch?.id ?? 0);
        let kept = game.supplies?.[epoch];
        if ((kept?.from ?? []).join("\n") !== from.join("\n")) {
            kept = {from, fixed: await extensions.supplements({...facts, tier: "static"}, signal), recap: await extensions.supplements({...facts, tier: "epoch", recap: span.epoch?.text ?? ""}, signal)};
            // 停下时问到一半的不算数。
            if (signal.aborted) throw new Aborted();
            const fresh = kept;
            await this.#change(id, (now) => ({...now, supplies: {...now.supplies, [epoch]: fresh}}));
        }
        const recent = scanText(path);
        const moving = await extensions.supplements({...facts, tier: "volatile", recent, vars}, signal);
        if (signal.aborted) throw new Aborted();
        const textsOf = (items: readonly Supplement[] = []): string[] => items.map((item) => item.text);
        return {fixed: textsOf(kept?.fixed), recap: textsOf(kept?.recap), tail: textsOf(moving)};
    }

    async #worldHits(game: Game, path: readonly GameNode[]): Promise<WorldHit[]> {
        const {project} = game;
        if (project === null) return [];
        const now = this.#options.clock.now();
        let cached = this.#world.get(project);
        if (cached === undefined || now - cached.at >= WORLD_TTL_MS) {
            cached = {at: now, items: this.#options.world(project, this.#stopping.signal).catch(() => null)};
            this.#world.set(project, cached);
        }
        return matchWorld((await cached.items) ?? [], scanText(path));
    }
}

const BLANK_CARD: StoredCard["card"] = {format: "json", spec: "v2", name: "", nickname: "", description: "", personality: "", scenario: "", openings: [], examples: "", instructions: "", creatorNotes: "", creator: "", version: "", tags: [], entries: []};

/** 把作者改过的文字写回卡里：表单上没有的（触发关系、优先级、带来的正则与变量）照旧。文字照原样存，只把 `{{char}}` 换成名字。 */
function written(before: StoredCard["card"], draft: CardDraft): StoredCard["card"] {
    const name = plainName(draft.name) || before.name || "未命名";
    const prose = (text: string): string => text.replace(/\r\n?/gu, "\n").replace(/\{\{char\}\}/giu, name).trim();
    const known = new Map(before.entries.map((entry) => [entry.id, entry]));
    return {
        ...before,
        name,
        creator: plainName(draft.creator),
        tags: [...new Set(draft.tags.map((tag) => plainName(tag, 24)).filter((tag) => tag !== ""))],
        description: prose(draft.description),
        personality: prose(draft.personality),
        scenario: prose(draft.scenario),
        examples: prose(draft.examples),
        openings: draft.openings.map(prose).map((text) => ({title: openingTitle(text), text})),
        entries: draft.entries === null ? before.entries : draft.entries.map(({id, constant, enabled, ...entry}) => ({
            ...(known.get(id ?? "") ?? {id: `lore-${randomUUID()}`, secondary: [], logic: "any" as const, priority: 0}),
            name: plainName(entry.name), keys: [...new Set(entry.keys.map((key) => plainName(key)).filter((key) => key !== ""))], constant, enabled, text: prose(entry.text),
        })),
    };
}

const summaryOf = ({id, card, cover, removed, importedAt}: StoredCard): CardSummary => ({id, name: card.name, creator: card.creator, tags: card.tags.slice(0, 20), cover, entries: card.entries.length, openings: card.openings.length, excerpt: excerptOf(card.openings[0]?.text ?? card.description, 90), removed, importedAt});

interface Moment {
    readonly spec: VarSpec;
    readonly state: StageState;
    readonly text: string;
    readonly events: string;
    readonly switches: Game["switches"];
    readonly vars: Readonly<Record<string, VarValue>>;
}

/** 给窗口的检定与结果；还没掷、玩家不该知道的是 null。 */
function checkedFor(game: Game, sim: Sim | null | undefined): RolledCheck | null {
    if (sim === null || sim === undefined || sim.check === null || sim.roll === undefined) return null;
    const [roll] = rollsForPlayer(game, [sim.roll]);
    return roll === undefined ? null : {...sim.check, roll};
}

/** 停在一次检定上等玩家掷的那一份；没有是 null。 */
const checkOf = ({pendingSim}: Game): NonNullable<Game["pendingSim"]> | null => (awaiting(pendingSim?.sim) ? pendingSim! : null);

const unavailable = (model: ModelResolution | null): Failed<"model-unavailable"> => ({ok: false, code: "model-unavailable", detail: {code: model === null || model.ok ? "no-model" : model.code}});

const canSettle = (node: GameNode): boolean => (node.kind === "host" || node.kind === "opening") && node.settled === undefined;
const carried = (carry: readonly StateChange[] | undefined): Pick<GameNode, "carry"> => (carry === undefined || carry.length === 0 ? {} : {carry: [...carry]});

/** 已经从这一段往下演过：它的状态认下了，或后面接着别的段。 */
const passed = (game: Game, node: GameNode): boolean => node.settled !== undefined || game.nodes.some((other) => other.parent === node.id);

/** 酒馆的“直接生成”：提示词是卡片当场写的，只在用户开了兼容时有。 */
export const TAVERN_SLOT = "tavern.raw";
const NO_FRONTEND: {readonly on: boolean; readonly compat: boolean; readonly grants: CardGrants} = {on: false, compat: false, grants: {}};
const CARD_TOKENS = 2000;
const CARD_MS = 60_000;
const CARD_TEXT_CHARS = 8000;
const CARD_TURNS = 12;
const CARD_TURN_CHARS = 1200;
/** 太短的秘密原文（一个名字、一个字）盖掉会把平常的话也盖花。 */
const SECRET_MATCH_MIN = 4;

const wantsOf = ({capabilities}: StoredFrontend): CardGrant[] => CARD_GRANTS.filter((grant) => capabilities.includes(grant));

/** 整份里出现的这几段原文都换掉。 */
function covered(value: unknown, hidden: readonly string[]): unknown {
    if (typeof value === "string") return hidden.reduce((text, secret) => text.replaceAll(secret, "〔不知道〕"), value);
    if (Array.isArray(value)) return value.map((item) => covered(item, hidden));
    if (typeof value === "object" && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, covered(item, hidden)]));
    return value;
}

const REFUSED: Readonly<Partial<Record<Code, string>>> = {"busy": "主持还在写", "model-unavailable": "没有能用的模型", "write-failed": "没有存下来"};
const unable = (code: Code): StageRefusal => ({ok: false, reason: "busy", message: REFUSED[code] ?? "这会儿做不了"});

/** 用户在开始写之前停下。 */
class Aborted extends Error {}

const clipped = (card: TavernCard): TavernCard => ({...card, description: card.description.slice(0, CARD_FIELD_MAX), personality: card.personality.slice(0, CARD_FIELD_MAX), scenario: card.scenario.slice(0, CARD_FIELD_MAX)});

/** 小窗口的模型按比例少带设定；一个汉字约一个 token。 */
function budgetFor(model: ModelResolution | null): LoreBudget {
    const share = model?.ok === true ? Math.min(1, model.info.contextWindow / 100_000) : 1;
    return {constant: Math.floor(LORE_BUDGET.constant * share), triggered: Math.floor(LORE_BUDGET.triggered * share)};
}

function loreView(card: TavernCard, switches: Game["switches"], path: readonly GameNode[], budget: LoreBudget, world: readonly WorldHit[], chosen: Game["switches"]): LoreView {
    const match = chooseLore(card, scanText(path), budget, switches);
    const hits = [...match.steady, ...match.moving];
    const row = (entry: TavernCard["entries"][number], state: LoreRow["state"], words: readonly string[]): LoreRow => ({id: entry.id, name: entry.name, text: excerptOf(entry.text, ROW_CHARS), chars: entry.text.length, state, words: words.slice(0, 8).map((word) => word.slice(0, 60))});
    const listed = new Set([...hits, ...match.dropped].map((hit) => hit.entry.id));
    const idle = card.entries.filter((entry) => !listed.has(entry.id) && entry.text.trim() !== "");
    // 用户停用的排在没触发的前面：要能找回来。
    const off = idle.filter((entry) => chosen[entry.id] === "off");
    const rest = idle.filter((entry) => chosen[entry.id] !== "off");
    return {
        chars: match.chars + world.reduce((sum, hit) => sum + hit.text.length, 0),
        limit: budget.constant + budget.triggered,
        rows: [
            ...hits.map((hit) => row(hit.entry, hit.reason, hit.matched)),
            ...world.map((hit): LoreRow => ({id: hit.id, name: hit.name, text: excerptOf(hit.text, ROW_CHARS), chars: hit.text.length, state: "project", words: [...hit.words]})),
            ...match.dropped.map((hit) => row(hit.entry, "dropped", hit.matched)),
            ...off.map((entry) => row(entry, "off", entry.keys)),
            ...rest.slice(0, IDLE_ROWS_MAX).map((entry) => row(entry, "idle", entry.keys)),
        ],
        more: Math.max(0, rest.length - IDLE_ROWS_MAX),
    };
}

function cacheView(game: Game, path: readonly GameNode[]): GameView["cache"] {
    const {epoch, rest} = spanOf(game, path);
    const used = path.flatMap((node) => (node.usage === undefined ? [] : [node.usage]));
    const sum = (key: "input" | "cacheRead" | "cacheWrite"): number => used.reduce((total, usage) => total + usage[key], 0);
    return {
        last: used.at(-1) ?? null,
        average: hitRateOf({input: sum("input"), cacheRead: sum("cacheRead"), cacheWrite: sum("cacheWrite")}),
        epoch: {id: epoch?.id ?? 0, folded: path.length - rest.length, degraded: epoch?.degraded === true},
    };
}
