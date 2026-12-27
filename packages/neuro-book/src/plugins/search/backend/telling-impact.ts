/**
 * 世界引擎联动预检（docs/specs/search/search.md 输出 14、15）：
 * 1. 按 `nb-canon` 的 `paragraphsOf` 与 `quote + nth` 定位口径（不剥离 YAML frontmatter，按行 trim 后非空段 1-based 计数），
 *    在正文替换前后精确检测涉及章节的正文讲述是否保持有效（`intact`/`shifted`）、失联（`lost`）或错绑到另一处同文段落（`misbound`）；
 * 2. 检测替换查询词是否命中 `nb-canon` 未删除设定条目的主名或当前有效别名（`entityHints`，温和提示直达设定卡，不跨日志自动代写）。
 *
 * 所有对 `CanonSnapshot` 的读取均在拿到快照的同一个同步段内完成并拷出纯数据，绝不跨 `await` 持有快照。
 */

import type {CanonReadView} from "@notnotype/nb-canon/schema";

import type {CanonProject} from "nbook/plugins/canon/shared/contracts";

import {foldText1To1} from "../shared/contracts";
import type {FoldOptions, ReplaceEntityHint, TellingImpactItem} from "../shared/contracts";

export interface RawChapterEdit {
    readonly rawStart: number;
    readonly rawEnd: number;
    readonly replacement: string;
}

export interface SnapshotChapterTelling {
    readonly tellingId: string;
    readonly ownerKind: "change" | "entry";
    readonly ownerId: string;
    readonly chapterId: string;
    readonly quote: string;
    readonly nth: number;
}

interface IndexedParagraph {
    readonly paragraph: number;
    readonly text: string;
    /** 该段 `trim()` 后的首字符在原始全文中的 UTF-16 偏移。 */
    readonly rawTrimmedStart: number;
}

interface LocatedQuoteOccurrence {
    readonly paragraph: number;
    readonly offsetInParagraph: number;
    readonly rawStart: number;
    readonly rawEnd: number;
}

/**
 * 与 `@notnotype/nb-canon` `paragraphsOf(text)` 完全同口径的切段，并额外记录每段 `trim` 后在 `rawText` 中的精确起始偏移。
 */
export function extractParagraphsWithRawOffsets(rawText: string): ReadonlyArray<IndexedParagraph> {
    const out: IndexedParagraph[] = [];
    let lineStart = 0;
    let index = 0;
    const len = rawText.length;

    const pushLine = (start: number, end: number): void => {
        const line = rawText.slice(start, end);
        const trimmedStartLine = line.trimStart();
        const trimmed = trimmedStartLine.trimEnd();
        if (trimmed.length === 0) return;
        const leadingTrimmed = line.length - trimmedStartLine.length;
        out.push({
            paragraph: out.length + 1,
            text: trimmed,
            rawTrimmedStart: start + leadingTrimmed,
        });
    };

    while (index < len) {
        const code = rawText.charCodeAt(index);
        if (code === 0x0a) {
            pushLine(lineStart, index);
            index += 1;
            lineStart = index;
        } else if (code === 0x0d) {
            pushLine(lineStart, index);
            index += rawText.charCodeAt(index + 1) === 0x0a ? 2 : 1;
            lineStart = index;
        } else {
            index += 1;
        }
    }
    pushLine(lineStart, len);
    return out;
}

function locateOccurrences(paragraphs: ReadonlyArray<IndexedParagraph>, quote: string): ReadonlyArray<LocatedQuoteOccurrence> {
    if (quote.length === 0) return [];
    const found: LocatedQuoteOccurrence[] = [];
    for (const para of paragraphs) {
        for (let at = para.text.indexOf(quote); at >= 0; at = para.text.indexOf(quote, at + quote.length)) {
            const rawStart = para.rawTrimmedStart + at;
            found.push({
                paragraph: para.paragraph,
                offsetInParagraph: at,
                rawStart,
                rawEnd: rawStart + quote.length,
            });
        }
    }
    return found;
}

/**
 * 给定一章替换前后的原始全文、本章应用的严格升序不重叠编辑序列以及本章关联的正文讲述列表，计算每条讲述的影响状态。
 */
export function evaluateChapterTellingImpacts(
    beforeRawText: string,
    afterRawText: string,
    edits: ReadonlyArray<RawChapterEdit>,
    tellings: ReadonlyArray<SnapshotChapterTelling>,
): ReadonlyArray<TellingImpactItem> {
    if (tellings.length === 0) return [];
    const beforeParagraphs = extractParagraphsWithRawOffsets(beforeRawText);
    const afterParagraphs = extractParagraphsWithRawOffsets(afterRawText);
    const impacts: TellingImpactItem[] = [];

    for (const telling of tellings) {
        const beforeAll = locateOccurrences(beforeParagraphs, telling.quote);
        const afterAll = locateOccurrences(afterParagraphs, telling.quote);
        const beforeChosen = beforeAll[telling.nth - 1];
        const afterChosen = afterAll[telling.nth - 1];

        if (beforeChosen === undefined) {
            if (afterChosen !== undefined) {
                impacts.push({
                    tellingId: telling.tellingId,
                    ownerKind: telling.ownerKind,
                    ownerId: telling.ownerId,
                    chapterId: telling.chapterId,
                    quote: telling.quote,
                    nth: telling.nth,
                    status: "rebound",
                    afterParagraph: afterChosen.paragraph,
                });
            }
            continue;
        }

        if (afterChosen === undefined) {
            impacts.push({
                tellingId: telling.tellingId,
                ownerKind: telling.ownerKind,
                ownerId: telling.ownerId,
                chapterId: telling.chapterId,
                quote: telling.quote,
                nth: telling.nth,
                status: "lost",
                lostReason: afterAll.length === 0 ? "quote-not-found" : "nth-exceeds",
                beforeParagraph: beforeChosen.paragraph,
            });
            continue;
        }

        // 计算原第 nth 处原句经本章所有在它之前的编辑平移后的预期起点，以及原句区间自身是否被某条编辑覆盖/切割。
        let deltaBefore = 0;
        let overlappedByEdit = false;
        for (const edit of edits) {
            if (edit.rawEnd <= beforeChosen.rawStart) {
                deltaBefore += edit.replacement.length - (edit.rawEnd - edit.rawStart);
            } else if (edit.rawStart < beforeChosen.rawEnd && edit.rawEnd > beforeChosen.rawStart) {
                overlappedByEdit = true;
            }
        }
        const expectedAfterRawStart = beforeChosen.rawStart + deltaBefore;

        const sameUnderlyingAnchor = !overlappedByEdit
            ? afterChosen.rawStart === expectedAfterRawStart
            : afterChosen.rawStart === expectedAfterRawStart &&
              afterRawText.slice(expectedAfterRawStart, expectedAfterRawStart + telling.quote.length) === telling.quote;

        if (!sameUnderlyingAnchor) {
            impacts.push({
                tellingId: telling.tellingId,
                ownerKind: telling.ownerKind,
                ownerId: telling.ownerId,
                chapterId: telling.chapterId,
                quote: telling.quote,
                nth: telling.nth,
                status: "misbound",
                beforeParagraph: beforeChosen.paragraph,
                afterParagraph: afterChosen.paragraph,
            });
            continue;
        }

        const status = beforeChosen.paragraph === afterChosen.paragraph && beforeChosen.offsetInParagraph === afterChosen.offsetInParagraph
            ? "intact"
            : "shifted";
        impacts.push({
            tellingId: telling.tellingId,
            ownerKind: telling.ownerKind,
            ownerId: telling.ownerId,
            chapterId: telling.chapterId,
            quote: telling.quote,
            nth: telling.nth,
            status,
            beforeParagraph: beforeChosen.paragraph,
            afterParagraph: afterChosen.paragraph,
        });
    }

    return impacts;
}

function latestPositionOf(view: CanonReadView) {
    const lastChapter = view.chapters.at(-1);
    return lastChapter === undefined ? ({kind: "initial"} as const) : ({kind: "chapter", chapter: lastChapter, edge: "end"} as const);
}

/**
 * 在单个同步段内从 `CanonProject` 快照提取受影响章节的正文讲述与命中查询词的设定实体候选。
 */
export async function extractWorldPreflightData(
    canon: CanonProject | null,
    affectedChapterIds: ReadonlySet<string>,
    query: string,
    foldOptions: FoldOptions,
): Promise<{
    readonly tellingsByChapter: ReadonlyMap<string, ReadonlyArray<SnapshotChapterTelling>>;
    readonly entityHints: ReadonlyArray<ReplaceEntityHint>;
}> {
    if (canon === null) {
        return {tellingsByChapter: new Map(), entityHints: []};
    }
    const snapshot = await canon.snapshot();
    if ("code" in snapshot) {
        return {tellingsByChapter: new Map(), entityHints: []};
    }

    // 以下全部在同步段内读取 snapshot.view 并拷贝为纯对象。
    const view = snapshot.view;
    const tellingsByChapter = new Map<string, SnapshotChapterTelling[]>();
    if (affectedChapterIds.size > 0) {
        for (const item of view.tellings()) {
            const telling = item.telling;
            if (telling.source !== "chapter" || telling.chapter === undefined || telling.quote === undefined || telling.quote === "") {
                continue;
            }
            if (!affectedChapterIds.has(telling.chapter)) continue;
            const list = tellingsByChapter.get(telling.chapter) ?? [];
            list.push({
                tellingId: telling.id,
                ownerKind: item.owner.kind === "entry" ? "entry" : "change",
                ownerId: item.owner.id,
                chapterId: telling.chapter,
                quote: telling.quote,
                nth: telling.nth ?? 1,
            });
            tellingsByChapter.set(telling.chapter, list);
        }
    }

    const entityHints: ReplaceEntityHint[] = [];
    const trimmedQuery = query.trim();
    if (trimmedQuery.length > 0) {
        const foldedQuery = foldText1To1(trimmedQuery, foldOptions);
        const position = latestPositionOf(view);
        for (const summary of view.entries()) {
            if (summary.deleted === true) continue;
            const entry = view.entry(summary.id, position, "actual");
            if (entry === null || typeof entry === "string" || entry.deleted) continue;
            const foldedName = foldText1To1(entry.name, foldOptions);
            if (foldedName === foldedQuery) {
                entityHints.push({
                    entryId: summary.id,
                    entryName: entry.name,
                    entryKind: summary.type,
                    matchedField: "name",
                    aliases: [...entry.aliases],
                });
                continue;
            }
            const matchedAlias = entry.aliases.find((alias) => foldText1To1(alias, foldOptions) === foldedQuery);
            if (matchedAlias !== undefined) {
                entityHints.push({
                    entryId: summary.id,
                    entryName: entry.name,
                    entryKind: summary.type,
                    matchedField: "alias",
                    matchedAlias,
                    aliases: [...entry.aliases],
                });
            }
        }
    }

    return {tellingsByChapter, entityHints};
}
