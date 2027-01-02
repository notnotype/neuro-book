/**
 * 编辑器里哪几段注音要撑开（docs/specs/workbench/markdown-editing.md 输出 27）：读音比字宽时缺省探到两边的字上方，不把正文推开；
 * 挨着的两段读音探出来会碰到时，给两段都挂 `RUBY_CLOSE_CLASS`，样式（`display/markdown.css`）把它们撑到读音那么宽。
 *
 * 用装饰而不用选择器：CSS 的相邻兄弟看不到夹在中间的文字，两个注音之间隔着一句话也算相邻。宽度按字估，不量页面：
 * 估宽了只是多留一点空，所以西文字母往宽里估。探出多少的上限也在样式里，不到半个字，所以中间隔着一个汉字的两段碰不到，不用管。
 */

import type {MarkType, Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";

export const RUBY_CLOSE_CLASS = "nb-ruby-close";

interface Run {
    readonly from: number;
    readonly to: number;
    readonly base: string;
    readonly reading: string;
}

const WIDE = /[\u2E80-\uFFEF]/u;
/** 读音的字号是正文的七成（`.nb-ruby-text`）。 */
const READING_SCALE = 0.7;
/** 两段读音之间至少留这么宽，单位是正文的字号。 */
const MIN_GAP = 0.12;

/** 一段字大约多宽，单位是它自己的字号；带调的字母先合成一个字符再数。 */
const widthOf = (text: string, latin: number): number => [...text.normalize("NFC")].reduce((sum, char) => sum + (WIDE.test(char) ? 1 : latin), 0);

/** 读音一边探出多少；比字窄时是负的，读音两边有空。 */
const lean = (run: Run): number => (widthOf(run.reading, 0.55) * READING_SCALE - widthOf(run.base, 0.45)) / 2;

/** 一个文字块里要撑开的注音，位置从块的内容开头算。 */
function closeRuns(block: PMNode, type: MarkType): readonly Run[] {
    const runs: Run[] = [];
    /** 每段注音前面、到上一段为止夹着的字；图片与换行当成一个宽字。 */
    const gaps: string[] = [];
    let gap = "";
    block.forEach((child, offset) => {
        const mark = type.isInSet(child.marks);
        const text = child.isText ? child.text ?? "" : "\u3000";
        if (mark === undefined) {
            gap += text;
            return;
        }
        // 注音在最里层：一段注音被格式切开时，页面上每一截各有一份读音，所以一个文字节点算一段。
        runs.push({from: offset, to: offset + child.nodeSize, base: text, reading: String(mark.attrs.text ?? "")});
        gaps.push(gap);
        gap = "";
    });
    const close = new Set<Run>();
    for (let index = 1; index < runs.length; index += 1) {
        const [before, after, between] = [runs[index - 1]!, runs[index]!, gaps[index]!];
        if (WIDE.test(between) || lean(before) + lean(after) + MIN_GAP <= widthOf(between, 0.2)) continue;
        close.add(before).add(after);
    }
    return [...close];
}

export function rubySpacingPlugin(type: MarkType): Plugin {
    const key = new PluginKey<DecorationSet>("markdownRubySpacing");
    // 没改过的块节点还是同一个对象，打字时只重算正在写的那一段。
    const known = new WeakMap<PMNode, readonly Run[]>();
    const decorate = (doc: PMNode): DecorationSet => {
        const out: Decoration[] = [];
        doc.descendants((node, pos) => {
            if (!node.isTextblock) return true;
            let runs = known.get(node);
            if (runs === undefined) known.set(node, runs = closeRuns(node, type));
            for (const run of runs) out.push(Decoration.inline(pos + 1 + run.from, pos + 1 + run.to, {class: RUBY_CLOSE_CLASS}));
            return false;
        });
        return out.length === 0 ? DecorationSet.empty : DecorationSet.create(doc, out);
    };
    return new Plugin<DecorationSet>({
        key,
        state: {
            init: (_, state) => decorate(state.doc),
            apply: (tr, value) => (tr.docChanged ? decorate(tr.doc) : value),
        },
        props: {decorations: (state) => key.getState(state)},
    });
}
