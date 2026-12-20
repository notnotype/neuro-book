/**
 * 停靠区借用向导的外框（`AgentWizardFrame` 的停靠变体）：审批、提问、模式切换三种向导照常画自己的内容，外框从这里读停靠区的标题行——
 * 来源（图标换成子代理的、标题写“子代理「名字」”）、“第 n / m 个”、上一个、下一个、打开子会话。只有 `AgentDock` 提供它，
 * 同步向导里读到的是 null。
 */

import type {ComputedRef, InjectionKey} from "vue";

import type {PendingInputSource} from "../../types";
import type {AgentTextApi} from "../text";

export type DockFrame = {
    readonly source?: PendingInputSource;
    /** “第 n / m 个”；只有一个时不给。 */
    readonly count?: string;
    /** 不可用时不给。 */
    readonly previous?: () => void;
    readonly next?: () => void;
    readonly open?: () => void;
};

/** 带来源的一句：标题行、收起的小条与读屏播报都这样写。 */
export function sourceLine(t: AgentTextApi["t"], source: PendingInputSource, what: string): string {
    const {name, place} = source;
    if (source.kind !== "external") return t("dock.fromSubagent", {name, what});
    return place === undefined ? t("dock.fromExternal", {name, what}) : t("dock.fromExternalIn", {name, place, what});
}

export const dockFrameKey: InjectionKey<ComputedRef<DockFrame>> = Symbol("nb-agent-ui/dock-frame");
