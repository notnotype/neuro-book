/**
 * 接上模型失败的分类（docs/specs/models/connect.md 输出 10、11），接上模型面板与新手引导共用这一份。输入是模型服务的检测结果
 * （`kind` 加 `code`，nb-harness 的 `ModelErrorKind`）或列表状态的 `error.reason`；输出是界面按它说人话的码。
 */

import type {ListingState} from "@notnotype/nb-models/contract";

export type ConnectFailureCode = "auth" | "quota" | "network" | "model" | "busy" | "local" | "address" | "no-model" | "window" | "unavailable" | "other";

export const CONNECT_FAILURE_CODES: readonly ConnectFailureCode[] = ["auth", "quota", "network", "model", "busy", "local", "address", "no-model", "window", "unavailable", "other"];

/** 连的是不是这台电脑上的服务：连不上时说“没找到 Ollama”，而不是“连不上网”。 */
export interface FailurePlace {
    readonly local: boolean;
}

/** 检测失败（`check` 的 `{kind, code}`）的码。 */
export function connectFailureOf(failure: {readonly kind: string; readonly code: string | null}, place: FailurePlace): ConnectFailureCode {
    switch (failure.kind) {
        case "auth": return "auth";
        case "quota": return "quota";
        case "rate_limit": return "busy";
        case "network": return place.local ? "local" : "network";
        case "local":
            if (failure.code?.startsWith("proxy-") === true) return "network";
            if (failure.code === "model-incomplete") return "window";
            return "other";
        case "provider":
            if (failure.code === "model-not-found") return "model";
            if (failure.code === "not-found") return "address";
            return "other";
        default: return "other";
    }
}

type ListingReason = NonNullable<ListingState["error"]>["reason"];

/**
 * 拉列表失败、而且这家一个能用的模型都没有时的码。`cancelled` 是被新一轮拉取替换，交回 null 表示接着等。`bad-response` 包括
 * 402、429、5xx 与不是名单的内容，快照里分不出来，只能说没拿到名单。
 */
export function listingFailureOf(reason: ListingReason, place: FailurePlace): ConnectFailureCode | null {
    switch (reason) {
        case "auth":
        case "no-credentials": return "auth";
        case "not-found": return "address";
        case "unreachable":
        case "timeout":
        case "proxy": return place.local ? "local" : "network";
        case "storage": return "other";
        case "bad-response": return "no-model";
        case "cancelled": return null;
    }
}
