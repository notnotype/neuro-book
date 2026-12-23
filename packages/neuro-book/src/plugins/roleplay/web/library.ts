/** 卡库的筛选（docs/specs/roleplay/trial.md 输出 4）：左栏与卡架共用。 */

import type {CardSummary} from "../shared/contracts";

const TAGS_MAX = 12;

/** 用得多的在前。 */
export function tagsOf(cards: readonly CardSummary[]): string[] {
    const counts = new Map<string, number>();
    for (const card of cards) for (const tag of new Set(card.tags)) if (tag.trim() !== "") counts.set(tag, (counts.get(tag) ?? 0) + 1);
    return [...counts].sort((a, b) => b[1] - a[1]).slice(0, TAGS_MAX).map(([tag]) => tag);
}

export function matchCard(card: CardSummary, query: string, tag: string): boolean {
    const wanted = query.trim().toLocaleLowerCase();
    return (tag === "" || card.tags.includes(tag)) && (wanted === "" || [card.name, card.creator, ...card.tags].some((part) => part.toLocaleLowerCase().includes(wanted)));
}
