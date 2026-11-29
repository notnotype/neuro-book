/**
 * 告知记录与窗口读到的状态（docs/specs/telemetry/client.md 输出 2、3、4、13、15）：服务端入口只有这里写告知记录，也只有这里判“告知是
 * 不是这次运行写下的”。关卡（`gate.ts`）、发送器读 `state` 与 `value`；远程合同的 `status()` 与 `finishNotice()` 落到这里。
 *
 * “这次运行写下的”只看这次激活：激活时读到记录是“更早的”，激活之后写下（经 `finish`，或别处写了、订阅看到）是“这次运行的”，这次
 * 运行不发（输出 4）。一旦不是“没有”就不再变回去：命令重开的向导重写记录不让已经在发的运行停下。
 */

import type {SettingsService} from "nbook/shared/settings";
import type {RecordHandle} from "nbook/shared/storage";

import {telemetrySettings} from "../shared/contracts";
import type {FinishNoticeInput, GateDecision, LastSent, NoticeValue, TelemetryStatus} from "../shared/contracts";
import {envTurnsOff} from "./gate";
import type {NoticeState} from "./gate";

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
    /** 写进记录的两档清单版本：告知时最新的那一版（输出 14 据此判清单变更）。 */
    readonly manifests: NoticeValue["manifests"];
    /** 装配参数与启动环境：`status()` 的“最近一次发送”先报环境变量，再报构建。 */
    readonly release: boolean;
    readonly envValue: string | undefined;
    /** 此刻的关卡判定；由服务端入口按 `state` 现算。 */
    readonly gate: () => GateDecision;
    /** 最近一次成功回应里的服务端日；发送状态读不出时为 null。 */
    readonly lastServerDay: () => Promise<string | null>;
    readonly warn: Warn;
}

export class NoticeKeeper {
    readonly #options: NoticeKeeperOptions;
    #state: NoticeState = "missing";
    #value: NoticeValue | null = null;

    constructor(options: NoticeKeeperOptions) {
        this.#options = options;
    }

    get state(): NoticeState {
        return this.#state;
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

    /** 激活之后看到的记录（`finish` 写下的，或订阅推来的）：没有时变成“这次运行写下的”。交回状态有没有变。 */
    observed(value: NoticeValue): boolean {
        this.#value = value;
        if (this.#state !== "missing") return false;
        this.#state = "this-run";
        return true;
    }

    async status(): Promise<TelemetryStatus> {
        const envOff = envTurnsOff(this.#options.envValue);
        return {
            gate: this.#options.gate(),
            notice: envOff ? "off" : this.#state === "missing" ? "missing" : "shown",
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
        const fresh: NoticeValue = {where: input.where, at: this.#options.now(), manifests: this.#options.manifests};
        const written = await handle.update((current) => (input.where === "workbench" && current !== null ? current : fresh));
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
