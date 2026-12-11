/**
 * 链接地址的两层规则。
 *
 * - **缺省**（`isSafeHref`）：只挡会在页面里执行或带走数据的方案，作品内的地址与各种自定义方案照常。
 * - **协议白名单**（扩展组的 `linkProtocols`）：只能收紧缺省。给了它，链接必须是绝对地址、协议在名单里。生效处有三层，缺一不可：
 *   语言的链接扩展的 `isAllowedUri`（解析 HTML、粘贴规则、`setLink`、渲染与复制时抹掉 `href`）、编辑动作 `link`（它直接
 *   `addMark`，不经 `isAllowedUri`），以及这里的事务过滤（`setMark`、插入带标记的内容等别的写法）。
 *
 * 读入的文档不经事务（`codec.read` 直接建节点），里面已有的名单外链接留在文档里、写回原字节，只是页面与复制出的 HTML 里没有地址。
 */

import {Extension} from "@tiptap/core";
import type {Editor} from "@tiptap/core";
import type {Mark} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import {AddMarkStep, AddNodeMarkStep, ReplaceAroundStep, ReplaceStep} from "@tiptap/pm/transform";

/** 会在页面里执行或带走数据的方案：不写成链接（Tiptap 的默认检查对 `setLink` 之外的写入不起作用，这里自己拦）。 */
const UNSAFE_SCHEME = /^(?:javascript|vbscript|data):/iu;

/** 浏览器解析地址时会去掉空白与控制字符（`java\tscript:` 与 `javascript:` 同义），所以先去掉再判。 */
export const isSafeHref = (href: string): boolean => {
    const bare = href.replace(/[\u0000- \u007f]/gu, "");
    return bare !== "" && !UNSAFE_SCHEME.test(bare);
};

/**
 * 地址在协议白名单里：是绝对地址、协议在 `protocols`（不带冒号，如 `"https"`）里。相对地址、`//host`、`#锚点` 与认不出的写法都不算；
 * `javascript:` 这类就算列进名单也不算。
 */
export function isAllowedHref(href: string | null | undefined, protocols: ReadonlyArray<string>): boolean {
    if (typeof href !== "string" || !isSafeHref(href)) return false;
    try {
        // 按原样解析，不先删空格：`h ttps://…`、`https://a .example` 这类打错的地址在发布净化器那里过不了，收下只会让作者以为链接设上了。
        const {protocol} = new URL(href);
        return protocols.some((allowed) => `${allowed.toLowerCase()}:` === protocol);
    } catch {
        return false;
    }
}

/**
 * 宿主搬运已有内容的事务（`codec.reload` 换稿、写出后回填写法）要带的 meta（值为 `true`）：里面的名单外链接不是作者新设的。
 * 只在给了 `linkProtocols` 时有用。
 */
export const MARKDOWN_HOST_TRANSACTION = "nbMarkdownHostTransaction";

/** 事务里有没有“新设上”名单外的链接标记：给文字或节点加标记，或带着这种标记的内容被插入。 */
function addsDisallowedLink(tr: Transaction, protocols: ReadonlyArray<string>): boolean {
    const bad = (marks: readonly Mark[]): boolean => marks.some((mark) => mark.type.name === "link" && !isAllowedHref(mark.attrs.href as string | null, protocols));
    return tr.steps.some((step) => {
        if (step instanceof AddMarkStep || step instanceof AddNodeMarkStep) return bad([step.mark]);
        if (!(step instanceof ReplaceStep || step instanceof ReplaceAroundStep)) return false;
        let found = false;
        step.slice.content.descendants((node) => {
            if (bad(node.marks)) found = true;
        });
        return found;
    });
}

const NAME = "markdownLinkPolicy";

/**
 * 事务一层的守卫：整笔拒绝带名单外链接的事务，所以搬动、复制已有的这种内容（拖动、移动块、在链接文字中间打字）同样不生效。
 * 撤销与重做放行（把作者删掉的旧链接还回去，不是新设）。
 */
export const MarkdownLinkPolicy = Extension.create<{protocols: ReadonlyArray<string>}>({
    name: NAME,

    addOptions() {
        return {protocols: []};
    },

    addProseMirrorPlugins() {
        const {protocols} = this.options;
        return [
            new Plugin({
                key: new PluginKey(NAME),
                filterTransaction: (tr) => tr.getMeta(MARKDOWN_HOST_TRANSACTION) === true || tr.getMeta("history$") !== undefined || !addsDisallowedLink(tr, protocols),
            }),
        ];
    },
});

/** 这个编辑器的协议白名单；没装守卫（缺省）为 undefined。 */
export function linkProtocolsOf(editor: Editor): ReadonlyArray<string> | undefined {
    const policy = editor.extensionManager.extensions.find((extension) => extension.name === NAME);
    return (policy?.options as {protocols: ReadonlyArray<string>} | undefined)?.protocols;
}
