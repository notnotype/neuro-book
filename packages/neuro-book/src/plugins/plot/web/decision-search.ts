/**
 * 「待定与约束」页的即时搜索（docs/specs/plot/author-ui.md 输出 14）：按页面上看得到的字匹配一项。
 */
import type {AuthorDecisionItem} from "../core/author/decisions";

/** 页面给出的名字：关联处在界面上显示的是条目名与章名，不是 id。 */
export interface DecisionNames {
    entry(id: string): string;
    chapter(id: string): string;
}

function haystack(item: AuthorDecisionItem, names: DecisionNames): string {
    const about = item.about.flatMap((target) => {
        if (target.kind === "entry") return [names.entry(target.id)];
        if (target.kind === "address") return [`${names.entry(target.entry)}.${target.path}`];
        if (target.kind === "chapter") return [names.chapter(target.id)];
        return [target.id];
    });
    return [
        item.id,
        item.text,
        item.conclusion,
        item.reason,
        item.risks,
        item.quote,
        item.supersededBy,
        item.suggestion?.conclusion,
        ...item.constraints,
        ...item.candidates,
        ...item.groups.map((group) => group.label),
        ...about,
        item.due === null ? null : names.chapter(item.due),
    ].filter((part) => part !== null && part !== undefined).join("\n").toLocaleLowerCase();
}

/** 空格分开的几个词都要命中；不分大小写。编号 `d34` 输 `34` 也能找到。空串匹配全部。 */
export function searchDecisions(items: readonly AuthorDecisionItem[], query: string, names: DecisionNames): readonly AuthorDecisionItem[] {
    const terms = query.toLocaleLowerCase().split(/\s+/u).filter((term) => term !== "");
    if (terms.length === 0) return items;
    return items.filter((item) => {
        const text = haystack(item, names);
        return terms.every((term) => text.includes(term));
    });
}
