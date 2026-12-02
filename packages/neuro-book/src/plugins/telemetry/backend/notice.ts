/**
 * 告知记录与窗口读到的状态（docs/specs/telemetry/client.md 输出 2、3、4、13、15）：服务端入口只有这里写告知记录，也只有这里判“告知是
 * 不是这次运行写下的”。关卡（`gate.ts`）、发送器读 `state` 与 `value`；远程合同的 `status()` 与 `finishNotice()` 落到这里。
 *
 * “这次运行写下的”只看这次激活：激活时读到记录是“更早的”，激活之后写下（经 `finish`，或别处写了、订阅看到）是“这次运行的”，这次
 * 运行不发（输出 4）。一旦不是“没有”就不再变回去：命令重开的向导重写记录不让已经在发的运行停下。
 *
 * 清单变更（输出 14）也按记录判：记录里的两档版本与这份构建认识的版本表比（`manifest-change.ts`），停发哪一档、要不要再次告知都随
 * 记录与此刻的设置现算。再次告知写下的记录版本是最新的，停发随之解除；状态还是“更早的”，所以这次运行里就放行，不再隔一次启动。
 * 记录里的版本只升不降：比这份构建新的（装回了旧版本）照发，确认通知时也不往下改，两个版本交替使用同一个状态根时不来回停发。
 */

import type {SettingsService} from "nbook/shared/settings";
import type {RecordHandle} from "nbook/shared/storage";

import {envTurnsOff} from "nbook/shared/telemetry-env";

import {telemetrySettings} from "../shared/contracts";
import type {FinishNoticeInput, GateDecision, LastSent, NoticeValue, Renotice, TelemetryStatus} from "../shared/contracts";
import type {NoticeState} from "./gate";
import {latestOf, noticeChangeOf, pausesTier} from "./manifest-change";
import type {ManifestHistory, NoticeChange} from "./manifest-change";

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

export type FinishResult =
    | {readonly ok: true}
    | {readonly ok: false; readonly code: "settings-unwritable"; readonly setting: "basic" | "usage"; readonly failure: string}
    | {readonly ok: false; readonly code: "record-unwritable"};

export interface NoticeKeeperOptions {
    /** 告知记录；打不开时为 null（读按没有，写一律失败）。 */
    readonly handle: RecordHandle<NoticeValue> | null;
    readonly settings: SettingsService;
    readonly now: () => number;
    /** 这份构建认识的两档清单版本表：写进记录的是最新的那一版，停发与再次告知按记录里的版本与它比（输出 14）。 */
    readonly history: ManifestHistory;
    /** 装配参数与启动环境：`status()` 的“最近一次发送”先报环境变量，再报构建。 */
    readonly release: boolean;
    readonly envValue: string | undefined;
    /** 此刻的关卡判定；由服务端入口按 `state` 现算。 */
    readonly gate: () => GateDecision;
    /** 最近一次成功回应里的服务端日；发送状态读不出时为 null。 */
    readonly lastServerDay: () => Promise<string | null>;
    /** 发送状态里的 `usageResetFrom`（`records.ts`）：使用统计因新增类别写回关时告知记录里使用档的版本；没有为 null。 */
    readonly usageResetFrom: () => number | null;
    /**
     * 这次运行里使用档要一直停着：使用档新增了类别、使用统计开着，激活时却没能把它写回关。这时确认再次告知不能解除使用档的停发
     * （用户之前同意的不含新类别，开关还开着），所以不拿使用档去再次告知，记录里使用档的版本也不往上改；下一次启动再写回一次。
     */
    readonly usageHeld: () => boolean;
    readonly warn: Warn;
}

const UNCHANGED: NoticeChange = {anonymous: null, usage: null};

export class NoticeKeeper {
    readonly #options: NoticeKeeperOptions;
    readonly #latest: NoticeValue["manifests"];
    #state: NoticeState = "missing";
    #value: NoticeValue | null = null;

    constructor(options: NoticeKeeperOptions) {
        this.#options = options;
        this.#latest = {anonymous: latestOf(options.history.anonymous).version, usage: latestOf(options.history.usage).version};
    }

    get state(): NoticeState {
        return this.#state;
    }

    /**
     * 关卡按它判告知（输出 4）：这次运行写下的告知，经向导写的当场放行，经工作台通知或设置页写的隔一次启动。向导里用户亲手选了开关再
     * 按“下一步”，选择已经生效，没有“来得及先关掉”要留；通知只是告诉用户有这件事，他可能还没看就关了窗口。`state` 仍是“这次运行写下的”，
     * 别的插件问“告知在这次运行之前就有”（`noticeWrittenBeforeRun`）看的是它。
     */
    get gateState(): NoticeState {
        return this.#state === "this-run" && this.#value?.where === "wizard" ? "earlier" : this.#state;
    }

    /** 当前的告知记录（上报的 `noticeSeen` 与清单版本从这里来）；没有为 null。 */
    get value(): NoticeValue | null {
        return this.#value;
    }

    /** 激活时读到的记录：更早的运行写下的。 */
    loadedAtStart(value: NoticeValue): void {
        this.#value = value;
        this.#state = "earlier";
    }

    /**
     * 激活之后看到的记录（`finish` 写下的，或订阅推来的）：没有时变成“这次运行写下的”。交回关卡要看的有没有变：状态变了，或记录里的
     * 清单版本变了（再次告知写下、别处重写），停发与再次告知随之不同。
     */
    observed(value: NoticeValue): boolean {
        const before = this.#value;
        this.#value = value;
        if (this.#state === "missing") {
            this.#state = "this-run";
            return true;
        }
        return before === null || before.manifests.anonymous !== value.manifests.anonymous || before.manifests.usage !== value.manifests.usage;
    }

    /** 记录里的两档版本相对这份构建的变化；没有记录时都按没变（关卡已经按没有告知关着）。 */
    get change(): NoticeChange {
        return this.#value === null ? UNCHANGED : noticeChangeOf(this.#options.history, this.#value.manifests);
    }

    /** 此刻因清单变更停发的档（关卡的 `paused`）。 */
    paused(): {readonly anonymous: boolean; readonly usage: boolean} {
        const change = this.change;
        return {anonymous: pausesTier(change.anonymous), usage: pausesTier(change.usage)};
    }

    /**
     * 要再次告知的那一种（`Renotice`）；不用再告知时为 null。没有记录时是第一次的告知，不归这里。只告知此刻开着、因清单变更停着的档：
     * 匿名档看基础统计，使用档看基础统计与使用统计；关着的档本来就不发，告诉用户它停了是假话。关着时记录不改，等用户打开它时停着、再告知。
     *
     * 使用档新增类别时只报 `category`（两种同时成立只发一条通知）。激活时把开着的使用统计写回了关，此刻虽然关着也照样报：写回关就是
     * 为了让用户知道、重新打开；记录还停在写回时的版本（`usageResetFrom`）说明这一次还没被确认，重启之后照样报。
     */
    renotice(): Renotice | null {
        const {settings} = this.#options;
        if (!settings.get(telemetrySettings.settings.basic)) return null;
        const change = this.change;
        const usageOn = settings.get(telemetrySettings.settings.usage);
        const usageReset = this.#value !== null && this.#options.usageResetFrom() === this.#value.manifests.usage;
        // “使用统计已暂时关闭、请重新打开”只在我们写回了关、开关此刻确实关着时说；用户自己打开了（从没开过、或写回之后又打开），
        // 开关是开的，说那句不对，按“使用统计多了几项”告知（下面 `pausesTier` 对 `category` 同样成立）。
        if (change.usage === "category" && usageReset && !usageOn) return {kind: "category"};
        const anonymous = pausesTier(change.anonymous);
        const usage = usageOn && pausesTier(change.usage) && !this.#options.usageHeld();
        if (!anonymous && !usage) return null;
        return {kind: "fields", tiers: anonymous && usage ? "both" : anonymous ? "anonymous" : "usage"};
    }

    async status(): Promise<TelemetryStatus> {
        const envOff = envTurnsOff(this.#options.envValue);
        const notice = envOff ? "off" : this.#state === "missing" ? "missing" : "shown";
        return {
            gate: this.#options.gate(),
            notice,
            renotice: notice === "shown" ? this.renotice() : null,
            recorded: this.#value?.manifests ?? null,
            lastSent: await this.#lastSent(),
        };
    }

    /**
     * 告知显示过了（远程合同 `finishNotice` 的语义见 `shared/contracts.ts`）。向导时先写两个设置、后写记录：记录在、设置还是旧的，
     * 下一次启动就会照旧值发出去；反过来只是这次没记下告知，下次照样告知。
     */
    async finish(input: FinishNoticeInput): Promise<FinishResult> {
        const {handle, settings, warn} = this.#options;
        if (input.where === "wizard") {
            for (const name of ["basic", "usage"] as const) {
                const written = await settings.update(telemetrySettings.settings[name], input[name], {layer: "user"});
                if (written.ok) continue;
                warn("telemetry.notice-settings-unwritable", "the choices made in the first-run wizard were not saved", {setting: name, failure: written.code, detail: written.detail});
                return {ok: false, code: "settings-unwritable", setting: name, failure: written.code};
            }
        }
        if (handle === null) {
            warn("telemetry.notice-unwritable", "the telemetry notice record is not available; the notice is not recorded", {where: input.where});
            return {ok: false, code: "record-unwritable"};
        }
        const latest = this.#latest;
        // 记录里的版本只往上改：落后于这份构建的改成最新的（再次告知，输出 14）；比它新的（装回了旧版本）留着，换回新构建时不再告知。
        // 工作台通知交来时，记录的两档都不落后就不改（另一个窗口先写了，或这份构建比记录旧）。
        const written = await handle.update((current) => {
            // 使用档被扣着（`usageHeld`）时工作台的确认不改使用档的版本：那一档停着，等下一次启动写回关、再告知。向导交来的是用户这一次
            // 亲手选的两个开关，照常改到最新。
            const usage = current !== null && input.where === "workbench" && this.#options.usageHeld() ? current.manifests.usage : Math.max(current?.manifests.usage ?? latest.usage, latest.usage);
            const manifests = current === null ? latest : {anonymous: Math.max(current.manifests.anonymous, latest.anonymous), usage};
            const behind = current === null || current.manifests.anonymous !== manifests.anonymous || current.manifests.usage !== manifests.usage;
            if (input.where === "workbench" && current !== null && !behind) return current;
            return {where: input.where, at: this.#options.now(), manifests};
        });
        if (!written.ok) {
            warn("telemetry.notice-unwritable", "the telemetry notice record could not be written", {where: input.where, failure: written.code, detail: written.detail});
            return {ok: false, code: "record-unwritable"};
        }
        this.observed(written.value);
        return {ok: true};
    }

    /**
     * 设置页上“为什么不发”的三种（client.md 输出 13）：环境变量关掉、不是发行构建、基础统计关着，几种同时成立时取最前的。“最近一次发送”
     * 与“查看将要发送的内容”都按它，两行写的原因一致。都不成立时为 null。
     */
    silenced(): "env-off" | "not-release" | "off" | null {
        if (envTurnsOff(this.#options.envValue)) return "env-off";
        if (!this.#options.release) return "not-release";
        if (!this.#options.settings.get(telemetrySettings.settings.basic)) return "off";
        return null;
    }

    async #lastSent(): Promise<LastSent> {
        const silenced = this.silenced();
        if (silenced !== null) return {state: silenced};
        const day = await this.#options.lastServerDay();
        return day === null ? {state: "never"} : {state: "date", day};
    }
}
