<script setup lang="ts">
/** 条目主文字的富文本输入框（同名 .md）：与源文字输入框同一个合同，读写经章节编辑器的编解码器加条目语法。 */
import {Editor, Extension} from "@tiptap/core";
import {Slice} from "@tiptap/pm/model";
import type {Fragment, Node as PMNode} from "@tiptap/pm/model";
import {EditorState, NodeSelection, TextSelection} from "@tiptap/pm/state";
import type {Transaction} from "@tiptap/pm/state";
import type {EditorView} from "@tiptap/pm/view";
import {computed, getCurrentInstance, markRaw, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch} from "vue";

import {Button, Input, Popover, SearchSelect, SuggestionMenu, suggestionMenuOptions} from "@notnotype/nb-ui/components";
import type {PopoverReference, SuggestionMenuGroup} from "@notnotype/nb-ui/components";
import {defaultChipEnv} from "@notnotype/nb-markdown/chip";
import {createMarkdownEditorExtensions} from "@notnotype/nb-markdown/editor";
import {codecFor, coreSyntax, createMarkdownLanguage} from "@notnotype/nb-markdown/language";
import type {MarkdownCodec, SourceMap} from "@notnotype/nb-markdown/language";
import "@notnotype/nb-markdown/markdown.css";

import type {EntryFind} from "../entries/entry-picker";
import {useEntryFind} from "../entries/entry-picker";
import type {EntryTextValue} from "./entry-text";
import {checkedWrite} from "../../entry-check";
import {chipOf} from "../../entry-chip";
import type {ChipContext, ChipKind, ChipModel, ChipState, EntryField} from "../../entry-chip";
import {attributeOf, draftOf, quoteProblem, sourceOf, withAttribute, withElseIf} from "../../entry-chip-edit";
import type {ChipDraft, DraftBranch} from "../../entry-chip-edit";
import {conditionView, entryValuesKey, entryValuesPlugin, setEntryValues, tagView, valueDecorations} from "../../entry-chip-views";
import type {ChipHost, ChipNamer} from "../../entry-chip-views";
import {ENTRY_IF_NODE, ENTRY_TAG_NODE, entryIfNode, entrySyntax, entryTagNode} from "../../entry-syntax";
import {valueSequence} from "../../entry-values";
import type {TagValue} from "../../entry-values";
import {useCanonText} from "../../text";
import type {TagKit} from "../../tag-kit";
import type {RichLayout} from "./entry-text-editor";
import {tagFormProblem, tagFormRows} from "../../tag-form";
import {useTagWords} from "../../tag-words";
import type {TagFormProblem, TagFormRow} from "../../tag-form";

const props = withDefaults(defineProps<{
    modelValue: string;
    label: string;
    language?: string;
    readonly?: boolean;
    baseline?: ReadonlySet<string>;
    /** 这个条目的 id：取值不写 `entry` 时指它自己。 */
    self?: string;
    /** 本条目的字段与这一页位置上的值：刚插进来的取值马上显示它。 */
    fields?: readonly EntryField[];
    /** 本条目各字段的“改过”标记，按地址。 */
    marks?: Readonly<Record<string, string>>;
    /** 世界服务按某一版整篇算的值表；对不上那一版的不用。 */
    values?: {readonly source: string; readonly values: readonly EntryTextValue[]} | null;
    /** 值正在算；为假时没有值的计算类小块是“没有算”。 */
    computing?: boolean;
    /** 条件画成条件式加各支。 */
    showBranches?: boolean;
    /** 找条目（`@` 的列表与条目引用的“换一个”）；没有时 `@` 照普通的字打进去。 */
    find?: EntryFind | null;
    /** 登记的标签（tags.md）：没有时它们画成文字小块，检查照没有登记表。 */
    tags?: TagKit | null;
    /** 编辑版式（author-ui.md 输出 55）：视图标签挂只读的真实界面、空值写提示、块与值悬停出名字。主文字不给。 */
    layout?: RichLayout | null;
}>(), {language: "canon-entry", readonly: false, baseline: () => new Set<string>(), self: "", fields: () => [], marks: () => ({}), values: null, computing: true, showBranches: false, find: null, tags: null, layout: null});
const emit = defineEmits<{"update:modelValue": [text: string]; "focus": []; "blur": []; "discarded": []}>();

const text = useCanonText();

/** 条目主文字的语言：核心语法加条目语法，不读 frontmatter（主文字开头的 `---` 是正文，rendering 输出 21）。全应用共用一份。 */
const language = entryLanguage();

const mount = useTemplateRef<HTMLElement>("mount");
/** 写不出（不应发生）：输入框下面写一句，暂存留着最后一次交出的文字。 */
const unwritable = ref(false);

let editor: Editor | null = null;

type TextKey = Parameters<typeof text>[0];
const KIND_WORDS: Record<ChipKind, TextKey> = {value: "chipEdit.valueTitle", calc: "chipEdit.calcTitle", if: "chipEdit.ifTitle", ref: "chipEdit.refTitle", image: "chipEdit.imageTitle", tag: "chipEdit.tagTitle", raw: "chipEdit.otherTitle"};
/** 状态的说法；“值”没有，“未知”“已删除的条目”显示的字已经说了。 */
const STATE_WORDS: Partial<Record<ChipState, TextKey>> = {empty: "chipEdit.stateEmpty", pending: "chipEdit.statePending", uncomputed: "chipEdit.stateUncomputed", incomplete: "value.incomplete", "missing-field": "chipEdit.stateMissing", "no-branch": "textEdit.noBranch", "needs-plugin": "value.needsPlugin", "view-missing": "chipEdit.stateNoView", invalid: "chipEdit.stateInvalid"};
/** 小块的读屏名字：种类、显示名、显示的值（与显示名相同时不重复），再接状态与“改过”。 */
const chipName: ChipNamer = (chip) => {
    const kind = text(KIND_WORDS[chip.kind]);
    let name = chip.text === null || chip.text === chip.label ? text("chipEdit.chipKind", {kind, label: chip.label}) : text("chipEdit.chipName", {kind, label: chip.label, value: chip.text});
    const state = STATE_WORDS[chip.state];
    for (const note of [state === undefined ? undefined : text(state), chip.reason, chip.changed]) if (note !== undefined && note !== "") name = text("chipEdit.chipNote", {name, note});
    return name;
};
/** 按路径查字段：每个小块重画都要查，按 `fields` 的引用缓存一份。 */
const fieldMap = computed(() => new Map(props.fields.map((field) => [field.path, field])));
const tagWords = useTagWords(() => props.tags);
/** 节点视图向这里要上下文：读的是此刻的属性。 */
const host: ChipHost = {
    context: (): ChipContext => ({
        self: props.self,
        fields: fieldMap.value,
        marks: props.marks,
        computing: props.computing,
        words: {unknown: text("value.unknown"), deletedRef: text("value.deletedRef"), needsPlugin: text("value.needsPlugin")},
        tags: props.tags?.registry() ?? null,
        tagWords,
        ...(props.layout === null ? {} : {emptyHint: props.layout.emptyHint}),
    }),
    tags: {kit: () => props.tags, appContext: getCurrentInstance()?.appContext ?? null},
    // 只在编辑版式时有：节点视图按有没有它分主文字与版式两种画法；宿主换了 `layout` 时下面的侦听整篇重画。
    get viewContext() {
        return props.layout?.viewContext;
    },
    showBranches: () => props.showBranches,
    words: () => ({
        noBranch: text("textEdit.noBranch"),
        unknown: text("value.unknown"),
        condition: text("textEdit.condition"),
        noView: text("chipEdit.noViewReason"),
        viewFailed: text("chipEdit.viewFailedReason"),
        named: chipName,
    }),
};
/** 最近一次对上的值（按标签原文）：属性变了要重画时用它重新挂。 */
let sequence: readonly TagValue[] = [];
/** 输入法正在组字时不换值（换了会重画小块、打断组字），组完再换。 */
let valuesWaiting = false;

/** 按最近一次的值重新挂到此刻的文档上（也让每个小块按此刻的属性重画）。 */
function hangValues(): void {
    if (editor === null) return;
    if (editor.view.composing) {
        valuesWaiting = true;
        return;
    }
    valuesWaiting = false;
    setEntryValues(editor.view, valueDecorations(editor.state, sequence));
}
/**
 * 登记表换了、插件的界面加载完或失败：小块按新的重画（节点视图本身不订阅）。看的是一串字（摘要加各标签界面的情况），读到同样的
 * 情况不重画；第一次读也让各登记标签的界面开始加载。
 */
watch(() => {
    const kit = props.tags;
    const registry = kit?.registry() ?? null;
    if (kit === null || registry === null) return "";
    return [registry.digest, ...[...registry.byName.keys()].map((name) => `${name}:${kit.view(name).status}`)].join("\u0000");
}, () => hangValues());
let codec: MarkdownCodec | null = null;
let map: SourceMap | null = null;
/** 最近一次交出（或从外面收到）的整篇：`modelValue` 等于它就是回声，不重读。 */
let lastText = props.modelValue;
/** 程序自己发的事务（回填写法、按外面的整篇替换）期间不写出、不交出。 */
let quiet = false;

/** 程序发的事务：不进撤销历史，也不当作作者的输入。 */
function quietly(change: (tr: Transaction) => void): void {
    if (editor === null) return;
    quiet = true;
    try {
        const tr = editor.state.tr;
        change(tr);
        tr.setMeta("addToHistory", false);
        if (tr.steps.length > 0) editor.view.dispatch(tr);
    } finally {
        quiet = false;
    }
}

/** 作者改了文档：整篇写出，写得出就交出；写出被接受以后把重新写出的块实际用的写法回填（同章节编辑器）。 */
function writeOut(): void {
    if (editor === null || codec === null || map === null || props.readonly) return;
    const written = codec.write(editor.state.doc, map);
    if (!written.ok) {
        unwritable.value = true;
        return;
    }
    unwritable.value = false;
    if (written.text !== lastText) {
        lastText = written.text;
        emit("update:modelValue", written.text);
    }
    quietly((tr) => written.accept(tr));
}

/* ---------- 改小块：点开的浮层（输出 48 的“改小块”） ---------- */

/**
 * 正在改的小块。`at` 是它在文档里的范围；新插的条件、计算还没进文档，`node` 为 null、`at` 是插入的位置（`from === to`）。
 * 浮层里打的字只存在 `draft` 里，按“应用”才过检查、落进文档；对象整个换掉（`shallowRef`），`id` 用来认出等待期间被换掉的那一个。
 */
interface ChipEditing {
    readonly id: number;
    readonly at: {readonly from: number; readonly to: number};
    readonly node: PMNode | null;
    /** 已有小块的壳（读屏的展开状态写在它上面、Esc 后焦点还给它附近）；新插的没有锚点，只按 `reference` 贴着光标。 */
    readonly anchor: HTMLElement | null;
    readonly reference: PopoverReference | null;
    /** 这个小块此刻显示的东西（种类、显示名、值）：浮层的标题与全文。 */
    readonly model: ChipModel | null;
    /** 条件生效的是第几支。 */
    readonly taken: number | null;
    /** 登记标签的写法对不上声明时，世界说的那个属性：浮层里排最前、标出来。 */
    readonly invalidAttribute: string | null;
    readonly initial: ChipDraft;
    readonly draft: ChipDraft;
    readonly problem: string | null;
    readonly applying: boolean;
}
const editing = shallowRef<ChipEditing | null>(null);
/**
 * 浮层画的是最近一次打开的那个：关上（`editing` 置空）以后内容与定位留到退场动画走完，不剩一个空框淡出。只给模板读；按钮与输入
 * 的处理都看 `editing`，退场期间点到的不起作用。
 */
const shown = shallowRef<ChipEditing | null>(null);
watch(editing, (now) => {
    if (now !== null) shown.value = now;
}, {flush: "sync"});
let editingId = 0;
/** 浮层是按 Esc 关的：关上以后焦点回编辑器、小块仍选中。点外面关的焦点留在点的地方。 */
let closedByEscape = false;
/** 浮层里按了 Esc：原语接着把它关上，关上时据此把焦点交回编辑器。 */
const markEscape = (): void => {
    closedByEscape = true;
};

const patchEditing = (patch: Partial<ChipEditing>): void => {
    if (editing.value !== null) editing.value = {...editing.value, ...patch};
};
/** 浮层里有没应用的字。 */
const changed = (state: ChipEditing): boolean => sourceOf(state.draft) !== sourceOf(state.initial);

/** 小块的原文：标签节点存着；条件把这一个节点单独写出（成组的条件写在一行）。 */
function sourceOfNode(node: PMNode): string {
    if (node.type.name === ENTRY_TAG_NODE) return node.attrs.source as string;
    if (editor === null || codec === null) return "";
    const {schema} = editor.state;
    const written = codec.write(schema.node("doc", null, [schema.node("paragraph", null, [node])]), codec.read("").map);
    return written.ok ? written.text.trim() : "";
}

/** 挂在这个小块上的值（值表对上的那几项）。 */
function valuesAt(state: EditorState, from: number, to: number): ReadonlyArray<EntryTextValue | undefined> {
    for (const decoration of entryValuesKey.getState(state)?.find(from, to) ?? []) {
        const values = (decoration.spec as {values?: ReadonlyArray<EntryTextValue | undefined>}).values;
        if (values !== undefined) return values;
    }
    return [];
}

/** 打开 `pos` 处小块的浮层（点它，或选中它按 Enter）。再点同一个是关上。 */
function openChip(view: EditorView, pos: number): void {
    const node = view.state.doc.nodeAt(pos);
    const anchor = view.nodeDOM(pos);
    if (node === null || !(anchor instanceof HTMLElement)) return;
    if (editing.value?.node === node && editing.value.at.from === pos) {
        closeChip(false);
        return;
    }
    closeChip(false);
    const source = sourceOfNode(node);
    const values = valuesAt(view.state, pos, pos + node.nodeSize);
    const head = values[0] as {taken?: number | null} | undefined;
    // 没登记的标签（没有声明，或登记表还没读到）不给属性表单：只给原文与“删掉”，不让作者在没装插件时改别人插件的属性。
    const read = draftOf(source);
    const draft: ChipDraft = read.kind === "tag" && props.tags?.tag(read.name) === undefined ? {kind: "other", source} : read;
    anchor.setAttribute("aria-haspopup", "dialog");
    anchor.setAttribute("aria-expanded", "true");
    editing.value = {
        id: ++editingId,
        at: {from: pos, to: pos + node.nodeSize},
        node,
        anchor,
        reference: null,
        model: node.type.name === ENTRY_TAG_NODE ? chipOf(source, values[0], host.context()) : null,
        taken: head?.taken ?? null,
        invalidAttribute: values[0] !== undefined && "invalid" in values[0] ? (values[0].invalid.attribute ?? null) : null,
        initial: draft,
        draft,
        problem: null,
        applying: false,
    };
}

/** 新插的条件与计算在浮层里的起点：条件是“如果”加“否则”两支。 */
const NEW_IF: ChipDraft = {kind: "if", attributes: [["test", ""]], branches: [{test: "", text: ""}, {test: null, text: ""}]};
const NEW_CALC: ChipDraft = {kind: "calc", attributes: [["expr", ""]]};

/**
 * 贴着光标的定位矩形：每次按当时的位置现算（页面滚了、前面的字变了，浮层跟着走）。插入点随文档变化由 `followChip` 映射，这里读
 * 的是映射后的位置；`at` 取不到时（文档被换掉）贴着编辑区左上角。
 */
function caretAnchor(view: EditorView, from: number, at?: () => number): {getBoundingClientRect: () => DOMRect; contextElement: Element} {
    return {
        getBoundingClientRect: () => {
            const pos = Math.min(at?.() ?? from, view.state.doc.content.size);
            const rect = view.coordsAtPos(pos);
            return new DOMRect(rect.left, rect.top, 1, rect.bottom - rect.top);
        },
        contextElement: view.dom,
    };
}

/** 新插一个条件或计算：先在浮层里写好，应用时才进文档。浮层贴着光标。 */
function openNew(view: EditorView, at: {from: number; to: number}, draft: ChipDraft): void {
    closeChip(false);
    const id = editingId + 1;
    editing.value = {
        id: ++editingId,
        at,
        node: null,
        // 不拿编辑区当锚点：锚点里的按下不算点外面，作者点到正文别处时浮层就不收起了；编辑区也不该被写上展开状态。
        anchor: null,
        reference: caretAnchor(view, at.from, () => (editing.value?.id === id ? editing.value.at.from : at.from)),
        model: null,
        taken: null,
        invalidAttribute: null,
        initial: draft,
        draft,
        problem: null,
        applying: false,
    };
}

/** 关上浮层。`discard` 为真（不是作者自己关的：外面换了整篇、小块不在了、变只读）且有没应用的字时，发 `discarded` 让状态行提示一句。 */
function closeChip(discard: boolean): void {
    const current = editing.value;
    if (current === null) return;
    editing.value = null;
    current.anchor?.setAttribute("aria-expanded", "false");
    if (discard && changed(current)) emit("discarded");
}

/**
 * 焦点回编辑器，光标放在哪看 `place`：`select` 是 `pos` 处的小块成为节点选区（改已有小块时 Esc、应用之后）；`after` 是光标在它
 * 后面（新插的应用之后：作者接着往下打，选中的话打的字会把它换掉）；`keep` 不动（新插的按 Esc 取消：插入点后面紧挨着的别的小块
 * 不该被选中）。原语在浮层卸下时把焦点还给锚点（小块不能聚焦，落到 body），那一步排在卸下以后的定时器里：等这一轮更新做完、再等
 * 一个定时器，排在它后面。这段空档里作者又开了浮层或列表（应用完马上再点一个小块）时不动：焦点已经在新开的那个里，拉回编辑区
 * 会让它当作焦点移到外面而关上。
 */
function focusChip(pos: number, place: "select" | "after" | "keep" = "select"): void {
    void nextTick(() =>
        setTimeout(() => {
            if (editor === null || editing.value !== null || menu.value !== null) return;
            const {state} = editor.view;
            const node = state.doc.nodeAt(pos);
            if (place !== "keep" && node !== null && isChip(node)) {
                const selection = place === "select" ? NodeSelection.create(state.doc, pos) : TextSelection.create(state.doc, pos + node.nodeSize);
                editor.view.dispatch(state.tr.setSelection(selection));
            }
            editor.view.focus();
        }, 0),
    );
}

function onPopoverOpen(open: boolean): void {
    if (open) return;
    const current = editing.value;
    closeChip(false);
    if (current !== null && closedByEscape) focusChip(current.at.from, current.node === null ? "keep" : "select");
    closedByEscape = false;
}

/**
 * 把 `at` 换成一段源文读成的节点（改小块、插入新的、从列表里选）：读出来必须正好是一个 `expected` 节点（条件读成了几个标签，说明
 * 写法把它切坏了），再整篇过写入前的检查（`entry-check.ts`）。通过的交回事务（一次改动是一个撤销步，调用方先关浮层再发：发出去
 * 以后锚着的小块换了，`followChip` 会把还开着的浮层当作“小块不在了”丢弃），不通过的交回问题的说明。
 */
function changeTo(at: {from: number; to: number}, source: string, expected: string): Transaction | string {
    if (editor === null || codec === null || map === null) return text("chipEdit.unwritable");
    const read = codec.read(source);
    const only = read.doc.childCount === 1 ? read.doc.firstChild : null;
    const content: Fragment | null = only !== null && only.type.name === "paragraph" ? only.content : null;
    if (content === null || content.childCount !== 1 || content.firstChild!.type.name !== expected) return text("chipEdit.notOne");
    const tr = editor.state.tr.replaceWith(at.from, at.to, content);
    const checked = checkedWrite(codec, tr.doc, map, props.baseline, props.tags?.registry() ?? null);
    if (!checked.ok) return checked.problem === null ? text("chipEdit.unwritable") : text("textEdit.problemRejected", {message: checked.problem.message});
    return tr.setSelection(NodeSelection.create(tr.doc, at.from)).scrollIntoView();
}

/** 让“应用”的进行中先画出来再做检查（整篇长时检查要几百毫秒）。 */
const nextPaint = (): Promise<void> => new Promise((resolve) => requestAnimationFrame(() => setTimeout(resolve, 0)));

async function applyChip(): Promise<void> {
    const current = editing.value;
    if (current === null || current.applying || props.readonly || current.draft.kind === "other") return;
    if (current.node !== null && !changed(current)) {
        closeChip(false);
        focusChip(current.at.from);
        return;
    }
    if (current.draft.kind === "tag" && tagProblem.value !== null) {
        patchEditing({problem: tagProblemText(tagProblem.value)});
        return;
    }
    if (quoteProblem(current.draft)) {
        patchEditing({problem: text("chipEdit.quote")});
        return;
    }
    patchEditing({applying: true, problem: null});
    await nextPaint();
    // 等待期间浮层关了或换成了别的小块：这次不做。
    if (editing.value?.id !== current.id) return;
    const at = editing.value.at;
    const change = changeTo(at, sourceOf(current.draft), current.draft.kind === "if" ? ENTRY_IF_NODE : ENTRY_TAG_NODE);
    if (typeof change === "string") {
        patchEditing({applying: false, problem: change});
        return;
    }
    closeChip(false);
    editor?.view.dispatch(change);
    focusChip(at.from, current.node === null ? "after" : "select");
}

function removeChip(): void {
    const current = editing.value;
    if (current === null || current.node === null || editor === null || codec === null || map === null || props.readonly) return;
    const tr = editor.state.tr.delete(current.at.from, current.at.to);
    const checked = checkedWrite(codec, tr.doc, map, props.baseline, props.tags?.registry() ?? null);
    if (!checked.ok) {
        patchEditing({problem: checked.problem === null ? text("chipEdit.unwritable") : text("textEdit.problemRejected", {message: checked.problem.message})});
        return;
    }
    closeChip(false);
    editor.view.dispatch(tr);
    editor.view.focus();
}

const setDraft = (draft: ChipDraft): void => patchEditing({draft, problem: null});
function setAttribute(name: string, value: string): void {
    const draft = editing.value?.draft;
    if (draft === undefined || draft.kind === "other") return;
    // 登记标签里清空一项就是不写它（非必填的用缺省，必填的由“应用”拦下）。
    setDraft({...draft, attributes: withAttribute(draft.attributes, name, draft.kind === "tag" && value === "" ? null : value)});
}

/* ---------- 登记标签的属性浮层（author-ui.md 输出 48） ---------- */

/** 浮层的行：声明的按先后，世界指出有问题的那个排最前；声明外的旧属性在最后。 */
const tagRows = computed((): TagFormRow[] => {
    const draft = shown.value?.draft;
    if (draft?.kind !== "tag") return [];
    const rows = tagFormRows(props.tags?.tag(draft.name)?.declaration, draft.attributes);
    const flagged = shown.value?.invalidAttribute ?? null;
    return flagged === null ? rows : [...rows.filter((row) => row.name === flagged), ...rows.filter((row) => row.name !== flagged)];
});
const tagProblem = computed(() => (shown.value === null ? null : tagFormProblem(tagRows.value, changed(shown.value))));
function tagProblemText(problem: TagFormProblem): string {
    const draft = shown.value?.draft;
    const label = draft?.kind === "tag" ? tagWords.attribute(draft.name, problem.attribute) : problem.attribute;
    switch (problem.kind) {
        case "required":
            return text("chipEdit.tagRequired", {label});
        case "integer":
            return problem.min !== undefined && problem.max !== undefined ? text("chipEdit.tagIntegerRange", {label, min: problem.min, max: problem.max}) : text("chipEdit.tagInteger", {label});
        case "option":
            return text("chipEdit.tagOption", {label});
        case "too-long":
            return text("chipEdit.tagTooLong", {label, max: problem.max});
        case "quote":
            return text("chipEdit.quote");
        case "stale":
            return text("chipEdit.tagDropStale", {label});
    }
}
/** 应用以后被拒的原因：警示，读屏马上读（`alert`）。 */
const popoverProblem = computed(() => shown.value?.problem ?? null);
/** “应用”为什么还不能用（还没填、值不对）：次级色的状态行，不当成错误（`status`）。应用被拒时只写被拒的原因。 */
const applyBlocked = computed(() => (popoverProblem.value === null && shown.value?.draft.kind === "tag" && tagProblem.value !== null ? tagProblemText(tagProblem.value) : null));
/** 字段选择器的候选：本条目的字段，“模块 · 字段”，旁边写此刻的值。 */
const fieldOptions = computed(() => props.fields.map((field) => ({value: field.path, label: `${field.group} · ${field.label}`, description: field.display ?? text("value.unknown")})));
const fieldNow = (path: string | undefined): string | null => {
    const field = path === undefined ? undefined : fieldMap.value.get(path);
    return field === undefined ? null : (field.display ?? text("value.unknown"));
};
function setBranch(index: number, patch: Partial<DraftBranch>): void {
    const draft = editing.value?.draft;
    if (draft?.kind !== "if") return;
    setDraft({...draft, branches: draft.branches.map((branch, at) => (at === index ? {...branch, ...patch} : branch))});
}
function addBranch(): void {
    const draft = editing.value?.draft;
    if (draft?.kind === "if") setDraft({...draft, branches: withElseIf(draft.branches)});
}

/** 文档变了：锚着的小块按位置映射，映射后不是同一个节点（撤销、别处的改动把它换了或删了）就关上浮层。 */
function followChip(tr: Transaction): void {
    const current = editing.value;
    if (current === null || !tr.docChanged) return;
    if (current.node === null) {
        const at = tr.mapping.map(current.at.from, -1);
        patchEditing({at: {from: at, to: at}});
        return;
    }
    const mapped = tr.mapping.mapResult(current.at.from, 1);
    const node = mapped.deleted ? null : tr.doc.nodeAt(mapped.pos);
    if (node === null || !node.eq(current.node)) {
        closeChip(true);
        return;
    }
    patchEditing({at: {from: mapped.pos, to: mapped.pos + node.nodeSize}, node});
}

/* ---------- `{`、`@` 与“换一个”：候选列表 ---------- */

/** 打开着的候选列表。`trigger` 是打开它的那个字（Esc、空格时退回成普通的字）；“换一个”打开的没有。 */
interface ChipMenu {
    readonly what: "value" | "ref";
    readonly at: {readonly from: number; readonly to: number};
    readonly anchor: Element | {getBoundingClientRect: () => DOMRect; contextElement?: Element};
    readonly trigger: "{" | "@" | null;
    /** “换一个”时原来那个标签的属性：换字段或条目时别的属性留着。 */
    readonly replacing: ChipDraft | null;
}
const menu = shallowRef<ChipMenu | null>(null);
const menuRef = useTemplateRef<{contains(node: Node | null): boolean}>("menuRef");
const menuSearch = useTemplateRef<HTMLElement>("menuSearch");
const query = ref("");
const activeId = ref<string | null>(null);
const menuProblem = ref<string | null>(null);
const entries = useEntryFind(() => props.find ?? (async () => ({ok: true as const, items: []})));

const IF_ITEM = "#if";
const CALC_ITEM = "#calc";
const FIELD_PREFIX = "field:";
const ENTRY_PREFIX = "entry:";
const TAG_PREFIX = "tag:";

const menuGroups = computed<SuggestionMenuGroup[]>(() => {
    const current = menu.value;
    if (current === null) return [];
    // 筛选不分大小写（英文界面里“Mana”筛得到 `panel.mana`）。
    const words = query.value.trim().toLowerCase();
    const hits = (...texts: string[]): boolean => words === "" || texts.join("\u0000").toLowerCase().includes(words);
    if (current.what === "ref") {
        const found = entries.results.value;
        const items = found.kind === "done" ? found.items : [];
        return [{id: "entries", items: items.map((entry) => ({id: `${ENTRY_PREFIX}${entry.id}`, label: entry.name, hint: entry.note ?? entry.kind, iconClass: "i-lucide-bookmark"}))}];
    }
    // 插值的列表最前面是“条件”与“计算”（“换一个”时没有）：打“如果”“条件”“计算”“式子”也能筛到。
    const structures = current.replacing !== null ? [] : [
        {id: IF_ITEM, label: text("chipEdit.newIf"), iconClass: "i-lucide-split", words: text("chipEdit.ifWords")},
        {id: CALC_ITEM, label: text("chipEdit.newCalc"), iconClass: "i-lucide-calculator", words: text("chipEdit.calcWords")},
    ].filter((item) => hits(item.words, item.label)).map(({words: _words, ...item}) => item);
    const fields = props.fields
        .filter((field) => hits(field.group, field.label, field.path))
        .map((field) => ({id: `${FIELD_PREFIX}${field.path}`, label: `${field.group} · ${field.label}`, hint: field.display ?? text("value.unknown"), iconClass: "i-lucide-hash"}));
    // 最后一组是插件登记的标签（“换一个”时没有）：按标题、标签名与用途筛，右边写用途。
    const registered = current.replacing !== null ? [] : [...(props.tags?.registry()?.byName.values() ?? [])]
        .map((tag) => ({tag, title: tagWords.title(tag.name)}))
        .filter(({tag, title}) => hits(title, tag.declaration.title, tag.name))
        .map(({tag, title}) => ({id: `${TAG_PREFIX}${tag.name}`, label: title, iconClass: tag.declaration.icon ?? "i-lucide-puzzle"}));
    return [
        ...(structures.length === 0 ? [] : [{id: "structures", items: structures}]),
        ...(fields.length === 0 ? [] : [{id: "fields", items: fields}]),
        ...(registered.length === 0 ? [] : [{id: "tags", label: text("chipEdit.tagsGroup"), items: registered}]),
    ];
});
const menuOptions = computed(() => suggestionMenuOptions(menuGroups.value));
watch(menuOptions, (options) => {
    activeId.value = options[0]?.id ?? null;
});
watch(query, (words) => {
    menuProblem.value = null;
    if (menu.value?.what === "ref") entries.search(words.trim());
});

function openMenu(next: ChipMenu): void {
    closeChip(false);
    menu.value = next;
    query.value = "";
    menuProblem.value = null;
    if (next.what === "ref") entries.search("");
    void nextTick(focusMenuSearch);
}
/** 接着打的字落进搜索框而不是正文。列表传送到 body：再等一帧让它定好位。 */
function focusMenuSearch(): void {
    requestAnimationFrame(() => menuSearch.value?.querySelector("input")?.focus());
}
// 列表第一次打开时内容晚于打开那一拍才挂上（nb-ui 的 SuggestionMenu.md），挂上时再聚焦。
watch(menuSearch, (element) => {
    if (element !== null) focusMenuSearch();
}, {flush: "post"});

/**
 * 关上列表，焦点回编辑器。`literal` 时把打开它的那个字补回正文（作者不想插值，就是要打这个字），`after` 是关上它的那个字（空格），
 * 一起补上。
 */
function closeMenu(literal: boolean, after = ""): void {
    const current = menu.value;
    if (current === null || editor === null) return;
    menu.value = null;
    const chain = editor.chain().focus();
    if (literal && current.trigger !== null) chain.insertContentAt(current.at, current.trigger + after);
    chain.run();
}

function choose(id: string): void {
    const current = menu.value;
    if (current === null || editor === null) return;
    if (id === IF_ITEM || id === CALC_ITEM) {
        menu.value = null;
        openNew(editor.view, current.at, id === IF_ITEM ? NEW_IF : NEW_CALC);
        return;
    }
    // 插件的标签：直接在光标处开属性浮层，焦点落在第一个属性上（必填的排在前面），点“应用”才插入。
    if (id.startsWith(TAG_PREFIX)) {
        menu.value = null;
        openNew(editor.view, current.at, {kind: "tag", name: id.slice(TAG_PREFIX.length), attributes: []});
        return;
    }
    const kept = current.replacing !== null && current.replacing.kind !== "other" && current.replacing.kind !== "if" ? current.replacing.attributes : [];
    const source = id.startsWith(ENTRY_PREFIX)
        ? sourceOf({kind: "ref", attributes: withAttribute(kept, "id", id.slice(ENTRY_PREFIX.length))})
        : sourceOf({kind: "value", attributes: withAttribute(withAttribute(withAttribute(kept, "expr", null), "entry", null), "of", id.slice(FIELD_PREFIX.length))});
    const change = changeTo(current.at, source, ENTRY_TAG_NODE);
    if (typeof change === "string") {
        menuProblem.value = change;
        return;
    }
    menu.value = null;
    // 新插的：光标落在它后面，接着往下打（选中它的话打的字会把它换掉）；“换一个”换掉的仍选中，同改小块之后。
    const inserted = change.doc.nodeAt(current.at.from);
    if (current.replacing === null && inserted !== null) change.setSelection(TextSelection.create(change.doc, current.at.from + inserted.nodeSize));
    editor.view.dispatch(change);
    editor.view.focus();
}

function menuKey(event: KeyboardEvent): void {
    const options = menuOptions.value;
    const index = options.findIndex((item) => item.id === activeId.value);
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
        event.preventDefault();
        const step = event.key === "ArrowDown" ? 1 : -1;
        activeId.value = options[(index + step + options.length) % Math.max(options.length, 1)]?.id ?? null;
    } else if (event.key === "Enter" && !event.isComposing && activeId.value !== null) {
        event.preventDefault();
        choose(activeId.value);
    } else if (event.key === "Escape" && !event.isComposing) {
        event.preventDefault();
        closeMenu(true);
    } else if (event.key === " " && !event.isComposing && query.value === "") {
        event.preventDefault();
        closeMenu(true, " ");
    }
}

/** 列表外按下：关上列表，不补字（作者点到别处去了）。 */
function menuOutside(event: PointerEvent): void {
    if (menu.value === null) return;
    if (menuRef.value?.contains(event.target as Node | null) !== true) menu.value = null;
}
onMounted(() => document.addEventListener("pointerdown", menuOutside, true));
onBeforeUnmount(() => document.removeEventListener("pointerdown", menuOutside, true));

/** “换一个”：关上浮层，在小块上打开同一种列表，选了就换掉它。 */
function replaceChip(): void {
    const current = editing.value;
    if (current === null || current.node === null || current.anchor === null || editor === null) return;
    const what = current.draft.kind === "ref" ? "ref" : "value";
    openMenu({what, at: current.at, anchor: current.anchor, trigger: null, replacing: current.draft});
}

/** 光标在行内代码或代码块里：标签在那里是字面的，`{`、`@` 照普通的字打。 */
function inCode(view: EditorView): boolean {
    const {$from} = view.state.selection;
    if ($from.parent.type.spec.code === true) return true;
    return (view.state.storedMarks ?? $from.marks()).some((mark) => mark.type.spec.code === true);
}

/** 编辑区的按键：`{`、`@` 打开列表；选中小块时 Enter 打开浮层。 */
function handleKeyDown(view: EditorView, event: KeyboardEvent): boolean {
    if (props.readonly || event.isComposing) return false;
    const {selection} = view.state;
    if (event.key === "Enter" && selection instanceof NodeSelection && isChip(selection.node)) {
        event.preventDefault();
        openChip(view, selection.from);
        return true;
    }
    if ((event.key !== "{" && event.key !== "@") || inCode(view)) return false;
    if (event.key === "@" && props.find === null) return false;
    event.preventDefault();
    openMenu({
        what: event.key === "{" ? "value" : "ref",
        at: {from: selection.from, to: selection.to},
        anchor: caretAnchor(view, selection.from),
        trigger: event.key,
        replacing: null,
    });
    return true;
}

const isChip = (node: PMNode): boolean => node.type.name === ENTRY_TAG_NODE || node.type.name === ENTRY_IF_NODE;

/** 点小块：选中它并打开浮层（只读时也能打开看）。 */
function handleClickOn(view: EditorView, _pos: number, node: PMNode, nodePos: number, _event: MouseEvent, direct: boolean): boolean {
    if (!direct || !isChip(node)) return false;
    view.dispatch(view.state.tr.setSelection(NodeSelection.create(view.state.doc, nodePos)));
    openChip(view, nodePos);
    return true;
}

/** 浮层的标题。 */
const editingTitle = computed(() => {
    const current = shown.value;
    if (current === null) return "";
    switch (current.draft.kind) {
        case "value": {
            const field = props.fields.find((item) => item.path === attributeOf(current.draft as {attributes: ReadonlyArray<readonly [string, string]>}, "of"));
            return field === undefined ? (current.model?.label ?? text("chipEdit.valueTitle")) : `${field.group} · ${field.label}`;
        }
        case "calc":
            return text("chipEdit.calcTitle");
        case "if":
            return text("chipEdit.ifTitle");
        case "ref":
            return current.model?.text ?? text("chipEdit.refTitle");
        case "tag":
            return tagWords.title(current.draft.name);
        case "other":
            return text("chipEdit.otherTitle");
    }
});
const branchName = (branch: DraftBranch, index: number): string => (branch.test === null ? text("chipEdit.else") : index === 0 ? text("chipEdit.if") : text("chipEdit.elseIf"));

onMounted(() => {
    if (mount.value === null) return;
    const created = new Editor({
        element: mount.value,
        extensions: createMarkdownEditorExtensions({language, placeholder: "", host: {base: () => null, assets: null, chips: defaultChipEnv}, commentMarkerLabel: null}),
        // 节点视图在读入文档时建，宿主要先放好：先以空文档建编辑器，放好宿主再换成读入的文档。
        content: "",
        editable: !props.readonly,
        editorProps: {attributes: {"class": "nb-markdown entry-rich__prose", "aria-label": props.label}, handleKeyDown, handleClickOn},
    });
    // 编辑器内部有原生对象（MutationObserver）：不能被 Vue 代理。
    editor = markRaw(created);
    codec = codecFor(created.schema, language);
    (created.storage as unknown as Record<string, {host: ChipHost | null}>)[CHIPS_STORAGE]!.host = host;
    // 读入的文档就是编辑器的文档（同一个 schema）：原文对照登记在这些节点上，没改过的块写回原文。
    const read = codec.read(props.modelValue);
    map = read.map;
    created.view.updateState(EditorState.create({doc: read.doc, plugins: created.state.plugins}));
    created.on("transaction", ({transaction}) => followChip(transaction));
    created.on("update", ({transaction}) => {
        if (!quiet && transaction.docChanged) writeOut();
    });
    hangValues();
    created.view.dom.addEventListener("compositionend", () => {
        if (valuesWaiting) queueMicrotask(hangValues);
    });
    created.on("focus", () => emit("focus"));
    created.on("blur", () => emit("blur"));
});

onBeforeUnmount(() => {
    editor?.destroy();
    editor = null;
});

watch(
    () => props.modelValue,
    (value) => {
        if (value === lastText || editor === null || codec === null) return;
        // 外面换了整篇（换成那边的、冲突里选现在的、重连后读到的暂存）：只换不同的那一段，撤销历史保留。
        lastText = value;
        unwritable.value = false;
        closeChip(true);
        menu.value = null;
        quietly((tr) => {
            map = codec!.reload(tr, value);
        });
    },
);

watch(
    () => props.values,
    (next) => {
        if (next === null) return;
        const found = valueSequence(next.source, next.values);
        // 值表对不上它说的那一版源文（前后端不同版）：这一批不用，小块留着上一次的值。
        if ("mismatch" in found) return;
        sequence = found;
        hangValues();
    },
    // 挂载时就带着值表（刚点“编辑”，用阅读视图手里的那份当初值）：先记下，编辑器建好以后挂上。
    {immediate: true},
);

watch(() => [props.fields, props.marks, props.computing, props.showBranches, props.self, props.layout], hangValues);

watch(
    () => props.readonly,
    (readonly) => {
        editor?.setEditable(!readonly, false);
        // 变只读（开始提交、条目被删）：浮层里没应用的字丢掉，列表关上。
        if (readonly) {
            closeChip(true);
            menu.value = null;
        }
    },
);

/** 文档里 `to` 之前那几个顶层块写出来的长度（没改过的块原样，与整篇源文逐字对应）。 */
function prefixLength(to: number): number | null {
    if (editor === null || codec === null || map === null) return null;
    const {doc} = editor.state;
    if (to <= 0) return 0;
    const written = codec.write(doc.copy(doc.content.cut(0, to)), map);
    return written.ok ? written.text.replace(/\n+$/u, "").length : null;
}

/** 第 `index` 个顶层块在文档里的起止，与它在整篇源文里的起止（起点算上前面的空行）。 */
interface BlockSpan {
    readonly from: number;
    readonly to: number;
    readonly start: number;
    readonly end: number;
}
function blockSpan(index: number, whole: string): BlockSpan | null {
    if (editor === null) return null;
    const {doc} = editor.state;
    let from = 0;
    for (let at = 0; at < index; at += 1) from += doc.child(at).nodeSize;
    const to = from + doc.child(index).nodeSize;
    const before = prefixLength(from);
    const through = index === doc.childCount - 1 ? whole.length : prefixLength(to);
    if (before === null || through === null) return null;
    const start = index === 0 ? 0 : before + /^\s*/u.exec(whole.slice(before))![0].length;
    return {from, to, start, end: Math.max(start, Math.min(through, whole.length))};
}

/** 把文档里 `pos` 之前那一截写出来的长度；截断处行尾的空白写成字符引用（`&#x20;`），按一个字算。写不出（截出的半张表）时为 null。 */
function cutLength(pos: number): number | null {
    if (editor === null || codec === null || map === null) return null;
    const written = codec.write(editor.state.doc.cut(0, pos), map);
    if (!written.ok) return null;
    return written.text.replace(/\n+$/u, "").replace(/(?:&#x(?:20|9);)+$/u, (tail) => " ".repeat(tail.split(";").length - 1)).length;
}

/**
 * 文档里 `pos`（在 `span` 那一块里）之前那一截在整篇源文里的偏移：把它之前的一截写出来量长度，小块按原文、强调按记号算。截在段首时，
 * 写出来的是上一段（列表项、引用里新的一段连记号带空行都被当作空的去掉了），所以改量“到第一个字之后”再减一。段首是小块、段落是空的
 * 时按块内的纯文字估；表格里也按纯文字估：截出来的半张表要么写不出，要么按规范写法重写（`| - |` 写成 `| --- |`），长度与原文对不上，
 * 混着用会不单调。结果夹在这一块的起止之间：块与块之间单调，`positionAt` 的二分靠它。
 */
function offsetIn(pos: number, span: BlockSpan, whole: string): number {
    if (editor === null) return span.start;
    const {doc} = editor.state;
    const $pos = doc.resolve(pos);
    // 顶层的代码块：内容从围栏的下一行起，里面没有转义，按字数对得上。
    if ($pos.depth === 1 && $pos.parent.type.spec.code === true) {
        const fence = whole.indexOf("\n", span.start);
        const body = fence < 0 ? span.start : fence + 1;
        return Math.min(Math.max(body + $pos.parentOffset, span.start), span.end);
    }
    if (pos <= span.from + 1) return span.start;
    let inTable = false;
    for (let depth = $pos.depth; depth > 0; depth -= 1) if ($pos.node(depth).type.spec.tableRole !== undefined) inTable = true;
    let at: number | null;
    if (inTable) {
        at = null;
    } else if ($pos.parentOffset === 0) {
        const first = $pos.parent.firstChild;
        const through = first?.isText === true ? cutLength(pos + 1) : null;
        at = through === null ? null : through - 1;
    } else {
        at = cutLength(pos);
    }
    if (at === null) at = span.start + doc.textBetween(span.from, pos, "\n", "x").length;
    return Math.min(Math.max(at, span.start), span.end);
}

/** 光标在整篇源文里的偏移（切到源文字时光标落在这里）。 */
function cursorOffset(): number | null {
    if (editor === null || codec === null || map === null) return null;
    const {doc, selection} = editor.state;
    const whole = codec.write(doc, map);
    if (!whole.ok || doc.childCount === 0) return whole.ok ? 0 : null;
    const index = Math.min(selection.$from.index(0), doc.childCount - 1);
    const span = blockSpan(index, whole.text);
    return span === null ? null : offsetIn(selection.from, span, whole.text);
}

/**
 * `cursorOffset` 反过来：整篇源文里的偏移落在文档的哪个位置。先按顶层块的起点二分找块，再在块里按位置二分（每步写一次前缀）；
 * 5 万字时二十来次。落到最近的能放光标的地方。
 */
function positionAt(offset: number): number | null {
    if (editor === null || codec === null || map === null) return null;
    const {doc} = editor.state;
    const whole = codec.write(doc, map);
    if (!whole.ok || doc.childCount === 0) return null;
    let low = 0;
    let high = doc.childCount - 1;
    while (low < high) {
        const middle = Math.ceil((low + high) / 2);
        const span = blockSpan(middle, whole.text);
        if (span === null) return null;
        if (span.start <= offset) low = middle;
        else high = middle - 1;
    }
    const span = blockSpan(low, whole.text);
    if (span === null) return null;
    let from = span.from;
    let to = span.to;
    while (from < to) {
        const middle = Math.ceil((from + to) / 2);
        if (offsetIn(middle, span, whole.text) <= offset) from = middle;
        else to = middle - 1;
    }
    return TextSelection.near(doc.resolve(from)).from;
}

defineExpose({
    /** `caret` 是文首、文末或整篇源文里的偏移（大致落在同一块里的位置，见 `positionAt`）；不给时不动光标。 */
    focus: (caret?: "start" | "end" | number): void => {
        if (typeof caret === "number") {
            // 切换模式时交接光标：两种输入框排版高度不同，滚到光标处会让页面跳（输出 39“页面不滚动”）。
            editor?.commands.focus(positionAt(caret), {scrollIntoView: false});
            return;
        }
        editor?.commands.focus(caret ?? null);
    },
    cursorOffset,
    /** 此刻能不能在光标处插入（“插入”菜单据此把项写成不可用）：只读或光标在代码里时不能。 */
    canInsert: (): boolean => editor !== null && !props.readonly && !inCode(editor.view),
    /**
     * 在光标处插入一段源文（读成节点，有选区时换掉选区）；插入后的整篇过写入前的检查才落。只读、光标在代码里（标签在那里是字面的）
     * 或检查不过时返回假。
     */
    insert: (source: string): boolean => {
        if (editor === null || codec === null || map === null || props.readonly || inCode(editor.view)) return false;
        const read = codec.read(source);
        const only = read.doc.childCount === 1 ? read.doc.firstChild : null;
        const content = only !== null && only.type.name === "paragraph" ? only.content : read.doc.content;
        const tr = editor.state.tr.replaceSelection(new Slice(content, 0, 0));
        if (!checkedWrite(codec, tr.doc, map, props.baseline, props.tags?.registry() ?? null).ok) return false;
        editor.view.dispatch(tr.scrollIntoView());
        return true;
    },
    /**
     * “插入”菜单里的计算、条件、条目、插件的标签：在光标处打开同 `{`、`@` 的那一步（计算、条件、标签开空的浮层，条目开条目列表）。只读、光标在代码里、
     * 没有找条目的入口（条目）时返回假，什么都不开。
     */
    openInsert: (what: "calc" | "if" | "ref" | {readonly tag: string}): boolean => {
        if (editor === null || props.readonly || inCode(editor.view) || (what === "ref" && props.find === null)) return false;
        const {view} = editor;
        const {from, to} = view.state.selection;
        if (typeof what === "object") {
            openNew(view, {from, to}, {kind: "tag", name: what.tag, attributes: []});
            return true;
        }
        if (what === "ref") {
            openMenu({what: "ref", at: {from, to}, anchor: caretAnchor(view, from), trigger: null, replacing: null});
            return true;
        }
        openNew(view, {from, to}, what === "if" ? NEW_IF : NEW_CALC);
        return true;
    },
});
</script>

<script lang="ts">
/** 扩展的 storage 名：每个编辑器把自己的宿主放在这里，节点视图从这里取。 */
const CHIPS_STORAGE = "canonEntryChips";

const chips = Extension.create<Record<string, never>, {host: ChipHost | null}>({
    name: CHIPS_STORAGE,
    addStorage: () => ({host: null}),
    addProseMirrorPlugins: () => [entryValuesPlugin()],
});

/** 节点视图要的宿主：编辑器建好时放进 storage（`content` 为空，读入文档在这之后）。 */
const hostOf = (editor: Editor): ChipHost => {
    const found = (editor.storage as unknown as Record<string, {host: ChipHost | null}>)[CHIPS_STORAGE]?.host;
    if (found === null || found === undefined) throw new Error("entry chips: host is not set before the document is loaded");
    return found;
};

/** 富文本用的条目语法：节点同 `entrySyntax`（schema 相同，编解码器照用），加上小块的节点视图与挂值的插件。 */
const richSyntax = {
    ...entrySyntax,
    extensions: [
        entryTagNode.extend({addNodeView() {
            const editor = this.editor;
            return ({node, view, getPos, decorations, innerDecorations}) => tagView(hostOf(editor))(node, view, getPos as () => number | undefined, decorations as never, innerDecorations);
        }}),
        entryIfNode.extend({addNodeView() {
            const editor = this.editor;
            return ({node, view, getPos, decorations, innerDecorations}) => conditionView(hostOf(editor))(node, view, getPos as () => number | undefined, decorations as never, innerDecorations);
        }}),
        chips,
    ],
};

let shared: ReturnType<typeof createMarkdownLanguage> | null = null;

/** 条目主文字的语言只建一份：语言（词法器与读法表）全应用共用，编解码器按编辑器的 schema 各建。 */
function entryLanguage(): ReturnType<typeof createMarkdownLanguage> {
    shared ??= createMarkdownLanguage([richSyntax, coreSyntax], {frontmatter: false});
    return shared;
}
</script>

<template>
    <div class="entry-rich" data-rich-input :data-readonly="props.readonly ? '' : undefined">
        <div ref="mount" class="entry-rich__mount" :data-layout="layout !== null ? '' : undefined" />
        <Transition name="entry-rich-note">
            <p v-if="unwritable" class="entry-rich__note" role="alert" data-rich-unwritable>{{ text("textEdit.unwritable") }}</p>
        </Transition>

        <Popover
            :open="editing !== null"
            :anchor="shown?.anchor ?? null"
            :reference="shown?.reference ?? null"
            :label="editingTitle"
            side="bottom"
            align="start"
            @update:open="onPopoverOpen"
        >
            <form
                v-if="shown !== null"
                class="entry-chip-pop__body"
                :data-chip-popover="shown.draft.kind === 'other' ? (shown.model?.kind ?? 'raw') : shown.draft.kind"
                @submit.prevent="applyChip"
                @keydown.esc="markEscape"
            >
                <p class="entry-chip-pop__title">{{ editingTitle }}</p>

                <template v-if="shown.draft.kind === 'value' || shown.draft.kind === 'ref'">
                    <!-- 编辑版式里空着的值，小块上写的是提示：浮层里写“还没填”，不把提示当成值。 -->
                    <p class="entry-chip-pop__value" data-chip-value :data-chip-empty="shown.model?.state === 'empty' ? '' : undefined">{{ shown.model?.state === "empty" ? text("chipEdit.stateEmpty") : shown.model?.text }}</p>
                    <p v-if="shown.model?.changed !== undefined" class="entry-chip-pop__meta">{{ shown.model?.changed }}</p>
                </template>

                <template v-else-if="shown.draft.kind === 'calc'">
                    <Input
                        :model-value="attributeOf(shown.draft, 'expr') ?? ''"
                        size="sm"
                        :readonly="props.readonly"
                        :aria-label="text('chipEdit.expr')"
                        :placeholder="text('chipEdit.exprPlaceholder')"
                        data-chip-field="expr"
                        @update:model-value="(value: string) => setAttribute('expr', value)"
                    />
                    <p v-if="shown.model !== null && shown.model.state === 'value'" class="entry-chip-pop__meta">{{ text("chipEdit.result", {value: shown.model.text}) }}</p>
                </template>

                <template v-else-if="shown.draft.kind === 'if'">
                    <div v-for="(branch, index) in shown.draft.branches" :key="index" class="entry-chip-pop__branch" :data-taken="index === shown.taken ? '' : undefined">
                        <div class="entry-chip-pop__branch-head">
                            <span class="entry-chip-pop__branch-name">{{ branchName(branch, index) }}</span>
                            <Input
                                v-if="branch.test !== null"
                                :model-value="branch.test"
                                size="sm"
                                class="entry-chip-pop__grow"
                                :readonly="props.readonly"
                                :aria-label="text('chipEdit.test', {index: index + 1})"
                                :placeholder="text('chipEdit.testPlaceholder')"
                                :data-chip-field="`test-${index}`"
                                @update:model-value="(value: string) => setBranch(index, {test: value})"
                            />
                            <span v-if="index === shown.taken" class="entry-chip-pop__taken">{{ text("chipEdit.taken") }}</span>
                        </div>
                        <Input
                            :model-value="branch.text"
                            size="sm"
                            :readonly="props.readonly"
                            :aria-label="text('chipEdit.branch', {index: index + 1})"
                            :placeholder="text('chipEdit.branchPlaceholder')"
                            :data-chip-field="`branch-${index}`"
                            @update:model-value="(value: string) => setBranch(index, {text: value})"
                        />
                    </div>
                </template>

                <template v-else-if="shown.draft.kind === 'tag'">
                    <div
                        v-for="row in tagRows"
                        :key="row.name"
                        class="entry-chip-pop__attr"
                        :data-chip-attr="row.name"
                        :data-chip-attr-problem="row.name === shown.invalidAttribute ? '' : undefined"
                    >
                        <span class="entry-chip-pop__attr-name">{{ tagWords.attribute(shown.draft.name, row.name) }}</span>
                        <template v-if="row.spec === null">
                            <div class="entry-chip-pop__attr-stale">
                                <code class="entry-chip-pop__source">{{ row.value }}</code>
                                <Button v-if="!props.readonly" size="sm" variant="ghost" data-chip-action="drop-attribute" @click="setAttribute(row.name, '')">{{ text("chipEdit.dropAttribute") }}</Button>
                            </div>
                        </template>
                        <template v-else-if="row.spec.kind === 'address'">
                            <SearchSelect
                                :model-value="row.value ?? ''"
                                :options="fieldOptions"
                                size="sm"
                                :disabled="props.readonly"
                                :aria-label="tagWords.attribute(shown.draft.name, row.name)"
                                :placeholder="text('chipEdit.pickField')"
                                :empty-text="text('chipEdit.noFields')"
                                :clearable="row.spec.required !== true"
                                @update:model-value="(value: string) => setAttribute(row.name, value)"
                            />
                            <p v-if="fieldNow(row.value) !== null" class="entry-chip-pop__meta">{{ text("chipEdit.result", {value: fieldNow(row.value) ?? ""}) }}</p>
                        </template>
                        <SearchSelect
                            v-else-if="row.spec.kind === 'enum'"
                            :model-value="row.value ?? ''"
                            :options="row.spec.options.map((option) => ({value: option, label: option}))"
                            size="sm"
                            :disabled="props.readonly"
                            :aria-label="tagWords.attribute(shown.draft.name, row.name)"
                            :placeholder="row.spec.default ?? ''"
                            :clearable="row.spec.required !== true"
                            @update:model-value="(value: string) => setAttribute(row.name, value)"
                        />
                        <Input
                            v-else
                            :model-value="row.value ?? ''"
                            size="sm"
                            :readonly="props.readonly"
                            :aria-label="tagWords.attribute(shown.draft.name, row.name)"
                            :inputmode="row.spec.kind === 'integer' ? 'numeric' : undefined"
                            :placeholder="row.spec.kind === 'integer' && row.spec.default !== undefined ? String(row.spec.default) : ''"
                            @update:model-value="(value: string) => setAttribute(row.name, value)"
                        />
                    </div>
                </template>

                <code v-else class="entry-chip-pop__source">{{ shown.draft.source }}</code>

                <Transition name="entry-rich-note">
                    <p v-if="popoverProblem !== null" class="entry-chip-pop__problem" role="alert" data-chip-problem>{{ popoverProblem }}</p>
                </Transition>
                <p v-if="applyBlocked !== null" class="entry-chip-pop__blocked" role="status" data-chip-blocked>{{ applyBlocked }}</p>

                <div v-if="!props.readonly" class="entry-chip-pop__actions">
                    <Button v-if="shown.draft.kind === 'if'" size="sm" variant="ghost" data-chip-action="add-branch" @click="addBranch">{{ text("chipEdit.addBranch") }}</Button>
                    <Button v-if="(shown.draft.kind === 'value' || shown.draft.kind === 'ref') && (shown.draft.kind === 'value' || props.find !== null)" size="sm" variant="ghost" data-chip-action="replace" @click="replaceChip">{{ text("chipEdit.replace") }}</Button>
                    <Button v-if="shown.node !== null" size="sm" variant="ghost" data-chip-action="remove" @click="removeChip">{{ text("chipEdit.remove") }}</Button>
                    <span class="flex-1" />
                    <Button v-if="shown.draft.kind === 'if' || shown.draft.kind === 'calc' || shown.draft.kind === 'tag'" size="sm" variant="primary" type="submit" :loading="shown.applying" :disabled="shown.draft.kind === 'tag' && tagProblem !== null" data-chip-action="apply">{{ text("chipEdit.apply") }}</Button>
                </div>
            </form>
        </Popover>

        <SuggestionMenu
            ref="menuRef"
            :groups="menuGroups"
            :active-id="activeId"
            :anchor="menu?.anchor ?? null"
            :label="menu?.what === 'ref' ? text('chipEdit.refMenu') : text('chipEdit.valueMenu')"
            :loading="menu?.what === 'ref' && entries.results.value.kind === 'searching'"
            :loading-text="text('chipEdit.finding')"
            :empty-text="menu?.what === 'ref' ? text('chipEdit.noEntries') : text('chipEdit.noFields')"
            @select="choose"
            @highlight="(id: string) => (activeId = id)"
        >
            <template #header>
                <div ref="menuSearch" class="entry-chip-menu__search" data-chip-menu>
                    <Input
                        v-model="query"
                        size="sm"
                        :aria-label="menu?.what === 'ref' ? text('chipEdit.searchRef') : text('chipEdit.searchValue')"
                        :placeholder="menu?.what === 'ref' ? text('chipEdit.searchRef') : text('chipEdit.searchValue')"
                        @keydown="menuKey"
                    />
                    <p v-if="menuProblem !== null" class="entry-chip-pop__problem" role="alert" data-chip-problem>{{ menuProblem }}</p>
                </div>
            </template>
        </SuggestionMenu>
    </div>
</template>

<style scoped>
.entry-rich__mount :deep(.entry-rich__prose) {
    min-height: 4lh;
    padding: 6px 8px;
    outline: none;
}

/*
 * 小块（`entry-chip-views.ts` 的壳与面）：编辑里是浅底的小块（表示是一个整体、不能打字进去），与阅读视图的值同一种强调色。
 * 小块画成行内块：行内块里的文字不参与外面的光标定位，光标画在它的外缘、落在空隙里（w00055 t01 spike 的做法）。
 */
.entry-rich__mount :deep(.entry-atom) {
    padding-left: 0.12em;
}
.entry-rich__mount :deep(.entry-chip) {
    display: inline-block;
    max-width: 100%;
    line-height: 1.4;
    padding: 0.05em 0.3em;
    border-radius: 4px;
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 26%, transparent);
    color: var(--text-main);
    cursor: pointer;
    vertical-align: bottom;
    /* 长值最多两行，超出的截掉（浮层里看全文）。 */
    display: -webkit-inline-box;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
    overflow: hidden;
    transition: background var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}
.entry-rich__mount :deep(.entry-chip:hover) {
    background: color-mix(in srgb, var(--accent-main) 18%, transparent);
}
.entry-rich__mount :deep(.entry-chip--calc)::before {
    content: "＝";
    margin-right: 0.2em;
    color: var(--text-secondary);
}
.entry-rich__mount :deep(.entry-chip--ref) {
    color: var(--accent-main);
}
.entry-rich__mount :deep(.entry-chip--raw) {
    background: var(--bg-subtle);
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: 0.9em;
}
.entry-rich__mount :deep(.entry-chip--unknown),
.entry-rich__mount :deep(.entry-chip--pending),
.entry-rich__mount :deep(.entry-chip--uncomputed) {
    background: transparent;
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-secondary);
}
.entry-rich__mount :deep(.entry-chip--pending) {
    box-shadow: none;
    outline: 1px dashed var(--text-muted);
    outline-offset: -1px;
}
.entry-rich__mount :deep(.entry-chip--incomplete),
.entry-rich__mount :deep(.entry-chip--missing-field),
.entry-rich__mount :deep(.entry-chip--deleted) {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 45%, transparent);
}
/*
 * 登记的标签（author-ui.md 输出 48）：面里挂插件的组件，外框同取值小块；块级铺满内容列、上限 480 像素，行内高度不超过行高。
 * 需要插件是虚线灰框写标签名，没有界面是实线浅灰框写描述，有问题是警示色外框加波浪下划线（文字仍是正文色）。
 */
.entry-rich__mount :deep(.entry-chip--tag) {
    display: inline-flex;
    align-items: center;
    -webkit-line-clamp: unset;
    vertical-align: middle;
    max-height: 1.6em;
}
.entry-rich__mount :deep(.entry-chip--tag.entry-chip--pending) {
    outline: none;
    background: color-mix(in srgb, var(--accent-main) 6%, transparent);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--accent-main) 18%, transparent);
}
.entry-rich__mount :deep(.entry-atom--block) {
    display: block;
    max-width: 480px;
    margin-block: var(--space-1);
}
.entry-rich__mount :deep(.entry-atom--block > .entry-chip--tag) {
    display: flex;
    width: 100%;
    max-height: none;
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
}
.entry-rich__mount :deep(.entry-chip__view) {
    display: contents;
}
.entry-rich__mount :deep(.entry-atom--block .entry-chip__view) {
    display: block;
    width: 100%;
}
.entry-rich__mount :deep(.entry-chip--needs-plugin) {
    background: transparent;
    box-shadow: none;
    outline: 1px dashed var(--border-color);
    outline-offset: -1px;
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: 0.9em;
}
.entry-rich__mount :deep(.entry-chip--view-missing) {
    background: var(--bg-subtle);
    box-shadow: inset 0 0 0 1px var(--border-color);
    color: var(--text-secondary);
}
/* 有问题：警示色外框之外再画波浪下划线，状态不只靠颜色。 */
.entry-rich__mount :deep(.entry-chip--invalid) {
    background: var(--bg-subtle);
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--status-warning) 60%, transparent);
    color: var(--text-main);
    text-decoration: underline wavy var(--status-warning);
    text-decoration-skip-ink: none;
    text-underline-offset: 3px;
}
.entry-rich__mount :deep(.ProseMirror-selectednode > .entry-chip),
.entry-rich__mount :deep(.ProseMirror-selectednode > .entry-if) {
    outline: 2px solid var(--accent-main);
    outline-offset: 1px;
}
/*
 * 编辑版式（author-ui.md 输出 55）：整块摆的视图标签挂着只读的真实界面，外面一圈淡虚线说“这是一整块”，名字骑在框线的左上角，
 * 悬停换实线、选中 2 像素强调色；框与名字都不占位（outline、绝对定位），出现消失淡入淡出。
 */
.entry-rich__mount :deep(.entry-atom--view) {
    position: relative;
    max-width: none;
    margin-block: var(--space-4);
    border-radius: var(--radius-panel);
    outline: 1px dashed color-mix(in srgb, var(--text-main) 22%, transparent);
    outline-offset: 4px;
    transition: outline-color var(--motion-fast) var(--ease-layout);
}
.entry-rich__mount :deep(.entry-atom--view:hover) {
    outline: 1px solid color-mix(in srgb, var(--accent-main) 55%, transparent);
}
.entry-rich__mount :deep(.entry-atom--view.ProseMirror-selectednode) {
    outline: 2px solid var(--accent-main);
}
.entry-rich__mount :deep(.entry-atom--view > .entry-chip),
.entry-rich__mount :deep(.entry-atom--view > .entry-chip:hover) {
    padding: 0;
    background: transparent;
    box-shadow: none;
    outline: none;
    cursor: default;
}
.entry-rich__mount[data-layout] :deep(.entry-atom[data-entry-chip="value"]) {
    position: relative;
}
.entry-rich__mount :deep(.entry-atom--view::before),
.entry-rich__mount[data-layout] :deep(.entry-atom[data-entry-chip="value"]::after) {
    content: attr(data-chip-name);
    position: absolute;
    z-index: 1;
    padding: 0 6px;
    border-radius: 4px;
    font-size: var(--text-xs);
    font-style: normal;
    font-weight: 400;
    line-height: 1.5;
    white-space: nowrap;
    color: var(--text-secondary);
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}
/* 块的名字骑在框线上（同表单分组的标题），底色同输入框，遮住框线。 */
.entry-rich__mount :deep(.entry-atom--view::before) {
    top: calc(-4px - 0.75em);
    left: 10px;
    background: var(--bg-input);
}
/* 行内的取值没有框线可骑：名字浮在值的上方，像提示条，可以暂时盖住上一行。 */
.entry-rich__mount[data-layout] :deep(.entry-atom[data-entry-chip="value"]::after) {
    bottom: calc(100% + 2px);
    left: 0;
    padding: 1px 6px;
    background: var(--bg-panel);
    box-shadow: 0 1px 3px var(--shadow-color), inset 0 0 0 1px var(--border-color);
}
.entry-rich__mount :deep(.entry-atom--view:hover::before),
.entry-rich__mount :deep(.entry-atom--view.ProseMirror-selectednode::before),
.entry-rich__mount[data-layout] :deep(.entry-atom[data-entry-chip="value"]:hover::after),
.entry-rich__mount[data-layout] :deep(.entry-atom[data-entry-chip="value"].ProseMirror-selectednode::after) {
    opacity: 1;
}
.entry-rich__mount :deep(.entry-atom--view.ProseMirror-selectednode::before) {
    color: var(--text-inverse);
    background: var(--accent-main);
}
/* 本条目的值空着（编辑版式）：写字段的提示，淡字、虚线框的占位样子，不写“未知”。 */
.entry-rich__mount :deep(.entry-chip--empty) {
    background: transparent;
    box-shadow: none;
    outline: 1px dashed color-mix(in srgb, var(--text-main) 28%, transparent);
    outline-offset: -1px;
    color: var(--text-muted);
}
.entry-rich__mount :deep(.entry-chip--empty:hover) {
    background: var(--bg-hover);
}
/* 条件：只画生效的那一支，极淡的底色说明“这句随数据变”（不用虚线，免得与阅读视图的值撞）。 */
.entry-rich__mount :deep(.entry-if) {
    border-radius: 3px;
    background: color-mix(in srgb, var(--accent-main) 5%, transparent);
    cursor: pointer;
}
.entry-rich__mount :deep(.entry-if__placeholder) {
    color: var(--text-muted);
    font-size: 0.9em;
}
.entry-rich__mount :deep(.entry-if--all .entry-if__branch:not(.entry-if__branch--taken)) {
    opacity: 0.5;
    text-decoration: line-through;
}
.entry-rich__mount :deep(.entry-if__branch--entering) {
    animation: entry-if-reveal var(--motion-enter) var(--ease-layout);
}
@keyframes entry-if-reveal {
    from {
        opacity: 0;
    }
}
.entry-rich__mount :deep(.entry-if--all .entry-if__branch + .entry-if__branch)::before {
    content: " / ";
    color: var(--text-muted);
}

/* 小块的浮层（传送到 body；这些元素写在本组件的模板里，作用域样式照样落到它们上）。 */
.entry-chip-pop__body {
    display: flex;
    flex-direction: column;
    gap: 8px;
    width: min(296px, calc(100vw - 56px));
}
.entry-chip-pop__body[data-chip-popover="if"],
.entry-chip-pop__body[data-chip-popover="calc"] {
    width: min(416px, calc(100vw - 56px));
}
.entry-chip-pop__title {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}
.entry-chip-pop__value {
    max-height: 12lh;
    overflow-y: auto;
    color: var(--text-main);
    overflow-wrap: anywhere;
    /* 浮层的面默认不可选；值的全文要能复制。 */
    user-select: text;
}
.entry-chip-pop__meta,
.entry-chip-pop__taken {
    color: var(--text-muted);
    font-size: var(--text-sm);
}
.entry-chip-pop__taken {
    flex-shrink: 0;
    color: var(--accent-main);
}
.entry-chip-pop__branch {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 8px 10px;
    border: var(--border-w) solid color-mix(in srgb, var(--border-color) 72%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 55%, transparent);
    transition: border-color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}
.entry-chip-pop__branch[data-taken] {
    border-color: var(--border-accent);
    background: var(--accent-bg);
}
.entry-chip-pop__branch-head {
    display: flex;
    align-items: center;
    gap: 6px;
}
.entry-chip-pop__branch-name {
    flex-shrink: 0;
    min-width: 4em;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}
.entry-chip-pop__grow {
    flex: 1;
    min-width: 0;
}
.entry-chip-pop__source {
    padding: 4px 6px;
    border-radius: 4px;
    background: var(--bg-subtle);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    overflow-wrap: anywhere;
}
.entry-chip-pop__problem {
    color: var(--status-danger);
    font-size: var(--text-sm);
}
.entry-chip-pop__blocked {
    color: var(--text-secondary);
    font-size: var(--text-sm);
}
.entry-chip-pop__attr {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}
.entry-chip-pop__attr-name {
    font-size: var(--text-sm);
    color: var(--text-secondary);
}
.entry-chip-pop__attr[data-chip-attr-problem] .entry-chip-pop__attr-name {
    color: var(--status-warning);
}
.entry-chip-pop__attr-stale {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}
.entry-chip-pop__actions {
    display: flex;
    align-items: center;
    gap: 4px;
}
.entry-chip-menu__search {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding: 6px;
}

.entry-rich__note {
    margin: 4px 8px 0;
    color: var(--status-danger);
    font-size: var(--text-sm);
}

.entry-rich-note-enter-active,
.entry-rich-note-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.entry-rich-note-enter-from,
.entry-rich-note-leave-to {
    opacity: 0;
}
</style>
