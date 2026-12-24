/**
 * 扮演的核心（docs/specs/roleplay/trial.md）：卡库、局、一轮的运行与整理。远程服务与路由都经它。
 *
 * 并发：一局的改动按局排队，每次改动从最新的一局算出新的一局，写盘成功才换进内存、才通知窗口。一轮占着 `#runs` 里这一局的位置，
 * 从收下发言之前占到回复存完之后，所以生成期间别的走向改动都得到 `busy`；停下、采摘、存档不占它。
 */

import {randomUUID} from "node:crypto";

import type {CoreSettings, ModelPort, ModelResolution} from "@notnotype/nb-harness/kernel/contracts";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {fillUser, LORE_BUDGET} from "@notnotype/nb-tavern-card";
import type {LoreBudget, TavernCard} from "@notnotype/nb-tavern-card";
import {Type} from "typebox";
import {Value} from "typebox/value";

import type {EntriesItem} from "nbook/plugins/canon/shared/contracts";
import {ENTRY_KINDS} from "nbook/plugins/canon/shared/contracts";

import {CANDIDATES_MAX, EDIT_MAX, EXTRACT_CHARS_MAX, hitRateOf, NAME_MAX, PICK_CHARS_MAX, ROLEPLAY_PLUGIN, VIEW_CHARS_MAX, VIEW_NODES_MAX} from "../shared/contracts";
import type {Candidate, CardDetail, CardSummary, GameView, Library, LoreRow, LoreView, PickView, Player, RoundFailure, StageNode, TurnUsage} from "../shared/contracts";
import {NO_RULES} from "../shared/rules";
import type {RuleProblem, Rules} from "../shared/rules";
import {digest, foldCount, RECAP_MAX, spanOf, watermarksFor} from "./epochs";
import type {Span} from "./epochs";
import {PendingImports} from "./imports";
import {chooseLore} from "./lore";
import {answerText, answerTool, callModel, failureOf, hostKey, REPLY_TOKENS, scribeKey} from "./model-call";
import type {Resolved} from "./model-call";
import {EXTRACT_RULES, extractMessage, HOST_RULES, hostPrompt, messageOf, RECAP_RULES, recapMessage, scanText, speakerOf} from "./prompt";
import {cleanInput, cleanReply, cleanStream, ruleProblem, runCustom, THOUGHT_MAX} from "./rules";
import type {Names} from "./rules";
import type {Epoch, Game, GameNode, Report, RoleplayStore, StoredCard} from "./store";
import {excerptOf, leaves, pathTo, remember, restoredLeaf, roundsOf, siblingsOf} from "./tree";
import {matchWorld} from "./world-notes";
import type {ReadWorld, WorldHit} from "./world-notes";

interface Details {
    readonly "not-found": {what: "card" | "game" | "node" | "save"};
    readonly "busy": Empty;
    readonly "model-unavailable": {code: string};
    readonly "write-failed": {detail: string};
    readonly "import-expired": Empty;
    readonly "picks-full": Empty;
    readonly "bad-rule": {rule: string; problem: RuleProblem};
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
const EXTRACT_TOOL = "roleplay.answer";
/** 流式文字至多这么频繁地推给窗口：再快人眼看不出，白占链路。 */
const STREAM_MS = 80;
/** 历史之外给资料与规则留的字数。 */
const MATERIAL_CHARS = 45_000;
const HISTORY_MIN = 8000;
/** 折前情不能一直拖着这一轮：到时按没摘成处理。 */
const RECAP_MS = 90_000;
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
interface Again {
    readonly node: string;
    readonly hint: string;
}
interface Run {
    readonly kind: RunKind;
    /** 回复接在哪一段后面；生成期间显示的走向停在它。 */
    parent: string | null;
    text: string;
    /** 正在折前情，还没开始写。 */
    folding: boolean;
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
    /** 掷一颗骰子：交回 1 到 `sides`。 */
    readonly roll: (sides: number) => number;
}

export class RoleplayService {
    readonly imports: PendingImports;
    readonly #options: RoleplayServiceOptions;
    readonly #store: RoleplayStore;
    readonly #runs = new Map<string, Run>();
    readonly #failures = new Map<string, RoundFailure & {readonly again: Again | null}>();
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
        const failure = this.#failures.get(id);
        const model = this.#resolve();
        const path = pathTo(game, run === undefined ? game.head : run.parent);
        const end = before === undefined ? path.length : path.findIndex((node) => node.id === before);
        if (end < 0) return missing("node");
        const rules = game.rules ?? NO_RULES;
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
            return {id: node.id, parent: node.parent, kind: node.kind, text: node.text, at: node.at, partial: node.partial === true, place: at + 1, siblings: siblings.length, previous: siblings[at - 1]?.id ?? null, next: siblings[at + 1]?.id ?? null, picked: picks.has(node.id), lore: (node.lore ?? []).flatMap((entry) => names.get(entry) ?? []), thought: node.thought ?? "", rolls: node.input?.rolls ?? [], shown: hasDisplay ? this.#shown(node, rules) : null};
        });
        const world = await this.#worldHits(game, path);
        const ends = leaves(game);
        return done({
            id,
            name: game.name,
            card: summaryOf(stored),
            player: game.player,
            nodes,
            earlier: from,
            head: game.head,
            rounds: roundsOf(path),
            branches: ends.slice(0, BRANCHES_MAX).map((leaf) => ({node: leaf.id, excerpt: excerptOf(leaf.text), rounds: roundsOf(pathTo(game, leaf.id)), at: leaf.at, current: leaf.id === game.head})),
            saves: [...game.saves],
            picks: game.picks.length,
            lore: loreView(stored.card, game, path, budgetFor(model), world),
            project: game.project,
            run: run === undefined ? null : {kind: run.kind, text: cleanStream(run.text, rules), folding: run.folding},
            failure: failure === undefined ? null : {code: failure.code, detail: failure.detail},
            model: model === null ? {name: null, problem: "no-model"} : model.ok ? {name: model.info.id, problem: null} : {name: null, problem: model.code},
            rules,
            cache: cacheView(game, path),
        });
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
            return {...game, rules};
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
        return this.#move(id, node, (game) => restoredLeaf(game, node));
    }

    goTo(id: string, node: string): Promise<Done<Empty, Common | "busy">> {
        return this.#move(id, node, () => node);
    }

    say(id: string, as: "user" | "director", text: string): Promise<Done<Empty, Round>> {
        return this.#begin(id, "reply", (game) => {
            const node = this.#said(game, game.head, as, text);
            return {parent: node.id, game: {...game, nodes: [...game.nodes, node], head: node.id}};
        });
    }

    proceed(id: string): Promise<Done<Empty, Round>> {
        const again = this.#failures.get(id)?.again ?? null;
        if (again !== null) return this.retry(id, again.node, again.hint);
        return this.#begin(id, "continue", (game) => ({parent: game.head, game}));
    }

    /** `hint` 是只给这一次的要求，加在请求最末尾，不留在局里。 */
    retry(id: string, node: string, hint = ""): Promise<Done<Empty, Round>> {
        return this.#begin(id, "retry", (game) => {
            const target = game.nodes.find((item) => item.id === node && item.kind === "host");
            return target === undefined ? missing("node") : {parent: target.parent, game};
        }, {node, hint: hint.trim()});
    }

    async rewrite(id: string, node: string, text: string): Promise<Done<Empty, Round>> {
        await this.#store.load();
        const target = this.#store.games.get(id)?.nodes.find((item) => item.id === node);
        if (target === undefined) return missing(this.#store.games.has(id) ? "node" : "game");
        const said = target.kind === "user" || target.kind === "director";
        const twin: GameNode = said ? this.#said(this.#store.games.get(id)!, target.parent, target.kind, text) : {id: randomUUID(), parent: target.parent, kind: target.kind, text: text.trim(), at: this.#options.clock.now()};
        const next = (game: Game): Game => ({...game, nodes: [...game.nodes, twin], head: twin.id});
        if (said) return this.#begin(id, "reply", (game) => ({parent: twin.id, game: next(game)}));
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
        const tool = answerTool(EXTRACT_TOOL, "交回整理出来的设定。", {
            type: "object",
            properties: {items: {type: "array", items: {type: "object", properties: {name: {type: "string"}, kind: {type: "string", enum: [...KINDS]}, text: {type: "string"}}, required: ["name", "kind", "text"], additionalProperties: false}}},
            required: ["items"],
            additionalProperties: false,
        });
        const response = await callModel(model, {system: EXTRACT_RULES, messages: [{role: "user", text: extractMessage([parts.join("\n\n").slice(0, EXTRACT_CHARS_MAX)])}], cacheKey: scribeKey(id), signal: AbortSignal.any([signal, this.#stopping.signal]), tool});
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

    /** 玩家或导演的一段：清洗的结果当场冻结，骰子也在这时掷，之后重来用的是同一个点数。 */
    #said(game: Game, parent: string | null, kind: GameNode["kind"], text: string): GameNode {
        const input = cleanInput(text, this.#names(game), game.rules ?? NO_RULES, this.#options.roll);
        const plain = input.text === text.trim() && input.asides.length === 0 && input.rolls.length === 0;
        return {id: randomUUID(), parent, kind, text: text.trim(), at: this.#options.clock.now(), ...(plain ? {} : {input})};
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
        return this.#change<"busy">(id, (game) => {
            if (this.#runs.has(id)) return BUSY;
            if (!game.nodes.some((item) => item.id === node)) return missing("node");
            this.#failures.delete(id);
            return {...game, head: head(game)};
        });
    }

    /** 开始一轮：先认模型、占住这一局、存下发言，再放回调用方；回复在后台生成。 */
    async #begin(id: string, kind: RunKind, prepare: (game: Game) => {readonly parent: string | null; readonly game: Game} | Failed<"not-found">, again: Again | null = null): Promise<Done<Empty, Round>> {
        await this.#store.load();
        if (!this.#store.games.has(id)) return missing("game");
        if (this.#runs.has(id) || this.#stopping.signal.aborted) return BUSY;
        const model = this.#resolve();
        if (model === null || !model.ok) return unavailable(model);
        const run: Run = {kind, parent: this.#store.games.get(id)!.head, text: "", folding: false, again, controller: new AbortController()};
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
        let usage: TurnUsage | null = null;
        let partial = false;
        let thought = "";
        let cancelPush: (() => void) | null = null;
        const push = (): void => {
            cancelPush = null;
            for (const listener of this.#streaming) listener(id, cleanStream(run.text, this.#store.games.get(id)?.rules ?? NO_RULES));
        };
        try {
            const game = this.#store.games.get(id)!;
            const card = clipped(this.#store.cards.get(game.cardId)!.card);
            const path = pathTo(game, run.parent);
            const span = await this.#fold(id, run, model, path);
            if (span === null) throw new Aborted();
            const choice = chooseLore(card, scanText(path), budgetFor(model), game.switches);
            const world = await this.#worldHits(game, path);
            lore = [...choice.steady, ...choice.moving].slice(0, NODE_LORE_MAX).map((hit) => hit.entry.id);
            const epoch = span.epoch?.id ?? 0;
            const {messages, zones} = hostPrompt({card, player: game.player, steady: choice.steady, moving: choice.moving, world, recap: span.epoch?.text ?? "", history: span.rest, hint: run.again?.hint ?? ""});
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
            if (response.stopReason === "error") failure = failureOf(response);
        } catch (error) {
            partial = true;
            if (!(error instanceof Aborted)) {
                failure = {code: "provider", detail: ""};
                this.#options.report("round-failed", "这一轮没有完成", {detail: String(error)});
            }
        }
        (cancelPush as (() => void) | null)?.();
        const raw = run.text.trim();
        const now = this.#store.games.get(id)!;
        const clean = cleanReply(raw, this.#names(now), now.rules ?? NO_RULES);
        const {text} = clean;
        thought = [thought, clean.thought].filter((part) => part !== "").join("\n\n").slice(0, THOUGHT_MAX);
        if (failure === null && text === "" && !run.controller.signal.aborted) failure = {code: "empty-answer", detail: ""};
        // 出错时丢掉半截文字：重试会从头再写，留着像一段写完的回复。用户自己停下的才留。
        if (failure === null && text !== "") {
            const node: GameNode = {id: randomUUID(), parent: run.parent, kind: "host", text, at: this.#options.clock.now(), ...(partial ? {partial: true} : {}), ...(lore.length === 0 ? {} : {lore}), ...(usage === null ? {} : {usage}), ...(raw === text ? {} : {rawText: raw}), ...(thought === "" ? {} : {thought})};
            const stored = await this.#change(id, (game) => ({...game, nodes: [...game.nodes, node], head: node.id}));
            if (!stored.ok) failure = {code: stored.code, detail: ""};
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
            else this.#options.report("recap-failed", "更早的情节没有摘成，改用各段的头一句", {code: response.error?.kind ?? response.stopReason});
        } catch (error) {
            this.#options.report("recap-failed", "更早的情节没有摘成，改用各段的头一句", {detail: String(error)});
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

/** 用户在开始写之前停下。 */
class Aborted extends Error {}

const clipped = (card: TavernCard): TavernCard => ({...card, description: card.description.slice(0, FIELD_CHARS), personality: card.personality.slice(0, FIELD_CHARS), scenario: card.scenario.slice(0, FIELD_CHARS)});

/** 小窗口的模型按比例少带设定；一个汉字约一个 token。 */
function budgetFor(model: ModelResolution | null): LoreBudget {
    const share = model?.ok === true ? Math.min(1, model.info.contextWindow / 100_000) : 1;
    return {constant: Math.floor(LORE_BUDGET.constant * share), triggered: Math.floor(LORE_BUDGET.triggered * share)};
}

function loreView(card: TavernCard, game: Game, path: readonly GameNode[], budget: LoreBudget, world: readonly WorldHit[]): LoreView {
    const match = chooseLore(card, scanText(path), budget, game.switches);
    const hits = [...match.steady, ...match.moving];
    const row = (entry: TavernCard["entries"][number], state: LoreRow["state"], words: readonly string[]): LoreRow => ({id: entry.id, name: entry.name, text: excerptOf(entry.text, ROW_CHARS), chars: entry.text.length, state, words: words.slice(0, 8).map((word) => word.slice(0, 60))});
    const listed = new Set([...hits, ...match.dropped].map((hit) => hit.entry.id));
    const idle = card.entries.filter((entry) => !listed.has(entry.id) && entry.text.trim() !== "");
    // 用户停用的排在没触发的前面：要能找回来。
    const off = idle.filter((entry) => game.switches[entry.id] === "off");
    const rest = idle.filter((entry) => game.switches[entry.id] !== "off");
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
