/**
 * 卡片界面的权限网关（docs/specs/roleplay/trial.md 输出 40、41）：卡片要做的每一件事都到这里判，窗口只管传话。先看方法认不认识，再看
 * 卡声明过没有、用户允许了没有，再核对参数与额度，最后才动手。挡下的记进这一局的拦截记录；记录与额度只在内存里，重启应用就没了。
 */

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";
import {Value} from "typebox/value";

import {CARD_CALLS} from "../shared/card-client";
import type {CardAnswer, CardBlock, CardCall, CardErrorKind, CardGrant, CardReport, CardRoll, CardSnapshot, VarOp} from "../shared/card-client";
import type {CardAuditView} from "../shared/contracts";
import type {VarValue} from "../shared/vars";

/** 停在同一段时每件事至多做几次；换了一段重新算。 */
export const CARD_QUOTA: Readonly<Record<Exclude<CardCall, "getSnapshot">, number>> = {fillDraft: 30, rollDice: 10, patchVars: 40, submitAction: 3, generateScoped: 2, callPluginService: 20};
/**
 * 两次替玩家说话至少隔这么久。浏览器里“刚点过”的状态约留 5 秒，比它长，点一下就只够说一句。
 */
export const SUBMIT_GAP_MS = 6000;
const BURST_MS = 10_000;
const BURST_MAX = 60;
const ROWS_MAX = 50;
/** 一张卡刷出很多条拦截时，窗口不用每条都重取一次。 */
const NOTIFY_MS = 300;

/** 做不成的原因：参数不对、这一段已经往下演过、这会儿做不了。 */
export type StageRefusal = {readonly ok: false; readonly reason: "schema" | "claimed" | "forbidden" | "busy"; readonly message: string};
export type StageResult<T> = {readonly ok: true; readonly value: T} | StageRefusal;

export interface CardAccess {
    readonly on: boolean;
    readonly declared: readonly CardGrant[];
    readonly grants: Readonly<Partial<Record<CardGrant, boolean>>>;
    /** 停在哪一段；额度按它算。 */
    readonly head: string | null;
}
/** 网关能让局做的事；每一件自己再核对一遍局的状态。 */
export interface CardStage {
    access(game: string): Promise<CardAccess | null>;
    snapshot(game: string): Promise<CardSnapshot | null>;
    roll(game: string, expr: string, label: string): Promise<StageResult<CardRoll>>;
    patch(game: string, ops: readonly VarOp[]): Promise<StageResult<Readonly<Record<string, VarValue>>>>;
    say(game: string, text: string): Promise<StageResult<null>>;
    generate(game: string, slot: string, vars: Readonly<Record<string, string | number | boolean>>): Promise<StageResult<{readonly text: string}>>;
    service(game: string, service: string, method: string, args: unknown): Promise<StageResult<unknown>>;
}

interface Ledger {
    blocked: number;
    rows: CardAuditView["rows"][number][];
    readonly used: Map<string, number>;
    burst: {since: number; count: number};
    submitted: number;
    generating: boolean;
    pending: boolean;
}

const KIND: Readonly<Partial<Record<CardBlock, CardErrorKind>>> = {quota: "QuotaExceeded", schema: "SchemaRejected"};
const NO_AUDIT: CardAuditView = {blocked: 0, rows: []};

export class CardGateway {
    readonly #ledgers = new Map<string, Ledger>();

    constructor(readonly clock: RuntimeClock, readonly stage: CardStage, readonly changed: (game: string) => void) {}

    audit(game: string): CardAuditView {
        const ledger = this.#ledgers.get(game);
        return ledger === undefined ? NO_AUDIT : {blocked: ledger.blocked, rows: [...ledger.rows]};
    }

    forget(game: string): void {
        this.#ledgers.delete(game);
    }

    /** 窗口看到沙箱挡下的事；开着界面的局才收。 */
    async report(game: string, items: readonly CardReport[]): Promise<void> {
        const access = await this.stage.access(game);
        if (access === null || !access.on) return;
        for (const {action, reason, times} of items) this.#record(game, action, reason, times);
    }

    async call(game: string, method: string, params: unknown, gesture: boolean): Promise<CardAnswer> {
        const access = await this.stage.access(game);
        if (access === null || !access.on) return unavailable("卡片界面没有开着");
        const block = (reason: CardBlock, message: string): CardAnswer => {
            this.#record(game, method, reason);
            return {ok: false, kind: KIND[reason] ?? "PermissionDenied", message};
        };
        if (!Object.hasOwn(CARD_CALLS, method)) return block("forbidden", "没有这个方法，也不会开放");
        const call = method as CardCall;
        const {grant, params: schema} = CARD_CALLS[call];
        const ledger = this.#ledgerOf(game);
        const now = this.clock.now();
        if (now - ledger.burst.since >= BURST_MS) ledger.burst = {since: now, count: 0};
        if ((ledger.burst.count += 1) > BURST_MAX) return block("quota", "调用得太频繁");
        if (grant !== null) {
            if (!access.declared.includes(grant)) return block("undeclared", "这张卡没有声明这项能力");
            if (access.grants[grant] === undefined) return block("unasked", "用户还没有允许这项能力");
            if (access.grants[grant] === false) return block("denied", "用户没有允许这项能力");
        }
        if (!Value.Check(schema, params)) return block("schema", "参数的形状不对");
        if (call === "getSnapshot") {
            const snapshot = await this.stage.snapshot(game);
            return snapshot === null ? unavailable("这一局不在了") : {ok: true, value: snapshot};
        }
        if (call === "submitAction") {
            if (!gesture) return block("gesture", "只有用户刚点过卡片界面时才能替他说话");
            if (now - ledger.submitted < SUBMIT_GAP_MS) return block("quota", "刚说过一句，稍后再说");
        }
        const key = `${access.head ?? ""}:${call}`;
        const used = ledger.used.get(key) ?? 0;
        if (used >= CARD_QUOTA[call] || (call === "generateScoped" && ledger.generating)) return block("quota", `这一段里至多 ${String(CARD_QUOTA[call])} 次`);
        // 先记后做：同时来的几次也不会一起越过额度，没做成的也算，免得拿失败反复花钱。
        ledger.used.set(key, used + 1);
        if (call === "submitAction") ledger.submitted = now;
        const result = await this.#run(game, call, params, ledger);
        if (result.ok) return {ok: true, value: result.value ?? null};
        return result.reason === "busy" ? unavailable(result.message) : block(result.reason, result.message);
    }

    async #run(game: string, call: Exclude<CardCall, "getSnapshot">, params: unknown, ledger: Ledger): Promise<StageResult<unknown>> {
        // 形状已经核对过。
        const args = params as Readonly<Record<string, never>>;
        switch (call) {
            // 填进输入框由窗口做：没发出去的话只在窗口里。
            case "fillDraft": return {ok: true, value: null};
            case "rollDice": return this.stage.roll(game, args["expr"]!, args["label"] ?? "");
            case "patchVars": return this.stage.patch(game, args["ops"]!);
            case "submitAction": return this.stage.say(game, args["text"]!);
            case "generateScoped":
                ledger.generating = true;
                try {
                    return await this.stage.generate(game, args["slot"]!, args["vars"] ?? {});
                } finally {
                    ledger.generating = false;
                }
            case "callPluginService": return this.stage.service(game, args["service"]!, args["method"]!, args["args"]);
        }
    }

    #ledgerOf(game: string): Ledger {
        let ledger = this.#ledgers.get(game);
        if (ledger === undefined) this.#ledgers.set(game, (ledger = {blocked: 0, rows: [], used: new Map(), burst: {since: 0, count: 0}, submitted: -SUBMIT_GAP_MS, generating: false, pending: false}));
        return ledger;
    }

    /** 同一件事合成一行、记次数，新近的在前。 */
    #record(game: string, raw: string, reason: CardBlock, times = 1): void {
        const ledger = this.#ledgerOf(game);
        const action = raw.slice(0, 120);
        const before = ledger.rows.find((row) => row.action === action && row.reason === reason);
        ledger.blocked += times;
        ledger.rows = [{at: this.clock.now(), action, reason, times: (before?.times ?? 0) + times}, ...ledger.rows.filter((row) => row !== before)].slice(0, ROWS_MAX);
        if (ledger.pending) return;
        ledger.pending = true;
        this.clock.schedule(() => {
            ledger.pending = false;
            this.changed(game);
        }, NOTIFY_MS);
    }
}

const unavailable = (message: string): CardAnswer => ({ok: false, kind: "Unavailable", message});
