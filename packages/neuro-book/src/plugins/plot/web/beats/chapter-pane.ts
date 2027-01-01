/**
 * “本章剧情”顶上四页（docs/specs/plot/author-ui.md 输出 33）：按写作的先后排，粗纲、节拍、人物、伏笔。
 * 兼容旧版存下来的分页（`write` + 叠放的 `leaf`，以及已并进节拍页的 `outline`）：打开时稳当地换到对应的新页，不报错。
 */

export type CheatPane = "draft" | "beats" | "people" | "seeds";

export const CHEAT_PANES: readonly CheatPane[] = ["draft", "beats", "people", "seeds"];

export interface LegacyCheatPane {
    readonly pane?: unknown;
    readonly leaf?: unknown;
}

/**
 * 把以前存下的页名或叠放次序换到现在的四页；旧版 `outline`（细纲页）并进节拍页，认不出的值按这一章有没有节拍落到节拍或粗纲，不抛错。
 */
export function migrateCheatPane(raw: LegacyCheatPane | null | undefined, hasBeats: boolean): CheatPane {
    const fallback: CheatPane = hasBeats ? "beats" : "draft";
    if (raw == null || typeof raw !== "object") return fallback;
    const {pane, leaf} = raw;
    if (pane === "draft" || pane === "beats" || pane === "people" || pane === "seeds") return pane;
    if (pane === "outline" || pane === "items") return "beats";
    if (pane === "write" || pane === undefined || pane === null) {
        if (leaf === "draft") return "draft";
        if (leaf === "items" || leaf === "beats") return "beats";
        return fallback;
    }
    return fallback;
}
