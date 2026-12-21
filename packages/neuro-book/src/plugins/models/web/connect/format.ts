/**
 * 面板里价钱与“一次能读多少”的写法（docs/specs/models/connect.md 输出 7、15）：数由 `shared/cny.ts` 算，这里只按目录写成字。
 * 不到 1 分写“不到 1 分”，不到 1 角写分，不到 1 元写角，以上写元。
 */

import type {CnyEstimate} from "../../shared/contracts";
import type {ModelsText} from "../text";

export function priceText(text: ModelsText, estimate: CnyEstimate): string | null {
    switch (estimate.kind) {
        case "none": return null;
        case "free": return text("connect.model.free");
        case "plan": return text("connect.model.plan");
        case "below-cent": return text("connect.price.belowCent");
        case "amount":
            if (estimate.yuan < 0.095) return text("connect.price.fen", {n: Math.max(1, Math.round(estimate.yuan * 100))});
            if (estimate.yuan < 0.95) return text("connect.price.mao", {n: Math.round(estimate.yuan * 10)});
            return text("connect.price.yuan", {n: estimate.yuan < 10 ? Number(estimate.yuan.toFixed(1)) : Math.round(estimate.yuan)});
    }
}

/** 上下文窗口按一字一个计费单位折成字数；不明时为 null。 */
export function readsText(text: ModelsText, contextWindow: number | null): string | null {
    if (contextWindow === null || contextWindow <= 0) return null;
    if (contextWindow >= 1_000_000) return text("connect.model.readsMillion");
    return text("connect.model.reads", {wan: Math.max(1, Math.round(contextWindow / 10_000)), chars: contextWindow.toLocaleString("en-US")});
}
