/**
 * 扮演的核心（docs/specs/roleplay/trial.md）：卡库、局、一轮的运行与整理。远程服务与路由都经它。
 *
 * 并发：一局的改动按局排队，每次改动从最新的一局算出新的一局，写盘成功才换进内存、才通知窗口。一轮占着 `#runs` 里这一局的位置，
 * 从收下发言之前占到回复存完之后，所以生成期间别的走向改动都得到 `busy`；停下、采摘、存档不占它。
 */

import {randomUUID} from "node:crypto";

import type {CoreSettings, JsonValue, ModelPort, ModelRequest, ModelResolution, ModelResponse, ToolDeclaration} from "@notnotype/nb-harness/kernel/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {fillUser, LORE_BUDGET, matchLore} from "@notnotype/nb-tavern-card";
import type {LoreBudget, LoreMatch, TavernCard} from "@notnotype/nb-tavern-card";
import {Type} from "typebox";
import {Value} from "typebox/value";

import type {EntriesItem} from "nbook/plugins/canon/shared/contracts";
import {ENTRY_KINDS} from "nbook/plugins/canon/shared/contracts";

import {CANDIDATES_MAX, EXTRACT_CHARS_MAX, NAME_MAX, PICK_CHARS_MAX, ROLEPLAY_PLUGIN, VIEW_CHARS_MAX, VIEW_NODES_MAX} from "../shared/contracts";
import type {Candidate, CardDetail, CardSummary, GameView, Library, LoreRow, LoreView, PickView, Player, RoundFailure, StageNode} from "../shared/contracts";
import {PendingImports} from "./imports";
import {EXTRACT_RULES, extractMessage, HOST_RULES, hostMessages, scanText, speakerOf} from "./prompt";
import type {PromptMessage} from "./prompt";
import type {Game, GameNode, Report, RoleplayStore, StoredCard} from "./store";
import {excerptOf, latestLeaf, leaves, pathTo, roundsOf, siblingsOf} from "./tree";
import {matchWorld} from "./world-notes";
import type {ReadWorld, WorldHit} from "./world-notes";

interface Details {
    readonly "not-found": {what: "card" | "game" | "node" | "save"};
    readonly "busy": Empty;
    readonly "model-unavailable": {code: string};
    readonly "write-failed": {detail: string};
    readonly "import-expired": Empty;
    readonly "picks-full": Empty;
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
const missing = (what: "card" | "game" | "node" | "save"): Failed<"not-found"> => ({ok: false, code: "not-found", detail: {what}});
const BUSY: Failed<"busy"> = {ok: false, code: "busy", detail: {}};

const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const ORIGIN = {kind: "fixed", by: "kernel"} as const;
const EXTRACT_TOOL = "roleplay.answer";
/** 思考型模型的思考也算在里面，给短了会只思考、没有正文。 */
const REPLY_TOKENS = 16_000;
/** 流式文字至多这么频繁地推给窗口：再快人眼看不出，白占链路。 */
const STREAM_MS = 80;
/** 历史之外给资料与规则留的字数。 */
const MATERIAL_CHARS = 45_000;
const HISTORY_MIN = 8000;
const HISTORY_MAX = 120_000;
/** 人物、性格、场景每项至多带这么多字。 */
const FIELD_CHARS = 30_000;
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
    readonly controller: AbortController;
}

export interface RoleplayServiceOptions {
    readonly store: RoleplayStore;
    readonly clock: RuntimeClock;
    readonly port: ModelPort | null;
    readonly world: ReadWorld;
    readonly report: Report;
}

type Resolved = Extract<ModelResolution, {ok: true}>;

export class RoleplayService {
    readonly imports: PendingImports;
    readonly #options: RoleplayServiceOptions;
    readonly #store: RoleplayStore;
    readonly #runs = new Map<string, Run>();
    readonly #failures = new Map<string, RoundFailure>();
    readonly #queues = new Map<string, Promise<unknown>>();
    readonly #rounds = new Set<Promise<void>>();
    readonly #changed = new Set<(game: string | null) => void>();
    readonly #streaming = new Set<(game: string, text: string) => void>();
    readonly #world = new Map<string, {readonly at: number; readonly items: Promise<readonly EntriesItem[] | null>}>();
    readonly #stopping = new AbortController();

    constructor(options: RoleplayServiceOptions) {
        this.#options = options;
        this.#store = options.store;
        this.imports = new PendingImports(options.clock);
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
            openings: card.openings.slice(0, 50).map((opening) => ({title: opening.title.slice(0, 200), text: opening.text.slice(0, 3000)})),
        });
    }

    async confirmImport(token: string): Promise<Done<{card: string}, "import-expired" | "write-failed">> {
        await this.#store.load();
        const pending = this.imports.take(token);
        if (pending === null) return {ok: false, code: "import-expired", detail: {}};
        const card: StoredCard = {version: 1, id: randomUUID(), fileName: pending.fileName, importedAt: this.#options.clock.now(), cover: pending.card.format === "png", removed: pending.removed, card: pending.card};
        try {
            await this.#store.addCard(card, pending.bytes);
        } catch (error) {
            this.imports.putBack(token, pending);
            return this.#writeFailed(error);
        }
        this.#notify(null);
        return done({card: card.id});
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
        const opening = input.opening === null ? undefined : stored.card.openings[input.opening];
        const node: GameNode | null = opening === undefined ? null : {id: randomUUID(), parent: null, kind: "opening", text: fillUser(opening.text, player.name), at: now};
        const game: Game = {version: 1, id: randomUUID(), cardId: stored.id, name: input.name.trim(), player, createdAt: now, updatedAt: now, nodes: node === null ? [] : [node], head: node?.id ?? null, switches: {}, saves: [], picks: [], project: null};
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
        const model = this.#resolve();
        const path = pathTo(game, run === undefined ? game.head : run.parent);
        const end = before === undefined ? path.length : path.findIndex((node) => node.id === before);
        if (end < 0) return missing("node");
        let from = end;
        for (let chars = 0; from > 0 && end - from < VIEW_NODES_MAX; from -= 1) {
            chars += path[from - 1]!.text.length;
            if (chars > VIEW_CHARS_MAX && from < end) break;
        }
        const picks = new Set(game.picks);
        const names = new Map(stored.card.entries.map((entry) => [entry.id, entry.name]));
        const nodes = path.slice(from, end).map((node): StageNode => {
            const siblings = siblingsOf(game, node);
            const at = siblings.findIndex((other) => other.id === node.id);
            return {id: node.id, kind: node.kind, text: node.text, at: node.at, partial: node.partial === true, place: at + 1, siblings: siblings.length, previous: siblings[at - 1]?.id ?? null, next: siblings[at + 1]?.id ?? null, picked: picks.has(node.id), lore: (node.lore ?? []).flatMap((entry) => names.get(entry) ?? [])};
        });
        const world = await this.#worldHits(game, path);
        const ends = leaves(game);
        const current = game.head === null ? null : latestLeaf(game, game.head);
        return done({
            id,
            name: game.name,
            card: summaryOf(stored),
            player: game.player,
            nodes,
            earlier: from,
            head: game.head,
            branches: ends.slice(0, BRANCHES_MAX).map((leaf) => ({node: leaf.id, excerpt: excerptOf(leaf.text), rounds: roundsOf(pathTo(game, leaf.id)), at: leaf.at, current: leaf.id === current})),
            saves: [...game.saves],
            picks: game.picks.length,
            lore: loreView(stored.card, game, path, budgetFor(model), world),
            project: game.project,
            run: run === undefined ? null : {kind: run.kind, text: run.text},
            failure: this.#failures.get(id) ?? null,
            model: model === null ? {name: null, problem: "no-model"} : model.ok ? {name: model.info.id, problem: null} : {name: null, problem: model.code},
        });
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
        return this.#move(id, node, (game) => latestLeaf(game, node));
    }

    goTo(id: string, node: string): Promise<Done<Empty, Common | "busy">> {
        return this.#move(id, node, () => node);
    }

    say(id: string, as: "user" | "director", text: string): Promise<Done<Empty, Round>> {
        return this.#begin(id, "reply", (game) => {
            const node: GameNode = {id: randomUUID(), parent: game.head, kind: as, text: text.trim(), at: this.#options.clock.now()};
            return {parent: node.id, game: {...game, nodes: [...game.nodes, node], head: node.id}};
        });
    }

    proceed(id: string): Promise<Done<Empty, Round>> {
        return this.#begin(id, "continue", (game) => ({parent: game.head, game}));
    }

    retry(id: string, node: string): Promise<Done<Empty, Round>> {
        return this.#begin(id, "retry", (game) => {
            const target = game.nodes.find((item) => item.id === node && item.kind === "host");
            return target === undefined ? missing("node") : {parent: target.parent, game};
        });
    }

    async rewrite(id: string, node: string, text: string): Promise<Done<Empty, Round>> {
        await this.#store.load();
        const target = this.#store.games.get(id)?.nodes.find((item) => item.id === node);
        if (target === undefined) return missing(this.#store.games.has(id) ? "node" : "game");
        const twin: GameNode = {id: randomUUID(), parent: target.parent, kind: target.kind, text: text.trim(), at: this.#options.clock.now()};
        const next = (game: Game): Game => ({...game, nodes: [...game.nodes, twin], head: twin.id});
        if (target.kind === "user" || target.kind === "director") return this.#begin(id, "reply", (game) => ({parent: twin.id, game: next(game)}));
        if (this.#runs.has(id)) return BUSY;
        return this.#change(id, next);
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
        const tool: ToolDeclaration = {
            id: EXTRACT_TOOL,
            description: "交回整理出来的设定。",
            parameters: {
                type: "object",
                properties: {items: {type: "array", items: {type: "object", properties: {name: {type: "string"}, kind: {type: "string", enum: [...KINDS]}, text: {type: "string"}}, required: ["name", "kind", "text"], additionalProperties: false}}},
                required: ["items"],
                additionalProperties: false,
            } as unknown as {readonly [key: string]: JsonValue},
            provider: ROLEPLAY_PLUGIN,
            version: "1",
            finish: true,
            concurrency: "exclusive",
            strict: false,
            effect: "read",
        };
        const response = await call(model, EXTRACT_RULES, [{role: "user", text: extractMessage([parts.join("\n\n").slice(0, EXTRACT_CHARS_MAX)])}], AbortSignal.any([signal, this.#stopping.signal]), () => undefined, tool);
        if (response.stopReason === "error" || response.stopReason === "aborted") return {ok: false, code: "round-failed", detail: failureOf(response)};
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

    #notify(game: string | null): void {
        for (const listener of this.#changed) listener(game);
    }

    #writeFailed(error: unknown): Failed<"write-failed"> {
        this.#options.report("write-failed", "扮演的数据没有存下", {detail: String(error)});
        return {ok: false, code: "write-failed", detail: {detail: String((error as {code?: unknown}).code ?? "unknown")}};
    }

    #resolve(): ModelResolution | null {
        return this.#options.port?.resolve({settings: SETTINGS, purpose: "background", profile: `${ROLEPLAY_PLUGIN}.host`, role: "main"}) ?? null;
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
                await this.#store.putGame({...changed, updatedAt: this.#options.clock.now()});
            } catch (error) {
                return this.#writeFailed(error);
            }
            this.#notify(id);
            return DONE;
        });
    }

    async #move(id: string, node: string, head: (game: Game) => string): Promise<Done<Empty, Common | "busy">> {
        await this.#store.load();
        return this.#change<"busy">(id, (game) => {
            if (this.#runs.has(id)) return BUSY;
            if (!game.nodes.some((item) => item.id === node)) return missing("node");
            this.#failures.delete(id);
            return {...game, head: head(game)};
        });
    }

    /** 开始一轮：先认模型、占住这一局、存下发言，再放回调用方；回复在后台生成。 */
    async #begin(id: string, kind: RunKind, prepare: (game: Game) => {readonly parent: string | null; readonly game: Game} | Failed<"not-found">): Promise<Done<Empty, Round>> {
        await this.#store.load();
        if (!this.#store.games.has(id)) return missing("game");
        if (this.#runs.has(id) || this.#stopping.signal.aborted) return BUSY;
        const model = this.#resolve();
        if (model === null || !model.ok) return unavailable(model);
        const run: Run = {kind, parent: this.#store.games.get(id)!.head, text: "", controller: new AbortController()};
        this.#runs.set(id, run);
        const stored = await this.#change(id, (game) => {
            const prepared = prepare(game);
            if ("ok" in prepared) return prepared;
            run.parent = prepared.parent;
            this.#failures.delete(id);
            return prepared.game;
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
        let partial = false;
        let cancelPush: (() => void) | null = null;
        const push = (): void => {
            cancelPush = null;
            for (const listener of this.#streaming) listener(id, run.text);
        };
        try {
            const game = this.#store.games.get(id)!;
            const card = clipped(this.#store.cards.get(game.cardId)!.card);
            const history = pathTo(game, run.parent);
            const budget = budgetFor(model);
            const match = matchLore(card.entries, scanText(history), budget, game.switches);
            const world = await this.#worldHits(game, history);
            lore = match.hits.slice(0, NODE_LORE_MAX).map((hit) => hit.entry.id);
            const last = history.at(-1);
            const messages = hostMessages({
                card,
                player: game.player,
                history,
                lore: match,
                world,
                proceed: last !== undefined && (last.kind === "host" || last.kind === "opening"),
                historyChars: Math.min(HISTORY_MAX, Math.max(HISTORY_MIN, model.info.contextWindow - REPLY_TOKENS - MATERIAL_CHARS)),
            });
            const response = await call(model, HOST_RULES, messages, run.controller.signal, (text) => {
                run.text += text;
                cancelPush ??= this.#options.clock.schedule(push, STREAM_MS);
            });
            const answer = response.content.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("");
            // 出错或停下的回复里不一定带着已经流出来的文字。
            if (answer.trim() !== "") run.text = answer;
            partial = response.stopReason !== "stop" && response.stopReason !== "tool";
            if (response.stopReason === "error") failure = failureOf(response);
            else if (response.stopReason !== "aborted" && run.text.trim() === "") failure = {code: "empty-answer", detail: ""};
        } catch (error) {
            partial = true;
            failure = {code: "provider", detail: ""};
            this.#options.report("round-failed", "这一轮没有完成", {detail: String(error)});
        }
        (cancelPush as (() => void) | null)?.();
        const text = run.text.trim();
        // 出错时丢掉半截文字：重试会从头再写，留着像一段写完的回复。用户自己停下的才留。
        if (failure === null && text !== "") {
            const node: GameNode = {id: randomUUID(), parent: run.parent, kind: "host", text, at: this.#options.clock.now(), ...(partial ? {partial: true} : {}), ...(lore.length === 0 ? {} : {lore})};
            const stored = await this.#change(id, (game) => ({...game, nodes: [...game.nodes, node], head: node.id}));
            if (!stored.ok) failure = {code: stored.code, detail: ""};
        }
        // 存完再放开：窗口取到的不会是既没有正在写、也没有新的一段。
        this.#runs.delete(id);
        if (failure !== null) this.#failures.set(id, failure);
        this.#notify(id);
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

const summaryOf = ({id, card, cover, removed, importedAt}: StoredCard): CardSummary => ({id, name: card.name, creator: card.creator, tags: card.tags.slice(0, 20), cover, entries: card.entries.length, openings: card.openings.length, excerpt: excerptOf(card.openings[0]?.text ?? card.description, 90), removed, importedAt});

const unavailable = (model: ModelResolution | null): Failed<"model-unavailable"> => ({ok: false, code: "model-unavailable", detail: {code: model === null || model.ok ? "no-model" : model.code}});

/** 只交类别与已遮盖过密钥的短说明。 */
const failureOf = (response: ModelResponse): RoundFailure => ({code: response.stopReason === "aborted" ? "aborted" : (response.error?.kind ?? "provider"), detail: (response.error?.message ?? "").slice(0, 300)});

const clipped = (card: TavernCard): TavernCard => ({...card, description: card.description.slice(0, FIELD_CHARS), personality: card.personality.slice(0, FIELD_CHARS), scenario: card.scenario.slice(0, FIELD_CHARS)});

/** 小窗口的模型按比例少带设定；一个汉字约一个 token。 */
function budgetFor(model: ModelResolution | null): LoreBudget {
    const share = model?.ok === true ? Math.min(1, model.info.contextWindow / 100_000) : 1;
    return {constant: Math.floor(LORE_BUDGET.constant * share), triggered: Math.floor(LORE_BUDGET.triggered * share)};
}

function loreView(card: TavernCard, game: Game, path: readonly GameNode[], budget: LoreBudget, world: readonly WorldHit[]): LoreView {
    const match: LoreMatch = matchLore(card.entries, scanText(path), budget, game.switches);
    const row = (entry: TavernCard["entries"][number], state: LoreRow["state"], words: readonly string[]): LoreRow => ({id: entry.id, name: entry.name, text: excerptOf(entry.text, ROW_CHARS), chars: entry.text.length, state, words: words.slice(0, 8).map((word) => word.slice(0, 60))});
    const listed = new Set([...match.hits, ...match.dropped].map((hit) => hit.entry.id));
    const idle = card.entries.filter((entry) => !listed.has(entry.id) && entry.text.trim() !== "");
    // 用户停用的排在没触发的前面：要能找回来。
    const off = idle.filter((entry) => game.switches[entry.id] === "off");
    const rest = idle.filter((entry) => game.switches[entry.id] !== "off");
    return {
        chars: match.chars + world.reduce((sum, hit) => sum + hit.text.length, 0),
        limit: budget.constant + budget.triggered,
        rows: [
            ...match.hits.map((hit) => row(hit.entry, hit.reason, hit.matched)),
            ...world.map((hit): LoreRow => ({id: hit.id, name: hit.name, text: excerptOf(hit.text, ROW_CHARS), chars: hit.text.length, state: "project", words: [...hit.words]})),
            ...match.dropped.map((hit) => row(hit.entry, "dropped", hit.matched)),
            ...off.map((entry) => row(entry, "off", entry.keys)),
            ...rest.slice(0, IDLE_ROWS_MAX).map((entry) => row(entry, "idle", entry.keys)),
        ],
        more: Math.max(0, rest.length - IDLE_ROWS_MAX),
    };
}

/** 发一次请求。除整理的 `answer` 外没有任何工具（输出 16）。 */
function call(model: Resolved, system: string, messages: readonly PromptMessage[], signal: AbortSignal, onText: (text: string) => void, tool?: ToolDeclaration): Promise<ModelResponse> {
    const request: ModelRequest = {
        purpose: "background",
        model: model.info.id,
        params: {maxTokens: Math.min(REPLY_TOKENS, model.info.maxOutput ?? REPLY_TOKENS)},
        headers: {},
        system: [{kind: "text", text: system, origin: ORIGIN}],
        messages: messages.map(({role, text}) => ({role, content: [{kind: "text", text, origin: ORIGIN}]})),
        tools: tool === undefined ? [] : [tool],
        ...(tool === undefined ? {} : {toolChoice: {tool: tool.id}}),
    };
    return model.call(request, signal, (delta) => {
        if (delta.part === "text") onText(delta.text);
    });
}
