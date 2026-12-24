/**
 * 宿主这一侧的桥（docs/specs/roleplay/trial.md 输出 38 到 41）：收卡片经私有端口发来的 JSON-RPC，主题与高度就地答，其余交给服务端判。
 * 端口另一头是陌生人的代码，所以先核对外壳、限住频率，再往下走。
 */

import {CARD_CALLS} from "../../shared/card-client";
import type {CardAnswer, CardCall, CardErrorKind, CardReport, CardTheme} from "../../shared/card-client";

/** 端口里用到的部分；真的 `MessagePort` 满足它。 */
export interface BridgePort {
    onmessage: ((event: MessageEvent) => void) | null;
    postMessage(message: unknown): void;
    close(): void;
}
export interface CardBridgeOptions {
    readonly nonce: string;
    readonly theme: () => CardTheme;
    readonly call: (method: string, params: unknown, gesture: boolean) => Promise<CardAnswer>;
    readonly resize: (height: number) => void;
    /** 沙箱挡下的事，攒一小会儿合着报。 */
    readonly report: (items: CardReport[]) => void;
    /** 停用这块界面：想换掉整页，或刷个不停。 */
    readonly stop: (reason: "navigation" | "flood") => void;
    readonly now?: () => number;
    readonly schedule?: (work: () => void, ms: number) => () => void;
}

const WINDOW_MS = 5000;
/** 一个窗口里多于这么多条就不再往下送；再多几倍就是在刷，整块停用。 */
export const CALLS_MAX = 120;
export const FLOOD_MAX = 3000;
const PARAMS_MAX = 24_000;
const REPORT_MS = 250;
const REASONS: ReadonlySet<string> = new Set(["network", "host", "storage", "forbidden"]);

const isRecord = (value: unknown): value is Readonly<Record<string, unknown>> => typeof value === "object" && value !== null && !Array.isArray(value);
const timer = (work: () => void, ms: number): (() => void) => {
    const id = setTimeout(work, ms);
    return () => clearTimeout(id);
};

export class CardBridge {
    readonly #reports = new Map<string, CardReport>();
    readonly #gestures = new Map<number, (active: boolean) => void>();
    readonly #now: () => number;
    readonly #schedule: NonNullable<CardBridgeOptions["schedule"]>;
    #cancelReport: (() => void) | null = null;
    #cancelResize: (() => void) | null = null;
    #height = 0;
    #since = 0;
    #count = 0;
    #asked = 0;
    #closed = false;

    /** `guard` 连着外框：它答用户刚点过没有，也报里面那一页想跑。 */
    constructor(readonly port: BridgePort, readonly guard: BridgePort, readonly options: CardBridgeOptions) {
        this.#now = options.now ?? (() => Date.now());
        this.#schedule = options.schedule ?? timer;
        port.onmessage = ({data}: {readonly data: unknown}) => this.#receive(data);
        guard.onmessage = ({data}: {readonly data: unknown}) => {
            if (!isRecord(data) || this.#closed) return;
            if (data["type"] === "escaped") this.#halt("navigation", "location");
            else if (data["type"] === "gesture" && typeof data["id"] === "number") {
                this.#gestures.get(data["id"])?.(data["active"] === true);
                this.#gestures.delete(data["id"]);
            }
        };
    }

    /** 告诉卡片有变化；它自己再来取快照。 */
    notify(method: "turn" | "grants"): void {
        this.#send({jsonrpc: "2.0", method});
    }

    themeChanged(): void {
        this.#send({jsonrpc: "2.0", method: "theme", params: this.options.theme()});
    }

    close(): void {
        if (this.#closed) return;
        this.#flush();
        this.#closed = true;
        this.#cancelResize?.();
        for (const answer of this.#gestures.values()) answer(false);
        this.#gestures.clear();
        for (const port of [this.port, this.guard]) {
            port.onmessage = null;
            port.close();
        }
    }

    #send(message: unknown): void {
        if (!this.#closed) this.port.postMessage(message);
    }

    #receive(data: unknown): void {
        if (this.#closed || !isRecord(data) || data["nonce"] !== this.options.nonce || typeof data["method"] !== "string") return;
        const now = this.#now();
        if (now - this.#since >= WINDOW_MS) {
            this.#since = now;
            this.#count = 0;
        }
        this.#count += 1;
        const method = data["method"].slice(0, 80);
        if (this.#count > FLOOD_MAX) {
            this.#halt("flood", method);
            return;
        }
        const id = typeof data["id"] === "number" ? data["id"] : null;
        const params = data["params"];
        if (this.#count > CALLS_MAX) {
            this.#note("flood", method);
            if (id !== null) this.#refuse(id, "QuotaExceeded", "调用得太频繁");
            return;
        }
        if (id === null) {
            if (method === "resize" && isRecord(params)) this.#resize(params["height"]);
            else if (method === "report" && isRecord(params) && REASONS.has(String(params["reason"]))) this.#note(params["reason"] as CardReport["reason"], String(params["action"]));
            return;
        }
        if (method === "getThemeTokens") {
            this.#send({jsonrpc: "2.0", id, result: this.options.theme()});
            return;
        }
        void this.#ask(id, method, params);
    }

    async #ask(id: number, method: string, params: unknown): Promise<void> {
        let size = 0;
        try {
            size = JSON.stringify(params ?? null).length;
        } catch {
            size = Infinity;
        }
        if (size > PARAMS_MAX) {
            this.#refuse(id, "SchemaRejected", "参数太大或不是 JSON");
            return;
        }
        // 要用户允许的每一项都问：说话凭它放行，别的凭它决定要不要当场再问用户一次。
        const gesture = Object.hasOwn(CARD_CALLS, method) && CARD_CALLS[method as CardCall].grant !== null && await this.#gesture();
        const answer = await this.options.call(method, params, gesture).catch((): CardAnswer => ({ok: false, kind: "Unavailable", message: "连不上本机服务"}));
        if (answer.ok) this.#send({jsonrpc: "2.0", id, result: answer.value});
        else this.#refuse(id, answer.kind, answer.message);
    }

    #refuse(id: number, kind: CardErrorKind, message: string): void {
        this.#send({jsonrpc: "2.0", id, error: {code: -32000, message, data: {kind}}});
    }

    #gesture(): Promise<boolean> {
        const id = (this.#asked += 1);
        return new Promise((resolve) => {
            this.#gestures.set(id, resolve);
            this.guard.postMessage({type: "gesture?", id});
        });
    }

    #resize(height: unknown): void {
        if (typeof height !== "number" || !Number.isFinite(height)) return;
        this.#height = height;
        this.#cancelResize ??= this.#schedule(() => {
            this.#cancelResize = null;
            this.options.resize(this.#height);
        }, 60);
    }

    #note(reason: CardReport["reason"], raw: string): void {
        const action = raw.replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/gu, "").trim().slice(0, 120) || "—";
        const key = `${reason} ${action}`;
        const before = this.#reports.get(key);
        // 换着花样报也只留这么多种，其余并进最后一种。
        if (before === undefined && this.#reports.size >= 20) return;
        this.#reports.set(key, {reason, action, times: Math.min(100_000, (before?.times ?? 0) + 1)});
        this.#cancelReport ??= this.#schedule(() => this.#flush(), REPORT_MS);
    }

    #flush(): void {
        this.#cancelReport?.();
        this.#cancelReport = null;
        if (this.#reports.size === 0) return;
        this.options.report([...this.#reports.values()]);
        this.#reports.clear();
    }

    #halt(reason: "navigation" | "flood", action: string): void {
        this.#note(reason, action);
        this.close();
        this.options.stop(reason);
    }
}
