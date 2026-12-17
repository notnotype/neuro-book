/**
 * 把条目的段落切成带小标题的章节：以 `## ` 开头的段落开一节，其余段落并进当前节。
 * 第一个小标题之前的内容是没有标题的开头一节。纯文本正文不认小标题记号，整篇是一节。
 */

export interface ArticleSection {
    readonly id: string;
    readonly heading: string | null;
    readonly blocks: ReadonlyArray<string>;
}

export function articleSections(paragraphs: ReadonlyArray<string>, plain: boolean): ArticleSection[] {
    const sections: Array<{heading: string | null; blocks: string[]}> = [];
    for (const paragraph of paragraphs) {
        const heading = plain ? null : /^##\s+(.+)$/u.exec(paragraph.trim());
        if (heading !== null) {
            sections.push({heading: heading[1]!, blocks: []});
            continue;
        }
        if (sections.length === 0) sections.push({heading: null, blocks: []});
        sections[sections.length - 1]!.blocks.push(paragraph);
    }
    return sections.map((section, index) => ({id: `section-${String(index)}`, ...section}));
}
