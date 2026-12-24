/**
 * 接住别的插件经 `roleplay.*` 贡献点带来的东西（docs/specs/roleplay/trial.md 输出 31、32）：按 `order` 再按贡献 id 排好，调用时限时、
 * 出错只记诊断。一个插件坏了，这一轮照样往下走，只是不带它的那一份。
 */

import {randomInt} from "node:crypto";

import type {TSchema} from "typebox";
import {Value} from "typebox/value";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import type {ContributionHandle, ContributionPointDefinition, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {DiceResult, Outcome} from "../shared/dice";
import {CARD_SERVICE_BYTES_MAX, HOOK_MS, HOOK_NOTE_MAX, regexRulesPoint, ROLEPLAY_CARD_SERVICES_POINT, ROLEPLAY_CONTEXT_POINT, ROLEPLAY_DICE_POINT, ROLEPLAY_HOOKS_POINT, ROLEPLAY_REGEX_POINT, ROLEPLAY_RULESETS_POINT} from "../shared/points";
import type {CacheTier, CardServicesDeclaration, CardServicesImplementation, ContextContributorDeclaration, ContextContributorImplementation, ContextInput, DiceProviderDeclaration, DiceProviderImplementation, RegexRulesDeclaration, RulesetDeclaration, TurnHook, TurnHooksDeclaration, TurnHooksImplementation} from "../shared/points";
import type {CustomRule, Rules} from "../shared/rules";
import type {StageResult} from "./card-gateway";
import {estimateTokens} from "./prompt";
import {ruleProblem} from "./rules";
import type {Report} from "./store";

const CONTEXT_MS = 3000;
const CARD_SERVICE_MS = 10_000;

/** 声明里的规则能不能编译在登记时核对：RE2 没有回溯，过大的程序不收，所以别的插件带来的规则也不会卡住一轮。 */
export const checkedRegexPoint: ContributionPointDefinition<RegexRulesDeclaration> = {
    ...regexRulesPoint,
    validate: ({declaration}) => {
        for (const [index, rule] of declaration.rules.entries()) {
            const problem = ruleProblem({pattern: rule.pattern, ignoreCase: rule.ignoreCase === true});
            if (problem !== null) return `第 ${String(index + 1)} 条规则用不了（${problem}）：${rule.pattern}`;
        }
        return null;
    },
};

type Handle<D, I> = ContributionHandle<D, I>;

class Received<D extends {readonly order?: number}, I = unknown> {
    #handles: readonly Handle<D, I>[] = [];

    constructor(readonly changed: () => void) {}

    list(): readonly Handle<D, I>[] {
        return this.#handles;
    }

    receiver(): ContributionReceiver<D, I> {
        return {
            published: (handle) => {
                this.#handles = [...this.#handles.filter((other) => other.id !== handle.id), handle].sort((a, b) => (a.declaration.order ?? 100) - (b.declaration.order ?? 100) || (a.id < b.id ? -1 : 1));
                this.changed();
            },
            revoke: (handle) => {
                const left = this.#handles.filter((other) => other !== handle);
                if (left.length === this.#handles.length) return;
                this.#handles = left;
                this.changed();
            },
        };
    }
}

export interface Supplement {
    readonly id: string;
    readonly text: string;
}

export class Extensions {
    readonly #contexts: Received<ContextContributorDeclaration, ContextContributorImplementation>;
    readonly #hooks: Received<TurnHooksDeclaration, TurnHooksImplementation>;
    readonly #packs: Received<RegexRulesDeclaration>;
    readonly #rulesets: Received<RulesetDeclaration>;
    readonly #dice: Received<DiceProviderDeclaration, DiceProviderImplementation>;
    readonly #services: Received<CardServicesDeclaration, CardServicesImplementation>;
    readonly #listeners = new Set<() => void>();
    /** 同一份规则合上规则包以后总是同一个对象：显示阶段按对象认要不要重算。 */
    #merged = new WeakMap<Rules, Rules>();

    constructor(readonly clock: RuntimeClock, readonly report: Report) {
        const changed = (): void => {
            this.#merged = new WeakMap();
            for (const listener of this.#listeners) listener();
        };
        this.#contexts = new Received(changed);
        this.#hooks = new Received(changed);
        this.#packs = new Received(changed);
        this.#rulesets = new Received(changed);
        this.#dice = new Received(changed);
        this.#services = new Received(changed);
    }

    receivers() {
        return {
            [ROLEPLAY_CARD_SERVICES_POINT]: this.#services.receiver(),
            [ROLEPLAY_CONTEXT_POINT]: this.#contexts.receiver(),
            [ROLEPLAY_DICE_POINT]: this.#dice.receiver(),
            [ROLEPLAY_HOOKS_POINT]: this.#hooks.receiver(),
            [ROLEPLAY_REGEX_POINT]: this.#packs.receiver(),
            [ROLEPLAY_RULESETS_POINT]: this.#rulesets.receiver(),
        };
    }

    /** 装上、停掉一个插件：窗口里的规则包名单与显示规则的结果都要重取。 */
    onChanged(listener: () => void): () => void {
        this.#listeners.add(listener);
        return () => this.#listeners.delete(listener);
    }

    rulesets(): readonly {readonly id: string; readonly declaration: RulesetDeclaration}[] {
        return this.#rulesets.list();
    }

    packs(): readonly {readonly id: string; readonly declaration: RegexRulesDeclaration}[] {
        return this.#packs.list();
    }

    /** 用户自写的规则在前，规则包在后。 */
    rulesWith(rules: Rules): Rules {
        let merged = this.#merged.get(rules);
        if (merged === undefined) {
            const packed = this.#packs.list().filter((pack) => rules.offPacks?.includes(pack.id) !== true).flatMap((pack) => pack.declaration.rules.map((rule, index): CustomRule => ({id: `${pack.id}#${String(index)}`, name: pack.id, pattern: rule.pattern, replace: rule.replace, ignoreCase: rule.ignoreCase === true, stage: rule.stage, on: true})));
            merged = packed.length === 0 ? rules : {...rules, custom: [...rules.custom, ...packed]};
            this.#merged.set(rules, merged);
        }
        return merged;
    }

    /** 前两区要问的贡献：这份名单变了（装了、停了插件）才重问。 */
    suppliers(): string[] {
        return this.#contexts.list().filter((handle) => handle.declaration.cacheTier !== "volatile").map((handle) => handle.id);
    }

    /** 这一区的补充，按次序各自截到声明的份额。 */
    async supplements(input: ContextInput, signal: AbortSignal): Promise<Supplement[]> {
        const wanted = this.#contexts.list().filter((handle) => handle.declaration.cacheTier === (input.tier satisfies CacheTier));
        const texts = await Promise.all(wanted.map(async (handle) => {
            const text = await this.#limited(handle, "contribute", CONTEXT_MS, signal, (inner) => handle.implementation().contribute(input, inner));
            return typeof text === "string" ? {id: handle.id, text: fit(text.trim(), handle.declaration.tokens)} : null;
        }));
        return texts.filter((item): item is Supplement => item !== null && item.text !== "");
    }

    /** 依次走一个时机，每个插件看到的是前一个改过的事件；`take` 收下一份回答、交回给下一个的事件。 */
    async hook<Name extends TurnHook, Event extends Parameters<NonNullable<TurnHooksImplementation[Name]>>[0]>(name: Name, event: Event, signal: AbortSignal, take: (event: Event, answer: Readonly<Record<string, unknown>>) => Event = (now) => now): Promise<Event> {
        let now = event;
        for (const handle of this.#hooks.list()) {
            const answer = await this.#limited(handle, name, handle.declaration.timeoutMs ?? HOOK_MS, signal, () => {
                const hooks = handle.implementation() as Readonly<Record<string, ((event: unknown) => unknown) | undefined>>;
                return hooks[name]?.(now);
            });
            if (typeof answer === "object" && answer !== null) now = take(now, answer as Readonly<Record<string, unknown>>);
        }
        return now;
    }

    /** 走一个只交回说明的时机，把几句说明并起来。 */
    async notes<Name extends "beforeSimulate" | "afterSimulate" | "beforeNarrate">(name: Name, event: Parameters<NonNullable<TurnHooksImplementation[Name]>>[0], signal: AbortSignal): Promise<string> {
        const notes: string[] = [];
        await this.hook(name, event, signal, (now, answer) => {
            if (typeof answer["note"] === "string" && answer["note"].trim() !== "") notes.push(answer["note"].trim().slice(0, HOOK_NOTE_MAX));
            return now;
        });
        return notes.join("\n");
    }

    /** 掷一颗：排在最前的来源，它不行时用内置的。 */
    face = (sides: number): number => {
        const [handle] = this.#dice.list();
        if (handle === undefined) return randomInt(1, sides + 1);
        try {
            const value = handle.implementation().face(sides);
            if (Number.isInteger(value) && value >= 1 && value <= sides) return value;
            this.report("extension-failed", "一个骰子来源交回的点数不对，改用内置的", {contribution: handle.id, sides, value});
        } catch (error) {
            this.report("extension-failed", "一个骰子来源出错了，改用内置的", {contribution: handle.id, detail: String(error)});
        }
        return randomInt(1, sides + 1);
    };

    judge(result: DiceResult): Outcome | null {
        const [handle] = this.#dice.list();
        if (handle === undefined) return result.outcome;
        try {
            return handle.implementation().judge?.({expr: result.text, dice: result.dice, total: result.total, outcome: result.outcome}) ?? result.outcome;
        } catch (error) {
            this.report("extension-failed", "一个骰子来源判成败时出错了，照内置的判", {contribution: handle.id, detail: String(error)});
            return result.outcome;
        }
    }

    /**
     * 卡片调用一个插件方法。没有这个方法与没写明 `cardCallable` 的说法一样：不告诉卡片装了什么。回答写成 JSON 再交出，函数、引用都带不走。
     */
    async callService(game: string, service: string, method: string, args: unknown, signal: AbortSignal): Promise<StageResult<unknown>> {
        const handle = this.#services.list().find((item) => item.id === service);
        const declared = handle?.declaration.methods.find((item) => item.name === method);
        if (handle === undefined || declared?.cardCallable !== true) return {ok: false, reason: "forbidden", message: "没有开放给卡片的这个方法"};
        let sound = false;
        try {
            sound = declared.args === undefined ? args === undefined : Value.Check(declared.args as TSchema, args);
        } catch (error) {
            this.report("extension-failed", "一个方法声明的参数形状用不了", {contribution: handle.id, step: method, detail: String(error)});
        }
        if (!sound) return {ok: false, reason: "schema", message: "参数的形状不对"};
        const answer = await this.#limited(handle, `call:${method}`, CARD_SERVICE_MS, signal, async (inner) => {
            const text = JSON.stringify((await handle.implementation().call(method, args, {game, signal: inner})) ?? null);
            if (text.length > CARD_SERVICE_BYTES_MAX) throw new Error("回答太大");
            return {value: JSON.parse(text) as unknown};
        }) as {readonly value: unknown} | null;
        return answer === null ? {ok: false, reason: "busy", message: "这个方法没有答上来"} : {ok: true, value: answer.value};
    }

    /** 限时调用插件：到时、停下、抛错都交回 null。到时以后它自己还在跑也没人等它。 */
    async #limited(handle: Handle<unknown, unknown>, what: string, ms: number, signal: AbortSignal, work: (signal: AbortSignal) => unknown): Promise<unknown> {
        const controller = new AbortController();
        const stop = (): void => controller.abort();
        if (signal.aborted) return null;
        signal.addEventListener("abort", stop, {once: true});
        let late = false;
        const cancel = this.clock.schedule(() => {
            late = true;
            stop();
        }, ms);
        try {
            const stopped = new Promise<null>((resolve) => controller.signal.addEventListener("abort", () => resolve(null), {once: true}));
            // 放进 async 里：同步抛的错也落到下面的 catch。
            const answer = await Promise.race([(async () => work(controller.signal))(), stopped]);
            if (late) this.report("extension-failed", "一个扩展没有按时答，这一轮跳过它", {contribution: handle.id, step: what, ms});
            return answer;
        } catch (error) {
            this.report("extension-failed", "一个扩展出错了，这一轮跳过它", {contribution: handle.id, step: what, detail: String(error)});
            return null;
        } finally {
            cancel();
            signal.removeEventListener("abort", stop);
        }
    }
}

/** 从末尾截到份额之内。 */
function fit(text: string, tokens: number): string {
    // 四个字符至少算一个 token，先截到不可能更多的长度，再按比例收。
    let kept = text.slice(0, tokens * 4);
    while (kept !== "" && estimateTokens(kept) > tokens) kept = kept.slice(0, Math.min(kept.length - 1, Math.floor(kept.length * tokens / estimateTokens(kept))));
    return kept;
}
