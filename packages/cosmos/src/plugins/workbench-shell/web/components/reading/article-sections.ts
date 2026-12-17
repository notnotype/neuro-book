/**
 * 把条目的段落切成带小标题的章节：以 `## ` 开头的段落开一节，其余段落并进当前节、按 Markdown 渲染。
 * 第一个小标题之前的内容是没有标题的开头一节。
 */

export interface ArticleSection {
    readonly id: string;
    readonly heading: string | null;
    readonly markdown: string;
}

export function articleSections(paragraphs: ReadonlyArray<string>): ArticleSection[] {
    const sections: Array<{heading: string | null; blocks: string[]}> = [];
    for (const paragraph of paragraphs) {
        const heading = /^##\s+(.+)$/u.exec(paragraph.trim());
        if (heading !== null) {
            sections.push({heading: heading[1]!, blocks: []});
            continue;
        }
        if (sections.length === 0) sections.push({heading: null, blocks: []});
        sections[sections.length - 1]!.blocks.push(paragraph);
    }
    return sections.map((section, index) => ({id: `section-${String(index)}`, heading: section.heading, markdown: section.blocks.join("\n\n")}));
}
