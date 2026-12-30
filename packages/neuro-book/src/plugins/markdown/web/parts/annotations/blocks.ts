/**
 * 从文档里取出能画标记的段落，和它交给贡献方的文字。
 *
 * 交出的文字与段落的内容等长：不该认的字（行内代码、链接）与图片、换行各占同样长的 `ANNOTATION_BARRIER`，所以文字里的下标加上
 * 段落的起点就是文档位置，也不会把两边的字连起来认。注音与粗体这些是文字上的标记，不占位置，跨过它们照样连着。
 */

import type {Node as PMNode} from "@tiptap/pm/model";

export const ANNOTATION_BARRIER = "\u{FFFC}";

export interface ProseBlock {
    readonly node: PMNode;
    /** 段落节点在文档里的位置；文字从 `pos + 1` 起。 */
    readonly pos: number;
}

/** 不认也不画的字：链接有自己的样子和点击，行内代码不是正文。 */
export const SKIPPED_MARKS: ReadonlySet<string> = new Set(["link", "code"]);

/** 文档里的正文段落，按先后。标题、代码块、原样保留的片段不算。 */
export function proseBlocks(doc: PMNode): ProseBlock[] {
    const found: ProseBlock[] = [];
    doc.descendants((node, pos) => {
        if (!node.isTextblock) return true;
        if (node.type.name === "paragraph" && node.content.size > 0) found.push({node, pos});
        return false;
    });
    return found;
}

const texts = new WeakMap<PMNode, string>();

/** 一段交出去的文字。节点不可变，同一个节点只算一次。 */
export function blockText(node: PMNode): string {
    const known = texts.get(node);
    if (known !== undefined) return known;
    let text = "";
    node.forEach((child) => {
        text += child.isText && !child.marks.some((mark) => SKIPPED_MARKS.has(mark.type.name)) ? child.text ?? "" : ANNOTATION_BARRIER.repeat(child.nodeSize);
    });
    texts.set(node, text);
    return text;
}
