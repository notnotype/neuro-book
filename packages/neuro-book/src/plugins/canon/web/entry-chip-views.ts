/**
 * 富文本编辑器里小块的画法（canon/author-ui.md 输出 48）：标签节点与条件节点的节点视图，值经 `Decoration.node` 挂在节点上（`spec.values`，
 * 随事务映射位置，不进文档与撤销历史）。显示什么由 `entry-chip.ts` 的 `chipOf` 算，与阅读视图同一份判断。
 *
 * 外面一层透明的壳、里面才是小块：光标停在小块后面时，DOM 里的位置是“段落的第 n 个子节点前”，Chrome 贴着前面最后一段文字画光标；
 * 那段文字若在小块里，光标就画在值里面。壳的末尾放一个细空格当尾巴，光标贴着它画，落在小块与后文之间的空隙里；壳整个不可编辑
 * （w00055 t01 spike 开发者试过的做法，坑记在 nb-ui 设计语言第 79 条）。
 */

import type {JSONContent} from "@tiptap/core";
import type {AppContext} from "vue";
import type {Node as PMNode} from "@tiptap/pm/model";
import {Plugin, PluginKey} from "@tiptap/pm/state";
import type {EditorState} from "@tiptap/pm/state";
import {Decoration, DecorationSet} from "@tiptap/pm/view";
import type {EditorView, NodeView, NodeViewConstructor} from "@tiptap/pm/view";

import {lexTags} from "@notnotype/nb-canon/grammar";

import {FIELDS_TAG} from "../shared/tags";

import type {EntryTextValue} from "./components/text/entry-text";
import {chipOf} from "./entry-chip";
import type {ChipContext, ChipModel} from "./entry-chip";
import {ENTRY_IF_NODE, ENTRY_TAG_NODE} from "./entry-syntax";
import type {EntryIfBranch} from "./entry-syntax";
import {alignValues, tagHasValue} from "./entry-values";
import type {TagValue} from "./entry-values";
import type {ComponentViewContext} from "./component-views";
import type {TagKit, TagViewProps} from "./tag-kit";
import {tagMount} from "./tag-mount";

/** 登记的标签（tags.md）：登记表与界面，挂组件用的宿主 `appContext`。 */
export interface ChipTags {
    kit(): TagKit | null;
    readonly appContext: AppContext | null;
}

/** 节点视图向宿主要的东西：小块的上下文（字段、改过、正在算、界面文字）与“显示全部分支”。 */
export interface ChipHost {
    context(): ChipContext;
    /** 宿主不给时登记的标签画成文字小块。 */
    readonly tags?: ChipTags;
    /**
     * 编辑版式时给（author-ui.md 输出 55）：整块摆的视图标签按模块类型拿只读的读写入口，挂真实的界面；条目上没有这个模块时 null，
     * 照旧写标题。主文字里不给：视图标签只写标题。
     */
    readonly viewContext?: (type: string) => ComponentViewContext | null;
    showBranches(): boolean;
    /** 条件小块的说明文字：没有一支成立、未知；`named` 拼读屏名字（种类、显示名、值与状态，标点随语言）。 */
    words(): {readonly noBranch: string; readonly unknown: string; readonly condition: string; readonly noView: string; readonly viewFailed: string; named: ChipNamer};
}

/** 读屏名字里要说的：种类、显示名、显示的值（条件没有）、状态与“改过”。 */
export type ChipName = Pick<ChipModel, "kind" | "label" | "state" | "changed" | "reason"> & {readonly text: string | null};
export type ChipNamer = (chip: ChipName) => string;

export const entryValuesKey = new PluginKey<DecorationSet>("canonEntryValues");

/** 挂值的插件：状态是一组节点装饰，文档变了随之映射；`setEntryValues` 整组换掉。 */
export function entryValuesPlugin(): Plugin<DecorationSet> {
    return new Plugin<DecorationSet>({
        key: entryValuesKey,
        state: {
            init: () => DecorationSet.empty,
            apply: (tr, set) => (tr.getMeta(entryValuesKey) as DecorationSet | undefined) ?? set.map(tr.mapping, tr.doc),
        },
        props: {decorations: (state) => entryValuesKey.getState(state)},
    });
}

/** 一个节点带着哪些标签（按先后、只算该有值的）：标签节点是它自己，条件是开标签、各支起头的标签与支里的标签。 */
function tagsOf(node: PMNode): string[] {
    if (node.type.name === ENTRY_TAG_NODE) return [node.attrs.source as string].filter(tagHasValue);
    const tags: string[] = [];
    const fromJSON = (nodes: readonly JSONContent[]): void => {
        for (const child of nodes) {
            if (child.type === ENTRY_TAG_NODE) tags.push(String(child.attrs?.source ?? ""));
            else if (child.content !== undefined) fromJSON(child.content);
        }
    };
    tags.push(node.attrs.open as string);
    for (const branch of node.attrs.branches as readonly EntryIfBranch[]) {
        if (branch.head !== null) tags.push(branch.head);
        fromJSON(branch.content);
    }
    return tags.filter(tagHasValue);
}

/**
 * 把一版值对到此刻的文档上，交回整组装饰（`entry-values.ts` 的对齐）。对不上的标签不挂值：小块按 `chipOf` 显示“计算中”或这一页已读到的值。
 */
export function valueDecorations(state: EditorState, sequence: readonly TagValue[]): DecorationSet {
    const nodes: Array<{node: PMNode; at: number; tags: string[]}> = [];
    state.doc.descendants((node, at) => {
        if (node.type.name === ENTRY_TAG_NODE || node.type.name === ENTRY_IF_NODE) {
            nodes.push({node, at, tags: tagsOf(node)});
            return false;
        }
        return true;
    });
    const aligned = alignValues(nodes.flatMap((item) => item.tags), sequence);
    let cursor = 0;
    const decorations = nodes.map(({node, at, tags}) => {
        const values = aligned.slice(cursor, cursor + tags.length);
        cursor += tags.length;
        return Decoration.node(at, at + node.nodeSize, {}, {values});
    });
    return DecorationSet.create(state.doc, decorations);
}

/** 整组换掉挂在小块上的值：不改文档、不进撤销历史。 */
export function setEntryValues(view: EditorView, set: DecorationSet): void {
    view.dispatch(view.state.tr.setMeta(entryValuesKey, set).setMeta("addToHistory", false));
}

const valuesIn = (decorations: readonly Decoration[]): ReadonlyArray<EntryTextValue | undefined> => {
    for (const decoration of decorations) {
        const values = (decoration.spec as {values?: ReadonlyArray<EntryTextValue | undefined>}).values;
        if (values !== undefined) return values;
    }
    return [];
};

/** 壳：不可编辑，末尾一个细空格。 */
function shell(): {dom: HTMLElement; face: HTMLElement} {
    const dom = document.createElement("span");
    dom.className = "entry-atom";
    dom.contentEditable = "false";
    const face = document.createElement("span");
    const tail = document.createElement("span");
    tail.className = "entry-atom__tail";
    tail.textContent = String.fromCharCode(0x2009);
    dom.append(face, tail);
    return {dom, face};
}

/**
 * 把小块的样子写到壳与面上：测试与读屏看属性，样子看类名。登记标签另写的（`data-chip-tag`、块级的类）先清掉，由标签那一支
 * 按需加回：节点视图会被换给同一位置的另一个小块。
 */
function paintChip(dom: HTMLElement, face: HTMLElement, model: ChipModel, named: ChipNamer): void {
    dom.dataset.entryChip = model.kind;
    dom.dataset.chipState = model.state;
    // 名字：编辑版式时悬停浮出（样式在 EntryRichInput 的版式那一档），别处不显示。
    dom.dataset.chipName = model.label;
    if (model.changed === undefined) delete dom.dataset.chipChanged;
    else dom.dataset.chipChanged = model.changed;
    delete dom.dataset.chipTag;
    dom.classList.remove("entry-atom--block", "entry-atom--view");
    dom.setAttribute("aria-label", named(model));
    dom.title = model.reason ?? (model.changed === undefined ? model.label : `${model.label}（${model.changed}）`);
    face.className = `entry-chip entry-chip--${model.kind} entry-chip--${model.state}`;
    face.textContent = model.text;
}

/** 标签原文里写了的属性（属性值按写法原样）。 */
const writtenAttributes = (source: string): Record<string, string> => Object.fromEntries((lexTags(source)[0]?.attributes ?? []).map((attribute) => [attribute.name, attribute.value ?? ""]));

/**
 * 登记的标签画成块还是行内（author-ui.md 输出 48）：声明是块级、并且它独占顶层的一段时画成块；在句子中间、列表、表格、引用里
 * 照行内画。
 */
function placedAsBlock(view: EditorView, getPos: () => number | undefined, display: "inline" | "block" | undefined): boolean {
    if (display !== "block") return false;
    const pos = getPos();
    if (pos === undefined) return false;
    const $pos = view.state.doc.resolve(pos);
    return $pos.depth === 1 && $pos.parent.type.name === "paragraph" && $pos.parent.childCount === 1;
}

/** 标签节点的视图。登记的标签在面里挂插件的组件，其余写文字。 */
export function tagView(host: ChipHost): NodeViewConstructor {
    return (initial, view, getPos, decorations): NodeView => {
        const {dom, face} = shell();
        // 顶层的小块点了（或选中按 Enter）开浮层：读屏当按钮读。条件里各支的小块不单独开，不给。
        dom.setAttribute("role", "button");
        let node = initial;
        let values = valuesIn(decorations);
        // 插件组件的挂载点：面里的一层，只在画组件时放进面里。
        const holder = document.createElement("span");
        holder.className = "entry-chip__view";
        holder.inert = true;
        const mounted = tagMount(holder, host.tags?.appContext ?? null);
        // 组件渲染抛错时的组件与值：同一个组件拿同一组值不再挂（画“没有界面”）；组件重新交付或值换了就再试一次。
        let failed: {readonly component: unknown; readonly values: typeof values} | null = null;
        const paint = (): void => {
            const source = node.attrs.source as string;
            const value = values[0];
            const model = chipOf(source, value, host.context());
            const kit = host.tags?.kit() ?? null;
            if (model.kind !== "tag" || host.tags === undefined) {
                mounted.unmount();
                paintChip(dom, face, model, host.words().named);
                return;
            }
            const words = host.words();
            const name = lexTags(source)[0]?.name ?? "";
            const registered = kit?.tag(name);
            const slot = kit?.view(name) ?? {status: "none" as const};
            // 视图标签与 `<Fields>`（canon/tags.md 的视图标签）的界面要这个模块的读写入口：主文字的编辑器里没有，只写标题（挂上去只是
            // 一个空框，`<Fields>` 还会写“没有这个模块”）。编辑版式时宿主按模块类型给只读的入口，整块摆的视图标签挂真实界面
            // （author-ui.md 输出 55）；行内摆的、条目上没有这个模块的照样写标题。`<Fields>` 没有模块类型，它的界面经 inject 拿入口，
            // 节点视图是另起的渲染根、拿不到宿主 provide 的那一份，也照样写标题。
            const viewTag = registered?.declaration.component !== undefined || registered?.id === FIELDS_TAG;
            const block = placedAsBlock(view, getPos as () => number | undefined, registered?.declaration.display);
            const type = registered?.declaration.component;
            const context = viewTag && block && host.viewContext !== undefined && type !== undefined ? host.viewContext(type) : null;
            const live = context !== null;
            const wantsView = (!viewTag || live) && (model.state === "value" || model.state === "pending");
            const broke = slot.status === "ready" && failed !== null && failed.component === slot.component && failed.values === values;
            // 登记表读到了才判“没有界面”（界面没交、加载失败、渲染出错，写描述）；还没读到、界面还在加载时照等值画。
            const missing = wantsView && (kit?.registry() ?? null) !== null && (slot.status === "none" || slot.status === "failed" || broke);
            const description = value !== undefined && "registered" in value ? value.description : model.text;
            const shown: ChipModel = missing ? {...model, state: "view-missing", text: description, reason: slot.status === "none" ? words.noView : words.viewFailed} : model;
            paintChip(dom, face, shown, words.named);
            dom.dataset.chipTag = name;
            dom.dataset.chipName = model.text;
            dom.classList.toggle("entry-atom--block", block);
            // 真的挂上了界面才画成版式的块（框与名字）；没有界面、写法不对、值没算时照登记标签的样子。
            const showing = !missing && wantsView && slot.status === "ready";
            dom.dataset.chipView = !viewTag ? "" : live && showing ? "live" : "title";
            dom.classList.toggle("entry-atom--view", live && showing);
            face.classList.add(`entry-chip--${block ? "block" : "inline"}`);
            if (showing) {
                const shared = context === null ? {} : {context};
                const props: TagViewProps = value !== undefined && "registered" in value
                    ? {attributes: value.attributes, values: value.values, description: value.description, display: block ? "block" : "inline", state: "value", ...shared}
                    : {attributes: writtenAttributes(source), values: {}, description, display: block ? "block" : "inline", state: "pending", ...shared};
                face.replaceChildren(holder);
                const attempt = {component: slot.component, values};
                mounted.show(slot.component, props, () => {
                    failed = attempt;
                    // 出错时 Vue 正在渲染：等这一轮做完再换成“没有界面”。
                    queueMicrotask(paint);
                });
            } else {
                mounted.unmount();
            }
        };
        paint();
        return {
            dom,
            update: (next, nextDecorations) => {
                if (next.type !== node.type) return false;
                node = next;
                values = valuesIn(nextDecorations);
                paint();
                return true;
            },
            // 小块里没有可编辑的内容：DOM 的变化都不交给 ProseMirror 解析。
            ignoreMutation: () => true,
            destroy: () => mounted.unmount(),
        };
    };
}

/** 一支的行内内容画成 DOM：文字带强调、代码、删除线；链接只画文字；支里的标签画成小块（值按先后取）。 */
function paintBranch(target: HTMLElement, content: readonly JSONContent[], take: () => EntryTextValue | undefined, context: ChipContext, named: ChipNamer): void {
    for (const child of content) {
        if (child.type === "text") {
            let element: Node = document.createTextNode(child.text ?? "");
            for (const mark of child.marks ?? []) {
                const tag = mark.type === "bold" ? "strong" : mark.type === "italic" ? "em" : mark.type === "code" ? "code" : mark.type === "strike" ? "del" : null;
                if (tag === null) continue;
                const wrapper = document.createElement(tag);
                wrapper.append(element);
                element = wrapper;
            }
            target.append(element);
        } else if (child.type === ENTRY_TAG_NODE) {
            const source = String(child.attrs?.source ?? "");
            const {dom, face} = shell();
            paintChip(dom, face, chipOf(source, tagHasValue(source) ? take() : undefined, context), named);
            target.append(dom);
        } else if (child.type === "hardBreak") target.append(document.createElement("br"));
        else if (child.content !== undefined) paintBranch(target, child.content, take, context, named);
    }
}

/** 条件节点的视图：只画生效的那一支（极淡的底色）；没有一支成立是淡的占位；打开“显示全部分支”时每支都画、没生效的变淡。 */
export function conditionView(host: ChipHost): NodeViewConstructor {
    return (initial, _view, _getPos, decorations): NodeView => {
        const {dom, face} = shell();
        dom.setAttribute("role", "button");
        let node = initial;
        let values = valuesIn(decorations);
        // 上一次画时是不是“显示全部分支”：只有翻开的那一次让没生效的几支淡入，值表到了的重画不重放。
        let shownAll = host.showBranches();
        const paint = (): void => {
            const context = host.context();
            const revealing = host.showBranches() && !shownAll;
            shownAll = host.showBranches();
            const words = host.words();
            const branches = node.attrs.branches as readonly EntryIfBranch[];
            const head = values[0] as Extract<EntryTextValue, {result: unknown}> | undefined;
            const taken = head?.taken ?? null;
            const unknown = head !== undefined && taken === null && values.some((value) => value !== undefined && "result" in value && value.result === null);
            dom.dataset.entryChip = "if";
            dom.dataset.chipState = head === undefined ? (context.computing ? "pending" : "uncomputed") : taken === null ? (unknown ? "unknown" : "no-branch") : "value";
            if (taken === null) delete dom.dataset.chipBranch;
            else dom.dataset.chipBranch = String(taken);
            face.className = `entry-if entry-if--${dom.dataset.chipState}${host.showBranches() ? " entry-if--all" : ""}`;
            face.replaceChildren();
            // 支里的标签按先后取值：值的第 0 项是开标签自己，各支起头的 ElseIf 也占一项。
            let cursor = 1;
            const take = (): EntryTextValue | undefined => values[cursor++];
            branches.forEach((branch, index) => {
                if (branch.head !== null && /^<ElseIf\b/u.test(branch.head)) cursor += 1;
                const part = document.createElement("span");
                part.className = `entry-if__branch${index === taken ? " entry-if__branch--taken" : revealing ? " entry-if__branch--entering" : ""}`;
                part.dataset.branch = String(index);
                paintBranch(part, branch.content, take, context, words.named);
                const shown = host.showBranches() || index === taken;
                if (!shown) part.hidden = true;
                face.append(part);
            });
            if (taken === null && !host.showBranches()) {
                // 值还没回来（或整篇太长不算）时不知道哪一支成立：写“条件”，样子同计算中、没有算的小块。
                const placeholder = document.createElement("span");
                placeholder.className = head === undefined ? `entry-chip entry-chip--if entry-chip--${dom.dataset.chipState}` : "entry-if__placeholder";
                placeholder.textContent = head === undefined ? words.condition : unknown ? words.unknown : words.noBranch;
                face.append(placeholder);
            }
            dom.setAttribute("aria-label", words.named({kind: "if", label: node.attrs.open as string, text: null, state: dom.dataset.chipState as ChipModel["state"]}));
            dom.title = node.attrs.open as string;
        };
        paint();
        return {
            dom,
            update: (next, nextDecorations) => {
                if (next.type !== node.type) return false;
                node = next;
                values = valuesIn(nextDecorations);
                paint();
                return true;
            },
            ignoreMutation: () => true,
        };
    };
}
