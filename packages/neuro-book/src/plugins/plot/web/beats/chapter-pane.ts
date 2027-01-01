/**
 * “本章剧情”顶上的几页（docs/specs/plot/author-ui.md 输出 33、41）：按写作的先后排，粗纲、节拍、细纲、人物、设定、伏笔；这一章有稿子时多一页稿子。
 * 兼容旧版存下来的分页（`write` + 叠放的 `leaf`）：打开时稳当地换到对应的那一页，不报错。
 */

export type CheatPane = "draft" | "beats" | "outline" | "people" | "canon" | "seeds" | "prose";

export const CHEAT_PANES: readonly CheatPane[] = ["draft", "beats", "outline", "people", "canon", "seeds", "prose"];

export interface LegacyCheatPane {
    readonly pane?: unknown;
    readonly leaf?: unknown;
}

/**
 * 把以前存下的页名或叠放次序换到现在的几页；认不出的值按这一章有没有节拍落到节拍或粗纲，不抛错。
 */
export function migrateCheatPane(raw: LegacyCheatPane | null | undefined, hasBeats: boolean): CheatPane {
    const fallback: CheatPane = hasBeats ? "beats" : "draft";
    if (raw == null || typeof raw !== "object") return fallback;
    const {pane, leaf} = raw;
    const known = CHEAT_PANES.find((item) => item === pane);
    if (known !== undefined) return known;
    if (pane === "items") return "beats";
    if (pane === "write" || pane === undefined || pane === null) {
        if (leaf === "draft") return "draft";
        if (leaf === "items" || leaf === "beats") return "beats";
        return fallback;
    }
    return fallback;
}
