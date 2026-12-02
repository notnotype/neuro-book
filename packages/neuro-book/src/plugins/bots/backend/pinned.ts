/**
 * bot 的置顶（docs/specs/bots/bots.md 输出 24 与“副作用与数据”）：插件存储里一条应用级记录 `bots-pinned`，按 bot id 记置顶值。置顶值只用来比
 * 先后，不是时刻。不放进 bot 记录：那条记录的 schema 不收别的字段，加字段要升版本、迁移旧记录；这条记录不在就是没有置顶。
 *
 * 内存里的一份（`#values`）给 `list()` 读；写入只经 `BotService` 的写入链（bots.md 输出 25），这里不另排队。
 *
 * 记录的三种坏法分开对待（设计审查第 9 条）：
 * - 读不懂（损坏、版本不认识）：当成没有置顶、写 `bots.pinned-unreadable`；下一次置顶或取消时按读到的 revision 重置（`reset` 先把原件存进
 *   原件区），重置不成就不写，原件不被盖掉。
 * - 读不了（存储出错）：同样当成没有置顶、写 `bots.pinned-failed`，但不当成“没有记录”：下一次写入先重读，在读到的值上改，不拿内存里那份
 *   空的盖掉存着的置顶。
 * - 打不开：写 `bots.pinned-failed`，之后的置顶得 `storage-failed`。
 * 记录里有、bot 记录里没有的项（删除第 7 步没做成、启动前的残项）读时忽略；每次写入都只留还在的 bot，所以残项随下一次写入清掉。
 */

import {Type} from "typebox";

import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {defineRecord} from "nbook/shared/storage";
import type {RecordHandle, StorageService} from "nbook/shared/storage";

import {BOT_ID_PATTERN} from "../shared/contracts";

const PINNED_RECORD = defineRecord({key: "bots-pinned", scope: "user", locality: "shared", version: 1, schema: Type.Object({pinned: Type.Record(Type.String({pattern: BOT_ID_PATTERN}), Type.Number())})});
type Pinned = {pinned: Record<string, number>};

export interface PinnedBotsOptions {
    readonly storage: StorageService;
    readonly clock: RuntimeClock;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

/**
 * `set` 的结果：`changed` 是还在的 bot 里有谁的置顶值变了（含重读到别处写下的），变了要推 `botsChanged`。失败时也可能为真：写入结果不确定、
 * 重读到的不是要的状态时，内存已换成读到的那份。
 */
export type PinOutcome = {readonly ok: true; readonly pinnedAt: number | null; readonly changed: boolean} | {readonly ok: false; readonly detail: string; readonly changed: boolean};

export class PinnedBots {
    #handle: RecordHandle<Pinned> | null = null;
    /** 打不开记录时的原因。 */
    #unopened: string | null = null;
    #values: ReadonlyMap<string, number> = new Map();
    /**
     * 内存里的一份与存着的相同（读到了、或本来没有记录、或刚写下）。为假时（读不懂、读不了）值没变也要写：读不懂的要重写，读不了的要重读后
     * 才知道存着什么。
     */
    #trusted = false;

    constructor(private readonly options: PinnedBotsOptions) {}

    /** 读一次存着的置顶（后台任务读完 bot 记录之后）。读不到时当成没有置顶，写诊断。 */
    async load(): Promise<void> {
        const opened = await this.options.storage.open(PINNED_RECORD);
        if (!opened.ok) {
            this.#unopened = `${opened.code}: ${opened.detail}`;
            this.options.report("pinned-failed", `打不开置顶记录：${this.#unopened}`, {detail: this.#unopened});
            return;
        }
        this.#handle = opened.handle as RecordHandle<Pinned>;
        const read = await this.#handle.read();
        switch (read.status) {
            case "ok":
                this.#values = new Map(Object.entries(read.value.pinned));
                this.#trusted = true;
                return;
            case "missing":
                this.#trusted = true;
                return;
            case "error":
                this.options.report("pinned-failed", `置顶记录读不了：${read.code}: ${read.detail}`, {detail: `${read.code}: ${read.detail}`});
                return;
            default:
                this.options.report("pinned-unreadable", `置顶记录读不懂：${read.status}: ${read.detail}`, {status: read.status, detail: read.detail});
        }
    }

    /** 这个 bot 的置顶值；没置顶为 null。不核对 bot 在不在：调用方只对还在的 bot 问。 */
    get(botId: string): number | null {
        return this.#values.get(botId) ?? null;
    }

    /**
     * 置顶或取消（bots.md 输出 24）：`live` 是此刻还在的 bot。已经是要的状态、而内存里的一份可信时不写；否则在存着的值上改，只留还在的 bot。
     * 新的置顶值取此刻的时间与现有最大值加一中大的那个：同一毫秒连着置顶、时钟回拨时仍是后置顶的大。已置顶的再置顶保留原值。
     */
    async set(botId: string, pinned: boolean, live: ReadonlySet<string>): Promise<PinOutcome> {
        const current = this.get(botId);
        if (this.#trusted && (current !== null) === pinned) return {ok: true, pinnedAt: current, changed: false};
        const written = await this.#write(live, (base) => {
            if (!pinned) {
                const {[botId]: _dropped, ...rest} = base;
                return rest;
            }
            if (base[botId] !== undefined) return base;
            const largest = Math.max(-Infinity, ...Object.values(base), ...this.#values.values());
            return {...base, [botId]: Math.max(this.options.clock.now(), largest + 1)};
        }, {reset: true});
        if (!written.ok) return {...written, changed: false};
        const now = this.get(botId);
        // 写入结果不确定、重读到的不是要的状态（没写下）：按失败交回，置顶照读到的。
        if ((now !== null) !== pinned) return {ok: false, detail: "写入结果不确定，读回的置顶不是要的状态", changed: written.changed};
        return {ok: true, pinnedAt: now, changed: written.changed};
    }

    /**
     * 删除 bot 的第 7 步（bots.md 输出 23）：从记录里拿掉它（`live` 已经不含它）。内存里没有它、而内存可信时不写。读不懂的记录不在这里
     * 重置：它的项本来就读不出来，等下一次置顶或取消重写。`changed` 同 `set`：内存原先不可信时，写前重读到的存着的值会换进内存，还在的
     * bot 的置顶值因此可能变了，要推 `botsChanged`。
     */
    async forget(botId: string, live: ReadonlySet<string>): Promise<{readonly ok: true; readonly changed: boolean} | {readonly ok: false; readonly detail: string}> {
        if (this.#trusted && !this.#values.has(botId)) return {ok: true, changed: false};
        return this.#write(live, (base) => base, {reset: false});
    }

    /**
     * 在存着的值上改（存储的 `update`）：先滤掉不在 `live` 里的 bot，再交给 `change`。成功后内存换成写下的那份。
     *
     * - 读不懂：`reset` 为真时按读到的 revision 重置成“内存里的一份滤过再改”的值；为假时不写，算做完了。
     * - 写入结果不确定（`unknown-outcome`）：不重放，重读一次，读到了就以读到的为准（交回成功，值是不是要的由调用方按 `get` 看）。
     */
    async #write(live: ReadonlySet<string>, change: (base: Record<string, number>) => Record<string, number>, options: {readonly reset: boolean}): Promise<{readonly ok: true; readonly changed: boolean} | {readonly ok: false; readonly detail: string}> {
        const handle = this.#handle;
        if (handle === null) return {ok: false, detail: this.#unopened ?? "置顶记录还没读"};
        const next = (stored: Readonly<Record<string, number>>): Pinned => ({pinned: change(Object.fromEntries(Object.entries(stored).filter(([id]) => live.has(id))))});
        const updated = await handle.update((current) => next(current?.pinned ?? {}));
        if (updated.ok) return {ok: true, changed: this.#adopt(updated.value, live)};
        if (updated.code === "corrupt" || updated.code === "unsupported-version") {
            if (!options.reset) return {ok: true, changed: false};
            const fresh = next(Object.fromEntries(this.#values));
            const reset = await handle.reset(fresh, {expect: updated.revision});
            if (reset.ok) return {ok: true, changed: this.#adopt(fresh, live)};
            return {ok: false, detail: `${reset.code}: ${reset.detail}`};
        }
        const failed = `${updated.code}: ${updated.detail}`;
        if (updated.code !== "unknown-outcome") return {ok: false, detail: failed};
        const read = await handle.read();
        if (read.status === "ok") return {ok: true, changed: this.#adopt(read.value, live)};
        if (read.status === "missing") return {ok: true, changed: this.#adopt({pinned: {}}, live)};
        return {ok: false, detail: failed};
    }

    /** 内存换成存着的那份；交回还在的 bot 里有没有谁的值变了。 */
    #adopt(value: Pinned, live: ReadonlySet<string>): boolean {
        const before = this.#values;
        this.#values = new Map(Object.entries(value.pinned));
        this.#trusted = true;
        return [...live].some((id) => (before.get(id) ?? null) !== (this.#values.get(id) ?? null));
    }
}
