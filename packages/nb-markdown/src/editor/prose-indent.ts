/**
 * 正文段落与列表的缩进记号（docs/specs/workbench/editor.md 输出 32）：给该首行缩进的段落挂 `PROSE_INDENT_CLASS`，给该整块缩进的
 * 正文列表挂 `PROSE_LIST_CLASS`（套在它里面的列表跟着它走，不另挂），缩多少、开不开由宿主的样式决定。只是装饰，不进文档，所以写回的文件、字数、复制与查找都不受它影响。
 *
 * 记号按“允许的”给：直接在正文里，或只套着批注块、双语块、左对齐与两端对齐的段落。列表、引用、提示块、表格之类的新容器缺省不缩进。
 * 用装饰而不用选择器，是因为 CSS 看不到文字节点：判不了“段首自己打了空格”与“只有图片的段落”。
 */

import {Extension} from "@tiptap/core";
import type {Node as PMNode, ResolvedPos} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

export const PROSE_INDENT_CLASS = "nb-prose-indent";
export const PROSE_LIST_CLASS = "nb-prose-list";

const LISTS: ReadonlySet<string> = new Set(["bulletList", "orderedList", "taskList"]);

/** 段首这些空白在纸面上占得出宽度（正文是 `pre-wrap`），再缩进就成了四格。半角空格不算：打一个空格不该让段落往左跳。 */
const OWN_INDENT = /^[\t\u00A0\u2002\u2003\u3000]/u;

/** 里面的段落仍是正文的容器。 */
function keepsProse(node: PMNode): boolean {
    const name = node.type.name;
    if (name === "markdownAlign") return node.attrs.align !== "center" && node.attrs.align !== "right";
    return name === "commentBlock" || name === "markdownBilingual";
}

/** 在这个位置插一个段落，它算不算正文。 */
export function inProse($pos: ResolvedPos): boolean {
    for (let depth = $pos.depth; depth > 0; depth -= 1) {
        const node = $pos.node(depth);
        if (node.type.name !== "paragraph" && !keepsProse(node)) return false;
    }
    return true;
}

function imageOnly(paragraph: PMNode): boolean {
    let image = false;
    for (let index = 0; index < paragraph.childCount; index += 1) {
        const child = paragraph.child(index);
        if (child.type.name === "image") image = true;
        else if (child.type.name !== "hardBreak" && !(child.isText && child.text?.trim() === "")) return false;
    }
    return image;
}

function indentable(paragraph: PMNode): boolean {
    const first = paragraph.firstChild;
    return !(first?.isText === true && OWN_INDENT.test(first.text ?? "")) && !imageOnly(paragraph);
}

/**
 * 有序列表给样式画序号用的两样：最大序号的位数（按它留列宽，两位数起整个列表的文字一起往右），与每一条自己的序号。
 * 序号写在列表项上而不让样式用 `counter(list-item)`：删掉一条（撤销“加一条”也是）之后，Chrome 不更新后面几条伪元素里的计数。
 */
function numberList(list: PMNode, pos: number, out: Decoration[]): void {
    const start = Number(list.attrs.start ?? 1);
    out.push(Decoration.node(pos, pos + list.nodeSize, {style: `--nb-list-digits: ${String(String(start + list.childCount - 1).length)}`}));
    list.forEach((item, offset, index) => {
        const from = pos + 1 + offset;
        out.push(Decoration.node(from, from + item.nodeSize, {"data-nb-list-number": String(start + index)}));
    });
}

function decorateList(list: PMNode, pos: number, out: Decoration[]): void {
    out.push(Decoration.node(pos, pos + list.nodeSize, {class: PROSE_LIST_CLASS}));
    if (list.type.name === "orderedList") numberList(list, pos, out);
    list.descendants((node, offset) => {
        if (node.type.name === "orderedList") numberList(node, pos + 1 + offset, out);
        return !node.isTextblock;
    });
}

function decorate(doc: PMNode): DecorationSet {
    const out: Decoration[] = [];
    doc.descendants((node, pos) => {
        if (LISTS.has(node.type.name)) {
            decorateList(node, pos, out);
            return false;
        }
        if (node.type.name !== "paragraph") return keepsProse(node);
        if (indentable(node)) out.push(Decoration.node(pos, pos + node.nodeSize, {class: PROSE_INDENT_CLASS}));
        return false;
    });
    return DecorationSet.create(doc, out);
}

const proseIndentKey = new PluginKey<DecorationSet>("markdownProseIndent");

export const MarkdownProseIndent = Extension.create({
    name: "markdownProseIndent",
    addProseMirrorPlugins() {
        return [new Plugin<DecorationSet>({
            key: proseIndentKey,
            state: {
                init: (_, state) => decorate(state.doc),
                apply: (tr, value) => (tr.docChanged ? decorate(tr.doc) : value),
            },
            props: {decorations: (state) => proseIndentKey.getState(state)},
        })];
    },
});
