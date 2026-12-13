/**
 * 贡献点 `bots.presets` 的接收方（docs/specs/bots/bots.md 输出 1 与“时序与寿命”）：被平台接受的声明在这里核对文件，合规的记进“可用的
 * 预设”表，不合的写 `bots.preset-invalid`；撤回时拿掉。
 *
 * 核对是异步的：每次发布按贡献 id 记一个号，查完之后在没有 `await` 的一段里再核对号才写表，所以撤回之后才查完的结果作废，也不会盖掉
 * 同一个 id 后来发布的那份（做法同 `stickers/backend/plugin-roots.ts`）。
 */

import type {ContributionHandle, ContributionReceiver} from "@notnotype/nb-runtime/plugins";

import type {BotPresetDeclaration} from "../shared/contracts";
import {checkPresetFiles} from "./preset-files";
import type {PresetLocator} from "./preset-files";

export type {PresetLocator} from "./preset-files";

/** 核对过的预设：文件已换成真实路径。 */
export interface AvailablePreset {
    readonly id: string;
    readonly plugin: string;
    readonly declaration: BotPresetDeclaration;
    readonly persona: string;
    readonly avatar: string;
    readonly memorySeed: string | null;
}

export interface PresetTableOptions {
    readonly locate: PresetLocator;
    readonly report: (code: string, message: string, data: Readonly<Record<string, unknown>>) => void;
    /** 收到一份声明（核对之前）：`nbook.bots` 据此在收到自己的缺省预设时开始后台任务。 */
    readonly received?: (handle: ContributionHandle<BotPresetDeclaration>) => void;
}

export class PresetTable {
    readonly #available = new Map<string, AvailablePreset>();
    /** 每个预设 id 当前这一代：号与它的核对结果。撤回时拿掉，查完时号不是当前的就作废。 */
    readonly #live = new Map<string, {readonly token: number; readonly result: Promise<AvailablePreset | null>}>();
    #counter = 0;

    constructor(private readonly options: PresetTableOptions) {}

    get(id: string): AvailablePreset | undefined {
        return this.#available.get(id);
    }

    /** 此刻可用的预设（bots.md 输出 20）：按插件 id、再按预设 id 排，与发布的先后无关。还在核对的不算。 */
    list(): AvailablePreset[] {
        const byCode = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
        return [...this.#available.values()].sort((a, b) => byCode(a.plugin, b.plugin) || byCode(a.id, b.id));
    }

    /** 等这个预设当前这一代核对完：可用交回它；不可用、核对期间被撤回或没有这个声明时交回 null。 */
    async settled(id: string): Promise<AvailablePreset | null> {
        const live = this.#live.get(id);
        if (live === undefined) return null;
        const preset = await live.result;
        return this.#live.get(id) === live ? preset : null;
    }

    readonly receiver: ContributionReceiver<BotPresetDeclaration> = {
        published: (handle) => {
            const token = (this.#counter += 1);
            const result = checkPresetFiles(this.options.locate, handle.plugin, handle.declaration).then((checked) => {
                // 号核对与写表之间没有 await：之后到的撤回一定排在后面。
                if (this.#live.get(handle.id)?.token !== token) return null;
                if (!checked.ok) {
                    this.options.report("preset-invalid", `${handle.plugin} 的预设 ${handle.id} 不可用：${checked.reason}`, {plugin: handle.plugin, preset: handle.id, field: checked.field, reason: checked.reason});
                    return null;
                }
                const preset: AvailablePreset = {id: handle.id, plugin: handle.plugin, declaration: handle.declaration, ...checked.files};
                this.#available.set(handle.id, preset);
                return preset;
            }, (error: unknown) => {
                if (this.#live.get(handle.id)?.token === token) this.options.report("preset-invalid", `${handle.plugin} 的预设 ${handle.id} 不可用：读文件出错`, {plugin: handle.plugin, preset: handle.id, reason: error instanceof Error ? error.message : String(error)});
                return null;
            });
            this.#live.set(handle.id, {token, result});
            this.options.received?.(handle);
        },
        revoke: (handle) => {
            this.#live.delete(handle.id);
            this.#available.delete(handle.id);
        },
    };
}
